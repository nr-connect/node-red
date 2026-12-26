"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const vm = require("node:vm");
const EventEmitter = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { encodeCompositeToken, decodeCompositeToken } = require("../lib/tokenCodec");
const {
  verifyWorkerHeaders,
  isLocalEscapeHatchActive,
  filterDashboardSetupPayload,
  createNrConnectMiddleware,
  installAdminInterceptor,
  installUpgradeInterceptor,
} = require("../lib/expressInterceptor");
const { hasWorkerHeaders } = require("../lib/expressInterceptor");
const {
  isDashboardItemAllowed,
  authenticateDashboardSocket,
  attachDashboardIoProtection,
  createDashboardPluginHooks,
} = require("../lib/dashboardRbac");
const { syncWithPortal, discoverDashboardPages } = require("../lib/pageSyncAgent");
const { resolveBinaryUrl } = require("../lib/binaryManager");
const {
  STATUS_TOPIC,
  USER_ERRORS,
  createConnectionManager,
  registerAdminRoutes,
} = require("../lib/connectionManager");

function signHeaders(
  sharedSecret,
  user,
  allowedPages,
  timestamp = Date.now(),
  { tunnelId = "tun_test", method = "GET", pathname = "/" } = {}
) {
  const ts = String(timestamp);
  const userJson = JSON.stringify(user);
  const pagesJson = JSON.stringify(allowedPages);
  const signature = crypto
    .createHmac("sha256", sharedSecret)
    .update(`${ts}.${tunnelId}.${method.toUpperCase()}.${pathname}.${userJson}.${pagesJson}`)
    .digest("hex");

  return {
    "x-nr-connect-timestamp": ts,
    "x-nr-connect-user": userJson,
    "x-nr-connect-allowed-pages": pagesJson,
    "x-nr-connect-signature": signature,
  };
}

test("tokenCodec: encode and decode nrc_ composite token roundtrip", () => {
  const input = {
    tunnelId: "tun_01JCP8X9",
    cfTunnelToken: "eyJhIjoiMTIzIiwidCI6IjQ1NiIsInMiOiI3ODkifQ==",
    sharedSecret: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    apiUrl: "https://app.nr-connect.com/",
  };

  const encoded = encodeCompositeToken(input);
  assert.ok(encoded.startsWith("nrc_"));

  const decoded = decodeCompositeToken(encoded);
  assert.equal(decoded.tunnelId, input.tunnelId);
  assert.equal(decoded.cfTunnelToken, input.cfTunnelToken);
  assert.equal(decoded.sharedSecret, input.sharedSecret);
  assert.equal(decoded.apiUrl, "https://app.nr-connect.com");
  assert.equal(decoded.rawToken, encoded);

  assert.throws(() => decodeCompositeToken("bad_prefix_123"), /expected 'nrc_' prefix/);
});

test("verifyWorkerHeaders: validates HMAC-SHA256, binds tunnelId+method+path, rejects legacy V1, and enforces 2-minute replay window", () => {
  const secret = "super_secret_hmac_key_64_bytes";
  const now = 1_700_000_000_000;
  const user = { userId: "uid_1", email: "operator@example.com", role: "operator" };
  const allowedPages = ["page_1", "page_2"];
  const cfg = { sharedSecret: secret, tunnelId: "tun_test" };

  const validHeaders = signHeaders(secret, user, allowedPages, now, {
    tunnelId: "tun_test",
    method: "GET",
    pathname: "/dashboard",
  });
  const verified = verifyWorkerHeaders(
    { method: "GET", originalUrl: "/dashboard", headers: validHeaders },
    cfg,
    now + 30_000
  );
  assert.deepEqual(verified, { user, allowedPages });

  // Legacy V1 signature (without tunnelId+method+path) must fail closed
  const v1OnlyHeaders = {
    "x-nr-connect-timestamp": String(now),
    "x-nr-connect-user": JSON.stringify(user),
    "x-nr-connect-allowed-pages": JSON.stringify(allowedPages),
    "x-nr-connect-signature": crypto
      .createHmac("sha256", secret)
      .update(`${now}.${JSON.stringify(user)}.${JSON.stringify(allowedPages)}`)
      .digest("hex"),
  };
  assert.equal(
    verifyWorkerHeaders({ method: "GET", originalUrl: "/dashboard", headers: v1OnlyHeaders }, cfg, now),
    null
  );

  // Mismatched method, path, or tunnelId must fail
  assert.equal(
    verifyWorkerHeaders({ method: "POST", originalUrl: "/dashboard", headers: validHeaders }, cfg, now),
    null
  );
  assert.equal(
    verifyWorkerHeaders({ method: "GET", originalUrl: "/flows", headers: validHeaders }, cfg, now),
    null
  );
  assert.equal(
    verifyWorkerHeaders(
      { method: "GET", originalUrl: "/dashboard", headers: validHeaders },
      { sharedSecret: secret, tunnelId: "tun_other" },
      now
    ),
    null
  );

  // Tampered user payload must fail
  const tamperedHeaders = {
    ...validHeaders,
    "x-nr-connect-user": JSON.stringify({ ...user, role: "admin" }),
  };
  assert.equal(
    verifyWorkerHeaders({ method: "GET", originalUrl: "/dashboard", headers: tamperedHeaders }, cfg, now),
    null
  );

  // Stale timestamp (> 2 minutes drift) must fail
  const staleHeaders = signHeaders(secret, user, allowedPages, now - 125_000, {
    tunnelId: "tun_test",
    method: "GET",
    pathname: "/dashboard",
  });
  assert.equal(
    verifyWorkerHeaders({ method: "GET", originalUrl: "/dashboard", headers: staleHeaders }, cfg, now),
    null
  );
});

test("filterDashboardSetupPayload: filters pages, groups, and widgets while respecting wildcard", () => {
  const samplePayload = {
    pages: [
      { id: "p_overview", name: "Main Overview" },
      { id: "p_hvac", name: "HVAC & Boilers" },
      { id: "p_diag", name: "Admin Diagnostics" },
    ],
    groups: [
      { id: "g_1", page: "p_overview", name: "Summary" },
      { id: "g_2", page: "p_hvac", name: "Thermostats" },
      { id: "g_3", page: "p_diag", name: "System Logs" },
    ],
    widgets: [
      { id: "w_1", props: { group: "g_1" } },
      { id: "w_2", props: { group: "g_2" } },
      { id: "w_3", props: { group: "g_3" } },
      { id: "w_4", props: { page: "p_diag" } },
    ],
  };

  const filtered = filterDashboardSetupPayload(samplePayload, ["p_overview", "p_hvac"]);
  assert.deepEqual(
    filtered.pages.map((p) => p.id),
    ["p_overview", "p_hvac"]
  );
  assert.deepEqual(
    filtered.groups.map((g) => g.id),
    ["g_1", "g_2"]
  );
  assert.deepEqual(
    filtered.widgets.map((w) => w.id),
    ["w_1", "w_2"]
  );

  // Wildcard ["*"] preserves everything
  const wildcard = filterDashboardSetupPayload(samplePayload, ["*"]);
  assert.equal(wildcard.pages.length, 3);
  assert.equal(wildcard.widgets.length, 4);
});

test("createNrConnectMiddleware: filters /dashboard/_setup response and enforces local LAN lockdown with escape hatch", () => {
  const secret = "test_secret_123";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-connect-test-"));

  try {
    let requireSecureAccess = false;
    const middleware = createNrConnectMiddleware(() => ({
      tunnelId: "tun_test",
      sharedSecret: secret,
      requireSecureAccess,
      userDir: tmpDir,
    }));

    // 1. Middleware filters /dashboard/_setup response
    const user = { userId: "u_op", email: "op@example.com", role: "viewer" };
    const headers = signHeaders(secret, user, ["p_1"], Date.now(), {
      tunnelId: "tun_test",
      method: "GET",
      pathname: "/dashboard/_setup",
    });
    const req = { method: "GET", path: "/dashboard/_setup", originalUrl: "/dashboard/_setup", headers };

    let sentBody = null;
    const res = {
      send(body) {
        sentBody = body;
        return body;
      },
    };

    let nextCalled = false;
    middleware(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);

    res.send(
      JSON.stringify({
        pages: [{ id: "p_1" }, { id: "p_2" }],
        groups: [
          { id: "g_1", page: "p_1" },
          { id: "g_2", page: "p_2" },
        ],
        widgets: [
          { id: "w_1", props: { group: "g_1" } },
          { id: "w_2", props: { group: "g_2" } },
        ],
      })
    );

    const parsed = JSON.parse(sentBody);
    assert.deepEqual(parsed.pages, [{ id: "p_1" }]);
    assert.deepEqual(parsed.widgets, [{ id: "w_1", props: { group: "g_1" } }]);

    // 2. Local LAN lockdown rejects unsigned non-loopback LAN requests
    requireSecureAccess = true;
    let statusCode = null;
    let statusJson = null;
    const lanReq = { path: "/dashboard", headers: {}, ip: "192.168.1.50" };
    const lanRes = {
      status(code) {
        statusCode = code;
        return {
          json(payload) {
            statusJson = payload;
          },
        };
      },
    };
    let lanNext = false;
    middleware(lanReq, lanRes, () => {
      lanNext = true;
    });
    assert.equal(lanNext, false);
    assert.equal(statusCode, 403);
    assert.match(statusJson.error, /Direct access disabled/);

    // 3. Loopback escape hatch is always allowed
    assert.equal(isLocalEscapeHatchActive({ ip: "127.0.0.1" }, tmpDir), true);

    // 4. .nr-connect-unlock file bypasses LAN lockdown
    fs.writeFileSync(path.join(tmpDir, ".nr-connect-unlock"), "unlock");
    assert.equal(isLocalEscapeHatchActive({ ip: "192.168.1.50" }, tmpDir), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("discoverDashboardPages: extracts ui-page nodes from RED runtime", () => {
  const mockNodes = [
    { id: "flow_1", type: "tab", label: "Main Flow" },
    { id: "c84a2f10.1a2b3", type: "ui-page", name: "Main Overview", path: "/overview", icon: "home" },
    { id: "d95b3e21.4c5d6", type: "ui-page", name: "HVAC", path: "/hvac" },
    { id: "btn_1", type: "ui-button", name: "Pump Toggle" },
  ];

  const mockRED = {
    nodes: {
      eachNode(cb) {
        mockNodes.forEach(cb);
      },
    },
  };

  const pages = discoverDashboardPages(mockRED);
  assert.deepEqual(pages, [
    { id: "c84a2f10.1a2b3", name: "Main Overview", path: "/overview", icon: "home" },
    { id: "d95b3e21.4c5d6", name: "HVAC", path: "/hvac", icon: "mdi-view-dashboard" },
  ]);
});

test("resolveBinaryUrl: maps supported OS and architectures to cloudflared release URLs", () => {
  assert.match(resolveBinaryUrl("linux", "arm64").url, /cloudflared-linux-arm64$/);
  assert.equal(resolveBinaryUrl("darwin", "arm64").isTgz, true);
  assert.equal(resolveBinaryUrl("win32", "x64").binName, "cloudflared.exe");
});

test("installAdminInterceptor: enforces LAN lockdown on RED.httpAdmin and prioritizes socket.remoteAddress", () => {
  const secret = "admin_lockdown_secret";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-admin-test-"));

  try {
    const stack = [{ name: "existingAdminRoute", handle: () => {} }];
    const mockRED = {
      httpAdmin: {
        _router: { stack },
      },
    };

    installAdminInterceptor(mockRED, () => ({
      tunnelId: "tun_test",
      sharedSecret: secret,
      requireSecureAccess: true,
      userDir: tmpDir,
    }));

    assert.equal(stack[0].name, "nrConnectAdminInterceptor");
    const adminMw = stack[0].handle;

    // 1. Spoofed req.ip (X-Forwarded-For) with non-loopback socket.remoteAddress must be rejected
    let statusCode = null;
    let bodyJson = null;
    let nextCalled = false;
    adminMw(
      {
        headers: { "x-forwarded-for": "127.0.0.1" },
        ip: "127.0.0.1",
        socket: { remoteAddress: "192.168.1.50" },
      },
      {
        status(code) {
          statusCode = code;
          return {
            json(payload) {
              bodyJson = payload;
            },
          };
        },
      },
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, false);
    assert.equal(statusCode, 403);
    assert.match(bodyJson.error, /Direct access to Editor disabled/);

    // 2. Direct loopback socket is allowed
    let loopbackNext = false;
    adminMw(
      { headers: {}, socket: { remoteAddress: "127.0.0.1" } },
      { status() { throw new Error("unexpected status"); } },
      () => {
        loopbackNext = true;
      }
    );
    assert.equal(loopbackNext, true);

    // 3. HMAC-signed request from Worker is allowed and populates req.nrConnectUser
    const user = { userId: "u_admin", email: "owner@example.com", role: "admin" };
    const signedReq = {
      method: "GET",
      originalUrl: "/flows",
      headers: signHeaders(secret, user, ["*"], Date.now(), {
        tunnelId: "tun_test",
        method: "GET",
        pathname: "/flows",
      }),
      socket: { remoteAddress: "192.168.1.50" },
    };
    let signedNext = false;
    adminMw(
      signedReq,
      { status() { throw new Error("unexpected status"); } },
      () => {
        signedNext = true;
      }
    );
    assert.equal(signedNext, true);
    assert.deepEqual(signedReq.nrConnectUser, user);
    assert.deepEqual(signedReq.nrConnectAllowedPages, ["*"]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("installUpgradeInterceptor: blocks unsigned non-loopback WebSocket upgrades under LAN lockdown", () => {
  const secret = "upgrade_lockdown_secret";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-upgrade-test-"));

  try {
    const server = new EventEmitter();
    const mockRED = { server };

    installUpgradeInterceptor(mockRED, () => ({
      tunnelId: "tun_test",
      sharedSecret: secret,
      requireSecureAccess: true,
      userDir: tmpDir,
    }));

    assert.equal(server.__nrConnectUpgradeInterceptorInstalled, true);

    // 1. Unsigned non-loopback upgrade must receive HTTP 403 and destroy socket
    let written = "";
    let destroyed = false;
    server.emit(
      "upgrade",
      { headers: {}, socket: { remoteAddress: "10.0.0.42" } },
      {
        write(chunk) {
          written += chunk;
        },
        destroy() {
          destroyed = true;
        },
      }
    );
    assert.match(written, /^HTTP\/1\.1 403 Forbidden/);
    assert.equal(destroyed, true);

    // 2. Loopback upgrade remains open
    let loopbackDestroyed = false;
    server.emit(
      "upgrade",
      { headers: {}, socket: { remoteAddress: "::1" } },
      {
        write() {},
        destroy() {
          loopbackDestroyed = true;
        },
      }
    );
    assert.equal(loopbackDestroyed, false);

    // 3. HMAC-signed upgrade remains open and attaches req.nrConnectUser
    const user = { userId: "u_op", email: "op@example.com", role: "operator" };
    const signedReq = {
      method: "GET",
      originalUrl: "/dashboard/socket.io/",
      headers: signHeaders(secret, user, ["p_1"], Date.now(), {
        tunnelId: "tun_test",
        method: "GET",
        pathname: "/dashboard/socket.io/",
      }),
      socket: { remoteAddress: "10.0.0.42" },
    };
    let signedDestroyed = false;
    server.emit("upgrade", signedReq, {
      write() {},
      destroy() {
        signedDestroyed = true;
      },
    });
    assert.equal(signedDestroyed, false);
    assert.deepEqual(signedReq.nrConnectUser, user);
    assert.deepEqual(signedReq.nrConnectAllowedPages, ["p_1"]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function createManagerHarness(overrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-conn-mgr-"));
  const commsEvents = [];
  const routes = { get: new Map(), post: new Map() };
  const routePermissions = new Map();
  const pages = overrides.pages || [
    { id: "ui_p1", type: "ui-page", name: "Overview", path: "/overview", icon: "mdi-home" },
  ];

  const mockRED = {
    settings: { userDir: tmpDir, version: "5.0.0" },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    nodes: {
      eachNode(cb) {
        pages.forEach(cb);
      },
    },
    comms: {
      publish(topic, data, retain) {
        commsEvents.push({ topic, data, retain });
      },
    },
    auth: {
      needsPermission: (perm) => {
        const mw = (_req, _res, next) => next();
        mw.permission = perm;
        return mw;
      },
    },
    httpAdmin: {
      get(routePath, permMw, handler) {
        routePermissions.set(`GET ${routePath}`, permMw.permission);
        routes.get.set(routePath, handler);
      },
      post(routePath, permMw, handler) {
        routePermissions.set(`POST ${routePath}`, permMw.permission);
        routes.post.set(routePath, handler);
      },
    },
  };

  let stoppedCount = 0;
  let spawnedCount = 0;
  let lastDaemonCallbacks = null;
  const syncCalls = [];

  const sampleRawToken = encodeCompositeToken({
    tunnelId: "inst_test01",
    cfTunnelToken: "cf_secret_key_never_expose",
    sharedSecret: "hmac_secret_never_expose",
    apiUrl: "https://app.nr-connect.com",
  });

  const manager = createConnectionManager({
    RED: mockRED,
    userDir: tmpDir,
    env: overrides.env || {},
    ensureBinary: overrides.ensureBinary || (async () => "/usr/local/bin/mock"),
    spawnDaemon:
      overrides.spawnDaemon ||
      ((opts) => {
        spawnedCount += 1;
        lastDaemonCallbacks = opts;
        opts.onStatusChange({ state: "connecting" });
        return {
          stop() {
            stoppedCount += 1;
            opts.onStatusChange({ state: "stopped" });
          },
        };
      }),
    syncPortal:
      overrides.syncPortal ||
      (async (_red, cfg, telemetry) => {
        syncCalls.push({ tunnelId: cfg.tunnelId, telemetry });
        return {
          ok: true,
          pagesCount: pages.length,
          response: {
            ok: true,
            tunnelId: cfg.tunnelId,
            status: "online",
            requireSecureAccess: false,
            name: "Line 4 Pi",
            url: "https://line4.iiothub.net",
          },
        };
      }),
    heartbeatIntervalMs: overrides.heartbeatIntervalMs || 60000,
  });

  registerAdminRoutes(mockRED, manager);

  return {
    tmpDir,
    mockRED,
    commsEvents,
    routes,
    routePermissions,
    manager,
    sampleRawToken,
    syncCalls,
    getStoppedCount: () => stoppedCount,
    getSpawnedCount: () => spawnedCount,
    emitDaemonState(state) {
      if (lastDaemonCallbacks) {
        lastDaemonCallbacks.onStatusChange({ state });
      }
    },
    cleanup() {
      manager.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

function invokeMockRes() {
  const out = { statusCode: 200, body: null };
  const res = {
    status(code) {
      out.statusCode = code;
      return res;
    },
    json(data) {
      out.body = data;
      return res;
    },
  };
  return { res, out };
}

test("syncWithPortal: attaches HTTP status onto thrown error", async () => {
  const rawToken = encodeCompositeToken({
    tunnelId: "inst_status01",
    cfTunnelToken: "cf_tok",
    sharedSecret: "sec",
    apiUrl: "https://app.nr-connect.com",
  });
  const cfg = decodeCompositeToken(rawToken);
  const mockRED = {
    settings: { version: "5.0.0" },
    nodes: { eachNode() {} },
  };
  const mockFetch = async () => ({
    ok: false,
    status: 403,
    text: async () => "Forbidden",
  });

  await assert.rejects(
    () => syncWithPortal(mockRED, cfg, { daemonState: "connecting" }, mockFetch),
    (err) => {
      assert.equal(err.status, 403);
      return true;
    }
  );
});

test("connectionManager & admin routes: status payload never leaks secrets, routes enforce permissions, comms publish fires", async () => {
  const h = createManagerHarness();
  try {
    assert.equal(h.routePermissions.get("GET /nr-connect/status"), "flows.read");
    assert.equal(h.routePermissions.get("POST /nr-connect/connect"), "settings.write");
    assert.equal(h.routePermissions.get("POST /nr-connect/disconnect"), "settings.write");
    assert.equal(h.routePermissions.get("POST /nr-connect/update-connector"), "settings.write");
    assert.equal(h.routePermissions.get("POST /nr-connect/check-in"), "flows.write");

    await h.manager.init();
    assert.equal(h.manager.getStatus().connected, false);
    assert.equal(h.commsEvents.length, 1);
    assert.equal(h.commsEvents[0].topic, STATUS_TOPIC);
    assert.equal(h.commsEvents[0].retain, true);

    // Check-in while disconnected returns 400
    const preCheck = invokeMockRes();
    await h.routes.post.get("/nr-connect/check-in")({}, preCheck.res);
    assert.equal(preCheck.out.statusCode, 400);

    // Connect via admin POST route
    const connectCall = invokeMockRes();
    await h.routes.post.get("/nr-connect/connect")(
      { body: { code: h.sampleRawToken } },
      connectCall.res
    );
    assert.equal(connectCall.out.statusCode, 200);
    assert.equal(connectCall.out.body.connected, true);
    assert.equal(connectCall.out.body.name, "Line 4 Pi");
    assert.equal(connectCall.out.body.url, "https://line4.iiothub.net");
    assert.equal(connectCall.out.body.portalUrl, "https://app.nr-connect.com");
    assert.equal(connectCall.out.body.instanceId, "inst_test01");
    assert.equal(connectCall.out.body.connector, "connecting");
    assert.equal(connectCall.out.body.checkIn.state, "ok");
    assert.ok(connectCall.out.body.checkIn.at);

    h.emitDaemonState("connected");
    const statusCall = invokeMockRes();
    h.routes.get.get("/nr-connect/status")({}, statusCall.res);
    assert.equal(statusCall.out.body.connector, "connected");

    const serialized = JSON.stringify(statusCall.out.body);
    assert.equal(serialized.includes("cf_secret_key_never_expose"), false);
    assert.equal(serialized.includes("hmac_secret_never_expose"), false);
    assert.equal(serialized.includes("nrc_"), false);
    assert.equal(serialized.includes("rawToken"), false);
    assert.equal(serialized.includes("sharedSecret"), false);
    assert.equal(serialized.includes("cfTunnelToken"), false);

    // Verify flows:started publishes updated page snapshot and performs check-in
    const commsBeforeFlows = h.commsEvents.length;
    await h.manager.handleFlowsStarted();
    assert.ok(h.commsEvents.length >= commsBeforeFlows + 2);
  } finally {
    h.cleanup();
  }
});

test("connectionManager: rejects malformed code and 401/403/404 without writing .nr-connect.json or disrupting active config", async () => {
  const h = createManagerHarness();
  try {
    const badDecode = await h.manager.connect("not-a-valid-code");
    assert.equal(badDecode.status, 400);
    const configPath = path.join(h.tmpDir, ".nr-connect.json");
    assert.equal(fs.existsSync(configPath), false);

    const okConnect = await h.manager.connect(h.sampleRawToken);
    assert.equal(okConnect.status, 200);
    assert.equal(fs.existsSync(configPath), true);
    const savedBefore = fs.readFileSync(configPath, "utf8");

    const replacementCode = encodeCompositeToken({
      tunnelId: "inst_other99",
      cfTunnelToken: "cf_other",
      sharedSecret: "sec_other",
      apiUrl: "https://app.nr-connect.com",
    });

    for (const httpStatus of [401, 403, 404]) {
      const hReject = createManagerHarness({
        syncPortal: async () => {
          const err = new Error(`HTTP ${httpStatus}`);
          err.status = httpStatus;
          throw err;
        },
      });
      try {
        const rejectConfigPath = path.join(hReject.tmpDir, ".nr-connect.json");
        fs.writeFileSync(
          rejectConfigPath,
          JSON.stringify({ rawToken: h.sampleRawToken, requireSecureAccess: false })
        );
        const rejectOutcome = await hReject.manager.connect(replacementCode);
        assert.equal(rejectOutcome.status, 400);
        assert.equal(rejectOutcome.error, USER_ERRORS.INVALID_CODE);
        assert.equal(hReject.getSpawnedCount(), 0);
        assert.equal(JSON.parse(fs.readFileSync(rejectConfigPath, "utf8")).rawToken, h.sampleRawToken);
      } finally {
        hReject.cleanup();
      }
    }

    assert.equal(fs.readFileSync(configPath, "utf8"), savedBefore);
  } finally {
    h.cleanup();
  }
});

test("connectionManager: saves and starts when portal is unreachable (network/5xx) during connect", async () => {
  const h = createManagerHarness({
    syncPortal: async () => {
      throw new TypeError("fetch failed: ECONNREFUSED");
    },
  });
  try {
    const outcome = await h.manager.connect(h.sampleRawToken);
    assert.equal(outcome.status, 200);
    assert.equal(outcome.body.connected, true);
    assert.equal(outcome.body.checkIn.state, "unreachable");
    assert.equal(outcome.body.checkIn.at, null);
    assert.equal(h.getSpawnedCount(), 1);
    assert.equal(fs.existsSync(path.join(h.tmpDir, ".nr-connect.json")), true);
  } finally {
    h.cleanup();
  }
});

test("connectionManager: runtime 401/403/404 during active heartbeat keeps config running and flags code invalid", async () => {
  let failSync = false;
  const h = createManagerHarness({
    syncPortal: async () => {
      if (failSync) {
        const err = new Error("Portal revoked");
        err.status = 403;
        throw err;
      }
      return {
        ok: true,
        pagesCount: 1,
        response: {
          ok: true,
          requireSecureAccess: true,
          name: "Boiler Room",
          url: "https://boiler.iiothub.net",
        },
      };
    },
  });
  try {
    await h.manager.connect(h.sampleRawToken);
    h.emitDaemonState("connected");
    assert.equal(h.manager.getStatus().checkIn.state, "ok");

    failSync = true;
    await h.manager.checkInNow();
    const afterInvalid = h.manager.getStatus();
    assert.equal(afterInvalid.connected, true);
    assert.equal(afterInvalid.checkIn.state, "invalid");
    assert.ok(afterInvalid.checkIn.at);
    assert.ok(h.manager.getActiveConfig());
    assert.equal(fs.existsSync(path.join(h.tmpDir, ".nr-connect.json")), true);
  } finally {
    h.cleanup();
  }
});

test("connectionManager: env-managed returns 409 on connect and disconnect", async () => {
  const envCode = encodeCompositeToken({
    tunnelId: "inst_env01",
    cfTunnelToken: "cf_env",
    sharedSecret: "sec_env",
    apiUrl: "https://app.nr-connect.com",
  });
  const h = createManagerHarness({
    env: { NR_CONNECT_TOKEN: envCode, NR_CONNECT_REQUIRE_SECURE_ACCESS: "true" },
    syncPortal: async () => {
      throw new Error("offline");
    },
  });
  try {
    await h.manager.init();
    assert.equal(h.manager.getStatus().connected, true);
    assert.equal(h.manager.getStatus().managedByEnv, true);
    assert.equal(h.manager.getStatus().requireSecureAccess, true);
    assert.equal(fs.existsSync(path.join(h.tmpDir, ".nr-connect.json")), false);

    const connectCall = invokeMockRes();
    await h.routes.post.get("/nr-connect/connect")({ body: { code: h.sampleRawToken } }, connectCall.res);
    assert.equal(connectCall.out.statusCode, 409);

    const disconnectCall = invokeMockRes();
    h.routes.post.get("/nr-connect/disconnect")({}, disconnectCall.res);
    assert.equal(disconnectCall.out.statusCode, 409);
    assert.equal(h.manager.getStatus().connected, true);
  } finally {
    h.cleanup();
  }
});

test("connectionManager: disconnect stops daemon, deletes .nr-connect.json, clears config, and disables LAN lockdown", async () => {
  const adminRoutes = [];
  const h = createManagerHarness({
    syncPortal: async () => ({
      ok: true,
      pagesCount: 1,
      response: {
        ok: true,
        requireSecureAccess: true,
        name: "Protected Pi",
        url: "https://protected.iiothub.net",
      },
    }),
  });
  try {
    h.mockRED.httpAdmin.use = (mw) => adminRoutes.push(mw);
    installAdminInterceptor(h.mockRED, h.manager.getActiveConfig);
    const adminMw = adminRoutes[0];
    assert.equal(typeof adminMw, "function");

    await h.manager.connect(h.sampleRawToken);
    assert.equal(h.manager.getStatus().requireSecureAccess, true);
    assert.equal(fs.existsSync(path.join(h.tmpDir, ".nr-connect.json")), true);

    let blockedStatus = 0;
    adminMw(
      { headers: {}, socket: { remoteAddress: "192.168.1.50" } },
      { status(code) { blockedStatus = code; return { json() {} }; } },
      () => { throw new Error("should be blocked"); }
    );
    assert.equal(blockedStatus, 403);

    const disconnectCall = invokeMockRes();
    h.routes.post.get("/nr-connect/disconnect")({}, disconnectCall.res);
    assert.equal(disconnectCall.out.statusCode, 200);
    assert.equal(disconnectCall.out.body.connected, false);
    assert.equal(disconnectCall.out.body.connector, "not_connected");
    assert.equal(h.getStoppedCount(), 1);
    assert.equal(h.manager.getActiveConfig(), null);
    assert.equal(fs.existsSync(path.join(h.tmpDir, ".nr-connect.json")), false);

    let allowedAfterDisconnect = false;
    adminMw(
      { headers: {}, socket: { remoteAddress: "192.168.1.50" } },
      { status() { throw new Error("unexpected 403 after disconnect"); } },
      () => { allowedAfterDisconnect = true; }
    );
    assert.equal(allowedAfterDisconnect, true);
  } finally {
    h.cleanup();
  }
});

test("sidebar & runtime copy: zero banned technical jargon in STRINGS or USER_ERRORS", () => {
  const banned = [
    /\btunnel\b/i,
    /\bkv\b/i,
    /\bingress\b/i,
    /\bhmac\b/i,
    /\bjwt\b/i,
    /\btoken\b/i,
    /\bacl\b/i,
    /\brbac\b/i,
    /\bcname\b/i,
    /\bdns\b/i,
    /cloudflared/i,
    /cloudflare/i,
    /\bworker\b/i,
    /webhook bypass/i,
    /nrc_/i,
    /sharedsecret/i,
    /provisioning/i,
  ];

  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const stringsMatch = html.match(/const STRINGS = (\{[\s\S]*?\r?\n[ \t]*\});/);
  assert.ok(stringsMatch, "STRINGS block missing from index.html");

  const stringsObj = new Function(`return (${stringsMatch[1]});`)();
  for (const [key, val] of Object.entries(stringsObj)) {
    for (const pat of banned) {
      assert.equal(pat.test(val), false, `Banned pattern ${pat} matched STRINGS.${key}: "${val}"`);
    }
  }
  for (const [key, val] of Object.entries(USER_ERRORS)) {
    for (const pat of banned) {
      assert.equal(pat.test(val), false, `Banned pattern ${pat} matched USER_ERRORS.${key}: "${val}"`);
    }
  }

  // Also verify index.html has valid JS syntax, scoped styling, and registers nr-connect tab
  const scriptMatch = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, "<script> block missing from index.html");
  new vm.Script(scriptMatch[1]);
  assert.equal(/<\/?(html|body|meta)\b|:root\b/i.test(html), false);
  assert.ok(html.includes('id: "nr-connect"'));
});

test("plugin entrypoint: registers plugin, D2 auth hook, flows:started listener, and /nr-connect/* routes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-entrypoint-"));
  const registeredPlugins = new Map();
  const registeredEvents = new Map();
  const routes = { get: [], post: [] };

  const mockRED = {
    settings: { userDir: tmpDir },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    nodes: { eachNode() {} },
    comms: { publish() {} },
    events: {
      on(evt, fn) {
        registeredEvents.set(evt, fn);
      },
    },
    plugins: {
      registerPlugin(id, def) {
        registeredPlugins.set(id, def);
      },
    },
    auth: {
      needsPermission: () => (_req, _res, next) => next(),
    },
    httpAdmin: {
      get(routePath) {
        routes.get.push(routePath);
      },
      post(routePath) {
        routes.post.push(routePath);
      },
      use() {},
    },
    httpNode: {
      use() {},
    },
  };

  try {
    const registerRuntimePlugin = require("../index");
    registerRuntimePlugin(mockRED);

    assert.equal(registeredPlugins.has("nr-connect"), true);
    assert.equal(registeredPlugins.has("nr-connect-d2-auth"), true);
    assert.equal(registeredEvents.has("flows:started"), true);

    assert.deepEqual(routes.get, ["/nr-connect/status", "/nr-connect/diagnostics", "/nr-connect/qr"]);
    assert.deepEqual(routes.post, [
      "/nr-connect/connect",
      "/nr-connect/disconnect",
      "/nr-connect/check-in",
      "/nr-connect/update-connector",
    ]);

    registeredPlugins.get("nr-connect").onadd();
    registeredPlugins.get("nr-connect").onremove();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("connectionManager: tolerates uninitialized RED.nodes.eachNode during early onadd boot", async () => {
  const h = createManagerHarness({
    env: {
      NR_CONNECT_TOKEN: encodeCompositeToken({
        tunnelId: "inst_boot01",
        cfTunnelToken: "cf_boot",
        sharedSecret: "sec_boot",
        apiUrl: "https://app.nr-connect.com",
      }),
    },
  });
  let flowsStarted = false;
  h.mockRED.nodes.eachNode = (cb) => {
    if (!flowsStarted) {
      throw new TypeError("Cannot read properties of null (reading 'allNodes')");
    }
    cb({ id: "p_boot", type: "ui-page", name: "Boot Page", path: "/boot", icon: "home" });
  };
  try {
    await h.manager.init();
    assert.equal(h.manager.getStatus().connected, true);
    assert.deepEqual(h.manager.getStatus().pages, []);

    flowsStarted = true;
    await h.manager.handleFlowsStarted();
    assert.deepEqual(h.manager.getStatus().pages, [
      { id: "p_boot", name: "Boot Page", path: "/boot" },
    ]);
  } finally {
    h.cleanup();
  }
});


test("pushAgent & expressInterceptor: serves _fcm/config, SW fallback, and relays authenticated _fcm/register", async () => {
  const pushAgent = require("../lib/pushAgent");
  const { PassThrough } = require("node:stream");

  pushAgent.clearPushConfigCache();
  const secret = "push_test_secret_64_bytes";
  const rawToken = encodeCompositeToken({
    tunnelId: "inst_push01",
    cfTunnelToken: "cf_tok",
    sharedSecret: secret,
    apiUrl: "https://app.nr-connect.com",
  });

  const fetchCalls = [];
  const mockFetch = async (url, init = {}) => {
    fetchCalls.push({ url, init });
    if (url.endsWith("/api/push/config")) {
      return new Response(
        JSON.stringify({
          configured: true,
          firebaseConfig: { apiKey: "k", authDomain: "a", projectId: "p", appId: "id", messagingSenderId: "123" },
          vapidKey: "vapid_123",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.endsWith("/api/push/sw.js")) {
      return new Response("// portal sw", { status: 200 });
    }
    if (url.endsWith("/api/agent/push/register")) {
      return new Response(JSON.stringify({ ok: true, registered: true }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };

  const middleware = createNrConnectMiddleware(
    () => ({
      tunnelId: "inst_push01",
      rawToken,
      sharedSecret: secret,
      apiUrl: "https://app.nr-connect.com",
      requireSecureAccess: false,
    }),
    { warn() {} },
    { fetchImpl: mockFetch }
  );

  const runMiddleware = (req) =>
    new Promise((resolve) => {
      const res = {
        statusCode: 200,
        headers: {},
        body: null,
        setHeader(k, v) {
          this.headers[k.toLowerCase()] = v;
        },
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(data) {
          this.body = data;
          resolve(this);
        },
        send(data) {
          this.body = data;
          resolve(this);
        },
        end(data) {
          this.body = data;
          resolve(this);
        },
      };
      middleware(req, res, () => resolve({ nextCalled: true }));
    });

  // 1. GET /dashboard/_fcm/config (cached on second call)
  const cfg1 = await runMiddleware({ method: "GET", path: "/dashboard/_fcm/config", headers: {} });
  assert.equal(cfg1.statusCode, 200);
  assert.equal(cfg1.body.configured, true);
  assert.equal(cfg1.body.vapidKey, "vapid_123");

  const cfg2 = await runMiddleware({ method: "GET", path: "/dashboard/_fcm/config", headers: {} });
  assert.equal(cfg2.statusCode, 200);
  assert.equal(fetchCalls.filter((c) => c.url.endsWith("/api/push/config")).length, 1);

  // 2. GET /dashboard/nr-connect-push-sw.js local fallback
  const swRes = await runMiddleware({ method: "GET", path: "/dashboard/nr-connect-push-sw.js", headers: {} });
  assert.equal(swRes.statusCode, 200);
  assert.equal(swRes.body, "// portal sw");

  // 3. POST /dashboard/_fcm/register requires verified X-NR-Connect-User
  const unauthReg = await runMiddleware({
    method: "POST",
    path: "/dashboard/_fcm/register",
    headers: {},
    body: { token: "fcm_token_value_12345" },
  });
  assert.equal(unauthReg.statusCode, 401);

  // 4. POST /dashboard/_fcm/register with signed worker headers forwards Bearer nrc_ to portal
  const signedHeaders = signHeaders(
    secret,
    { userId: "uid_op", email: "op@example.com", role: "operator" },
    ["page_1"],
    Date.now(),
    { tunnelId: "inst_push01", method: "POST", pathname: "/dashboard/_fcm/register" }
  );
  const streamReq = new PassThrough();
  streamReq.method = "POST";
  streamReq.path = "/dashboard/_fcm/register";
  streamReq.headers = signedHeaders;
  const regPromise = runMiddleware(streamReq);
  streamReq.end(JSON.stringify({ token: "fcm_token_value_12345" }));

  const regRes = await regPromise;
  assert.equal(regRes.statusCode, 200);
  assert.equal(regRes.body.registered, true);
  const regCall = fetchCalls.find((c) => c.url.endsWith("/api/agent/push/register"));
  assert.equal(regCall.init.headers.Authorization, `Bearer ${rawToken}`);
  assert.deepEqual(JSON.parse(regCall.init.body), {
    tunnelId: "inst_push01",
    token: "fcm_token_value_12345",
    email: "op@example.com",
    uid: "uid_op",
    userAgent: null,
  });
});

test("custom nodes: nr-connect-notify builds payload & sends via portal, ui-nr-connect-profile registers widget src", async () => {
  const pushAgent = require("../lib/pushAgent");
  const registerNotifyNode = require("../nodes/nr-connect-notify");
  const registerUiProfileNode = require("../nodes/ui-nr-connect-profile");

  const rawToken = encodeCompositeToken({
    tunnelId: "inst_node01",
    cfTunnelToken: "cf_tok",
    sharedSecret: "sec_node",
    apiUrl: "https://app.nr-connect.com",
  });
  pushAgent.setActiveConfigProvider(() => ({
    tunnelId: "inst_node01",
    rawToken,
    apiUrl: "https://app.nr-connect.com",
  }));

  const originalFetch = globalThis.fetch;
  let capturedSendBody = null;
  globalThis.fetch = async (url, init) => {
    if (url.endsWith("/api/agent/push/send")) {
      capturedSendBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({ ok: true, sentCount: 2, failedCount: 0, removedCount: 0, targetedUsersCount: 2 }),
        { status: 200 }
      );
    }
    return new Response("not found", { status: 404 });
  };

  try {
    const registeredTypes = new Map();
    const widgetsMap = new Map();
    const fakeRED = {
      util: {
        evaluateNodeProperty(val, type, _node, msg, cb) {
          if (type === "msg") return cb(null, msg[val]);
          return cb(null, val);
        },
      },
      nodes: {
        createNode(node, cfg) {
          node.id = cfg.id || "n_1";
          node._handlers = {};
          node._statuses = [];
          node.on = (evt, fn) => {
            node._handlers[evt] = fn;
          };
          node.status = (s) => {
            node._statuses.push(s);
          };
          node.error = (err) => {
            throw err;
          };
        },
        registerType(type, ctor) {
          registeredTypes.set(type, ctor);
        },
        getNode(id) {
          if (id !== "grp_1") return null;
          return {
            getBase() {
              return { ui: { widgets: widgetsMap } };
            },
            register(wNode, cfg, evts) {
              widgetsMap.set(wNode.id, { id: wNode.id, props: cfg, hooks: evts, src: undefined });
            },
          };
        },
      },
    };

    registerNotifyNode(fakeRED);
    registerUiProfileNode(fakeRED);

    // 1. Test nr-connect-notify
    const NotifyCtor = registeredTypes.get("nr-connect-notify");
    const notifyNode = new NotifyCtor({
      id: "n_notify",
      title: "Boiler Alert",
      titleType: "str",
      body: "payload",
      bodyType: "msg",
      pageId: "page_hvac",
      target: "all",
      tag: "boiler",
      urgency: "high",
      requireInteraction: true,
    });

    let emittedMsg = null;
    await new Promise((resolve, reject) => {
      notifyNode._handlers.input(
        { payload: "Temp 99C", topic: "hvac" },
        (out) => {
          emittedMsg = out;
        },
        (err) => (err ? reject(err) : resolve())
      );
    });

    assert.equal(capturedSendBody.tunnelId, "inst_node01");
    assert.equal(capturedSendBody.title, "Boiler Alert");
    assert.equal(capturedSendBody.body, "Temp 99C");
    assert.equal(capturedSendBody.pageId, "page_hvac");
    assert.equal(capturedSendBody.urgency, "high");
    assert.equal(capturedSendBody.requireInteraction, true);
    assert.equal(emittedMsg.pushResult.sentCount, 2);
    assert.equal(notifyNode._statuses.at(-1).text, "sent (2 devices)");

    // 2. Test ui-nr-connect-profile widget metadata registration
    const UiProfileCtor = registeredTypes.get("ui-nr-connect-profile");
    new UiProfileCtor({ id: "w_profile", placement: "group", group: "grp_1", showPushToggle: true });
    const widgetEntry = widgetsMap.get("w_profile");
    assert.equal(widgetEntry.src.package, "@nr-connect/node-red");
    assert.equal(widgetEntry.src.name, "ui-nr-connect-profile");
    assert.equal(widgetEntry.src.src, "ui-nr-connect-profile.umd.js");
    assert.equal(widgetEntry.src.component, "UINrConnectProfile");
    assert.equal(fs.existsSync(path.join(widgetEntry.src.path, "resources", widgetEntry.src.src)), true);
  } finally {
    globalThis.fetch = originalFetch;
    pushAgent.setActiveConfigProvider(null);
  }
});

test("binaryManager: verifies SHA-256 checksums, smoke-tests staged binaries, swaps atomically, and protects system PATH binaries", async () => {
  const {
    compareVersions,
    parseVersionString,
    verifySha256,
    ensureCloudflaredBinary,
    updateCloudflaredBinary,
    readBinaryMetadata,
  } = require("../lib/binaryManager");

  assert.equal(parseVersionString("cloudflared version 2026.11.0 (built 2026-11-01)"), "2026.11.0");
  assert.equal(compareVersions("2026.10.0", "2026.11.0"), -1);
  assert.equal(compareVersions("2026.11.0", "2026.11.0"), 0);
  assert.equal(compareVersions("0.2.0", "0.1.0"), 1);

  const goodBytes = Buffer.from("#!/bin/sh\necho cloudflared version 2026.11.0\n", "utf8");
  const goodSha = crypto.createHash("sha256").update(goodBytes).digest("hex");
  assert.equal(verifySha256(goodBytes, goodSha), goodSha);
  assert.throws(() => verifySha256(Buffer.from("tampered"), goodSha), /checksum verification failed/i);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-bin-mgr-"));
  try {
    const manifestV1 = {
      version: "2026.11.0",
      baseUrl: "https://github.com/cloudflare/cloudflared/releases/download/2026.11.0",
      assets: {
        "linux-x64": {
          filename: "cloudflared-linux-amd64",
          binName: "cloudflared",
          isTgz: false,
          sha256: goodSha,
        },
      },
    };

    const execStubFor = (reportedVer) => (bin, args) => {
      if (bin === "cloudflared") {
        throw new Error("not on PATH");
      }
      if (args && args[0] === "--version") {
        return `cloudflared version ${reportedVer}\n`;
      }
      return "";
    };

    // 1. Corrupt download is rejected before touching target bin path
    await assert.rejects(
      () =>
        ensureCloudflaredBinary(
          tmpDir,
          { info() {}, warn() {}, error() {} },
          {
            platform: "linux",
            arch: "x64",
            manifest: manifestV1,
            execFileSyncImpl: execStubFor("2026.11.0"),
            fetchImpl: async () => new Response(Buffer.from("corrupt-bytes"), { status: 200 }),
          }
        ),
      /checksum verification failed/i
    );
    assert.equal(fs.existsSync(path.join(tmpDir, "bin", "cloudflared")), false);

    // 2. Valid download verifies SHA-256, smoke-checks, promotes, and writes metadata
    const binPath = await ensureCloudflaredBinary(
      tmpDir,
      { info() {}, warn() {}, error() {} },
      {
        platform: "linux",
        arch: "x64",
        manifest: manifestV1,
        execFileSyncImpl: execStubFor("2026.11.0"),
        fetchImpl: async () => new Response(goodBytes, { status: 200 }),
      }
    );
    assert.equal(binPath, path.join(tmpDir, "bin", "cloudflared"));
    assert.equal(readBinaryMetadata(tmpDir).version, "2026.11.0");

    // 3. Failed smoke-check during update preserves existing installed binary
    const v2BadBytes = Buffer.from("broken-binary", "utf8");
    const v2BadSha = crypto.createHash("sha256").update(v2BadBytes).digest("hex");
    let stopCalledOnFail = false;
    await assert.rejects(
      () =>
        updateCloudflaredBinary(
          tmpDir,
          { info() {}, warn() {}, error() {} },
          {
            platform: "linux",
            arch: "x64",
            manifest: {
              version: "2026.12.0",
              baseUrl: "https://github.com/cloudflare/cloudflared/releases/download/2026.12.0",
              assets: {
                "linux-x64": {
                  filename: "cloudflared-linux-amd64",
                  binName: "cloudflared",
                  isTgz: false,
                  sha256: v2BadSha,
                },
              },
            },
            execFileSyncImpl: (bin, args) => {
              if (bin === "cloudflared") throw new Error("not on PATH");
              if (args?.[0] === "--version") throw new Error("exec failed");
              return "";
            },
            stopDaemon: async () => {
              stopCalledOnFail = true;
            },
            fetchImpl: async () => new Response(v2BadBytes, { status: 200 }),
          }
        ),
      /smoke check/i
    );
    assert.equal(stopCalledOnFail, false);
    assert.equal(fs.readFileSync(binPath, "utf8"), goodBytes.toString("utf8"));

    // 4. Valid update calls stopDaemon before swap and writes updated metadata
    const v2GoodBytes = Buffer.from("#!/bin/sh\necho cloudflared version 2026.12.0\n", "utf8");
    const v2GoodSha = crypto.createHash("sha256").update(v2GoodBytes).digest("hex");
    let stopCalled = 0;
    const updResult = await updateCloudflaredBinary(
      tmpDir,
      { info() {}, warn() {}, error() {} },
      {
        platform: "linux",
        arch: "x64",
        manifest: {
          version: "2026.12.0",
          baseUrl: "https://github.com/cloudflare/cloudflared/releases/download/2026.12.0",
          assets: {
            "linux-x64": {
              filename: "cloudflared-linux-amd64",
              binName: "cloudflared",
              isTgz: false,
              sha256: v2GoodSha,
            },
          },
        },
        execFileSyncImpl: execStubFor("2026.12.0"),
        stopDaemon: async () => {
          stopCalled += 1;
        },
        fetchImpl: async () => new Response(v2GoodBytes, { status: 200 }),
      }
    );
    assert.equal(stopCalled, 1);
    assert.equal(updResult.updated, true);
    assert.equal(updResult.version, "2026.12.0");
    assert.equal(readBinaryMetadata(tmpDir).version, "2026.12.0");
    assert.equal(fs.readFileSync(binPath, "utf8"), v2GoodBytes.toString("utf8"));

    // 5. Refuses to overwrite system binary on PATH
    const sysResult = await updateCloudflaredBinary(
      tmpDir,
      { info() {}, warn() {}, error() {} },
      {
        platform: "linux",
        arch: "x64",
        execFileSyncImpl: (bin) => (bin === "cloudflared" ? "cloudflared version 2026.10.0" : ""),
      }
    );
    assert.equal(sysResult.updated, false);
    assert.equal(sysResult.reason, "system_managed");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("TunnelDaemon: stopAndWait resolves on child exit and restartWithBinary swaps binary path", async () => {
  const { TunnelDaemon } = require("../lib/tunnelDaemon");
  const children = [];
  const states = [];

  const daemon = new TunnelDaemon({
    binaryPath: "/tmp/bin/v1",
    cfTunnelToken: "tok_123",
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    onStatusChange: (s) => states.push(s.state),
    spawnImpl(bin, args) {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.pid = 1000 + children.length;
      child.exitCode = null;
      child.signalCode = null;
      child.killed = false;
      child.binaryPath = bin;
      child.args = args;
      child.kill = () => {
        child.killed = true;
        queueMicrotask(() => {
          child.exitCode = 0;
          child.emit("exit", 0, null);
        });
      };
      children.push(child);
      return child;
    },
  });

  daemon.start();
  assert.equal(children.length, 1);
  assert.equal(children[0].binaryPath, "/tmp/bin/v1");
  assert.ok(children[0].args.includes("--no-autoupdate"));

  await daemon.restartWithBinary("/tmp/bin/v2");
  assert.equal(children[0].killed, true);
  assert.equal(children.length, 2);
  assert.equal(children[1].binaryPath, "/tmp/bin/v2");
  await daemon.stopAndWait();
  assert.equal(states.at(-1), "stopped");
});

test("connectionManager & pageSyncAgent: reports versions, surfaces update advisories, and handles /nr-connect/update-connector", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-update-mgr-"));
  const managedPath = path.join(tmpDir, "bin", "cloudflared");
  const routes = { get: new Map(), post: new Map() };
  const spawnedBinaries = [];
  const syncPayloads = [];
  let currentConnectorVer = "2026.10.0";
  let sourceKind = "managed";

  const mockRED = {
    version: () => "5.0.9",
    settings: { userDir: tmpDir },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    nodes: { eachNode() {} },
    comms: { publish() {} },
    auth: { needsPermission: () => (_req, _res, next) => next() },
    httpAdmin: {
      get(p, _auth, fn) {
        routes.get.set(p, fn);
      },
      post(p, _auth, fn) {
        routes.post.set(p, fn);
      },
    },
  };

  const sampleToken = encodeCompositeToken({
    tunnelId: "inst_upd01",
    cfTunnelToken: "cf_tok",
    sharedSecret: "sec_upd",
    apiUrl: "https://app.nr-connect.com",
  });

  const manager = createConnectionManager({
    RED: mockRED,
    userDir: tmpDir,
    pluginVersion: "0.1.0",
    ensureBinary: async () => managedPath,
    resolveBinaryInfo: () => ({
      path: sourceKind === "system" ? "cloudflared" : managedPath,
      source: sourceKind,
      version: currentConnectorVer,
    }),
    updateBinary: async (_dir, _log, opts) => {
      if (sourceKind === "system") {
        return { updated: false, reason: "system_managed", binaryPath: "cloudflared", version: currentConnectorVer };
      }
      await opts.stopDaemon?.();
      currentConnectorVer = "2026.11.0";
      return { updated: true, reason: "updated", binaryPath: managedPath, version: currentConnectorVer, sha256: "a".repeat(64) };
    },
    spawnDaemon: (opts) => {
      spawnedBinaries.push(opts.binaryPath);
      opts.onStatusChange({ state: "connected" });
      return {
        stop() {},
        async stopAndWait() {},
      };
    },
    syncPortal: async (_red, _cfg, extra) => {
      syncPayloads.push(extra);
      return {
        ok: true,
        pagesCount: 0,
        response: {
          ok: true,
          tunnelId: "inst_upd01",
          status: "online",
          requireSecureAccess: false,
          updates: {
            plugin: { latest: "0.2.0", minimum: "0.1.0" },
            connector: {
              latest: "2026.11.0",
              minimum: "2026.10.0",
              asset: {
                filename: "cloudflared-linux-amd64",
                url: "https://example.invalid/cloudflared",
                binName: "cloudflared",
                isTgz: false,
                sha256: "b".repeat(64),
              },
            },
          },
        },
      };
    },
  });

  registerAdminRoutes(mockRED, manager);

  try {
    await manager.connect(sampleToken);
    const before = manager.getStatus();
    assert.equal(before.versions.plugin, "0.1.0");
    assert.equal(before.versions.connector, "2026.10.0");
    assert.equal(before.versions.connectorSource, "managed");
    assert.equal(before.updates.plugin.available, true);
    assert.equal(before.updates.plugin.required, false);
    assert.equal(before.updates.connector.available, true);
    assert.equal(before.updates.connector.canSelfUpdate, true);

    const updCall = invokeMockRes();
    await routes.post.get("/nr-connect/update-connector")({}, updCall.res);
    assert.equal(updCall.out.statusCode, 200);
    assert.equal(updCall.out.body.versions.connector, "2026.11.0");
    assert.equal(updCall.out.body.updates.connector.available, false);
    assert.equal(spawnedBinaries.length, 2);
    assert.equal(syncPayloads.at(-1).connectorVersion, "2026.11.0");
    assert.equal(syncPayloads.at(-1).pluginVersion, "0.1.0");

    // System-managed connector refuses self-update with 409
    sourceKind = "system";
    await manager.checkInNow();
    const sysCall = invokeMockRes();
    await routes.post.get("/nr-connect/update-connector")({}, sysCall.res);
    assert.equal(sysCall.out.statusCode, 409);
  } finally {
    manager.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("connectionManager: auto-updates managed connector once when NR_CONNECT_AUTO_UPDATE_CONNECTOR=true without retry loops", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-autoupd-"));
  const managedPath = path.join(tmpDir, "bin", "cloudflared");
  let updateCalls = 0;
  let shouldFailUpdate = true;

  const mockRED = {
    version: () => "5.0.9",
    settings: { userDir: tmpDir },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    nodes: { eachNode() {} },
    comms: { publish() {} },
  };

  const token = encodeCompositeToken({
    tunnelId: "inst_auto01",
    cfTunnelToken: "cf_tok",
    sharedSecret: "sec_auto",
    apiUrl: "https://app.nr-connect.com",
  });

  const manager = createConnectionManager({
    RED: mockRED,
    userDir: tmpDir,
    env: { NR_CONNECT_AUTO_UPDATE_CONNECTOR: "true" },
    pluginVersion: "0.1.0",
    ensureBinary: async () => managedPath,
    resolveBinaryInfo: () => ({
      path: managedPath,
      source: "managed",
      version: "2026.10.0",
    }),
    updateBinary: async (_dir, _log, opts) => {
      updateCalls += 1;
      await opts.stopDaemon?.();
      if (shouldFailUpdate) {
        throw new Error("network timeout");
      }
      return {
        updated: true,
        reason: "updated",
        binaryPath: managedPath,
        version: "2026.11.0",
        sha256: "a".repeat(64),
      };
    },
    spawnDaemon: (opts) => {
      opts.onStatusChange({ state: "connected" });
      return { stop() {}, async stopAndWait() {} };
    },
    syncPortal: async () => ({
      ok: true,
      pagesCount: 0,
      response: {
        ok: true,
        tunnelId: "inst_auto01",
        status: "online",
        requireSecureAccess: false,
        updates: {
          plugin: { latest: "0.1.0", minimum: "0.1.0" },
          connector: {
            latest: "2026.11.0",
            minimum: "2026.10.0",
            asset: {
              filename: "cloudflared-linux-amd64",
              url: "https://example.invalid/cloudflared",
              binName: "cloudflared",
              isTgz: false,
              sha256: "b".repeat(64),
            },
          },
        },
      },
    }),
  });

  try {
    await manager.connect(token);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(updateCalls, 1);
    assert.equal(manager.getStatus().updates.connector.error !== null, true);

    // Subsequent syncs for the same version must NOT loop auto-updates
    await manager.checkInNow();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(updateCalls, 1);

    // Manual update can always retry and recover cleanly
    shouldFailUpdate = false;
    const manualRes = await manager.updateConnectorNow();
    assert.equal(manualRes.status, 200);
    assert.equal(updateCalls, 2);
    assert.equal(manualRes.body.versions.connector, "2026.11.0");
    assert.equal(manualRes.body.updates.connector.error, null);
  } finally {
    manager.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("filterDashboardSetupPayload: filters Dashboard 2.0 ui-config object maps without mutating source", () => {
  const uiConfig = {
    meta: {
      wysiwyg: {
        enabled: true,
        page: "p_diag",
        dashboard: "ui_base",
        editKey: "secret_edit_key",
      },
    },
    dashboards: {
      ui_base: { id: "ui_base", name: "Plant", path: "/dashboard" },
    },
    pages: {
      p_overview: { id: "p_overview", name: "Overview", path: "/overview" },
      p_diag: { id: "p_diag", name: "Diagnostics", path: "/diag" },
    },
    groups: {
      g_overview: { id: "g_overview", page: "p_overview", name: "Summary" },
      g_diag: { id: "g_diag", page: "p_diag", name: "Admin" },
    },
    widgets: {
      w_text: { id: "w_text", type: "ui-text", props: { group: "g_overview", page: "", ui: "" } },
      w_btn_diag: { id: "w_btn_diag", type: "ui-button", props: { group: "g_diag", page: "", ui: "" } },
      w_tpl_page: { id: "w_tpl_page", type: "ui-template", props: { group: "", page: "p_diag", ui: "" } },
      w_notify: { id: "w_notify", type: "ui-notification", props: { group: "", page: "", ui: "ui_base" } },
    },
  };

  const filtered = filterDashboardSetupPayload(uiConfig, ["p_overview"]);
  assert.deepEqual(Object.keys(filtered.pages), ["p_overview"]);
  assert.deepEqual(Object.keys(filtered.groups), ["g_overview"]);
  assert.deepEqual(Object.keys(filtered.widgets).sort(), ["w_notify", "w_text"]);
  assert.equal(filtered.meta.wysiwyg.enabled, false);
  assert.equal(filtered.meta.wysiwyg.editKey, null);
  assert.equal(filtered.meta.wysiwyg.page, null);

  // Source object must never be mutated
  assert.deepEqual(Object.keys(uiConfig.pages), ["p_overview", "p_diag"]);
  assert.equal(uiConfig.meta.wysiwyg.enabled, true);
  assert.equal(uiConfig.meta.wysiwyg.editKey, "secret_edit_key");
});

test("expressInterceptor: fails closed on invalid worker signatures (even on loopback) and protects _debug stores", () => {
  const secret = "fail_closed_secret_64_bytes";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-failclosed-"));

  const fakeRED = {
    nodes: {
      eachNode(cb) {
        cb({ id: "ui_base_1", type: "ui-base" });
      },
      getNode(id) {
        if (id === "ui_base_1") {
          return {
            ui: {
              pages: new Map([
                ["p_overview", { id: "p_overview" }],
                ["p_diag", { id: "p_diag" }],
              ]),
              groups: new Map([
                ["g_overview", { id: "g_overview", page: "p_overview" }],
                ["g_diag", { id: "g_diag", page: "p_diag" }],
              ]),
              widgets: new Map([
                ["w_ok", { id: "w_ok", props: { group: "g_overview" } }],
                ["w_secret", { id: "w_secret", props: { group: "g_diag" } }],
              ]),
            },
          };
        }
        return null;
      },
    },
  };

  try {
    const middleware = createNrConnectMiddleware(
      () => ({ tunnelId: "tun_test", sharedSecret: secret, requireSecureAccess: false, userDir: tmpDir }),
      { warn() {} },
      { RED: fakeRED }
    );

    // 1. Invalid signature on loopback 127.0.0.1 must STILL return 403 (fail closed)
    const badHeaders = signHeaders(
      "wrong_secret",
      { userId: "u1", email: "op@example.com", role: "operator" },
      ["*"],
      Date.now(),
      { tunnelId: "tun_test", method: "GET", pathname: "/dashboard" }
    );
    assert.equal(hasWorkerHeaders({ headers: badHeaders }), true);
    let badStatus = 0;
    let badNext = false;
    middleware(
      { method: "GET", path: "/dashboard", originalUrl: "/dashboard", headers: badHeaders, socket: { remoteAddress: "127.0.0.1" } },
      { status(c) { badStatus = c; return { json() {} }; } },
      () => { badNext = true; }
    );
    assert.equal(badNext, false);
    assert.equal(badStatus, 403);

    // 2. Restricted operator cannot inspect _debug/datastore for widget on forbidden page (including uppercase bypass)
    const opHeaders = signHeaders(
      secret,
      { userId: "u1", email: "op@example.com", role: "operator" },
      ["p_overview"],
      Date.now(),
      { tunnelId: "tun_test", method: "GET", pathname: "/dashboard/_debug/datastore/w_secret" }
    );
    let dbgDeniedStatus = 0;
    let dbgDeniedNext = false;
    middleware(
      {
        method: "GET",
        path: "/dashboard/_debug/datastore/w_secret",
        originalUrl: "/dashboard/_debug/datastore/w_secret",
        headers: opHeaders,
        socket: { remoteAddress: "127.0.0.1" },
      },
      { status(c) { dbgDeniedStatus = c; return { json() {} }; } },
      () => { dbgDeniedNext = true; }
    );
    assert.equal(dbgDeniedNext, false);
    assert.equal(dbgDeniedStatus, 403);

    const upperDebugHeaders = signHeaders(
      secret,
      { userId: "u1", email: "op@example.com", role: "operator" },
      ["p_overview"],
      Date.now(),
      { tunnelId: "tun_test", method: "GET", pathname: "/dashboard/_DEBUG/StateStore/w_secret" }
    );
    let upperDbgStatus = 0;
    middleware(
      {
        method: "GET",
        path: "/dashboard/_DEBUG/StateStore/w_secret",
        originalUrl: "/dashboard/_DEBUG/StateStore/w_secret",
        headers: upperDebugHeaders,
        socket: { remoteAddress: "127.0.0.1" },
      },
      { status(c) { upperDbgStatus = c; return { json() {} }; } },
      () => { throw new Error("uppercase _DEBUG bypass must be blocked"); }
    );
    assert.equal(upperDbgStatus, 403);

    // 3. Restricted operator CAN inspect _debug/datastore for widget on permitted page
    const okDbgHeaders = signHeaders(
      secret,
      { userId: "u1", email: "op@example.com", role: "operator" },
      ["p_overview"],
      Date.now(),
      { tunnelId: "tun_test", method: "GET", pathname: "/dashboard/_debug/statestore/w_ok" }
    );
    let dbgAllowedNext = false;
    middleware(
      {
        method: "GET",
        path: "/dashboard/_debug/statestore/w_ok",
        originalUrl: "/dashboard/_debug/statestore/w_ok",
        headers: okDbgHeaders,
        socket: { remoteAddress: "127.0.0.1" },
      },
      { status() { throw new Error("unexpected status"); } },
      () => { dbgAllowedNext = true; }
    );
    assert.equal(dbgAllowedNext, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Dashboard 2.0 integration: enforces page access on Socket.IO ui-config, live broadcasts, widget actions, and msg._client.user", async () => {
  const http = require("node:http");
  const express = require("express");
  const registerUiBase = require("@flowfuse/node-red-dashboard/nodes/config/ui_base.js");
  const registerUiPage = require("@flowfuse/node-red-dashboard/nodes/config/ui_page.js");
  const registerUiGroup = require("@flowfuse/node-red-dashboard/nodes/config/ui_group.js");
  const registerUiTheme = require("@flowfuse/node-red-dashboard/nodes/config/ui_theme.js");
  const registerUiText = require("@flowfuse/node-red-dashboard/nodes/widgets/ui_text.js");
  const registerUiButton = require("@flowfuse/node-red-dashboard/nodes/widgets/ui_button.js");
  const registerUiTemplate = require("@flowfuse/node-red-dashboard/nodes/widgets/ui_template.js");
  const registerUiNotification = require("@flowfuse/node-red-dashboard/nodes/widgets/ui_notification.js");

  const secret = "integration_dashboard_rbac_secret_64";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-d2-rbac-"));
  const app = express();
  const server = http.createServer(app);
  const events = new EventEmitter();
  const nodeConstructors = new Map();
  const rawConfigs = new Map();
  const liveNodes = new Map();
  const d2Plugins = [];
  const socketUserCache = new Map();

  const pluginConfig = {
    tunnelId: "tun_d2_test",
    sharedSecret: secret,
    requireSecureAccess: true,
    userDir: tmpDir,
  };

  const mockRED = {
    settings: { httpAdminRoot: "/", httpNodeRoot: "/", userDir: tmpDir },
    httpAdmin: express(),
    httpNode: app,
    server,
    log: { info() {}, warn() {}, error() {}, debug() {} },
    events,
    auth: { needsPermission: () => (_req, _res, next) => next() },
    util: {
      cloneMessage(m) {
        return m ? JSON.parse(JSON.stringify(m)) : m;
      },
      evaluateNodeProperty(val, type, _node, msg, cb) {
        const res = type === "msg" && msg ? msg[val] : val;
        if (typeof cb === "function") cb(null, res);
        return res;
      },
    },
    plugins: {
      registerPlugin(id, def) {
        if (def.type === "node-red-dashboard-2") {
          d2Plugins.push({ id, ...def });
        }
      },
      getByType(type) {
        return type === "node-red-dashboard-2" ? d2Plugins : [];
      },
    },
    nodes: {
      registerType(type, ctor) {
        nodeConstructors.set(type, ctor);
      },
      createNode(node, cfg) {
        Object.assign(node, cfg);
        node._handlers = {};
        node.sent = [];
        node.on = (evt, fn) => {
          node._handlers[evt] = fn;
        };
        node.send = (msg) => {
          node.sent.push(msg);
        };
        node.log = () => {};
        node.warn = () => {};
        node.error = () => {};
        liveNodes.set(node.id, node);
      },
      getNode(id) {
        return liveNodes.get(id) || null;
      },
      eachNode(cb) {
        for (const cfg of rawConfigs.values()) {
          cb(cfg);
        }
      },
    },
  };

  const spawnNode = (cfg) => {
    rawConfigs.set(cfg.id, cfg);
    const Ctor = nodeConstructors.get(cfg.type);
    return new Ctor(cfg);
  };

  function parseEngineIoPayload(rawText) {
    // Engine.IO v4 HTTP polling concatenates packets with U+001E record separator
    return rawText
      .split("\x1e")
      .filter(Boolean)
      .map((pkt) => {
        if (pkt.startsWith("42")) {
          const parsed = JSON.parse(pkt.slice(2));
          return { type: "event", event: parsed[0], args: parsed.slice(1) };
        }
        return { type: "raw", pkt };
      });
  }

  async function connectPollingClient(baseUrl, signFn) {
    const setupRes = await fetch(`${baseUrl}/dashboard/_setup`, {
      headers: signFn("GET", "/dashboard/_setup"),
    });
    let connectionToken = null;
    if (setupRes.ok) {
      const setupBody = await setupRes.json().catch(() => null);
      connectionToken = setupBody?.socketio?.auth?.connectionToken || null;
    }

    const openRes = await fetch(`${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling`, {
      headers: signFn("GET", "/dashboard/socket.io/"),
    });
    assert.equal(openRes.status, 200);
    const openText = await openRes.text();
    const sid = JSON.parse(openText.slice(1)).sid;

    const postRes = await fetch(`${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`, {
      method: "POST",
      headers: signFn("POST", "/dashboard/socket.io/"),
      body: connectionToken ? `40${JSON.stringify({ connectionToken })}` : "40",
    });
    assert.equal(postRes.status, 200);

    const pollEvents = [];
    let socketId = null;
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const pollRes = await fetch(`${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`, {
        headers: signFn("GET", "/dashboard/socket.io/"),
      });
      const txt = await pollRes.text();
      const parsed = parseEngineIoPayload(txt);
      for (const p of parsed) {
        if (p.type === "raw" && p.pkt.startsWith("40")) {
          socketId = JSON.parse(p.pkt.slice(2)).sid;
        }
      }
      pollEvents.push(...parsed.filter((p) => p.type === "event"));
      if (pollEvents.some((e) => e.event === "ui-config")) {
        break;
      }
    }

    return {
      sid,
      socketId,
      events: pollEvents,
      async emit(event, ...args) {
        const packet = `42${JSON.stringify([event, ...args])}`;
        await fetch(`${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`, {
          method: "POST",
          headers: signFn("POST", "/dashboard/socket.io/"),
          body: packet,
        });
      },
      async drain(serverSocket) {
        serverSocket?.emit?.("test:flush");
        const r = await fetch(`${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`, {
          headers: signFn("GET", "/dashboard/socket.io/"),
        });
        const txt = await r.text();
        return parseEngineIoPayload(txt).filter((p) => p.type === "event" && p.event !== "test:flush");
      },
    };
  }

  try {
    // Register Dashboard 2.0 nodes + our plugin hooks
    registerUiBase(mockRED);
    registerUiPage(mockRED);
    registerUiGroup(mockRED);
    registerUiTheme(mockRED);
    registerUiText(mockRED);
    registerUiButton(mockRED);
    registerUiTemplate(mockRED);
    registerUiNotification(mockRED);

    const deps = {
      RED: mockRED,
      getPluginConfig: () => pluginConfig,
      socketUserCache,
      verifyWorkerHeaders,
      isLocalEscapeHatchActive,
      logger: mockRED.log,
    };
    mockRED.plugins.registerPlugin("nr-connect-d2-auth", {
      type: "node-red-dashboard-2",
      hooks: createDashboardPluginHooks(deps),
    });

    // Build nodes matching flows.seed.json
    const baseNode = spawnNode({ id: "ui_base", type: "ui-base", name: "Demo", path: "/dashboard", includeClientData: true });
    spawnNode({ id: "ui_theme", type: "ui-theme", name: "Default Theme", colors: {}, sizes: {} });
    spawnNode({ id: "p_overview", type: "ui-page", name: "Main Overview", ui: "ui_base", theme: "ui_theme", path: "/overview", order: 1 });
    spawnNode({ id: "p_diag", type: "ui-page", name: "Admin Diagnostics", ui: "ui_base", theme: "ui_theme", path: "/diag", order: 2 });
    spawnNode({ id: "g_overview", type: "ui-group", name: "Summary", page: "p_overview", width: 6, order: 1 });
    spawnNode({ id: "g_diag", type: "ui-group", name: "System Diagnostics", page: "p_diag", width: 6, order: 1 });
    const txtOverview = spawnNode({ id: "w_txt_overview", type: "ui-text", group: "g_overview", name: "Status", label: "Status", order: 1 });
    const btnOverview = spawnNode({ id: "w_btn_overview", type: "ui-button", group: "g_overview", name: "Allowed Btn", label: "Allowed", payload: "ok", payloadType: "str", order: 2 });
    const txtDiag = spawnNode({ id: "w_txt_diag", type: "ui-text", group: "g_diag", name: "Secret Diag", label: "Secret", order: 1 });
    const btnDiag = spawnNode({ id: "w_btn_diag", type: "ui-button", group: "g_diag", name: "Restart", label: "Restart", payload: "restart", payloadType: "str", order: 2 });
    spawnNode({ id: "w_tpl_diag_page", type: "ui-template", templateScope: "widget:page", page: "p_diag", name: "Diag Page Template", format: "<div>secret</div>" });
    spawnNode({ id: "w_notify_site", type: "ui-notification", ui: "ui_base", name: "Site Toast" });

    attachDashboardIoProtection(mockRED, () => pluginConfig, deps);

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Restricted operator connects -> receives ONLY p_overview, g_overview, w_txt_overview, w_btn_overview, w_notify_site
    const signOp = (method, pathname) =>
      signHeaders(
        secret,
        { userId: "u_op", email: "op@example.com", role: "operator" },
        ["p_overview"],
        Date.now(),
        { tunnelId: "tun_d2_test", method, pathname }
      );
    const opClient = await connectPollingClient(baseUrl, signOp);
    const opConfigEvent = opClient.events.find((e) => e.event === "ui-config");
    assert.ok(opConfigEvent, "Operator must receive ui-config");
    const opCfg = opConfigEvent.args[1];
    assert.deepEqual(Object.keys(opCfg.pages), ["p_overview"]);
    assert.deepEqual(Object.keys(opCfg.groups), ["g_overview"]);
    assert.deepEqual(Object.keys(opCfg.widgets).sort(), ["w_btn_overview", "w_notify_site", "w_txt_overview"]);

    // 2. Admin connects -> receives ALL pages, groups, and widgets
    const signAdmin = (method, pathname) =>
      signHeaders(
        secret,
        { userId: "u_admin", email: "admin@example.com", role: "admin" },
        ["*"],
        Date.now(),
        { tunnelId: "tun_d2_test", method, pathname }
      );
    const adminClient = await connectPollingClient(baseUrl, signAdmin);
    const adminConfigEvent = adminClient.events.find((e) => e.event === "ui-config");
    assert.ok(adminConfigEvent, "Admin must receive ui-config");
    assert.deepEqual(Object.keys(adminConfigEvent.args[1].pages).sort(), ["p_diag", "p_overview"]);
    assert.deepEqual(Object.keys(adminConfigEvent.args[1].widgets).sort(), [
      "w_btn_diag",
      "w_btn_overview",
      "w_notify_site",
      "w_tpl_diag_page",
      "w_txt_diag",
      "w_txt_overview",
    ]);

    // 3. Real-time flow input to forbidden widget must NOT reach operator, MUST reach admin
    const opServerSocket = baseNode.uiShared.connections[opClient.socketId];
    const adminServerSocket = baseNode.uiShared.connections[adminClient.socketId];
    assert.ok(opServerSocket);
    assert.ok(adminServerSocket);

    await new Promise((resolve) => txtDiag._handlers.input({ payload: "TOP_SECRET_DIAG_DATA" }, () => {}, resolve));
    await new Promise((resolve) => txtOverview._handlers.input({ payload: "PUBLIC_OVERVIEW_DATA" }, () => {}, resolve));

    const opBroadcasts = await opClient.drain(opServerSocket);
    const adminBroadcasts = await adminClient.drain(adminServerSocket);
    assert.equal(opBroadcasts.some((e) => e.event === "msg-input:w_txt_diag"), false);
    assert.equal(opBroadcasts.some((e) => e.event === "msg-input:w_txt_overview"), true);
    assert.equal(adminBroadcasts.some((e) => e.event === "msg-input:w_txt_diag"), true);

    // 4. Operator cannot trigger forbidden widget-action or widget-load
    await opClient.emit("widget-action", "w_btn_diag", { payload: "restart" });
    await opClient.emit("widget-load", "w_txt_diag");
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(btnDiag.sent.length, 0);
    const opLoadEvents = await opClient.drain(opServerSocket);
    assert.equal(opLoadEvents.some((e) => e.event === "widget-load:w_txt_diag"), false);

    // 5. Operator CAN trigger permitted widget-action and msg._client.user is populated
    await opClient.emit("widget-action", "w_btn_overview", { payload: "ok" });
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(btnOverview.sent.length, 1);
    assert.equal(btnOverview.sent[0]._client.user.email, "op@example.com");
    assert.equal(btnOverview.sent[0]._client.user.role, "operator");

    // 5b. Dashboard onInput hook also enriches msg._client.user from socketUserCache and returns msg
    const inputMsg = { payload: "hi", _client: { socketId: btnOverview.sent[0]._client.socketId } };
    const enrichedMsg = d2Plugins[0].hooks.onInput(inputMsg);
    assert.equal(enrichedMsg._client.user.email, "op@example.com");

    // 6. Redeploy requestEmitConfig() re-emits filtered ui-config to operator
    baseNode.requestEmitConfig();
    await new Promise((r) => setTimeout(r, 400));
    const opReconfig = (await opClient.drain(opServerSocket)).find((e) => e.event === "ui-config");
    assert.ok(opReconfig);
    assert.deepEqual(Object.keys(opReconfig.args[1].pages), ["p_overview"]);

    // 7. Invalid/forged worker signature on Socket.IO is rejected fail-closed even from loopback
    const badPollHeaders = signHeaders(
      "wrong_secret",
      { userId: "u_op", email: "op@example.com", role: "operator" },
      ["*"],
      Date.now(),
      { tunnelId: "tun_d2_test", method: "GET", pathname: "/dashboard/socket.io/" }
    );
    const badPostHeaders = signHeaders(
      "wrong_secret",
      { userId: "u_op", email: "op@example.com", role: "operator" },
      ["*"],
      Date.now(),
      { tunnelId: "tun_d2_test", method: "POST", pathname: "/dashboard/socket.io/" }
    );
    const badConnectionToken = baseNode.uiShared?.connectionTokens?.issue?.({}) || null;
    const badRes = await fetch(`${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling`, { headers: badPollHeaders });
    const badSid = JSON.parse((await badRes.text()).slice(1)).sid;
    await fetch(`${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(badSid)}`, {
      method: "POST",
      headers: badPostHeaders,
      body: badConnectionToken
        ? `40${JSON.stringify({ connectionToken: badConnectionToken })}`
        : "40",
    });
    const badPoll = await fetch(`${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(badSid)}`, { headers: badPollHeaders });
    const badText = await badPoll.text();
    assert.match(badText, /Invalid or expired NR Connect signature/);

    // 8. Non-loopback LAN Socket.IO connection without headers is rejected when requireSecureAccess=true
    const lanAuth = authenticateDashboardSocket(
      { id: "sock_lan", request: { headers: {}, socket: { remoteAddress: "192.168.1.50" } } },
      () => pluginConfig,
      deps
    );
    assert.equal(lanAuth.ok, false);
    assert.match(lanAuth.error.message, /Direct access disabled/);
    assert.equal(isDashboardItemAllowed(mockRED, "w_txt_diag", ["p_overview"]), false);
    assert.equal(isDashboardItemAllowed(mockRED, "w_txt_overview", ["p_overview"]), true);
  } finally {
    const base = liveNodes.get("ui_base");
    if (base?.emitConfigRequested) {
      clearTimeout(base.emitConfigRequested);
      base.emitConfigRequested = null;
    }
    if (base?.uiShared?.ioServer) {
      base.uiShared.ioServer.removeAllListeners();
      base.uiShared.ioServer.disconnectSockets(true);
      server.closeAllConnections?.();
      await new Promise((resolve) => base.uiShared.ioServer.close(() => resolve()));
    } else {
      server.closeAllConnections?.();
    }
    if (server.listening) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("connectionManager: GET /nr-connect/diagnostics returns redacted runtime info without secrets", () => {
  const routes = {};
  const mockRED = {
    version: () => "4.0.9",
    settings: { userDir: fs.mkdtempSync(path.join(os.tmpdir(), "nrc-diag-")) },
    httpAdmin: {
      get: (routePath, _auth, handler) => {
        routes[`GET ${routePath}`] = handler;
      },
      post: (routePath, _auth, handler) => {
        routes[`POST ${routePath}`] = handler;
      },
    },
    log: { info: () => {}, warn: () => {}, error: () => {} },
    comms: { publish: () => {} },
    nodes: { eachNode: () => {} },
  };

  const manager = createConnectionManager({ RED: mockRED });
  registerAdminRoutes(mockRED, manager);

  assert.equal(typeof routes["GET /nr-connect/diagnostics"], "function");

  let payload = null;
  routes["GET /nr-connect/diagnostics"]({}, {
    json: (body) => {
      payload = body;
      return body;
    },
  });

  assert.ok(payload);
  assert.equal(payload.connected, false);
  assert.equal(payload.nodeRedVersion, "4.0.9");
  assert.equal(payload.nodeVersion, process.version);
  assert.equal(payload.platform, process.platform);
  assert.equal(payload.arch, process.arch);
  assert.equal(payload.dashboardPageCount, 0);
  // Ensure no sensitive keys exist in diagnostics payload
  assert.equal("cfTunnelToken" in payload, false);
  assert.equal("sharedSecret" in payload, false);
  assert.equal("rawToken" in payload, false);
  assert.equal("portalUrl" in payload, false);
  assert.equal("url" in payload, false);
  assert.equal("instanceId" in payload, false);
});

test("runtime logs & README: zero infrastructure disclosure", async () => {
  const infraPatterns = [
    /cloudflared/i,
    /cloudflare/i,
    /\bfirebase\b/i,
    /\btunnel\b/i,
    /\bworker\b/i,
    /\bhmac\b/i,
    /cfTunnelToken/i,
    /sharedSecret/i,
    /nrc_/i,
  ];
  const infraSubstrings = ["github.com/cloudflare"];
  function assertNoInfraDisclosure(text, targetLabel) {
    for (const pat of infraPatterns) {
      assert.equal(pat.test(text), false, `Banned pattern ${pat} matched ${targetLabel}`);
    }
    const lower = text.toLowerCase();
    for (const sub of infraSubstrings) {
      assert.equal(lower.includes(sub), false, `Banned substring "${sub}" matched ${targetLabel}`);
    }
  }

  // 1. Static check on published README.md
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
  assertNoInfraDisclosure(readme, "README.md");

  // 2. Static check on all logger.* / RED.log.* call literals across runtime JS files
  const rootDir = path.join(__dirname, "..");
  const runtimeFiles = [
    path.join(rootDir, "index.js"),
    ...fs.readdirSync(path.join(rootDir, "lib")).filter((f) => f.endsWith(".js")).map((f) => path.join(rootDir, "lib", f)),
    ...fs.readdirSync(path.join(rootDir, "nodes")).filter((f) => f.endsWith(".js")).map((f) => path.join(rootDir, "nodes", f)),
  ];

  const logCallRe = /(?:logger|RED\??\.log)\??\.(?:info|warn|error|debug|trace)\??\(([\s\S]*?)\);/g;
  for (const filePath of runtimeFiles) {
    const src = fs.readFileSync(filePath, "utf8");
    let match;
    while ((match = logCallRe.exec(src)) !== null) {
      const argText = match[1];
      assertNoInfraDisclosure(argText, `log call in ${path.basename(filePath)}: ${argText.trim()}`);
    }
  }

  // 3. Dynamic check on emitted runtime logs (system binary, cached binary, daemon errors/output)
  const { ensureCloudflaredBinary } = require("../lib/binaryManager");
  const { TunnelDaemon } = require("../lib/tunnelDaemon");
  const EventEmitter = require("node:events");

  const capturedLogs = [];
  const captureLogger = {
    info: (m) => capturedLogs.push(String(m)),
    warn: (m) => capturedLogs.push(String(m)),
    error: (m) => capturedLogs.push(String(m)),
    debug: (m) => capturedLogs.push(String(m)),
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-log-audit-"));
  try {
    // System binary path
    await ensureCloudflaredBinary(tmpDir, captureLogger, {
      execFileSyncImpl: () => "cloudflared version 2026.11.0\n",
    });

    // Cached binary path
    fs.mkdirSync(path.join(tmpDir, "bin"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "bin", "cloudflared"), "stub");
    await ensureCloudflaredBinary(tmpDir, captureLogger, {
      platform: "linux",
      arch: "x64",
      execFileSyncImpl: () => {
        throw new Error("not on PATH");
      },
    });

    // TunnelDaemon child logs + spawn error mentioning cloudflared + unexpected exit
    let stubChild;
    const daemon = new TunnelDaemon({
      binaryPath: "/usr/local/bin/cloudflared",
      cfTunnelToken: "secret",
      logger: captureLogger,
      spawnImpl: () => {
        stubChild = new EventEmitter();
        stubChild.stdout = new EventEmitter();
        stubChild.stderr = new EventEmitter();
        stubChild.kill = () => {};
        return stubChild;
      },
    });
    daemon.start();
    stubChild.stderr.emit("data", Buffer.from("INF Starting tunnel tunnelID=abc cloudflared\n"));
    stubChild.stderr.emit("data", Buffer.from("INF Registered tunnel connection connIndex=0\n"));
    stubChild.emit("error", new Error("spawn /usr/local/bin/cloudflared ENOENT"));
    daemon.stop();

    daemon.start();
    stubChild.emit("exit", 1, null);
    daemon.stop();

    assert.ok(capturedLogs.length >= 4, "Expected runtime log lines to be captured");
    for (const line of capturedLogs) {
      assertNoInfraDisclosure(line, `emitted log: "${line}"`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("security regressions: fail-closed env lockdown, sync floor, token scrub, httpNode perimeter, remote non-owner guard, and viewer/onSocket RBAC", async () => {
  // 1. Fail-closed when NR_CONNECT_REQUIRE_SECURE_ACCESS=true and pluginConfig is null
  const prevEnvSecure = process.env.NR_CONNECT_REQUIRE_SECURE_ACCESS;
  process.env.NR_CONNECT_REQUIRE_SECURE_ACCESS = "true";
  try {
    const nullNodeMw = createNrConnectMiddleware(() => null, { warn() {} });
    let nodeStatus = null;
    let nodeNext = false;
    nullNodeMw(
      { method: "GET", path: "/dashboard", headers: {}, socket: { remoteAddress: "10.0.0.5" } },
      {
        status(c) {
          nodeStatus = c;
          return { json() {} };
        },
      },
      () => {
        nodeNext = true;
      }
    );
    assert.equal(nodeNext, false);
    assert.equal(nodeStatus, 503);

    const adminStack = [];
    installAdminInterceptor({ httpAdmin: { _router: { stack: adminStack } } }, () => null);
    let adminStatus = null;
    let adminNext = false;
    adminStack[0].handle(
      { method: "GET", path: "/flows", headers: {}, socket: { remoteAddress: "10.0.0.5" } },
      {
        status(c) {
          adminStatus = c;
          return { json() {} };
        },
      },
      () => {
        adminNext = true;
      }
    );
    assert.equal(adminNext, false);
    assert.equal(adminStatus, 503);

    const upgradeServer = new EventEmitter();
    installUpgradeInterceptor({ server: upgradeServer }, () => null);
    let destroyed = false;
    upgradeServer.emit(
      "upgrade",
      { method: "GET", url: "/comms", headers: {}, socket: { remoteAddress: "10.0.0.5" } },
      {
        write() {},
        destroy() {
          destroyed = true;
        },
      }
    );
    assert.equal(destroyed, true);

    const sockAuth = authenticateDashboardSocket(
      { request: { headers: {}, socket: { remoteAddress: "10.0.0.5" } } },
      () => null,
      {
        RED: {},
        verifyWorkerHeaders,
        isLocalEscapeHatchActive,
      }
    );
    assert.equal(sockAuth.ok, false);
  } finally {
    if (prevEnvSecure === undefined) {
      delete process.env.NR_CONNECT_REQUIRE_SECURE_ACCESS;
    } else {
      process.env.NR_CONNECT_REQUIRE_SECURE_ACCESS = prevEnvSecure;
    }
  }

  // 2. Portal sync cannot downgrade NR_CONNECT_REQUIRE_SECURE_ACCESS=true, and process.env.NR_CONNECT_TOKEN is scrubbed
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-sec-reg-"));
  const origEnvToken = process.env.NR_CONNECT_TOKEN;
  const origEnvSecure = process.env.NR_CONNECT_REQUIRE_SECURE_ACCESS;
  const envToken = encodeCompositeToken({
    tunnelId: "inst_floor01",
    cfTunnelToken: "cf_floor",
    sharedSecret: "sec_floor",
    apiUrl: "https://app.nr-connect.com",
  });
  process.env.NR_CONNECT_TOKEN = envToken;
  process.env.NR_CONNECT_REQUIRE_SECURE_ACCESS = "true";

  let mgr;
  try {
    mgr = createConnectionManager({
      RED: { version: () => "4.0.9", log: {}, comms: { publish() {} }, nodes: { eachNode() {} } },
      userDir: tmpDir,
      ensureBinary: async () => "/tmp/mock-cloudflared",
      spawnDaemon: () => ({ stop() {}, stopAndWait: async () => {} }),
      syncPortal: async () => ({
        ok: true,
        pagesCount: 0,
        response: {
          ok: true,
          requireSecureAccess: false,
          ownerEmail: "owner@example.com",
        },
      }),
    });
    await mgr.init();
    assert.equal(process.env.NR_CONNECT_TOKEN, undefined);
    assert.equal(mgr.getStatus().managedByEnv, true);
    assert.equal(mgr.getStatus().requireSecureAccess, true);
    assert.equal(mgr.getActiveConfig().requireSecureAccess, true);
    assert.equal(mgr.getActiveConfig().ownerEmail, "owner@example.com");
  } finally {
    mgr?.stop();
    if (origEnvToken === undefined) delete process.env.NR_CONNECT_TOKEN;
    else process.env.NR_CONNECT_TOKEN = origEnvToken;
    if (origEnvSecure === undefined) delete process.env.NR_CONNECT_REQUIRE_SECURE_ACCESS;
    else process.env.NR_CONNECT_REQUIRE_SECURE_ACCESS = origEnvSecure;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. httpNode enforces role perimeter (/dashboard/%61pi blocked for operator; /projects & /dashboard blocked for webhook)
  const secret = "httpnode_perimeter_secret";
  const nodeMw = createNrConnectMiddleware(() => ({
    tunnelId: "tun_node_perm",
    sharedSecret: secret,
    requireSecureAccess: true,
  }));

  const runNodeReq = (method, pathname, user, pages) => {
    let statusCode = 200;
    let nextCalled = false;
    nodeMw(
      {
        method,
        originalUrl: pathname,
        headers: signHeaders(secret, user, pages, Date.now(), {
          tunnelId: "tun_node_perm",
          method,
          pathname,
        }),
        socket: { remoteAddress: "127.0.0.1" },
      },
      {
        status(code) {
          statusCode = code;
          return { json() {} };
        },
      },
      () => {
        nextCalled = true;
      }
    );
    return { statusCode, nextCalled };
  };

  assert.equal(
    runNodeReq(
      "PATCH",
      "/dashboard/%61pi/v1/ui_base/flows",
      { userId: "u_op", email: "op@example.com", role: "operator" },
      ["p1"]
    ).statusCode,
    403
  );
  assert.equal(
    runNodeReq(
      "GET",
      "/projects",
      { userId: "u_op", email: "op@example.com", role: "operator" },
      ["p1"]
    ).statusCode,
    403
  );
  assert.equal(
    runNodeReq(
      "GET",
      "/projects/my-proj/files",
      { userId: "webhook", email: "webhook@system", role: "webhook" },
      []
    ).statusCode,
    403
  );
  assert.equal(
    runNodeReq(
      "GET",
      "/dashboard",
      { userId: "webhook", email: "webhook@system", role: "webhook" },
      []
    ).statusCode,
    403
  );
  assert.equal(
    runNodeReq(
      "POST",
      "/webhook/sensor",
      { userId: "webhook", email: "webhook@system", role: "webhook" },
      []
    ).nextCalled,
    true
  );

  // 4. Remote non-owner (shared_admin) blocked on /nr-connect/connect and /nr-connect/disconnect
  const adminRoutes = { post: new Map(), get: new Map() };
  registerAdminRoutes(
    {
      httpAdmin: {
        get(p, _a, fn) {
          adminRoutes.get.set(p, fn);
        },
        post(p, _a, fn) {
          adminRoutes.post.set(p, fn);
        },
      },
    },
    {
      getActiveConfig: () => ({ ownerEmail: "owner@example.com" }),
      getStatus: () => ({}),
      getDiagnostics: () => ({}),
      connect: async () => ({ status: 200, body: {} }),
      disconnect: () => ({ status: 200, body: {} }),
    }
  );
  const remoteConnectRes = invokeMockRes();
  await adminRoutes.post.get("/nr-connect/connect")(
    { nrConnectUser: { email: "shared-admin@example.com", role: "admin" }, body: { code: "nrc_x" } },
    remoteConnectRes.res
  );
  assert.equal(remoteConnectRes.out.statusCode, 403);

  const remoteDiscRes = invokeMockRes();
  adminRoutes.post.get("/nr-connect/disconnect")(
    { nrConnectUser: { email: "shared-admin@example.com", role: "admin" } },
    remoteDiscRes.res
  );
  assert.equal(remoteDiscRes.out.statusCode, 403);

  // 5. Viewer read-only and empty-allowedPages Socket.IO packet guard
  const mockRedForWidgets = {
    nodes: {
      getNode(id) {
        if (id === "w1") return { id: "w1", page: "p1" };
        if (id === "w2") return { id: "w2", page: "p2" };
        return null;
      },
    },
  };
  const packetHandlers = [];
  const viewerSocket = {
    id: "sock_viewer",
    request: {
      method: "GET",
      originalUrl: "/dashboard/socket.io/",
      headers: signHeaders(
        secret,
        { userId: "u_v", email: "viewer@example.com", role: "viewer" },
        ["p1"],
        Date.now(),
        { tunnelId: "tun_node_perm", method: "GET", pathname: "/dashboard/socket.io/" }
      ),
      socket: { remoteAddress: "127.0.0.1" },
    },
    use(fn) {
      packetHandlers.push(fn);
    },
    emit() {},
  };
  const vAuth = authenticateDashboardSocket(
    viewerSocket,
    () => ({ tunnelId: "tun_node_perm", sharedSecret: secret }),
    { RED: mockRedForWidgets, verifyWorkerHeaders, isLocalEscapeHatchActive }
  );
  assert.equal(vAuth.ok, true);
  assert.equal(packetHandlers.length, 1);

  let viewerErr = null;
  packetHandlers[0](["widget-action", "w1", { payload: 1 }], (err) => {
    viewerErr = err || null;
  });
  assert.match(viewerErr?.message || "", /read-only/i);

  let loadErr = "unset";
  packetHandlers[0](["widget-load", "w1"], (err) => {
    loadErr = err || null;
  });
  assert.equal(loadErr, null);

  let forbiddenLoadErr = null;
  packetHandlers[0](["widget-load", "w2"], (err) => {
    forbiddenLoadErr = err || null;
  });
  assert.match(forbiddenLoadErr?.message || "", /restricted/i);

  // Empty allowedPages operator blocked on ui-event / custom widget events
  const emptyOpPackets = [];
  const emptyOpSocket = {
    id: "sock_empty_op",
    request: {
      method: "GET",
      originalUrl: "/dashboard/socket.io/",
      headers: signHeaders(
        secret,
        { userId: "u_op0", email: "op0@example.com", role: "operator" },
        [],
        Date.now(),
        { tunnelId: "tun_node_perm", method: "GET", pathname: "/dashboard/socket.io/" }
      ),
      socket: { remoteAddress: "127.0.0.1" },
    },
    use(fn) {
      emptyOpPackets.push(fn);
    },
    emit() {},
  };
  authenticateDashboardSocket(
    emptyOpSocket,
    () => ({ tunnelId: "tun_node_perm", sharedSecret: secret }),
    { RED: mockRedForWidgets, verifyWorkerHeaders, isLocalEscapeHatchActive }
  );
  let uiEventErr = null;
  emptyOpPackets[0](["ui-event", "evt_1", { payload: 1 }], (err) => {
    uiEventErr = err || null;
  });
  assert.match(uiEventErr?.message || "", /No permitted dashboard pages/i);

  const hooks = createDashboardPluginHooks({
    RED: mockRedForWidgets,
    getPluginConfig: () => ({}),
    socketUserCache: new Map(),
  });
  assert.equal(hooks.onAction(viewerSocket, "w1", { payload: 1 }), null);
});

test("Node-RED native localization catalogs, packaging, and structured errorCode parity", async () => {
  const pkgRoot = path.resolve(__dirname, "..");
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgRoot, "package.json"), "utf8"));
  assert.equal(Array.isArray(pkgJson.files), true);
  assert.equal(pkgJson.files.includes("locales/"), true);
  assert.equal(pkgJson.files.includes("nodes/"), true);

  const localeDirs = ["en-US", "de", "fr", "it", "nl"];
  const infraPatterns = [
    /\btunnels?\b/i,
    /\bkv\b/i,
    /\bingress\b/i,
    /\bhmac\b/i,
    /\bjwt\b/i,
    /\btokens?\b/i,
    /\bacl\b/i,
    /\brbac\b/i,
    /\bcname\b/i,
    /\bdns\b/i,
    /\bcloudflared\b/i,
    /\bcloudflare\b/i,
    /\bworkers?\b/i,
    /sharedsecret/i,
    /\bprovisioning\b/i,
  ];

  const baseErrors = JSON.parse(
    fs.readFileSync(path.join(pkgRoot, "locales", "en-US", "index.json"), "utf8")
  ).errors;
  assert.ok(baseErrors && typeof baseErrors === "object");

  const visitStrings = (obj, onStr) => {
    if (typeof obj === "string") {
      onStr(obj);
      return;
    }
    if (obj && typeof obj === "object") {
      for (const val of Object.values(obj)) {
        visitStrings(val, onStr);
      }
    }
  };

  for (const localeDir of localeDirs) {
    const requiredFiles = [
      path.join(pkgRoot, "locales", localeDir, "index.json"),
      path.join(pkgRoot, "nodes", "locales", localeDir, "nr-connect-notify.json"),
      path.join(pkgRoot, "nodes", "locales", localeDir, "nr-connect-notify.html"),
      path.join(pkgRoot, "nodes", "locales", localeDir, "ui-nr-connect-profile.json"),
      path.join(pkgRoot, "nodes", "locales", localeDir, "ui-nr-connect-profile.html"),
    ];
    for (const filePath of requiredFiles) {
      assert.equal(fs.existsSync(filePath), true, `Missing locale asset: ${filePath}`);
      const content = fs.readFileSync(filePath, "utf8");
      if (filePath.endsWith(".json")) {
        const parsed = JSON.parse(content);
        visitStrings(parsed, (str) => {
          for (const pat of infraPatterns) {
            assert.equal(pat.test(str), false, `Banned jargon ${pat} in ${filePath}: ${str}`);
          }
        });
      } else {
        const textOnly = content.replace(/<[^>]+>/g, " ");
        for (const pat of infraPatterns) {
          assert.equal(pat.test(textOnly), false, `Banned jargon ${pat} in ${filePath}`);
        }
      }
    }
  }

  // Verify structured errorCode on connectionManager responses and en-US error catalog parity
  const invalidHarness = createManagerHarness();
  try {
    const invalidOutcome = await invalidHarness.manager.connect("not-a-valid-code");
    assert.equal(invalidOutcome.status, 400);
    assert.equal(invalidOutcome.error, USER_ERRORS.INVALID_CODE);
    assert.equal(invalidOutcome.errorCode, "INVALID_CODE");
    assert.ok(baseErrors[invalidOutcome.errorCode]);

    const badRoute = invokeMockRes();
    await invalidHarness.routes.post.get("/nr-connect/connect")(
      { body: { code: "not-a-valid-code" } },
      badRoute.res
    );
    assert.equal(badRoute.out.statusCode, 400);
    assert.equal(badRoute.out.body.errorCode, "INVALID_CODE");
  } finally {
    invalidHarness.cleanup();
  }

  const envCode = encodeCompositeToken({
    tunnelId: "inst_err_env",
    cfTunnelToken: "cf_err_env",
    sharedSecret: "sec_err_env",
    apiUrl: "https://app.nr-connect.com",
  });
  const envHarness = createManagerHarness({
    env: { NR_CONNECT_TOKEN: envCode },
    syncPortal: async () => {
      throw new Error("offline");
    },
  });
  try {
    await envHarness.manager.init();
    const envConnect = await envHarness.manager.connect(envHarness.sampleRawToken);
    assert.equal(envConnect.status, 409);
    assert.equal(envConnect.error, USER_ERRORS.ENV_MANAGED);
    assert.equal(envConnect.errorCode, "ENV_MANAGED");
    assert.ok(baseErrors[envConnect.errorCode]);

    const envDisconnect = await envHarness.manager.disconnect();
    assert.equal(envDisconnect.status, 409);
    assert.equal(envDisconnect.error, USER_ERRORS.ENV_MANAGED);
    assert.equal(envDisconnect.errorCode, "ENV_MANAGED");
  } finally {
    envHarness.cleanup();
  }

  const sysTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nrc-i18n-sys-"));
  try {
    const sysRed = {
      version: () => "5.0.9",
      settings: { userDir: sysTmpDir },
      log: { info() {}, warn() {}, error() {}, debug() {} },
      nodes: { eachNode() {} },
      comms: { publish() {} },
    };
    const sysToken = encodeCompositeToken({
      tunnelId: "inst_err_sys",
      cfTunnelToken: "cf_err_sys",
      sharedSecret: "sec_err_sys",
      apiUrl: "https://app.nr-connect.com",
    });
    const sysManager = createConnectionManager({
      RED: sysRed,
      userDir: sysTmpDir,
      pluginVersion: "0.1.0",
      ensureBinary: async () => "/usr/bin/cloudflared",
      resolveBinaryInfo: () => ({
        path: "/usr/bin/cloudflared",
        source: "system",
        version: "2026.10.0",
      }),
      spawnDaemon: () => ({ stop() {}, async stopAndWait() {} }),
      syncPortal: async () => ({
        ok: true,
        pagesCount: 0,
        response: { ok: true, requireSecureAccess: false },
      }),
    });
    await sysManager.connect(sysToken);
    const sysUpdate = await sysManager.updateConnectorNow();
    assert.equal(sysUpdate.status, 409);
    assert.equal(sysUpdate.errorCode, "CONNECTOR_SYSTEM_MANAGED");
    assert.ok(baseErrors[sysUpdate.errorCode]);
  } finally {
    fs.rmSync(sysTmpDir, { recursive: true, force: true });
  }
});
