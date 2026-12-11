"use strict";

const {
  verifyWorkerHeaders,
  isLocalEscapeHatchActive,
  installExpressInterceptor,
} = require("./lib/expressInterceptor");
const {
  attachDashboardIoProtection,
  pruneSocketUserCache,
  enforceRequireSecureAccessOnSockets,
  createDashboardPluginHooks,
} = require("./lib/dashboardRbac");
const {
  createConnectionManager,
  registerAdminRoutes,
} = require("./lib/connectionManager");
const { setActiveConfigProvider } = require("./lib/pushAgent");
const { installStatusEndpoint } = require("./lib/statusEndpoint");

module.exports = function (RED) {
  const socketUserCache = new Map();
  let uninstallStatusEndpoint = () => {};

  const dashboardDeps = {
    RED,
    getPluginConfig: () => manager.getActiveConfig(),
    socketUserCache,
    verifyWorkerHeaders,
    isLocalEscapeHatchActive,
    logger: RED?.log,
  };

  const manager = createConnectionManager({
    RED,
    onRequireSecureAccessEnabled: () => {
      enforceRequireSecureAccessOnSockets(
        RED,
        manager.getActiveConfig,
        dashboardDeps
      );
    },
  });
  setActiveConfigProvider(manager.getActiveConfig);

  const mountStatusEndpoint = () => {
    uninstallStatusEndpoint = installStatusEndpoint(RED, {
      getPluginConfig: manager.getActiveConfig,
      getRuntimeStatus: manager.getStatus,
    });
  };

  const onFlowsStarted = () => {
    pruneSocketUserCache(RED, socketUserCache);
    attachDashboardIoProtection(RED, manager.getActiveConfig, dashboardDeps);
    manager.handleFlowsStarted();
  };

  let shutdownCleanedUp = false;
  const handleProcessShutdown = () => {
    if (shutdownCleanedUp) return;
    shutdownCleanedUp = true;
    socketUserCache.clear();
    uninstallStatusEndpoint();
    manager.stop();
  };

  RED.server?.once?.("close", handleProcessShutdown);
  process.once("exit", handleProcessShutdown);

  // 1. Register Primary Node-RED Runtime Plugin
  RED.plugins.registerPlugin("nr-connect", {
    type: "nr-connect",
    onadd: function () {
      shutdownCleanedUp = false;
      setActiveConfigProvider(manager.getActiveConfig);
      RED.log?.info?.("[NR Connect] Runtime plugin initialized");
      installExpressInterceptor(RED, manager.getActiveConfig);
      mountStatusEndpoint();
      attachDashboardIoProtection(RED, manager.getActiveConfig, dashboardDeps);
      manager.init();
    },
    onremove: function () {
      RED.events?.off?.("flows:started", onFlowsStarted);
      RED.events?.removeListener?.("flows:started", onFlowsStarted);
      RED.server?.removeListener?.("close", handleProcessShutdown);
      process.removeListener?.("exit", handleProcessShutdown);
      setActiveConfigProvider(null);
      handleProcessShutdown();
    },
  });

  // 2. Register FlowFuse Dashboard 2.0 Auth & Page RBAC Hooks (Injects msg._client.user & enforces page access)
  RED.plugins.registerPlugin("nr-connect-d2-auth", {
    type: "node-red-dashboard-2",
    hooks: createDashboardPluginHooks(dashboardDeps),
  });

  // 3. Attach Dashboard Socket.IO Protection, Auto-Discover Dashboard Pages & Sync on Deploy
  RED.events?.on?.("flows:started", onFlowsStarted);

  // 4. Install Express Interceptor & Status Endpoint immediately if httpNode/server is already active
  installExpressInterceptor(RED, manager.getActiveConfig);
  mountStatusEndpoint();

  // 5. Expose /nr-connect/* Admin API Routes for Sidebar UI
  registerAdminRoutes(RED, manager);
};
