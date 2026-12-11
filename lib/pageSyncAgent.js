"use strict";

const { version: PLUGIN_VERSION = "1.1.0" } = require("../package.json");
const DEFAULT_SYNC_TIMEOUT_MS = 15 * 1000;

function createTimeoutSignal(timeoutMs = DEFAULT_SYNC_TIMEOUT_MS) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

function compareStrings(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Discover all FlowFuse Dashboard 2.0 `ui-page` configuration nodes deployed in Node-RED.
 * @param {{ nodes?: { eachNode?: Function } }} RED
 * @returns {Array<{ id: string, name: string, path: string, icon: string }>}
 */
function discoverDashboardPages(RED) {
  const pages = [];
  if (!RED?.nodes?.eachNode) return pages;

  try {
    RED.nodes.eachNode((node) => {
      if (node && node.type === "ui-page") {
        pages.push({
          id: node.id,
          name: node.name || "Untitled Page",
          path: node.path || "/",
          icon: node.icon || "mdi-view-dashboard",
        });
      }
    });
  } catch {
    // RED.nodes.eachNode throws during early plugin load before activeFlowConfig is initialized.
    return [];
  }

  pages.sort(
    (a, b) =>
      compareStrings(String(a.id || ""), String(b.id || "")) ||
      compareStrings(String(a.path || ""), String(b.path || "")) ||
      compareStrings(String(a.name || ""), String(b.name || "")) ||
      compareStrings(String(a.icon || ""), String(b.icon || ""))
  );

  return pages;
}

/**
 * Detect the installed `@flowfuse/node-red-dashboard` version if available.
 * @param {{ nodes?: { eachNode?: Function } }} RED
 * @returns {string}
 */
function detectDashboardVersion(RED) {
  try {
    const pkg = require("@flowfuse/node-red-dashboard/package.json");
    if (pkg && pkg.version) return pkg.version;
  } catch {
    // Fallback when D2 is not installed in the same package scope
  }
  const pages = discoverDashboardPages(RED);
  return pages.length > 0 ? "detected" : "not-installed";
}

/**
 * Detect and normalize Node-RED's configured `httpAdminRoot` (Editor path).
 * Returns `"/"` by default, a normalized path such as `"/admin"` when customized,
 * or `undefined` when the Editor is explicitly disabled (`httpAdminRoot: false`).
 *
 * @param {{ settings?: { httpAdminRoot?: string | false } }} RED
 * @returns {string | undefined}
 */
function detectEditorPath(RED) {
  const raw = RED?.settings?.httpAdminRoot;
  if (raw === false) return undefined;
  if (typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "/") return "/";
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const normalized = withLeading.replace(/\/+$/, "");
  return normalized || "/";
}

const RENDER_WAKE_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.onrender\.com$/;

/**
 * Detect Render's automatically injected `RENDER_EXTERNAL_URL` when running in a Render
 * web service. Strictly requires HTTPS + single-label `*.onrender.com` without credentials.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {string | null}
 */
function detectRenderWakeUrl(env = process.env) {
  const raw = env?.RENDER_EXTERNAL_URL;
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password || parsed.port) return null;
    if (!RENDER_WAKE_HOST_RE.test(parsed.hostname.toLowerCase())) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Sync discovered `ui-page` nodes and instance telemetry with the NR Connect portal API.
 *
 * @param {object} RED
 * @param {{ tunnelId: string, apiUrl: string, rawToken: string }} pluginConfig
 * @param {object} [extraTelemetry]
 * @param {Function} [fetchImpl]
 * @returns {Promise<{ ok: boolean, pagesCount: number, response?: object }>}
 */
async function syncWithPortal(RED, pluginConfig, extraTelemetry = {}, fetchImpl = globalThis.fetch) {
  if (!pluginConfig || !pluginConfig.apiUrl || !pluginConfig.rawToken) {
    return { ok: false, pagesCount: 0 };
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch API is unavailable for portal sync");
  }

  const pages = discoverDashboardPages(RED);
  const editorPath =
    typeof extraTelemetry.editorPath === "string"
      ? extraTelemetry.editorPath
      : detectEditorPath(RED);
  const renderWakeUrl =
    typeof extraTelemetry.renderWakeUrl === "string"
      ? extraTelemetry.renderWakeUrl
      : detectRenderWakeUrl();
  const endpoint = `${pluginConfig.apiUrl.replace(/\/+$/, "")}/api/agent/sync`;

  const body = {
    tunnelId: pluginConfig.tunnelId,
    nrVersion: typeof RED.version === "function" ? RED.version() : "unknown",
    d2Version: extraTelemetry.d2Version || detectDashboardVersion(RED),
    platform: `${process.platform}-${process.arch}`,
    daemonState: extraTelemetry.daemonState || "connected",
    pluginVersion: extraTelemetry.pluginVersion || PLUGIN_VERSION,
    ...(editorPath ? { editorPath } : {}),
    ...(renderWakeUrl ? { renderWakeUrl } : {}),
    ...(extraTelemetry.connectorVersion
      ? { connectorVersion: extraTelemetry.connectorVersion }
      : {}),
    ...(extraTelemetry.connectorSource
      ? { connectorSource: extraTelemetry.connectorSource }
      : {}),
    ...(extraTelemetry.reason ? { reason: extraTelemetry.reason } : {}),
    pages,
  };

  const signal = createTimeoutSignal(extraTelemetry.timeoutMs || DEFAULT_SYNC_TIMEOUT_MS);
  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${pluginConfig.rawToken}`,
    },
    ...(signal ? { signal } : {}),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const err = new Error(`Portal sync returned HTTP ${res.status}: ${errText}`);
    err.status = res.status;
    throw err;
  }

  const response = await res.json().catch(() => ({}));
  return { ok: true, pagesCount: pages.length, response };
}

module.exports = {
  discoverDashboardPages,
  detectDashboardVersion,
  detectEditorPath,
  detectRenderWakeUrl,
  syncWithPortal,
};
