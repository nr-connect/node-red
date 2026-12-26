# Publishable Node-RED image with @nr-connect/node-red (from public npm) and
# the SHA-256 verified cloudflared connector pre-installed.
#
# Build locally: docker build -t nr-connect-nodered .

ARG NODE_RED_VERSION=latest
ARG NODE_RED_DIGEST=sha256:00fffe22270e5d7428240f1ba249dcb5ef7559e2744ffe0878d6d5eb94d032c8
FROM docker.io/nodered/node-red:${NODE_RED_VERSION}@${NODE_RED_DIGEST}

ARG PLUGIN_VERSION=latest
ARG PLUGIN_INTEGRITY=""
ARG CONNECTOR_MANIFEST_B64=""

LABEL org.opencontainers.image.title="NR Connect Node-RED" \
      org.opencontainers.image.description="Official Node-RED image with @nr-connect/node-red pre-installed for zero-config remote access, Dashboard 2.0 RBAC, webhooks, and push notifications." \
      org.opencontainers.image.source="https://github.com/nr-connect/node-red" \
      org.opencontainers.image.url="https://nr-connect.com" \
      org.opencontainers.image.documentation="https://nr-connect.com/docs/docker-headless" \
      org.opencontainers.image.licenses="MIT"

USER root

COPY entrypoint.sh /usr/local/bin/nr-connect-entrypoint.sh

# Patch base Alpine packages (busybox, ssl_client), fetch @nr-connect/node-red
# with strict SHA-512 SRI verification (zero runtime dependencies), and
# pre-install the SHA-256 verified cloudflared binary for the target arch.
RUN sed -i 's/\r$//' /usr/local/bin/nr-connect-entrypoint.sh \
  && chmod 755 /usr/local/bin/nr-connect-entrypoint.sh \
  && apk upgrade --no-cache \
  && PLUGIN_VERSION="${PLUGIN_VERSION}" PLUGIN_INTEGRITY="${PLUGIN_INTEGRITY}" CONNECTOR_MANIFEST_B64="${CONNECTOR_MANIFEST_B64}" node -e '
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");

async function main() {
  const version = (process.env.PLUGIN_VERSION || "latest").trim();
  const expectedIntegrity = (process.env.PLUGIN_INTEGRITY || "").trim();
  const metaUrl = `https://registry.npmjs.org/@nr-connect/node-red/${encodeURIComponent(version)}`;
  const metaRes = await fetch(metaUrl);
  if (!metaRes.ok) {
    throw new Error(`Failed to fetch package metadata (${metaRes.status}) from ${metaUrl}`);
  }
  const meta = await metaRes.json();
  const tarballUrl = meta?.dist?.tarball;
  const distIntegrity = meta?.dist?.integrity;
  if (typeof tarballUrl !== "string" || !tarballUrl.startsWith("https://registry.npmjs.org/@nr-connect/node-red/-/")) {
    throw new Error(`Unexpected tarball URL: ${tarballUrl}`);
  }
  if (typeof distIntegrity !== "string" || !distIntegrity.startsWith("sha512-")) {
    throw new Error(`Missing or invalid sha512 dist.integrity: ${distIntegrity}`);
  }
  if (expectedIntegrity && expectedIntegrity !== distIntegrity) {
    throw new Error(`PLUGIN_INTEGRITY mismatch: expected ${expectedIntegrity}, registry returned ${distIntegrity}`);
  }
  if (Object.keys(meta.dependencies || {}).length > 0) {
    throw new Error(`Expected @nr-connect/node-red to have zero runtime dependencies, found: ${Object.keys(meta.dependencies).join(", ")}`);
  }

  const tarRes = await fetch(tarballUrl);
  if (!tarRes.ok) {
    throw new Error(`Failed to download tarball (${tarRes.status}) from ${tarballUrl}`);
  }
  const buf = Buffer.from(await tarRes.arrayBuffer());
  const actualIntegrity = "sha512-" + crypto.createHash("sha512").update(buf).digest("base64");
  if (actualIntegrity !== distIntegrity) {
    throw new Error(`Tarball SHA-512 verification failed: expected ${distIntegrity}, got ${actualIntegrity}`);
  }

  const tmpTar = "/tmp/nr-connect-plugin.tgz";
  const destDir = "/usr/src/node-red/node_modules/@nr-connect/node-red";
  fs.writeFileSync(tmpTar, buf);
  try {
    fs.rmSync(destDir, { recursive: true, force: true });
    fs.mkdirSync(destDir, { recursive: true });
    execFileSync("tar", ["-xzf", tmpTar, "-C", destDir, "--strip-components=1"], { stdio: "inherit" });
  } finally {
    fs.rmSync(tmpTar, { force: true });
  }

  const pkgJsonPath = "/usr/src/node-red/package.json";
  if (fs.existsSync(pkgJsonPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
    pkg.dependencies = pkg.dependencies || {};
    pkg.dependencies["@nr-connect/node-red"] = meta.version;
    fs.writeFileSync(pkgJsonPath, JSON.stringify(pkg, null, 2) + "\n");
  }

  const { ensureCloudflaredBinary } = require(path.join(destDir, "lib", "binaryManager"));
  const rawB64 = (process.env.CONNECTOR_MANIFEST_B64 || "").trim();
  const manifest = rawB64 ? JSON.parse(Buffer.from(rawB64, "base64").toString("utf8")) : null;
  await ensureCloudflaredBinary("/usr/local", console, manifest ? { manifest } : {});
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
'

USER node-red

ENTRYPOINT ["/usr/local/bin/nr-connect-entrypoint.sh"]
