"use strict";

const crypto = require("crypto");
const { version: PACKAGE_VERSION = "1.0.6" } = require("../package.json");
const { verifyWorkerHeaders } = require("./expressInterceptor");

const STATUS_PATH = "/_nrc/status";
const PROTOCOL_VERSION = 1;
const MAX_HEALTH_PATH_LEN = 128;

/**
 * Normalize an opt-in health check path (e.g. `NR_CONNECT_HEALTH_PATH=/healthz`).
 * Rejects root `/`, `/_nrc/status`, traversal segments, query/hash characters, and whitespace.
 *
 * @param {unknown} rawPath
 * @returns {string | null}
 */
function normalizeHealthPath(rawPath) {
  if (typeof rawPath !== "string") return null;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > MAX_HEALTH_PATH_LEN) return null;
  if (!trimmed.startsWith("/")) return null;
  if (/[\s?#\\]/.test(trimmed) || trimmed.includes("..")) return null;
  const normalized = trimmed.replace(/\/+$/, "");
  if (!normalized || normalized === "/" || normalized === STATUS_PATH) {
    return null;
  }
  return normalized;
}

function getHeader(req, name) {
  if (!req || !req.headers) return undefined;
  const val = req.headers[name] ?? req.headers[name.toLowerCase()];
  return Array.isArray(val) ? val[0] : val;
}

function getNormalizedPathname(req) {
  const raw = req?.url || req?.originalUrl || req?.path || "";
  if (typeof raw !== "string" || !raw) return "";
  const withoutHash = raw.split("#")[0];
  const withoutQuery = withoutHash.split("?")[0];
  return withoutQuery;
}

function sendJson(res, statusCode, payload, headOnly = false) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body, "utf8"),
  });
  res.end(headOnly ? undefined : body);
}

/**
 * Verify a Worker-signed GET /_nrc/status probe request.
 * Always fail-closed: requires V1 + V2 + purpose="status" + tunnelId-bound status signature,
 * regardless of requireSecureAccess and with NO loopback / unlock escape hatch.
 *
 * @param {object} req
 * @param {{ sharedSecret?: string, tunnelId?: string } | null} config
 * @param {number} [nowMs]
 * @returns {{ user: object, allowedPages: string[] } | null}
 */
function verifyStatusProbeRequest(req, config, nowMs = Date.now()) {
  if (!config || !config.sharedSecret || !config.tunnelId) {
    return null;
  }

  const method = typeof req?.method === "string" ? req.method.toUpperCase() : "";
  if (method !== "GET") {
    return null;
  }

  const pathname = getNormalizedPathname(req);
  if (pathname !== STATUS_PATH) {
    return null;
  }

  const signatureV2 = getHeader(req, "x-nr-connect-signature-v2");
  const purpose = getHeader(req, "x-nr-connect-purpose");
  const statusSignature = getHeader(req, "x-nr-connect-status-signature");
  const timestamp = getHeader(req, "x-nr-connect-timestamp");
  const userJson = getHeader(req, "x-nr-connect-user");

  if (!signatureV2 || purpose !== "status" || !statusSignature || !timestamp || !userJson) {
    return null;
  }

  const verified = verifyWorkerHeaders(req, config.sharedSecret, nowMs);
  if (!verified) {
    return null;
  }

  const expectedStatusSigHex = crypto
    .createHmac("sha256", config.sharedSecret)
    .update(`${timestamp}.GET.${STATUS_PATH}.status.${config.tunnelId}.${userJson}`)
    .digest("hex");

  const providedBuf = Buffer.from(String(statusSignature).trim().toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expectedStatusSigHex, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  return verified;
}

/**
 * Create a request handler for GET /_nrc/status.
 * Returns true if the request matched /_nrc/status and was handled, false otherwise.
 *
 * @param {{
 *   getPluginConfig: Function,
 *   getRuntimeStatus?: Function,
 *   runtimeSessionId?: string,
 *   pluginVersion?: string,
 *   nowMs?: Function,
 * }} options
 */
function createStatusRequestHandler(options) {
  const {
    getPluginConfig,
    getRuntimeStatus,
    runtimeSessionId = crypto.randomBytes(8).toString("hex"),
    pluginVersion = PACKAGE_VERSION,
    nowMs = () => Date.now(),
    env = process.env,
    healthPath = normalizeHealthPath(env?.NR_CONNECT_HEALTH_PATH),
  } = options || {};

  return function handleStatusRequest(req, res) {
    const pathname = getNormalizedPathname(req);
    if (healthPath && pathname === healthPath) {
      const method = typeof req?.method === "string" ? req.method.toUpperCase() : "";
      if (method !== "GET" && method !== "HEAD") {
        sendJson(res, 405, { ok: false, error: "method_not_allowed" });
        return true;
      }
      sendJson(res, 200, { ok: true }, method === "HEAD");
      return true;
    }

    if (pathname !== STATUS_PATH) {
      return false;
    }

    const method = typeof req?.method === "string" ? req.method.toUpperCase() : "";
    if (method !== "GET") {
      sendJson(res, 405, { ok: false, error: "method_not_allowed" });
      return true;
    }

    const config = typeof getPluginConfig === "function" ? getPluginConfig() : null;
    if (!config || !config.sharedSecret || !config.tunnelId) {
      sendJson(res, 503, { ok: false, error: "not_connected" });
      return true;
    }

    const verified = verifyStatusProbeRequest(req, config, nowMs());
    if (!verified) {
      sendJson(res, 403, { ok: false, error: "forbidden" });
      return true;
    }

    const status = typeof getRuntimeStatus === "function" ? getRuntimeStatus() : null;
    const daemonState =
      typeof status?.connector === "string" && status.connector
        ? status.connector
        : "connected";

    sendJson(res, 200, {
      ok: true,
      protocolVersion: PROTOCOL_VERSION,
      instanceId: config.tunnelId,
      runtimeSessionId,
      daemonState,
      pluginVersion,
      serverTimeIso: new Date(nowMs()).toISOString(),
    });
    return true;
  };
}

/**
 * Attach GET /_nrc/status directly on RED.server before Express/httpAdmin/httpNode routing
 * so it works regardless of custom httpAdminRoot or httpNodeRoot settings and never
 * triggers double-response errors on Node-RED's Express handlers.
 *
 * Returns an idempotent uninstall function for clean teardown in onremove().
 *
 * @param {object} RED
 * @param {{
 *   getPluginConfig: Function,
 *   getRuntimeStatus?: Function,
 *   runtimeSessionId?: string,
 *   pluginVersion?: string,
 *   nowMs?: Function,
 * }} options
 * @returns {Function} uninstall
 */
function installStatusEndpoint(RED, options) {
  const server = RED?.server;
  if (!server) {
    return () => { };
  }

  if (typeof server.__nrConnectUninstallStatusEndpoint === "function") {
    return server.__nrConnectUninstallStatusEndpoint;
  }

  const handleStatusRequest = createStatusRequestHandler(options);

  if (typeof server.emit === "function") {
    let active = true;
    const originalEmit = server.emit;
    const patchedEmit = function nrConnectStatusEmit(event, req, res, ...rest) {
      if (active && event === "request" && req && res && handleStatusRequest(req, res)) {
        return true;
      }
      return originalEmit.call(this, event, req, res, ...rest);
    };
    server.emit = patchedEmit;

    const uninstall = () => {
      active = false;
      if (server.emit === patchedEmit) {
        server.emit = originalEmit;
      }
      delete server.__nrConnectUninstallStatusEndpoint;
    };
    server.__nrConnectUninstallStatusEndpoint = uninstall;
    return uninstall;
  }

  if (typeof server.prependListener === "function") {
    const onRequest = (req, res) => {
      handleStatusRequest(req, res);
    };
    server.prependListener("request", onRequest);
    const uninstall = () => {
      if (typeof server.removeListener === "function") {
        server.removeListener("request", onRequest);
      }
      delete server.__nrConnectUninstallStatusEndpoint;
    };
    server.__nrConnectUninstallStatusEndpoint = uninstall;
    return uninstall;
  }

  return () => { };
}

module.exports = {
  STATUS_PATH,
  PROTOCOL_VERSION,
  normalizeHealthPath,
  verifyStatusProbeRequest,
  createStatusRequestHandler,
  installStatusEndpoint,
};
