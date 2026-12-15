# Changelog

All notable changes to `@nr-connect/node-red` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.2] - 2026-12-15

### Fixed
- Kept connector download stall/total timers and `connect()` grace timers referenced until cleared in `finally`, preventing premature event-loop exit on Node 22.

## [1.3.1] - 2026-12-15

### Fixed
- Increased the connector `--version` verification probe timeout to 30 seconds (async, non-blocking) and sync probe timeouts to 15 seconds so slower 32-bit ARM devices (such as Victron Cerbo GX / Venus OS and older Raspberry Pi models) reliably pass startup checks without blocking the Node-RED event loop.
- Streamed connector downloads directly to disk while computing SHA-256 checksums incrementally to avoid ~75 MB peak memory buffering on RAM-constrained devices.
- Replaced the fixed 2-minute download timeout with a 60-second inactivity/stall timeout and a 15-minute overall ceiling, and bumped portal check-in timeout to 30 seconds for slow or high-latency connections.
- Prevented immediate duplicate connector downloads on startup failure and added exponential backoff (15 min up to 6 h cap) for automatic periodic retries on metered connections, while keeping manual **Check in now** immediate.
- Added a 15-second grace window to `POST /nr-connect/connect` so reverse-proxied setups (such as nginx's 60-second proxy timeout) return cleanly in `"preparing"` state and finish starting the connector in the background via live sidebar updates.

### Added
- Included a sanitized `connectorError` field and detailed probe failure reasons in **Copy diagnostics** (`GET /nr-connect/diagnostics`) to simplify troubleshooting without SSH log access.

## [1.3.0] - 2026-12-13

### Added
- Added Tier 1 localization (`en-US`, `de`, `fr`, `it`, `nl`) across the NR Connect Node-RED sidebar, `nr-connect-notify` and `ui-nr-connect-profile` node editors, and localized Node-RED HTML help docs.
- Added Tier 1 localization (`en`, `de`, `fr`, `it`, `nl`) for the FlowFuse Dashboard 2.0 profile widget (`ui-nr-connect-profile`), following the user's `__nr_connect_locale` cookie and browser language preferences.
- Added structured `errorCode` responses on `/nr-connect/*` admin routes so sidebar error banners render in the user's selected Node-RED editor language.

## [1.2.1] - 2026-12-12

### Security
- Passed Cloudflare tunnel tokens via the `TUNNEL_TOKEN` environment variable instead of CLI arguments.
- Enforced strict canonical HMAC V2 signature verification on `X-NR-Connect-Signature`, removed legacy `x-nr-connect-signature-v2` header aliasing, and enforced `admin` role checks on Node-RED admin routes and `/comms` WebSocket upgrades.
- Required HTTPS for portal `apiUrl` (except local development loopback) and restricted connector downloads to allowlisted GitHub Releases URLs.
- Failed closed on Cloudflare-proxied origin requests when signature verification fails or lockdown is disabled, and hardened Docker container defaults and entrypoint handling.

## [1.2.0] - 2026-12-10

### Added
- Registered `@nr-connect/node-red` as a FlowFuse Dashboard 2.0 Client Data authentication provider (`nr-connect-d2-auth` with `auth: true`) so it appears under **Dashboard 2.0 -> Client Data**.
- Added Dashboard 2.0 `onIsValidConnection` hook support for targeting outbound messages by `msg._client.user` (`email`, `userId`, `role`, `name`, string shorthand, and arrays) on widgets with **Accept Client Data** enabled.
- Added Dashboard 2.0 `onCanSaveInStore` hook to prevent user-targeted `msg._client.user` messages from being cached in shared global widget stores.

## [1.1.1] - 2026-12-10

### Fixed
- Redirect unauthenticated browser navigations on third-party proxy hosts (such as Render `*.onrender.com`) to the instance's secure NR Connect URL when Require secure access is enabled, while remaining fail-closed for APIs, invalid signatures, same-host requests, and disabled lockdown.

### Changed
- Extracted shared HTTP/request utilities, deduplicated UI/runtime helpers, added ESLint checks (`npm run lint`), and expanded open-source repository documentation and contribution templates.

## [1.1.0] - 2026-12-10

### Added
- Opt-in unauthenticated health check endpoint (`NR_CONNECT_HEALTH_PATH`) on `RED.server`.
- Automatic forwarding of `RENDER_EXTERNAL_URL` during portal check-in when hosted on Render web services.
- Branded SVG QR code generation and download (PNG/SVG) in the NR Connect sidebar (`/nr-connect/qr`).

### Security
- Hardened signature verification with strict timestamp replay windows, method/pathname binding, and removal of legacy signature fallback.
- Enforced Dashboard 2.0 page-level RBAC across `ui-config`, live broadcasts, widget actions, `_setup`, and `_debug` stores, and scrubbed user identity metadata from cross-client broadcasts.
- Enforced `admin` role checks on Editor HTTP routes and `/comms` WebSocket upgrades, and fail-closed verification when proxy or signature headers are present.
- Added bounded connector download limits, timeout signals, regular-file validation, and sanitized runtime error logs.

### Changed
- Default periodic portal sync interval set to 15 minutes (server-configurable with jitter) and debounced deploy syncs.
- Cleaned up `RED.server` listeners, timers, and socket caches cleanly on plugin unload and process shutdown.

## [1.0.7] - 2026-12-08

### Added
- Signed `/_nrc/status` probe endpoint on `RED.server` for runtime session diagnostics.
- Improved connector update recovery in the Node-RED sidebar when the connection drops briefly during a binary swap.

## [1.0.6] - 2026-12-05

### Added
- Self-hosted Node-RED `docker/` image definition with multi-arch support (`linux/amd64`, `linux/arm64`), SLSA provenance, and SBOM generation.

## [1.0.5] - 2026-12-02

### Changed
- Improved host-managed connector update messaging in the sidebar and error handling during transient network drops.

## [1.0.0] - 2026-11-28

### Added
- Initial public release of `@nr-connect/node-red` with zero-config remote access, FlowFuse Dashboard 2.0 multi-user authentication & page-level RBAC, public webhooks, and Web Push notifications (`nrc notify` and `nrc profile`).
