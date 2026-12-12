"use strict";

const { getRequestHeader } = require("./httpUtils");

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Detect whether a request carries any X-NR-Connect-* worker identity/signature headers.
 * Used to fail closed if signature verification fails instead of falling back to loopback bypass.
 *
 * @param {{ headers?: Record<string, string | string[] | undefined> }} req
 * @returns {boolean}
 */
function hasWorkerHeaders(req) {
  return Boolean(
    getRequestHeader(req, "x-nr-connect-signature") ||
      getRequestHeader(req, "x-nr-connect-user") ||
      getRequestHeader(req, "x-nr-connect-allowed-pages") ||
      getRequestHeader(req, "x-nr-connect-timestamp")
  );
}

function isWidgetAllowedInConfig(
  widget,
  permittedPageIds,
  permittedGroupIds,
  permittedDashboardIds
) {
  if (!widget || typeof widget !== "object") return false;
  const groupId = widget.props?.group || widget.group || "";
  const pageId = widget.props?.page || widget.page || "";
  const uiId = widget.props?.ui || widget.ui || "";

  if (groupId) {
    return permittedGroupIds.has(groupId);
  }
  if (pageId) {
    return permittedPageIds.has(pageId);
  }
  if (uiId) {
    if (permittedPageIds.size === 0) return false;
    return permittedDashboardIds.size === 0 || permittedDashboardIds.has(uiId);
  }
  return false;
}

function sanitizeMetaWysiwyg(meta, permittedPageIds) {
  if (!meta || typeof meta !== "object") return meta;
  const wysiwyg = meta.wysiwyg;
  if (!wysiwyg || typeof wysiwyg !== "object") return meta;
  if (!wysiwyg.page || permittedPageIds.has(wysiwyg.page)) return meta;

  return {
    ...meta,
    wysiwyg: {
      ...wysiwyg,
      enabled: false,
      page: null,
      editKey: null,
    },
  };
}

/**
 * Strip unpermitted pages, groups, and widgets from either a FlowFuse Dashboard 2.0
 * Socket.IO `ui-config` payload (object maps) or an array-shaped `/_setup` payload.
 * Never mutates the input payload.
 *
 * @param {object} payload
 * @param {string[]} allowedPages
 * @returns {object}
 */
function filterDashboardSetupPayload(payload, allowedPages) {
  if (!payload || typeof payload !== "object") return payload;
  if (!Array.isArray(allowedPages) || allowedPages.includes("*")) {
    return payload;
  }

  const allowedPageSet = new Set(allowedPages);
  const permittedDashboardIds = new Set();
  if (isPlainObject(payload.dashboards)) {
    for (const key of Object.keys(payload.dashboards)) {
      permittedDashboardIds.add(key);
    }
  } else if (Array.isArray(payload.dashboards)) {
    for (const dash of payload.dashboards) {
      if (dash?.id) permittedDashboardIds.add(dash.id);
    }
  }

  if (Array.isArray(payload.pages)) {
    const filteredPages = payload.pages.filter(
      (page) => page && allowedPageSet.has(page.id)
    );
    const permittedPageIds = new Set(filteredPages.map((page) => page.id));

    let filteredGroups = payload.groups;
    const permittedGroupIds = new Set();
    if (Array.isArray(payload.groups)) {
      filteredGroups = payload.groups.filter(
        (group) => group && permittedPageIds.has(group.page)
      );
      for (const group of filteredGroups) {
        if (group?.id) permittedGroupIds.add(group.id);
      }
    }

    let filteredWidgets = payload.widgets;
    if (Array.isArray(payload.widgets)) {
      filteredWidgets = payload.widgets.filter((widget) =>
        isWidgetAllowedInConfig(
          widget,
          permittedPageIds,
          permittedGroupIds,
          permittedDashboardIds
        )
      );
    }

    return {
      ...payload,
      ...(payload.meta
        ? { meta: sanitizeMetaWysiwyg(payload.meta, permittedPageIds) }
        : {}),
      pages: filteredPages,
      ...(Array.isArray(payload.groups) ? { groups: filteredGroups } : {}),
      ...(Array.isArray(payload.widgets) ? { widgets: filteredWidgets } : {}),
    };
  }

  if (isPlainObject(payload.pages)) {
    const filteredPages = {};
    const permittedPageIds = new Set();
    for (const [key, page] of Object.entries(payload.pages)) {
      const pageId = page?.id || key;
      if (allowedPageSet.has(pageId) || allowedPageSet.has(key)) {
        filteredPages[key] = page;
        permittedPageIds.add(key);
        if (page?.id) permittedPageIds.add(page.id);
      }
    }

    let filteredGroups = payload.groups;
    const permittedGroupIds = new Set();
    if (isPlainObject(payload.groups)) {
      filteredGroups = {};
      for (const [key, group] of Object.entries(payload.groups)) {
        if (group && permittedPageIds.has(group.page)) {
          filteredGroups[key] = group;
          permittedGroupIds.add(key);
          if (group.id) permittedGroupIds.add(group.id);
        }
      }
    }

    let filteredWidgets = payload.widgets;
    if (isPlainObject(payload.widgets)) {
      filteredWidgets = {};
      for (const [key, widget] of Object.entries(payload.widgets)) {
        if (
          isWidgetAllowedInConfig(
            widget,
            permittedPageIds,
            permittedGroupIds,
            permittedDashboardIds
          )
        ) {
          filteredWidgets[key] = widget;
        }
      }
    }

    return {
      ...payload,
      ...(payload.meta
        ? { meta: sanitizeMetaWysiwyg(payload.meta, permittedPageIds) }
        : {}),
      pages: filteredPages,
      ...(isPlainObject(payload.groups) ? { groups: filteredGroups } : {}),
      ...(isPlainObject(payload.widgets) ? { widgets: filteredWidgets } : {}),
    };
  }

  return payload;
}

function getUiBaseNodes(RED, explicitBaseId) {
  const seen = new Set();
  const bases = [];

  const addBaseById = (id) => {
    if (!id || seen.has(id) || typeof RED?.nodes?.getNode !== "function") return;
    const live = RED.nodes.getNode(id);
    if (live && !seen.has(live)) {
      seen.add(id);
      seen.add(live);
      bases.push(live);
    }
  };

  if (explicitBaseId) {
    addBaseById(explicitBaseId);
  }

  if (typeof RED?.nodes?.eachNode === "function") {
    try {
      RED.nodes.eachNode((n) => {
        if (n && n.type === "ui-base") {
          addBaseById(n.id);
        }
      });
    } catch {
      // RED.nodes.eachNode throws during early plugin load before activeFlowConfig is initialized.
    }
  }

  return bases;
}

function findPageIdForGroup(RED, bases, groupId) {
  for (const base of bases) {
    const group = base?.ui?.groups?.get?.(groupId);
    if (group?.page) return group.page;
  }
  const groupNode = RED?.nodes?.getNode?.(groupId);
  if (groupNode?.page) return groupNode.page;

  let resolved = null;
  if (typeof RED?.nodes?.eachNode === "function") {
    try {
      RED.nodes.eachNode((n) => {
        if (!resolved && n && n.id === groupId && n.type === "ui-group") {
          resolved = n.page || null;
        }
      });
    } catch {
      // Ignore uninitialized flow config
    }
  }
  return resolved;
}

/**
 * Determine whether a Dashboard 2.0 widget, group, or page ID is permitted for `allowedPages`.
 * Fails closed when `itemId` cannot be verified against a permitted page or UI-wide node.
 *
 * @param {object} RED
 * @param {string} itemId
 * @param {string[]} allowedPages
 * @returns {boolean}
 */
function isDashboardItemAllowed(RED, itemId, allowedPages) {
  if (!Array.isArray(allowedPages) || allowedPages.includes("*")) {
    return true;
  }
  if (typeof itemId !== "string" || !itemId) {
    return false;
  }

  const allowedSet = new Set(allowedPages);
  const bases = getUiBaseNodes(RED);

  for (const base of bases) {
    if (base?.ui?.pages?.has?.(itemId)) {
      return allowedSet.has(itemId);
    }
    if (base?.ui?.groups?.has?.(itemId)) {
      const group = base.ui.groups.get(itemId);
      return Boolean(group && allowedSet.has(group.page));
    }
    if (base?.ui?.widgets?.has?.(itemId)) {
      const widget = base.ui.widgets.get(itemId);
      const groupId = widget?.props?.group || widget?.group || "";
      const pageId = widget?.props?.page || widget?.page || "";
      const uiId = widget?.props?.ui || widget?.ui || "";
      if (groupId) {
        const page = findPageIdForGroup(RED, bases, groupId);
        return Boolean(page && allowedSet.has(page));
      }
      if (pageId) {
        return allowedSet.has(pageId);
      }
      if (uiId) {
        return allowedSet.size > 0;
      }
      return false;
    }
  }

  const node = RED?.nodes?.getNode?.(itemId);
  if (node) {
    if (node.type === "ui-page") {
      return allowedSet.has(node.id);
    }
    if (node.type === "ui-group") {
      return Boolean(node.page && allowedSet.has(node.page));
    }
    const groupId = node.group || "";
    const pageId = node.page || "";
    const uiId = node.ui || "";
    if (groupId) {
      const page = findPageIdForGroup(RED, bases, groupId);
      return Boolean(page && allowedSet.has(page));
    }
    if (pageId) {
      return allowedSet.has(pageId);
    }
    if (uiId) {
      return allowedSet.size > 0;
    }
    return false;
  }

  // Dashboard 2.0 BaselineLayout creates a built-in client notification widget with id "ui-notification".
  if (itemId === "ui-notification") {
    return true;
  }

  return false;
}

function isSocketRestricted(socket) {
  return (
    Array.isArray(socket?.nrConnectAllowedPages) &&
    !socket.nrConnectAllowedPages.includes("*")
  );
}

function isReadOnlySocket(socket) {
  return socket?.nrConnectUser?.role === "viewer";
}

const DASHBOARD_SOCKET_MAX_LIFETIME_MS = 30 * 60 * 1000;
const MUTATING_SOCKET_EVENTS = new Set([
  "widget-action",
  "widget-change",
  "widget-send",
  "ui-event",
  "ui-control",
]);

function attachSocketPacketGuard(socket, RED) {
  if (!socket || socket.__nrConnectPacketGuardAttached || typeof socket.use !== "function") {
    return;
  }
  socket.__nrConnectPacketGuardAttached = true;

  socket.use((packet, next) => {
    if (socket.__nrConnectExpiresAtMs && Date.now() >= socket.__nrConnectExpiresAtMs) {
      if (typeof socket.disconnect === "function") {
        queueMicrotask(() => socket.disconnect(true));
      }
      return next(new Error("Session expired"));
    }

    const event = Array.isArray(packet) ? packet[0] : null;
    if (typeof event !== "string") {
      return next();
    }

    if (isReadOnlySocket(socket) && event !== "widget-load") {
      if (MUTATING_SOCKET_EVENTS.has(event) || !event.startsWith("widget-load")) {
        return next(new Error("Forbidden: Viewer role is read-only."));
      }
    }

    if (isSocketRestricted(socket)) {
      const allowedPages = socket.nrConnectAllowedPages || [];
      if (event === "ui-event" || event === "ui-control") {
        if (allowedPages.length === 0) {
          return next(new Error("Forbidden: No permitted dashboard pages."));
        }
      } else if (
        event === "widget-action" ||
        event === "widget-change" ||
        event === "widget-send" ||
        event === "widget-load"
      ) {
        const itemId = Array.isArray(packet) ? packet[1] : null;
        if (!isDashboardItemAllowed(RED, itemId, allowedPages)) {
          return next(new Error("Forbidden: Access to this dashboard item is restricted."));
        }
      } else {
        const candidateId = Array.isArray(packet) ? packet[1] : null;
        if (typeof candidateId === "string" && candidateId) {
          if (!isDashboardItemAllowed(RED, candidateId, allowedPages)) {
            return next(new Error("Forbidden: Access to this dashboard item is restricted."));
          }
        } else if (allowedPages.length === 0) {
          return next(new Error("Forbidden: No permitted dashboard pages."));
        }
      }
    }

    return next();
  });
}

function sanitizeUiControlSection(RED, section, allowedPages) {
  if (!isPlainObject(section)) return section;
  const out = {};
  for (const [verb, ids] of Object.entries(section)) {
    if (Array.isArray(ids)) {
      out[verb] = ids.filter((id) =>
        isDashboardItemAllowed(RED, String(id), allowedPages)
      );
    } else {
      out[verb] = ids;
    }
  }
  return out;
}

function isPageNameForbidden(RED, pageName, allowedPages) {
  if (typeof pageName !== "string" || !pageName) return false;
  if (pageName === "+1" || pageName === "-1") return false;

  const allowedSet = new Set(allowedPages);
  const bases = getUiBaseNodes(RED);
  for (const base of bases) {
    if (!base?.ui?.pages) continue;
    for (const [id, page] of base.ui.pages.entries()) {
      if (page?.name === pageName) {
        return !allowedSet.has(page.id || id);
      }
    }
  }
  return false;
}

function sanitizeUiControlMessage(RED, msg, allowedPages) {
  if (!isPlainObject(msg) || !isPlainObject(msg.payload)) return msg;
  const payload = msg.payload;
  const nextPayload = { ...payload };
  let modified = false;

  if (
    (typeof payload.page === "string" &&
      isPageNameForbidden(RED, payload.page, allowedPages)) ||
    (typeof payload.tab === "string" &&
      isPageNameForbidden(RED, payload.tab, allowedPages))
  ) {
    delete nextPayload.page;
    delete nextPayload.tab;
    modified = true;
  }

  for (const key of ["pages", "tabs", "groups", "group", "widgets", "widget"]) {
    if (isPlainObject(payload[key])) {
      nextPayload[key] = sanitizeUiControlSection(RED, payload[key], allowedPages);
      modified = true;
    }
  }

  return modified ? { ...msg, payload: nextPayload } : msg;
}

function stripClientUserForBroadcast(payload) {
  if (Array.isArray(payload)) {
    let changed = false;
    const next = payload.map((item) => {
      const stripped = stripClientUserForBroadcast(item);
      if (stripped !== item) changed = true;
      return stripped;
    });
    return changed ? next : payload;
  }
  if (!isPlainObject(payload) || !isPlainObject(payload._client) || !("user" in payload._client)) {
    return payload;
  }
  const { user: _omit, ...restClient } = payload._client;
  return {
    ...payload,
    _client: restClient,
  };
}

/**
 * Wrap `socket.emit` idempotently so Dashboard 2.0 `ui-config` and widget/control broadcasts
 * respect the socket's `nrConnectAllowedPages` and never leak `_client.user` PII to other clients.
 *
 * @param {object} socket
 * @param {object} RED
 */
function wrapDashboardSocketEmit(socket, RED) {
  if (!socket || typeof socket.emit !== "function" || socket.__nrConnectEmitWrapped) {
    return;
  }

  socket.__nrConnectEmitWrapped = true;
  const originalEmit = socket.emit.bind(socket);

  socket.emit = function nrConnectFilteredEmit(event, ...args) {
    const restricted = isSocketRestricted(socket);

    if (event === "ui-config") {
      if (!restricted) {
        return originalEmit(event, ...args);
      }
      const nextArgs = [...args];
      if (nextArgs.length >= 2) {
        nextArgs[1] = filterDashboardSetupPayload(
          nextArgs[1],
          socket.nrConnectAllowedPages
        );
      }
      return originalEmit(event, ...nextArgs);
    }

    if (typeof event === "string") {
      const sep = event.indexOf(":");
      if (sep !== -1) {
        const prefix = event.slice(0, sep + 1);
        const itemId = event.slice(sep + 1);

        if (
          prefix === "msg-input:" ||
          prefix === "widget-load:" ||
          prefix === "widget-sync:"
        ) {
          if (
            restricted &&
            !isDashboardItemAllowed(RED, itemId, socket.nrConnectAllowedPages)
          ) {
            return true;
          }
          if (args.length >= 1) {
            const scrubbed = stripClientUserForBroadcast(args[0]);
            if (scrubbed !== args[0]) {
              const nextArgs = [...args];
              nextArgs[0] = scrubbed;
              return originalEmit(event, ...nextArgs);
            }
          }
          return originalEmit(event, ...args);
        } else if (prefix === "ui-control:" && restricted) {
          const nextArgs = [...args];
          if (nextArgs.length >= 1) {
            nextArgs[0] = sanitizeUiControlMessage(
              RED,
              nextArgs[0],
              socket.nrConnectAllowedPages
            );
          }
          return originalEmit(event, ...nextArgs);
        }
      }
    }

    return originalEmit(event, ...args);
  };
}

/**
 * Authenticate a Dashboard 2.0 Socket.IO socket from its handshake request headers,
 * populate `socket.nrConnectUser` / `socket.nrConnectAllowedPages` / `socketUserCache`,
 * enforce Require secure access, and wrap `socket.emit`.
 */
function authenticateDashboardSocket(socket, getPluginConfig, deps) {
  const {
    RED,
    socketUserCache,
    verifyWorkerHeaders,
    isLocalEscapeHatchActive,
    logger,
  } = deps;

  if (!socket) return { ok: true };
  if (socket.__nrConnectSocketAuthed) return { ok: true };

  const config = typeof getPluginConfig === "function" ? getPluginConfig() : null;
  if (!config || !config.sharedSecret || !config.tunnelId) {
    if (
      String(process.env.NR_CONNECT_REQUIRE_SECURE_ACCESS || "").trim() === "true" &&
      !isLocalEscapeHatchActive(socket.request, RED?.settings?.userDir)
    ) {
      return {
        ok: false,
        error: new Error("Service unavailable: Direct access disabled."),
      };
    }
    wrapDashboardSocketEmit(socket, RED);
    return { ok: true };
  }

  const req = socket.request;
  const verified = verifyWorkerHeaders(req, config);

  if (verified) {
    socket.__nrConnectSocketAuthed = true;
    socket.__nrConnectExpiresAtMs = Date.now() + DASHBOARD_SOCKET_MAX_LIFETIME_MS;
    socket.nrConnectUser = verified.user;
    socket.nrConnectAllowedPages = verified.allowedPages;
    socket.handshake = socket.handshake || {};
    socket.handshake.auth = socket.handshake.auth || {};
    socket.handshake.auth.user = verified.user;

    if (socketUserCache) {
      socketUserCache.set(socket.id, verified.user);
      socket.on?.("disconnect", () => {
        socketUserCache.delete(socket.id);
      });
    }

    attachSocketPacketGuard(socket, RED);
    wrapDashboardSocketEmit(socket, RED);
    return { ok: true };
  }

  if (hasWorkerHeaders(req)) {
    logger?.warn?.(
      "[NR Connect] Rejected Socket.IO connection with invalid or expired signature"
    );
    return {
      ok: false,
      error: new Error("Forbidden: Invalid or expired NR Connect signature."),
    };
  }

  if (
    config.requireSecureAccess &&
    !isLocalEscapeHatchActive(req, config.userDir)
  ) {
    return {
      ok: false,
      error: new Error(
        "Forbidden: Direct access disabled. Connect through NR Connect."
      ),
    };
  }

  socket.__nrConnectSocketAuthed = true;
  wrapDashboardSocketEmit(socket, RED);
  return { ok: true };
}

function collectBaseSockets(baseNode, seen = new Set(), sockets = []) {
  const uiShared = baseNode?.uiShared;
  if (uiShared?.connections && typeof uiShared.connections === "object") {
    for (const s of Object.values(uiShared.connections)) {
      if (s && !seen.has(s)) {
        seen.add(s);
        sockets.push(s);
      }
    }
  }
  const ioSockets = uiShared?.ioServer?.sockets?.sockets;
  if (ioSockets && typeof ioSockets.values === "function") {
    for (const s of ioSockets.values()) {
      if (s && !seen.has(s)) {
        seen.add(s);
        sockets.push(s);
      }
    }
  }
  return sockets;
}

function collectActiveSockets(RED, explicitBaseId) {
  const seen = new Set();
  const sockets = [];
  const bases = getUiBaseNodes(RED, explicitBaseId);
  for (const baseNode of bases) {
    collectBaseSockets(baseNode, seen, sockets);
  }
  return sockets;
}

function pruneSocketUserCache(RED, socketUserCache) {
  if (!socketUserCache || typeof socketUserCache.keys !== "function") return;
  const activeIds = new Set();
  for (const s of collectActiveSockets(RED)) {
    if (s?.id) activeIds.add(s.id);
  }
  for (const id of Array.from(socketUserCache.keys())) {
    if (!activeIds.has(id)) {
      socketUserCache.delete(id);
    }
  }
}

function enforceRequireSecureAccessOnSockets(RED, getPluginConfig, deps) {
  const config = typeof getPluginConfig === "function" ? getPluginConfig() : null;
  if (!config || !config.requireSecureAccess) return;
  const { isLocalEscapeHatchActive } = deps || {};
  for (const socket of collectActiveSockets(RED)) {
    if (!socket || socket.nrConnectUser) continue;
    const allowedLocal =
      typeof isLocalEscapeHatchActive === "function"
        ? isLocalEscapeHatchActive(socket.request, config.userDir)
        : false;
    if (!allowedLocal && typeof socket.disconnect === "function") {
      socket.disconnect(true);
    }
  }
}

/**
 * Attach Socket.IO auth & `ui-config` filtering middleware onto every Dashboard 2.0 `uiShared.ioServer`.
 */
function attachDashboardIoProtection(RED, getPluginConfig, deps, explicitBaseId) {
  const bases = getUiBaseNodes(RED, explicitBaseId);
  for (const baseNode of bases) {
    const uiShared = baseNode?.uiShared;
    const ioServer = uiShared?.ioServer;
    if (!ioServer) continue;

    if (!ioServer.__nrConnectProtected) {
      ioServer.__nrConnectProtected = true;
      if (typeof ioServer.use === "function") {
        ioServer.use((socket, next) => {
          const result = authenticateDashboardSocket(
            socket,
            getPluginConfig,
            { ...deps, RED }
          );
          if (!result.ok) {
            return next(result.error);
          }
          return next();
        });
      }
    }

    const activeSockets = collectBaseSockets(baseNode);

    for (const socket of activeSockets) {
      if (socket && !socket.__nrConnectSocketAuthed) {
        const result = authenticateDashboardSocket(socket, getPluginConfig, {
          ...deps,
          RED,
        });
        if (!result.ok && typeof socket.disconnect === "function") {
          socket.disconnect(true);
        }
      }
    }
  }
}

const USER_TARGET_IDENTITY_FIELDS = new Set(["userId", "email", "role", "name"]);
const USER_TARGET_ALLOWED_KEYS = new Set(["userId", "email", "role", "name", "photoUrl"]);

function hasUserTarget(msg) {
  if (!isPlainObject(msg) || !isPlainObject(msg._client)) {
    return false;
  }
  const user = msg._client.user;
  if (user === undefined || user === null) {
    return false;
  }
  if (typeof user === "string") {
    return user.trim().length > 0;
  }
  if (Array.isArray(user)) {
    return true;
  }
  if (isPlainObject(user)) {
    return Object.keys(user).length > 0;
  }
  return true;
}

function matchesFieldValue(actual, expected, caseInsensitive) {
  if (typeof actual !== "string" || actual.trim().length === 0) {
    return false;
  }
  const expectedList = Array.isArray(expected) ? expected : [expected];
  if (expectedList.length === 0) {
    return false;
  }
  const actualNorm = caseInsensitive ? actual.trim().toLowerCase() : actual.trim();
  return expectedList.some((entry) => {
    if (typeof entry !== "string" || entry.trim().length === 0) {
      return false;
    }
    const expectedNorm = caseInsensitive ? entry.trim().toLowerCase() : entry.trim();
    return expectedNorm === actualNorm;
  });
}

function matchesSingleUserTarget(connUser, target) {
  if (!isPlainObject(connUser)) {
    return false;
  }
  if (typeof target === "string") {
    const needle = target.trim();
    if (!needle) {
      return false;
    }
    return (
      matchesFieldValue(connUser.userId, needle, false) ||
      matchesFieldValue(connUser.email, needle, true)
    );
  }
  if (isPlainObject(target)) {
    for (const key of Object.keys(target)) {
      if (!USER_TARGET_ALLOWED_KEYS.has(key)) {
        return false;
      }
    }
    const identityEntries = [];
    for (const [key, value] of Object.entries(target)) {
      if (USER_TARGET_IDENTITY_FIELDS.has(key) && value !== undefined) {
        identityEntries.push([key, value]);
      }
    }
    if (identityEntries.length === 0) {
      return false;
    }
    return identityEntries.every(([key, expected]) =>
      matchesFieldValue(connUser[key], expected, key === "email" || key === "role")
    );
  }
  return false;
}

function matchesUserTarget(connUser, targetUser) {
  if (!isPlainObject(connUser)) {
    return false;
  }
  if (Array.isArray(targetUser)) {
    return (
      targetUser.length > 0 &&
      targetUser.some((entry) => matchesSingleUserTarget(connUser, entry))
    );
  }
  return matchesSingleUserTarget(connUser, targetUser);
}

/**
 * Build the `node-red-dashboard-2` plugin hooks object using Dashboard 2.0's actual hook contract.
 */
function createDashboardPluginHooks(deps) {
  const { RED, getPluginConfig, socketUserCache } = deps;

  const isConnPermittedForWidget = (conn, widgetId) => {
    if (!isSocketRestricted(conn)) return true;
    return isDashboardItemAllowed(RED, widgetId, conn.nrConnectAllowedPages);
  };

  const applyVerifiedClientUser = (conn, item) => {
    if (Array.isArray(item)) {
      return item.map((entry) => applyVerifiedClientUser(conn, entry));
    }
    if (!item || typeof item !== "object") return item;
    const user =
      conn?.nrConnectUser ||
      (conn?.id ? socketUserCache?.get?.(conn.id) : null);
    if (user) {
      item._client = {
        ...(item._client && typeof item._client === "object"
          ? item._client
          : {}),
        user,
      };
    } else if (item._client && typeof item._client === "object" && "user" in item._client) {
      const { user: _omit, ...restClient } = item._client;
      item._client = restClient;
    }
    return item;
  };

  return {
    onSetup: (config) => {
      attachDashboardIoProtection(RED, getPluginConfig, deps, config?.id);
      return {};
    },

    onAddConnectionCredentials: (conn, item) => {
      return applyVerifiedClientUser(conn, item);
    },

    onInput: (msg, send, done) => {
      if (
        msg?._client?.socketId &&
        msg._client.user === undefined &&
        socketUserCache?.has?.(msg._client.socketId)
      ) {
        msg._client.user = socketUserCache.get(msg._client.socketId);
      }
      if (typeof send === "function") {
        send(msg);
        if (typeof done === "function") done();
      }
      return msg;
    },

    onIsValidConnection: (conn, msg) => {
      if (!hasUserTarget(msg)) {
        return true;
      }
      const connUser =
        conn?.nrConnectUser || (conn?.id ? socketUserCache?.get?.(conn.id) : null);
      return Boolean(connUser && matchesUserTarget(connUser, msg._client.user));
    },

    onCanSaveInStore: (msg) => {
      return !hasUserTarget(msg);
    },

    onAction: (conn, id, msg) => {
      if (isReadOnlySocket(conn) || !isConnPermittedForWidget(conn, id)) {
        return null;
      }
      return applyVerifiedClientUser(conn, msg);
    },

    onChange: (conn, id, msg) => {
      if (isReadOnlySocket(conn) || !isConnPermittedForWidget(conn, id)) {
        return null;
      }
      return applyVerifiedClientUser(conn, msg);
    },

    onSend: (conn, id, msg) => {
      if (isReadOnlySocket(conn) || !isConnPermittedForWidget(conn, id)) {
        return null;
      }
      return applyVerifiedClientUser(conn, msg);
    },

    onLoad: (conn, id, msg) => {
      if (!isConnPermittedForWidget(conn, id)) {
        return null;
      }
      return msg;
    },
  };
}

module.exports = {
  hasWorkerHeaders,
  filterDashboardSetupPayload,
  isDashboardItemAllowed,
  stripClientUserForBroadcast,
  hasUserTarget,
  matchesUserTarget,
  wrapDashboardSocketEmit,
  authenticateDashboardSocket,
  attachDashboardIoProtection,
  pruneSocketUserCache,
  enforceRequireSecureAccessOnSockets,
  createDashboardPluginHooks,
};
