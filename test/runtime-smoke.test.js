"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const RED = require("node-red");

const pluginPkg = require("../package.json");

test("embedded Node-RED + Dashboard 2.0 smoke test: loads plugin, custom nodes, admin routes, and push endpoints", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-smoke-"));
  const flows = [
    { id: "tab_smoke", type: "tab", label: "Smoke Flow" },
    {
      id: "ui_base_smoke",
      type: "ui-base",
      name: "Smoke Dashboard",
      path: "/dashboard",
      includeClientData: true,
    },
    {
      id: "ui_theme_smoke",
      type: "ui-theme",
      name: "Smoke Theme",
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
      id: "ui_page_smoke",
      type: "ui-page",
      name: "Overview",
      ui: "ui_base_smoke",
      theme: "ui_theme_smoke",
      path: "/overview",
      icon: "home",
      order: 1,
    },
    {
      id: "ui_group_smoke",
      type: "ui-group",
      name: "Controls",
      page: "ui_page_smoke",
      width: 6,
      order: 1,
    },
    {
      id: "w_profile_smoke",
      type: "ui-nr-connect-profile",
      z: "tab_smoke",
      name: "Profile & Push",
      placement: "group",
      group: "ui_group_smoke",
      showPushToggle: true,
      pushLabel: "Alerts",
      order: 1,
      wires: [[]],
    },
    {
      id: "n_notify_smoke",
      type: "nr-connect-notify",
      z: "tab_smoke",
      name: "Notify Node",
      title: "Smoke Alert",
      titleType: "str",
      body: "payload",
      bodyType: "msg",
      pageId: "ui_page_smoke",
      target: "all",
      wires: [[]],
    },
  ];

  fs.writeFileSync(
    path.join(tmpDir, "package.json"),
    JSON.stringify({
      name: "nr-smoke-userdir",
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

    // 1. Custom nodes & Dashboard 2.0 widget metadata are active in runtime
    const notifyLive = RED.nodes.getNode("n_notify_smoke");
    const profileLive = RED.nodes.getNode("w_profile_smoke");
    const baseLive = RED.nodes.getNode("ui_base_smoke");
    assert.ok(notifyLive, "nr-connect-notify node must be loaded");
    assert.ok(profileLive, "ui-nr-connect-profile node must be loaded");
    assert.ok(baseLive, "ui-base node must be loaded");

    const widgetMeta = baseLive.ui.widgets.get("w_profile_smoke");
    assert.equal(widgetMeta?.src?.src, "ui-nr-connect-profile.umd.js");
    assert.equal(widgetMeta?.src?.component, "UINrConnectProfile");

    // 2. Admin routes registered by plugin respond over real HTTP
    const statusRes = await fetch(`${baseUrl}/nr-connect/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.connected, false);
    assert.equal(statusJson.connector, "not_connected");
    assert.equal(statusJson.versions.plugin, pluginPkg.version);

    const checkInRes = await fetch(`${baseUrl}/nr-connect/check-in`, { method: "POST" });
    assert.equal(checkInRes.status, 400);

    const badConnectRes = await fetch(`${baseUrl}/nr-connect/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "invalid-code" }),
    });
    assert.equal(badConnectRes.status, 400);

    // 3. Dashboard FCM endpoints mounted via RED.httpNode expressInterceptor respond over real HTTP
    const fcmCfgRes = await fetch(`${baseUrl}/dashboard/_fcm/config`);
    assert.equal(fcmCfgRes.status, 200);
    const fcmCfg = await fcmCfgRes.json();
    assert.equal(fcmCfg.configured, false);
    assert.equal(fcmCfg.reason, "not_connected");

    const swRes = await fetch(`${baseUrl}/dashboard/nr-connect-push-sw.js`);
    assert.equal(swRes.status, 200);
    assert.match(swRes.headers.get("content-type") || "", /javascript/);
    assert.match(await swRes.text(), /skipWaiting/);

    // 4. Dashboard 2.0 serves the widget UMD bundle
    const umdRes = await fetch(
      `${baseUrl}/resources/@nr-connect/node-red/ui-nr-connect-profile.umd.js`
    );
    assert.equal(umdRes.status, 200);
    assert.match(await umdRes.text(), /UINrConnectProfile/);
  } finally {
    try {
      const baseLive = RED.nodes.getNode("ui_base_smoke");
      if (baseLive?.emitConfigRequested) {
        clearTimeout(baseLive.emitConfigRequested);
        baseLive.emitConfigRequested = null;
      }
      if (baseLive?.uiShared?.ioServer) {
        baseLive.uiShared.ioServer.removeAllListeners();
        baseLive.uiShared.ioServer.disconnectSockets(true);
      }
    } catch {
      // Ignore best-effort D2 socket cleanup
    }
    try {
      await RED.stop();
    } finally {
      server.closeAllConnections?.();
      if (server.listening) {
        await new Promise((resolve) => server.close(() => resolve()));
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
});
