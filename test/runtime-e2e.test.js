"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const RED = require("node-red");

const { encodeCompositeToken } = require("../lib/tokenCodec");
const { resolveBinaryUrl } = require("../lib/binaryManager");

function signHeaders(
  sharedSecret,
  user,
  allowedPages,
  { tunnelId = "inst_e2e_01", method = "GET", pathname = "/dashboard/socket.io/" } = {},
  timestamp = Date.now()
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

function parseEngineIoPayload(rawText) {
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

  const postRes = await fetch(
    `${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
    {
      method: "POST",
      headers: signFn("POST", "/dashboard/socket.io/"),
      body: connectionToken ? `40${JSON.stringify({ connectionToken })}` : "40",
    }
  );
  assert.equal(postRes.status, 200);

  const pollEvents = [];
  let socketId = null;
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const pollRes = await fetch(
      `${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
      { headers: signFn("GET", "/dashboard/socket.io/") }
    );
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
      await fetch(
        `${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
        { method: "POST", headers: signFn("POST", "/dashboard/socket.io/"), body: packet }
      );
    },
    async drain(serverSocket) {
      serverSocket?.emit?.("test:flush");
      const r = await fetch(
        `${baseUrl}/dashboard/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
        { headers: signFn("GET", "/dashboard/socket.io/") }
      );
      const txt = await r.text();
      return parseEngineIoPayload(txt).filter(
        (p) => p.type === "event" && p.event !== "test:flush"
      );
    },
  };
}

function startMockPortalServer() {
  const recorded = {
    syncs: [],
    registrations: [],
    sends: [],
  };

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const body = rawBody ? JSON.parse(rawBody) : null;

      if (req.method === "POST" && req.url === "/api/agent/sync") {
        recorded.syncs.push({ auth: req.headers.authorization, body });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            tunnelId: body.tunnelId,
            status: "online",
            requireSecureAccess: true,
            name: "E2E Plant",
            url: "https://e2e.nr-connect.com",
          })
        );
        return;
      }

      if (req.method === "GET" && req.url === "/api/push/config") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            configured: true,
            firebaseConfig: {
              apiKey: "k_e2e",
              authDomain: "e2e.firebaseapp.com",
              projectId: "e2e-proj",
              appId: "1:123:web:e2e",
              messagingSenderId: "123",
            },
            vapidKey: "vapid_e2e_key",
          })
        );
        return;
      }

      if (req.url === "/api/agent/push/register") {
        recorded.registrations.push({
          method: req.method,
          auth: req.headers.authorization,
          body,
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, registered: req.method === "POST" }));
        return;
      }

      if (req.method === "POST" && req.url === "/api/agent/push/send") {
        recorded.sends.push({ auth: req.headers.authorization, body });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            sentCount: 2,
            failedCount: 0,
            removedCount: 0,
            targetedUsersCount: 2,
          })
        );
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    });
  });

  return { server, recorded };
}

test("embedded Node-RED + Dashboard 2.0 E2E: active HMAC RBAC, FCM registration, and ui-nr-connect-profile -> nr-connect-notify flow", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-e2e-"));
  const portal = startMockPortalServer();
  await new Promise((resolve) => portal.server.listen(0, "127.0.0.1", resolve));
  const portalPort = portal.server.address().port;
  const portalUrl = `http://127.0.0.1:${portalPort}`;

  const sharedSecret = "e2e_hmac_shared_secret_64_bytes_abcdef";
  const rawToken = encodeCompositeToken({
    tunnelId: "inst_e2e_01",
    cfTunnelToken: "cf_e2e_fake_token",
    sharedSecret,
    apiUrl: portalUrl,
  });

  // Pre-seed cached binary so ensureCloudflaredBinary skips downloading from GitHub
  const { binName } = resolveBinaryUrl(process.platform, process.arch);
  const binDir = path.join(tmpDir, "bin");
  fs.mkdirSync(binDir, { recursive: true });
  const dummyBinPath = path.join(binDir, binName);
  if (process.platform === "win32") {
    fs.copyFileSync(process.execPath, dummyBinPath);
  } else {
    fs.writeFileSync(dummyBinPath, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  }

  const capturedMessages = [];
  let diagTriggered = false;

  const flows = [
    { id: "tab_e2e", type: "tab", label: "E2E Flow" },
    {
      id: "ui_base_e2e",
      type: "ui-base",
      name: "E2E Dashboard",
      path: "/dashboard",
      includeClientData: true,
    },
    {
      id: "ui_theme_e2e",
      type: "ui-theme",
      name: "E2E Theme",
      colors: {
        surface: "#ffffff",
        primary: "#0094CE",
        bgPage: "#eeeeee",
        groupBg: "#ffffff",
        groupOutline: "#cccccc",
      },
      sizes: {
        pagePadding: "12px",
        groupGap: "12px",
        groupBorderRadius: "4px",
        widgetGap: "12px",
      },
    },
    {
      id: "p_overview",
      type: "ui-page",
      name: "Main Overview",
      ui: "ui_base_e2e",
      theme: "ui_theme_e2e",
      path: "/overview",
      icon: "home",
      order: 1,
    },
    {
      id: "p_diag",
      type: "ui-page",
      name: "Admin Diagnostics",
      ui: "ui_base_e2e",
      theme: "ui_theme_e2e",
      path: "/diag",
      icon: "wrench",
      order: 2,
    },
    {
      id: "g_overview",
      type: "ui-group",
      name: "Overview Group",
      page: "p_overview",
      width: 6,
      order: 1,
    },
    {
      id: "g_diag",
      type: "ui-group",
      name: "Diag Group",
      page: "p_diag",
      width: 6,
      order: 1,
    },
    {
      id: "w_txt_overview",
      type: "ui-text",
      z: "tab_e2e",
      group: "g_overview",
      name: "Overview Status",
      label: "Status",
      order: 1,
      wires: [[]],
    },
    {
      id: "w_push_e2e",
      type: "ui-nr-connect-profile",
      z: "tab_e2e",
      name: "Profile & Push Widget",
      placement: "group",
      group: "g_overview",
      showPushToggle: true,
      pushLabel: "Alerts",
      order: 2,
      wires: [["n_notify_e2e"]],
    },
    {
      id: "n_notify_e2e",
      type: "nr-connect-notify",
      z: "tab_e2e",
      name: "Notify Downstream",
      title: "Subscription Update",
      titleType: "str",
      body: "payload",
      bodyType: "msg",
      pageId: "p_overview",
      target: "all",
      wires: [["fn_capture_e2e"]],
    },
    {
      id: "fn_capture_e2e",
      type: "function",
      z: "tab_e2e",
      name: "Capture Push Result",
      func: "global.get('onCapture')(msg); return msg;",
      outputs: 1,
      wires: [[]],
    },
    {
      id: "w_txt_diag",
      type: "ui-text",
      z: "tab_e2e",
      group: "g_diag",
      name: "Secret Diag",
      label: "Secret",
      order: 1,
      wires: [[]],
    },
    {
      id: "w_btn_diag",
      type: "ui-button",
      z: "tab_e2e",
      group: "g_diag",
      name: "Diag Restart",
      label: "Restart",
      payload: "restart",
      payloadType: "str",
      order: 2,
      wires: [["fn_diag_e2e"]],
    },
    {
      id: "fn_diag_e2e",
      type: "function",
      z: "tab_e2e",
      name: "Diag Flag",
      func: "global.get('onDiag')(); return msg;",
      outputs: 1,
      wires: [[]],
    },
    {
      id: "w_notif_e2e",
      type: "ui-notification",
      z: "tab_e2e",
      ui: "ui_base_e2e",
      name: "User Alert",
      position: "top right",
      displayTime: 3,
      showCountdown: true,
      outputs: 1,
      allowDismiss: true,
      dismissText: "Close",
      allowConfirm: false,
      confirmText: "Confirm",
      raw: false,
      className: "",
      wires: [[]],
    },
  ];

  fs.writeFileSync(
    path.join(tmpDir, "package.json"),
    JSON.stringify({
      name: "nr-e2e-userdir",
      private: true,
      dependencies: {
        "@nr-connect/node-red": "*",
        "@flowfuse/node-red-dashboard": "*",
      },
    })
  );
  const localPluginLink = path.join(tmpDir, "node_modules", "@nr-connect", "node-red");
  fs.mkdirSync(path.dirname(localPluginLink), { recursive: true });
  fs.symlinkSync(
    path.resolve(__dirname, ".."),
    localPluginLink,
    process.platform === "win32" ? "junction" : "dir"
  );
  const flowFilePath = path.join(tmpDir, "flows.json");
  fs.writeFileSync(flowFilePath, JSON.stringify(flows, null, 2));

  const app = express();
  const server = http.createServer(app);

  RED.init(server, {
    httpAdminRoot: "/",
    httpNodeRoot: "/",
    userDir: tmpDir,
    flowFile: flowFilePath,
    credentialSecret: false,
    editorTheme: { projects: { enabled: false } },
    functionGlobalContext: {
      onCapture: (msg) => capturedMessages.push(msg),
      onDiag: () => {
        diagTriggered = true;
      },
    },
    logging: {
      console: { level: "error", metrics: false, audit: false },
    },
  });

  app.use("/", RED.httpAdmin);
  app.use("/", RED.httpNode);

  try {
    const flowsStarted = new Promise((resolve) => RED.events.once("flows:started", resolve));
    await RED.start();
    await flowsStarted;
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Connect the running plugin to our local mock portal
    const connectRes = await fetch(`${baseUrl}/nr-connect/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: rawToken }),
    });
    assert.equal(connectRes.status, 200);
    const connectBody = await connectRes.json();
    assert.equal(connectBody.connected, true);
    assert.equal(connectBody.requireSecureAccess, true);
    assert.deepEqual(
      connectBody.pages.map((p) => p.id).sort(),
      ["p_diag", "p_overview"]
    );
    assert.equal(portal.recorded.syncs.length, 1);
    assert.equal(portal.recorded.syncs[0].auth, `Bearer ${rawToken}`);

    // 2. Forged X-NR-Connect-* headers fail closed even on loopback (both httpNode & httpAdmin)
    const forgedDash = await fetch(`${baseUrl}/dashboard`, {
      headers: signHeaders("wrong_secret", { userId: "u1", email: "x@y.com", role: "admin" }, ["*"], {
        method: "GET",
        pathname: "/dashboard",
      }),
    });
    assert.equal(forgedDash.status, 403);
    const forgedAdmin = await fetch(`${baseUrl}/nr-connect/status`, {
      headers: signHeaders("wrong_secret", { userId: "u1", email: "x@y.com", role: "admin" }, ["*"], {
        method: "GET",
        pathname: "/nr-connect/status",
      }),
    });
    assert.equal(forgedAdmin.status, 403);

    // 3. Operator with allowedPages=["p_overview"] cannot access _debug stores on p_diag
    const opUser = { userId: "u_op", email: "op@example.com", role: "operator" };
    const signOp = (method, pathname) =>
      signHeaders(sharedSecret, opUser, ["p_overview"], { method, pathname });
    const adminUser = { userId: "u_admin", email: "admin@example.com", role: "admin" };
    const signAdmin = (method, pathname) =>
      signHeaders(sharedSecret, adminUser, ["*"], { method, pathname });

    const forbiddenDebug = await fetch(`${baseUrl}/dashboard/_debug/statestore/w_txt_diag`, {
      headers: signOp("GET", "/dashboard/_debug/statestore/w_txt_diag"),
    });
    assert.equal(forbiddenDebug.status, 403);

    const allowedDebug = await fetch(`${baseUrl}/dashboard/_debug/statestore/w_txt_overview`, {
      headers: signOp("GET", "/dashboard/_debug/statestore/w_txt_overview"),
    });
    assert.notEqual(allowedDebug.status, 403);

    // 4. Socket.IO RBAC inside real Node-RED + Dashboard 2.0 runtime
    const baseNode = RED.nodes.getNode("ui_base_e2e");
    const opClient = await connectPollingClient(baseUrl, signOp);
    const adminClient = await connectPollingClient(baseUrl, signAdmin);

    const opUiCfg = opClient.events.find((e) => e.event === "ui-config")?.args?.[1];
    assert.ok(opUiCfg);
    assert.deepEqual(Object.keys(opUiCfg.pages), ["p_overview"]);
    assert.deepEqual(Object.keys(opUiCfg.groups), ["g_overview"]);
    assert.deepEqual(Object.keys(opUiCfg.widgets).sort(), ["w_notif_e2e", "w_push_e2e", "w_txt_overview"]);

    const adminUiCfg = adminClient.events.find((e) => e.event === "ui-config")?.args?.[1];
    assert.deepEqual(Object.keys(adminUiCfg.pages).sort(), ["p_diag", "p_overview"]);

    // Live flow input to forbidden widget is filtered out for operator, delivered to admin;
    // outbound broadcasts must also scrub _client.user PII even for admin sockets
    const opServerSocket = baseNode.uiShared.connections[opClient.socketId];
    const adminServerSocket = baseNode.uiShared.connections[adminClient.socketId];
    RED.nodes.getNode("w_txt_diag").receive({
      payload: "SECRET_DIAG_VALUE",
      _client: { socketId: "s1", user: { email: "leak@example.com", role: "admin" } },
    });
    RED.nodes.getNode("w_txt_overview").receive({
      payload: "PUBLIC_OVERVIEW_VALUE",
      _client: { socketId: "s2", user: { email: "leak@example.com", role: "admin" } },
    });
    await new Promise((r) => setTimeout(r, 80));

    const opMsgs = await opClient.drain(opServerSocket);
    const adminMsgs = await adminClient.drain(adminServerSocket);
    assert.equal(opMsgs.some((e) => e.event === "msg-input:w_txt_diag"), false);
    const opOverviewEvt = opMsgs.find((e) => e.event === "msg-input:w_txt_overview");
    assert.ok(opOverviewEvt);
    assert.equal(opOverviewEvt.args[0]?._client?.user, undefined);
    const adminDiagEvt = adminMsgs.find((e) => e.event === "msg-input:w_txt_diag");
    assert.ok(adminDiagEvt);
    assert.equal(adminDiagEvt.args[0]?._client?.user, undefined);

    // Operator cannot trigger forbidden button on p_diag
    await opClient.emit("widget-action", "w_btn_diag", { payload: "restart" });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(diagTriggered, false);

    // 4b. User-targeted msg._client.user routing & global datastore protection (onIsValidConnection + onCanSaveInStore)
    const notifNode = RED.nodes.getNode("w_notif_e2e");
    notifNode.receive({
      payload: "OP_ONLY_ALERT",
      _client: { user: { email: "OP@EXAMPLE.COM" } },
    });
    await new Promise((r) => setTimeout(r, 80));

    const opTargetedMsgs = await opClient.drain(opServerSocket);
    const adminTargetedMsgs = await adminClient.drain(adminServerSocket);
    const opNotifEvt = opTargetedMsgs.find((e) => e.event === "msg-input:w_notif_e2e");
    assert.ok(opNotifEvt);
    assert.equal(opNotifEvt.args[0]?.payload, "OP_ONLY_ALERT");
    assert.equal(opNotifEvt.args[0]?._client?.user, undefined);
    assert.equal(
      adminTargetedMsgs.some((e) => e.event === "msg-input:w_notif_e2e"),
      false
    );
    assert.equal(notifNode.getState(), undefined);

    notifNode.receive({
      payload: "ADMIN_ROLE_ALERT",
      _client: { user: { role: "admin" } },
    });
    await new Promise((r) => setTimeout(r, 80));

    const opRoleMsgs = await opClient.drain(opServerSocket);
    const adminRoleMsgs = await adminClient.drain(adminServerSocket);
    assert.equal(
      opRoleMsgs.some((e) => e.event === "msg-input:w_notif_e2e"),
      false
    );
    const adminNotifEvt = adminRoleMsgs.find((e) => e.event === "msg-input:w_notif_e2e");
    assert.ok(adminNotifEvt);
    assert.equal(adminNotifEvt.args[0]?.payload, "ADMIN_ROLE_ALERT");

    // 5. Push config & device registration over real Node-RED HTTP pipeline
    const cfgRes = await fetch(`${baseUrl}/dashboard/_fcm/config`, {
      headers: signOp("GET", "/dashboard/_fcm/config"),
    });
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal(cfgJson.configured, true);
    assert.equal(cfgJson.vapidKey, "vapid_e2e_key");

    const unauthReg = await fetch(`${baseUrl}/dashboard/_fcm/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "fcm_e2e_token_123456" }),
    });
    assert.equal(unauthReg.status, 401);

    const regRes = await fetch(`${baseUrl}/dashboard/_fcm/register`, {
      method: "POST",
      headers: {
        ...signOp("POST", "/dashboard/_fcm/register"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token: "fcm_e2e_token_123456" }),
    });
    assert.equal(regRes.status, 200);
    assert.equal(portal.recorded.registrations.length, 1);
    assert.equal(portal.recorded.registrations[0].auth, `Bearer ${rawToken}`);
    assert.equal(portal.recorded.registrations[0].body.email, "op@example.com");

    // 6. Operator emits widget-action on ui-nr-connect-profile -> wired into nr-connect-notify -> downstream capture
    await opClient.emit("widget-action", "w_push_e2e", {
      topic: "push_subscribed",
      payload: { subscribed: true },
    });

    const waitDeadline = Date.now() + 2000;
    while (capturedMessages.length === 0 && Date.now() < waitDeadline) {
      await new Promise((r) => setTimeout(r, 20));
    }

    assert.equal(capturedMessages.length, 1);
    const captured = capturedMessages[0];
    assert.equal(captured.topic, "push_subscribed");
    assert.equal(captured._client?.user?.email, "op@example.com");
    assert.equal(captured._client?.user?.role, "operator");
    assert.equal(captured.pushResult?.sentCount, 2);

    assert.equal(portal.recorded.sends.length, 1);
    assert.equal(portal.recorded.sends[0].auth, `Bearer ${rawToken}`);
    assert.deepEqual(portal.recorded.sends[0].body, {
      tunnelId: "inst_e2e_01",
      title: "Subscription Update",
      body: '{"subscribed":true}',
      pageId: "p_overview",
      target: "all",
      requireInteraction: false,
      urgency: "normal",
    });
  } finally {
    try {
      const baseNode = RED.nodes.getNode("ui_base_e2e");
      if (baseNode?.emitConfigRequested) {
        clearTimeout(baseNode.emitConfigRequested);
        baseNode.emitConfigRequested = null;
      }
      if (baseNode?.uiShared?.ioServer) {
        baseNode.uiShared.ioServer.removeAllListeners();
        baseNode.uiShared.ioServer.disconnectSockets(true);
      }
    } catch {
      // Ignore Socket.IO cleanup errors
    }
    try {
      await RED.stop();
    } finally {
      server.closeAllConnections?.();
      portal.server.closeAllConnections?.();
      if (server.listening) {
        await new Promise((resolve) => server.close(() => resolve()));
      }
      if (portal.server.listening) {
        await new Promise((resolve) => portal.server.close(() => resolve()));
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
});
