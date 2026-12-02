import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

export default defineConfig({
  base: "/nexrad-level3-viewer/",
  plugins: [nodePolyfills({ include: ["buffer", "process"] })],
  define: { global: "globalThis" },
  build: { target: "es2020", sourcemap: true }
});