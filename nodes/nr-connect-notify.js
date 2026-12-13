"use strict";

const {
  getActiveConfig,
  onActiveConfigChange,
  sendPushNotification,
} = require("../lib/pushAgent");

const STATUS_RESET_MS = 5000;
const MAX_TTL_SECONDS = 2_419_200;
const MAX_EMAIL_RECIPIENTS = 200;
const MAX_EXTRA_DATA_KEYS = 50;
const MAX_EXTRA_DATA_STR_LEN = 2000;

function sanitizeExtraData(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const sanitized = {};
  let keyCount = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (keyCount >= MAX_EXTRA_DATA_KEYS) break;
    if (value === undefined || value === null) continue;
    const safeKey = String(key).slice(0, 200);
    if (!safeKey) continue;
    if (typeof value === "string") {
      sanitized[safeKey] = value.slice(0, MAX_EXTRA_DATA_STR_LEN);
      keyCount += 1;
    } else if (typeof value === "number" || typeof value === "boolean") {
      if (typeof value === "number" && !Number.isFinite(value)) continue;
      sanitized[safeKey] = value;
      keyCount += 1;
    } else {
      try {
        sanitized[safeKey] = JSON.stringify(value).slice(0, MAX_EXTRA_DATA_STR_LEN);
        keyCount += 1;
      } catch {
        // Skip unserializable values
      }
    }
  }
  return keyCount > 0 ? sanitized : null;
}

function evaluatePropertyAsync(RED, value, type, node, msg) {
  if (!type || type === "str") {
    return Promise.resolve(value ?? "");
  }
  return new Promise((resolve, reject) => {
    RED.util.evaluateNodeProperty(value, type, node, msg, (err, result) => {
      if (err) reject(err);
      else resolve(result);
    });
  });
}

function normalizeStringOrNull(val) {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed ? trimmed : null;
}

function parseEmailsList(raw) {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(raw.map((e) => String(e || "").trim().toLowerCase()).filter(Boolean))
    ).slice(0, MAX_EMAIL_RECIPIENTS);
  }
  if (typeof raw === "string") {
    return Array.from(
      new Set(
        raw
          .split(/[,;\n]+/)
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, MAX_EMAIL_RECIPIENTS);
  }
  return [];
}

const NODE_I18N_NS = "@nr-connect/node-red/nr-connect-notify:";

function tr(RED, key, fallback, params) {
  const fullKey = NODE_I18N_NS + key;
  let translated = null;
  if (RED && typeof RED._ === "function") {
    try {
      translated = RED._(fullKey, params || {});
    } catch {
      /* fall back to English default */
    }
  }
  let out = !translated || translated === fullKey || translated === key ? fallback : translated;
  if (params && typeof params === "object") {
    for (const [k, v] of Object.entries(params)) {
      out = out.split(`__${k}__`).join(String(v));
    }
  }
  return out;
}

async function buildNotificationPayload(RED, node, config, msg) {
  const override =
    msg && typeof msg.notification === "object" && msg.notification !== null
      ? msg.notification
      : {};

  const evaluatedTitle = await evaluatePropertyAsync(
    RED,
    config.title,
    config.titleType || "str",
    node,
    msg
  );
  const evaluatedBody = await evaluatePropertyAsync(
    RED,
    config.body || "payload",
    config.bodyType || "msg",
    node,
    msg
  );

  const rawTitle =
    override.title ??
    (normalizeStringOrNull(String(evaluatedTitle ?? "")) ||
      normalizeStringOrNull(msg?.topic) ||
      "Node-RED Alert");
  const title = String(rawTitle).trim() || "Node-RED Alert";

  let bodyStr = "";
  const rawBody = override.body ?? evaluatedBody;
  if (rawBody !== undefined && rawBody !== null) {
    bodyStr =
      typeof rawBody === "string"
        ? rawBody.trim()
        : JSON.stringify(rawBody);
  }
  if (!bodyStr) {
    throw new Error(tr(RED, "errors.emptyBody", "Notification body cannot be empty"));
  }

  const pageId = normalizeStringOrNull(override.pageId ?? msg?.pageId ?? config.pageId);
  const url = normalizeStringOrNull(override.url ?? config.url);
  const tag = normalizeStringOrNull(override.tag ?? config.tag);
  const icon = normalizeStringOrNull(override.icon ?? config.icon);
  const image = normalizeStringOrNull(override.image ?? config.image);

  const recipientOverride = override.emails ?? override.recipients ?? msg?.recipients;
  const parsedEmails = recipientOverride
    ? parseEmailsList(recipientOverride)
    : parseEmailsList(config.emails);

  let target = override.target || config.target || "all";
  if (recipientOverride && parsedEmails.length > 0 && !override.target) {
    target = "emails";
  }

  const requireInteraction =
    typeof override.requireInteraction === "boolean"
      ? override.requireInteraction
      : Boolean(config.requireInteraction);

  const urgency = override.urgency || config.urgency || "normal";

  const payload = {
    title: title.slice(0, 200),
    body: bodyStr.slice(0, 2000),
    target,
    requireInteraction,
    urgency,
  };

  if (pageId) payload.pageId = pageId;
  if (url) payload.url = url;
  if (tag) payload.tag = tag;
  if (icon) payload.icon = icon;
  if (image) payload.image = image;
  if (target === "emails") payload.emails = parsedEmails;
  if (
    typeof override.ttlSeconds === "number" &&
    Number.isFinite(override.ttlSeconds)
  ) {
    payload.ttlSeconds = Math.min(
      MAX_TTL_SECONDS,
      Math.max(0, Math.trunc(override.ttlSeconds))
    );
  }
  const safeData = sanitizeExtraData(override.data);
  if (safeData) {
    payload.data = safeData;
  }

  return payload;
}

module.exports = function (RED) {
  function NrConnectNotifyNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    let statusResetTimer = null;
    let closed = false;
    let inFlightCount = 0;

    const clearStatusResetTimer = () => {
      if (statusResetTimer) {
        clearTimeout(statusResetTimer);
        statusResetTimer = null;
      }
    };

    const refreshConnectionStatus = () => {
      if (closed || inFlightCount > 0) return;
      const active = getActiveConfig();
      if (!active || !active.rawToken) {
        node.status({
          fill: "yellow",
          shape: "ring",
          text: tr(RED, "status.notConnected", "not connected"),
        });
      } else {
        node.status({ fill: "blue", shape: "dot", text: tr(RED, "status.ready", "ready") });
      }
    };

    const scheduleStatusReset = () => {
      clearStatusResetTimer();
      if (closed) return;
      statusResetTimer = setTimeout(() => {
        statusResetTimer = null;
        refreshConnectionStatus();
      }, STATUS_RESET_MS);
      if (typeof statusResetTimer.unref === "function") {
        statusResetTimer.unref();
      }
    };

    refreshConnectionStatus();
    const unsubscribeConfigChange = onActiveConfigChange(() => {
      if (!statusResetTimer && inFlightCount === 0) {
        refreshConnectionStatus();
      }
    });

    node.on("close", () => {
      closed = true;
      clearStatusResetTimer();
      unsubscribeConfigChange();
    });

    node.on("input", async (msg, send, done) => {
      clearStatusResetTimer();
      const activeConfig = getActiveConfig();
      if (!activeConfig || !activeConfig.rawToken || !activeConfig.apiUrl) {
        const err = new Error(
          tr(RED, "errors.notConnected", "NR Connect is not connected to the portal")
        );
        if (!closed) {
          node.status({
            fill: "red",
            shape: "ring",
            text: tr(RED, "status.notConnected", "not connected"),
          });
          scheduleStatusReset();
        }
        if (done) done(err);
        else node.error(err, msg);
        return;
      }

      inFlightCount += 1;
      try {
        if (!closed) {
          node.status({ fill: "blue", shape: "ring", text: tr(RED, "status.sending", "sending...") });
        }
        const payload = await buildNotificationPayload(RED, node, config, msg);

        if (payload.target === "emails" && (!payload.emails || payload.emails.length === 0)) {
          const emptyResult = {
            ok: true,
            sentCount: 0,
            failedCount: 0,
            removedCount: 0,
            targetedUsersCount: 0,
          };
          inFlightCount = Math.max(0, inFlightCount - 1);
          if (!closed && inFlightCount === 0) {
            node.status({
              fill: "yellow",
              shape: "ring",
              text: tr(RED, "status.noRecipients", "no recipient emails"),
            });
            scheduleStatusReset();
          }
          send({ ...msg, pushResult: emptyResult });
          if (done) done();
          return;
        }

        const result = await sendPushNotification(activeConfig, payload);
        inFlightCount = Math.max(0, inFlightCount - 1);

        const sentCount = Number(result?.sentCount || 0);
        if (!closed && inFlightCount === 0) {
          if (sentCount > 0) {
            node.status({
              fill: "green",
              shape: "dot",
              text:
                sentCount === 1
                  ? tr(RED, "status.sentOne", "sent (1 device)")
                  : tr(RED, "status.sentMany", "sent (__count__ devices)", { count: sentCount }),
            });
          } else {
            node.status({
              fill: "yellow",
              shape: "ring",
              text: tr(RED, "status.noActiveDevices", "0 active devices"),
            });
          }
          scheduleStatusReset();
        }

        const outMsg = { ...msg, pushResult: result };
        send(outMsg);
        if (done) done();
      } catch (err) {
        inFlightCount = Math.max(0, inFlightCount - 1);
        if (!closed && inFlightCount === 0) {
          node.status({
            fill: "red",
            shape: "ring",
            text: (err?.message || tr(RED, "status.sendFailed", "send failed")).slice(0, 32),
          });
          scheduleStatusReset();
        }
        if (done) done(err);
        else node.error(err, msg);
      }
    });
  }

  RED.nodes.registerType("nr-connect-notify", NrConnectNotifyNode);
};

module.exports.buildNotificationPayload = buildNotificationPayload;
