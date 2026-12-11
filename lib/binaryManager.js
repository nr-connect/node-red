"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const PINNED_CONNECTOR_MANIFEST = require("./connectorManifest.json");

const CLOUDFLARED_BASE_URL = PINNED_CONNECTOR_MANIFEST.baseUrl;
const ALLOWED_CONNECTOR_URL_PREFIX =
  "https://github.com/cloudflare/cloudflared/releases/download/";
const ALLOWED_BIN_NAMES = new Set(["cloudflared", "cloudflared.exe"]);
const METADATA_FILENAME = "cloudflared-meta.json";
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 120 * 1000;
const MAX_CONNECTOR_DOWNLOAD_BYTES = 150 * 1024 * 1024;

function createDownloadTimeoutSignal(timeoutMs = DEFAULT_DOWNLOAD_TIMEOUT_MS) {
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

async function readBoundedResponseBuffer(response, maxBytes) {
  const rawLength = response?.headers?.get?.("content-length");
  if (rawLength !== null && rawLength !== undefined) {
    const declared = Number(rawLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(`Connector download exceeds maximum allowed size (${maxBytes} bytes)`);
    }
  }

  if (response?.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          const buf = Buffer.isBuffer(value) ? value : Buffer.from(value);
          totalBytes += buf.length;
          if (totalBytes > maxBytes) {
            await reader.cancel?.().catch(() => {});
            throw new Error(`Connector download exceeds maximum allowed size (${maxBytes} bytes)`);
          }
          chunks.push(buf);
        }
      }
      return Buffer.concat(chunks, totalBytes);
    } finally {
      reader.releaseLock?.();
    }
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) {
    throw new Error(`Connector download exceeds maximum allowed size (${maxBytes} bytes)`);
  }
  return buffer;
}

function validateConnectorAssetSpec(url, binName) {
  if (typeof binName !== "string" || !ALLOWED_BIN_NAMES.has(binName)) {
    throw new Error(`Disallowed connector binary name: ${String(binName)}`);
  }
  let parsed;
  try {
    parsed = new URL(String(url || ""));
  } catch {
    throw new Error("Invalid connector download URL");
  }
  if (
    parsed.protocol !== "https:" ||
    !parsed.href.startsWith(ALLOWED_CONNECTOR_URL_PREFIX)
  ) {
    throw new Error(
      "Connector download URL must originate from official Cloudflare GitHub releases"
    );
  }
}

/**
 * Parse a version string like `cloudflared version 2026.11.0 (built ...)` or `v1.2.3`.
 * @param {string} raw
 * @returns {string|null}
 */
function parseVersionString(raw) {
  if (typeof raw !== "string") return null;
  const match = raw.match(/\bv?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\b/);
  return match ? match[1] : null;
}

/**
 * Compare two dotted numeric versions (`2026.11.0`, `0.2.0`).
 * Returns `-1` if `a < b`, `0` if equal, `1` if `a > b`, or `null` if unparseable.
 * @param {string|null|undefined} a
 * @param {string|null|undefined} b
 * @returns {number|null}
 */
function compareVersions(a, b) {
  const normA = parseVersionString(String(a || ""));
  const normB = parseVersionString(String(b || ""));
  if (!normA || !normB) return null;

  const splitParts = (v) =>
    v
      .split("-")[0]
      .split("+")[0]
      .split(".")
      .map((n) => Number.parseInt(n, 10));

  const partsA = splitParts(normA);
  const partsB = splitParts(normB);
  const len = Math.max(partsA.length, partsB.length);

  for (let i = 0; i < len; i += 1) {
    const numA = partsA[i] || 0;
    const numB = partsB[i] || 0;
    if (Number.isNaN(numA) || Number.isNaN(numB)) return null;
    if (numA < numB) return -1;
    if (numA > numB) return 1;
  }
  return 0;
}

/**
 * Resolve the pinned cloudflared download URL, binary filename, and SHA-256 digest
 * for a given platform/arch using an optional override manifest or single-asset spec.
 *
 * @param {string} [platform]
 * @param {string} [arch]
 * @param {object} [manifestOverride]
 * @returns {{ url: string, binName: string, isTgz: boolean, sha256: string|null, version: string|null }}
 */
function resolveBinaryUrl(platform = process.platform, arch = process.arch, manifestOverride = null) {
  const key = `${platform}-${arch}`;

  if (manifestOverride && typeof manifestOverride === "object") {
    if (manifestOverride.asset && typeof manifestOverride.asset === "object") {
      const a = manifestOverride.asset;
      const base = String(manifestOverride.baseUrl || "").replace(/\/+$/, "");
      const url = a.url || (base && a.filename ? `${base}/${a.filename}` : null);
      if (url && a.binName) {
        return {
          url,
          binName: a.binName,
          isTgz: Boolean(a.isTgz),
          sha256: typeof a.sha256 === "string" ? a.sha256.toLowerCase() : null,
          version: manifestOverride.version || manifestOverride.latest || null,
        };
      }
    }

    const overrideAsset = manifestOverride.assets?.[key];
    if (overrideAsset) {
      const base = String(manifestOverride.baseUrl || "").replace(/\/+$/, "");
      const url = overrideAsset.url || (base && overrideAsset.filename ? `${base}/${overrideAsset.filename}` : null);
      if (url) {
        return {
          url,
          binName: overrideAsset.binName,
          isTgz: Boolean(overrideAsset.isTgz),
          sha256: typeof overrideAsset.sha256 === "string" ? overrideAsset.sha256.toLowerCase() : null,
          version: manifestOverride.version || manifestOverride.latest || null,
        };
      }
    }
  }

  const asset = PINNED_CONNECTOR_MANIFEST.assets[key];
  if (!asset) {
    if (platform === "linux") {
      throw new Error(`Unsupported Linux architecture for connector: ${arch}`);
    }
    if (platform === "darwin") {
      throw new Error(`Unsupported macOS architecture for connector: ${arch}`);
    }
    if (platform === "win32") {
      throw new Error(`Unsupported Windows architecture for connector: ${arch}`);
    }
    throw new Error(`Unsupported operating system for connector: ${platform}`);
  }

  return {
    url: `${PINNED_CONNECTOR_MANIFEST.baseUrl}/${asset.filename}`,
    binName: asset.binName,
    isTgz: Boolean(asset.isTgz),
    sha256: asset.sha256.toLowerCase(),
    version: PINNED_CONNECTOR_MANIFEST.version,
  };
}

/**
 * Verify a buffer's SHA-256 hex digest in constant time.
 * @param {Buffer} buffer
 * @param {string} expectedHex
 */
function verifySha256(buffer, expectedHex) {
  if (typeof expectedHex !== "string" || !/^[0-9a-f]{64}$/i.test(expectedHex.trim())) {
    throw new Error("Missing or invalid expected SHA-256 checksum for connector download");
  }
  const normalizedExpected = expectedHex.trim().toLowerCase();
  const actualHex = crypto.createHash("sha256").update(buffer).digest("hex");
  const expectedBuf = Buffer.from(normalizedExpected, "utf8");
  const actualBuf = Buffer.from(actualHex, "utf8");
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    throw new Error(
      `Connector checksum verification failed (expected ${normalizedExpected}, got ${actualHex})`
    );
  }
  return actualHex;
}

/**
 * Run `<binaryPath> --version` and parse the semantic/calendar version.
 * @param {string} binaryPath
 * @param {Function} [execFileSyncImpl]
 * @returns {string|null}
 */
function getBinaryVersion(binaryPath, execFileSyncImpl = execFileSync) {
  if (!binaryPath) return null;
  try {
    const out = execFileSyncImpl(binaryPath, ["--version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 3000,
    });
    return parseVersionString(String(out || ""));
  } catch {
    return null;
  }
}

/**
 * Check if `cloudflared` is already installed on the system PATH.
 * @param {Function} [execFileSyncImpl]
 * @returns {string|null}
 */
function findSystemCloudflared(execFileSyncImpl = execFileSync) {
  try {
    execFileSyncImpl("cloudflared", ["--version"], { stdio: "ignore", timeout: 3000 });
    return "cloudflared";
  } catch {
    return null;
  }
}

function getMetadataPath(storageDir) {
  return path.join(storageDir, "bin", METADATA_FILENAME);
}

function readBinaryMetadata(storageDir, fsImpl = fs) {
  try {
    const metaPath = getMetadataPath(storageDir);
    if (!fsImpl.existsSync(metaPath)) return null;
    const parsed = JSON.parse(fsImpl.readFileSync(metaPath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeBinaryMetadata(storageDir, meta, fsImpl = fs) {
  const metaPath = getMetadataPath(storageDir);
  fsImpl.mkdirSync(path.dirname(metaPath), { recursive: true });
  fsImpl.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
}

/**
 * Inspect whether a runnable cloudflared binary comes from system PATH or `<userDir>/bin`,
 * along with its detected version.
 * @param {string} storageDir
 * @param {{ platform?: string, arch?: string, execFileSyncImpl?: Function, fsImpl?: object }} [options]
 * @returns {{ path: string|null, source: "system"|"managed"|"missing", version: string|null }}
 */
function resolveConnectorBinaryInfo(storageDir, options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const execFileSyncImpl = options.execFileSyncImpl || execFileSync;
  const fsImpl = options.fsImpl || fs;

  const systemBin = findSystemCloudflared(execFileSyncImpl);
  if (systemBin) {
    return {
      path: systemBin,
      source: "system",
      version: getBinaryVersion(systemBin, execFileSyncImpl),
    };
  }

  const { binName } = resolveBinaryUrl(platform, arch);
  const targetPath = path.join(storageDir, "bin", binName);
  if (fsImpl.existsSync(targetPath)) {
    const meta = readBinaryMetadata(storageDir, fsImpl);
    const liveVersion = getBinaryVersion(targetPath, execFileSyncImpl);
    return {
      path: targetPath,
      source: "managed",
      version: liveVersion || (typeof meta?.version === "string" ? meta.version : null),
    };
  }

  return {
    path: null,
    source: "missing",
    version: null,
  };
}

function moveFileReplacing(src, dest, fsImpl = fs) {
  try {
    fsImpl.renameSync(src, dest);
  } catch (err) {
    if (err && err.code === "EXDEV") {
      fsImpl.copyFileSync(src, dest);
      fsImpl.unlinkSync(src);
      return;
    }
    throw err;
  }
}

/**
 * Download, verify SHA-256 checksum, extract if needed, and smoke-test a cloudflared
 * binary inside a temporary staging directory before touching any active binary.
 */
async function downloadAndStageBinary(storageDir, logger = console, options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const execFileSyncImpl = options.execFileSyncImpl || execFileSync;
  const fsImpl = options.fsImpl || fs;
  const requireChecksum = options.requireChecksum !== false;
  const smokeCheck = options.smokeCheck !== false;
  const timeoutMs = options.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS;
  const maxBytes =
    typeof options.maxBytes === "number" && Number.isFinite(options.maxBytes) && options.maxBytes > 0
      ? options.maxBytes
      : MAX_CONNECTOR_DOWNLOAD_BYTES;

  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch API is unavailable to download connector");
  }

  const { url, binName, isTgz, sha256, version } = resolveBinaryUrl(
    platform,
    arch,
    options.manifest || null
  );

  validateConnectorAssetSpec(url, binName);

  if (requireChecksum && !sha256) {
    throw new Error("Pinned SHA-256 checksum is required to download connector");
  }

  const binDir = path.join(storageDir, "bin");
  const targetPath = path.join(binDir, binName);
  const stagingDir = path.join(
    binDir,
    `.staging-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  fsImpl.mkdirSync(stagingDir, { recursive: true });

  try {
    logger.info?.(`[NR Connect] Downloading connector${version ? ` (${version})` : ""}...`);
    const signal = createDownloadTimeoutSignal(timeoutMs);
    const response = await fetchImpl(url, {
      redirect: "follow",
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) {
      throw new Error(`Failed to download connector (${response.status} ${response.statusText})`);
    }

    const buffer = await readBoundedResponseBuffer(response, maxBytes);
    const verifiedSha256 = sha256
      ? verifySha256(buffer, sha256)
      : crypto.createHash("sha256").update(buffer).digest("hex");

    const stagedPath = path.join(stagingDir, binName);
    if (isTgz) {
      const archivePath = path.join(stagingDir, "cloudflared.tgz");
      fsImpl.writeFileSync(archivePath, buffer);
      try {
        execFileSyncImpl("tar", ["-xzf", archivePath, "-C", stagingDir], {
          stdio: "ignore",
          timeout: 15000,
        });
      } finally {
        if (fsImpl.existsSync(archivePath)) {
          fsImpl.unlinkSync(archivePath);
        }
      }
    } else {
      fsImpl.writeFileSync(stagedPath, buffer);
    }

    if (!fsImpl.existsSync(stagedPath)) {
      throw new Error("Connector binary was not found after extraction");
    }

    if (typeof fsImpl.lstatSync === "function") {
      const stat = fsImpl.lstatSync(stagedPath);
      if (stat && (stat.isSymbolicLink?.() || (typeof stat.isFile === "function" && !stat.isFile()))) {
        throw new Error("Connector binary must be a regular file");
      }
    }

    if (platform !== "win32") {
      fsImpl.chmodSync(stagedPath, 0o755);
    }

    let detectedVersion = version;
    if (smokeCheck) {
      const probed = getBinaryVersion(stagedPath, execFileSyncImpl);
      if (!probed) {
        throw new Error("Staged connector binary failed '--version' smoke check");
      }
      if (version && compareVersions(probed, version) !== 0) {
        throw new Error(
          `Staged connector version mismatch (expected ${version}, got ${probed})`
        );
      }
      detectedVersion = probed;
    }

    return {
      stagingDir,
      stagedPath,
      targetPath,
      version: detectedVersion,
      sha256: verifiedSha256,
    };
  } catch (err) {
    fsImpl.rmSync(stagingDir, { recursive: true, force: true });
    throw err;
  }
}

/**
 * Stop any active daemon, atomically swap the staged binary into `targetPath` with rollback
 * protection, and persist metadata.
 */
async function promoteStagedBinary({
  storageDir,
  stagingDir,
  stagedPath,
  targetPath,
  version,
  sha256,
  stopDaemon,
  platform = process.platform,
  fsImpl = fs,
}) {
  const backupPath = `${targetPath}.bak`;

  try {
    if (typeof stopDaemon === "function") {
      await stopDaemon();
    }

    if (fsImpl.existsSync(backupPath)) {
      fsImpl.rmSync(backupPath, { force: true });
    }

    if (fsImpl.existsSync(targetPath)) {
      moveFileReplacing(targetPath, backupPath, fsImpl);
    }

    try {
      moveFileReplacing(stagedPath, targetPath, fsImpl);
    } catch (swapErr) {
      if (fsImpl.existsSync(backupPath) && !fsImpl.existsSync(targetPath)) {
        try {
          moveFileReplacing(backupPath, targetPath, fsImpl);
        } catch {
          // Best-effort rollback
        }
      }
      throw swapErr;
    }

    if (platform !== "win32") {
      try {
        fsImpl.chmodSync(targetPath, 0o755);
      } catch {
        // Ignore chmod errors on read-only fs
      }
    }

    if (fsImpl.existsSync(backupPath)) {
      fsImpl.rmSync(backupPath, { force: true });
    }

    writeBinaryMetadata(
      storageDir,
      {
        version: version || null,
        sha256: sha256 || null,
        installedAt: new Date().toISOString(),
      },
      fsImpl
    );

    return targetPath;
  } finally {
    if (stagingDir) {
      fsImpl.rmSync(stagingDir, { recursive: true, force: true });
    }
  }
}

/**
 * Ensure a runnable cloudflared binary exists, preferring system PATH, then local storageDir,
 * and finally downloading a verified release from Cloudflare's official GitHub releases.
 * @param {string} storageDir
 * @param {{ info?: Function, warn?: Function, error?: Function }} [logger]
 * @param {{ fetchImpl?: Function, platform?: string, arch?: string, manifest?: object, execFileSyncImpl?: Function, fsImpl?: object, smokeCheck?: boolean }} [options]
 * @returns {Promise<string>}
 */
async function ensureCloudflaredBinary(storageDir, logger = console, options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const execFileSyncImpl = options.execFileSyncImpl || execFileSync;
  const fsImpl = options.fsImpl || fs;

  const systemBin = findSystemCloudflared(execFileSyncImpl);
  if (systemBin) {
    logger.info?.("[NR Connect] Using host-managed connector binary");
    return systemBin;
  }

  const { binName } = resolveBinaryUrl(platform, arch, options.manifest || null);
  const binDir = path.join(storageDir, "bin");
  const targetPath = path.join(binDir, binName);

  if (fsImpl.existsSync(targetPath)) {
    if (platform !== "win32") {
      try {
        fsImpl.chmodSync(targetPath, 0o755);
      } catch {
        // Ignore chmod errors if read-only
      }
    }
    logger.info?.("[NR Connect] Using cached connector binary");
    return targetPath;
  }

  const staged = await downloadAndStageBinary(storageDir, logger, options);
  await promoteStagedBinary({
    storageDir,
    ...staged,
    platform,
    fsImpl,
  });

  logger.info?.("[NR Connect] Connector binary ready");
  return targetPath;
}

/**
 * Download, verify, and atomically swap `<userDir>/bin/cloudflared[.exe]` to a new release.
 * Refuses to overwrite binaries installed on the system PATH.
 */
async function updateCloudflaredBinary(storageDir, logger = console, options = {}) {
  const platform = options.platform || process.platform;
  const execFileSyncImpl = options.execFileSyncImpl || execFileSync;
  const fsImpl = options.fsImpl || fs;

  const systemBin = findSystemCloudflared(execFileSyncImpl);
  if (systemBin) {
    return {
      updated: false,
      reason: "system_managed",
      binaryPath: systemBin,
      version: getBinaryVersion(systemBin, execFileSyncImpl),
    };
  }

  const staged = await downloadAndStageBinary(storageDir, logger, options);
  const binaryPath = await promoteStagedBinary({
    storageDir,
    ...staged,
    stopDaemon: options.stopDaemon,
    platform,
    fsImpl,
  });

  logger.info?.(
    `[NR Connect] Updated connector to ${staged.version || "latest"}`
  );

  return {
    updated: true,
    reason: "updated",
    binaryPath,
    version: staged.version,
    sha256: staged.sha256,
  };
}

module.exports = {
  CLOUDFLARED_BASE_URL,
  PINNED_CONNECTOR_MANIFEST,
  parseVersionString,
  compareVersions,
  resolveBinaryUrl,
  verifySha256,
  getBinaryVersion,
  findSystemCloudflared,
  readBinaryMetadata,
  writeBinaryMetadata,
  resolveConnectorBinaryInfo,
  downloadAndStageBinary,
  promoteStagedBinary,
  ensureCloudflaredBinary,
  updateCloudflaredBinary,
};
