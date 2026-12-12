"use strict";

const { spawn } = require("child_process");

const CHILD_ENV_ALLOWLIST = [
  "PATH",
  "Path",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "SYSTEMROOT",
  "SystemRoot",
  "TEMP",
  "TMP",
  "TMPDIR",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "NODE_EXTRA_CA_CERTS",
  "TZ",
  "LANG",
  "LC_ALL",
];

function buildSafeChildEnv(cfTunnelToken) {
  const childEnv = {};
  for (const key of CHILD_ENV_ALLOWLIST) {
    if (Object.prototype.hasOwnProperty.call(process.env, key) && process.env[key] !== undefined) {
      childEnv[key] = process.env[key];
    }
  }
  childEnv.TUNNEL_TOKEN = cfTunnelToken;
  return childEnv;
}

function sanitizeProcessError(err, binaryPath) {
  let msg = typeof err?.message === "string" ? err.message : String(err || "unknown error");
  if (typeof binaryPath === "string" && binaryPath) {
    msg = msg.split(binaryPath).join("connector");
  }
  msg = msg
    .replace(/cloudflared(?:\.exe)?/gi, "connector")
    .replace(/cloudflare/gi, "remote");
  return msg;
}

/**
 * Supervises a single `cloudflared` daemon child process with exponential backoff restarts.
 */
class TunnelDaemon {
  /**
   * @param {{
   *   binaryPath: string,
   *   cfTunnelToken: string,
   *   logger?: { info?: Function, warn?: Function, error?: Function, debug?: Function },
   *   onStatusChange?: (status: { state: string, detail?: string, pid?: number|null, lastError?: string|null }) => void,
   *   spawnImpl?: Function
   * }} opts
   */
  constructor(opts) {
    this.binaryPath = opts.binaryPath;
    this.cfTunnelToken = opts.cfTunnelToken;
    this.logger = opts.logger || console;
    this.onStatusChange = opts.onStatusChange || (() => {});
    this.spawnImpl = opts.spawnImpl || spawn;

    this.child = null;
    this.stopped = false;
    this.restartAttempts = 0;
    this.restartTimer = null;
    this.state = "idle";
  }

  setState(state, detail = "", lastError = null) {
    this.state = state;
    this.onStatusChange({
      state,
      detail,
      pid: this.child ? this.child.pid : null,
      lastError,
    });
  }

  start() {
    this.stopped = false;
    this._launchProcess();
  }

  _launchProcess() {
    if (this.stopped) return;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    this.setState("connecting", "Starting connector");

    const args = ["tunnel", "--no-autoupdate", "run"];
    const childEnv = buildSafeChildEnv(this.cfTunnelToken);

    const child = this.spawnImpl(this.binaryPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: childEnv,
    });

    this.child = child;
    let processExitedOrErrored = false;

    const handleLogLine = (chunk) => {
      const text = chunk.toString("utf8").trim();
      if (!text) return;
      for (const line of text.split(/\r?\n/)) {
        if (/Registered tunnel connection/i.test(line) || /Connection .* registered/i.test(line)) {
          this.restartAttempts = 0;
          this.setState("connected", "Remote connector connected");
        }
      }
    };

    child.stdout?.on("data", handleLogLine);
    child.stderr?.on("data", handleLogLine);

    child.on("error", (err) => {
      if (processExitedOrErrored) return;
      processExitedOrErrored = true;
      if (this.child === child) {
        this.child = null;
      }
      const safeMessage = sanitizeProcessError(err, this.binaryPath);
      this.logger.error?.(`[NR Connect] Connector process error: ${safeMessage}`);
      if (this.stopped) {
        this.setState("stopped", "Connector stopped");
        return;
      }
      this._scheduleRestart(safeMessage);
    });

    child.on("exit", (code, signal) => {
      if (processExitedOrErrored) return;
      processExitedOrErrored = true;
      if (this.child === child) {
        this.child = null;
      }
      if (this.stopped) {
        this.setState("stopped", "Connector stopped");
        return;
      }

      const reason = signal ? `signal ${signal}` : `exit code ${code}`;
      this.logger.warn?.(`[NR Connect] Connector exited unexpectedly (${reason})`);
      this._scheduleRestart(reason);
    });
  }

  _scheduleRestart(reason) {
    if (this.stopped) return;
    this.restartAttempts += 1;
    const delayMs = Math.min(30000, 1000 * Math.pow(2, Math.min(this.restartAttempts - 1, 5)));
    this.setState("reconnecting", `Restarting in ${Math.round(delayMs / 1000)}s (${reason})`, reason);
    this.restartTimer = setTimeout(() => {
      this._launchProcess();
    }, delayMs);
    if (typeof this.restartTimer.unref === "function") {
      this.restartTimer.unref();
    }
  }

  stop() {
    this.stopped = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.child && !this.child.killed) {
      try {
        this.child.kill("SIGTERM");
      } catch {
        // Ignore termination failure
      }
    }
    this.child = null;
    this.setState("stopped", "Connector stopped");
  }

  /**
   * Stop the supervised daemon and wait until the OS process exits so binary files
   * (especially on Windows) can be replaced cleanly without file-lock errors.
   * @param {number} [timeoutMs]
   * @returns {Promise<void>}
   */
  stopAndWait(timeoutMs = 5000) {
    this.stopped = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      this.child = null;
      this.setState("stopped", "Connector stopped");
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let settled = false;
      let killTimer = null;
      let forceFinishTimer = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (killTimer) clearTimeout(killTimer);
        if (forceFinishTimer) clearTimeout(forceFinishTimer);
        if (typeof child.off === "function") {
          child.off("exit", finish);
        } else if (typeof child.removeListener === "function") {
          child.removeListener("exit", finish);
        }
        this.child = null;
        this.setState("stopped", "Connector stopped");
        resolve();
      };

      if (typeof child.once === "function") {
        child.once("exit", finish);
      } else if (typeof child.on === "function") {
        child.on("exit", finish);
      }

      killTimer = setTimeout(() => {
        if (!settled) {
          try {
            child.kill("SIGKILL");
          } catch {
            // Ignore force-kill errors
          }
          forceFinishTimer = setTimeout(finish, 100);
        }
      }, timeoutMs);

      try {
        child.kill("SIGTERM");
      } catch {
        finish();
      }
    });
  }

  /**
   * Replace the supervised binary path cleanly and relaunch the daemon.
   * @param {string} newBinaryPath
   * @returns {Promise<void>}
   */
  async restartWithBinary(newBinaryPath) {
    await this.stopAndWait();
    if (newBinaryPath) {
      this.binaryPath = newBinaryPath;
    }
    this.restartAttempts = 0;
    this.start();
  }
}

/**
 * Convenience factory to spawn and immediately start a supervised cloudflared daemon.
 * @param {object} opts
 * @returns {TunnelDaemon}
 */
function spawnCloudflared(opts) {
  const daemon = new TunnelDaemon(opts);
  daemon.start();
  return daemon;
}

module.exports = {
  TunnelDaemon,
  spawnCloudflared,
};
