"use strict";

const fs = require("fs");
const path = require("path");
const { version: PACKAGE_VERSION = "0.0.0" } = require("../package.json");
const { decodeCompositeToken } = require("./tokenCodec");
const {
  PINNED_CONNECTOR_MANIFEST,
  compareVersions,
  ensureCloudflaredBinary,
  resolveConnectorBinaryInfo,
  updateCloudflaredBinary,
} = require("./binaryManager");
const { spawnCloudflared } = require("./tunnelDaemon");
const {
  discoverDashboardPages,
  syncWithPortal,
} = require("./pageSyncAgent");
const { notifyActiveConfigChange } = require("./pushAgent");
const {
  buildQrFilenameBase,
  renderStyledQrSvg,
  resolveInstanceQrUrl,
} = require("./qrCode");

const DEFAULT_SYNC_INTERVAL_MS = 900000;
const MIN_SYNC_INTERVAL_MS = 60000;
const MAX_SYNC_INTERVAL_MS = 3600000;
const DEFAULT_SYNC_JITTER_RATIO = 0.1;
const DEPLOY_DEBOUNCE_MS = 2000;
const HEARTBEAT_INTERVAL_MS = DEFAULT_SYNC_INTERVAL_MS;
const DEFAULT_CONNECT_START_GRACE_MS = 15000;
const DEFAULT_CONNECTOR_RETRY_BASE_MS = 15 * 60 * 1000;
const MAX_CONNECTOR_RETRY_BACKOFF_MS = 6 * 60 * 60 * 1000;
const MAX_DIAGNOSTIC_ERROR_LEN = 240;
const STATUS_TOPIC = "nr-connect/status";

const VALID_CONNECTOR_STATES = new Set([
  "not_connected",
  "preparing",
  "connecting",
  "connected",
  "reconnecting",
  "error",
  "stopped",
]);

const USER_ERRORS = {
  MISSING_CODE: "Paste your connection code before connecting.",
  INVALID_CODE: "That code isn't valid. Copy it again from NR Connect.",
  ENV_MANAGED:
    "This connection is managed by the server environment and cannot be changed here.",
  NOT_CONNECTED: "Not connected to NR Connect yet.",
  CONCURRENT_CHANGE: "Connection changed while verifying. Please try again.",
  CONNECT_FAILED: "Unable to save connection settings.",
  DISCONNECT_FAILED: "Unable to disconnect right now.",
  CHECKIN_FAILED: "Check-in failed. Please try again.",
  CONNECTOR_SYSTEM_MANAGED:
    "This connector is managed by the host or container image and cannot be updated here.",
  CONNECTOR_UPDATE_FAILED: "Unable to update the connector right now. Please try again.",
};

function sanitizeStringOrNull(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function sanitizeLogError(err) {
  const raw = typeof err?.message === "string" ? err.message : String(err || "unknown error");
  return raw
    .replace(/https?:\/\/github\.com\/cloudflare\/[^\s)]+/gi, "[connector-release]")
    .replace(/cloudflared(?:\.exe)?/gi, "connector")
    .replace(/cloudflare/gi, "remote")
    .replace(/\bcfTunnelToken\b|\bsharedSecret\b|\btunnelId\b/g, "[field]")
    .replace(/\bnrc_[A-Za-z0-9+/_=-]+/g, "[code]")
    .replace(/\btunnel\b/gi, "connection");
}

async function stopDaemonCleanly(daemon) {
  if (!daemon) return;
  if (typeof daemon.stopAndWait === "function") {
    await daemon.stopAndWait();
    return;
  }
  daemon.stop();
}

function buildUpdateSummary({
  pluginVersion,
  connectorVersion,
  connectorSource,
  advisories,
  connectorUpdateState,
}) {
  const pluginLatest = sanitizeStringOrNull(advisories?.plugin?.latest) || pluginVersion;
  const pluginMinimum = sanitizeStringOrNull(advisories?.plugin?.minimum) || pluginVersion;
  const pluginRequired = compareVersions(pluginVersion, pluginMinimum) === -1;
  const pluginAvailable = pluginRequired || compareVersions(pluginVersion, pluginLatest) === -1;

  const connectorLatest =
    sanitizeStringOrNull(advisories?.connector?.latest) ||
    PINNED_CONNECTOR_MANIFEST.version ||
    null;
  const connectorMinimum =
    sanitizeStringOrNull(advisories?.connector?.minimum) ||
    PINNED_CONNECTOR_MANIFEST.minVersion ||
    null;

  const connectorRequired = Boolean(
    connectorVersion &&
    connectorMinimum &&
    compareVersions(connectorVersion, connectorMinimum) === -1
  );
  const connectorAvailable =
    connectorRequired ||
    Boolean(
      connectorVersion &&
      connectorLatest &&
      compareVersions(connectorVersion, connectorLatest) === -1
    );

  return {
    plugin: {
      latest: pluginLatest,
      minimum: pluginMinimum,
      available: pluginAvailable,
      required: pluginRequired,
    },
    connector: {
      latest: connectorLatest,
      minimum: connectorMinimum,
      available: connectorAvailable,
      required: connectorRequired,
      canSelfUpdate: connectorSource === "managed",
      updating: connectorUpdateState.state === "updating",
      error: connectorUpdateState.error,
      ...(connectorUpdateState.errorCode
        ? { errorCode: connectorUpdateState.errorCode }
        : {}),
    },
  };
}

/**
 * Create the NR Connect runtime connection state machine.
 *
 * Manages persisted config (`.nr-connect.json`), env overrides, pre-save
 * verification check-ins, connector lifecycle, verified connector binary
 * updates, periodic check-ins (15 min default), and retained `RED.comms` status broadcasts
 * without exposing secrets in status snapshots.
 */
function createConnectionManager(options = {}) {
  const {
    RED,
    userDir = RED?.settings?.userDir || process.cwd(),
    configFilePath = path.join(userDir, ".nr-connect.json"),
    env = process.env,
    fsImpl = fs,
    fetchImpl = globalThis.fetch,
    decodeToken = decodeCompositeToken,
    ensureBinary = ensureCloudflaredBinary,
    resolveBinaryInfo = resolveConnectorBinaryInfo,
    updateBinary = updateCloudflaredBinary,
    spawnDaemon = spawnCloudflared,
    syncPortal = syncWithPortal,
    discoverPages = discoverDashboardPages,
    heartbeatIntervalMs = DEFAULT_SYNC_INTERVAL_MS,
    syncIntervalMs = heartbeatIntervalMs,
    syncJitterRatio = DEFAULT_SYNC_JITTER_RATIO,
    deployDebounceMs = DEPLOY_DEBOUNCE_MS,
    randomFn = Math.random,
    nowMs = () => Date.now(),
    connectStartGraceMs = DEFAULT_CONNECT_START_GRACE_MS,
    connectorRetryBaseDelayMs = DEFAULT_CONNECTOR_RETRY_BASE_MS,
    pluginVersion = PACKAGE_VERSION,
    onRequireSecureAccessEnabled = null,
  } = options;

  let activeDaemon = null;
  let activeBinaryPath = null;
  let connectorStartInFlight = false;
  let heartbeatTimer = null;
  let deployDebounceTimer = null;
  let deployDebounceWaiters = [];
  let currentSyncIntervalMs =
    typeof syncIntervalMs === "number" && Number.isFinite(syncIntervalMs) && syncIntervalMs > 0
      ? syncIntervalMs
      : DEFAULT_SYNC_INTERVAL_MS;
  let currentJitterRatio =
    typeof syncJitterRatio === "number" && Number.isFinite(syncJitterRatio)
      ? Math.max(0, Math.min(0.5, syncJitterRatio))
      : DEFAULT_SYNC_JITTER_RATIO;
  let pluginConfig = null;
  let connectorState = "not_connected";
  let checkIn = { state: "never", at: null };
  let connectorVersion = null;
  let connectorSource = null;
  let updateAdvisories = null;
  let connectorUpdate = { state: "idle", error: null, errorCode: null };
  let connectorUpdatePromise = null;
  let lastAutoUpdateAttemptVersion = null;
  let connectorLastError = null;
  let connectorRetryFailures = 0;
  let connectorRetryNotBeforeMs = 0;
  let connectorGen = 0;
  let mutationSeq = 0;
  const envTokenPresentAtCreation = Boolean(
    typeof env?.NR_CONNECT_TOKEN === "string" && env.NR_CONNECT_TOKEN.trim()
  );
  const envRequireSecureAccess =
    String(env?.NR_CONNECT_REQUIRE_SECURE_ACCESS || "").trim() === "true";
  let managedByEnvActive = envTokenPresentAtCreation;

  function isManagedByEnv() {
    if (managedByEnvActive) return true;
    return Boolean(typeof env?.NR_CONNECT_TOKEN === "string" && env.NR_CONNECT_TOKEN.trim());
  }

  function hasEnvRequireSecureAccessFloor() {
    return (
      envRequireSecureAccess ||
      String(env?.NR_CONNECT_REQUIRE_SECURE_ACCESS || "").trim() === "true"
    );
  }

  function getActiveConfig() {
    if (!pluginConfig) return null;
    return {
      ...pluginConfig,
      userDir,
    };
  }

  function safeDiscoverPages() {
    try {
      const rawPages = discoverPages(RED);
      return Array.isArray(rawPages)
        ? rawPages.map((p) => ({
          id: p.id,
          name: p.name,
          path: p.path,
        }))
        : [];
    } catch {
      // During early onadd() before Node-RED initializes activeFlowConfig,
      // RED.nodes.eachNode throws until flows:started fires.
      return [];
    }
  }

  function getStatus() {
    const connected = Boolean(pluginConfig);
    const pages = connected ? safeDiscoverPages() : [];

    return {
      connected,
      managedByEnv: isManagedByEnv(),
      instanceId: connected ? pluginConfig.tunnelId : null,
      portalUrl: connected ? pluginConfig.apiUrl : null,
      name: connected ? sanitizeStringOrNull(pluginConfig.name) : null,
      url: connected ? sanitizeStringOrNull(pluginConfig.url) : null,
      requireSecureAccess: connected ? Boolean(pluginConfig.requireSecureAccess) : false,
      connector: connected ? connectorState : "not_connected",
      checkIn: {
        state: connected ? checkIn.state : "never",
        at: connected ? checkIn.at : null,
      },
      syncIntervalMs: currentSyncIntervalMs,
      pages,
      versions: {
        plugin: pluginVersion,
        connector: connected ? connectorVersion : null,
        connectorSource: connected ? connectorSource : null,
      },
      updates: buildUpdateSummary({
        pluginVersion,
        connectorVersion: connected ? connectorVersion : null,
        connectorSource: connected ? connectorSource : null,
        advisories: connected ? updateAdvisories : null,
        connectorUpdateState: connectorUpdate,
      }),
    };
  }

  function formatDiagnosticError(err) {
    const cleaned = sanitizeLogError(err).replace(/\s+/g, " ").trim();
    if (!cleaned) return null;
    if (cleaned.length <= MAX_DIAGNOSTIC_ERROR_LEN) return cleaned;
    return `${cleaned.slice(0, MAX_DIAGNOSTIC_ERROR_LEN - 3)}...`;
  }

  function resetConnectorRetryState() {
    connectorRetryFailures = 0;
    connectorRetryNotBeforeMs = 0;
    connectorLastError = null;
  }

  function recordConnectorStartupFailure(err) {
    connectorLastError = formatDiagnosticError(err);
    connectorRetryFailures += 1;
    if (connectorRetryFailures <= 1) {
      connectorRetryNotBeforeMs = 0;
      return;
    }
    const baseDelayMs =
      typeof connectorRetryBaseDelayMs === "number" &&
      Number.isFinite(connectorRetryBaseDelayMs) &&
      connectorRetryBaseDelayMs >= 0
        ? connectorRetryBaseDelayMs
        : DEFAULT_CONNECTOR_RETRY_BASE_MS;
    const delayMs = Math.min(
      MAX_CONNECTOR_RETRY_BACKOFF_MS,
      baseDelayMs * Math.pow(2, connectorRetryFailures - 2)
    );
    connectorRetryNotBeforeMs = nowMs() + delayMs;
  }

  function getDiagnostics() {
    const status = getStatus();
    const nodeRedVersion =
      typeof RED?.version === "function" ? RED.version() : null;

    return {
      generatedAt: new Date().toISOString(),
      pluginVersion: status.versions.plugin,
      nodeVersion: process.version,
      nodeRedVersion,
      platform: process.platform,
      arch: process.arch,
      connected: status.connected,
      managedByEnv: status.managedByEnv,
      connectorState: status.connector,
      connectorError: status.connected ? connectorLastError : null,
      connectorVersion: status.versions.connector,
      connectorSource: status.versions.connectorSource,
      requireSecureAccess: status.requireSecureAccess,
      checkInState: status.checkIn.state,
      checkInAt: status.checkIn.at,
      syncIntervalMs: status.syncIntervalMs,
      dashboardPageCount: Array.isArray(status.pages) ? status.pages.length : 0,
    };
  }

  function publishStatus() {
    const status = getStatus();
    if (typeof RED?.comms?.publish === "function") {
      RED.comms.publish(STATUS_TOPIC, status, true);
    }
    notifyActiveConfigChange();
    return status;
  }

  function clearDeployDebounce() {
    if (deployDebounceTimer) {
      clearTimeout(deployDebounceTimer);
      deployDebounceTimer = null;
    }
    if (deployDebounceWaiters.length > 0) {
      const waiters = deployDebounceWaiters;
      deployDebounceWaiters = [];
      for (const resolve of waiters) {
        resolve(null);
      }
    }
  }

  function stopDaemonAndHeartbeat() {
    if (activeDaemon) {
      const prev = activeDaemon;
      activeDaemon = null;
      prev.stop();
    }
    activeBinaryPath = null;
    if (heartbeatTimer) {
      clearTimeout(heartbeatTimer);
      heartbeatTimer = null;
    }
    clearDeployDebounce();
  }

  function launchDaemon(binaryPath, myGen) {
    activeBinaryPath = binaryPath;
    return spawnDaemon({
      binaryPath,
      cfTunnelToken: pluginConfig.cfTunnelToken,
      logger: RED?.log,
      onStatusChange: (nextStatus) => {
        if (myGen !== connectorGen) return;
        const nextState = VALID_CONNECTOR_STATES.has(nextStatus?.state)
          ? nextStatus.state
          : "error";
        if (nextState === "connected") {
          resetConnectorRetryState();
        }
        if (nextState !== connectorState) {
          connectorState = nextState;
          publishStatus();
        }
      },
    });
  }

  function loadPersistedConfig() {
    const rawEnvToken =
      typeof env?.NR_CONNECT_TOKEN === "string" ? env.NR_CONNECT_TOKEN.trim() : "";
    if (rawEnvToken) {
      managedByEnvActive = true;
      if (env === process.env) {
        delete process.env.NR_CONNECT_TOKEN;
      }
      try {
        const decoded = decodeToken(rawEnvToken);
        return {
          ...decoded,
          requireSecureAccess: hasEnvRequireSecureAccessFloor(),
          name: null,
          url: null,
          ownerEmail: null,
        };
      } catch {
        RED?.log?.warn?.("[NR Connect] Invalid NR_CONNECT_TOKEN environment value; ignoring.");
        return null;
      }
    }

    if (!fsImpl.existsSync(configFilePath)) {
      return null;
    }

    try {
      const saved = JSON.parse(fsImpl.readFileSync(configFilePath, "utf8"));
      if (saved && saved.rawToken) {
        const decoded = decodeToken(saved.rawToken);
        return {
          ...decoded,
          requireSecureAccess: hasEnvRequireSecureAccessFloor() || Boolean(saved.requireSecureAccess),
          name: sanitizeStringOrNull(saved.name),
          url: sanitizeStringOrNull(saved.url),
          ownerEmail: sanitizeStringOrNull(saved.ownerEmail)?.toLowerCase() || null,
        };
      }
    } catch (err) {
      RED?.log?.warn?.(
        `[NR Connect] Failed to load saved connection config: ${sanitizeLogError(err)}`
      );
    }

    return null;
  }

  function savePersistedConfig(config) {
    if (isManagedByEnv() || !config) return;
    const payload = {
      rawToken: config.rawToken,
      requireSecureAccess: Boolean(config.requireSecureAccess),
      name: sanitizeStringOrNull(config.name),
      url: sanitizeStringOrNull(config.url),
      ...(config.ownerEmail ? { ownerEmail: String(config.ownerEmail).toLowerCase() } : {}),
      updatedAt: new Date().toISOString(),
    };
    const serialized = JSON.stringify(payload, null, 2);
    fsImpl.mkdirSync(path.dirname(configFilePath), { recursive: true });

    if (typeof fsImpl.renameSync === "function") {
      const tmpPath = `${configFilePath}.tmp.${process.pid}.${Date.now()}`;
      try {
        fsImpl.writeFileSync(tmpPath, serialized, { mode: 0o600 });
        if (typeof fsImpl.chmodSync === "function") {
          try {
            fsImpl.chmodSync(tmpPath, 0o600);
          } catch {
            // Ignore chmod errors on unsupported filesystems
          }
        }
        fsImpl.renameSync(tmpPath, configFilePath);
        return;
      } catch (err) {
        try {
          if (fsImpl.existsSync(tmpPath) && typeof fsImpl.unlinkSync === "function") {
            fsImpl.unlinkSync(tmpPath);
          }
        } catch {
          // Best-effort temp cleanup
        }
        throw err;
      }
    }

    fsImpl.writeFileSync(configFilePath, serialized, { mode: 0o600 });
  }

  function deletePersistedConfig() {
    if (!fsImpl.existsSync(configFilePath)) return;
    try {
      fsImpl.unlinkSync(configFilePath);
    } catch (err) {
      if (err && err.code !== "ENOENT") throw err;
    }
  }

  function applySyncResponseMetadata(config, response) {
    if (!config || !response || typeof response !== "object") {
      return { changed: false, secureAccessJustEnabled: false };
    }
    let changed = false;
    let secureAccessJustEnabled = false;

    const envFloor = hasEnvRequireSecureAccessFloor();
    if (typeof response.requireSecureAccess === "boolean" || envFloor) {
      const targetSecure = envFloor ? true : Boolean(response.requireSecureAccess);
      if (targetSecure !== Boolean(config.requireSecureAccess)) {
        if (!config.requireSecureAccess && targetSecure) {
          secureAccessJustEnabled = true;
        }
        config.requireSecureAccess = targetSecure;
        changed = true;
      }
    }

    if ("name" in response) {
      const nextName = sanitizeStringOrNull(response.name);
      if (nextName !== config.name) {
        config.name = nextName;
        changed = true;
      }
    }

    if ("url" in response) {
      const nextUrl = sanitizeStringOrNull(response.url);
      if (nextUrl !== config.url) {
        config.url = nextUrl;
        changed = true;
      }
    }

    if ("ownerEmail" in response) {
      const nextOwnerEmail = sanitizeStringOrNull(response.ownerEmail)?.toLowerCase() || null;
      if (nextOwnerEmail !== (config.ownerEmail || null)) {
        config.ownerEmail = nextOwnerEmail;
        changed = true;
      }
    }

    return { changed, secureAccessJustEnabled };
  }

  function refreshBinaryMetadata(binaryPath) {
    try {
      const info = resolveBinaryInfo(userDir, { fsImpl });
      if (info && info.source !== "missing") {
        connectorSource = info.source;
        connectorVersion = info.version || connectorVersion;
        return;
      }
    } catch {
      // Ignore inspection errors for mocked/unusual binary paths
    }

    if (!connectorSource && binaryPath) {
      const managedDir = path.join(userDir, "bin");
      if (binaryPath === "cloudflared") {
        connectorSource = "system";
      } else if (binaryPath.startsWith(managedDir)) {
        connectorSource = "managed";
      }
    }
  }

  function buildManifestOverrideFromAdvisories() {
    const conn = updateAdvisories?.connector;
    if (conn && conn.asset && conn.latest) {
      return {
        version: conn.latest,
        asset: conn.asset,
      };
    }
    if (
      conn &&
      conn.latest &&
      PINNED_CONNECTOR_MANIFEST.version === conn.latest
    ) {
      return PINNED_CONNECTOR_MANIFEST;
    }
    return null;
  }

  async function runConnectorUpdate(manifestOverride) {
    if (connectorUpdatePromise) {
      return connectorUpdatePromise;
    }

    const myGen = connectorGen;
    const previousBinaryPath = activeBinaryPath;
    let daemonStoppedForSwap = false;

    connectorUpdate = { state: "updating", error: null };
    publishStatus();

    connectorUpdatePromise = (async () => {
      try {
        const result = await updateBinary(userDir, RED?.log, {
          fetchImpl,
          fsImpl,
          manifest: manifestOverride || buildManifestOverrideFromAdvisories(),
          stopDaemon: async () => {
            if (activeDaemon) {
              const prev = activeDaemon;
              activeDaemon = null;
              daemonStoppedForSwap = true;
              await stopDaemonCleanly(prev);
            }
          },
        });

        if (myGen !== connectorGen || !pluginConfig) {
          return {
            status: 409,
            error: USER_ERRORS.CONCURRENT_CHANGE,
            errorCode: "CONCURRENT_CHANGE",
          };
        }

        if (!result || result.reason === "system_managed") {
          connectorSource = "system";
          connectorUpdate = { state: "idle", error: null, errorCode: null };
          publishStatus();
          return {
            status: 409,
            error: USER_ERRORS.CONNECTOR_SYSTEM_MANAGED,
            errorCode: "CONNECTOR_SYSTEM_MANAGED",
          };
        }

        if (result.version) {
          connectorVersion = result.version;
        }
        connectorSource = "managed";
        connectorUpdate = { state: "idle", error: null, errorCode: null };

        if (result.binaryPath) {
          activeDaemon = launchDaemon(result.binaryPath, myGen);
        } else if (daemonStoppedForSwap && previousBinaryPath) {
          activeDaemon = launchDaemon(previousBinaryPath, myGen);
        }

        await performSync("connector_update");
        return { status: 200, body: getStatus() };
      } catch (err) {
        if (myGen === connectorGen && pluginConfig) {
          if (daemonStoppedForSwap && !activeDaemon && previousBinaryPath) {
            try {
              activeDaemon = launchDaemon(previousBinaryPath, myGen);
            } catch {
              // Ignore recovery launch errors; state will reflect failure
            }
          }
          connectorUpdate = {
            state: "error",
            error: USER_ERRORS.CONNECTOR_UPDATE_FAILED,
            errorCode: "CONNECTOR_UPDATE_FAILED",
          };
          RED?.log?.error?.(`[NR Connect] Connector update failed: ${sanitizeLogError(err)}`);
          publishStatus();
        }
        return {
          status: 500,
          error: USER_ERRORS.CONNECTOR_UPDATE_FAILED,
          errorCode: "CONNECTOR_UPDATE_FAILED",
        };
      } finally {
        connectorUpdatePromise = null;
      }
    })();

    return connectorUpdatePromise;
  }

  function maybeTriggerAutoUpdate(summary) {
    if (!pluginConfig || connectorSource !== "managed" || connectorUpdatePromise) return;
    const latest = summary?.connector?.latest;
    if (!latest || !summary.connector.available) return;

    const autoEnabled =
      summary.connector.required || String(env?.NR_CONNECT_AUTO_UPDATE_CONNECTOR) === "true";
    if (!autoEnabled) return;
    if (lastAutoUpdateAttemptVersion === latest) return;

    const manifestOverride = buildManifestOverrideFromAdvisories();
    if (!manifestOverride) return;

    lastAutoUpdateAttemptVersion = latest;
    void runConnectorUpdate(manifestOverride);
  }

  function applySyncSchedule(syncDirective) {
    if (!syncDirective || typeof syncDirective !== "object") return false;
    let changed = false;
    if (
      typeof syncDirective.intervalMs === "number" &&
      Number.isFinite(syncDirective.intervalMs) &&
      syncDirective.intervalMs > 0
    ) {
      const clamped = Math.min(
        MAX_SYNC_INTERVAL_MS,
        Math.max(MIN_SYNC_INTERVAL_MS, Math.round(syncDirective.intervalMs))
      );
      if (clamped !== currentSyncIntervalMs) {
        currentSyncIntervalMs = clamped;
        changed = true;
      }
    }
    if (
      typeof syncDirective.jitterRatio === "number" &&
      Number.isFinite(syncDirective.jitterRatio)
    ) {
      const clampedJitter = Math.max(0, Math.min(0.5, syncDirective.jitterRatio));
      if (clampedJitter !== currentJitterRatio) {
        currentJitterRatio = clampedJitter;
        changed = true;
      }
    }
    return changed;
  }

  function computeNextSyncDelayMs() {
    if (currentJitterRatio <= 0) {
      return Math.max(10, Math.round(currentSyncIntervalMs));
    }
    const offset = (randomFn() * 2 - 1) * currentJitterRatio;
    return Math.max(10, Math.round(currentSyncIntervalMs * (1 + offset)));
  }

  function scheduleHeartbeat(myGen) {
    if (heartbeatTimer) {
      clearTimeout(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (myGen !== connectorGen || !pluginConfig) return;

    const delayMs = computeNextSyncDelayMs();
    heartbeatTimer = setTimeout(async () => {
      heartbeatTimer = null;
      if (myGen !== connectorGen || !pluginConfig) return;
      try {
        await performSync("periodic");
      } finally {
        if (myGen === connectorGen && pluginConfig) {
          scheduleHeartbeat(myGen);
        }
      }
    }, delayMs);
    if (typeof heartbeatTimer.unref === "function") {
      heartbeatTimer.unref();
    }
  }

  async function performSync(reason = "periodic") {
    const configSnapshot = pluginConfig;
    if (!configSnapshot) return null;
    const myGen = connectorGen;

    try {
      const result = await syncPortal(
        RED,
        configSnapshot,
        {
          daemonState: connectorState,
          pluginVersion,
          reason,
          ...(connectorVersion ? { connectorVersion } : {}),
          ...(connectorSource ? { connectorSource } : {}),
        },
        fetchImpl
      );
      if (myGen !== connectorGen || pluginConfig !== configSnapshot) {
        return null;
      }

      if (result && result.ok) {
        checkIn = { state: "ok", at: new Date().toISOString() };
        const { changed, secureAccessJustEnabled } = applySyncResponseMetadata(
          configSnapshot,
          result.response
        );
        if (result.response && result.response.updates && typeof result.response.updates === "object") {
          updateAdvisories = result.response.updates;
        }
        const scheduleChanged = applySyncSchedule(result.response?.sync);
        if (scheduleChanged && heartbeatTimer) {
          scheduleHeartbeat(myGen);
        }
        if (changed && !isManagedByEnv()) {
          try {
            savePersistedConfig(configSnapshot);
          } catch (persistErr) {
            RED?.log?.warn?.(
              `[NR Connect] Failed to persist refreshed metadata: ${sanitizeLogError(persistErr)}`
            );
          }
        }
        if (secureAccessJustEnabled && typeof onRequireSecureAccessEnabled === "function") {
          try {
            onRequireSecureAccessEnabled();
          } catch {
            // Ignore socket enforcement errors
          }
        }

        // Recover if boot happened before network/DNS was ready and connector never started.
        // Skip immediate startup double-download and apply exponential backoff for automatic retries
        // so slow/metered connections are not saturated; manual check-ins always retry immediately.
        const allowRetry =
          reason !== "startup" &&
          (reason === "manual" || nowMs() >= connectorRetryNotBeforeMs);
        if (
          allowRetry &&
          !activeDaemon &&
          !connectorUpdatePromise &&
          !connectorStartInFlight &&
          connectorState === "error"
        ) {
          connectorStartInFlight = true;
          connectorState = "preparing";
          publishStatus();
          ensureBinary(userDir, RED?.log, { fetchImpl })
            .then((binaryPath) => {
              if (myGen !== connectorGen || pluginConfig !== configSnapshot) return;
              resetConnectorRetryState();
              refreshBinaryMetadata(binaryPath);
              activeDaemon = launchDaemon(binaryPath, myGen);
            })
            .catch((retryErr) => {
              if (myGen !== connectorGen || pluginConfig !== configSnapshot) return;
              connectorState = "error";
              recordConnectorStartupFailure(retryErr);
              RED?.log?.error?.(
                `[NR Connect] Connector retry failed: ${sanitizeLogError(retryErr)}`
              );
              publishStatus();
            })
            .finally(() => {
              connectorStartInFlight = false;
            });
        }

        const summary = buildUpdateSummary({
          pluginVersion,
          connectorVersion,
          connectorSource,
          advisories: updateAdvisories,
          connectorUpdateState: connectorUpdate,
        });
        maybeTriggerAutoUpdate(summary);
      }
    } catch (err) {
      if (myGen !== connectorGen || pluginConfig !== configSnapshot) {
        return null;
      }

      const httpStatus = err && typeof err.status === "number" ? err.status : null;
      if (httpStatus === 401 || httpStatus === 403 || httpStatus === 404) {
        checkIn = { state: "invalid", at: checkIn.at };
      } else {
        checkIn = { state: "unreachable", at: checkIn.at };
      }
      RED?.log?.debug?.(`[NR Connect] Sync error: ${sanitizeLogError(err)}`);
    }

    publishStatus();
    return getStatus();
  }

  async function startConnector(config, startOptions = {}) {
    const { runInitialSync = true, syncReason = "startup" } = startOptions;
    const myGen = ++connectorGen;
    stopDaemonAndHeartbeat();

    pluginConfig = config || null;
    connectorVersion = null;
    connectorSource = null;
    updateAdvisories = null;
    connectorUpdate = { state: "idle", error: null };
    lastAutoUpdateAttemptVersion = null;
    resetConnectorRetryState();

    if (!pluginConfig) {
      connectorState = "not_connected";
      checkIn = { state: "never", at: null };
      publishStatus();
      return;
    }

    connectorState = "preparing";
    publishStatus();
    if (pluginConfig.requireSecureAccess && typeof onRequireSecureAccessEnabled === "function") {
      try {
        onRequireSecureAccessEnabled();
      } catch {
        // Ignore socket enforcement errors
      }
    }

    connectorStartInFlight = true;
    try {
      const binaryPath = await ensureBinary(userDir, RED?.log, { fetchImpl });
      if (myGen !== connectorGen) return;

      resetConnectorRetryState();
      refreshBinaryMetadata(binaryPath);
      activeDaemon = launchDaemon(binaryPath, myGen);
    } catch (err) {
      if (myGen !== connectorGen) return;
      connectorState = "error";
      recordConnectorStartupFailure(err);
      RED?.log?.error?.(`[NR Connect] Connector startup failed: ${sanitizeLogError(err)}`);
      publishStatus();
    } finally {
      connectorStartInFlight = false;
    }

    if (myGen !== connectorGen) return;
    if (runInitialSync) {
      await performSync(syncReason);
    }
    if (myGen === connectorGen && pluginConfig) {
      scheduleHeartbeat(myGen);
    }
  }

  /**
   * Initialize the connection manager on plugin load using env or disk config.
   */
  function init() {
    const initialConfig = loadPersistedConfig();
    if (initialConfig) {
      checkIn = { state: "never", at: null };
      return startConnector(initialConfig, { runInitialSync: true, syncReason: "startup" });
    }
    connectorState = "not_connected";
    checkIn = { state: "never", at: null };
    publishStatus();
    return Promise.resolve();
  }

  /**
   * Validate a pasted connection code with one verification sync before
   * persisting `.nr-connect.json` or restarting the connector.
   */
  async function connect(rawCode) {
    if (isManagedByEnv()) {
      return {
        status: 409,
        error: USER_ERRORS.ENV_MANAGED,
        errorCode: "ENV_MANAGED",
      };
    }

    const trimmed = typeof rawCode === "string" ? rawCode.trim() : "";
    if (!trimmed) {
      return {
        status: 400,
        error: USER_ERRORS.MISSING_CODE,
        errorCode: "MISSING_CODE",
      };
    }

    let decoded;
    try {
      decoded = decodeToken(trimmed);
    } catch {
      return {
        status: 400,
        error: USER_ERRORS.INVALID_CODE,
        errorCode: "INVALID_CODE",
      };
    }

    const candidateConfig = {
      ...decoded,
      requireSecureAccess: hasEnvRequireSecureAccessFloor(),
      name: null,
      url: null,
      ownerEmail: null,
    };

    const opSeq = ++mutationSeq;
    let initialCheckIn;
    let initialUpdates = null;

    try {
      const result = await syncPortal(
        RED,
        candidateConfig,
        { daemonState: "connecting", pluginVersion, reason: "connect" },
        fetchImpl
      );
      if (opSeq !== mutationSeq) {
        return {
          status: 409,
          error: USER_ERRORS.CONCURRENT_CHANGE,
          errorCode: "CONCURRENT_CHANGE",
        };
      }
      if (result && result.response) {
        applySyncResponseMetadata(candidateConfig, result.response);
        applySyncSchedule(result.response.sync);
        if (result.response.updates && typeof result.response.updates === "object") {
          initialUpdates = result.response.updates;
        }
      }
      initialCheckIn = { state: "ok", at: new Date().toISOString() };
    } catch (err) {
      if (opSeq !== mutationSeq) {
        return {
          status: 409,
          error: USER_ERRORS.CONCURRENT_CHANGE,
          errorCode: "CONCURRENT_CHANGE",
        };
      }
      const httpStatus = err && typeof err.status === "number" ? err.status : null;
      if (httpStatus === 401 || httpStatus === 403 || httpStatus === 404) {
        return {
          status: 400,
          error: USER_ERRORS.INVALID_CODE,
          errorCode: "INVALID_CODE",
        };
      }
      // Network/5xx errors still save and start so the sidebar reports unreachable state cleanly.
      initialCheckIn = { state: "unreachable", at: null };
      RED?.log?.warn?.(`[NR Connect] Initial sync unreachable: ${sanitizeLogError(err)}`);
    }

    savePersistedConfig(candidateConfig);
    checkIn = initialCheckIn;
    const afterStart = startConnector(candidateConfig, { runInitialSync: false }).then(() => {
      if (pluginConfig !== candidateConfig) return;
      if (initialUpdates) {
        updateAdvisories = initialUpdates;
        const summary = buildUpdateSummary({
          pluginVersion,
          connectorVersion,
          connectorSource,
          advisories: updateAdvisories,
          connectorUpdateState: connectorUpdate,
        });
        maybeTriggerAutoUpdate(summary);
        publishStatus();
      }
    });
    afterStart.catch(() => {});

    const graceMs =
      typeof connectStartGraceMs === "number" && Number.isFinite(connectStartGraceMs)
        ? connectStartGraceMs
        : DEFAULT_CONNECT_START_GRACE_MS;
    if (graceMs > 0) {
      let graceTimer = null;
      try {
        await Promise.race([
          afterStart,
          new Promise((resolve) => {
            graceTimer = setTimeout(resolve, graceMs);
            if (typeof graceTimer.unref === "function") {
              graceTimer.unref();
            }
          }),
        ]);
      } finally {
        if (graceTimer) {
          clearTimeout(graceTimer);
        }
      }
    } else {
      await afterStart;
    }
    return { status: 200, body: getStatus() };
  }

  /**
   * Stop the connector and sync timer, delete `.nr-connect.json`, and clear
   * active config so Require secure access disables immediately.
   */
  function disconnect() {
    if (isManagedByEnv()) {
      return {
        status: 409,
        error: USER_ERRORS.ENV_MANAGED,
        errorCode: "ENV_MANAGED",
      };
    }

    mutationSeq += 1;
    connectorGen += 1;
    stopDaemonAndHeartbeat();
    pluginConfig = null;
    connectorState = "not_connected";
    connectorVersion = null;
    connectorSource = null;
    updateAdvisories = null;
    connectorUpdate = { state: "idle", error: null };
    lastAutoUpdateAttemptVersion = null;
    resetConnectorRetryState();
    checkIn = { state: "never", at: null };
    deletePersistedConfig();
    const status = publishStatus();
    return { status: 200, body: status };
  }

  /**
   * Run an immediate portal sync for the active connection.
   */
  async function checkInNow() {
    if (!pluginConfig) {
      return {
        status: 400,
        error: USER_ERRORS.NOT_CONNECTED,
        errorCode: "NOT_CONNECTED",
      };
    }
    const status = await performSync("manual");
    return { status: 200, body: status || getStatus() };
  }

  /**
   * Manually trigger a verified update of the managed connector binary.
   */
  async function updateConnectorNow() {
    if (!pluginConfig) {
      return {
        status: 400,
        error: USER_ERRORS.NOT_CONNECTED,
        errorCode: "NOT_CONNECTED",
      };
    }
    if (connectorSource === "system") {
      return {
        status: 409,
        error: USER_ERRORS.CONNECTOR_SYSTEM_MANAGED,
        errorCode: "CONNECTOR_SYSTEM_MANAGED",
      };
    }
    return runConnectorUpdate(buildManifestOverrideFromAdvisories());
  }

  /**
   * Publish updated page list and trigger debounced sync when flows are deployed/started.
   */
  function handleFlowsStarted() {
    publishStatus();
    if (!pluginConfig) {
      return Promise.resolve(null);
    }
    if (deployDebounceMs <= 0) {
      return performSync("deploy");
    }

    const myGen = connectorGen;
    if (deployDebounceTimer) {
      clearTimeout(deployDebounceTimer);
      deployDebounceTimer = null;
    }

    return new Promise((resolve) => {
      deployDebounceWaiters.push(resolve);
      deployDebounceTimer = setTimeout(async () => {
        deployDebounceTimer = null;
        const waiters = deployDebounceWaiters;
        deployDebounceWaiters = [];
        let result = null;
        if (myGen === connectorGen && pluginConfig) {
          result = await performSync("deploy");
        }
        for (const done of waiters) {
          done(result);
        }
      }, deployDebounceMs);
    });
  }

  /**
   * Stop daemon and background timers cleanly on shutdown or plugin uninstall.
   * Clears in-memory active config so interceptors fail open if the plugin is removed.
   */
  function stop() {
    mutationSeq += 1;
    connectorGen += 1;
    stopDaemonAndHeartbeat();
    pluginConfig = null;
    connectorState = "not_connected";
    connectorVersion = null;
    connectorSource = null;
    updateAdvisories = null;
    connectorUpdate = { state: "idle", error: null };
    lastAutoUpdateAttemptVersion = null;
    resetConnectorRetryState();
    checkIn = { state: "never", at: null };
    notifyActiveConfigChange();
  }

  return {
    init,
    stop,
    getActiveConfig,
    getStatus,
    getDiagnostics,
    connect,
    disconnect,
    checkInNow,
    updateConnectorNow,
    performSync,
    handleFlowsStarted,
  };
}

function getPermissionMiddleware(RED, permission) {
  if (typeof RED?.auth?.needsPermission === "function") {
    return RED.auth.needsPermission(permission);
  }
  return (_req, _res, next) => next();
}

function isRemoteNonOwnerRequest(req, manager) {
  const remoteEmail =
    typeof req?.nrConnectUser?.email === "string"
      ? req.nrConnectUser.email.trim().toLowerCase()
      : "";
  if (!remoteEmail) return false;
  const ownerEmail =
    typeof manager?.getActiveConfig === "function"
      ? String(manager.getActiveConfig()?.ownerEmail || "").trim().toLowerCase()
      : "";
  if (!ownerEmail) return false;
  return remoteEmail !== ownerEmail;
}

/**
 * Register the `/nr-connect/*` admin routes on `RED.httpAdmin`.
 */
function registerAdminRoutes(RED, manager) {
  const httpAdmin = RED?.httpAdmin;
  if (!httpAdmin) return;

  const readAuth = getPermissionMiddleware(RED, "flows.read");
  const writeAuth = getPermissionMiddleware(RED, "flows.write");
  const settingsWriteAuth = getPermissionMiddleware(RED, "settings.write");

  httpAdmin.get("/nr-connect/status", readAuth, (_req, res) => {
    return res.json(manager.getStatus());
  });

  httpAdmin.get("/nr-connect/diagnostics", readAuth, (_req, res) => {
    return res.json(manager.getDiagnostics());
  });

  httpAdmin.get("/nr-connect/qr", readAuth, (req, res) => {
    const status = manager.getStatus();
    if (!status.connected || !status.url) {
      return res
        .status(404)
        .json({ error: USER_ERRORS.NOT_CONNECTED, errorCode: "NOT_CONNECTED" });
    }
    const rawPath = typeof req.query?.path === "string" ? req.query.path : "";
    const targetUrl = resolveInstanceQrUrl(status.url, rawPath);
    if (!targetUrl) {
      return res
        .status(400)
        .json({ error: "Invalid QR code target path.", errorCode: "QR_INVALID_PATH" });
    }
    const instanceName = status.name || "NR Connect";
    const title = `QR code for ${instanceName}`;
    try {
      const svg = renderStyledQrSvg(targetUrl, {
        quietZone: 4,
        pixelSize: 512,
        title,
      });
      return res.json({
        url: targetUrl,
        title,
        filenameBase: buildQrFilenameBase(instanceName),
        svg,
      });
    } catch {
      return res
        .status(400)
        .json({ error: "QR code URL is too long to encode.", errorCode: "QR_URL_TOO_LONG" });
    }
  });

  httpAdmin.post("/nr-connect/connect", settingsWriteAuth, async (req, res) => {
    try {
      if (isRemoteNonOwnerRequest(req, manager)) {
        return res.status(403).json({
          error: "Only the instance owner can change or disconnect this connection remotely.",
          errorCode: "REMOTE_OWNER_ONLY",
        });
      }
      const code = typeof req.body?.code === "string" ? req.body.code : "";
      const outcome = await manager.connect(code);
      if (outcome.status !== 200) {
        return res.status(outcome.status).json({
          error: outcome.error,
          ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
        });
      }
      return res.json(outcome.body);
    } catch (err) {
      RED?.log?.error?.(`[NR Connect] Connect route error: ${sanitizeLogError(err)}`);
      return res
        .status(500)
        .json({ error: USER_ERRORS.CONNECT_FAILED, errorCode: "CONNECT_FAILED" });
    }
  });

  httpAdmin.post("/nr-connect/disconnect", settingsWriteAuth, (req, res) => {
    try {
      if (isRemoteNonOwnerRequest(req, manager)) {
        return res.status(403).json({
          error: "Only the instance owner can change or disconnect this connection remotely.",
          errorCode: "REMOTE_OWNER_ONLY",
        });
      }
      const outcome = manager.disconnect();
      if (outcome.status !== 200) {
        return res.status(outcome.status).json({
          error: outcome.error,
          ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
        });
      }
      return res.json(outcome.body);
    } catch (err) {
      RED?.log?.error?.(`[NR Connect] Disconnect route error: ${sanitizeLogError(err)}`);
      return res
        .status(500)
        .json({ error: USER_ERRORS.DISCONNECT_FAILED, errorCode: "DISCONNECT_FAILED" });
    }
  });

  httpAdmin.post("/nr-connect/check-in", writeAuth, async (_req, res) => {
    try {
      const outcome = await manager.checkInNow();
      if (outcome.status !== 200) {
        return res.status(outcome.status).json({
          error: outcome.error,
          ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
        });
      }
      return res.json(outcome.body);
    } catch (err) {
      RED?.log?.error?.(`[NR Connect] Check-in route error: ${sanitizeLogError(err)}`);
      return res
        .status(500)
        .json({ error: USER_ERRORS.CHECKIN_FAILED, errorCode: "CHECKIN_FAILED" });
    }
  });

  httpAdmin.post("/nr-connect/update-connector", settingsWriteAuth, async (_req, res) => {
    try {
      const outcome = await manager.updateConnectorNow();
      if (outcome.status !== 200) {
        return res.status(outcome.status).json({
          error: outcome.error,
          ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
        });
      }
      return res.json(outcome.body);
    } catch (err) {
      RED?.log?.error?.(`[NR Connect] Connector update route error: ${sanitizeLogError(err)}`);
      return res.status(500).json({
        error: USER_ERRORS.CONNECTOR_UPDATE_FAILED,
        errorCode: "CONNECTOR_UPDATE_FAILED",
      });
    }
  });
}

module.exports = {
  DEFAULT_SYNC_INTERVAL_MS,
  MIN_SYNC_INTERVAL_MS,
  MAX_SYNC_INTERVAL_MS,
  DEFAULT_SYNC_JITTER_RATIO,
  DEPLOY_DEBOUNCE_MS,
  HEARTBEAT_INTERVAL_MS,
  STATUS_TOPIC,
  USER_ERRORS,
  createConnectionManager,
  registerAdminRoutes,
};
