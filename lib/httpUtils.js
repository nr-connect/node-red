"use strict";

/**
 * Create an `AbortSignal` that aborts after `timeoutMs` milliseconds when supported.
 *
 * @param {number} [timeoutMs]
 * @returns {AbortSignal | undefined}
 */
function createTimeoutSignal(timeoutMs) {
  if (
    typeof timeoutMs === "number" &&
    Number.isFinite(timeoutMs) &&
    timeoutMs > 0 &&
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
  ) {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

/**
 * Read an HTTP header value case-insensitively, unwrapping multi-value arrays
 * to their first entry.
 *
 * @param {{ headers?: Record<string, string | string[] | undefined> } | null | undefined} req
 * @param {string} name
 * @returns {string | undefined}
 */
function getRequestHeader(req, name) {
  if (!req || !req.headers || typeof name !== "string") return undefined;
  const val = req.headers[name] ?? req.headers[name.toLowerCase()];
  return Array.isArray(val) ? val[0] : val;
}

/**
 * Strip query string and fragment identifier from a URL or request path.
 *
 * @param {unknown} raw
 * @returns {string}
 */
function stripQueryAndHash(raw) {
  if (typeof raw !== "string" || !raw) return "";
  return raw.split("#")[0].split("?")[0];
}

/**
 * Trim whitespace and trailing slashes from a base URL string.
 *
 * @param {unknown} rawUrl
 * @returns {string}
 */
function normalizeBaseUrl(rawUrl) {
  return String(rawUrl || "").trim().replace(/\/+$/, "");
}

module.exports = {
  createTimeoutSignal,
  getRequestHeader,
  stripQueryAndHash,
  normalizeBaseUrl,
};
