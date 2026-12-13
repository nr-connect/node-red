import { h, nextTick, resolveComponent, Teleport } from "vue";
import { createWidgetTranslator, resolveWidgetLocale } from "./i18n/index.js";

const STYLE_TAG_ID = "ui-nr-connect-profile-styles";
const FIREBASE_SDK_VERSION = "13.3.0";
const FIREBASE_APP_NAME = "nr-connect-push";
const PROFILE_CACHE_TTL_MS = 60 * 1000;
const PUSH_SYNC_TTL_MS = 12 * 60 * 60 * 1000;
const SIGN_OUT_UNREGISTER_TIMEOUT_MS = 1500;
const SIGN_OUT_REQUEST_TIMEOUT_MS = 4000;
const SESSION_RECOVERY_COOLDOWN_MS = 15 * 1000;

const profileCache = new Map();
const profileInFlight = new Map();
let sessionRecoveryInFlight = null;
let lastSessionRecoveryAt = 0;
let sessionSignOutRedirectStarted = false;

export function resetProfileWidgetCaches() {
  profileCache.clear();
  profileInFlight.clear();
  sessionRecoveryInFlight = null;
  lastSessionRecoveryAt = 0;
  sessionSignOutRedirectStarted = false;
}

function injectProfileStyles() {
  if (typeof document === "undefined" || document.getElementById(STYLE_TAG_ID)) {
    return;
  }
  const style = document.createElement("style");
  style.id = STYLE_TAG_ID;
  style.textContent = `
.nrc-profile {
  display: flex;
  flex-direction: column;
  min-width: 0;
  width: 100%;
}
.nrc-profile--group {
  gap: 10px;
  padding: 2px 0;
}
.nrc-profile--menu {
  gap: 0;
}
.nrc-profile-menu-card {
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color, 128, 128, 128), var(--v-border-opacity, 0.14));
}
.nrc-profile-header {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  width: 100%;
}
.nrc-profile--menu .nrc-profile-header {
  padding: 14px 14px 12px;
}
.nrc-profile-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}
.nrc-profile-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.nrc-profile-name {
  font-weight: 600;
  font-size: 0.92rem;
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nrc-profile-email {
  opacity: 0.7;
  font-size: 0.8rem;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nrc-profile-local {
  opacity: 0.68;
  font-size: 0.78rem;
  line-height: 1.3;
}
.nrc-profile-role {
  flex: 0 0 auto;
  font-weight: 600;
  letter-spacing: 0.01em;
}
.nrc-profile-divider {
  height: 1px;
  width: 100%;
  background: rgba(var(--v-border-color, 128, 128, 128), var(--v-border-opacity, 0.12));
}
.nrc-profile-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.nrc-profile--menu .nrc-profile-actions {
  padding: 6px;
}
.nrc-profile-push-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid rgba(var(--v-border-color, 128, 128, 128), var(--v-border-opacity, 0.12));
  border-radius: 10px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;
  font: inherit;
}
.nrc-profile--menu .nrc-profile-push-btn {
  border-color: transparent;
  border-radius: 8px;
}
.nrc-profile-push-btn:hover:not(:disabled) {
  background: rgba(var(--v-theme-on-surface, 128, 128, 128), 0.06);
}
.nrc-profile-push-btn:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary, 25, 118, 210));
  outline-offset: -2px;
}
.nrc-profile-push-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.nrc-profile-bell-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  flex: 0 0 32px;
  background: rgba(var(--v-theme-on-surface, 128, 128, 128), 0.08);
  color: inherit;
  transition: background-color 140ms ease, color 140ms ease;
}
.nrc-profile-push-btn--on .nrc-profile-bell-badge {
  background: rgba(var(--v-theme-primary, 25, 118, 210), 0.14);
  color: rgb(var(--v-theme-primary, 25, 118, 210));
}
.nrc-profile-push-btn--blocked .nrc-profile-bell-badge {
  background: rgba(var(--v-theme-error, 176, 0, 32), 0.12);
  color: rgb(var(--v-theme-error, 176, 0, 32));
}
.nrc-profile-push-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1 1 auto;
}
.nrc-profile-push-label {
  font-size: 0.85rem;
  font-weight: 500;
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nrc-profile-push-status {
  font-size: 0.74rem;
  line-height: 1.25;
  opacity: 0.68;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.nrc-profile-push-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  flex: 0 0 auto;
  background: rgba(var(--v-theme-on-surface, 128, 128, 128), 0.09);
  color: inherit;
  opacity: 0.82;
}
.nrc-profile-push-btn--on .nrc-profile-push-pill {
  background: rgba(var(--v-theme-primary, 25, 118, 210), 0.15);
  color: rgb(var(--v-theme-primary, 25, 118, 210));
  opacity: 1;
}
.nrc-profile-push-btn--blocked .nrc-profile-push-pill {
  background: rgba(var(--v-theme-error, 176, 0, 32), 0.12);
  color: rgb(var(--v-theme-error, 176, 0, 32));
  opacity: 1;
}
.nrc-profile-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 999px;
  animation: nrc-spin 650ms linear infinite;
}
@keyframes nrc-spin {
  to { transform: rotate(360deg); }
}
.nrc-profile-signout-row {
  padding: 6px;
}
.nrc-profile-signout {
  justify-content: flex-start;
  text-transform: none;
  letter-spacing: 0;
  font-weight: 500;
}
.nrc-profile--group .nrc-profile-signout {
  align-self: flex-start;
}
.nrc-profile-initials {
  font-weight: 600;
  font-size: 0.85rem;
  color: rgb(var(--v-theme-on-primary, 255, 255, 255));
}
.nrc-profile-trigger {
  position: relative;
}
`;
  document.head.appendChild(style);
}

export function getInitials(name, email) {
  const trimmedName = typeof name === "string" ? name.trim() : "";
  if (trimmedName) {
    const words = trimmedName.split(/\s+/).filter(Boolean);
    if (words.length === 1) {
      return words[0].charAt(0).toUpperCase();
    }
    if (words.length > 1) {
      return (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
    }
  }
  const trimmedEmail = typeof email === "string" ? email.trim() : "";
  if (trimmedEmail) {
    return trimmedEmail.charAt(0).toUpperCase();
  }
  return "";
}

function requestNotificationPermission() {
  if (
    typeof Notification === "undefined" ||
    typeof Notification.requestPermission !== "function"
  ) {
    return Promise.resolve("denied");
  }
  try {
    let settled = false;
    let resolvePermission;
    const permissionPromise = new Promise((resolve) => {
      resolvePermission = (value) => {
        if (!settled) {
          settled = true;
          resolve(value || Notification.permission || "default");
        }
      };
    });

    const maybePromise = Notification.requestPermission((cbPermission) => {
      resolvePermission(cbPermission);
    });
    if (maybePromise && typeof maybePromise.then === "function") {
      maybePromise.then(
        (resolved) => resolvePermission(resolved),
        () => resolvePermission(Notification.permission === "granted" ? "granted" : "denied")
      );
    }
    return permissionPromise;
  } catch {
    return Promise.resolve("denied");
  }
}

function getPushSyncStorageKey(basePath) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `nrc_push_sync_v1:${origin}${basePath}`;
}

function readPushSyncCache(basePath) {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(getPushSyncStorageKey(basePath));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.token === "string" && typeof parsed.syncedAt === "number") {
      return parsed;
    }
  } catch {
    // Ignore storage access/parse errors (e.g. private browsing)
  }
  return null;
}

function writePushSyncCache(basePath, token, email) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      getPushSyncStorageKey(basePath),
      JSON.stringify({ token, email: email || "", syncedAt: Date.now() })
    );
  } catch {
    // Ignore storage write errors
  }
}

function clearPushSyncCache(basePath) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(getPushSyncStorageKey(basePath));
  } catch {
    // Ignore storage removal errors
  }
}

export default {
  name: "UINrConnectProfile",
  inject: {
    $socket: { default: null },
  },
  props: {
    id: { type: String, required: true },
    props: { type: Object, default: () => ({}) },
    state: { type: Object, default: () => ({ enabled: true, visible: true }) },
  },
  data() {
    return {
      loading: true,
      user: null,
      local: true,
      signOutBaseUrl: null,
      imgFailed: false,
      basePath: "/dashboard",
      teleportReady: false,
      loadError: false,
      isUnmounted: false,

      // Integrated Push Notification reactive UI state
      pushConfig: null,
      pushConfigLoaded: false,
      pushConfigured: null,
      pushSupported: true,
      pushState: false,
      pushEnabled: false,
      pushLoading: false,
      pushStatusKey: null,
      pushStatusRaw: "",
      currentToken: null,
      signingOut: false,
    };
  },
  computed: {
    locale() {
      return resolveWidgetLocale(this.props?.locale);
    },
    pushStatus() {
      if (this.pushStatusKey) {
        return this.tw(this.pushStatusKey);
      }
      return this.pushStatusRaw || "";
    },
    displayName() {
      if (this.loadError) return this.tw("account.unavailable");
      return this.user?.name || this.user?.email || this.tw("account.localAccess");
    },
    initials() {
      return getInitials(this.user?.name, this.user?.email);
    },
    showPhoto() {
      return Boolean(this.user?.photoUrl) && !this.imgFailed;
    },
    signOutHref() {
      if (this.local || !this.signOutBaseUrl || this.props.showSignOut === false) {
        return null;
      }
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      return `${this.signOutBaseUrl}?redirect=${encodeURIComponent(origin + this.basePath)}`;
    },
    signOutSessionUrl() {
      if (!this.signOutBaseUrl) return null;
      try {
        return new URL("/api/auth/session", this.signOutBaseUrl).href;
      } catch {
        return null;
      }
    },
    edgeRefreshUrl() {
      if (!this.signOutBaseUrl) return null;
      try {
        return new URL("/api/auth/edge-refresh", this.signOutBaseUrl).href;
      } catch {
        return null;
      }
    },
    roleLabel() {
      const role = this.user?.role;
      if (typeof role !== "string" || !role) return "";
      const normalized = role.trim().toLowerCase();
      if (normalized === "admin" || normalized === "operator" || normalized === "viewer") {
        return this.tw(`roles.${normalized}`);
      }
      return role.charAt(0).toUpperCase() + role.slice(1);
    },
    pushFeatureEnabled() {
      return this.props.showPushToggle !== false && !this.loading && Boolean(this.user?.email);
    },
    showPushSection() {
      if (!this.pushFeatureEnabled) return false;
      if (!this.pushSupported) return true;
      return this.pushConfigured === true;
    },
    pushLabel() {
      const custom = typeof this.props.pushLabel === "string" ? this.props.pushLabel.trim() : "";
      if (!custom || custom === "Push Notifications") {
        return this.tw("push.defaultLabel");
      }
      return this.props.pushLabel;
    },
    displayedPushStatus() {
      return this.props.showPushStatus !== false ? this.pushStatus : "";
    },
    pushBlocked() {
      if (!this.pushSupported) return true;
      if (typeof Notification !== "undefined" && Notification.permission === "denied") {
        return true;
      }
      return this.pushStatusKey === "push.statusBlocked";
    },
    pushBellIcon() {
      if (this.pushBlocked) return "mdi-bell-off-outline";
      return this.pushState ? "mdi-bell-ring" : "mdi-bell-outline";
    },
    pushPillText() {
      if (!this.pushSupported) return this.tw("push.pills.na");
      if (this.pushBlocked) return this.tw("push.pills.blocked");
      return this.pushState ? this.tw("push.pills.on") : this.tw("push.pills.off");
    },
  },
  async mounted() {
    injectProfileStyles();
    this.basePath = this.resolveBasePath();
    if (this.props.placement === "appbar") {
      await nextTick();
      if (this.isUnmounted) return;
      this.checkOrObserveAppBar();
    }
    await this.loadProfile();
    if (this.isUnmounted) return;
    if (!this.local && this.edgeRefreshUrl) {
      this.attachSessionRecoveryListeners();
    }
    if (this.pushFeatureEnabled) {
      await this.initializePush();
    }
  },
  unmounted() {
    this.isUnmounted = true;
    this.detachSessionRecoveryListeners();
    if (this._teleportTimer) {
      clearTimeout(this._teleportTimer);
      this._teleportTimer = null;
    }
    if (this._teleportObserver) {
      this._teleportObserver.disconnect();
      this._teleportObserver = null;
    }
    if (typeof this._unsubscribeOnMessage === "function") {
      this._unsubscribeOnMessage();
      this._unsubscribeOnMessage = null;
    }
    if (this._permissionStatus) {
      this._permissionStatus.onchange = null;
      this._permissionStatus = null;
    }
  },
  methods: {
    tw(key, vars) {
      return createWidgetTranslator(this.locale)(key, vars);
    },
    setPushStatusKey(key) {
      this.pushStatusKey = key;
      this.pushStatusRaw = "";
    },
    setPushStatusError(err, fallbackKey) {
      const raw = err && typeof err.message === "string" ? err.message.trim() : "";
      if (raw) {
        this.pushStatusKey = null;
        this.pushStatusRaw = raw;
      } else {
        this.setPushStatusKey(fallbackKey);
      }
    },
    resolveBasePath() {
      const socketPath = this.$store?.state?.setup?.setup?.socketio?.path;
      if (typeof socketPath === "string" && socketPath.includes("/socket.io")) {
        const prefix = socketPath.replace(/\/socket\.io.*$/, "");
        if (prefix) return prefix;
      }
      if (typeof window !== "undefined" && window.location.pathname.startsWith("/ui")) {
        return "/ui";
      }
      return "/dashboard";
    },
    send(msg) {
      this.$socket?.emit?.("widget-action", this.id, msg);
    },
    checkOrObserveAppBar() {
      if (typeof document === "undefined") return;
      if (document.querySelector("#app-bar-actions")) {
        this.teleportReady = true;
        return;
      }
      if (typeof MutationObserver === "undefined" || !document.body) {
        console.warn("[NR Connect] #app-bar-actions not found; is the dashboard title bar hidden?");
        return;
      }
      const observer = new MutationObserver(() => {
        if (this.isUnmounted) return;
        if (document.querySelector("#app-bar-actions")) {
          this.teleportReady = true;
          observer.disconnect();
          this._teleportObserver = null;
          if (this._teleportTimer) {
            clearTimeout(this._teleportTimer);
            this._teleportTimer = null;
          }
        }
      });
      this._teleportObserver = observer;
      observer.observe(document.body, { childList: true, subtree: true });
      this._teleportTimer = setTimeout(() => {
        this._teleportTimer = null;
        if (this._teleportObserver === observer) {
          observer.disconnect();
          this._teleportObserver = null;
        }
      }, 10000);
      if (typeof this._teleportTimer.unref === "function") {
        this._teleportTimer.unref();
      }
    },
    async fetchProfileData() {
      const cached = profileCache.get(this.basePath);
      if (cached && Date.now() - cached.fetchedAt < PROFILE_CACHE_TTL_MS) {
        return cached.data;
      }

      if (profileInFlight.has(this.basePath)) {
        return profileInFlight.get(this.basePath);
      }

      const promise = (async () => {
        const res = await fetch(`${this.basePath}/_nrc/me`, {
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        profileCache.set(this.basePath, { fetchedAt: Date.now(), data });
        return data;
      })();

      profileInFlight.set(this.basePath, promise);
      try {
        return await promise;
      } finally {
        profileInFlight.delete(this.basePath);
      }
    },
    async loadProfile() {
      try {
        const data = await this.fetchProfileData();
        if (this.isUnmounted) return;
        this.user = data?.user || null;
        this.local = Boolean(data?.local ?? !this.user);
        this.signOutBaseUrl = data?.signOutBaseUrl || null;
        this.imgFailed = false;
        this.loadError = false;
      } catch {
        if (this.isUnmounted) return;
        this.loadError = true;
        this.user = null;
        this.local = true;
        this.signOutBaseUrl = null;
      } finally {
        if (!this.isUnmounted) {
          this.loading = false;
        }
      }
    },
    async loadFirebaseModules() {
      if (this._firebaseModules) return this._firebaseModules;
      const [appMod, msgMod] = await Promise.all([
        import(
          /* @vite-ignore */ `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`
        ),
        import(
          /* @vite-ignore */ `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-messaging.js`
        ),
      ]);
      this._firebaseModules = { appMod, msgMod };
      return this._firebaseModules;
    },
    async ensureFirebaseMessaging() {
      const { appMod, msgMod } = await this.loadFirebaseModules();
      const supported = await msgMod.isSupported();
      if (!supported) {
        throw new Error(this.tw("push.statusUnsupported"));
      }

      const existing = appMod
        .getApps()
        .find((app) => app.name === FIREBASE_APP_NAME);
      const app =
        existing ||
        appMod.initializeApp(this.pushConfig.firebaseConfig, FIREBASE_APP_NAME);

      if (!this._messaging) {
        this._messaging = msgMod.getMessaging(app);
      }
      return { msgMod, messaging: this._messaging };
    },
    getServiceWorkerScope() {
      return `${this.basePath}/nr-connect-push-scope`;
    },
    async getExistingServiceWorkerRegistration() {
      if (this._swRegistration) return this._swRegistration;
      if (typeof navigator === "undefined" || !navigator.serviceWorker) return null;
      if (typeof navigator.serviceWorker.getRegistration !== "function") return null;
      try {
        const reg = await navigator.serviceWorker.getRegistration(this.getServiceWorkerScope());
        if (reg && reg.active) {
          this._swRegistration = reg;
          return reg;
        }
      } catch {
        // Ignore lookup error and fall back to registration on demand
      }
      return null;
    },
    async ensureServiceWorker() {
      if (this._swRegistration) return this._swRegistration;
      const swUrl = `${this.basePath}/nr-connect-push-sw.js`;
      const scope = this.getServiceWorkerScope();
      const reg = await navigator.serviceWorker.register(swUrl, { scope });

      if (!reg.active) {
        await new Promise((resolve, reject) => {
          const worker = reg.installing || reg.waiting;
          if (!worker) {
            resolve();
            return;
          }
          const timer = setTimeout(() => {
            reject(new Error(this.tw("push.statusSetupTimedOut")));
          }, 10000);
          worker.addEventListener("statechange", () => {
            if (worker.state === "activated") {
              clearTimeout(timer);
              resolve();
            } else if (worker.state === "redundant") {
              clearTimeout(timer);
              reject(new Error(this.tw("push.statusSetupFailed")));
            }
          });
        });
      }

      this._swRegistration = reg;
      return reg;
    },
    async ensurePushConfigLoaded() {
      if (this.pushConfigLoaded) {
        return this.pushConfigured === true;
      }
      try {
        const res = await fetch(`${this.basePath}/_fcm/config`, {
          credentials: "same-origin",
        });
        const cfg = await res.json();
        if (this.isUnmounted) return false;
        this.pushConfigLoaded = true;
        if (!res.ok || !cfg?.configured || !cfg?.firebaseConfig || !cfg?.vapidKey) {
          this.pushConfigured = false;
          this.pushConfig = null;
          return false;
        }
        this.pushConfig = cfg;
        this.pushConfigured = true;
        return true;
      } catch {
        if (this.isUnmounted) return false;
        this.pushConfigLoaded = false;
        this.pushConfigured = false;
        this.setPushStatusKey("push.statusConfigLoadFailed");
        return false;
      }
    },
    async initializePush() {
      if (typeof window === "undefined") return;

      if (!window.isSecureContext) {
        this.pushSupported = false;
        this.pushEnabled = false;
        this.setPushStatusKey("push.statusHttpsRequired");
        return;
      }
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        this.pushSupported = false;
        this.pushEnabled = false;
        this.setPushStatusKey("push.statusUnsupported");
        return;
      }

      this.pushSupported = true;

      if (Notification.permission === "denied") {
        this.setPushStatusKey("push.statusBlocked");
        this.pushState = false;
        this.pushEnabled = true;
        void this.watchPermissionChanges();
        if (this.props.placement !== "appbar") {
          await this.ensurePushConfigLoaded();
        }
        return;
      }

      // If permission is already granted, check for an existing browser push subscription
      // without loading Firebase CDN or registering a new SW unless a subscription is active.
      if (Notification.permission === "granted") {
        const existingReg = await this.getExistingServiceWorkerRegistration();
        if (this.isUnmounted) return;
        const existingSub = existingReg
          ? await existingReg.pushManager?.getSubscription?.().catch(() => null)
          : null;
        if (this.isUnmounted) return;

        if (existingSub) {
          const configured = await this.ensurePushConfigLoaded();
          if (this.isUnmounted || !configured) return;

          try {
            const { msgMod, messaging } = await this.ensureFirebaseMessaging();
            if (this.isUnmounted) return;
            this.attachForegroundListener(msgMod, messaging);
            this.pushEnabled = true;
            this.pushState = true;
            this.setPushStatusKey("push.statusSubscribed");
            void this.watchPermissionChanges();

            if (this.props.autoSyncPush !== false) {
              const token = await msgMod.getToken(messaging, {
                vapidKey: this.pushConfig.vapidKey,
                serviceWorkerRegistration: existingReg,
              });
              if (this.isUnmounted) return;
              if (token) {
                this.currentToken = token;
                const cached = readPushSyncCache(this.basePath);
                const email = this.user?.email || "";
                const cacheFresh =
                  cached &&
                  cached.token === token &&
                  cached.email === email &&
                  Date.now() - cached.syncedAt < PUSH_SYNC_TTL_MS;
                if (!cacheFresh) {
                  await this.syncTokenWithServer(token, "POST");
                  if (this.isUnmounted) return;
                  writePushSyncCache(this.basePath, token, email);
                }
              }
            }
          } catch (err) {
            if (this.isUnmounted) return;
            this.pushState = false;
            this.pushEnabled = true;
            this.setPushStatusError(err, "push.statusInitFailed");
          }
          return;
        }
      }

      // Not currently subscribed: defer Firebase SDK + SW registration until the user toggles ON.
      this.pushState = false;
      this.setPushStatusKey("push.statusOff");
      if (this.props.placement !== "appbar") {
        const configured = await this.ensurePushConfigLoaded();
        if (this.isUnmounted || !configured) return;
        this.pushEnabled = true;
        void this.watchPermissionChanges();
      }
    },
    async ensurePushReadyForMenu() {
      if (!this.pushFeatureEnabled || !this.pushSupported) return;
      if (!this.pushConfigLoaded) {
        const configured = await this.ensurePushConfigLoaded();
        if (this.isUnmounted || !configured) return;
        this.pushEnabled = true;
        if (!this.pushStatus) {
          this.setPushStatusKey(
            Notification.permission === "denied"
              ? "push.statusBlocked"
              : "push.statusOff"
          );
        }
        void this.watchPermissionChanges();
      }
    },
    attachForegroundListener(msgMod, messaging) {
      if (this._unsubscribeOnMessage) {
        this._unsubscribeOnMessage();
      }
      this._unsubscribeOnMessage = msgMod.onMessage(messaging, (payload) => {
        this.send({ topic: "push", payload });
      });
    },
    async syncTokenWithServer(token, method) {
      const res = await fetch(`${this.basePath}/_fcm/register`, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.error || this.tw("push.serverReturnedHttp", { status: res.status })
        );
      }
      return data;
    },
    async watchPermissionChanges() {
      if (
        typeof navigator === "undefined" ||
        !navigator.permissions ||
        typeof navigator.permissions.query !== "function" ||
        this._permissionStatus
      ) {
        return;
      }
      try {
        const status = await navigator.permissions.query({ name: "notifications" });
        if (this.isUnmounted) return;
        this._permissionStatus = status;
        status.onchange = () => {
          this.syncPermissionState();
        };
      } catch {
        // Permissions API for "notifications" is optional across browsers
      }
    },
    syncPermissionState() {
      if (typeof Notification === "undefined") return;
      if (Notification.permission === "denied") {
        this.pushState = false;
        this.currentToken = null;
        clearPushSyncCache(this.basePath);
        this.setPushStatusKey("push.statusBlocked");
      } else if (!this.pushState) {
        this.setPushStatusKey("push.statusOff");
      }
    },
    async unregisterCurrentBrowserPush() {
      let tokenToRemove = this.currentToken;
      let fb = null;
      if (this.pushConfig && (this._messaging || tokenToRemove || Notification.permission === "granted")) {
        fb = await this.ensureFirebaseMessaging().catch(() => null);
      }
      const reg = this._swRegistration || (await this.getExistingServiceWorkerRegistration());

      if (!tokenToRemove && fb && reg && Notification.permission === "granted") {
        tokenToRemove = await fb.msgMod
          .getToken(fb.messaging, {
            vapidKey: this.pushConfig.vapidKey,
            serviceWorkerRegistration: reg,
          })
          .catch(() => null);
      }

      if (tokenToRemove) {
        await this.syncTokenWithServer(tokenToRemove, "DELETE").catch(() => {});
      }
      if (fb) {
        await fb.msgMod.deleteToken(fb.messaging).catch(() => {});
      }
      if (reg) {
        const sub = await reg.pushManager?.getSubscription?.().catch(() => null);
        if (sub) {
          await sub.unsubscribe().catch(() => {});
        }
      }
      clearPushSyncCache(this.basePath);
      this.currentToken = null;
    },
    async onPushToggle(nextValue) {
      if (this.pushLoading) return;
      const wantsEnable = Boolean(nextValue);

      // Call Notification.requestPermission() synchronously inside the user
      // gesture before any `await` so browsers preserve transient user activation.
      let permissionPromise = null;
      if (wantsEnable) {
        if (
          typeof Notification === "undefined" ||
          typeof Notification.requestPermission !== "function"
        ) {
          this.pushState = false;
          this.setPushStatusKey("push.statusUnsupported");
          return;
        }
        permissionPromise = requestNotificationPermission();
      }

      this.pushLoading = true;
      this.pushEnabled = false;
      this.setPushStatusKey(
        wantsEnable ? "push.statusRequesting" : "push.statusUpdating"
      );

      try {
        if (wantsEnable) {
          const permission = await permissionPromise;
          if (this.isUnmounted) return;
          if (permission !== "granted") {
            this.pushState = false;
            this.setPushStatusKey(
              permission === "denied" ? "push.statusBlocked" : "push.statusDismissed"
            );
            return;
          }
        }

        const configured = await this.ensurePushConfigLoaded();
        if (this.isUnmounted) return;
        if (!configured) {
          throw new Error(this.tw("push.statusNotConfigured"));
        }

        if (wantsEnable) {
          const { msgMod, messaging } = await this.ensureFirebaseMessaging();
          if (this.isUnmounted) return;
          const reg = await this.ensureServiceWorker();
          if (this.isUnmounted) return;
          this.attachForegroundListener(msgMod, messaging);

          const token = await msgMod.getToken(messaging, {
            vapidKey: this.pushConfig.vapidKey,
            serviceWorkerRegistration: reg,
          });
          if (this.isUnmounted) return;
          if (!token) {
            throw new Error(this.tw("push.statusRegisterFailed"));
          }

          await this.syncTokenWithServer(token, "POST");
          if (this.isUnmounted) return;
          writePushSyncCache(this.basePath, token, this.user?.email || "");
          this.currentToken = token;
          this.pushState = true;
          this.setPushStatusKey("push.statusSubscribed");
          this.send({ topic: "push_subscribed", payload: { subscribed: true } });
        } else {
          await this.unregisterCurrentBrowserPush();
          if (this.isUnmounted) return;
          this.pushState = false;
          this.setPushStatusKey("push.statusUnsubscribed");
          this.send({ topic: "push_unsubscribed", payload: { subscribed: false } });
        }
      } catch (err) {
        if (this.isUnmounted) return;
        this.pushState = !wantsEnable;
        this.setPushStatusError(err, "push.statusUpdateFailed");
      } finally {
        if (!this.isUnmounted) {
          this.pushLoading = false;
          this.pushEnabled = true;
        }
      }
    },
    attachSessionRecoveryListeners() {
      if (this._sessionRecoveryListenersAttached) return;
      this._sessionRecoveryListenersAttached = true;

      if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        this._onVisibilityChange = () => {
          if (document.visibilityState === "visible") {
            void this.recoverSessionIfNeeded("visibility");
          }
        };
        document.addEventListener("visibilitychange", this._onVisibilityChange);
      }

      if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        this._onOnline = () => {
          void this.recoverSessionIfNeeded("online");
        };
        window.addEventListener("online", this._onOnline);
      }

      if (typeof this.$socket?.on === "function") {
        this._onSocketConnectError = () => {
          void this.recoverSessionIfNeeded("socket_error");
        };
        this.$socket.on("connect_error", this._onSocketConnectError);
      }
    },
    detachSessionRecoveryListeners() {
      if (!this._sessionRecoveryListenersAttached) return;
      this._sessionRecoveryListenersAttached = false;

      if (this._onVisibilityChange && typeof document !== "undefined") {
        document.removeEventListener?.("visibilitychange", this._onVisibilityChange);
        this._onVisibilityChange = null;
      }
      if (this._onOnline && typeof window !== "undefined") {
        window.removeEventListener?.("online", this._onOnline);
        this._onOnline = null;
      }
      if (this._onSocketConnectError) {
        if (typeof this.$socket?.off === "function") {
          this.$socket.off("connect_error", this._onSocketConnectError);
        } else if (typeof this.$socket?.removeListener === "function") {
          this.$socket.removeListener("connect_error", this._onSocketConnectError);
        }
        this._onSocketConnectError = null;
      }
    },
    async recoverSessionIfNeeded(trigger) {
      if (this.isUnmounted || this.local || this.signingOut || !this.edgeRefreshUrl) {
        return "skipped";
      }
      if (
        trigger === "visibility" &&
        typeof document !== "undefined" &&
        document.visibilityState !== "visible"
      ) {
        return "skipped";
      }

      if (!sessionRecoveryInFlight) {
        if (Date.now() - lastSessionRecoveryAt < SESSION_RECOVERY_COOLDOWN_MS) {
          return "cooldown";
        }
        lastSessionRecoveryAt = Date.now();

        const basePath = this.basePath;
        const edgeRefreshUrl = this.edgeRefreshUrl;

        sessionRecoveryInFlight = (async () => {
          try {
            const meRes = await fetch(`${basePath}/_nrc/me`, {
              credentials: "same-origin",
              cache: "no-store",
              headers: {
                Accept: "application/json",
                "X-Requested-With": "XMLHttpRequest",
              },
            });
            if (meRes.ok) {
              try {
                const meData = await meRes.json();
                if (meData && typeof meData === "object") {
                  profileCache.set(basePath, { fetchedAt: Date.now(), data: meData });
                }
              } catch {
                // Ignore JSON parse errors on valid 200 probe
              }
              return "valid";
            }
            if (meRes.status !== 401) {
              return "transient_error";
            }

            const refreshRes = await fetch(edgeRefreshUrl, {
              method: "POST",
              credentials: "include",
              cache: "no-store",
            });
            if (refreshRes.ok) {
              profileCache.delete(basePath);
              return "refreshed";
            }
            if (refreshRes.status === 401) {
              return "unauthenticated";
            }
            return "transient_error";
          } catch {
            return "transient_error";
          } finally {
            sessionRecoveryInFlight = null;
          }
        })();
      }

      const outcome = await sessionRecoveryInFlight;
      if (this.isUnmounted || this.signingOut) {
        return outcome;
      }

      if (outcome === "valid" || outcome === "refreshed") {
        if (this.$socket?.disconnected && typeof this.$socket.connect === "function") {
          try {
            this.$socket.connect();
          } catch {
            // Ignore socket reconnect errors
          }
        }
        if (outcome === "refreshed") {
          void this.loadProfile();
        }
      } else if (outcome === "unauthenticated") {
        if (sessionSignOutRedirectStarted) {
          return outcome;
        }
        sessionSignOutRedirectStarted = true;
        this.signingOut = true;
        profileCache.clear();
        profileInFlight.clear();
        try {
          this.$socket?.disconnect?.();
        } catch {
          // Ignore Socket.IO disconnect errors
        }
        const signedOutUrl = await this.clearEdgeSession().catch(() => null);
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        this.navigateTo(signedOutUrl || `${origin}${this.basePath}`);
      }

      return outcome;
    },
    navigateTo(url) {
      if (typeof window === "undefined" || !window.location || !url) return;
      if (typeof window.location.replace === "function") {
        window.location.replace(url);
      } else {
        window.location.assign(url);
      }
    },
    async clearPortalSession() {
      if (!this.signOutSessionUrl) return false;
      try {
        const res = await fetch(this.signOutSessionUrl, {
          method: "DELETE",
          credentials: "include",
          cache: "no-store",
        });
        return Boolean(res?.ok);
      } catch {
        return false;
      }
    },
    async clearEdgeSession() {
      try {
        const res = await fetch(`${this.basePath}/_nrc/signout`, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!res?.ok) return null;
        const contentType = res.headers?.get?.("content-type") || "";
        if (contentType && !contentType.toLowerCase().includes("application/json")) {
          return null;
        }
        const data = await res.json().catch(() => null);
        if (
          data?.ok === true &&
          typeof data.signedOutUrl === "string" &&
          data.signedOutUrl.startsWith("/") &&
          !/^\/[\\/]/.test(data.signedOutUrl)
        ) {
          const origin =
            typeof window !== "undefined" && window.location?.origin
              ? window.location.origin
              : "https://localhost";
          try {
            const parsed = new URL(data.signedOutUrl, origin);
            if (parsed.origin === origin) {
              return data.signedOutUrl;
            }
          } catch {
            return null;
          }
        }
        return null;
      } catch {
        return null;
      }
    },
    async onSignOutClick(event) {
      if (event && typeof event.preventDefault === "function") {
        event.preventDefault();
      }
      if (!this.signOutHref || this.signingOut) return;

      this.signingOut = true;
      resetProfileWidgetCaches();

      let portalCleared = false;
      let signedOutUrl = null;
      try {
        if (this.pushState || this.currentToken) {
          await Promise.race([
            this.unregisterCurrentBrowserPush().catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, SIGN_OUT_UNREGISTER_TIMEOUT_MS)),
          ]);
        }

        const withTimeout = (promise, fallback) => {
          let timer;
          return Promise.race([
            promise.finally(() => clearTimeout(timer)),
            new Promise((resolve) => {
              timer = setTimeout(() => resolve(fallback), SIGN_OUT_REQUEST_TIMEOUT_MS);
            }),
          ]);
        };

        [portalCleared, signedOutUrl] = await Promise.all([
          withTimeout(this.clearPortalSession(), false),
          withTimeout(this.clearEdgeSession(), null),
        ]);
      } finally {
        try {
          this.$socket?.disconnect?.();
        } catch {
          // Ignore Socket.IO disconnect errors
        }

        const origin = typeof window !== "undefined" ? window.location.origin : "";
        if (portalCleared && signedOutUrl) {
          this.navigateTo(signedOutUrl);
        } else if (portalCleared) {
          this.navigateTo(`${origin}${this.basePath}`);
        } else {
          this.navigateTo(this.signOutHref);
        }
      }
    },
    renderAvatar(size) {
      const VAvatar = resolveComponent("v-avatar");
      const VIcon = resolveComponent("v-icon");

      return h(VAvatar, { size, color: "primary" }, () => {
        if (this.loading) {
          return h("span", { class: "nrc-profile-initials" }, "");
        }
        if (this.showPhoto) {
          return h("img", {
            src: this.user.photoUrl,
            alt: "",
            referrerpolicy: "no-referrer",
            onError: () => {
              this.imgFailed = true;
            },
            style: "width:100%;height:100%;object-fit:cover",
          });
        }
        if (this.initials) {
          return h("span", { class: "nrc-profile-initials" }, this.initials);
        }
        return h(VIcon, { icon: "mdi-account" });
      });
    },
    renderIdentityDetails() {
      const VChip = resolveComponent("v-chip");
      const nameRowChildren = [h("div", { class: "nrc-profile-name" }, this.displayName)];

      if (this.props.showRole !== false && this.user?.role && !this.local) {
        nameRowChildren.push(
          h(
            VChip,
            {
              size: "x-small",
              variant: "tonal",
              color: "primary",
              label: true,
              class: "nrc-profile-role",
            },
            () => this.roleLabel
          )
        );
      }

      const items = [h("div", { class: "nrc-profile-name-row" }, nameRowChildren)];

      if (this.props.showEmail !== false && this.user?.email) {
        items.push(h("div", { class: "nrc-profile-email" }, this.user.email));
      }

      if (this.loadError) {
        items.push(
          h("div", { class: "nrc-profile-local" }, this.tw("account.loadError"))
        );
      } else if (this.local && !this.user) {
        items.push(
          h("div", { class: "nrc-profile-local" }, this.tw("account.directConnection"))
        );
      }

      return items;
    },
    renderPushSwitch() {
      if (!this.showPushSection) return null;
      const VIcon = resolveComponent("v-icon");
      const disabled =
        !this.pushEnabled ||
        !this.pushSupported ||
        this.pushLoading ||
        this.state?.enabled === false;

      const copyChildren = [h("span", { class: "nrc-profile-push-label" }, this.pushLabel)];
      if (this.displayedPushStatus) {
        copyChildren.push(
          h("span", { class: "nrc-profile-push-status" }, this.displayedPushStatus)
        );
      }

      const btnClasses = [
        "nrc-profile-push-btn",
        this.pushState ? "nrc-profile-push-btn--on" : "",
        this.pushBlocked ? "nrc-profile-push-btn--blocked" : "",
      ].filter(Boolean);

      return h("div", { class: "nrc-profile-push" }, [
        h(
          "button",
          {
            type: "button",
            role: "switch",
            "aria-checked": String(this.pushState),
            "aria-busy": String(this.pushLoading),
            "aria-label": `${this.pushLabel}: ${this.pushPillText}`,
            disabled,
            class: btnClasses,
            onClick: () => {
              if (disabled) return;
              const nextVal = !this.pushState;
              this.pushState = nextVal;
              void this.onPushToggle(nextVal);
            },
          },
          [
            h("span", { class: "nrc-profile-bell-badge", "aria-hidden": "true" }, [
              h(VIcon, { icon: this.pushBellIcon, size: 18 }),
            ]),
            h("span", { class: "nrc-profile-push-copy" }, copyChildren),
            h("span", { class: "nrc-profile-push-pill" }, [
              this.pushLoading
                ? h("span", { class: "nrc-profile-spinner", "aria-hidden": "true" })
                : this.pushPillText,
            ]),
          ]
        ),
      ]);
    },
    renderSignOutButton(inMenu = false) {
      if (!this.signOutHref) return null;
      const VBtn = resolveComponent("v-btn");
      return h(
        VBtn,
        {
          type: "button",
          variant: inMenu ? "text" : "tonal",
          size: "small",
          block: inMenu,
          rounded: "lg",
          prependIcon: "mdi-logout",
          disabled: this.signingOut,
          loading: this.signingOut,
          class: "nrc-profile-signout",
          onClick: (e) => this.onSignOutClick(e),
        },
        () => this.tw("account.buttons.signOut")
      );
    },
  },
  render() {
    if (this.state?.visible === false) {
      return null;
    }

    if (this.props.placement === "appbar") {
      if (!this.teleportReady) {
        return null;
      }
      const VMenu = resolveComponent("v-menu");
      const VBtn = resolveComponent("v-btn");
      const VCard = resolveComponent("v-card");

      const menuChildren = [
        h("div", { class: "nrc-profile-header" }, [
          this.renderAvatar(44),
          h("div", { class: "nrc-profile-text" }, this.loading ? [] : this.renderIdentityDetails()),
        ]),
      ];
      if (!this.loading) {
        const pushEl = this.renderPushSwitch();
        if (pushEl) {
          menuChildren.push(h("div", { class: "nrc-profile-divider" }));
          menuChildren.push(h("div", { class: "nrc-profile-actions" }, [pushEl]));
        }
        const signOutEl = this.renderSignOutButton(true);
        if (signOutEl) {
          menuChildren.push(h("div", { class: "nrc-profile-divider" }));
          menuChildren.push(h("div", { class: "nrc-profile-signout-row" }, [signOutEl]));
        }
      }

      const menu = h(
        VMenu,
        {
          location: "bottom end",
          offset: 8,
          closeOnContentClick: false,
          "onUpdate:modelValue": (open) => {
            if (open) void this.ensurePushReadyForMenu();
          },
        },
        {
          activator: ({ props: act }) =>
            h(
              VBtn,
              {
                ...act,
                icon: true,
                variant: "text",
                "aria-label": this.tw("account.triggerAria", { name: this.displayName }),
                class: "nrc-profile-trigger",
              },
              () => this.renderAvatar(32)
            ),
          default: () =>
            h(
              VCard,
              {
                width: 280,
                rounded: "lg",
                elevation: 6,
                class: "nrc-profile-menu nrc-profile-menu-card",
              },
              () => h("div", { class: "nrc-profile nrc-profile--menu" }, menuChildren)
            ),
        }
      );

      return h(Teleport, { to: "#app-bar-actions" }, [menu]);
    }

    const groupChildren = [
      h("div", { class: "nrc-profile-header" }, [
        this.renderAvatar(40),
        h("div", { class: "nrc-profile-text" }, this.loading ? [] : this.renderIdentityDetails()),
      ]),
    ];
    if (!this.loading) {
      const pushEl = this.renderPushSwitch();
      if (pushEl) groupChildren.push(pushEl);
      const signOutEl = this.renderSignOutButton(false);
      if (signOutEl) groupChildren.push(signOutEl);
    }

    return h("div", { class: "nrc-profile nrc-profile--group" }, groupChildren);
  },
};
