import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

function createMiniJQuery({ onAjax } = {}) {
  class JQ {
    constructor(elements) {
      this._els = elements;
      this.length = elements.length;
      for (let i = 0; i < elements.length; i += 1) {
        this[i] = elements[i];
      }
    }

    _each(fn) {
      for (const el of this._els) fn(el);
      return this;
    }

    append(child) {
      const target = this._els[0];
      if (!target) return this;
      if (child instanceof JQ) {
        for (const el of child._els) target.appendChild(el);
      } else if (child instanceof Node) {
        target.appendChild(child);
      } else if (typeof child === "string") {
        target.insertAdjacentHTML("beforeend", child);
      }
      return this;
    }

    appendTo(parent) {
      const dest = parent instanceof JQ ? parent._els[0] : parent;
      if (dest) {
        for (const el of this._els) dest.appendChild(el);
      }
      return this;
    }

    empty() {
      return this._each((el) => {
        el.innerHTML = "";
      });
    }

    text(val) {
      if (val === undefined) {
        return this._els.map((el) => el.textContent).join("");
      }
      return this._each((el) => {
        el.textContent = String(val);
      });
    }

    val(val) {
      if (val === undefined) {
        return this._els[0] ? this._els[0].value : undefined;
      }
      return this._each((el) => {
        el.value = String(val);
      });
    }

    attr(name, val) {
      if (typeof name === "object") {
        return this._each((el) => {
          for (const [k, v] of Object.entries(name)) {
            if (k === "class") el.className = v;
            else if (k === "hidden") el.hidden = Boolean(v);
            else el.setAttribute(k, String(v));
          }
        });
      }
      if (val === undefined) {
        return this._els[0]?.getAttribute(name) ?? undefined;
      }
      return this._each((el) => {
        if (name === "class") el.className = String(val);
        else el.setAttribute(name, String(val));
      });
    }

    removeAttr(name) {
      return this._each((el) => el.removeAttribute(name));
    }

    prop(name, val) {
      if (val === undefined) {
        return this._els[0]?.[name];
      }
      return this._each((el) => {
        el[name] = val;
      });
    }

    toggle(show) {
      return this._each((el) => {
        el.style.display = show ? "" : "none";
      });
    }

    toggleClass(cls, state) {
      return this._each((el) => {
        if (state === undefined) el.classList.toggle(cls);
        else if (state) el.classList.add(cls);
        else el.classList.remove(cls);
      });
    }

    hasClass(cls) {
      return Boolean(this._els[0]?.classList.contains(cls));
    }

    removeClass(cls) {
      return this._each((el) => el.classList.remove(cls));
    }

    find(selector) {
      const found = [];
      for (const el of this._els) {
        found.push(...el.querySelectorAll(selector));
      }
      return new JQ(found);
    }

    filter(selectorOrFn) {
      if (typeof selectorOrFn === "function") {
        return new JQ(this._els.filter((el, idx) => Boolean(selectorOrFn.call(el, idx, el))));
      }
      if (typeof selectorOrFn === "string") {
        return new JQ(this._els.filter((el) => typeof el.matches === "function" && el.matches(selectorOrFn)));
      }
      return new JQ([]);
    }

    on(event, handler) {
      return this._each((el) => {
        el.addEventListener(event, (evt) => handler.call(el, evt));
      });
    }

    trigger(event) {
      return this._each((el) => {
        if (event === "focus" && typeof el.focus === "function") {
          el.focus();
          return;
        }
        el.dispatchEvent(new window.Event(event, { bubbles: true, cancelable: true }));
      });
    }
  }

  function $(selectorOrHtml, attrs) {
    if (selectorOrHtml instanceof JQ) return selectorOrHtml;
    if (selectorOrHtml instanceof Node) return new JQ([selectorOrHtml]);
    if (typeof selectorOrHtml === "string") {
      const tagMatch = selectorOrHtml.match(/^<([a-zA-Z0-9-]+)\s*\/?>$/);
      if (tagMatch) {
        const el = document.createElement(tagMatch[1]);
        const jq = new JQ([el]);
        if (attrs && typeof attrs === "object") jq.attr(attrs);
        return jq;
      }
      if (selectorOrHtml.trim().startsWith("<")) {
        const tpl = document.createElement("template");
        tpl.innerHTML = selectorOrHtml.trim();
        return new JQ(Array.from(tpl.content.children));
      }
      return new JQ(Array.from(document.querySelectorAll(selectorOrHtml)));
    }
    return new JQ([]);
  }

  function makeDeferred(resultPromise) {
    const doneCbs = [];
    const failCbs = [];
    const promise = Promise.resolve().then(resultPromise);
    promise.then(
      (val) => doneCbs.forEach((cb) => cb(val)),
      (err) => failCbs.forEach((cb) => cb(err))
    );
    const deferred = {
      done(cb) {
        doneCbs.push(cb);
        return deferred;
      },
      fail(cb) {
        failCbs.push(cb);
        return deferred;
      },
      _settled: promise.catch(() => {}),
    };
    return deferred;
  }

  $.ajax = (opts) => makeDeferred(() => onAjax(opts));
  $.getJSON = (url) => makeDeferred(() => onAjax({ url, method: "GET", dataType: "json" }));

  return { $, JQ };
}

function loadHtmlScripts(relPath) {
  const fullPath = path.resolve(__dirname, "..", relPath);
  const html = fs.readFileSync(fullPath, "utf8");
  const doc = new window.DOMParser().parseFromString(html, "text/html");
  const scripts = [...doc.querySelectorAll("script")].map((el) => ({
    attrs: [...el.attributes].map((a) => `${a.name}="${a.value}"`).join(" "),
    body: el.textContent || "",
  }));
  return { html, scripts };
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

describe("Node-RED editor HTML definitions and sidebar plugin", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("nr-connect-notify.html registers node type, populates page options, and toggles emails row", async () => {
    const { html, scripts } = loadHtmlScripts("nodes/nr-connect-notify.html");
    const templateScript = scripts.find((s) => s.attrs.includes('data-template-name="nr-connect-notify"'));
    const helpScript = scripts.find((s) => s.attrs.includes('data-help-name="nr-connect-notify"'));
    const codeScript = scripts.find((s) => s.attrs.includes('type="text/javascript"'));

    expect(templateScript).toBeTruthy();
    expect(helpScript).toBeTruthy();
    expect(codeScript).toBeTruthy();

    document.body.innerHTML = templateScript.body;

    let statusCallCount = 0;
    let statusShouldFail = false;
    const { $, JQ } = createMiniJQuery({
      onAjax: async ({ url }) => {
        expect(url).toBe("nr-connect/status");
        statusCallCount += 1;
        if (statusShouldFail) throw new Error("network error");
        return {
          pages: [
            { id: "p_1", name: "Main Overview", path: "/overview" },
            { id: "p_2", name: "HVAC", path: "/hvac" },
          ],
        };
      },
    });

    const typedInputCalls = [];
    JQ.prototype.typedInput = function (opts) {
      typedInputCalls.push({ id: this._els[0]?.id, opts });
      return this;
    };

    const registered = {};
    const RED = {
      nodes: {
        registerType(name, def) {
          registered[name] = def;
        },
      },
    };

    vm.runInNewContext(codeScript.body, { RED, $, window, document });

    const def = registered["nr-connect-notify"];
    expect(def).toBeTruthy();
    expect(def.color).toBe("#e6625d");
    expect(def.defaults.title.value).toBe("Node-RED Alert");
    expect(def.paletteLabel).toBe("nrc notify");
    expect(def.label.call({ name: "" })).toBe("nrc notify");
    expect(def.label.call({ name: "Boiler Alert" })).toBe("Boiler Alert");
    expect(def.labelStyle.call({ name: "" })).toBe("");
    expect(def.labelStyle.call({ name: "Boiler Alert" })).toBe("node_label_italic");

    // 1. oneditprepare populates pages, collapses advanced section by default, and toggles emails row
    $("#node-input-target").val("all");
    $("#node-input-emails").val("");
    def.oneditprepare.call({ pageId: "p_removed" });
    await flushMicrotasks();

    expect(statusCallCount).toBe(1);
    expect(typedInputCalls.map((c) => c.id)).toEqual(["node-input-title", "node-input-body"]);
    expect(document.getElementById("node-row-emails").style.display).toBe("none");
    expect(document.getElementById("node-notify-advanced-section").style.display).toBe("none");
    expect(document.getElementById("node-notify-advanced-toggle").getAttribute("aria-expanded")).toBe("false");

    // Clicking Advanced options toggles visibility
    $("#node-notify-advanced-toggle").trigger("click");
    expect(document.getElementById("node-notify-advanced-section").style.display).toBe("");
    expect(document.getElementById("node-notify-advanced-toggle").getAttribute("aria-expanded")).toBe("true");

    // Switching to Specific emails reveals row and flags empty emails as invalid
    $("#node-input-target").val("emails").trigger("change");
    expect(document.getElementById("node-row-emails").style.display).toBe("");
    expect(document.getElementById("node-input-emails").classList.contains("input-error")).toBe(true);
    expect(def.defaults.emails.validate.call({ target: "emails" }, "")).toBe(false);
    expect(def.defaults.emails.validate.call({ target: "emails" }, " , ; ")).toBe(false);

    $("#node-input-emails").val("alice@example.com").trigger("input");
    expect(document.getElementById("node-input-emails").classList.contains("input-error")).toBe(false);
    expect(def.defaults.emails.validate.call({ target: "emails" }, "alice@example.com")).toBe(true);

    // Switching back to All hides emails row and allows empty emails
    $("#node-input-target").val("all").trigger("change");
    expect(document.getElementById("node-row-emails").style.display).toBe("none");
    expect(document.getElementById("node-input-emails").classList.contains("input-error")).toBe(false);
    expect(def.defaults.emails.validate.call({ target: "all" }, "")).toBe(true);

    const pageOptions = Array.from(document.querySelectorAll("#node-input-pageId option")).map((o) => ({
      value: o.value,
      text: o.textContent,
    }));
    expect(pageOptions.map((o) => o.value)).toEqual(["", "p_1", "p_2", "p_removed"]);
    expect(document.getElementById("node-input-pageId").value).toBe("p_removed");
    expect(document.getElementById("node-notify-page-hint").textContent).toContain("restricts delivery");

    // 2. Auto-expands Advanced section when a node has non-default advanced settings
    document.body.innerHTML = templateScript.body;
    def.oneditprepare.call({ pageId: "", tag: "hvac-alarm" });
    await flushMicrotasks();
    expect(document.getElementById("node-notify-advanced-section").style.display).toBe("");
    expect(document.getElementById("node-notify-advanced-toggle").getAttribute("aria-expanded")).toBe("true");

    // 3. .fail() fallback retains savedPageId and updates hint when status endpoint fails
    statusShouldFail = true;
    document.getElementById("node-input-pageId").innerHTML = "";
    def.oneditprepare.call({ pageId: "p_offline" });
    await flushMicrotasks();
    expect(document.getElementById("node-input-pageId").value).toBe("p_offline");
    expect(document.getElementById("node-notify-page-hint").textContent).toContain("Could not load");
    expect(html).toContain('data-template-name="nr-connect-notify"');
    expect(helpScript.body).toContain("recipients");
    expect(helpScript.body).toContain("topic");
    expect(helpScript.body).toContain("pageId");
  });

  it("index.html sidebar plugin renders connect/connected/update/disconnect flows and cleans up on onremove", async () => {
    const { html, scripts } = loadHtmlScripts("index.html");
    const codeScript = scripts.find((s) => s.attrs.includes('type="text/javascript"'));
    expect(codeScript).toBeTruthy();

    let statusPayload = {
      connected: false,
      managedByEnv: false,
      instanceId: null,
      portalUrl: null,
      name: null,
      url: null,
      requireSecureAccess: false,
      connector: "not_connected",
      checkIn: { state: "never", at: null },
      pages: [],
      versions: { plugin: "0.1.0", connector: null, connectorSource: null },
      updates: null,
    };

    const ajaxLog = [];
    const { $ } = createMiniJQuery({
      onAjax: async (opts) => {
        ajaxLog.push(opts);
        if (opts.url === "nr-connect/status") {
          return statusPayload;
        }
        if (opts.url === "nr-connect/connect") {
          const parsed = JSON.parse(opts.data);
          if (parsed.code === "bad-code") {
            throw Object.assign(new Error("Invalid code"), {
              responseJSON: { error: "That code isn't valid. Copy it again from NR Connect." },
            });
          }
          statusPayload = {
            connected: true,
            managedByEnv: false,
            instanceId: "inst_ui1",
            portalUrl: "https://app.nr-connect.com",
            name: "Plant Pi",
            url: "https://plant.nr-connect.com",
            requireSecureAccess: true,
            connector: "connected",
            checkIn: { state: "ok", at: new Date().toISOString() },
            pages: [{ id: "p1", name: "Overview", path: "/overview" }],
            versions: { plugin: "0.1.0", connector: "2026.10.0", connectorSource: "managed" },
            updates: {
              plugin: { latest: "0.2.0", minimum: "0.1.0", available: true, required: false },
              connector: {
                latest: "2026.11.0",
                minimum: "2026.10.0",
                available: true,
                required: false,
                canSelfUpdate: true,
                updating: false,
                error: null,
              },
            },
          };
          return statusPayload;
        }
        if (opts.url === "nr-connect/check-in") {
          return statusPayload;
        }
        if (opts.url.startsWith("nr-connect/qr")) {
          const hasPath = opts.url.includes("path=");
          const targetPath = hasPath ? decodeURIComponent(opts.url.split("path=")[1]) : "";
          return {
            url: statusPayload.url + targetPath,
            title: "QR code for Plant Pi",
            filenameBase: "plant-pi-qr",
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 37 37"></svg>',
          };
        }
        if (opts.url === "nr-connect/update-connector") {
          statusPayload = {
            ...statusPayload,
            versions: { ...statusPayload.versions, connector: "2026.11.0" },
            updates: {
              ...statusPayload.updates,
              connector: {
                ...statusPayload.updates.connector,
                available: false,
              },
            },
          };
          return statusPayload;
        }
        if (opts.url === "nr-connect/disconnect") {
          statusPayload = {
            connected: false,
            managedByEnv: false,
            instanceId: null,
            portalUrl: null,
            name: null,
            url: null,
            requireSecureAccess: false,
            connector: "not_connected",
            checkIn: { state: "never", at: null },
            pages: [],
            versions: { plugin: "0.1.0", connector: null, connectorSource: null },
            updates: null,
          };
          return statusPayload;
        }
        throw new Error(`Unexpected ajax call: ${opts.url}`);
      },
    });

    const tabs = new Map();
    const notifications = [];
    const subscriptions = new Map();
    const plugins = new Map();

    const RED = {
      plugins: {
        registerPlugin(id, def) {
          plugins.set(id, def);
        },
      },
      sidebar: {
        addTab(tab) {
          tabs.set(tab.id, tab);
          document.body.appendChild(tab.content[0]);
        },
        removeTab(id) {
          tabs.delete(id);
        },
      },
      comms: {
        subscribe(topic, fn) {
          subscriptions.set(topic, fn);
        },
        unsubscribe(topic) {
          subscriptions.delete(topic);
        },
        on() {},
        off() {},
      },
      popover: {
        tooltip() {},
      },
      notify(msg, opts) {
        const entry = { msg, opts, closed: false };
        notifications.push(entry);
        return {
          close() {
            entry.closed = true;
          },
        };
      },
    };

    vm.runInNewContext(codeScript.body, {
      RED,
      $,
      window,
      document,
      navigator,
      Intl,
      URL,
      setInterval,
      clearInterval,
      setTimeout,
      clearTimeout,
    });

    const plugin = plugins.get("nr-connect");
    expect(plugin).toBeTruthy();

    const d2AuthPlugin = plugins.get("nr-connect-d2-auth");
    expect(d2AuthPlugin).toEqual({
      type: "node-red-dashboard-2",
      auth: true,
      description: "NR Connect User (msg._client.user)",
    });

    plugin.onadd();
    await flushMicrotasks();

    expect(tabs.has("nr-connect")).toBe(true);
    expect(tabs.get("nr-connect").iconClass).toBe("fa nrc-sidebar-icon");
    expect(html).toContain("i.nrc-sidebar-icon");
    expect(subscriptions.has("nr-connect/status")).toBe(true);

    // 1. Empty submit displays validation error without calling API
    const form = document.querySelector("#nrc-code-form-card form");
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await flushMicrotasks();
    expect(document.getElementById("nrc-code-error").textContent).toBe(
      "Paste your connection code before connecting."
    );
    expect(document.getElementById("nrc-code-input").getAttribute("aria-invalid")).toBe("true");
    expect(ajaxLog.filter((c) => c.url === "nr-connect/connect")).toHaveLength(0);

    // 2. Invalid server code surfaces error
    $("#nrc-code-input").val("bad-code").trigger("input");
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await flushMicrotasks();
    expect(document.getElementById("nrc-code-error").textContent).toContain("code isn't valid");

    // 3. Valid code transitions to connected view with address, pages, secure access, and updates
    $("#nrc-code-input").val("nrc_valid_code").trigger("input");
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await flushMicrotasks();

    const connectedView = document.getElementById("nrc-connected-view");
    expect(connectedView).toBeTruthy();
    expect(connectedView.textContent).toContain("Connected");
    expect(connectedView.textContent).toContain("plant.nr-connect.com");
    expect(connectedView.textContent).toContain("Overview");
    expect(connectedView.textContent).toContain("Update available");
    expect(document.getElementById("nrc-update-connector-btn")).toBeTruthy();

    // 4. Check-in, QR share panel, and connector update buttons invoke endpoints
    document.getElementById("nrc-checkin-btn").click();
    await flushMicrotasks();
    expect(ajaxLog.some((c) => c.url === "nr-connect/check-in")).toBe(true);

    document.getElementById("nrc-qr-btn").click();
    await flushMicrotasks();
    expect(ajaxLog.some((c) => c.url === "nr-connect/qr")).toBe(true);
    expect(document.getElementById("nrc-qr-panel")).toBeTruthy();
    expect(document.getElementById("nrc-qr-image").getAttribute("src")).toContain(
      "data:image/svg+xml"
    );

    expect(document.querySelector(".nrc-page-path").getAttribute("href")).toBe(
      "https://plant.nr-connect.com/dashboard/overview"
    );

    $("#nrc-qr-target").val("/dashboard/overview").trigger("change");
    await flushMicrotasks();
    expect(ajaxLog.some((c) => c.url === "nr-connect/qr?path=%2Fdashboard%2Foverview")).toBe(
      true
    );
    expect(document.getElementById("nrc-qr-panel").textContent).toContain(
      "plant.nr-connect.com/dashboard/overview"
    );

    document.getElementById("nrc-qr-btn").click();
    expect(document.getElementById("nrc-qr-panel")).toBeNull();

    document.getElementById("nrc-update-connector-btn").click();
    await flushMicrotasks();
    expect(ajaxLog.some((c) => c.url === "nr-connect/update-connector")).toBe(true);
    expect(document.getElementById("nrc-update-connector-btn")).toBeNull();

    // 5. Disconnect confirms via RED.notify and returns to form view
    document.getElementById("nrc-disconnect-btn").click();
    const confirmModal = notifications.at(-1);
    expect(confirmModal.opts.modal).toBe(true);
    confirmModal.opts.buttons[1].click();
    await flushMicrotasks();

    expect(ajaxLog.some((c) => c.url === "nr-connect/disconnect")).toBe(true);
    expect(document.getElementById("nrc-code-form-card")).toBeTruthy();

    // 6. Env-managed status pushed over comms disables connect form
    subscriptions.get("nr-connect/status")("nr-connect/status", {
      ...statusPayload,
      managedByEnv: true,
    });
    expect(document.getElementById("nrc-connect-btn").disabled).toBe(true);

    // 7. onremove cleans up sidebar tab and comms subscription
    plugin.onremove();
    expect(tabs.has("nr-connect")).toBe(false);
    expect(subscriptions.has("nr-connect/status")).toBe(false);
  });

  it("index.html recovers from tunnel drop during connector update and reports actual outcome", async () => {
    const { scripts } = loadHtmlScripts("index.html");
    const codeScript = scripts.find((s) => s.attrs.includes('type="text/javascript"'));
    expect(codeScript).toBeTruthy();

    let statusPayload = {
      connected: true,
      managedByEnv: false,
      instanceId: "inst_ui2",
      portalUrl: "https://app.nr-connect.com",
      name: "Plant Pi",
      url: "https://plant.nr-connect.com",
      requireSecureAccess: true,
      connector: "connected",
      checkIn: { state: "ok", at: new Date().toISOString() },
      pages: [{ id: "p1", name: "Overview", path: "/overview" }],
      versions: { plugin: "0.1.0", connector: "2026.10.0", connectorSource: "managed" },
      updates: {
        plugin: { latest: "0.1.0", minimum: "0.1.0", available: false, required: false },
        connector: {
          latest: "2026.11.0",
          minimum: "2026.10.0",
          available: true,
          required: false,
          canSelfUpdate: true,
          updating: false,
          error: null,
        },
      },
    };

    let updateOutcome = { status: 502 };
    const { $ } = createMiniJQuery({
      onAjax: async (opts) => {
        if (opts.url === "nr-connect/status") {
          return statusPayload;
        }
        if (opts.url === "nr-connect/update-connector") {
          throw updateOutcome;
        }
        throw new Error(`Unexpected ajax call: ${opts.url}`);
      },
    });

    const notifications = [];
    const subscriptions = new Map();
    const plugins = new Map();

    const RED = {
      plugins: {
        registerPlugin(id, def) {
          plugins.set(id, def);
        },
      },
      sidebar: {
        addTab(tab) {
          document.body.appendChild(tab.content[0]);
        },
        removeTab() {},
      },
      comms: {
        subscribe(topic, fn) {
          subscriptions.set(topic, fn);
        },
        unsubscribe(topic) {
          subscriptions.delete(topic);
        },
        on() {},
        off() {},
      },
      popover: {
        tooltip() {},
      },
      notify(msg, opts) {
        const entry = { msg, opts };
        notifications.push(entry);
        return { close() {} };
      },
    };

    vm.runInNewContext(codeScript.body, {
      RED,
      $,
      window,
      document,
      navigator,
      Intl,
      URL,
      setInterval,
      clearInterval,
      setTimeout,
      clearTimeout,
    });

    const plugin = plugins.get("nr-connect");
    plugin.onadd();
    await flushMicrotasks();

    // 1. Tunnel drop (502 with no JSON error) keeps button in Updating state with no error toast
    document.getElementById("nrc-update-connector-btn").click();
    await flushMicrotasks();

    expect(notifications).toHaveLength(0);
    const updatingBtn = document.getElementById("nrc-update-connector-btn");
    expect(updatingBtn).toBeTruthy();
    expect(updatingBtn.disabled).toBe(true);
    expect(updatingBtn.textContent).toContain("Updating...");

    // Still updating over comms keeps waiting without notifying failure
    subscriptions.get("nr-connect/status")("nr-connect/status", {
      ...statusPayload,
      updates: {
        ...statusPayload.updates,
        connector: { ...statusPayload.updates.connector, updating: true },
      },
    });
    expect(notifications).toHaveLength(0);

    // Reconnect push with new version reports success and hides update button
    statusPayload = {
      ...statusPayload,
      versions: { ...statusPayload.versions, connector: "2026.11.0" },
      updates: {
        ...statusPayload.updates,
        connector: { ...statusPayload.updates.connector, available: false, updating: false, error: null },
      },
    };
    subscriptions.get("nr-connect/status")("nr-connect/status", statusPayload);
    expect(notifications.at(-1)).toEqual({ msg: "Connector updated.", opts: "success" });
    expect(document.getElementById("nrc-update-connector-btn")).toBeNull();

    // 2. Tunnel drop followed by server error status reports that error
    statusPayload = {
      ...statusPayload,
      versions: { ...statusPayload.versions, connector: "2026.10.0" },
      updates: {
        ...statusPayload.updates,
        connector: {
          ...statusPayload.updates.connector,
          available: true,
          updating: false,
          error: null,
        },
      },
    };
    subscriptions.get("nr-connect/status")("nr-connect/status", statusPayload);

    document.getElementById("nrc-update-connector-btn").click();
    await flushMicrotasks();
    expect(notifications).toHaveLength(1);

    subscriptions.get("nr-connect/status")("nr-connect/status", {
      ...statusPayload,
      updates: {
        ...statusPayload.updates,
        connector: {
          ...statusPayload.updates.connector,
          available: true,
          updating: false,
          error: "Connector binary verification failed.",
        },
      },
    });
    expect(notifications.at(-1)).toEqual({
      msg: "Connector binary verification failed.",
      opts: "error",
    });
    expect(document.getElementById("nrc-update-connector-btn").disabled).toBe(false);

    // 3. Explicit JSON error (e.g. 409) notifies immediately without waiting
    updateOutcome = {
      status: 409,
      responseJSON: { error: "Connector is host-managed and cannot be updated from here." },
    };
    document.getElementById("nrc-update-connector-btn").click();
    await flushMicrotasks();
    expect(notifications.at(-1)).toEqual({
      msg: "Connector is host-managed and cannot be updated from here.",
      opts: "error",
    });

    plugin.onremove();
  });

  it("ui-nr-connect-profile.html registers widget editor, validates placement/group/ui, and clears inactive target on save", () => {
    const { scripts } = loadHtmlScripts("nodes/ui-nr-connect-profile.html");
    const templateScript = scripts.find((s) => s.attrs.includes('data-template-name="ui-nr-connect-profile"'));
    const helpScript = scripts.find((s) => s.attrs.includes('data-help-name="ui-nr-connect-profile"'));
    const codeScript = scripts.find((s) => s.attrs.includes('type="text/javascript"'));

    expect(templateScript).toBeTruthy();
    expect(helpScript).toBeTruthy();
    expect(codeScript).toBeTruthy();

    document.body.innerHTML = templateScript.body;
    const { $, JQ } = createMiniJQuery();
    const sizerCalls = [];
    JQ.prototype.ffElementSizer = function (opts) {
      sizerCalls.push({ method: "ffElementSizer", id: this._els[0]?.id, opts });
    };
    JQ.prototype.elementSizer = function (opts) {
      sizerCalls.push({ method: "elementSizer", id: this._els[0]?.id, opts });
    };
    const registered = {};
    const RED = {
      _: (k) => (k.includes("ui-base.label.category") ? "dashboard" : k),
      nodes: {
        registerType(name, def) {
          registered[name] = def;
        },
        node(id) {
          return id === "grp_6" ? { id: "grp_6", width: 6 } : null;
        },
      },
    };

    vm.runInNewContext(codeScript.body, { RED, $, window, document });

    const def = registered["ui-nr-connect-profile"];
    expect(def).toBeTruthy();
    expect(def.paletteLabel).toBe("nrc profile");
    expect(def.label.call({ name: "" })).toBe("nrc profile");
    expect(def.label.call({ name: "My Profile" })).toBe("My Profile");
    expect(def.inputs).toBe(0);
    expect(def.outputs).toBe(1);
    expect(def.defaults.placement.value).toBe("group");
    expect(def.defaults.showEmail.value).toBe(true);
    expect(def.defaults.showRole.value).toBe(true);
    expect(def.defaults.showSignOut.value).toBe(true);
    expect(def.defaults.showPushToggle.value).toBe(true);
    expect(def.defaults.pushLabel.value).toBe("Push Notifications");
    expect(def.defaults.showPushStatus.value).toBe(true);
    expect(def.defaults.autoSyncPush.value).toBe(true);

    // Group placement requires group, ignores ui
    $("#node-input-placement").val("group");
    $("#node-input-group").val("");
    expect(def.defaults.group.validate.call({ placement: "group", group: "" })).toBe(false);
    expect(def.defaults.ui.validate.call({ placement: "group", ui: "" })).toBe(true);

    $("#node-input-group").val("grp_6");
    expect(def.defaults.group.validate.call({ placement: "group", group: "grp_6" })).toBe(true);
    expect(def.defaults.width.validate.call({ placement: "group", group: "grp_6" }, 8)).toBe(false);

    // Appbar placement requires ui, ignores group & width
    $("#node-input-placement").val("appbar");
    $("#node-input-ui").val("");
    expect(def.defaults.group.validate.call({ placement: "appbar", group: "" })).toBe(true);
    expect(def.defaults.ui.validate.call({ placement: "appbar", ui: "" })).toBe(false);
    expect(def.defaults.width.validate.call({ placement: "appbar" }, 8)).toBe(true);

    $("#node-input-ui").val("ui_1");
    expect(def.defaults.ui.validate.call({ placement: "appbar", ui: "ui_1" })).toBe(true);

    // oneditprepare & oneditsave
    def.oneditprepare.call({ placement: "group" });
    expect(sizerCalls).toEqual([
      {
        method: "ffElementSizer",
        id: "node-input-size",
        opts: {
          width: "#node-input-width",
          height: "#node-input-height",
          group: "#node-input-group",
        },
      },
    ]);

    const ctxApp = { group: "grp_6", ui: "ui_1" };
    $("#node-input-placement").val("appbar");
    def.oneditsave.call(ctxApp);
    expect(ctxApp.group).toBe("");

    const ctxGroup = { group: "grp_6", ui: "ui_1" };
    $("#node-input-placement").val("group");
    def.oneditsave.call(ctxGroup);
    expect(ctxGroup.ui).toBe("");
  });

  const LOCALE_DIRS = ["en-US", "de", "fr", "it", "nl"];

  function readLocaleJson(relPath) {
    return JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8")
    );
  }

  function resolveCatalogKey(catalog, rawKey, opts = {}) {
    const cleanKey = rawKey.includes(":") ? rawKey.split(":").slice(1).join(":") : rawKey;
    const parts = cleanKey.split(".");
    let cur = catalog;
    for (const part of parts) {
      if (cur && typeof cur === "object" && Object.prototype.hasOwnProperty.call(cur, part)) {
        cur = cur[part];
      } else {
        return rawKey;
      }
    }
    if (typeof cur !== "string") return rawKey;
    let out = cur;
    if (opts && typeof opts === "object") {
      for (const [k, v] of Object.entries(opts)) {
        out = out.split(`__${k}__`).join(String(v));
      }
    }
    return out;
  }

  it.each(LOCALE_DIRS)(
    "index.html sidebar plugin localizes UI labels, status pills, relative times, and server errorCode (%s)",
    async (localeDir) => {
      const catalog = readLocaleJson(`locales/${localeDir}/index.json`);
      const { scripts } = loadHtmlScripts("index.html");
      const codeScript = scripts.find((s) => s.attrs.includes('type="text/javascript"'));
      expect(codeScript).toBeTruthy();

      let statusPayload = {
        connected: false,
        managedByEnv: false,
        instanceId: null,
        portalUrl: null,
        name: null,
        url: null,
        requireSecureAccess: false,
        connector: "not_connected",
        checkIn: { state: "never", at: null },
        pages: [],
        versions: { plugin: "0.1.0", connector: null, connectorSource: null },
        updates: null,
      };

      const { $ } = createMiniJQuery({
        onAjax: async (opts) => {
          if (opts.url === "nr-connect/status") return statusPayload;
          if (opts.url === "nr-connect/connect") {
            const parsed = JSON.parse(opts.data);
            if (parsed.code === "bad-code") {
              throw Object.assign(new Error("Invalid code"), {
                responseJSON: {
                  error: "English fallback error",
                  errorCode: "INVALID_CODE",
                },
              });
            }
            statusPayload = {
              connected: true,
              managedByEnv: false,
              instanceId: "inst_i18n",
              portalUrl: "https://app.nr-connect.com",
              name: "Plant Pi",
              url: "https://plant.nr-connect.com",
              requireSecureAccess: true,
              connector: "connected",
              checkIn: { state: "ok", at: new Date(Date.now() - 120_000).toISOString() },
              pages: [{ id: "p1", name: "Overview", path: "/overview" }],
              versions: {
                plugin: "0.1.0",
                connector: "2026.10.0",
                connectorSource: "managed",
              },
              updates: {
                plugin: { latest: "0.2.0", minimum: "0.1.0", available: true, required: false },
                connector: {
                  latest: "2026.11.0",
                  minimum: "2026.10.0",
                  available: true,
                  required: false,
                  canSelfUpdate: true,
                  updating: false,
                  error: "English connector fallback",
                  errorCode: "CONNECTOR_SYSTEM_MANAGED",
                },
              },
            };
            return statusPayload;
          }
          throw new Error(`Unexpected ajax call: ${opts.url}`);
        },
      });

      const tabs = new Map();
      const plugins = new Map();
      const RED = {
        i18n: { lang: localeDir },
        _: (key, opts) => {
          if (typeof key === "string" && key.startsWith("@nr-connect/node-red/nr-connect:")) {
            return resolveCatalogKey(catalog, key, opts);
          }
          return key;
        },
        plugins: {
          registerPlugin(id, def) {
            plugins.set(id, def);
          },
        },
        sidebar: {
          addTab(tab) {
            tabs.set(tab.id, tab);
            document.body.appendChild(tab.content[0]);
          },
          removeTab(id) {
            tabs.delete(id);
          },
        },
        comms: { subscribe() {}, unsubscribe() {}, on() {}, off() {} },
        popover: { tooltip() {} },
        notify() {
          return { close() {} };
        },
      };

      vm.runInNewContext(codeScript.body, {
        RED,
        $,
        window,
        document,
        navigator,
        Intl,
        URL,
        setInterval,
        clearInterval,
        setTimeout,
        clearTimeout,
      });

      const plugin = plugins.get("nr-connect");
      expect(plugin).toBeTruthy();
      plugin.onadd();
      await flushMicrotasks();

      expect(tabs.get("nr-connect").label).toBe(catalog.sidebar.tabLabel);
      expect(plugins.get("nr-connect-d2-auth").description).toBe(
        catalog.sidebar.d2AuthDescription
      );
      const form = document.querySelector("#nrc-code-form-card form");
      expect(form).toBeTruthy();
      expect(form.querySelector('button[type="submit"]').textContent).toBe(
        catalog.sidebar.connectBtn
      );

      // Trigger invalid code connect -> translates server errorCode using catalog
      $("#nrc-code-input").val("bad-code").trigger("input");
      form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      await flushMicrotasks();
      expect(document.getElementById("nrc-code-error").textContent).toBe(
        catalog.errors.INVALID_CODE
      );

      // Connect cleanly -> connected view translates status, buttons, versions, and connector errorCode
      $("#nrc-code-input").val("nrc_good").trigger("input");
      form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      await flushMicrotasks();

      const connectedView = document.getElementById("nrc-connected-view");
      expect(connectedView).toBeTruthy();
      expect(connectedView.textContent).toContain(catalog.sidebar.statusConnected);
      expect(document.getElementById("nrc-copy-btn").textContent).toContain(
        catalog.sidebar.copyBtn
      );
      expect(document.getElementById("nrc-open-btn").textContent).toContain(
        catalog.sidebar.openBtn
      );
      expect(document.getElementById("nrc-qr-btn").textContent).toContain(
        catalog.sidebar.qrBtn
      );
      expect(document.getElementById("nrc-versions-card").textContent).toContain(
        catalog.sidebar.versionsHeading
      );
      expect(document.getElementById("nrc-versions-card").textContent).toContain(
        catalog.errors.CONNECTOR_SYSTEM_MANAGED
      );
      expect(connectedView.textContent).not.toMatch(/\b(sidebar|errors)\.[a-zA-Z0-9_]+\b/);

      plugin.onremove();
    }
  );

  it.each(LOCALE_DIRS)(
    "node editor templates and help files resolve every data-i18n key and preserve label icons (%s)",
    async (localeDir) => {
      for (const [htmlFile, catalogPath] of [
        ["nodes/nr-connect-notify.html", `nodes/locales/${localeDir}/nr-connect-notify.json`],
        ["nodes/ui-nr-connect-profile.html", `nodes/locales/${localeDir}/ui-nr-connect-profile.json`],
      ]) {
        const catalog = readLocaleJson(catalogPath);
        const { scripts } = loadHtmlScripts(htmlFile);
        const templateScript = scripts.find((s) => s.attrs.includes("data-template-name="));
        expect(templateScript).toBeTruthy();

        document.body.innerHTML = templateScript.body;
        const i18nNodes = Array.from(document.querySelectorAll("[data-i18n]"));
        expect(i18nNodes.length).toBeGreaterThan(0);

        for (const el of i18nNodes) {
          if (el.tagName === "LABEL" && el.querySelector("i.fa")) {
            throw new Error(
              `${htmlFile} places data-i18n directly on <label> with <i> icon; wrap text in <span>`
            );
          }
          const rawAttr = el.getAttribute("data-i18n") || "";
          const key = rawAttr.replace(/^\[[^\]]+\]/, "");
          const resolved = resolveCatalogKey(catalog, key);
          expect(resolved, `${htmlFile} (${localeDir}) missing key ${key}`).not.toBe(key);
          expect(resolved.trim().length).toBeGreaterThan(0);
        }

        const helpHtmlPath = catalogPath.replace(/\.json$/, ".html");
        const helpContent = fs.readFileSync(path.resolve(process.cwd(), helpHtmlPath), "utf8");
        expect(helpContent).toContain("data-help-name=");
        expect(helpContent).toContain("</script>");
      }

      // Exercise nr-connect-notify oneditprepare dynamic i18n text for both .done() and .fail()
      const notifyCatalog = readLocaleJson(`nodes/locales/${localeDir}/nr-connect-notify.json`);
      const { scripts } = loadHtmlScripts("nodes/nr-connect-notify.html");
      const templateScript = scripts.find((s) =>
        s.attrs.includes('data-template-name="nr-connect-notify"')
      );
      const codeScript = scripts.find((s) => s.attrs.includes('type="text/javascript"'));
      document.body.innerHTML = templateScript.body;

      let shouldFail = false;
      const { $, JQ } = createMiniJQuery({
        onAjax: async (opts) => {
          if (opts.url === "nr-connect/status") {
            if (shouldFail) throw new Error("offline");
            return { pages: [] };
          }
          return {};
        },
      });
      JQ.prototype.typedInput = function () {
        return this;
      };

      const registered = {};
      const RED = {
        _: (key, opts) => {
          if (typeof key === "string" && key.startsWith("@nr-connect/node-red/nr-connect-notify:")) {
            return resolveCatalogKey(notifyCatalog, key, opts);
          }
          return key;
        },
        nodes: {
          registerType(name, def) {
            registered[name] = def;
          },
        },
      };

      vm.runInNewContext(codeScript.body, { RED, $, window, document });
      const def = registered["nr-connect-notify"];
      expect(def).toBeTruthy();

      def.oneditprepare.call({
        pageId: "",
        _(k, o) {
          return resolveCatalogKey(notifyCatalog, k, o);
        },
      });
      await flushMicrotasks();
      expect(document.getElementById("node-notify-page-hint").textContent).toBe(
        notifyCatalog.hint.pageNoPages
      );
      expect(document.getElementById("node-input-pageId").options[0].textContent).toBe(
        notifyCatalog.page.any
      );

      shouldFail = true;
      def.oneditprepare.call({
        pageId: "p_offline",
        _(k, o) {
          return resolveCatalogKey(notifyCatalog, k, o);
        },
      });
      await flushMicrotasks();
      expect(document.getElementById("node-notify-page-hint").textContent).toBe(
        notifyCatalog.hint.pageOffline
      );
    }
  );
});
