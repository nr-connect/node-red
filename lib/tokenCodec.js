"use strict";

const TOKEN_PREFIX = "nrc_";

/**
 * Encode a composite tunnel provisioning payload into a single `nrc_...` token string.
 * @param {{ tunnelId: string, cfTunnelToken: string, sharedSecret: string, apiUrl: string }} payload
 * @returns {string}
 */
function encodeCompositeToken(payload) {
  if (!payload || typeof payload !== "object") {
    throw new TypeError("Composite token payload must be an object");
  }
  const { tunnelId, cfTunnelToken, sharedSecret, apiUrl } = payload;
  if (!tunnelId || !cfTunnelToken || !sharedSecret || !apiUrl) {
    throw new Error("Missing required fields for composite token (tunnelId, cfTunnelToken, sharedSecret, apiUrl)");
  }
  const normalized = {
    tunnelId: String(tunnelId),
    cfTunnelToken: String(cfTunnelToken),
    sharedSecret: String(sharedSecret),
    apiUrl: String(apiUrl).replace(/\/+$/, ""),
  };
  const encoded = Buffer.from(JSON.stringify(normalized), "utf8").toString("base64url");
  return `${TOKEN_PREFIX}${encoded}`;
}

/**
 * Decode and validate an `nrc_...` composite tunnel token.
 * Supports both Base64URL and standard Base64 payloads.
 * @param {string} rawToken
 * @returns {{ tunnelId: string, cfTunnelToken: string, sharedSecret: string, apiUrl: string, rawToken: string }}
 */
function decodeCompositeToken(rawToken) {
  if (typeof rawToken !== "string") {
    throw new Error("Tunnel token must be a string");
  }
  const trimmed = rawToken.trim();
  if (!trimmed.startsWith(TOKEN_PREFIX)) {
    throw new Error(`Invalid tunnel token format: expected '${TOKEN_PREFIX}' prefix`);
  }
  const encodedPart = trimmed.slice(TOKEN_PREFIX.length);
  if (!encodedPart) {
    throw new Error("Invalid tunnel token: empty payload");
  }

  // Normalize standard base64 or base64url into base64url for Node Buffer decoding
  const normalizedB64 = encodedPart.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  let parsed;
  try {
    const jsonStr = Buffer.from(normalizedB64, "base64url").toString("utf8");
    parsed = JSON.parse(jsonStr);
  } catch (err) {
    throw new Error(`Failed to decode tunnel token JSON: ${err.message}`);
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid tunnel token payload");
  }

  const requiredFields = ["tunnelId", "cfTunnelToken", "sharedSecret", "apiUrl"];
  for (const field of requiredFields) {
    if (typeof parsed[field] !== "string" || parsed[field].trim() === "") {
      throw new Error(`Invalid tunnel token: missing '${field}'`);
    }
  }

  const apiUrl = parsed.apiUrl.trim().replace(/\/+$/, "");
  let parsedApiUrl;
  try {
    parsedApiUrl = new URL(apiUrl);
  } catch {
    throw new Error("Invalid tunnel token: malformed 'apiUrl'");
  }
  const apiHost = parsedApiUrl.hostname.toLowerCase();
  const isLoopbackApi =
    apiHost === "localhost" || apiHost === "127.0.0.1" || apiHost === "::1" || apiHost === "[::1]";
  if (
    parsedApiUrl.protocol !== "https:" &&
    !(parsedApiUrl.protocol === "http:" && isLoopbackApi)
  ) {
    throw new Error("Invalid tunnel token: 'apiUrl' must use https");
  }

  return {
    tunnelId: parsed.tunnelId.trim(),
    cfTunnelToken: parsed.cfTunnelToken.trim(),
    sharedSecret: parsed.sharedSecret.trim(),
    apiUrl,
    rawToken: trimmed,
  };
}

module.exports = {
  TOKEN_PREFIX,
  encodeCompositeToken,
  decodeCompositeToken,
};
