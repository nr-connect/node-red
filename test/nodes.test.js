"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const helper = require("node-red-node-test-helper");

const notifyNode = require("../nodes/nr-connect-notify");
const uiProfileNode = require("../nodes/ui-nr-connect-profile");
const pushAgent = require("../lib/pushAgent");
const { encodeCompositeToken } = require("../lib/tokenCodec");

helper.init(require.resolve("node-red"));

const SAMPLE_RAW_TOKEN = encodeCompositeToken({
  tunnelId: "inst_nodes01",
  cfTunnelToken: "cf_tok_nodes",
  sharedSecret: "sec_nodes_64",
  apiUrl: "https://app.nr-connect.com",
});

function setConnectedConfig() {
  pushAgent.setActiveConfigProvider(() => ({
    tunnelId: "inst_nodes01",
    rawToken: SAMPLE_RAW_TOKEN,
    apiUrl: "https://app.nr-connect.com",
  }));
}

function waitForOutput(outNode, trigger) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for node output message"));
    }, 2000);

    outNode.on("input", (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });

    trigger();
  });
}

test.describe("nr-connect-notify (node-red-node-test-helper)", () => {
  const originalFetch = globalThis.fetch;

  test.afterEach(async () => {
    globalThis.fetch = originalFetch;
    pushAgent.setActiveConfigProvider(null);
    await helper.unload();
  });

  test("shows 'not connected' status on deploy and errors on input when disconnected", async () => {
    pushAgent.setActiveConfigProvider(null);
    const flow = [
      { id: "n1", type: "nr-connect-notify", name: "Notify", wires: [["n2"]] },
      { id: "n2", type: "helper" },
    ];

    await helper.load(notifyNode, flow);
    const n1 = helper.getNode("n1");
    assert.ok(n1);

    assert.equal(
      n1.status.args.some((call) => call[0]?.text === "not connected" && call[0]?.fill === "yellow"),
      true
    );

    const err = await new Promise((resolve) => {
      n1.on("call:error", (call) => resolve(call.args[0]));
      n1.receive({ payload: "Boiler overheated" });
    });
    assert.match(String(err?.message || err), /not connected/i);
    assert.equal(n1.status.lastCall.args[0].fill, "red");
    assert.equal(n1.status.lastCall.args[0].text, "not connected");
  });

  test("evaluates str, msg, flow, and global context properties and sends wired output", async () => {
    setConnectedConfig();
    let capturedBody = null;
    let capturedAuth = null;

    globalThis.fetch = async (_url, init) => {
      capturedAuth = init.headers.Authorization;
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({ ok: true, sentCount: 1, failedCount: 0, removedCount: 0, targetedUsersCount: 1 }),
        { status: 200 }
      );
    };

    const flow = [
      { id: "tab1", type: "tab", label: "Test Flow" },
      {
        id: "n1",
        z: "tab1",
        type: "nr-connect-notify",
        title: "alertTitle",
        titleType: "flow",
        body: "alertBody",
        bodyType: "global",
        pageId: "p_hvac",
        target: "admins",
        url: "/dashboard/hvac",
        tag: "hvac-temp",
        icon: "/icon.png",
        image: "/snapshot.jpg",
        urgency: "high",
        requireInteraction: true,
        wires: [["n2"]],
      },
      { id: "n2", z: "tab1", type: "helper" },
    ];

    await helper.load(notifyNode, flow);
    const n1 = helper.getNode("n1");
    const n2 = helper.getNode("n2");

    n1.context().flow.set("alertTitle", "Flow Title");
    n1.context().global.set("alertBody", "Global body message");

    const outMsg = await waitForOutput(n2, () => {
      n1.receive({ payload: "ignored", customProp: 42 });
    });

    assert.equal(capturedAuth, `Bearer ${SAMPLE_RAW_TOKEN}`);
    assert.deepEqual(capturedBody, {
      tunnelId: "inst_nodes01",
      title: "Flow Title",
      body: "Global body message",
      pageId: "p_hvac",
      target: "admins",
      url: "/dashboard/hvac",
      tag: "hvac-temp",
      icon: "/icon.png",
      image: "/snapshot.jpg",
      urgency: "high",
      requireInteraction: true,
    });
    assert.equal(outMsg.customProp, 42);
    assert.equal(outMsg.pushResult.sentCount, 1);
    // Singular device wording for sentCount === 1
    assert.equal(n1.status.lastCall.args[0].fill, "green");
    assert.equal(n1.status.lastCall.args[0].text, "sent (1 device)");
  });

  test("applies title fallback chain, object body serialization, length caps, and msg.notification overrides", async () => {
    setConnectedConfig();
    const sentBodies = [];

    globalThis.fetch = async (_url, init) => {
      sentBodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true, sentCount: 0 }), { status: 200 });
    };

    const flow = [
      {
        id: "n1",
        type: "nr-connect-notify",
        title: "   ",
        titleType: "str",
        body: "payload",
        bodyType: "msg",
        pageId: "p_default",
        target: "all",
        wires: [["n2"]],
      },
      { id: "n2", type: "helper" },
    ];

    await helper.load(notifyNode, flow);
    const n1 = helper.getNode("n1");
    const n2 = helper.getNode("n2");

    // 1. Blank configured title falls back to msg.topic; object body is JSON-serialized
    await waitForOutput(n2, () => {
      n1.receive({ topic: "Pump Status", payload: { psi: 88, ok: true } });
    });
    assert.equal(sentBodies[0].title, "Pump Status");
    assert.equal(sentBodies[0].body, '{"psi":88,"ok":true}');
    assert.equal(n1.status.lastCall.args[0].fill, "yellow");
    assert.equal(n1.status.lastCall.args[0].text, "0 active devices");

    // 2. Blank title and no msg.topic falls back to "Node-RED Alert"; msg.pageId overrides config.pageId
    await waitForOutput(n2, () => {
      n1.receive({ pageId: "p_msg_override", payload: "Alert text" });
    });
    assert.equal(sentBodies[1].title, "Node-RED Alert");
    assert.equal(sentBodies[1].pageId, "p_msg_override");

    // 3. msg.notification overrides title/body/emails/data and caps title (200) + body (2000)
    await waitForOutput(n2, () => {
      n1.receive({
        payload: "base",
        notification: {
          title: "T".repeat(250),
          body: "B".repeat(2500),
          emails: " Alice@Example.com ; bob@example.com\nALICE@example.com ",
          pageId: "p_notif_override",
          data: { severity: "critical" },
        },
      });
    });
    assert.equal(sentBodies[2].title.length, 200);
    assert.equal(sentBodies[2].body.length, 2000);
    assert.equal(sentBodies[2].target, "emails");
    assert.deepEqual(sentBodies[2].emails, ["alice@example.com", "bob@example.com"]);
    assert.equal(sentBodies[2].pageId, "p_notif_override");
    assert.deepEqual(sentBodies[2].data, { severity: "critical" });
  });

  test("parses configured comma/semicolon/newline emails and supports msg.recipients override", async () => {
    setConnectedConfig();
    const sentBodies = [];

    globalThis.fetch = async (_url, init) => {
      sentBodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true, sentCount: 3 }), { status: 200 });
    };

    const flow = [
      {
        id: "n1",
        type: "nr-connect-notify",
        title: "Shift Alert",
        titleType: "str",
        body: "payload",
        bodyType: "msg",
        target: "emails",
        emails: "Op1@Example.com, op2@example.com; op1@example.com",
        wires: [["n2"]],
      },
      { id: "n2", type: "helper" },
    ];

    await helper.load(notifyNode, flow);
    const n1 = helper.getNode("n1");
    const n2 = helper.getNode("n2");

    await waitForOutput(n2, () => {
      n1.receive({ payload: "Shift change" });
    });
    assert.equal(sentBodies[0].target, "emails");
    assert.deepEqual(sentBodies[0].emails, ["op1@example.com", "op2@example.com"]);

    await waitForOutput(n2, () => {
      n1.receive({ payload: "Targeted", recipients: ["Admin@Example.com", " admin@example.com "] });
    });
    assert.deepEqual(sentBodies[1].emails, ["admin@example.com"]);
  });

  test("rejects empty notification body and surfaces portal HTTP errors cleanly", async () => {
    setConnectedConfig();
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "FCM quota exceeded" }), { status: 429 });

    const flow = [
      {
        id: "n1",
        type: "nr-connect-notify",
        title: "Alert",
        titleType: "str",
        body: "payload",
        bodyType: "msg",
        wires: [["n2"]],
      },
      { id: "n2", type: "helper" },
    ];

    await helper.load(notifyNode, flow);
    const n1 = helper.getNode("n1");
    const n2 = helper.getNode("n2");

    let forwarded = false;
    n2.on("input", () => {
      forwarded = true;
    });

    const emptyErr = await new Promise((resolve) => {
      n1.once("call:error", (call) => resolve(call.args[0]));
      n1.receive({ payload: "   " });
    });
    assert.match(String(emptyErr?.message || emptyErr), /body cannot be empty/i);
    assert.equal(n1.status.lastCall.args[0].fill, "red");
    assert.equal(forwarded, false);

    const apiErr = await new Promise((resolve) => {
      n1.once("call:error", (call) => resolve(call.args[0]));
      n1.receive({ payload: "Real alert" });
    });
    assert.match(String(apiErr?.message || apiErr), /FCM quota exceeded/);
    assert.equal(n1.status.lastCall.args[0].fill, "red");
    assert.equal(n1.status.lastCall.args[0].text, "FCM quota exceeded");
  });

  test("reverts transient send and error statuses back to connection status after timeout", async (t) => {
    setConnectedConfig();
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: true, sentCount: 1 }), { status: 200 });

    const flow = [
      {
        id: "n1",
        type: "nr-connect-notify",
        title: "Alert",
        titleType: "str",
        body: "payload",
        bodyType: "msg",
        wires: [["n2"]],
      },
      { id: "n2", type: "helper" },
    ];

    await helper.load(notifyNode, flow);
    const n1 = helper.getNode("n1");
    const n2 = helper.getNode("n2");

    t.mock.timers.enable({ apis: ["setTimeout"] });
    try {
      await new Promise((resolve) => {
        n2.once("input", () => resolve());
        n1.receive({ payload: "Hello" });
      });

      assert.equal(n1.status.lastCall.args[0].fill, "green");
      assert.equal(n1.status.lastCall.args[0].text, "sent (1 device)");

      t.mock.timers.tick(4999);
      assert.equal(n1.status.lastCall.args[0].text, "sent (1 device)");

      t.mock.timers.tick(1);
      assert.deepEqual(n1.status.lastCall.args[0], {
        fill: "blue",
        shape: "dot",
        text: "ready",
      });

      // Error status also reverts to ready
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ error: "Gateway timeout" }), { status: 504 });

      await new Promise((resolve) => {
        n1.once("call:error", () => resolve());
        n1.receive({ payload: "Fail" });
      });

      assert.equal(n1.status.lastCall.args[0].fill, "red");
      assert.equal(n1.status.lastCall.args[0].text, "Gateway timeout");

      t.mock.timers.tick(5000);
      assert.deepEqual(n1.status.lastCall.args[0], {
        fill: "blue",
        shape: "dot",
        text: "ready",
      });

      // Disconnected error status reverts to yellow "not connected"
      pushAgent.setActiveConfigProvider(null);
      await new Promise((resolve) => {
        n1.once("call:error", () => resolve());
        n1.receive({ payload: "Offline" });
      });

      assert.deepEqual(n1.status.lastCall.args[0], {
        fill: "red",
        shape: "ring",
        text: "not connected",
      });

      t.mock.timers.tick(5000);
      assert.deepEqual(n1.status.lastCall.args[0], {
        fill: "yellow",
        shape: "ring",
        text: "not connected",
      });
    } finally {
      t.mock.timers.reset();
    }
  });
  test("sanitizes extra data, forwards ttlSeconds, short-circuits empty emails, and reacts to connection changes", async () => {
    pushAgent.setActiveConfigProvider(() => null);
    let fetchCalls = 0;
    let capturedBody = null;
    globalThis.fetch = async (_url, init) => {
      fetchCalls += 1;
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({ ok: true, sentCount: 1, failedCount: 0, removedCount: 0, targetedUsersCount: 1 }),
        { status: 200 }
      );
    };

    const flow = [
      {
        id: "n1",
        type: "nr-connect-notify",
        title: "Alert",
        titleType: "str",
        body: "payload",
        bodyType: "msg",
        target: "emails",
        emails: "",
        wires: [["n2"]],
      },
      { id: "n2", type: "helper" },
    ];

    await helper.load(notifyNode, flow);
    const n1 = helper.getNode("n1");
    const n2 = helper.getNode("n2");

    // Starts disconnected
    assert.equal(n1.status.lastCall.args[0].text, "not connected");

    // Connecting dynamically flips status to ready without sending a message
    pushAgent.setActiveConfigProvider(() => ({
      tunnelId: "inst_react",
      rawToken: "nrc_react",
      apiUrl: "https://app.nr-connect.com",
    }));
    assert.equal(n1.status.lastCall.args[0].text, "ready");

    // Empty emails target short-circuits without calling portal
    const emptyOut = await new Promise((resolve) => {
      n2.once("input", resolve);
      n1.receive({ payload: "Nobody here" });
    });
    assert.equal(fetchCalls, 0);
    assert.equal(emptyOut.pushResult.sentCount, 0);
    assert.equal(n1.status.lastCall.args[0].text, "no recipient emails");

    // Valid send sanitizes nested objects/nulls in data and clamps ttlSeconds
    const sentOut = await new Promise((resolve) => {
      n2.once("input", resolve);
      n1.receive({
        payload: "Sensor tripped",
        notification: {
          target: "all",
          ttlSeconds: 3600,
          data: { zone: "boiler", nested: { temp: 99 }, ignored: null, ok: true },
        },
      });
    });
    assert.equal(fetchCalls, 1);
    assert.equal(sentOut.pushResult.sentCount, 1);
    assert.equal(capturedBody.ttlSeconds, 3600);
    assert.deepEqual(capturedBody.data, {
      zone: "boiler",
      nested: '{"temp":99}',
      ok: true,
    });
  });
});

test.describe("ui-nr-connect-profile (node-red-node-test-helper)", () => {
  test.afterEach(async () => {
    await helper.unload();
  });

  test("registers in group mode, attaches UMD src, enables onAction, and clears ui", async () => {
    const widgets = new Map();
    const registered = [];

    function MockGroupNode(config) {
      helper._RED.nodes.createNode(this, config);
      this.getBase = () => ({ ui: { widgets } });
      this.register = (widgetNode, cfg, evts) => {
        registered.push({ id: widgetNode.id, cfg, evts });
        if (cfg.id === "p_prepopulated") {
          widgets.set(widgetNode.id, {
            id: widgetNode.id,
            props: cfg,
            src: { package: "custom", src: "custom.js" },
          });
        } else {
          widgets.set(widgetNode.id, { id: widgetNode.id, props: cfg, src: undefined });
        }
      };
    }

    const mockPlugin = (RED) => {
      RED.nodes.registerType("ui-group", MockGroupNode);
    };

    const flow = [
      { id: "g1", type: "ui-group" },
      { id: "p1", type: "ui-nr-connect-profile", placement: "group", group: "g1", ui: "b1" },
      { id: "p_prepopulated", type: "ui-nr-connect-profile", placement: "group", group: "g1" },
    ];

    await helper.load([mockPlugin, uiProfileNode], flow);

    assert.equal(registered.length, 2);
    assert.equal(registered[0].cfg.ui, "");
    assert.deepEqual(registered[0].evts, { onAction: true });
    assert.equal(registered[0].cfg.topic, "topic");
    assert.equal(registered[0].cfg.topicType, "msg");
    const w = widgets.get("p1");
    assert.equal(w.src.name, "ui-nr-connect-profile");
    assert.equal(w.src.src, "ui-nr-connect-profile.umd.js");
    assert.equal(w.src.component, "UINrConnectProfile");
    assert.equal(
      fs.existsSync(path.join(w.src.path, "resources", w.src.src)),
      true
    );
    assert.deepEqual(widgets.get("p_prepopulated").src, { package: "custom", src: "custom.js" });
  });

  test("registers in appbar mode as UI-scoped, clears group/page, and deregisters on unload", async () => {
    const widgets = new Map();
    const registered = [];
    const deregistered = [];

    function MockBaseNode(config) {
      helper._RED.nodes.createNode(this, config);
      this.ui = { widgets };
      this.register = (page, group, widgetNode, cfg, evts) => {
        registered.push({ page, group, id: widgetNode.id, cfg, evts });
        widgets.set(widgetNode.id, { id: widgetNode.id, props: cfg, src: undefined });
      };
      this.deregister = (page, group, widgetNode) => {
        deregistered.push({ page, group, id: widgetNode.id });
      };
    }

    const mockPlugin = (RED) => {
      RED.nodes.registerType("ui-base", MockBaseNode);
    };

    const flow = [
      { id: "b1", type: "ui-base" },
      { id: "p_app", type: "ui-nr-connect-profile", placement: "appbar", ui: "b1", group: "g1" },
    ];

    await helper.load([mockPlugin, uiProfileNode], flow);

    assert.equal(registered.length, 1);
    assert.equal(registered[0].page, null);
    assert.equal(registered[0].group, null);
    assert.equal(registered[0].cfg.group, "");
    assert.equal(registered[0].cfg.page, "");

    await helper.unload();
    assert.equal(deregistered.length, 1);
    assert.equal(deregistered[0].id, "p_app");
  });

  test("logs an error when group or ui-base is missing", async () => {
    const flow = [
      { id: "p_no_grp", type: "ui-nr-connect-profile", placement: "group", group: "missing" },
      { id: "p_no_ui", type: "ui-nr-connect-profile", placement: "appbar", ui: "missing" },
    ];

    await helper.load(uiProfileNode, flow);
    const pNoGrp = helper.getNode("p_no_grp");
    const pNoUi = helper.getNode("p_no_ui");
    assert.equal(pNoGrp.error.calledWith("No Dashboard 2.0 group configured"), true);
    assert.equal(
      pNoUi.error.calledWith("No Dashboard 2.0 ui-base configured for app bar placement"),
      true
    );
  });
});
