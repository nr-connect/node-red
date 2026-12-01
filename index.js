"use strict";

const {
  verifyWorkerHeaders,
  isLocalEscapeHatchActive,
  installExpressInterceptor,
} = require("./lib/expressInterceptor");
const {
  attachDashboardIoProtection,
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
  const manager = createConnectionManager({ RED });
  setActiveConfigProvider(manager.getActiveConfig);
  let uninstallStatusEndpoint = () => {};

  const mountStatusEndpoint = () => {
    uninstallStatusEndpoint = installStatusEndpoint(RED, {
      getPluginConfig: manager.getActiveConfig,
      getRuntimeStatus: manager.getStatus,
    });
  };

  const dashboardDeps = {
    RED,
    getPluginConfig: manager.getActiveConfig,
    socketUserCache,
    verifyWorkerHeaders,
    isLocalEscapeHatchActive,
    logger: RED?.log,
  };

  // 1. Register Primary Node-RED Runtime Plugin
  RED.plugins.registerPlugin("nr-connect", {
    type: "nr-connect",
    onadd: function () {
      RED.log?.info?.("[NR Connect] Runtime plugin initialized");
      installExpressInterceptor(RED, manager.getActiveConfig);
      mountStatusEndpoint();
      attachDashboardIoProtection(RED, manager.getActiveConfig, dashboardDeps);
      manager.init();
    },
    onremove: function () {
      socketUserCache.clear();
      uninstallStatusEndpoint();
      manager.stop();
    },
  });

  // 2. Register FlowFuse Dashboard 2.0 Auth & Page RBAC Hooks (Injects msg._client.user & enforces page access)
  RED.plugins.registerPlugin("nr-connect-d2-auth", {
    type: "node-red-dashboard-2",
    hooks: createDashboardPluginHooks(dashboardDeps),
  });

  // 3. Attach Dashboard Socket.IO Protection, Auto-Discover Dashboard Pages & Sync on Deploy
  RED.events?.on?.("flows:started", () => {
    attachDashboardIoProtection(RED, manager.getActiveConfig, dashboardDeps);
    manager.handleFlowsStarted();
  });

  // 4. Install Express Interceptor & Status Endpoint immediately if httpNode/server is already active
  installExpressInterceptor(RED, manager.getActiveConfig);
  mountStatusEndpoint();

  // 5. Expose /nr-connect/* Admin API Routes for Sidebar UI
  registerAdminRoutes(RED, manager);
};
