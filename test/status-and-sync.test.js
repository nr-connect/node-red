"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const {
  installStatusEndpoint,
  normalizeHealthPath,
  createStatusRequestHandler,
} = require("../lib/statusEndpoint");
const { detectRenderWakeUrl, syncWithPortal } = require("../lib/pageSyncAgent");
const {
  DEFAULT_SYNC_INTERVAL_MS,
  MIN_SYNC_INTERVAL_MS,
  MAX_SYNC_INTERVAL_MS,
  createConnectionManager,
} = require("../lib/connectionManager");
const { encodeCompositeToken } = require("../lib/tokenCodec");
const pkg = require("../package.json");

function signStatusHeaders({
  sharedSecret,
  tunnelId,
  user = { userId: "u1", email: "op@example.com", name: "Op", role: "operator" },
  pages = ["p1"],
  timestamp = String(Date.now()),
  purpose = "status",
  includeSig = true,
  overrideStatusSig,
}) {
  const userJson = JSON.stringify(user);
  const pagesJson = JSON.stringify(pages);
  const sig = crypto
    .createHmac("sha256", sharedSecret)
    .update(`${timestamp}.${tunnelId}.GET./_nrc/status.${userJson}.${pagesJson}`)
    .digest("hex");
  const statusSig =
    overrideStatusSig ??
    crypto
      .createHmac("sha256", sharedSecret)
      .update(`${timestamp}.GET./_nrc/status.status.${tunnelId}.${userJson}`)
      .digest("hex");

  return {
    "x-nr-connect-timestamp": timestamp,
    "x-nr-connect-user": userJson,
    "x-nr-connect-allowed-pages": pagesJson,
    ...(includeSig ? { "x-nr-connect-signature": sig } : {}),
    "x-nr-connect-purpose": purpose,
    "x-nr-connect-status-signature": statusSig,
  };
}

function httpRequest(port, reqPath, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: reqPath, method, headers },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // non-json
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

test("statusEndpoint: serves signed GET /_nrc/status on RED.server, enforces fail-closed HMAC without loopback bypass, isolates other routes, and uninstalls cleanly", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nrc-status-"));
  // Create unlock file to prove /_nrc/status NEVER honors the local escape hatch
  fs.writeFileSync(path.join(tmpDir, ".nr-connect-unlock"), "1");

  const secret = "s".repeat(64);
  let activeConfig = {
    tunnelId: "inst_status_test",
    sharedSecret: secret,
    requireSecureAccess: false,
    userDir: tmpDir,
  };

  const fallbackHits = [];
  const server = http.createServer((req, res) => {
    fallbackHits.push(req.url);
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end(`fallback:${req.url}`);
  });

  const uninstall = installStatusEndpoint(
    { server },
    {
      getPluginConfig: () => activeConfig,
      getRuntimeStatus: () => ({ connector: "connected" }),
      runtimeSessionId: "abcdef0123456789",
      pluginVersion: "0.1.0",
    }
  );

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    // 1. Valid Worker-signed GET /_nrc/status succeeds even with requireSecureAccess=false
    const okRes = await httpRequest(port, "/_nrc/status?ts=1", {
      headers: signStatusHeaders({ sharedSecret: secret, tunnelId: "inst_status_test" }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers["cache-control"], "no-store");
    assert.equal(okRes.json.ok, true);
    assert.equal(okRes.json.protocolVersion, 1);
    assert.equal(okRes.json.instanceId, "inst_status_test");
    assert.equal(okRes.json.runtimeSessionId, "abcdef0123456789");
    assert.equal(okRes.json.daemonState, "connected");
    assert.equal(okRes.json.pluginVersion, "0.1.0");
    assert.equal(typeof okRes.json.serverTimeIso, "string");
    assert.equal(okRes.json.requireSecureAccess, undefined);
    assert.equal(okRes.json.pages, undefined);
    assert.equal(fallbackHits.length, 0);

    // 2. Unsigned loopback request is rejected with 403 even with requireSecureAccess=false and .nr-connect-unlock
    const loopbackRes = await httpRequest(port, "/_nrc/status");
    assert.equal(loopbackRes.status, 403);
    assert.equal(loopbackRes.json.error, "forbidden");

    // 3. Missing signature, wrong purpose, or wrong tunnelId rejected with 403
    const noSig = await httpRequest(port, "/_nrc/status", {
      headers: signStatusHeaders({ sharedSecret: secret, tunnelId: "inst_status_test", includeSig: false }),
    });
    assert.equal(noSig.status, 403);

    const wrongPurpose = await httpRequest(port, "/_nrc/status", {
      headers: signStatusHeaders({ sharedSecret: secret, tunnelId: "inst_status_test", purpose: "other" }),
    });
    assert.equal(wrongPurpose.status, 403);

    const wrongTunnel = await httpRequest(port, "/_nrc/status", {
      headers: signStatusHeaders({ sharedSecret: secret, tunnelId: "inst_other_tunnel" }),
    });
    assert.equal(wrongTunnel.status, 403);

    // 4. POST /_nrc/status returns 405
    const postRes = await httpRequest(port, "/_nrc/status", {
      method: "POST",
      headers: signStatusHeaders({ sharedSecret: secret, tunnelId: "inst_status_test" }),
    });
    assert.equal(postRes.status, 405);

    // 5. Not connected returns 503
    const saved = activeConfig;
    activeConfig = null;
    const discRes = await httpRequest(port, "/_nrc/status");
    assert.equal(discRes.status, 503);
    assert.equal(discRes.json.error, "not_connected");
    activeConfig = saved;

    // 6. Custom httpAdminRoot / httpNodeRoot / comms / Socket.IO routes pass through untouched
    for (const p of ["/custom-admin/", "/custom-nodes/api/v1", "/comms", "/socket.io/?EIO=4"]) {
      const res = await httpRequest(port, p);
      assert.equal(res.status, 200);
      assert.equal(res.text, `fallback:${p}`);
    }
    assert.equal(fallbackHits.length, 4);

    // 7. Uninstall restores original RED.server behavior
    uninstall();
    const afterUninstall = await httpRequest(port, "/_nrc/status");
    assert.equal(afterUninstall.status, 200);
    assert.equal(afterUninstall.text, "fallback:/_nrc/status");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("connectionManager: defaults to 15m sync, honors server sync.intervalMs, coalesces rapid deploy bursts, and package has 0 runtime dependencies", async () => {
  assert.equal(DEFAULT_SYNC_INTERVAL_MS, 900000);
  assert.equal(pkg.dependencies, undefined);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nrc-sync-"));
  const syncCalls = [];
  const rawToken = encodeCompositeToken({
    tunnelId: "inst_sync01",
    cfTunnelToken: "tok_abc",
    sharedSecret: "b".repeat(64),
    apiUrl: "https://app.nr-connect.com",
  });

  const manager = createConnectionManager({
    RED: { version: () => "4.0.9", log: {}, comms: { publish() {} }, nodes: { eachNode() {} } },
    userDir: tmpDir,
    deployDebounceMs: 60,
    ensureBinary: async () => "/tmp/mock-cloudflared",
    resolveBinaryInfo: () => ({ source: "managed", version: "2026.11.0" }),
    spawnDaemon: () => ({ stop() {}, stopAndWait: async () => {} }),
    syncPortal: async (_RED, _cfg, telemetry) => {
      syncCalls.push(telemetry);
      return {
        ok: true,
        pagesCount: 0,
        response: {
          ok: true,
          requireSecureAccess: false,
          sync: {
            intervalMs: syncCalls.length === 1 ? 300000 : 1000, // second tests min clamp
            jitterRatio: 0.1,
          },
        },
      };
    },
  });

  try {
    assert.equal(manager.getStatus().syncIntervalMs, DEFAULT_SYNC_INTERVAL_MS);
    assert.equal(manager.getDiagnostics().syncIntervalMs, DEFAULT_SYNC_INTERVAL_MS);

    const res = await manager.connect(rawToken);
    assert.equal(res.status, 200);
    assert.equal(syncCalls.length, 1);
    assert.equal(syncCalls[0].reason, "connect");
    assert.equal(manager.getStatus().syncIntervalMs, 300000);
    assert.equal(manager.getDiagnostics().syncIntervalMs, 300000);

    // Rapid deploy burst coalesces into a single sync call
    const p1 = manager.handleFlowsStarted();
    const p2 = manager.handleFlowsStarted();
    const p3 = manager.handleFlowsStarted();
    await Promise.all([p1, p2, p3]);
    assert.equal(syncCalls.length, 2);
    assert.equal(syncCalls[1].reason, "deploy");
    // Second response returned intervalMs: 1000 -> clamped to MIN_SYNC_INTERVAL_MS (60_000)
    assert.equal(manager.getStatus().syncIntervalMs, MIN_SYNC_INTERVAL_MS);
    assert.ok(MAX_SYNC_INTERVAL_MS >= MIN_SYNC_INTERVAL_MS);
  } finally {
    manager.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("styled QR generator and /nr-connect/qr admin route validate paths and return branded SVG", () => {
  const {
    buildQrFilenameBase,
    buildStyledQrModel,
    renderStyledQrSvg,
    resolveInstanceQrUrl,
  } = require("../lib/qrCode");
  const { registerAdminRoutes } = require("../lib/connectionManager");

  // Pure helper checks
  assert.equal(
    resolveInstanceQrUrl("https://plant.nr-connect.com/", ""),
    "https://plant.nr-connect.com"
  );
  assert.equal(
    resolveInstanceQrUrl("https://plant.nr-connect.com", "/dashboard/overview"),
    "https://plant.nr-connect.com/dashboard/overview"
  );
  assert.equal(resolveInstanceQrUrl("https://plant.nr-connect.com", "//evil.example"), null);
  assert.equal(resolveInstanceQrUrl("https://plant.nr-connect.com", "https://evil.example"), null);
  assert.equal(buildQrFilenameBase("Plant #1 (West)"), "plant-1-west-qr");

  const model = buildStyledQrModel("https://plant.nr-connect.com/dashboard/overview");
  assert.equal(model.size % 2, 1);
  assert.equal(model.finders.length, 3);
  assert.ok(model.dataModuleCount > 0);
  const svg = renderStyledQrSvg("https://plant.nr-connect.com", { title: "Plant <1>" });
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes("<title>Plant &lt;1&gt;</title>"));
  assert.ok(svg.includes("#8F0000"));

  // Admin route checks
  const routes = new Map();
  let currentStatus = { connected: false, url: null, name: null };
  registerAdminRoutes(
    {
      httpAdmin: {
        get(route, ...handlers) {
          routes.set(`GET ${route}`, handlers[handlers.length - 1]);
        },
        post(route, ...handlers) {
          routes.set(`POST ${route}`, handlers[handlers.length - 1]);
        },
      },
    },
    {
      getStatus: () => currentStatus,
      getDiagnostics: () => ({}),
    }
  );

  const qrHandler = routes.get("GET /nr-connect/qr");
  assert.ok(qrHandler);

  const invoke = (query = {}) => {
    let statusCode = 200;
    let body = null;
    qrHandler(
      { query },
      {
        status(code) {
          statusCode = code;
          return this;
        },
        json(payload) {
          body = payload;
          return this;
        },
      }
    );
    return { statusCode, body };
  };

  assert.equal(invoke().statusCode, 404);

  currentStatus = {
    connected: true,
    url: "https://plant.nr-connect.com",
    name: "Plant Pi",
  };
  assert.equal(invoke({ path: "//evil.com" }).statusCode, 400);

  assert.equal(invoke({ path: "/overview" }).statusCode, 200);
  const okRes = invoke({ path: "/overview" });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.url, "https://plant.nr-connect.com/overview");
  assert.equal(okRes.body.filenameBase, "plant-pi-qr");
  assert.ok(okRes.body.svg.startsWith("<svg "));

  // Over-length URL returns 400 JSON instead of unhandled 500
  const tooLongRes = invoke({ path: "/" + "a".repeat(250) });
  assert.equal(tooLongRes.statusCode, 400);
  assert.match(tooLongRes.body.error, /too long/i);
});

test("pageSyncAgent detects httpAdminRoot and includes editorPath in portal sync", async () => {
  const { detectEditorPath, syncWithPortal } = require("../lib/pageSyncAgent");

  assert.equal(detectEditorPath({}), "/");
  assert.equal(detectEditorPath({ settings: { httpAdminRoot: "/" } }), "/");
  assert.equal(detectEditorPath({ settings: { httpAdminRoot: "/admin/" } }), "/admin");
  assert.equal(detectEditorPath({ settings: { httpAdminRoot: "editor" } }), "/editor");
  assert.equal(detectEditorPath({ settings: { httpAdminRoot: false } }), undefined);

  let sentBody = null;
  await syncWithPortal(
    {
      version: () => "4.0.9",
      settings: { httpAdminRoot: "/admin/" },
      nodes: { eachNode() {} },
    },
    {
      tunnelId: "inst_1",
      apiUrl: "https://app.nr-connect.com",
      rawToken: "nrc_test",
    },
    { reason: "connect" },
    async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      };
    }
  );
  assert.equal(sentBody.editorPath, "/admin");
});

test("encodeByteModeLevelH produces ISO/IEC 18004 compliant format bits and decodable payloads across versions 1..15", () => {
  const { encodeByteModeLevelH } = require("../lib/qrCode");

  const LEVEL_H_SPEC = [
    null,
    [9, 17, 1, 9, 0, 0],
    [16, 28, 1, 16, 0, 0],
    [26, 22, 2, 13, 0, 0],
    [36, 16, 4, 9, 0, 0],
    [46, 22, 2, 11, 2, 12],
    [60, 28, 4, 15, 0, 0],
    [66, 26, 4, 13, 1, 14],
    [86, 26, 4, 14, 2, 15],
    [100, 24, 4, 12, 4, 13],
    [122, 28, 6, 15, 2, 16],
    [140, 24, 3, 12, 8, 13],
    [158, 28, 7, 14, 4, 15],
    [180, 22, 12, 11, 4, 12],
    [197, 24, 11, 12, 5, 13],
    [223, 24, 11, 12, 7, 13],
  ];
  const ALIGNMENT_CENTERS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
    [6, 26, 48, 70],
  ];

  function applyMaskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function buildFuncMap(version, size) {
    const isFunc = new Uint8Array(size * size);
    const mark = (r, c) => {
      if (r >= 0 && r < size && c >= 0 && c < size) isFunc[r * size + c] = 1;
    };
    for (const [tr, lc] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) mark(tr + dr, lc + dc);
      }
    }
    for (let i = 8; i < size - 8; i++) {
      mark(6, i);
      mark(i, 6);
    }
    const centers = ALIGNMENT_CENTERS[version] || [];
    for (let i = 0; i < centers.length; i++) {
      for (let j = 0; j < centers.length; j++) {
        if (
          (i === 0 && j === 0) ||
          (i === 0 && j === centers.length - 1) ||
          (i === centers.length - 1 && j === 0)
        ) {
          continue;
        }
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) mark(centers[i] + dr, centers[j] + dc);
        }
      }
    }
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        mark(8, i);
        mark(i, 8);
      }
    }
    for (let i = 0; i < 8; i++) mark(8, size - 1 - i);
    for (let i = 0; i < 7; i++) mark(size - 1 - i, 8);
    mark(size - 8, 8);
    if (version >= 7) {
      for (let i = 0; i < 18; i++) {
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        mark(a, b);
        mark(b, a);
      }
    }
    return isFunc;
  }

  const payloads = [
    "a", // v1
    "https://a.co", // v2
    "https://cg-tlm.nr-connect.com/dashboard/main", // v6 (44 bytes)
    "https://cg-tlm.nr-connect.com", // v4
    "https://plant-01.nr-connect.com/dashboard/overview?tab=sensors", // v7
    "https://very-long-instance-name.nr-connect.com/dashboard/some/really/deep/path/here?foo=bar&baz=1234567890", // v10
    "a".repeat(119), // v10 max capacity
    "a".repeat(150), // v12
    "a".repeat(220), // v15 max capacity
  ];

  for (const payload of payloads) {
    const matrix = encodeByteModeLevelH(payload);
    const size = matrix.size;
    const version = (size - 17) / 4;
    assert.ok(Number.isInteger(version) && version >= 1 && version <= 15);

    // Extract Copy 1 (MSB -> LSB): (8,0..5), (8,7), (8,8), (7,8), (5..0,8)
    let copy1 = 0;
    for (let c = 0; c <= 5; c++) copy1 = (copy1 << 1) | (matrix.get(8, c) ? 1 : 0);
    copy1 = (copy1 << 1) | (matrix.get(8, 7) ? 1 : 0);
    copy1 = (copy1 << 1) | (matrix.get(8, 8) ? 1 : 0);
    copy1 = (copy1 << 1) | (matrix.get(7, 8) ? 1 : 0);
    for (let r = 5; r >= 0; r--) copy1 = (copy1 << 1) | (matrix.get(r, 8) ? 1 : 0);

    // Extract Copy 2 (MSB -> LSB): (size-1..size-7, 8) then (8, size-8..size-1)
    let copy2 = 0;
    for (let r = size - 1; r >= size - 7; r--) copy2 = (copy2 << 1) | (matrix.get(r, 8) ? 1 : 0);
    for (let c = size - 8; c <= size - 1; c++) copy2 = (copy2 << 1) | (matrix.get(8, c) ? 1 : 0);

    assert.equal(copy1, copy2, `format copies must match for v${version} (${payload})`);
    assert.equal(matrix.get(size - 8, 8), true, `dark module must be set for v${version}`);

    // Verify BCH(15,5) check and Level H indicator
    const unmaskedFmt = copy1 ^ 0x5412;
    let bchRem = unmaskedFmt;
    for (let bit = 14; bit >= 10; bit--) {
      if ((bchRem >>> bit) & 1) bchRem ^= 0x537 << (bit - 10);
    }
    assert.equal(bchRem, 0, `format BCH remainder must be 0 for v${version}`);
    assert.equal((unmaskedFmt >>> 13) & 0b11, 0b10, `EC level must be H for v${version}`);
    const mask = (unmaskedFmt >>> 10) & 0b111;

    // Unmask non-functional modules and read zigzag bitstream
    const isFunc = buildFuncMap(version, size);
    const bits = [];
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = ((right + 1) & 2) === 0;
      for (let vert = 0; vert < size; vert++) {
        const r = upward ? size - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (isFunc[r * size + c]) continue;
          const dark = matrix.get(r, c) ? 1 : 0;
          bits.push(dark ^ (applyMaskBit(mask, r, c) ? 1 : 0));
        }
      }
    }

    const [totalDataCw, , g1Blocks, g1DataCw, g2Blocks, g2DataCw] = LEVEL_H_SPEC[version];
    const codewords = [];
    for (let i = 0; i < totalDataCw * 8; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      codewords.push(b);
    }

    // De-interleave RS data blocks
    const blockLens = [
      ...Array(g1Blocks).fill(g1DataCw),
      ...Array(g2Blocks).fill(g2DataCw),
    ];
    const blocks = blockLens.map(() => []);
    const maxDataLen = Math.max(g1DataCw, g2DataCw);
    let cwIdx = 0;
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < blockLens.length; b++) {
        if (i < blockLens[b]) blocks[b].push(codewords[cwIdx++]);
      }
    }

    const streamBits = [];
    for (const byte of blocks.flat()) {
      for (let i = 7; i >= 0; i--) streamBits.push((byte >>> i) & 1);
    }
    const readBits = (offset, len) => {
      let val = 0;
      for (let i = 0; i < len; i++) val = (val << 1) | streamBits[offset + i];
      return val;
    };

    const mode = readBits(0, 4);
    assert.equal(mode, 0b0100, `mode must be Byte (0100) for v${version}`);
    const countBits = version <= 9 ? 8 : 16;
    const byteLen = readBits(4, countBits);
    const decodedBytes = Buffer.alloc(byteLen);
    for (let i = 0; i < byteLen; i++) {
      decodedBytes[i] = readBits(4 + countBits + i * 8, 8);
    }
    assert.equal(decodedBytes.toString("utf8"), payload);
  }
});

test("statusEndpoint: opt-in NR_CONNECT_HEALTH_PATH serves unauthenticated 200 GET/HEAD without exposing secrets", async () => {
  assert.equal(normalizeHealthPath(undefined), null);
  assert.equal(normalizeHealthPath(""), null);
  assert.equal(normalizeHealthPath("/"), null);
  assert.equal(normalizeHealthPath("/_nrc/status"), null);
  assert.equal(normalizeHealthPath("healthz"), null);
  assert.equal(normalizeHealthPath("/healthz?foo=1"), null);
  assert.equal(normalizeHealthPath("/../healthz"), null);
  assert.equal(normalizeHealthPath(" /healthz/ "), "/healthz");

  // Disabled when NR_CONNECT_HEALTH_PATH is unset
  const fallbackHits = [];
  const disabledHandler = createStatusRequestHandler({
    getPluginConfig: () => null,
    env: {},
  });
  assert.equal(
    disabledHandler({ method: "GET", url: "/healthz" }, { writeHead() {}, end() {} }),
    false
  );

  const server = http.createServer((req, res) => {
    fallbackHits.push(req.url);
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("not found");
  });

  const uninstall = installStatusEndpoint(
    { server },
    {
      getPluginConfig: () => null,
      env: { NR_CONNECT_HEALTH_PATH: "/healthz" },
    }
  );

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const getRes = await httpRequest(port, "/healthz?probe=render");
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers["cache-control"], "no-store");
    assert.deepEqual(getRes.json, { ok: true });
    assert.equal(fallbackHits.length, 0);

    const headRes = await httpRequest(port, "/healthz", { method: "HEAD" });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.text, "");

    const postRes = await httpRequest(port, "/healthz", { method: "POST" });
    assert.equal(postRes.status, 405);
  } finally {
    uninstall();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("pageSyncAgent: detectRenderWakeUrl validates Render external URLs and syncWithPortal forwards valid ones", async () => {
  assert.equal(
    detectRenderWakeUrl({ RENDER_EXTERNAL_URL: "https://nr-connect-test-123.onrender.com/some/path" }),
    "https://nr-connect-test-123.onrender.com"
  );
  assert.equal(detectRenderWakeUrl({ RENDER_EXTERNAL_URL: "http://nr-connect-test.onrender.com" }), null);
  assert.equal(detectRenderWakeUrl({ RENDER_EXTERNAL_URL: "https://onrender.com" }), null);
  assert.equal(detectRenderWakeUrl({ RENDER_EXTERNAL_URL: "https://evil.example.com" }), null);
  assert.equal(detectRenderWakeUrl({ RENDER_EXTERNAL_URL: "https://user:pass@foo.onrender.com" }), null);
  assert.equal(detectRenderWakeUrl({ RENDER_EXTERNAL_URL: "https://foo.onrender.com:8443" }), null);
  assert.equal(detectRenderWakeUrl({}), null);

  let postedBody = null;
  const origRenderUrl = process.env.RENDER_EXTERNAL_URL;
  process.env.RENDER_EXTERNAL_URL = "https://nr-connect-demo.onrender.com";
  try {
    const res = await syncWithPortal(
      { version: () => "4.0.9", nodes: { eachNode() {} } },
      { tunnelId: "inst_demo", apiUrl: "https://app.nr-connect.com", rawToken: "nrc_tok" },
      { reason: "connect" },
      async (_url, init) => {
        postedBody = JSON.parse(init.body);
        return { ok: true, json: async () => ({ ok: true }) };
      }
    );
    assert.equal(res.ok, true);
    assert.equal(postedBody.renderWakeUrl, "https://nr-connect-demo.onrender.com");
  } finally {
    if (origRenderUrl === undefined) {
      delete process.env.RENDER_EXTERNAL_URL;
    } else {
      process.env.RENDER_EXTERNAL_URL = origRenderUrl;
    }
  }
});
