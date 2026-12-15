"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const EventEmitter = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PassThrough } = require("node:stream");

const { encodeCompositeToken, decodeCompositeToken } = require("../lib/tokenCodec");
const pushAgent = require("../lib/pushAgent");
const {
  discoverDashboardPages,
  detectDashboardVersion,
  syncWithPortal,
} = require("../lib/pageSyncAgent");
const { TunnelDaemon } = require("../lib/tunnelDaemon");
const {
  resolveBinaryUrl,
  verifySha256,
  resolveConnectorBinaryInfo,
  downloadAndStageBinary,
  promoteStagedBinary,
} = require("../lib/binaryManager");
const {
  isDashboardItemAllowed,
  wrapDashboardSocketEmit,
  createDashboardPluginHooks,
} = require("../lib/dashboardRbac");
const {
  createNrConnectMiddleware,
  installAdminInterceptor,
  installExpressInterceptor,
  isBrowserNavigationRequest,
  buildSecureRedirectUrl,
} = require("../lib/expressInterceptor");
const {
  USER_ERRORS,
  createConnectionManager,
} = require("../lib/connectionManager");

function signHeaders(
  sharedSecret,
  user,
  allowedPages,
  timestamp = Date.now(),
  { tunnelId = "inst_edge", method = "GET", pathname = "/" } = {}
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

test("tokenCodec edge cases: validation, standard base64 support, and missing fields", () => {
  assert.throws(() => encodeCompositeToken(null), /must be an object/);
  assert.throws(() => encodeCompositeToken({ tunnelId: "t" }), /Missing required fields/);

  assert.throws(() => decodeCompositeToken(123), /must be a string/);
  assert.throws(() => decodeCompositeToken("nrc_"), /empty payload/);
  assert.throws(() => decodeCompositeToken("nrc_not-json!!"), /Failed to decode/);
  assert.throws(
    () => decodeCompositeToken(`nrc_${Buffer.from("null").toString("base64url")}`),
    /Invalid tunnel token payload/
  );
  assert.throws(
    () =>
      decodeCompositeToken(
        `nrc_${Buffer.from(JSON.stringify({ tunnelId: "t", cfTunnelToken: " ", sharedSecret: "s", apiUrl: "https://x" })).toString("base64url")}`
      ),
    /missing 'cfTunnelToken'/
  );

  // Standard base64 (+, /, =) with surrounding whitespace is accepted
  const payload = {
    tunnelId: "tun_std",
    cfTunnelToken: "cf+token/with=chars",
    sharedSecret: "sec_123",
    apiUrl: "https://portal.example.com///",
  };
  const stdB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
  const decoded = decodeCompositeToken(`  nrc_${stdB64}  `);
  assert.equal(decoded.tunnelId, "tun_std");
  assert.equal(decoded.cfTunnelToken, "cf+token/with=chars");
  assert.equal(decoded.apiUrl, "https://portal.example.com");
});

test("pushAgent edge cases: TTL cache expiry, SW offline fallback, validation, and DELETE unregister", async () => {
  pushAgent.clearPushConfigCache();

  // Unconnected returns not_connected without fetching
  const notConn = await pushAgent.fetchPushClientConfig(null);
  assert.deepEqual(notConn, {
    configured: false,
    reason: "not_connected",
    firebaseConfig: null,
    vapidKey: null,
  });

  // TTL cache expiry refreshes after CONFIG_CACHE_TTL_MS
  let configFetches = 0;
  const cfgFetch = async () => {
    configFetches += 1;
    return new Response(
      JSON.stringify({
        configured: true,
        firebaseConfig: { projectId: `proj-${configFetches}` },
        vapidKey: `vapid-${configFetches}`,
      }),
      { status: 200 }
    );
  };
  const cfg = { apiUrl: "https://portal.example.com/" };
  const t0 = 1_000_000;
  const r1 = await pushAgent.fetchPushClientConfig(cfg, cfgFetch, t0);
  const r2 = await pushAgent.fetchPushClientConfig(cfg, cfgFetch, t0 + pushAgent.CONFIG_CACHE_TTL_MS - 1);
  const r3 = await pushAgent.fetchPushClientConfig(cfg, cfgFetch, t0 + pushAgent.CONFIG_CACHE_TTL_MS + 1);
  assert.equal(r1.vapidKey, "vapid-1");
  assert.equal(r2.vapidKey, "vapid-1");
  assert.equal(r3.vapidKey, "vapid-2");
  assert.equal(configFetches, 2);

  // Offline SW fallback & error SW propagation
  const offlineSw = await pushAgent.fetchPushServiceWorkerFallback(null);
  assert.match(offlineSw, /skipWaiting/);
  await assert.rejects(
    () =>
      pushAgent.fetchPushServiceWorkerFallback(cfg, async () => new Response("err", { status: 502 })),
    /HTTP 502/
  );

  // registerDeviceToken validation + DELETE unregister
  await assert.rejects(
    () => pushAgent.registerDeviceToken({}, { email: "a@b.com" }, { token: "1234567890" }),
    (err) => err.status === 503
  );
  const validCfg = { apiUrl: "https://portal.example.com", rawToken: "nrc_abc", tunnelId: "tun_1" };
  await assert.rejects(
    () => pushAgent.registerDeviceToken(validCfg, {}, { token: "1234567890" }),
    (err) => err.status === 401
  );
  await assert.rejects(
    () => pushAgent.registerDeviceToken(validCfg, { email: "a@b.com" }, { token: "short" }),
    (err) => err.status === 400
  );

  let delMethod = null;
  const delRes = await pushAgent.registerDeviceToken(
    validCfg,
    { email: "a@b.com", userId: "uid_1" },
    { token: "valid_fcm_token_12345" },
    "unregister",
    async (_url, init) => {
      delMethod = init.method;
      return new Response(JSON.stringify({ ok: true, removed: true }), { status: 200 });
    }
  );
  assert.equal(delMethod, "DELETE");
  assert.equal(delRes.removed, true);

  // sendPushNotification propagates HTTP status and error message
  await assert.rejects(
    () =>
      pushAgent.sendPushNotification(
        validCfg,
        { title: "t", body: "b" },
        async () => new Response(JSON.stringify({ error: "Rate limited" }), { status: 429 })
      ),
    (err) => err.status === 429 && /Rate limited/.test(err.message)
  );
});

test("pageSyncAgent edge cases: missing config, page defaults, and detectDashboardVersion", async () => {
  const skipped = await syncWithPortal({}, null);
  assert.deepEqual(skipped, { ok: false, pagesCount: 0 });

  const pages = discoverDashboardPages({
    nodes: {
      eachNode(cb) {
        cb({ id: "p_min", type: "ui-page" });
      },
    },
  });
  assert.deepEqual(pages, [
    { id: "p_min", name: "Untitled Page", path: "/", icon: "mdi-view-dashboard" },
  ]);

  const d2Ver = detectDashboardVersion({ nodes: { eachNode() {} } });
  assert.equal(typeof d2Ver, "string");
  assert.notEqual(d2Ver.length, 0);
});

test("TunnelDaemon edge cases: log state transition, exponential backoff, spawn error, and SIGKILL timeout", async () => {
  const states = [];
  const children = [];

  const daemon = new TunnelDaemon({
    binaryPath: "/bin/cloudflared",
    cfTunnelToken: "cf_tok",
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    onStatusChange: (s) => states.push(s),
    spawnImpl() {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.pid = 2000 + children.length;
      child.exitCode = null;
      child.signalCode = null;
      child.killed = false;
      child.signals = [];
      child.kill = (sig) => {
        child.signals.push(sig);
        child.killed = true;
      };
      children.push(child);
      return child;
    },
  });

  daemon.start();
  assert.equal(states.at(-1).state, "connecting");

  // Registered tunnel log line switches state to connected & resets attempts
  daemon.restartAttempts = 3;
  children[0].stderr.emit("data", Buffer.from("INF Registered tunnel connection connIndex=0\n"));
  assert.equal(states.at(-1).state, "connected");
  assert.equal(daemon.restartAttempts, 0);

  // Spawn error schedules reconnecting backoff and ignores duplicate exit for same child
  children[0].emit("error", new Error("ENOENT"));
  assert.equal(states.at(-1).state, "reconnecting");
  assert.equal(states.at(-1).lastError, "ENOENT");
  assert.equal(daemon.restartAttempts, 1);

  children[0].emit("exit", 1, null);
  assert.equal(daemon.restartAttempts, 1);

  // Relaunch and verify stopAndWait escalates to SIGKILL when SIGTERM is ignored
  daemon.stop();
  const stubChild = new EventEmitter();
  stubChild.stdout = new EventEmitter();
  stubChild.stderr = new EventEmitter();
  stubChild.pid = 9999;
  stubChild.exitCode = null;
  stubChild.signalCode = null;
  stubChild.signals = [];
  stubChild.kill = (sig) => {
    stubChild.signals.push(sig);
  };
  daemon.child = stubChild;
  daemon.stopped = false;

  await daemon.stopAndWait(25);
  assert.deepEqual(stubChild.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(states.at(-1).state, "stopped");
});

test("binaryManager edge cases: unsupported platform, .tgz extraction, rollback on swap failure, and resolveConnectorBinaryInfo", async () => {
  assert.throws(() => resolveBinaryUrl("freebsd", "x64"), /Unsupported operating system/);
  assert.throws(() => resolveBinaryUrl("linux", "mips64"), /Unsupported Linux architecture/);
  assert.throws(() => verifySha256(Buffer.from("x"), "bad-hex"), /Missing or invalid/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-bin-edge-"));
  try {
    // Missing binary info
    const missingInfo = resolveConnectorBinaryInfo(tmpDir, {
      platform: "linux",
      arch: "x64",
      execFileSyncImpl: () => {
        throw new Error("not on PATH");
      },
    });
    assert.deepEqual(missingInfo, { path: null, source: "missing", version: null });

    // .tgz download + extraction + version mismatch error
    const tgzPayload = Buffer.from("fake-tgz-archive");
    const tgzSha = crypto.createHash("sha256").update(tgzPayload).digest("hex");
    await assert.rejects(
      () =>
        downloadAndStageBinary(tmpDir, { info() {}, warn() {}, error() {} }, {
          platform: "darwin",
          arch: "arm64",
          manifest: {
            version: "2026.11.0",
            baseUrl: "https://github.com/cloudflare/cloudflared/releases/download/2026.11.0",
            assets: {
              "darwin-arm64": {
                filename: "cloudflared-darwin-arm64.tgz",
                binName: "cloudflared",
                isTgz: true,
                sha256: tgzSha,
              },
            },
          },
          fetchImpl: async () => new Response(tgzPayload, { status: 200 }),
          execFileSyncImpl: (cmd, args) => {
            if (cmd === "tar") {
              const outDir = args[3];
              fs.writeFileSync(path.join(outDir, "cloudflared"), "binary-bytes");
              return "";
            }
            if (args?.[0] === "--version") {
              return "cloudflared version 2026.9.0\n";
            }
            return "";
          },
        }),
      /version mismatch/i
    );

    // promoteStagedBinary rolls back targetPath if swap fails
    const binDir = path.join(tmpDir, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    const targetPath = path.join(binDir, "cloudflared");
    fs.writeFileSync(targetPath, "original-v1");

    const stagingDir = path.join(binDir, ".staging-rollback");
    fs.mkdirSync(stagingDir, { recursive: true });
    const stagedPath = path.join(stagingDir, "cloudflared");
    fs.writeFileSync(stagedPath, "new-v2");

    const fakeFs = {
      ...fs,
      renameSync(src, dest) {
        if (src === stagedPath && dest === targetPath) {
          throw new Error("EACCES: simulated swap failure");
        }
        return fs.renameSync(src, dest);
      },
    };

    await assert.rejects(
      () =>
        promoteStagedBinary({
          storageDir: tmpDir,
          stagingDir,
          stagedPath,
          targetPath,
          version: "2026.12.0",
          sha256: "a".repeat(64),
          platform: "linux",
          fsImpl: fakeFs,
        }),
      /simulated swap failure/
    );
    assert.equal(fs.readFileSync(targetPath, "utf8"), "original-v1");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("dashboardRbac edge cases: ui-control sanitization, widget-sync filtering, and hook contracts", () => {
  const pages = new Map([
    ["p_ok", { id: "p_ok", name: "Overview" }],
    ["p_secret", { id: "p_secret", name: "Diagnostics" }],
  ]);
  const groups = new Map([
    ["g_ok", { id: "g_ok", page: "p_ok" }],
    ["g_secret", { id: "g_secret", page: "p_secret" }],
  ]);
  const widgets = new Map([
    ["w_ok", { id: "w_ok", props: { group: "g_ok" } }],
    ["w_secret", { id: "w_secret", props: { group: "g_secret" } }],
  ]);

  const mockRED = {
    nodes: {
      eachNode(cb) {
        cb({ id: "base_1", type: "ui-base" });
      },
      getNode(id) {
        if (id === "base_1") return { ui: { pages, groups, widgets } };
        return null;
      },
    },
  };

  assert.equal(isDashboardItemAllowed(mockRED, "ui-notification", ["p_ok"]), true);
  assert.equal(isDashboardItemAllowed(mockRED, "unknown_widget", ["p_ok"]), false);

  const emitted = [];
  const socket = {
    id: "sock_1",
    nrConnectAllowedPages: ["p_ok"],
    nrConnectUser: { userId: "u1", email: "op@example.com", role: "operator" },
    emit(event, ...args) {
      emitted.push({ event, args });
      return true;
    },
  };

  wrapDashboardSocketEmit(socket, mockRED);

  // Forbidden widget-sync is dropped; allowed passes
  socket.emit("widget-sync:w_secret", { payload: "secret" });
  socket.emit("widget-sync:w_ok", { payload: "ok" });
  assert.equal(emitted.some((e) => e.event === "widget-sync:w_secret"), false);
  assert.equal(emitted.some((e) => e.event === "widget-sync:w_ok"), true);

  // ui-control strips forbidden page navigation & hides/shows for forbidden items
  socket.emit("ui-control:base_1", {
    payload: {
      page: "Diagnostics",
      tab: "Diagnostics",
      pages: { hide: ["p_ok", "p_secret"] },
      groups: { show: ["g_ok", "g_secret"] },
      widgets: { disable: ["w_ok", "w_secret"] },
    },
  });
  const ctrl = emitted.find((e) => e.event === "ui-control:base_1").args[0];
  assert.equal(ctrl.payload.page, undefined);
  assert.equal(ctrl.payload.tab, undefined);
  assert.deepEqual(ctrl.payload.pages.hide, ["p_ok"]);
  assert.deepEqual(ctrl.payload.groups.show, ["g_ok"]);
  assert.deepEqual(ctrl.payload.widgets.disable, ["w_ok"]);

  // "+1" relative navigation is preserved
  socket.emit("ui-control:base_1", { payload: { page: "+1" } });
  assert.equal(emitted.at(-1).args[0].payload.page, "+1");

  // Plugin hooks: onChange / onSend / onLoad / onAddConnectionCredentials
  const socketUserCache = new Map();
  const hooks = createDashboardPluginHooks({
    RED: mockRED,
    getPluginConfig: () => ({ sharedSecret: "sec" }),
    socketUserCache,
  });

  assert.equal(hooks.onChange(socket, "w_secret", { payload: 1 }), null);
  const onChangeOk = hooks.onChange(socket, "w_ok", { payload: 1 });
  assert.equal(onChangeOk.payload, 1);
  assert.equal(onChangeOk._client.user.email, "op@example.com");
  assert.equal(hooks.onSend(socket, "w_secret", { payload: 1 }), null);
  assert.equal(hooks.onLoad(socket, "w_secret", { payload: 1 }), null);

  const enriched = hooks.onAddConnectionCredentials(socket, { payload: "click" });
  assert.equal(enriched._client.user.email, "op@example.com");
});

test("dashboardRbac: onIsValidConnection, onCanSaveInStore, and onInput user-targeting hooks", () => {
  const socketUserCache = new Map();
  const hooks = createDashboardPluginHooks({
    RED: { nodes: { getNode: () => null, eachNode() {} } },
    getPluginConfig: () => ({ sharedSecret: "sec" }),
    socketUserCache,
  });

  const opUser = {
    userId: "u_op",
    email: "op@example.com",
    name: "Operator One",
    role: "operator",
    photoUrl: "https://example.com/op.png",
  };
  const opConn = { id: "sock_op", nrConnectUser: opUser };
  const adminConn = { id: "sock_admin" };
  socketUserCache.set("sock_admin", {
    userId: "u_admin",
    email: "admin@example.com",
    name: "Admin User",
    role: "admin",
  });
  const localConn = { id: "sock_local" };

  // 1. Messages without an explicit _client.user target allow all connections and allow global store
  for (const msg of [
    undefined,
    null,
    {},
    { payload: "ok" },
    { payload: "ok", _client: {} },
    { payload: "ok", _client: { user: undefined } },
    { payload: "ok", _client: { user: null } },
    { payload: "ok", _client: { user: "" } },
    { payload: "ok", _client: { user: "   " } },
    { payload: "ok", _client: { user: {} } },
  ]) {
    assert.equal(hooks.onIsValidConnection(opConn, msg), true);
    assert.equal(hooks.onIsValidConnection(localConn, msg), true);
    assert.equal(hooks.onCanSaveInStore(msg), true);
  }

  // 2. Targeted user matching (email case-insensitive, userId, role, name, multi-field AND, array fields, shorthand, echoed user)
  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: { email: "OP@EXAMPLE.COM" } } }), true);
  assert.equal(hooks.onIsValidConnection(adminConn, { _client: { user: { email: "OP@EXAMPLE.COM" } } }), false);
  assert.equal(hooks.onIsValidConnection(localConn, { _client: { user: { email: "OP@EXAMPLE.COM" } } }), false);

  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: { userId: "u_op" } } }), true);
  assert.equal(hooks.onIsValidConnection(adminConn, { _client: { user: { userId: "u_op" } } }), false);

  assert.equal(hooks.onIsValidConnection(adminConn, { _client: { user: { role: "ADMIN" } } }), true);
  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: { role: "ADMIN" } } }), false);

  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: { name: "Operator One" } } }), true);
  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: { name: "operator one" } } }), false);

  // Multi-field object uses AND semantics
  assert.equal(
    hooks.onIsValidConnection(opConn, { _client: { user: { email: "op@example.com", role: "operator" } } }),
    true
  );
  assert.equal(
    hooks.onIsValidConnection(opConn, { _client: { user: { email: "op@example.com", role: "admin" } } }),
    false
  );

  // Array of field values & array of user targets
  assert.equal(
    hooks.onIsValidConnection(opConn, { _client: { user: { role: ["admin", "operator"] } } }),
    true
  );
  assert.equal(
    hooks.onIsValidConnection(adminConn, { _client: { user: { role: ["admin", "operator"] } } }),
    true
  );
  assert.equal(
    hooks.onIsValidConnection(opConn, { _client: { user: ["u_admin", "OP@example.com"] } }),
    true
  );
  assert.equal(
    hooks.onIsValidConnection(adminConn, { _client: { user: [{ userId: "u_admin" }, { email: "other@example.com" }] } }),
    true
  );

  // String shorthand matches userId or email
  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: "u_op" } }), true);
  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: "OP@example.com" } }), true);
  assert.equal(hooks.onIsValidConnection(adminConn, { _client: { user: "u_op" } }), false);

  // Full echoed user object including photoUrl matches cleanly
  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: { ...opUser } } }), true);

  // 3. Fail-closed edge cases (unknown keys, photoUrl-only, empty array)
  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: { emial: "op@example.com" } } }), false);
  assert.equal(
    hooks.onIsValidConnection(opConn, { _client: { user: { photoUrl: "https://example.com/op.png" } } }),
    false
  );
  assert.equal(hooks.onIsValidConnection(opConn, { _client: { user: [] } }), false);

  // 4. onCanSaveInStore blocks saving any user-targeted message (even without socketId)
  assert.equal(hooks.onCanSaveInStore({ _client: { user: { email: "op@example.com" } } }), false);
  assert.equal(hooks.onCanSaveInStore({ _client: { user: { role: "admin" } } }), false);
  assert.equal(hooks.onCanSaveInStore({ _client: { user: "u_op" } }), false);
  assert.equal(hooks.onCanSaveInStore({ _client: { user: [] } }), false);
  assert.equal(hooks.onCanSaveInStore({ _client: { user: { emial: "typo" } } }), false);

  // 5. onInput enriches _client.user from socketUserCache when undefined, but preserves explicit target user
  const enrichedFromSocket = hooks.onInput({ payload: "hi", _client: { socketId: "sock_admin" } });
  assert.equal(enrichedFromSocket._client.user.email, "admin@example.com");

  const preservedTarget = hooks.onInput({
    payload: "hi",
    _client: { socketId: "sock_admin", user: { email: "op@example.com" } },
  });
  assert.equal(preservedTarget._client.user.email, "op@example.com");
});

test("expressInterceptor edge cases: stack prepend, DELETE _fcm/register, dev email loopback, and payload errors", async () => {
  const stack = [{ name: "d2CatchAll", handle: () => {} }];
  const mockRED = {
    httpNode: { _router: { stack } },
    log: { warn() {} },
  };
  installExpressInterceptor(mockRED, () => null);
  assert.equal(stack[0].name, "nrConnectInterceptor");
  // Idempotent reinstall does not duplicate layer
  installExpressInterceptor(mockRED, () => null);
  assert.equal(stack.filter((l) => l.name === "nrConnectInterceptor").length, 1);

  const secret = "express_edge_secret";
  const rawToken = encodeCompositeToken({
    tunnelId: "inst_edge",
    cfTunnelToken: "cf",
    sharedSecret: secret,
    apiUrl: "https://app.nr-connect.com",
  });

  const fetchCalls = [];
  const middleware = createNrConnectMiddleware(
    () => ({
      tunnelId: "inst_edge",
      rawToken,
      sharedSecret: secret,
      apiUrl: "https://app.nr-connect.com",
      requireSecureAccess: false,
    }),
    { warn() {} },
    {
      fetchImpl: async (url, init) => {
        fetchCalls.push({ url, init });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    }
  );

  const runReq = (req) =>
    new Promise((resolve) => {
      const res = {
        statusCode: 200,
        body: null,
        setHeader() {},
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

  // 405 on POST /ui/_fcm/config
  const badMethod = await runReq({ method: "POST", path: "/ui/_fcm/config", headers: {} });
  assert.equal(badMethod.statusCode, 405);

  // Invalid JSON on _fcm/register returns 400
  const badJsonHeaders = signHeaders(
    secret,
    { userId: "u1", email: "op@example.com", role: "operator" },
    ["*"],
    Date.now(),
    { tunnelId: "inst_edge", method: "POST", pathname: "/dashboard/_fcm/register" }
  );
  const badJsonReq = new PassThrough();
  badJsonReq.method = "POST";
  badJsonReq.path = "/dashboard/_fcm/register";
  badJsonReq.headers = badJsonHeaders;
  const badJsonPromise = runReq(badJsonReq);
  badJsonReq.end("{not-json");
  assert.equal((await badJsonPromise).statusCode, 400);

  // Oversized JSON (> 16KB) returns 413
  const bigReq = new PassThrough();
  bigReq.method = "POST";
  bigReq.path = "/dashboard/_fcm/register";
  bigReq.headers = badJsonHeaders;
  const bigPromise = runReq(bigReq);
  bigReq.end("x".repeat(20000));
  assert.equal((await bigPromise).statusCode, 413);

  // DELETE /dashboard/_fcm/register with NR_CONNECT_DEV_USER_EMAIL on loopback succeeds
  const prevDevEmail = process.env.NR_CONNECT_DEV_USER_EMAIL;
  process.env.NR_CONNECT_DEV_USER_EMAIL = "dev@example.com";
  try {
    const delRes = await runReq({
      method: "DELETE",
      path: "/dashboard/_fcm/register",
      headers: {},
      socket: { remoteAddress: "127.0.0.1" },
      body: { token: "dev_fcm_token_123456" },
    });
    assert.equal(delRes.statusCode, 200);
    assert.equal(fetchCalls.at(-1).init.method, "DELETE");
    assert.equal(JSON.parse(fetchCalls.at(-1).init.body).email, "dev@example.com");

    // Non-loopback without headers cannot use NR_CONNECT_DEV_USER_EMAIL
    const lanDelRes = await runReq({
      method: "DELETE",
      path: "/dashboard/_fcm/register",
      headers: {},
      socket: { remoteAddress: "192.168.1.99" },
      body: { token: "dev_fcm_token_123456" },
    });
    assert.equal(lanDelRes.statusCode, 401);
  } finally {
    if (prevDevEmail === undefined) delete process.env.NR_CONNECT_DEV_USER_EMAIL;
    else process.env.NR_CONNECT_DEV_USER_EMAIL = prevDevEmail;
  }
});

test("connectionManager edge cases: corrupt config on disk, concurrent connect 409, and heartbeat sync", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-mgr-edge-"));
  fs.writeFileSync(path.join(tmpDir, ".nr-connect.json"), "{corrupt json");

  let syncCount = 0;
  let resolveSlowSync = null;
  let slowMode = false;

  const mockRED = {
    settings: { userDir: tmpDir, version: "5.0.0" },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    nodes: { eachNode() {} },
    comms: { publish() {} },
  };

  const manager = createConnectionManager({
    RED: mockRED,
    userDir: tmpDir,
    heartbeatIntervalMs: 30,
    ensureBinary: async () => "/usr/local/bin/mock",
    spawnDaemon: (opts) => {
      opts.onStatusChange({ state: "connected" });
      return { stop() {} };
    },
    syncPortal: async () => {
      syncCount += 1;
      if (slowMode) {
        await new Promise((r) => {
          resolveSlowSync = r;
        });
      }
      return {
        ok: true,
        pagesCount: 0,
        response: {
          ok: true,
          requireSecureAccess: syncCount >= 2,
          name: "Edge Pi",
          url: "https://edge.nr-connect.com",
        },
      };
    },
  });

  try {
    // 1. Corrupted .nr-connect.json falls back cleanly to not_connected
    await manager.init();
    assert.equal(manager.getStatus().connected, false);

    // 2. Empty code & updateConnectorNow while disconnected return 400
    assert.equal((await manager.connect("   ")).status, 400);
    assert.equal((await manager.updateConnectorNow()).status, 400);

    // 3. Concurrent connect() detects mutationSeq change and returns 409
    const token1 = encodeCompositeToken({
      tunnelId: "inst_1",
      cfTunnelToken: "cf1",
      sharedSecret: "sec1",
      apiUrl: "https://app.nr-connect.com",
    });
    const token2 = encodeCompositeToken({
      tunnelId: "inst_2",
      cfTunnelToken: "cf2",
      sharedSecret: "sec2",
      apiUrl: "https://app.nr-connect.com",
    });

    slowMode = true;
    const p1 = manager.connect(token1);
    while (!resolveSlowSync) {
      await new Promise((r) => setTimeout(r, 5));
    }
    slowMode = false;
    const p2 = manager.connect(token2);
    resolveSlowSync();

    const [res1, res2] = await Promise.all([p1, p2]);
    assert.equal(res1.status, 409);
    assert.equal(res1.error, USER_ERRORS.CONCURRENT_CHANGE);
    assert.equal(res2.status, 200);

    // 4. Heartbeat interval fires and persists updated requireSecureAccess
    await new Promise((r) => setTimeout(r, 90));
    assert.ok(syncCount >= 3);
    assert.equal(manager.getStatus().requireSecureAccess, true);
    const saved = JSON.parse(fs.readFileSync(path.join(tmpDir, ".nr-connect.json"), "utf8"));
    assert.equal(saved.requireSecureAccess, true);
  } finally {
    manager.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("profile endpoint /_nrc/me returns verified user, local state, dev user, and rejects forged headers", async () => {
  const secret = "profile_test_secret";

  const makeRunner = (getConfig) => {
    const middleware = createNrConnectMiddleware(getConfig, { warn() {} });
    return (req) =>
      new Promise((resolve) => {
        const headersOut = {};
        const res = {
          statusCode: 200,
          body: null,
          setHeader(k, v) {
            headersOut[k.toLowerCase()] = v;
          },
          getHeader(k) {
            return headersOut[k.toLowerCase()];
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
  };

  const runReq = makeRunner(() => ({
    tunnelId: "inst_profile",
    sharedSecret: secret,
    apiUrl: "https://app.nr-connect.com/",
    requireSecureAccess: false,
  }));

  // 1. Verified headers with https photoUrl
  const res1 = await runReq({
    method: "GET",
    path: "/dashboard/_nrc/me",
    headers: signHeaders(
      secret,
      {
        userId: "u1",
        email: "op@example.com",
        name: "Op User",
        role: "operator",
        photoUrl: "https://example.com/a.png",
      },
      ["page_only"],
      Date.now(),
      { tunnelId: "inst_profile", method: "GET", pathname: "/dashboard/_nrc/me" }
    ),
  });
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.getHeader("cache-control"), "no-store");
  assert.deepEqual(res1.body, {
    user: {
      name: "Op User",
      email: "op@example.com",
      role: "operator",
      photoUrl: "https://example.com/a.png",
    },
    local: false,
    signOutBaseUrl: "https://app.nr-connect.com/signout",
  });

  // 2. Verified headers with unsafe javascript: photoUrl -> null
  const res2 = await runReq({
    method: "GET",
    path: "/dashboard/_nrc/me",
    headers: signHeaders(
      secret,
      {
        userId: "u1",
        email: "op@example.com",
        name: "Op User",
        role: "operator",
        photoUrl: "javascript:alert(1)",
      },
      ["*"],
      Date.now(),
      { tunnelId: "inst_profile", method: "GET", pathname: "/dashboard/_nrc/me" }
    ),
  });
  assert.equal(res2.statusCode, 200);
  assert.equal(res2.body.user.photoUrl, null);

  // 3. No headers, non-loopback -> local: true, user: null
  const res3 = await runReq({
    method: "GET",
    path: "/dashboard/_nrc/me",
    headers: {},
    socket: { remoteAddress: "192.168.1.5" },
  });
  assert.equal(res3.statusCode, 200);
  assert.deepEqual(res3.body, { user: null, local: true, signOutBaseUrl: null });

  // 4. Loopback + NR_CONNECT_DEV_USER_EMAIL -> dev user with local: true
  const prevDevEmail = process.env.NR_CONNECT_DEV_USER_EMAIL;
  process.env.NR_CONNECT_DEV_USER_EMAIL = "dev@example.com";
  try {
    const res4 = await runReq({
      method: "GET",
      path: "/dashboard/_nrc/me",
      headers: {},
      socket: { remoteAddress: "127.0.0.1" },
    });
    assert.equal(res4.statusCode, 200);
    assert.deepEqual(res4.body, {
      user: {
        name: "dev",
        email: "dev@example.com",
        role: "admin",
        photoUrl: null,
      },
      local: true,
      signOutBaseUrl: null,
    });
  } finally {
    if (prevDevEmail === undefined) delete process.env.NR_CONNECT_DEV_USER_EMAIL;
    else process.env.NR_CONNECT_DEV_USER_EMAIL = prevDevEmail;
  }

  // 5. Forged signature -> 403
  const forged = signHeaders(
    secret,
    { userId: "u1", email: "op@example.com", role: "admin" },
    ["*"],
    Date.now(),
    { tunnelId: "inst_profile", method: "GET", pathname: "/dashboard/_nrc/me" }
  );
  const lastChar = forged["x-nr-connect-signature"].slice(-1);
  forged["x-nr-connect-signature"] =
    forged["x-nr-connect-signature"].slice(0, -1) + (lastChar === "0" ? "1" : "0");
  const res5 = await runReq({
    method: "GET",
    path: "/dashboard/_nrc/me",
    headers: forged,
  });
  assert.equal(res5.statusCode, 403);

  // 6. POST /ui/_nrc/me -> 405
  const res6 = await runReq({
    method: "POST",
    path: "/ui/_nrc/me",
    headers: {},
    socket: { remoteAddress: "127.0.0.1" },
  });
  assert.equal(res6.statusCode, 405);

  // 7. Disconnected plugin config (no sharedSecret) -> 200 local
  const runDisconnected = makeRunner(() => null);
  const res7 = await runDisconnected({
    method: "GET",
    path: "/ui/_nrc/me",
    headers: {},
    socket: { remoteAddress: "192.168.1.5" },
  });
  assert.equal(res7.statusCode, 200);
  assert.deepEqual(res7.body, { user: null, local: true, signOutBaseUrl: null });
});

test("expressInterceptor: prepends ahead of existing routes on Express 5 (app.router) and Express 4", async () => {
  // 1. Express 5-style app: no _router, uses app.router.stack and app.use()
  const e5Stack = [{ name: "serveStatic", handle: () => {} }];
  const e5App = {
    router: { stack: e5Stack },
    use(fn) {
      e5Stack.push({ name: fn.name, handle: fn, isRealLayer: true });
    },
  };
  installAdminInterceptor({ httpAdmin: e5App }, () => ({
    tunnelId: "tun_e5",
    sharedSecret: "sec",
    requireSecureAccess: true,
    url: "https://demo.nr-connect.com",
  }));
  assert.equal(e5Stack[0].name, "nrConnectAdminInterceptor");
  assert.equal(e5Stack[0].isRealLayer, true);
  assert.equal(e5Stack[1].name, "serveStatic");

  // Idempotent reinstall does not duplicate
  installAdminInterceptor({ httpAdmin: e5App }, () => null);
  assert.equal(e5Stack.filter((l) => l.name === "nrConnectAdminInterceptor").length, 1);

  // 2. Real Express 4 app: pre-registered GET / must be intercepted after expressInit
  const express = require("express");
  const app = express();
  app.get("/", (_req, res) => res.send("should-not-render"));

  installAdminInterceptor({ httpAdmin: app }, () => ({
    tunnelId: "tun_e4",
    sharedSecret: "sec",
    requireSecureAccess: true,
    url: "https://demo.nr-connect.com",
  }));

  const layerNames = app._router.stack.map((l) => l.name);
  const initIdx = layerNames.indexOf("expressInit");
  const nrIdx = layerNames.indexOf("nrConnectAdminInterceptor");
  const routeIdx = layerNames.indexOf("bound dispatch");
  assert.ok(nrIdx > initIdx, "interceptor must run after expressInit");
  assert.ok(nrIdx < routeIdx, "interceptor must run before pre-existing routes");

  // 3. Nested Node-RED hierarchy: outerApp -> apiAdminApp (editorApp + runtimeHttpAdmin) & httpNode
  //    installAdminInterceptor must prepend onto apiAdminApp (httpAdmin.parent), NOT outerApp or runtimeHttpAdmin
  const outerApp = express();
  const apiAdminApp = express();
  const editorApp = express();
  const runtimeHttpAdmin = express();
  const runtimeHttpNode = express();

  editorApp.get("/", (_req, res) => res.send("editor-html"));
  apiAdminApp.use(editorApp);
  apiAdminApp.use(runtimeHttpAdmin);
  outerApp.use("/", apiAdminApp);
  outerApp.use("/", runtimeHttpNode);

  installAdminInterceptor(
    { httpAdmin: runtimeHttpAdmin, httpNode: runtimeHttpNode },
    () => ({
      tunnelId: "tun_nested",
      sharedSecret: "sec",
      requireSecureAccess: true,
      url: "https://demo.nr-connect.com",
    })
  );

  const apiAdminLayers = apiAdminApp._router.stack.map((l) => l.name);
  const outerLayers = outerApp._router.stack.map((l) => l.name);
  assert.ok(
    apiAdminLayers.includes("nrConnectAdminInterceptor"),
    "interceptor must be installed on api.httpAdmin (httpAdmin.parent)"
  );
  assert.ok(
    apiAdminLayers.indexOf("nrConnectAdminInterceptor") < apiAdminLayers.indexOf("mounted_app"),
    "interceptor must run before editorApp mounted_app"
  );
  assert.equal(
    outerLayers.includes("nrConnectAdminInterceptor"),
    false,
    "interceptor must not attach to outer shared server app"
  );
});

test("expressInterceptor: redirects browser LAN navigations to secure NR Connect URL while returning 403 for API/XHR", () => {
  const secret = "lan_redirect_secret";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-redirect-test-"));

  try {
    const makeRes = () => {
      const headers = {};
      return {
        statusCode: null,
        redirectStatus: null,
        redirectLocation: null,
        body: null,
        headers,
        setHeader(k, v) {
          headers[k.toLowerCase()] = v;
        },
        redirect(code, loc) {
          this.redirectStatus = code;
          this.redirectLocation = loc;
        },
        status(code) {
          this.statusCode = code;
          return {
            json: (payload) => {
              this.body = payload;
            },
          };
        },
      };
    };

    // Helper unit assertions
    assert.equal(
      buildSecureRedirectUrl("https://my-inst.nr-connect.com", {
        originalUrl: "/dashboard/lights?tab=2",
      }),
      "https://my-inst.nr-connect.com/dashboard/lights?tab=2"
    );
    // Prevent open redirect via protocol-relative path
    assert.equal(
      buildSecureRedirectUrl("https://my-inst.nr-connect.com", {
        originalUrl: "//evil.com/phish",
      }),
      "https://my-inst.nr-connect.com/evil.com/phish"
    );
    // Reject non-HTTPS base URLs
    assert.equal(buildSecureRedirectUrl("http://insecure.example.com", { originalUrl: "/" }), null);
    assert.equal(buildSecureRedirectUrl("javascript:alert(1)", { originalUrl: "/" }), null);
    assert.equal(buildSecureRedirectUrl(null, { originalUrl: "/" }), null);

    // 1. Browser navigation on Admin Editor -> 302 redirect to secure URL
    const stack = [];
    installAdminInterceptor(
      { httpAdmin: { _router: { stack } } },
      () => ({
        tunnelId: "tun_redirect",
        sharedSecret: secret,
        requireSecureAccess: true,
        userDir: tmpDir,
        url: "https://my-inst.nr-connect.com",
      })
    );
    const adminMw = stack[0].handle;

    const browserRes = makeRes();
    let nextCalled = false;
    adminMw(
      {
        method: "GET",
        originalUrl: "/#flow/abc",
        headers: {
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "sec-fetch-mode": "navigate",
        },
        socket: { remoteAddress: "10.0.10.50" },
      },
      browserRes,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, false);
    assert.equal(browserRes.redirectStatus, 302);
    assert.equal(browserRes.redirectLocation, "https://my-inst.nr-connect.com/#flow/abc");
    assert.equal(browserRes.headers["cache-control"], "no-store");

    // 2. Browser navigation on Dashboard (httpNode) -> 302 redirect preserving path & query
    const nodeMw = createNrConnectMiddleware(() => ({
      tunnelId: "tun_redirect",
      sharedSecret: secret,
      requireSecureAccess: true,
      userDir: tmpDir,
      url: "https://my-inst.nr-connect.com",
    }));
    const dashRes = makeRes();
    nodeMw(
      {
        method: "GET",
        originalUrl: "/dashboard/home?view=compact",
        headers: { accept: "text/html" },
        socket: { remoteAddress: "10.0.10.50" },
      },
      dashRes,
      () => {
        throw new Error("should not call next");
      }
    );
    assert.equal(dashRes.redirectStatus, 302);
    assert.equal(dashRes.redirectLocation, "https://my-inst.nr-connect.com/dashboard/home?view=compact");

    // 3. API / JSON / XHR / subresource / POST requests still receive 403 JSON
    const nonBrowserReqs = [
      { method: "GET", originalUrl: "/nr-connect/status", headers: { accept: "application/json" } },
      { method: "GET", originalUrl: "/debug-utils.js", headers: { accept: "*/*", "sec-fetch-mode": "no-cors" } },
      { method: "GET", originalUrl: "/flows", headers: { accept: "text/html", "x-requested-with": "XMLHttpRequest" } },
      { method: "GET", originalUrl: "/flows", headers: { accept: "text/html", "sec-fetch-mode": "cors" } },
      { method: "POST", originalUrl: "/flows", headers: { accept: "text/html" } },
    ];
    for (const reqSpec of nonBrowserReqs) {
      assert.equal(isBrowserNavigationRequest(reqSpec), false);
      const r = makeRes();
      adminMw(
        { ...reqSpec, socket: { remoteAddress: "10.0.10.50" } },
        r,
        () => {
          throw new Error("should not call next");
        }
      );
      assert.equal(r.redirectStatus, null);
      assert.equal(r.statusCode, 403);
      assert.match(r.body.error, /Direct access to Editor disabled/);
    }

    // 4. Missing config.url falls back to 403 JSON even for browser navigation
    const noUrlStack = [];
    installAdminInterceptor(
      { httpAdmin: { _router: { stack: noUrlStack } } },
      () => ({
        tunnelId: "tun_redirect",
        sharedSecret: secret,
        requireSecureAccess: true,
        userDir: tmpDir,
        url: null,
      })
    );
    const noUrlRes = makeRes();
    noUrlStack[0].handle(
      {
        method: "GET",
        originalUrl: "/",
        headers: { accept: "text/html", "sec-fetch-mode": "navigate" },
        socket: { remoteAddress: "10.0.10.50" },
      },
      noUrlRes,
      () => {
        throw new Error("should not call next");
      }
    );
    assert.equal(noUrlRes.redirectStatus, null);
    assert.equal(noUrlRes.statusCode, 403);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("expressInterceptor: redirects Cloudflare-fronted host navigations (e.g. Render) when requireSecureAccess is enabled and fails closed otherwise", () => {
  const secret = "cf_render_redirect_secret";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-cf-redirect-test-"));

  try {
    const makeRes = () => {
      const headers = {};
      return {
        statusCode: null,
        redirectStatus: null,
        redirectLocation: null,
        body: null,
        headers,
        setHeader(k, v) {
          headers[k.toLowerCase()] = v;
        },
        redirect(code, loc) {
          this.redirectStatus = code;
          this.redirectLocation = loc;
        },
        status(code) {
          this.statusCode = code;
          return {
            json: (payload) => {
              this.body = payload;
            },
          };
        },
      };
    };

    const activeConfig = {
      tunnelId: "tun_cf_redirect",
      sharedSecret: secret,
      requireSecureAccess: true,
      userDir: tmpDir,
      url: "https://my-inst.nr-connect.com",
    };

    const adminStack = [];
    installAdminInterceptor(
      { httpAdmin: { _router: { stack: adminStack } } },
      () => activeConfig
    );
    const adminMw = adminStack[0].handle;
    const nodeMw = createNrConnectMiddleware(() => activeConfig);
    const failNext = () => {
      throw new Error("should not call next on unsigned CF-proxied request");
    };

    // 1. Browser navigation on Render (*.onrender.com) with cf-ray/cf-connecting-ip -> 302 redirect on Editor & Dashboard
    const editorRes = makeRes();
    adminMw(
      {
        method: "GET",
        originalUrl: "/#flow/xyz",
        headers: {
          host: "nr-connect-test.onrender.com",
          "cf-ray": "a68111afd91f8327-FSD",
          "cf-connecting-ip": "198.51.100.10",
          accept: "text/html,application/xhtml+xml",
          "sec-fetch-mode": "navigate",
        },
        socket: { remoteAddress: "127.0.0.1" },
      },
      editorRes,
      failNext
    );
    assert.equal(editorRes.redirectStatus, 302);
    assert.equal(editorRes.redirectLocation, "https://my-inst.nr-connect.com/#flow/xyz");
    assert.equal(editorRes.headers["cache-control"], "no-store");

    const dashRes = makeRes();
    nodeMw(
      {
        method: "GET",
        originalUrl: "/dashboard/overview?tab=1",
        headers: {
          host: "nr-connect-test.onrender.com",
          "cf-ray": "a68111afd91f8327-FSD",
          accept: "text/html",
        },
        socket: { remoteAddress: "10.0.0.5" },
      },
      dashRes,
      failNext
    );
    assert.equal(dashRes.redirectStatus, 302);
    assert.equal(dashRes.redirectLocation, "https://my-inst.nr-connect.com/dashboard/overview?tab=1");
    assert.equal(dashRes.headers["cache-control"], "no-store");

    // 2. Non-navigation API/XHR/POST on Render host with cf-ray -> 403 JSON
    for (const reqSpec of [
      { method: "GET", originalUrl: "/flows", headers: { accept: "application/json" } },
      { method: "GET", originalUrl: "/flows", headers: { accept: "text/html", "x-requested-with": "XMLHttpRequest" } },
      { method: "POST", originalUrl: "/flows", headers: { accept: "text/html" } },
    ]) {
      const apiRes = makeRes();
      adminMw(
        {
          ...reqSpec,
          headers: {
            host: "nr-connect-test.onrender.com",
            "cf-ray": "a68111afd91f8327-FSD",
            ...reqSpec.headers,
          },
          socket: { remoteAddress: "127.0.0.1" },
        },
        apiRes,
        failNext
      );
      assert.equal(apiRes.redirectStatus, null);
      assert.equal(apiRes.statusCode, 403);
      assert.match(apiRes.body.error, /Invalid or expired NR Connect signature/);
    }

    // 3. Invalid X-NR-Connect-Signature on browser navigation -> always 403 JSON (even on different Host)
    const forgedSigRes = makeRes();
    adminMw(
      {
        method: "GET",
        originalUrl: "/",
        headers: {
          host: "nr-connect-test.onrender.com",
          "cf-ray": "a68111afd91f8327-FSD",
          "x-nr-connect-signature": "bad_sig",
          accept: "text/html",
          "sec-fetch-mode": "navigate",
        },
        socket: { remoteAddress: "127.0.0.1" },
      },
      forgedSigRes,
      failNext
    );
    assert.equal(forgedSigRes.redirectStatus, null);
    assert.equal(forgedSigRes.statusCode, 403);

    // 4. Same host as config.url (including case/port variation), missing Host, or malformed Host -> 403 JSON (no loop)
    for (const hostHeader of [
      "my-inst.nr-connect.com",
      "MY-INST.NR-CONNECT.COM:443",
      undefined,
      "evil.com@my-inst.nr-connect.com",
    ]) {
      const headers = {
        "cf-ray": "a68111afd91f8327-FSD",
        accept: "text/html",
        "sec-fetch-mode": "navigate",
      };
      if (hostHeader !== undefined) {
        headers.host = hostHeader;
      }
      const sameOrBadHostRes = makeRes();
      adminMw(
        {
          method: "GET",
          originalUrl: "/",
          headers,
          socket: { remoteAddress: "127.0.0.1" },
        },
        sameOrBadHostRes,
        failNext
      );
      assert.equal(sameOrBadHostRes.redirectStatus, null);
      assert.equal(sameOrBadHostRes.statusCode, 403);
    }

    // 5. requireSecureAccess: false (even with .nr-connect-unlock present) still fails closed with 403 and never calls next()
    fs.writeFileSync(path.join(tmpDir, ".nr-connect-unlock"), "1");
    activeConfig.requireSecureAccess = false;
    const disabledRes = makeRes();
    adminMw(
      {
        method: "GET",
        originalUrl: "/",
        headers: {
          host: "nr-connect-test.onrender.com",
          "cf-ray": "a68111afd91f8327-FSD",
          accept: "text/html",
          "sec-fetch-mode": "navigate",
        },
        socket: { remoteAddress: "127.0.0.1" },
      },
      disabledRes,
      failNext
    );
    assert.equal(disabledRes.redirectStatus, null);
    assert.equal(disabledRes.statusCode, 403);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("security hardening: TUNNEL_TOKEN via env, connector URL allowlist, https apiUrl, CF-proxied fail-closed, and admin role enforcement", async () => {
  // 1. TunnelDaemon passes token in env, never in CLI args
  let spawnedArgs = null;
  let spawnedOpts = null;
  const d = new TunnelDaemon({
    binaryPath: "/usr/bin/cloudflared",
    cfTunnelToken: "secret_cf_token_value",
    logger: { info() {}, warn() {}, error() {} },
    spawnImpl: (_bin, args, opts) => {
      spawnedArgs = args;
      spawnedOpts = opts;
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.pid = 4242;
      child.kill = () => {};
      return child;
    },
  });
  d.start();
  assert.equal(spawnedArgs.includes("--token"), false);
  assert.equal(spawnedArgs.includes("secret_cf_token_value"), false);
  assert.equal(spawnedOpts.env.TUNNEL_TOKEN, "secret_cf_token_value");
  d.stop();

  // 2. binaryManager rejects non-Cloudflare download URLs and path-traversal binName
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-sec-"));
  try {
    await assert.rejects(
      () =>
        downloadAndStageBinary(tmpDir, { info() {}, warn() {}, error() {} }, {
          platform: "linux",
          arch: "x64",
          manifest: {
            version: "2026.11.0",
            baseUrl: "https://evil.example.com/releases",
            assets: {
              "linux-x64": {
                filename: "cloudflared-linux-amd64",
                binName: "cloudflared",
                isTgz: false,
                sha256: "a".repeat(64),
              },
            },
          },
          fetchImpl: async () => new Response("evil"),
        }),
      /official Cloudflare GitHub releases/i
    );

    // 3. tokenCodec rejects non-HTTPS non-loopback apiUrl
    const httpToken = encodeCompositeToken({
      tunnelId: "inst_1",
      cfTunnelToken: "cf_tok",
      sharedSecret: "sec_1",
      apiUrl: "http://evil.example.com",
    });
    assert.throws(() => decodeCompositeToken(httpToken), /must use https/i);

    // 4. expressInterceptor fails closed on Cloudflare-proxied requests missing worker headers even on 127.0.0.1
    const secret = "s".repeat(64);
    const adminStack = [];
    installAdminInterceptor(
      { httpAdmin: { _router: { stack: adminStack } } },
      () => ({ tunnelId: "inst_sec", sharedSecret: secret, requireSecureAccess: true, userDir: tmpDir })
    );
    const adminMw = adminStack[0].handle;

    let cfStatus = null;
    adminMw(
      {
        method: "GET",
        originalUrl: "/flows",
        headers: { "cf-connecting-ip": "203.0.113.5" },
        socket: { remoteAddress: "127.0.0.1" },
      },
      {
        status(code) {
          cfStatus = code;
          return { json() {} };
        },
      },
      () => {
        throw new Error("should not call next for CF-proxied request without worker headers");
      }
    );
    assert.equal(cfStatus, 403);

    // 5. installAdminInterceptor blocks signed webhook/operator requests targeting admin & Dashboard 2.0 admin routes
    const webhookUserObj = { userId: "webhook", email: "webhook@system", role: "webhook" };
    for (const [method, pathname] of [
      ["GET", "/nr-connect/status"],
      ["PATCH", "/dashboard/api/v1/ui_base/edit/page_1"],
      ["POST", "/dashboard/chart/c_1/clear"],
    ]) {
      let webhookAdminStatus = null;
      adminMw(
        {
          method,
          originalUrl: pathname,
          headers: signHeaders(secret, webhookUserObj, [], Date.now(), {
            tunnelId: "inst_sec",
            method,
            pathname,
          }),
          socket: { remoteAddress: "127.0.0.1" },
        },
        {
          status(code) {
            webhookAdminStatus = code;
            return { json() {} };
          },
        },
        () => {
          throw new Error(`webhook role must not access ${method} ${pathname}`);
        }
      );
      assert.equal(webhookAdminStatus, 403);
    }

    // Operator role blocked from /dashboard/api/*, /dashboard/chart/*, and POST /resources/*
    const opUserObj = { userId: "u_op", email: "op@example.com", role: "operator" };
    for (const [method, pathname] of [
      ["PATCH", "/dashboard/api/v1/ui_base/flows"],
      ["PATCH", "/dashboard/api/v1/ui_base/edit/page_1"],
      ["POST", "/dashboard/chart/c_1/clear"],
      ["POST", "/resources/@nr-connect/node-red/ui-nr-connect-profile.umd.js"],
      ["GET", "/DASHBOARD/API/v1/ui_base/flows"],
    ]) {
      let opStatus = null;
      adminMw(
        {
          method,
          originalUrl: pathname,
          headers: signHeaders(secret, opUserObj, ["page_1"], Date.now(), {
            tunnelId: "inst_sec",
            method,
            pathname,
          }),
          socket: { remoteAddress: "10.0.0.5" },
        },
        {
          status(code) {
            opStatus = code;
            return { json() {} };
          },
        },
        () => {
          throw new Error(`operator must not access ${method} ${pathname}`);
        }
      );
      assert.equal(opStatus, 403);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("security & reliability regressions: spoofing, PII scrubbing, reverse proxy loopback, binary bounds, daemon recovery, lifecycle, notify caps", async () => {
  const {
    stripClientUserForBroadcast,
    wrapDashboardSocketEmit,
    pruneSocketUserCache,
    enforceRequireSecureAccessOnSockets,
    filterDashboardSetupPayload,
  } = require("../lib/dashboardRbac");
  const { isLocalEscapeHatchActive } = require("../lib/expressInterceptor");
  const nrNotifyFactory = require("../nodes/nr-connect-notify");

  // 1. msg._client.user spoofing stripped on unauthenticated/local sockets & when includeClientData is off
  const cache = new Map();
  const hooks = createDashboardPluginHooks({
    RED: { nodes: { getNode: () => null, eachNode() {} } },
    getPluginConfig: () => ({ tunnelId: "t1", sharedSecret: "sec" }),
    socketUserCache: cache,
  });
  const localConn = { id: "local_sock" };
  const spoofedIn = { payload: "x", _client: { socketId: "s", user: { role: "admin" } } };
  const credOut = hooks.onAddConnectionCredentials(localConn, {
    payload: "x",
    _client: { socketId: "s", user: { role: "admin" } },
  });
  assert.equal(credOut._client.user, undefined);
  assert.equal(credOut._client.socketId, "s");

  const actionOut = hooks.onAction(localConn, "w_any", spoofedIn);
  assert.equal(actionOut._client.user, undefined);
  const changeOut = hooks.onChange(localConn, "w_any", spoofedIn);
  assert.equal(changeOut._client.user, undefined);
  const sendOut = hooks.onSend(localConn, "w_any", spoofedIn);
  assert.equal(sendOut._client.user, undefined);

  // 2. Outbound Socket.IO broadcast scrubs _client.user even for admin sockets
  const emitted = [];
  const adminSocket = {
    nrConnectAllowedPages: ["*"],
    emit(event, ...args) {
      emitted.push({ event, args });
    },
  };
  wrapDashboardSocketEmit(adminSocket, { nodes: { getNode: () => null, eachNode() {} } });
  const srcMsg = { payload: "hello", _client: { socketId: "s1", user: { email: "a@b.com", role: "admin" } } };
  adminSocket.emit("msg-input:w_1", srcMsg);
  assert.equal(emitted[0].args[0]._client.user, undefined);
  assert.equal(emitted[0].args[0]._client.socketId, "s1");
  assert.equal(srcMsg._client.user.email, "a@b.com"); // original untouched
  assert.equal(stripClientUserForBroadcast({ payload: 1 }).payload, 1);

  // Empty allowedPages hides UI-scoped widgets
  const emptyFiltered = filterDashboardSetupPayload(
    {
      dashboards: { d1: { id: "d1" } },
      pages: [{ id: "p1" }],
      groups: [{ id: "g1", page: "p1" }],
      widgets: [{ id: "w_ui", props: { ui: "d1" } }],
    },
    []
  );
  assert.equal(emptyFiltered.widgets.length, 0);

  // 3. Loopback with X-Forwarded-For is blocked under requireSecureAccess unless .nr-connect-unlock exists
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-reg-"));
  try {
    assert.equal(
      isLocalEscapeHatchActive(
        { headers: { "x-forwarded-for": "203.0.113.10" }, socket: { remoteAddress: "127.0.0.1" } },
        tmpDir
      ),
      false
    );
    fs.writeFileSync(path.join(tmpDir, ".nr-connect-unlock"), "1");
    assert.equal(
      isLocalEscapeHatchActive(
        { headers: { "x-forwarded-for": "203.0.113.10" }, socket: { remoteAddress: "127.0.0.1" } },
        tmpDir
      ),
      true
    );
    fs.unlinkSync(path.join(tmpDir, ".nr-connect-unlock"));

    // 4. enforceRequireSecureAccessOnSockets disconnects unverified non-loopback sockets; pruneSocketUserCache removes stale IDs
    let disconnected = false;
    const mockRedSockets = {
      nodes: {
        eachNode(cb) {
          cb({ id: "b1", type: "ui-base" });
        },
        getNode(id) {
          if (id === "b1") {
            return {
              uiShared: {
                connections: {
                  s_lan: {
                    id: "s_lan",
                    request: { headers: {}, socket: { remoteAddress: "192.168.1.25" } },
                    disconnect() {
                      disconnected = true;
                    },
                  },
                },
              },
            };
          }
          return null;
        },
      },
    };
    enforceRequireSecureAccessOnSockets(
      mockRedSockets,
      () => ({ requireSecureAccess: true, userDir: tmpDir }),
      { isLocalEscapeHatchActive }
    );
    assert.equal(disconnected, true);

    cache.set("s_lan", { email: "live@x.com" });
    cache.set("s_stale", { email: "gone@x.com" });
    pruneSocketUserCache(mockRedSockets, cache);
    assert.equal(cache.has("s_lan"), true);
    assert.equal(cache.has("s_stale"), false);

    // 5. binaryManager enforces maxBytes cap and rejects symlinked binaries
    const oversizedPayload = Buffer.alloc(1024, 1);
    const oversizedSha = crypto.createHash("sha256").update(oversizedPayload).digest("hex");
    await assert.rejects(
      () =>
        downloadAndStageBinary(tmpDir, { info() {}, warn() {}, error() {} }, {
          platform: "linux",
          arch: "x64",
          maxBytes: 128,
          smokeCheck: false,
          manifest: {
            version: "2026.12.0",
            baseUrl: "https://github.com/cloudflare/cloudflared/releases/download/2026.12.0",
            assets: {
              "linux-x64": {
                filename: "cloudflared-linux-amd64",
                binName: "cloudflared",
                isTgz: false,
                sha256: oversizedSha,
              },
            },
          },
          fetchImpl: async () => new Response(oversizedPayload, { status: 200 }),
        }),
      /maximum allowed size/i
    );

    const tgzBuf = Buffer.from("tgz");
    const tgzSha = crypto.createHash("sha256").update(tgzBuf).digest("hex");
    await assert.rejects(
      () =>
        downloadAndStageBinary(tmpDir, { info() {}, warn() {}, error() {} }, {
          platform: "darwin",
          arch: "arm64",
          smokeCheck: false,
          manifest: {
            version: "2026.12.0",
            baseUrl: "https://github.com/cloudflare/cloudflared/releases/download/2026.12.0",
            assets: {
              "darwin-arm64": {
                filename: "cloudflared-darwin-arm64.tgz",
                binName: "cloudflared",
                isTgz: true,
                sha256: tgzSha,
              },
            },
          },
          fetchImpl: async () => new Response(tgzBuf, { status: 200 }),
          execFileSyncImpl: (cmd, args) => {
            if (cmd === "tar") {
              const outDir = args[3];
              fs.writeFileSync(path.join(outDir, "cloudflared"), "x");
            }
            return "";
          },
          fsImpl: {
            ...fs,
            lstatSync: () => ({ isSymbolicLink: () => true, isFile: () => false }),
          },
        }),
      /regular file/i
    );

    // 6. TunnelDaemon strips NR_CONNECT_TOKEN from child env and schedules restart on spawn error
    process.env.NR_CONNECT_TOKEN = "nrc_secret_should_not_leak";
    let childEnvCaptured = null;
    const states = [];
    const daemon = new TunnelDaemon({
      binaryPath: "/usr/bin/cloudflared",
      cfTunnelToken: "cf_tok",
      logger: { info() {}, warn() {}, error() {} },
      onStatusChange: (s) => states.push(s.state),
      spawnImpl: (_bin, _args, opts) => {
        childEnvCaptured = opts.env;
        const c = new EventEmitter();
        c.stdout = new EventEmitter();
        c.stderr = new EventEmitter();
        c.kill = () => {};
        queueMicrotask(() => c.emit("error", new Error("ENOENT")));
        return c;
      },
    });
    daemon.start();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(childEnvCaptured.NR_CONNECT_TOKEN, undefined);
    assert.equal(childEnvCaptured.TUNNEL_TOKEN, "cf_tok");
    assert.ok(states.includes("reconnecting"));
    daemon.stop();
    delete process.env.NR_CONNECT_TOKEN;

    // 7. manager.stop() clears pluginConfig immediately so lockdown disables on uninstall, and heartbeat recovers failed boot
    let ensureAttempt = 0;
    let syncAttempt = 0;
    let daemonStarted = 0;
    const rawTok = encodeCompositeToken({
      tunnelId: "inst_rec",
      cfTunnelToken: "cf_rec",
      sharedSecret: "sec_rec",
      apiUrl: "https://app.nr-connect.com",
    });
    fs.writeFileSync(
      path.join(tmpDir, ".nr-connect.json"),
      JSON.stringify({ rawToken: rawTok, requireSecureAccess: true })
    );
    const mgr = createConnectionManager({
      RED: { version: () => "5.0.0", log: {}, comms: { publish() {} }, nodes: { eachNode() {} } },
      userDir: tmpDir,
      heartbeatIntervalMs: 25,
      ensureBinary: async () => {
        ensureAttempt += 1;
        if (ensureAttempt === 1) throw new Error("network down at boot");
        return "/tmp/cloudflared";
      },
      spawnDaemon: () => {
        daemonStarted += 1;
        return { stop() {} };
      },
      syncPortal: async () => {
        syncAttempt += 1;
        if (syncAttempt === 1) {
          const err = new Error("offline at boot");
          err.status = 503;
          throw err;
        }
        return {
          ok: true,
          pagesCount: 0,
          response: { ok: true, requireSecureAccess: true },
        };
      },
    });
    await mgr.init();
    assert.equal(mgr.getStatus().connector, "error");
    assert.equal(daemonStarted, 0);
    assert.ok(mgr.getActiveConfig());
    await new Promise((r) => setTimeout(r, 90));
    assert.ok(daemonStarted >= 1, "Expected heartbeat to recover connector startup");
    mgr.stop();
    assert.equal(mgr.getActiveConfig(), null);
    assert.equal(mgr.getStatus().connected, false);

    // 8. nr-connect-notify caps emails (200) and extra data keys (50) / string lengths (2000)
    const manyEmails = Array.from({ length: 250 }, (_, i) => `u${i}@example.com`);
    const bigData = Object.fromEntries(
      Array.from({ length: 60 }, (_, i) => [`k${i}`, "v".repeat(2500)])
    );
    const notifyPayload = await nrNotifyFactory.buildNotificationPayload(
      { util: { evaluateNodeProperty: (v, _t, _n, _m, cb) => cb(null, v) } },
      {},
      { title: "Alert", titleType: "str", body: "body", bodyType: "str", target: "emails" },
      { payload: "hi", notification: { emails: manyEmails, data: bigData } }
    );
    assert.equal(notifyPayload.emails.length, 200);
    assert.equal(Object.keys(notifyPayload.data).length, 50);
    assert.equal(notifyPayload.data.k0.length, 2000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("binaryManager slow/stalled network resilience: streaming SHA-256, idle vs total timeout, and async probe diagnostics", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-bin-net-"));
  const silentLogger = { info() {}, warn() {}, error() {} };
  const payload = Buffer.from("#!/bin/sh\necho cloudflared version 2026.12.0\n", "utf8");
  const payloadSha = crypto.createHash("sha256").update(payload).digest("hex");
  const testManifest = {
    version: "2026.12.0",
    baseUrl: "https://github.com/cloudflare/cloudflared/releases/download/2026.12.0",
    assets: {
      "linux-x64": {
        filename: "cloudflared-linux-amd64",
        binName: "cloudflared",
        isTgz: false,
        sha256: payloadSha,
      },
    },
  };

  function makeChunkedResponse(chunks, delayMs, signal, hangAfterFirst = false) {
    let idx = 0;
    const stream = new ReadableStream({
      pull(controller) {
        return new Promise((resolve) => {
          if (idx >= chunks.length) {
            controller.close();
            resolve();
            return;
          }
          if (hangAfterFirst && idx >= 1) {
            const onAbort = () => {
              controller.error(signal?.reason || new Error("Aborted"));
              resolve();
            };
            if (signal?.aborted) {
              onAbort();
              return;
            }
            signal?.addEventListener("abort", onAbort, { once: true });
            return;
          }
          const timer = setTimeout(() => {
            if (signal?.aborted) {
              controller.error(signal.reason || new Error("Aborted"));
              resolve();
              return;
            }
            controller.enqueue(chunks[idx]);
            idx += 1;
            resolve();
          }, delayMs);
          signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              controller.error(signal.reason || new Error("Aborted"));
              resolve();
            },
            { once: true }
          );
        });
      },
    });
    return new Response(stream, { status: 200 });
  }

  try {
    // 1. Slow-but-steady multi-chunk download exceeding idleTimeoutMs in total (4 * 45ms = 180ms > 120ms) succeeds
    const parts = [
      payload.subarray(0, 10),
      payload.subarray(10, 20),
      payload.subarray(20, 30),
      payload.subarray(30),
    ];
    const staged = await downloadAndStageBinary(tmpDir, silentLogger, {
      platform: "linux",
      arch: "x64",
      manifest: testManifest,
      idleTimeoutMs: 120,
      timeoutMs: 2000,
      fetchImpl: async (_url, init) => makeChunkedResponse(parts, 45, init?.signal, false),
      execFileImpl: (_bin, _args, _opts, cb) => cb(null, "cloudflared version 2026.12.0\n", ""),
    });
    assert.equal(staged.version, "2026.12.0");
    assert.equal(staged.sha256, payloadSha);
    assert.deepEqual(fs.readFileSync(staged.stagedPath), payload);
    fs.rmSync(staged.stagingDir, { recursive: true, force: true });

    // 2. Stalled stream aborts after idleTimeoutMs and cleans up staging directory
    await assert.rejects(
      () =>
        downloadAndStageBinary(tmpDir, silentLogger, {
          platform: "linux",
          arch: "x64",
          manifest: testManifest,
          idleTimeoutMs: 80,
          timeoutMs: 2000,
          smokeCheck: false,
          fetchImpl: async (_url, init) => makeChunkedResponse(parts, 10, init?.signal, true),
        }),
      /stalled/i
    );

    // 3. Hard ceiling timeoutMs aborts even if chunks keep trickling in
    const trickleParts = Array.from({ length: 10 }, () => Buffer.from("aaaa"));
    await assert.rejects(
      () =>
        downloadAndStageBinary(tmpDir, silentLogger, {
          platform: "linux",
          arch: "x64",
          manifest: testManifest,
          idleTimeoutMs: 500,
          timeoutMs: 100,
          smokeCheck: false,
          fetchImpl: async (_url, init) => makeChunkedResponse(trickleParts, 35, init?.signal, false),
        }),
      /timed out/i
    );

    // 4. Async probeBinaryVersion surfaces ETIMEDOUT and EACCES in smoke-check error
    await assert.rejects(
      () =>
        downloadAndStageBinary(tmpDir, silentLogger, {
          platform: "linux",
          arch: "x64",
          manifest: testManifest,
          probeTimeoutMs: 250,
          fetchImpl: async () => new Response(payload, { status: 200 }),
          execFileImpl: (_bin, _args, _opts, cb) => {
            const err = new Error("Command failed");
            err.killed = true;
            cb(err, "", "");
          },
        }),
      /smoke check.*timed out after 250ms/i
    );

    await assert.rejects(
      () =>
        downloadAndStageBinary(tmpDir, silentLogger, {
          platform: "linux",
          arch: "x64",
          manifest: testManifest,
          fetchImpl: async () => new Response(payload, { status: 200 }),
          execFileImpl: (_bin, _args, _opts, cb) => {
            const err = new Error("spawn EACCES");
            err.code = "EACCES";
            cb(err, "", "");
          },
        }),
      /smoke check.*EACCES/i
    );

    const remainingStaging = fs
      .readdirSync(path.join(tmpDir, "bin"))
      .filter((n) => n.startsWith(".staging-"));
    assert.deepEqual(remainingStaging, []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("connectionManager slow/metered network hardening: diagnostics connectorError, no startup double-download, backoff + manual bypass, and connect grace", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-mgr-net-"));
  const token = encodeCompositeToken({
    tunnelId: "inst_net01",
    cfTunnelToken: "cf_net",
    sharedSecret: "sec_net",
    apiUrl: "https://app.nr-connect.com",
  });
  fs.writeFileSync(
    path.join(tmpDir, ".nr-connect.json"),
    JSON.stringify({ rawToken: token, requireSecureAccess: false })
  );

  try {
    let fakeNow = 100000;
    let ensureCalls = 0;
    let shouldFailEnsure = true;
    let daemonSpawns = 0;

    const mgr = createConnectionManager({
      RED: { version: () => "4.1.18", log: {}, comms: { publish() {} }, nodes: { eachNode() {} } },
      userDir: tmpDir,
      heartbeatIntervalMs: 60 * 60 * 1000,
      nowMs: () => fakeNow,
      connectorRetryBaseDelayMs: 1000,
      ensureBinary: async () => {
        ensureCalls += 1;
        if (shouldFailEnsure) {
          throw new Error(
            "cloudflared failed downloading https://github.com/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-linux-arm: timed out"
          );
        }
        return "/tmp/cloudflared";
      },
      spawnDaemon: (opts) => {
        daemonSpawns += 1;
        opts.onStatusChange({ state: "connected" });
        return { stop() {} };
      },
      syncPortal: async () => ({
        ok: true,
        pagesCount: 0,
        response: { ok: true, requireSecureAccess: false },
      }),
    });

    // 1. Boot failure does NOT immediately re-download during performSync("startup"), and records sanitized connectorError
    await mgr.init();
    assert.equal(ensureCalls, 1);
    const diagBoot = mgr.getDiagnostics();
    assert.equal(diagBoot.connectorState, "error");
    assert.ok(diagBoot.connectorError && diagBoot.connectorError.includes("timed out"));
    assert.equal(/cloudflare|cloudflared|github\.com/i.test(diagBoot.connectorError), false);

    // 2. First periodic sync is eligible immediately (failure #1 -> #2), then backoff (1000ms) gates next periodic sync
    await mgr.performSync("periodic");
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(ensureCalls, 2);

    await mgr.performSync("periodic");
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(ensureCalls, 2, "Backoff must suppress immediate second periodic retry");

    // Advancing clock past 1000ms allows retry #3, which sets backoff to 2000ms
    fakeNow += 1001;
    await mgr.performSync("periodic");
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(ensureCalls, 3);

    fakeNow += 1500;
    await mgr.performSync("periodic");
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(ensureCalls, 3, "Doubled 2000ms backoff must still suppress retry at +1500ms");

    // 3. Manual checkInNow() bypasses backoff and clears connectorError on recovery
    shouldFailEnsure = false;
    await mgr.checkInNow();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(ensureCalls, 4);
    assert.equal(daemonSpawns, 1);
    assert.equal(mgr.getStatus().connector, "connected");
    assert.equal(mgr.getDiagnostics().connectorError, null);
    mgr.stop();

    // 4. connect() returns within grace window with connector="preparing" when binary download is slow
    const commsPayloads = [];
    let releaseDownload;
    const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), "nr-mgr-grace-"));
    try {
      const slowMgr = createConnectionManager({
        RED: {
          version: () => "4.1.18",
          log: {},
          comms: { publish(_topic, data) { commsPayloads.push(data); } },
          nodes: { eachNode() {} },
        },
        userDir: tmpDir2,
        heartbeatIntervalMs: 60 * 60 * 1000,
        connectStartGraceMs: 30,
        ensureBinary: () =>
          new Promise((resolve) => {
            releaseDownload = () => resolve("/tmp/cloudflared");
          }),
        spawnDaemon: (opts) => {
          opts.onStatusChange({ state: "connecting" });
          return { stop() {} };
        },
        syncPortal: async () => ({
          ok: true,
          pagesCount: 0,
          response: { ok: true, requireSecureAccess: false, name: "Cerbo", url: "https://cerbo.nr-connect.com" },
        }),
      });

      const t0 = Date.now();
      const outcome = await slowMgr.connect(token);
      const elapsed = Date.now() - t0;
      assert.equal(outcome.status, 200);
      assert.equal(outcome.body.connected, true);
      assert.equal(outcome.body.connector, "preparing");
      assert.ok(elapsed < 500, `Expected connect() to return after ~30ms grace, took ${elapsed}ms`);

      releaseDownload();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(slowMgr.getStatus().connector, "connecting");
      assert.ok(commsPayloads.some((p) => p.connector === "connecting"));
      slowMgr.stop();
    } finally {
      fs.rmSync(tmpDir2, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
