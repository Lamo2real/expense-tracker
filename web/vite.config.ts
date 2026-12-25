import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

// Keeps the Host header, because the backend compares it with the Origin header.
const backend = { target: "http://localhost:8000", changeOrigin: false };

export default defineConfig({
  plugins: [preact()],
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    // The companies in a file of their own, which keeps its name, and so its place in every cache, until one of them changes.
    // public/sw.js knows it by this name.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: "catalogue", test: /\/src\/data\/catalogue\// }] } } },
  },
  server: { port: 5173, proxy: { "/api": backend, "/brand": backend } },
});
