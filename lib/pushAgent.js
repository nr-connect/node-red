"use strict";

const CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_FETCH_TIMEOUT_MS = 15 * 1000;

let activeConfigProvider = null;
const configChangeListeners = new Set();
const configCache = new Map();
const swCache = new Map();

function createTimeoutSignal(timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

function notifyActiveConfigChange() {
  const current = getActiveConfig();
  for (const listener of configChangeListeners) {
    try {
      listener(current);
    } catch {
      // Ignore listener errors so other subscribers still receive updates
    }
  }
}

function onActiveConfigChange(listener) {
  if (typeof listener !== "function") return () => {};
  configChangeListeners.add(listener);
  return () => {
    configChangeListeners.delete(listener);
  };
}

function setActiveConfigProvider(provider) {
  activeConfigProvider = typeof provider === "function" ? provider : null;
  notifyActiveConfigChange();
}

function getActiveConfig() {
  return activeConfigProvider ? activeConfigProvider() : null;
}

function clearPushConfigCache() {
  configCache.clear();
  swCache.clear();
}

function normalizeBaseUrl(apiUrl) {
  return String(apiUrl || "").trim().replace(/\/+$/, "");
}

/**
 * Fetch public Firebase Web Push config from the NR Connect portal (`GET /api/push/config`)
 * with a short in-memory cache per portal base URL.
 *
 * @param {{ apiUrl?: string } | null} config
 * @param {Function} [fetchImpl]
 * @param {number} [nowMs]
 */
async function fetchPushClientConfig(
  config,
  fetchImpl = globalThis.fetch,
  nowMs = Date.now()
) {
  const apiUrl = normalizeBaseUrl(config?.apiUrl);
  if (!apiUrl) {
    return { configured: false, reason: "not_connected", firebaseConfig: null, vapidKey: null };
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch API is unavailable for push config lookup");
  }

  const cached = configCache.get(apiUrl);
  if (cached && nowMs - cached.fetchedAt < CONFIG_CACHE_TTL_MS) {
    return cached.value;
  }

  const signal = createTimeoutSignal();
  const res = await fetchImpl(`${apiUrl}/api/push/config`, {
    method: "GET",
    headers: { Accept: "application/json" },
    ...(signal ? { signal } : {}),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const err = new Error(`Portal push config returned HTTP ${res.status}: ${errText}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const value = {
    configured: Boolean(data?.configured && data?.firebaseConfig && data?.vapidKey),
    firebaseConfig: data?.firebaseConfig || null,
    vapidKey: data?.vapidKey || null,
  };

  configCache.set(apiUrl, { fetchedAt: nowMs, value });
  return value;
}

/**
 * Fallback Service Worker loader when accessing Node-RED directly (e.g. localhost dev
 * without Cloudflare Edge Worker proxying `/api/push/sw.js`).
 */
async function fetchPushServiceWorkerFallback(
  config,
  fetchImpl = globalThis.fetch,
  nowMs = Date.now()
) {
  const apiUrl = normalizeBaseUrl(config?.apiUrl);
  if (!apiUrl || typeof fetchImpl !== "function") {
    return [
      "// NR Connect FCM Service Worker fallback (connect NR Connect to enable push).",
      "self.addEventListener('install', () => self.skipWaiting());",
      "self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));",
      "",
    ].join("\n");
  }

  const cached = swCache.get(apiUrl);
  if (cached && nowMs - cached.fetchedAt < CONFIG_CACHE_TTL_MS) {
    return cached.value;
  }

  const signal = createTimeoutSignal();
  const res = await fetchImpl(`${apiUrl}/api/push/sw.js`, {
    method: "GET",
    headers: { Accept: "application/javascript, */*" },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) {
    throw new Error(`Portal SW endpoint returned HTTP ${res.status}`);
  }
  const script = await res.text();
  swCache.set(apiUrl, { fetchedAt: nowMs, value: script });
  return script;
}

/**
 * Register or unregister a browser FCM token for the verified Dashboard user via `apps/portal`.
 */
async function registerDeviceToken(
  config,
  user,
  payload,
  action = "register",
  fetchImpl = globalThis.fetch
) {
  const apiUrl = normalizeBaseUrl(config?.apiUrl);
  if (!apiUrl || !config?.rawToken || !config?.tunnelId) {
    const err = new Error("NR Connect is not connected to the portal");
    err.status = 503;
    throw err;
  }
  if (!user?.email) {
    const err = new Error("Verified user identity is required");
    err.status = 401;
    throw err;
  }
  const token = typeof payload?.token === "string" ? payload.token.trim() : "";
  if (token.length < 10) {
    const err = new Error("Valid push registration is required");
    err.status = 400;
    throw err;
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch API is unavailable for push registration");
  }

  const method = action === "unregister" ? "DELETE" : "POST";
  const signal = createTimeoutSignal();
  const res = await fetchImpl(`${apiUrl}/api/agent/push/register`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.rawToken}`,
    },
    ...(signal ? { signal } : {}),
    body: JSON.stringify({
      tunnelId: config.tunnelId,
      token,
      email: user.email,
      uid: user.userId || user.uid || user.email,
      userAgent: typeof payload?.userAgent === "string" ? payload.userAgent.slice(0, 500) : null,
    }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body?.error || `Portal push registration returned HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  return body;
}

/**
 * Send an FCM push notification through `apps/portal` using the instance's `nrc_` token.
 */
async function sendPushNotification(config, notification, fetchImpl = globalThis.fetch) {
  const apiUrl = normalizeBaseUrl(config?.apiUrl);
  if (!apiUrl || !config?.rawToken || !config?.tunnelId) {
    const err = new Error("NR Connect is not connected to the portal");
    err.status = 503;
    throw err;
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch API is unavailable for push delivery");
  }

  const signal = createTimeoutSignal();
  const res = await fetchImpl(`${apiUrl}/api/agent/push/send`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.rawToken}`,
    },
    ...(signal ? { signal } : {}),
    body: JSON.stringify({
      ...notification,
      tunnelId: config.tunnelId,
    }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body?.error || `Portal push send returned HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  return body;
}

module.exports = {
  CONFIG_CACHE_TTL_MS,
  DEFAULT_FETCH_TIMEOUT_MS,
  setActiveConfigProvider,
  getActiveConfig,
  onActiveConfigChange,
  notifyActiveConfigChange,
  clearPushConfigCache,
  fetchPushClientConfig,
  fetchPushServiceWorkerFallback,
  registerDeviceToken,
  sendPushNotification,
};
