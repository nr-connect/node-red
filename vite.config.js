import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "./resources",
    emptyOutDir: true,
    lib: {
      entry: resolve(__dirname, "ui/profile.js"),
      name: "ui-nr-connect-profile",
      formats: ["umd"],
      fileName: (format) => `ui-nr-connect-profile.${format}.js`,
    },
    rollupOptions: {
      external: ["vue"],
      output: {
        globals: {
          vue: "Vue",
        },
      },
    },
  },
});
