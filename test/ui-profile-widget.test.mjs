import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import * as Vue from "vue";
import { defineComponent, h } from "vue";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import UINrConnectProfile, {
  getInitials,
  resetProfileWidgetCaches,
} from "../ui/UINrConnectProfile.js";
import { UINrConnectProfile as NamedExport } from "../ui/profile.js";

const VAvatarStub = defineComponent({
  name: "VAvatar",
  props: { size: [Number, String], color: String },
  render() {
    return h("div", { class: "v-avatar-stub" }, this.$slots.default?.());
  },
});

const VBtnStub = defineComponent({
  name: "VBtn",
  inheritAttrs: false,
  props: {
    href: String,
    variant: String,
    size: String,
    icon: Boolean,
    loading: Boolean,
    prependIcon: String,
  },
  render() {
    if (this.href) {
      return h(
        "a",
        { ...this.$attrs, href: this.href, class: ["v-btn-stub", this.$attrs.class] },
        this.$slots.default?.()
      );
    }
    return h(
      "button",
      { ...this.$attrs, type: "button", class: ["v-btn-stub", this.$attrs.class] },
      this.$slots.default?.()
    );
  },
});

const VChipStub = defineComponent({
  name: "VChip",
  props: { size: String, label: Boolean },
  render() {
    return h("span", { class: "v-chip-stub" }, this.$slots.default?.());
  },
});

const VIconStub = defineComponent({
  name: "VIcon",
  props: { icon: String },
  render() {
    return h("i", { class: "v-icon-stub", "data-icon": this.icon });
  },
});

const VCardStub = defineComponent({
  name: "VCard",
  props: {
    minWidth: [Number, String],
    width: [Number, String],
    rounded: [String, Boolean],
    elevation: [Number, String],
  },
  render() {
    return h("div", { class: "v-card-stub" }, this.$slots.default?.());
  },
});

const VMenuStub = defineComponent({
  name: "VMenu",
  props: {
    location: String,
    offset: [Number, String],
    closeOnContentClick: Boolean,
  },
  emits: ["update:modelValue"],
  render() {
    return h(
      "div",
      {
        class: "v-menu-stub",
        "data-close-on-content-click": String(this.closeOnContentClick),
      },
      [this.$slots.activator?.({ props: {} }), this.$slots.default?.()]
    );
  },
});

const VSwitchStub = defineComponent({
  name: "VSwitch",
  props: {
    modelValue: Boolean,
    label: String,
    disabled: Boolean,
    loading: Boolean,
    messages: [String, Array],
    density: String,
  },
  emits: ["update:modelValue"],
  render() {
    return h("div", { class: "v-switch-stub" }, [
      h("input", {
        type: "checkbox",
        checked: this.modelValue,
        disabled: this.disabled,
        "aria-label": this.label,
        onChange: (e) => this.$emit("update:modelValue", e.target.checked),
      }),
      h("span", { class: "v-switch-label" }, this.label),
      h("span", { class: "v-switch-messages" }, String(this.messages || "")),
    ]);
  },
});

function createBrowserMocks({
  isSecureContext = true,
  permission = "default",
  existingSubscription = null,
  token = "fcm_browser_token_1234567890",
  isSupported = true,
} = {}) {
  const listeners = new Set();
  const mockSub = existingSubscription;
  const mockReg = {
    active: { state: "activated" },
    pushManager: {
      getSubscription: vi.fn(async () => mockSub),
    },
  };

  const serviceWorkerRegister = vi.fn(async () => mockReg);
  const serviceWorkerGetRegistration = vi.fn(async () => (existingSubscription ? mockReg : null));
  const NotificationMock = {
    permission,
    requestPermission: vi.fn(async () => NotificationMock.permission),
  };

  Object.defineProperty(window, "isSecureContext", {
    configurable: true,
    value: isSecureContext,
  });
  Object.defineProperty(window, "PushManager", {
    configurable: true,
    value: function PushManager() {},
  });
  Object.defineProperty(window, "Notification", {
    configurable: true,
    value: NotificationMock,
  });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      register: serviceWorkerRegister,
      getRegistration: serviceWorkerGetRegistration,
    },
  });

  const apps = [];
  const appMod = {
    getApps: vi.fn(() => apps),
    initializeApp: vi.fn((cfg, name) => {
      const app = { name, options: cfg };
      apps.push(app);
      return app;
    }),
  };

  const unsubscribeSpy = vi.fn();
  const msgMod = {
    isSupported: vi.fn(async () => isSupported),
    getMessaging: vi.fn((app) => ({ app })),
    getToken: vi.fn(async () => token),
    deleteToken: vi.fn(async () => true),
    onMessage: vi.fn((_messaging, cb) => {
      listeners.add(cb);
      return () => {
        unsubscribeSpy();
        listeners.delete(cb);
      };
    }),
  };

  return {
    mockReg,
    serviceWorkerRegister,
    serviceWorkerGetRegistration,
    NotificationMock,
    appMod,
    msgMod,
    unsubscribeSpy,
    triggerForegroundMessage(payload) {
      for (const cb of listeners) {
        cb(payload);
      }
    },
  };
}

function mountProfile(props = {}, options = {}) {
  const socketEmit = options.socketEmit || vi.fn();
  const loadFirebaseSpy = options.loadFirebaseModules
    ? vi
        .spyOn(UINrConnectProfile.methods, "loadFirebaseModules")
        .mockImplementation(options.loadFirebaseModules)
    : null;

  const wrapper = mount(UINrConnectProfile, {
    props: {
      id: options.id || "w_profile_1",
      props,
      state: options.state || { enabled: true, visible: true },
    },
    attachTo: options.attachTo,
    global: {
      provide: {
        $socket: { emit: socketEmit },
      },
      mocks: options.socketPath
        ? {
            $store: {
              state: {
                setup: { setup: { socketio: { path: options.socketPath } } },
              },
            },
          }
        : {},
      components: {
        "v-avatar": VAvatarStub,
        "v-btn": VBtnStub,
        "v-chip": VChipStub,
        "v-icon": VIconStub,
        "v-card": VCardStub,
        "v-menu": VMenuStub,
        "v-switch": VSwitchStub,
      },
    },
  });

  return { wrapper, socketEmit, loadFirebaseSpy };
}

function makeStandardFetch({
  profileResponse = {
    user: {
      name: "Ada Lovelace",
      email: "ada@example.com",
      role: "operator",
      photoUrl: null,
    },
    local: false,
    signOutBaseUrl: "https://app.nr-connect.com/signout",
  },
  pushConfigResponse = {
    configured: true,
    firebaseConfig: { apiKey: "k", projectId: "p", messagingSenderId: "1", appId: "a" },
    vapidKey: "B_vapid_key",
  },
  onRegister = null,
} = {}) {
  return vi.fn(async (url, init) => {
    if (String(url).endsWith("/_nrc/me")) {
      return { ok: true, status: 200, json: async () => profileResponse };
    }
    if (String(url).endsWith("/_fcm/config")) {
      return { ok: true, status: 200, json: async () => pushConfigResponse };
    }
    if (String(url).endsWith("/_fcm/register")) {
      if (onRegister) return onRegister(url, init);
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });
}

describe("UINrConnectProfile widget", () => {
  beforeEach(() => {
    resetProfileWidgetCaches();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("re-exports UINrConnectProfile from ui/profile.js", () => {
    expect(NamedExport).toBe(UINrConnectProfile);
  });

  it("computes initials from name or email", () => {
    expect(getInitials("Ada Lovelace", "ada@x.com")).toBe("AL");
    expect(getInitials("cher", "cher@x.com")).toBe("C");
    expect(getInitials("", "zed@x.com")).toBe("Z");
    expect(getInitials("", "")).toBe("");
  });

  it("renders group mode with verified user details, push switch, and sign-out link", async () => {
    createBrowserMocks({ permission: "default" });
    const fetchMock = makeStandardFetch();
    vi.stubGlobal("fetch", fetchMock);

    const { wrapper } = mountProfile({ placement: "group" });
    await flushPromises();

    expect(wrapper.find(".nrc-profile-name").text()).toBe("Ada Lovelace");
    expect(wrapper.find(".nrc-profile-email").text()).toBe("ada@example.com");
    expect(wrapper.find(".nrc-profile-role").text()).toBe("Operator");
    expect(wrapper.find(".nrc-profile-initials").text()).toBe("AL");
    expect(wrapper.find(".nrc-profile-push-btn").exists()).toBe(true);
    expect(wrapper.find(".nrc-profile-push-btn").attributes("role")).toBe("switch");
    expect(wrapper.find(".nrc-profile-push-btn").attributes("aria-checked")).toBe("false");
    expect(wrapper.find(".nrc-profile-bell-badge .v-icon-stub").attributes("data-icon")).toBe(
      "mdi-bell-outline"
    );
    expect(wrapper.find(".nrc-profile-push-pill").text()).toBe("Off");
    expect(wrapper.find(".nrc-profile-push-status").text()).toBe(
      "Off — toggle to enable push alerts"
    );

    const signOutBtn = wrapper.find("button.nrc-profile-signout");
    expect(signOutBtn.exists()).toBe(true);
    expect(signOutBtn.attributes("href")).toBeUndefined();
    expect(signOutBtn.text()).toContain("Sign out");
  });

  it("respects showEmail, showRole, showSignOut, and showPushToggle toggles", async () => {
    createBrowserMocks({ permission: "default" });
    const fetchMock = makeStandardFetch();
    vi.stubGlobal("fetch", fetchMock);

    const { wrapper } = mountProfile({
      placement: "group",
      showEmail: false,
      showRole: false,
      showSignOut: false,
      showPushToggle: false,
    });
    await flushPromises();

    expect(wrapper.find(".nrc-profile-name").text()).toBe("Ada Lovelace");
    expect(wrapper.find(".nrc-profile-email").exists()).toBe(false);
    expect(wrapper.find(".nrc-profile-role").exists()).toBe(false);
    expect(wrapper.find(".nrc-profile-signout").exists()).toBe(false);
    expect(wrapper.find(".nrc-profile-push").exists()).toBe(false);
    // Should not even fetch /_fcm/config when push toggle is disabled
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("renders neutral Local access state without duplicate text or push switch", async () => {
    createBrowserMocks({ permission: "default" });
    const fetchMock = makeStandardFetch({
      profileResponse: { user: null, local: true, signOutBaseUrl: null },
    });
    vi.stubGlobal("fetch", fetchMock);

    const { wrapper } = mountProfile({ placement: "group" });
    await flushPromises();

    expect(wrapper.find(".nrc-profile-name").text()).toBe("Local access");
    expect(wrapper.find(".nrc-profile-local").text()).toBe("Direct connection");
    expect(wrapper.find(".nrc-profile-signout").exists()).toBe(false);
    expect(wrapper.find(".nrc-profile-push").exists()).toBe(false);
    expect(wrapper.find(".v-icon-stub").exists()).toBe(true);
    // Zero /_fcm/config fetches in local mode
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to initials when photo image fails to load", async () => {
    createBrowserMocks();
    vi.stubGlobal(
      "fetch",
      makeStandardFetch({
        profileResponse: {
          user: {
            name: "Ada Lovelace",
            email: "ada@example.com",
            role: "viewer",
            photoUrl: "https://example.com/avatar.png",
          },
          local: false,
          signOutBaseUrl: "https://app.nr-connect.com/signout",
        },
        pushConfigResponse: { configured: false },
      })
    );

    const { wrapper } = mountProfile({ placement: "group" });
    await flushPromises();

    const img = wrapper.find("img");
    expect(img.exists()).toBe(true);
    expect(img.attributes("referrerpolicy")).toBe("no-referrer");

    await img.trigger("error");
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.find(".nrc-profile-initials").text()).toBe("AL");
  });

  it("renders Profile unavailable state when /_nrc/me fetch rejects", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("Network failure");
      })
    );

    const { wrapper } = mountProfile({ placement: "group" });
    await flushPromises();

    expect(wrapper.find(".nrc-profile-name").text()).toBe("Profile unavailable");
    expect(wrapper.find(".nrc-profile-signout").exists()).toBe(false);
    expect(wrapper.find(".nrc-profile-push").exists()).toBe(false);
  });

  it("teleports into #app-bar-actions in appbar mode, including late-mounted targets via MutationObserver", async () => {
    createBrowserMocks({ permission: "default" });
    const fetchMock = makeStandardFetch();
    vi.stubGlobal("fetch", fetchMock);

    // Mount BEFORE #app-bar-actions exists in DOM
    const { wrapper } = mountProfile({ placement: "appbar" }, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.vm.teleportReady).toBe(false);

    // Late-mount #app-bar-actions — MutationObserver should detect it and teleport
    const target = document.createElement("div");
    target.id = "app-bar-actions";
    document.body.appendChild(target);
    await flushPromises();

    const trigger = target.querySelector(".nrc-profile-trigger");
    expect(trigger).toBeTruthy();
    expect(trigger.getAttribute("aria-label")).toBe("Account: Ada Lovelace");

    const menu = target.querySelector(".v-menu-stub");
    expect(menu.getAttribute("data-close-on-content-click")).toBe("false");

    // In appbar mode with default permission, /_fcm/config is deferred until menu opens
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await wrapper.vm.ensurePushReadyForMenu();
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(target.querySelector(".nrc-profile-push")).toBeTruthy();

    wrapper.unmount();
  });

  it("defers Firebase SDK and SW registration until user toggles push ON, then subscribes & unsubscribes", async () => {
    const mocks = createBrowserMocks({ permission: "default" });
    mocks.NotificationMock.requestPermission.mockImplementation(async () => {
      mocks.NotificationMock.permission = "granted";
      return "granted";
    });
    const registerCalls = [];
    vi.stubGlobal(
      "fetch",
      makeStandardFetch({
        onRegister: async (_url, init) => {
          registerCalls.push({ method: init.method, body: JSON.parse(init.body) });
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        },
      })
    );

    const loadFirebaseModules = vi.fn(async () => ({
      appMod: mocks.appMod,
      msgMod: mocks.msgMod,
    }));

    const { wrapper, socketEmit } = mountProfile(
      { placement: "group" },
      { loadFirebaseModules }
    );
    await flushPromises();

    // Lazy: Firebase SDK and SW register were NOT called on initial mount!
    expect(loadFirebaseModules).not.toHaveBeenCalled();
    expect(mocks.serviceWorkerRegister).not.toHaveBeenCalled();

    // Toggle ON via bell button click
    await wrapper.find(".nrc-profile-push-btn").trigger("click");
    await flushPromises();

    expect(mocks.NotificationMock.requestPermission).toHaveBeenCalledTimes(1);
    expect(loadFirebaseModules).toHaveBeenCalledTimes(1);
    expect(mocks.serviceWorkerRegister).toHaveBeenCalledTimes(1);
    expect(registerCalls).toEqual([
      { method: "POST", body: { token: "fcm_browser_token_1234567890" } },
    ]);
    expect(wrapper.vm.pushState).toBe(true);
    expect(wrapper.find(".nrc-profile-push-btn").attributes("aria-checked")).toBe("true");
    expect(wrapper.find(".nrc-profile-bell-badge .v-icon-stub").attributes("data-icon")).toBe(
      "mdi-bell-ring"
    );
    expect(wrapper.find(".nrc-profile-push-pill").text()).toBe("On");
    expect(wrapper.vm.pushStatus).toBe("Subscribed for push alerts");
    expect(socketEmit).toHaveBeenCalledWith("widget-action", "w_profile_1", {
      topic: "push_subscribed",
      payload: { subscribed: true },
    });

    // Foreground push message relays to Node-RED
    mocks.triggerForegroundMessage({ data: { title: "Boiler", body: "99C" } });
    expect(socketEmit).toHaveBeenCalledWith("widget-action", "w_profile_1", {
      topic: "push",
      payload: { data: { title: "Boiler", body: "99C" } },
    });

    // Toggle OFF via bell button click
    await wrapper.find(".nrc-profile-push-btn").trigger("click");
    await flushPromises();

    expect(registerCalls[1]).toEqual({
      method: "DELETE",
      body: { token: "fcm_browser_token_1234567890" },
    });
    expect(mocks.msgMod.deleteToken).toHaveBeenCalledTimes(1);
    expect(wrapper.vm.pushState).toBe(false);
    expect(wrapper.find(".nrc-profile-bell-badge .v-icon-stub").attributes("data-icon")).toBe(
      "mdi-bell-outline"
    );
    expect(wrapper.find(".nrc-profile-push-pill").text()).toBe("Off");
    expect(wrapper.vm.pushStatus).toBe("Unsubscribed from push alerts");
    expect(socketEmit).toHaveBeenCalledWith("widget-action", "w_profile_1", {
      topic: "push_unsubscribed",
      payload: { subscribed: false },
    });

    wrapper.unmount();
    expect(mocks.unsubscribeSpy).toHaveBeenCalledTimes(1);
  });

  it("caches synced push token in localStorage so remounts skip redundant POST /_fcm/register", async () => {
    const mocks = createBrowserMocks({
      permission: "granted",
      existingSubscription: { unsubscribe: vi.fn(async () => true) },
    });
    const registerCalls = [];
    vi.stubGlobal(
      "fetch",
      makeStandardFetch({
        onRegister: async (_url, init) => {
          registerCalls.push(init.method);
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        },
      })
    );
    const loadFirebaseModules = vi.fn(async () => ({
      appMod: mocks.appMod,
      msgMod: mocks.msgMod,
    }));

    // First mount syncs once
    const first = mountProfile({ placement: "group" }, { loadFirebaseModules });
    await flushPromises();
    expect(first.wrapper.vm.pushState).toBe(true);
    expect(registerCalls).toEqual(["POST"]);
    first.wrapper.unmount();

    // Second mount within TTL skips POST /_fcm/register
    const second = mountProfile({ placement: "group" }, { loadFirebaseModules });
    await flushPromises();
    expect(second.wrapper.vm.pushState).toBe(true);
    expect(registerCalls).toEqual(["POST"]);
    second.wrapper.unmount();
  });

  it("signs out in-place via portal DELETE + edge POST, unregisters push, disconnects socket, and navigates to signed-out page", async () => {
    const mocks = createBrowserMocks({
      permission: "granted",
      existingSubscription: { unsubscribe: vi.fn(async () => true) },
    });
    const fetchMock = vi.fn(async (url, _init) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/_nrc/me")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: {
              name: "Ada Lovelace",
              email: "ada@example.com",
              role: "operator",
              photoUrl: null,
            },
            local: false,
            signOutBaseUrl: "https://app.nr-connect.com/signout",
          }),
        };
      }
      if (urlStr.endsWith("/_fcm/config")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            configured: true,
            firebaseConfig: { apiKey: "k", projectId: "p", messagingSenderId: "1", appId: "a" },
            vapidKey: "B_vapid_key",
          }),
        };
      }
      if (urlStr.endsWith("/_fcm/register")) {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (urlStr === "https://app.nr-connect.com/api/auth/session") {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (urlStr === "/dashboard/_nrc/signout") {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({ ok: true, signedOutUrl: "/dashboard/_nrc/signed-out" }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    const navigateSpy = vi
      .spyOn(UINrConnectProfile.methods, "navigateTo")
      .mockImplementation(() => {});
    const socketDisconnect = vi.fn();
    const loadFirebaseModules = vi.fn(async () => ({
      appMod: mocks.appMod,
      msgMod: mocks.msgMod,
    }));
    vi.spyOn(UINrConnectProfile.methods, "loadFirebaseModules").mockImplementation(
      loadFirebaseModules
    );

    const wrapper = mount(UINrConnectProfile, {
      props: {
        id: "w_profile_signout",
        props: { placement: "group" },
        state: { enabled: true, visible: true },
      },
      global: {
        provide: {
          $socket: { emit: vi.fn(), disconnect: socketDisconnect },
        },
        components: {
          "v-avatar": VAvatarStub,
          "v-btn": VBtnStub,
          "v-chip": VChipStub,
          "v-icon": VIconStub,
          "v-card": VCardStub,
          "v-menu": VMenuStub,
          "v-switch": VSwitchStub,
        },
      },
    });
    await flushPromises();
    expect(wrapper.vm.pushState).toBe(true);

    await wrapper.find("button.nrc-profile-signout").trigger("click");
    await flushPromises();

    expect(mocks.msgMod.deleteToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://app.nr-connect.com/api/auth/session",
      expect.objectContaining({
        method: "DELETE",
        credentials: "include",
        cache: "no-store",
      })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/dashboard/_nrc/signout",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      })
    );
    expect(socketDisconnect).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith("/dashboard/_nrc/signed-out");
  });

  it("falls back cleanly when edge worker signout returns 404 or portal DELETE fails", async () => {
    createBrowserMocks({ permission: "default" });

    // Case 1: portal DELETE succeeds, edge worker /_nrc/signout returns 404 -> reload dashboard root
    const fetchEdge404 = vi.fn(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/_nrc/me")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: { name: "Ada", email: "ada@example.com", role: "operator", photoUrl: null },
            local: false,
            signOutBaseUrl: "https://app.nr-connect.com/signout",
          }),
        };
      }
      if (urlStr.endsWith("/_fcm/config")) {
        return { ok: true, status: 200, json: async () => ({ configured: false }) };
      }
      if (urlStr === "https://app.nr-connect.com/api/auth/session") {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchEdge404);
    const nav1 = vi.spyOn(UINrConnectProfile.methods, "navigateTo").mockImplementation(() => {});
    const { wrapper: w1 } = mountProfile({ placement: "group" });
    await flushPromises();
    await w1.find("button.nrc-profile-signout").trigger("click");
    await flushPromises();
    expect(nav1).toHaveBeenCalledWith(`${window.location.origin}/dashboard`);
    w1.unmount();

    resetProfileWidgetCaches();
    vi.restoreAllMocks();

    // Case 2: portal DELETE fails -> fall back to full signOutHref
    createBrowserMocks({ permission: "default" });
    const fetchPortalFail = vi.fn(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/_nrc/me")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: { name: "Ada", email: "ada@example.com", role: "operator", photoUrl: null },
            local: false,
            signOutBaseUrl: "https://app.nr-connect.com/signout",
          }),
        };
      }
      if (urlStr.endsWith("/_fcm/config")) {
        return { ok: true, status: 200, json: async () => ({ configured: false }) };
      }
      if (urlStr === "https://app.nr-connect.com/api/auth/session") {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      if (urlStr === "/dashboard/_nrc/signout") {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({ ok: true, signedOutUrl: "/dashboard/_nrc/signed-out" }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchPortalFail);
    const nav2 = vi.spyOn(UINrConnectProfile.methods, "navigateTo").mockImplementation(() => {});
    const { wrapper: w2 } = mountProfile({ placement: "group" });
    await flushPromises();
    await w2.find("button.nrc-profile-signout").trigger("click");
    await flushPromises();
    expect(nav2).toHaveBeenCalledWith(
      `https://app.nr-connect.com/signout?redirect=${encodeURIComponent(`${window.location.origin}/dashboard`)}`
    );
    w2.unmount();
  });

  it("recovers valid session on visibility resume without calling edge-refresh and reconnects disconnected socket", async () => {
    createBrowserMocks({ permission: "default" });
    let meCalls = 0;
    const fetchMock = vi.fn(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/_nrc/me")) {
        meCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: { name: "Ada", email: "ada@example.com", role: "operator", photoUrl: null },
            local: false,
            signOutBaseUrl: "https://app.nr-connect.com/signout",
          }),
        };
      }
      if (urlStr.endsWith("/_fcm/config")) {
        return { ok: true, status: 200, json: async () => ({ configured: false }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    const socketConnect = vi.fn();
    const socket = {
      emit: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
      disconnected: true,
      connect: socketConnect,
    };
    const wrapper = mount(UINrConnectProfile, {
      props: { id: "w_resume_valid", props: { placement: "group" }, state: { enabled: true, visible: true } },
      global: {
        provide: { $socket: socket },
        components: {
          "v-avatar": VAvatarStub,
          "v-btn": VBtnStub,
          "v-chip": VChipStub,
          "v-icon": VIconStub,
          "v-card": VCardStub,
          "v-menu": VMenuStub,
          "v-switch": VSwitchStub,
        },
      },
    });
    await flushPromises();

    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    await flushPromises();

    expect(meCalls).toBe(2);
    expect(fetchMock).not.toHaveBeenCalledWith(
      "https://app.nr-connect.com/api/auth/edge-refresh",
      expect.anything()
    );
    expect(socketConnect).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it("silently refreshes expired edge cookie on socket connect_error and reconnects without navigating", async () => {
    createBrowserMocks({ permission: "default" });
    let edgeExpired = false;
    const fetchMock = vi.fn(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/_nrc/me")) {
        if (edgeExpired) {
          return { ok: false, status: 401, json: async () => ({ ok: false, error: "session_expired" }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: { name: "Ada", email: "ada@example.com", role: "operator", photoUrl: null },
            local: false,
            signOutBaseUrl: "https://app.nr-connect.com/signout",
          }),
        };
      }
      if (urlStr.endsWith("/_fcm/config")) {
        return { ok: true, status: 200, json: async () => ({ configured: false }) };
      }
      if (urlStr === "https://app.nr-connect.com/api/auth/edge-refresh") {
        edgeExpired = false;
        return { ok: true, status: 200, json: async () => ({ ok: true, expiresAtMs: Date.now() + 1800000 }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);
    const navSpy = vi.spyOn(UINrConnectProfile.methods, "navigateTo").mockImplementation(() => {});

    const handlers = {};
    const socketConnect = vi.fn();
    const socket = {
      emit: vi.fn(),
      on: vi.fn((evt, cb) => {
        handlers[evt] = cb;
      }),
      off: vi.fn(),
      disconnected: true,
      connect: socketConnect,
    };
    const wrapper = mount(UINrConnectProfile, {
      props: { id: "w_resume_refresh", props: { placement: "group" }, state: { enabled: true, visible: true } },
      global: {
        provide: { $socket: socket },
        components: {
          "v-avatar": VAvatarStub,
          "v-btn": VBtnStub,
          "v-chip": VChipStub,
          "v-icon": VIconStub,
          "v-card": VCardStub,
          "v-menu": VMenuStub,
          "v-switch": VSwitchStub,
        },
      },
    });
    await flushPromises();

    edgeExpired = true;
    handlers.connect_error?.(new Error("401"));
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      "https://app.nr-connect.com/api/auth/edge-refresh",
      expect.objectContaining({ method: "POST", credentials: "include", cache: "no-store" })
    );
    expect(socketConnect).toHaveBeenCalledTimes(1);
    expect(navSpy).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("navigates to signed-out page when both /_nrc/me and edge-refresh return 401, and never signs out on offline/500", async () => {
    createBrowserMocks({ permission: "default" });

    // Case 1: offline / 500 -> never signs out
    let failMode = "network";
    const fetchTransient = vi.fn(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/_nrc/me")) {
        if (failMode === "network") throw new Error("Network down");
        if (failMode === "401") return { ok: false, status: 401, json: async () => ({}) };
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: { name: "Ada", email: "ada@example.com", role: "operator", photoUrl: null },
            local: false,
            signOutBaseUrl: "https://app.nr-connect.com/signout",
          }),
        };
      }
      if (urlStr.endsWith("/_fcm/config")) {
        return { ok: true, status: 200, json: async () => ({ configured: false }) };
      }
      if (urlStr === "https://app.nr-connect.com/api/auth/edge-refresh") {
        if (failMode === "500") return { ok: false, status: 500, json: async () => ({}) };
        return { ok: false, status: 401, json: async () => ({ ok: false, error: "unauthenticated" }) };
      }
      if (urlStr === "/dashboard/_nrc/signout") {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({ ok: true, signedOutUrl: "/dashboard/_nrc/signed-out" }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchTransient);
    const navSpy = vi.spyOn(UINrConnectProfile.methods, "navigateTo").mockImplementation(() => {});
    const socketDisconnect = vi.fn();
    const socket = { emit: vi.fn(), on: vi.fn(), off: vi.fn(), disconnect: socketDisconnect };

    failMode = "ok";
    const wrapper = mount(UINrConnectProfile, {
      props: { id: "w_resume_401", props: { placement: "group" }, state: { enabled: true, visible: true } },
      global: {
        provide: { $socket: socket },
        components: {
          "v-avatar": VAvatarStub,
          "v-btn": VBtnStub,
          "v-chip": VChipStub,
          "v-icon": VIconStub,
          "v-card": VCardStub,
          "v-menu": VMenuStub,
          "v-switch": VSwitchStub,
        },
      },
    });
    await flushPromises();

    // Transient network error does not sign out
    failMode = "network";
    await wrapper.vm.recoverSessionIfNeeded("online");
    expect(navSpy).not.toHaveBeenCalled();
    expect(socketDisconnect).not.toHaveBeenCalled();

    // 401 on both /_nrc/me and edge-refresh -> clean sign-out navigation
    resetProfileWidgetCaches();
    failMode = "401";
    await wrapper.vm.recoverSessionIfNeeded("online");
    await flushPromises();
    expect(socketDisconnect).toHaveBeenCalledTimes(1);
    expect(navSpy).toHaveBeenCalledWith("/dashboard/_nrc/signed-out");
    wrapper.unmount();
  });

  it("deduplicates concurrent resume triggers across two mounted profile widgets", async () => {
    createBrowserMocks({ permission: "default" });
    let meCalls = 0;
    let refreshCalls = 0;
    let expired = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/_nrc/me")) {
          meCalls += 1;
          if (expired) return { ok: false, status: 401, json: async () => ({}) };
          return {
            ok: true,
            status: 200,
            json: async () => ({
              user: { name: "Ada", email: "ada@example.com", role: "operator", photoUrl: null },
              local: false,
              signOutBaseUrl: "https://app.nr-connect.com/signout",
            }),
          };
        }
        if (urlStr.endsWith("/_fcm/config")) {
          return { ok: true, status: 200, json: async () => ({ configured: false }) };
        }
        if (urlStr === "https://app.nr-connect.com/api/auth/edge-refresh") {
          refreshCalls += 1;
          expired = false;
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    const { wrapper: w1 } = mountProfile({ placement: "group" }, { id: "w_dup_1" });
    const { wrapper: w2 } = mountProfile({ placement: "group" }, { id: "w_dup_2" });
    await flushPromises();

    meCalls = 0;
    expired = true;
    await Promise.all([
      w1.vm.recoverSessionIfNeeded("online"),
      w2.vm.recoverSessionIfNeeded("online"),
    ]);
    await flushPromises();

    expect(refreshCalls).toBe(1);
    // 1 probe from recoverSessionIfNeeded + 1 post-refresh loadProfile() deduplicated via profileInFlight
    expect(meCalls).toBe(2);
    w1.unmount();
    w2.unmount();
  });

  it("verifies built UMD bundle resources/ui-nr-connect-profile.umd.js exposes UINrConnectProfile", () => {
    const umdPath = path.resolve(__dirname, "..", "resources", "ui-nr-connect-profile.umd.js");
    const code = fs.readFileSync(umdPath, "utf8");
    const sandbox = { Vue };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.self = sandbox;
    vm.runInNewContext(code, sandbox);

    const exported = sandbox["ui-nr-connect-profile"];
    expect(exported).toBeTruthy();
    expect(exported.UINrConnectProfile).toBeTruthy();
    expect(exported.UINrConnectProfile.name).toBe("UINrConnectProfile");
    expect(typeof exported.UINrConnectProfile.render).toBe("function");
    expect(typeof exported.UINrConnectProfile.methods.onPushToggle).toBe("function");
  });

  it("rejects unsafe backslash signedOutUrl paths from clearEdgeSession", async () => {
    createBrowserMocks({ permission: "default" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const u = String(url);
        if (u.endsWith("/_nrc/me")) {
          return { ok: true, status: 200, json: async () => ({ user: null, local: true }) };
        }
        if (u.endsWith("/_nrc/signout")) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => "application/json" },
            json: async () => ({ ok: true, signedOutUrl: "/\\evil.example.com" }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    const { wrapper } = mountProfile({ placement: "group" });
    await flushPromises();
    expect(await wrapper.vm.clearEdgeSession()).toBeNull();
    wrapper.unmount();
  });

  it.each([
    {
      locale: "en",
      signOut: "Sign out",
      viewerRole: "Viewer",
      pushLabel: "Push Notifications",
      pushOff: "Off — toggle to enable push alerts",
    },
    {
      locale: "de",
      signOut: "Abmelden",
      viewerRole: "Betrachter",
      pushLabel: "Push-Mitteilungen",
      pushOff: "Aus — zum Aktivieren umschalten",
    },
    {
      locale: "fr",
      signOut: "Se déconnecter",
      viewerRole: "Lecteur",
      pushLabel: "Notifications push",
      pushOff: "Désactivé — activer pour recevoir les alertes",
    },
    {
      locale: "it",
      signOut: "Disconnetti",
      viewerRole: "Visitatore",
      pushLabel: "Notifiche push",
      pushOff: "Disattive — attiva per ricevere gli avvisi push",
    },
    {
      locale: "nl",
      signOut: "Uitloggen",
      viewerRole: "Kijker",
      pushLabel: "Pushmeldingen",
      pushOff: "Uit — schakel in voor pushmeldingen",
    },
  ])(
    "renders localized strings via __nr_connect_locale cookie (%s)",
    async ({ locale, signOut, viewerRole, pushLabel, pushOff }) => {
      createBrowserMocks({ permission: "default" });
      Object.defineProperty(document, "cookie", {
        configurable: true,
        writable: true,
        value: `__nr_connect_locale=${locale}`,
      });
      vi.stubGlobal(
        "fetch",
        makeStandardFetch({
          profileResponse: {
            user: {
              name: "Ada Lovelace",
              email: "ada@example.com",
              role: "viewer",
              photoUrl: null,
            },
            local: false,
            signOutBaseUrl: "https://app.nr-connect.com/signout",
          },
        })
      );

      const { wrapper } = mountProfile({
        placement: "group",
        pushLabel: "Push Notifications",
      });
      await flushPromises();

      expect(wrapper.find(".nrc-profile-role").text()).toBe(viewerRole);
      expect(wrapper.find(".nrc-profile-push-label").text()).toBe(pushLabel);
      expect(wrapper.find(".nrc-profile-push-status").text()).toBe(pushOff);
      expect(wrapper.find(".nrc-profile-signout").text()).toContain(signOut);
      wrapper.unmount();
    }
  );

  it("preserves custom non-default pushLabel and falls back to navigator.language", async () => {
    createBrowserMocks({ permission: "default" });
    Object.defineProperty(document, "cookie", {
      configurable: true,
      writable: true,
      value: "",
    });
    Object.defineProperty(navigator, "languages", {
      configurable: true,
      value: ["de-AT", "en-US"],
    });
    vi.stubGlobal("fetch", makeStandardFetch({}));

    const { wrapper } = mountProfile({
      placement: "group",
      pushLabel: "Klingel-Alarme",
    });
    await flushPromises();

    expect(wrapper.find(".nrc-profile-push-label").text()).toBe("Klingel-Alarme");
    expect(wrapper.find(".nrc-profile-signout").text()).toContain("Abmelden");
    wrapper.unmount();
  });
});
