"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {
  fetchPushClientConfig,
  fetchPushServiceWorkerFallback,
  registerDeviceToken,
} = require("./pushAgent");
const {
  filterDashboardSetupPayload,
  hasWorkerHeaders,
  isDashboardItemAllowed,
} = require("./dashboardRbac");
const {
  getRequestHeader,
  normalizeBaseUrl,
  stripQueryAndHash,
} = require("./httpUtils");

const MAX_REPLAY_DRIFT_MS = 120000; // 2 minutes past
const MAX_FUTURE_DRIFT_MS = 30000; // 30 seconds future skew
const MAX_FCM_BODY_BYTES = 16384;
const COMMS_SOCKET_MAX_LIFETIME_MS = 30 * 60 * 1000;

function isEnvRequireSecureAccess(env = process.env) {
  return String(env?.NR_CONNECT_REQUIRE_SECURE_ACCESS || "").trim() === "true";
}

function hasCloudflareProxyHeaders(req) {
  if (!req || !req.headers) return false;
  return Boolean(
    getRequestHeader(req, "cf-connecting-ip") ||
      getRequestHeader(req, "cf-ray") ||
      getRequestHeader(req, "cf-visitor")
  );
}

function getFullRequestPathname(req) {
  return stripQueryAndHash(req?.originalUrl || req?.url || req?.path || "");
}

/**
 * Verify X-NR-Connect-* HMAC-SHA256 headers injected by the Cloudflare Edge Worker.
 * Uses constant-time comparison, enforces bounded clock skew, and binds
 * tunnelId, HTTP method, and request pathname.
 *
 * @param {{ method?: string, originalUrl?: string, url?: string, path?: string, headers?: Record<string, string | string[] | undefined> }} req
 * @param {{ sharedSecret?: string, tunnelId?: string } | null | undefined} config
 * @param {number} [nowMs]
 * @returns {{ user: { userId: string, email: string, name?: string, role: string }, allowedPages: string[] } | null}
 */
function verifyWorkerHeaders(req, config, nowMs = Date.now()) {
  const sharedSecret =
    config && typeof config === "object" ? config.sharedSecret : null;
  const tunnelId =
    config && typeof config === "object" ? config.tunnelId : null;
  if (!req || !req.headers || !sharedSecret || !tunnelId) return null;

  const timestamp = getRequestHeader(req, "x-nr-connect-timestamp");
  const userJson = getRequestHeader(req, "x-nr-connect-user");
  const pagesJson = getRequestHeader(req, "x-nr-connect-allowed-pages");
  const signature = getRequestHeader(req, "x-nr-connect-signature");

  if (!timestamp || !userJson || !pagesJson || !signature) {
    return null;
  }

  const parsedTs = Number(timestamp);
  if (
    !Number.isFinite(parsedTs) ||
    nowMs - parsedTs > MAX_REPLAY_DRIFT_MS ||
    parsedTs - nowMs > MAX_FUTURE_DRIFT_MS
  ) {
    return null;
  }

  const method =
    typeof req.method === "string" && req.method ? req.method.toUpperCase() : "";
  const pathname = getFullRequestPathname(req);
  if (!method || !pathname) {
    return null;
  }

  const payload = `${timestamp}.${tunnelId}.${method}.${pathname}.${userJson}.${pagesJson}`;
  const expectedSigHex = crypto
    .createHmac("sha256", sharedSecret)
    .update(payload)
    .digest("hex");

  const sigBuf = Buffer.from(String(signature).trim().toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expectedSigHex, "utf8");

  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const user = JSON.parse(userJson);
    const allowedPages = JSON.parse(pagesJson);
    if (!user || typeof user !== "object" || !Array.isArray(allowedPages)) {
      return null;
    }
    return { user, allowedPages };
  } catch {
    return null;
  }
}

function hasReverseProxyHeaders(req) {
  if (!req || !req.headers) return false;
  return Boolean(
    getRequestHeader(req, "x-forwarded-for") ||
      getRequestHeader(req, "forwarded") ||
      getRequestHeader(req, "x-real-ip")
  );
}

/**
 * Determine whether a Require secure access request should bypass via loopback IP
 * or the presence of `~/.node-red/.nr-connect-unlock`.
 *
 * @param {{ ip?: string, socket?: { remoteAddress?: string }, connection?: { remoteAddress?: string } }} req
 * @param {string} [userDir]
 * @returns {boolean}
 */
function isLocalEscapeHatchActive(req, userDir) {
  if (hasCloudflareProxyHeaders(req)) {
    return false;
  }

  if (isLoopbackRequest(req) && !hasReverseProxyHeaders(req)) {
    return true;
  }

  if (userDir) {
    try {
      if (fs.existsSync(path.join(userDir, ".nr-connect-unlock"))) {
        return true;
      }
    } catch {
      // Ignore filesystem check errors
    }
  }

  return false;
}

function getNormalizedRequestPath(req) {
  return stripQueryAndHash(String(req?.path || req?.url || req?.originalUrl || ""));
}

function normalizePathnameForMatch(rawPath) {
  if (typeof rawPath !== "string" || !rawPath) return "";
  const base = stripQueryAndHash(rawPath);
  let decoded = base;
  try {
    decoded = decodeURIComponent(base);
  } catch {
    // Keep raw path when percent-encoding is malformed
  }
  const collapsed = decoded.replace(/\/+/g, "/").toLowerCase();
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, "") : collapsed;
}

function matchDebugStoreItemId(req) {
  const reqPath = getNormalizedRequestPath(req).replace(/\/+/g, "/").replace(/\/+$/, "");
  const match = reqPath.match(/\/_debug\/(?:datastore|statestore)\/([^/?#]+)$/i);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function isDashboardSetupRequest(req) {
  const urlPath = normalizePathnameForMatch(req?.path || "");
  const originalPath = normalizePathnameForMatch(req?.originalUrl || req?.url || "");
  return (
    urlPath === "/dashboard/_setup" ||
    urlPath === "/ui/_setup" ||
    originalPath === "/dashboard/_setup" ||
    originalPath === "/ui/_setup" ||
    originalPath.endsWith("/dashboard/_setup") ||
    originalPath.endsWith("/ui/_setup")
  );
}

function matchPushRoute(req) {
  const reqPath = normalizePathnameForMatch(getNormalizedRequestPath(req));
  if (/\/(dashboard|ui)\/_fcm\/config$/.test(reqPath)) return "config";
  if (/\/(dashboard|ui)\/_fcm\/register$/.test(reqPath)) return "register";
  if (/\/(dashboard|ui)\/nr-connect-push-sw\.js$/.test(reqPath)) return "sw";
  return null;
}

function matchProfileRoute(req) {
  return /\/(dashboard|ui)\/_nrc\/me$/.test(
    normalizePathnameForMatch(getNormalizedRequestPath(req))
  );
}

function sanitizeProfilePhotoUrl(raw) {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || v.length > 2048) return null;
  try {
    return new URL(v).protocol === "https:" ? v : null;
  } catch {
    return null;
  }
}

function getDevLoopbackEmail(req) {
  if (
    process.env.NODE_ENV === "production" ||
    !isLoopbackRequest(req) ||
    hasCloudflareProxyHeaders(req) ||
    !process.env.NR_CONNECT_DEV_USER_EMAIL
  ) {
    return null;
  }
  const email = process.env.NR_CONNECT_DEV_USER_EMAIL.trim().toLowerCase();
  return email || null;
}

function handleProfileEndpoint(req, res, config) {
  const method = String(req?.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }
  res.setHeader?.("Cache-Control", "no-store");

  const verifiedUser =
    req.nrConnectUser && typeof req.nrConnectUser === "object" ? req.nrConnectUser : null;
  if (verifiedUser?.email) {
    const apiUrl = normalizeBaseUrl(config?.apiUrl);
    return sendJson(res, 200, {
      user: {
        name: String(verifiedUser.name || verifiedUser.email.split("@")[0]),
        email: String(verifiedUser.email),
        role: String(verifiedUser.role || "viewer"),
        photoUrl: sanitizeProfilePhotoUrl(verifiedUser.photoUrl),
      },
      local: false,
      signOutBaseUrl: apiUrl ? `${apiUrl}/signout` : null,
    });
  }

  const devEmail = getDevLoopbackEmail(req);
  if (devEmail) {
    return sendJson(res, 200, {
      user: {
        name: devEmail.split("@")[0],
        email: devEmail,
        role: "admin",
        photoUrl: null,
      },
      local: true,
      signOutBaseUrl: null,
    });
  }

  return sendJson(res, 200, { user: null, local: true, signOutBaseUrl: null });
}

function isLoopbackRequest(req) {
  const remoteAddr =
    req?.socket?.remoteAddress || req?.connection?.remoteAddress || req?.ip || "";
  return (
    remoteAddr === "127.0.0.1" ||
    remoteAddr === "::1" ||
    remoteAddr === "::ffff:127.0.0.1"
  );
}

function readJsonBody(req, maxBytes = MAX_FCM_BODY_BYTES) {
  if (req && req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  if (typeof req?.body === "string") {
    try {
      return Promise.resolve(JSON.parse(req.body));
    } catch {
      const err = new Error("Invalid JSON body");
      err.status = 400;
      return Promise.reject(err);
    }
  }
  if (!req || typeof req.on !== "function") {
    return Promise.resolve({});
  }

  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    const chunks = [];
    let settled = false;

    req.on("data", (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        settled = true;
        const err = new Error("Request payload too large");
        err.status = 413;
        reject(err);
        return;
      }
      chunks.push(buf);
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error("Invalid JSON body");
        err.status = 400;
        reject(err);
      }
    });

    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function sendJson(res, status, data) {
  if (typeof res.status === "function" && typeof res.json === "function") {
    return res.status(status).json(data);
  }
  res.statusCode = status;
  res.setHeader?.("Content-Type", "application/json; charset=utf-8");
  res.end?.(JSON.stringify(data));
}

async function handlePushEndpoint(routeType, req, res, config, options) {
  const fetchImpl = options?.fetchImpl || globalThis.fetch;
  const method = String(req?.method || "GET").toUpperCase();

  if (routeType === "config") {
    if (method !== "GET" && method !== "HEAD") {
      return sendJson(res, 405, { error: "Method not allowed" });
    }
    try {
      const result = await fetchPushClientConfig(config, fetchImpl);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, err?.status || 502, {
        configured: false,
        error: "Failed to fetch push configuration",
      });
    }
  }

  if (routeType === "sw") {
    if (method !== "GET" && method !== "HEAD") {
      return sendJson(res, 405, { error: "Method not allowed" });
    }
    try {
      const script = await fetchPushServiceWorkerFallback(config, fetchImpl);
      res.statusCode = 200;
      res.setHeader?.("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader?.("Cache-Control", "no-cache, no-store, must-revalidate");
      if (typeof res.send === "function") {
        return res.send(method === "HEAD" ? "" : script);
      }
      return res.end?.(method === "HEAD" ? undefined : script);
    } catch {
      res.statusCode = 502;
      res.setHeader?.("Content-Type", "application/javascript; charset=utf-8");
      const msg = "// Failed to load service worker";
      return typeof res.send === "function" ? res.send(msg) : res.end?.(msg);
    }
  }

  if (routeType === "register") {
    if (method !== "POST" && method !== "DELETE") {
      return sendJson(res, 405, { error: "Method not allowed" });
    }

    if (!config || !config.rawToken || !config.apiUrl) {
      return sendJson(res, 503, {
        error: "NR Connect is not connected to the portal.",
      });
    }

    const devEmail = !req.nrConnectUser ? getDevLoopbackEmail(req) : null;
    const effectiveUser =
      req.nrConnectUser ||
      (devEmail ? { userId: devEmail, email: devEmail, role: "admin" } : null);

    if (!effectiveUser?.email) {
      return sendJson(res, 401, {
        error: "Verified Dashboard user identity required. Open via your NR Connect URL.",
      });
    }

    try {
      const body = await readJsonBody(req);
      const action = method === "DELETE" ? "unregister" : "register";
      const result = await registerDeviceToken(
        config,
        effectiveUser,
        {
          token: body?.token,
          userAgent: req.headers?.["user-agent"] || null,
        },
        action,
        fetchImpl
      );
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, err?.status || 500, {
        error: err?.message || "Push registration failed",
      });
    }
  }
}

function getHeaderValue(req, name) {
  const val = getRequestHeader(req, name);
  return typeof val === "string" ? val : "";
}

/**
 * Determine whether an incoming HTTP request is a browser page navigation
 * (safe to 302-redirect to the secure NR Connect URL) rather than an API/XHR/subresource call.
 *
 * @param {{ method?: string, headers?: Record<string, string | string[] | undefined> }} req
 * @returns {boolean}
 */
function isBrowserNavigationRequest(req) {
  const method = String(req?.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return false;
  }

  const xRequestedWith = getHeaderValue(req, "x-requested-with").trim().toLowerCase();
  if (xRequestedWith === "xmlhttprequest") {
    return false;
  }

  const secFetchMode = getHeaderValue(req, "sec-fetch-mode").trim().toLowerCase();
  if (secFetchMode) {
    return secFetchMode === "navigate";
  }

  const accept = getHeaderValue(req, "accept").toLowerCase();
  return accept.includes("text/html");
}

/**
 * Build a safe HTTPS redirect URL under the instance's NR Connect origin,
 * preserving the requested path and query string while preventing open redirects.
 *
 * @param {string | null | undefined} baseUrlRaw
 * @param {{ originalUrl?: string, url?: string }} req
 * @returns {string | null}
 */
function buildSecureRedirectUrl(baseUrlRaw, req) {
  if (typeof baseUrlRaw !== "string" || !baseUrlRaw.trim()) return null;
  let baseUrl;
  try {
    baseUrl = new URL(baseUrlRaw.trim());
  } catch {
    return null;
  }
  if (baseUrl.protocol !== "https:") {
    return null;
  }

  const rawTarget = req?.originalUrl || req?.url || "/";
  // Collapse leading slashes so protocol-relative paths like "//evil.com" cannot escape baseUrl.origin
  const safePath = "/" + String(rawTarget).replace(/^\/+/, "");
  try {
    const target = new URL(safePath, baseUrl.origin);
    if (target.origin !== baseUrl.origin) {
      return baseUrl.href;
    }
    return target.href;
  } catch {
    return baseUrl.href;
  }
}

function sendSecureRedirect(res, location) {
  res.setHeader?.("Cache-Control", "no-store");
  if (typeof res.redirect === "function") {
    return res.redirect(302, location);
  }
  res.statusCode = 302;
  res.setHeader?.("Location", location);
  res.end?.();
}

function parseHostHeaderHostname(rawHost) {
  if (typeof rawHost !== "string") return null;
  const trimmed = rawHost.trim();
  if (!trimmed || /[\s/@\\?#]/.test(trimmed)) return null;
  try {
    const hostname = new URL(`http://${trimmed}`).hostname.toLowerCase();
    return hostname || null;
  } catch {
    return null;
  }
}

function isDifferentHostFromSecureUrl(req, baseUrlRaw) {
  if (typeof baseUrlRaw !== "string" || !baseUrlRaw.trim()) return false;
  let targetHost = null;
  try {
    const parsed = new URL(baseUrlRaw.trim());
    if (parsed.protocol !== "https:" || !parsed.hostname) return false;
    targetHost = parsed.hostname.toLowerCase();
  } catch {
    return false;
  }

  const incomingHost = parseHostHeaderHostname(getHeaderValue(req, "host"));
  if (!incomingHost) return false;
  return incomingHost !== targetHost;
}

function verifyOrRejectWorkerRequest(req, res, config, logger, forbiddenDirectMessage) {
  const verified = verifyWorkerHeaders(req, config);
  if (verified) {
    req.nrConnectUser = verified.user;
    req.nrConnectAllowedPages = verified.allowedPages;
    return { allowed: true, verified };
  }

  if (hasWorkerHeaders(req)) {
    logger?.warn?.("[NR Connect] Rejected request with invalid, expired, or missing worker signature");
    res.status(403).json({
      error: "Forbidden: Invalid or expired NR Connect signature.",
    });
    return { allowed: false, verified: null };
  }

  if (hasCloudflareProxyHeaders(req)) {
    if (
      config.requireSecureAccess &&
      isBrowserNavigationRequest(req) &&
      isDifferentHostFromSecureUrl(req, config.url)
    ) {
      const redirectUrl = buildSecureRedirectUrl(config.url, req);
      if (redirectUrl) {
        sendSecureRedirect(res, redirectUrl);
        return { allowed: false, verified: null };
      }
    }
    logger?.warn?.("[NR Connect] Rejected request with invalid, expired, or missing worker signature");
    res.status(403).json({
      error: "Forbidden: Invalid or expired NR Connect signature.",
    });
    return { allowed: false, verified: null };
  }

  if (config.requireSecureAccess && !isLocalEscapeHatchActive(req, config.userDir)) {
    if (isBrowserNavigationRequest(req)) {
      const redirectUrl = buildSecureRedirectUrl(config.url, req);
      if (redirectUrl) {
        sendSecureRedirect(res, redirectUrl);
        return { allowed: false, verified: null };
      }
    }
    res.status(403).json({ error: forbiddenDirectMessage });
    return { allowed: false, verified: null };
  }

  return { allowed: true, verified: null };
}

/**
 * Build the Express middleware that verifies Edge Worker signatures, exposes Dashboard
 * FCM helper endpoints ahead of Dashboard 2.0's catch-all, and guards debug/_setup routes.
 *
 * @param {() => ({ sharedSecret?: string, requireSecureAccess?: boolean, userDir?: string, apiUrl?: string, rawToken?: string, tunnelId?: string } | null)} getPluginConfig
 * @param {{ warn?: Function }} [logger]
 * @param {{ fetchImpl?: Function, RED?: object }} [options]
 */
function createNrConnectMiddleware(getPluginConfig, logger = console, options = {}) {
  return function nrConnectInterceptor(req, res, next) {
    const config = typeof getPluginConfig === "function" ? getPluginConfig() : null;
    const pushRoute = matchPushRoute(req);
    const profileRoute = matchProfileRoute(req);

    if (!config || !config.sharedSecret || !config.tunnelId) {
      if (
        isEnvRequireSecureAccess(options?.env) &&
        !isLocalEscapeHatchActive(req, options?.RED?.settings?.userDir)
      ) {
        res.status(503).json({
          error:
            "Service unavailable: NR Connect secure access is required but connector is not configured.",
        });
        return;
      }
      if (pushRoute) {
        void handlePushEndpoint(pushRoute, req, res, config, options);
        return;
      }
      if (profileRoute) {
        handleProfileEndpoint(req, res, config);
        return;
      }
      return next();
    }

    const authResult = verifyOrRejectWorkerRequest(
      req,
      res,
      config,
      logger,
      "Forbidden: Direct access disabled. Connect through NR Connect."
    );
    if (!authResult.allowed) {
      return;
    }

    const verified = authResult.verified;

    if (verified && verified.user?.role !== "admin") {
      const role = verified.user?.role;
      const reqPath = normalizePathnameForMatch(getFullRequestPathname(req));
      const blocked =
        role === "webhook"
          ? isAdminEditorPath(req, options?.RED) || isDashboardOrUiPath(reqPath)
          : !isNonAdminAllowedNodePath(req);
      if (blocked) {
        res.status(403).json({
          error: "Forbidden: Admin privileges required.",
        });
        return;
      }
    }

    if (pushRoute) {
      void handlePushEndpoint(pushRoute, req, res, config, options);
      return;
    }

    if (profileRoute) {
      handleProfileEndpoint(req, res, config);
      return;
    }

    if (verified && !verified.allowedPages.includes("*")) {
      const debugItemId = matchDebugStoreItemId(req);
      if (
        debugItemId &&
        !isDashboardItemAllowed(options?.RED, debugItemId, verified.allowedPages)
      ) {
        res.status(403).json({
          error: "Forbidden: Access to this dashboard item is restricted.",
        });
        return;
      }
    }

    if (
      verified &&
      isDashboardSetupRequest(req) &&
      !verified.allowedPages.includes("*")
    ) {
      const originalSend = res.send.bind(res);
      const originalJson = res.json ? res.json.bind(res) : null;
      let filteredOnce = false;

      const transformBody = (body) => {
        if (filteredOnce) return body;
        filteredOnce = true;
        const parsed = typeof body === "string" ? JSON.parse(body) : body;
        const filtered = filterDashboardSetupPayload(parsed, verified.allowedPages);
        return typeof body === "string" ? JSON.stringify(filtered) : filtered;
      };

      if (originalJson) {
        res.json = function (body) {
          try {
            return originalJson(transformBody(body));
          } catch (err) {
            logger.warn?.(`[NR Connect] Failed to filter _setup JSON: ${err.message}`);
            res.statusCode = 500;
            return originalJson({ error: "Failed to filter dashboard configuration." });
          }
        };
      }

      res.send = function (body) {
        try {
          const transformed = transformBody(body);
          return originalSend(
            typeof transformed === "object" ? JSON.stringify(transformed) : transformed
          );
        } catch (err) {
          logger.warn?.(`[NR Connect] Failed to filter _setup payload: ${err.message}`);
          res.statusCode = 500;
          return originalSend(JSON.stringify({ error: "Failed to filter dashboard configuration." }));
        }
      };
    }

    next();
  };
}

function getExpressStack(app) {
  if (!app) return null;
  if (app._router && Array.isArray(app._router.stack)) {
    return app._router.stack;
  }
  try {
    if (app.router && Array.isArray(app.router.stack)) {
      return app.router.stack;
    }
  } catch {
    // Express 4 throws "'app.router' is deprecated!" when accessed before initialization
  }
  return null;
}

function findPrependIndex(stack) {
  let idx = 0;
  while (
    idx < stack.length &&
    stack[idx] &&
    (stack[idx].name === "query" || stack[idx].name === "expressInit")
  ) {
    idx += 1;
  }
  return idx;
}

function prependExpressLayer(app, layerName, middleware) {
  if (!app) return;

  const existingStack = getExpressStack(app);
  if (existingStack && existingStack.some((layer) => layer && layer.name === layerName)) {
    return;
  }

  if (typeof app.use === "function") {
    // Let Express construct a real Layer instance (works for both Express 4 and Express 5),
    // then move that newly added layer ahead of all user/Node-RED routes.
    const beforeStack = getExpressStack(app);
    const beforeLen = beforeStack ? beforeStack.length : 0;
    app.use(middleware);
    const afterStack = getExpressStack(app);
    if (afterStack && afterStack.length > beforeLen) {
      const addedLayer = afterStack.pop();
      if (addedLayer) {
        if (!addedLayer.name && layerName) {
          try {
            addedLayer.name = layerName;
          } catch {
            // Ignore if Layer.name is non-writable
          }
        }
        afterStack.splice(findPrependIndex(afterStack), 0, addedLayer);
      }
    }
    return;
  }

  // Fallback for lightweight mock apps in unit tests that only expose _router/router.stack
  if (existingStack) {
    existingStack.splice(findPrependIndex(existingStack), 0, {
      name: layerName,
      keys: [],
      regexp: /^\/?(?=\/|$)/i,
      handle: middleware,
    });
  }
}

/**
 * Guard RED.httpAdmin (Node-RED Flow Editor & Admin APIs) when Require secure access is active.
 *
 * @param {object} RED
 * @param {Function} getPluginConfig
 */
const ADMIN_PROTECTED_PREFIXES = [
  "/admin",
  "/auth",
  "/comms",
  "/context",
  "/credentials",
  "/debug",
  "/diagnostics",
  "/flow",
  "/flows",
  "/icons",
  "/inject",
  "/library",
  "/locales",
  "/nodes",
  "/nr-connect",
  "/plugins",
  "/projects",
  "/red",
  "/settings",
  "/theme",
  "/tours",
  "/users",
  "/vendor",
];

function getConfiguredAdminPrefix(RED) {
  const raw = RED?.settings?.httpAdminRoot;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === "/") return null;
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  let end = withLeading.length;
  while (end > 0 && withLeading.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  const normalized = withLeading.slice(0, end);
  return normalized || null;
}

const DASHBOARD_ADMIN_PREFIXES = [
  "/dashboard/api",
  "/dashboard/chart",
  "/ui/api",
  "/ui/chart",
];

function isDashboardAdminRoute(normalizedPath) {
  if (!normalizedPath) return false;
  return DASHBOARD_ADMIN_PREFIXES.some(
    (prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`)
  );
}

function isAdminEditorPath(req, RED) {
  const reqPath = normalizePathnameForMatch(getFullRequestPathname(req));
  if (!reqPath || reqPath === "/") return true;
  if (isDashboardAdminRoute(reqPath)) return true;
  const customAdminPrefix = getConfiguredAdminPrefix(RED);
  if (
    customAdminPrefix &&
    (reqPath === customAdminPrefix || reqPath.startsWith(`${customAdminPrefix}/`))
  ) {
    return true;
  }
  return ADMIN_PROTECTED_PREFIXES.some(
    (prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`)
  );
}

function isDashboardOrUiPath(normalizedPath) {
  if (!normalizedPath) return false;
  return (
    normalizedPath === "/dashboard" ||
    normalizedPath.startsWith("/dashboard/") ||
    normalizedPath === "/ui" ||
    normalizedPath.startsWith("/ui/")
  );
}

function isNonAdminAllowedNodePath(req) {
  const reqPath = normalizePathnameForMatch(getFullRequestPathname(req));
  if (isDashboardAdminRoute(reqPath)) {
    return false;
  }
  const method = String(req?.method || "GET").toUpperCase();
  if (reqPath === "/resources" || reqPath.startsWith("/resources/")) {
    return method === "GET" || method === "HEAD";
  }
  return isDashboardOrUiPath(reqPath);
}

function installAdminInterceptor(RED, getPluginConfig, options = {}) {
  const httpAdmin = RED?.httpAdmin;
  if (!httpAdmin) return;

  const nrConnectAdminInterceptor = function nrConnectAdminInterceptor(req, res, next) {
    const config = typeof getPluginConfig === "function" ? getPluginConfig() : null;
    if (!config || !config.sharedSecret || !config.tunnelId) {
      if (
        isEnvRequireSecureAccess(options?.env) &&
        !isLocalEscapeHatchActive(req, RED?.settings?.userDir)
      ) {
        res.status(503).json({
          error:
            "Service unavailable: NR Connect secure access is required but connector is not configured.",
        });
        return;
      }
      return next();
    }

    const authResult = verifyOrRejectWorkerRequest(
      req,
      res,
      config,
      RED?.log,
      "Forbidden: Direct access to Editor disabled. Connect through NR Connect."
    );
    if (!authResult.allowed) {
      return;
    }

    if (authResult.verified && authResult.verified.user?.role !== "admin") {
      const role = authResult.verified.user?.role;
      const reqPath = normalizePathnameForMatch(getFullRequestPathname(req));
      const blocked =
        role === "webhook"
          ? isAdminEditorPath(req, RED) || isDashboardOrUiPath(reqPath)
          : !isNonAdminAllowedNodePath(req);
      if (blocked) {
        res.status(403).json({
          error: "Forbidden: Admin privileges required for Editor.",
        });
        return;
      }
    }

    next();
  };

  // In Node-RED, plugins receive runtime.httpAdmin, which is mounted inside api.httpAdmin
  // *after* editorApp (GET /, vendor.js, red.min.js) and adminApiApp (/flows, /nodes, /settings).
  // Prepending on httpAdmin.parent (api.httpAdmin) ensures the interceptor runs ahead of the
  // entire Editor & Admin API stack without attaching to the shared outer server app.
  const targetAdminApp =
    httpAdmin.parent && httpAdmin.parent !== RED?.httpNode?.parent
      ? httpAdmin.parent
      : httpAdmin;

  prependExpressLayer(targetAdminApp, "nrConnectAdminInterceptor", nrConnectAdminInterceptor);
}

function rejectUpgradeSocket(socket, reason) {
  if (socket && typeof socket.write === "function") {
    socket.write(
      `HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n${reason}\r\n`
    );
  }
  if (socket && typeof socket.destroy === "function") {
    socket.destroy();
  }
}

/**
 * Guard RED.server HTTP WebSocket upgrades (/comms and Dashboard 2.0 Socket.IO)
 * when Require secure access is active.
 *
 * @param {object} RED
 * @param {Function} getPluginConfig
 */
function installUpgradeInterceptor(RED, getPluginConfig, options = {}) {
  const server = RED?.server;
  if (!server || typeof server.on !== "function" || server.__nrConnectUpgradeInterceptorInstalled) {
    return;
  }

  server.__nrConnectUpgradeInterceptorInstalled = true;
  const onUpgrade = (req, socket) => {
    const config = typeof getPluginConfig === "function" ? getPluginConfig() : null;
    if (!config || !config.sharedSecret || !config.tunnelId) {
      if (
        isEnvRequireSecureAccess(options?.env) &&
        !isLocalEscapeHatchActive(req, RED?.settings?.userDir)
      ) {
        rejectUpgradeSocket(
          socket,
          "Service unavailable: Direct WebSocket access disabled."
        );
      }
      return;
    }

    const verified = verifyWorkerHeaders(req, config);
    if (verified) {
      const upgradePath = normalizePathnameForMatch(getFullRequestPathname(req));
      const isCommsUpgrade =
        upgradePath === "/comms" || upgradePath.endsWith("/comms");
      if (isCommsUpgrade && verified.user?.role !== "admin") {
        rejectUpgradeSocket(socket, "Forbidden: Admin privileges required for Editor.");
        return;
      }
      req.nrConnectUser = verified.user;
      req.nrConnectAllowedPages = verified.allowedPages;

      if (isCommsUpgrade && socket && typeof socket.once === "function") {
        const expiryTimer = setTimeout(() => {
          if (typeof socket.destroy === "function") {
            socket.destroy();
          }
        }, COMMS_SOCKET_MAX_LIFETIME_MS);
        if (typeof expiryTimer.unref === "function") {
          expiryTimer.unref();
        }
        socket.once("close", () => {
          clearTimeout(expiryTimer);
        });
      }
    } else if (
      hasWorkerHeaders(req) ||
      hasCloudflareProxyHeaders(req) ||
      (config.requireSecureAccess && !isLocalEscapeHatchActive(req, config.userDir))
    ) {
      const reason = hasWorkerHeaders(req)
        ? "Forbidden: Invalid or expired NR Connect signature."
        : "Forbidden: Direct WebSocket access disabled.";
      rejectUpgradeSocket(socket, reason);
    }
  };
  if (typeof server.prependListener === "function") {
    server.prependListener("upgrade", onUpgrade);
  } else {
    server.on("upgrade", onUpgrade);
  }
}

/**
 * Prepend the NR Connect middleware to the front of RED.httpNode's Express router stack
 * so it runs ahead of FlowFuse Dashboard 2.0 routes without editing settings.js.
 * Also guards RED.httpAdmin and RED.server WebSocket upgrades.
 *
 * @param {object} RED
 * @param {Function} getPluginConfig
 */
function installExpressInterceptor(RED, getPluginConfig) {
  const httpNode = RED?.httpNode;
  if (httpNode) {
    const middleware = createNrConnectMiddleware(getPluginConfig, RED.log, { RED });
    prependExpressLayer(httpNode, "nrConnectInterceptor", middleware);
  }

  installAdminInterceptor(RED, getPluginConfig);
  installUpgradeInterceptor(RED, getPluginConfig);
}

module.exports = {
  MAX_REPLAY_DRIFT_MS,
  verifyWorkerHeaders,
  hasWorkerHeaders,
  isLocalEscapeHatchActive,
  isBrowserNavigationRequest,
  buildSecureRedirectUrl,
  filterDashboardSetupPayload,
  matchProfileRoute,
  handleProfileEndpoint,
  createNrConnectMiddleware,
  installAdminInterceptor,
  installUpgradeInterceptor,
  installExpressInterceptor,
};
