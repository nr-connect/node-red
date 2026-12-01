"use strict";

const path = require("path");

const WIDGET_SRC = {
  package: "@nr-connect/node-red",
  name: "ui-nr-connect-profile",
  src: "ui-nr-connect-profile.umd.js",
  path: path.resolve(__dirname, ".."),
  component: "UINrConnectProfile",
};

module.exports = function (RED) {
  function UINrConnectProfileNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    const placement = config.placement === "appbar" ? "appbar" : "group";
    const evts = {
      onAction: true,
    };
    let base = null;

    // Preserve client-emitted msg.topic ("push", "push_subscribed", "push_unsubscribed")
    // when Dashboard 2.0's onAction pipeline runs appendTopic().
    const baseConfig = {
      ...config,
      placement,
      topic: config.topic || "topic",
      topicType: config.topicType || "msg",
    };

    if (placement === "appbar") {
      base = RED.nodes.getNode(config.ui);
      if (!base) {
        node.error("No Dashboard 2.0 ui-base configured for app bar placement");
        return;
      }
      // Dashboard 2.0 renders UI-scoped widgets only when props.group and props.page are falsy.
      base.register(null, null, node, { ...baseConfig, group: "", page: "" }, evts);
    } else {
      const group = RED.nodes.getNode(config.group);
      if (!group) {
        node.error("No Dashboard 2.0 group configured");
        return;
      }
      group.register(node, { ...baseConfig, ui: "" }, evts);
      base = group.getBase();
    }

    // Ensure Dashboard 2.0 attaches external UMD metadata even when @nr-connect/node-red
    // is hoisted in npm workspaces or does not match the 'node-red-dashboard-2-' prefix filter.
    const registered = base?.ui?.widgets?.get?.(node.id);
    if (registered && !registered.src) {
      registered.src = { ...WIDGET_SRC };
    }

    node.on("close", (_removed, done) => {
      if (placement === "appbar") {
        base?.deregister?.(null, null, node);
      }
      done();
    });
  }

  RED.nodes.registerType("ui-nr-connect-profile", UINrConnectProfileNode);
};
