/// <reference types="vitest/config" />
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // The browser tests use a separate cache so they never clash with a running dev server.
  cacheDir: process.env.JT_VITE_CACHE ?? "node_modules/.vite",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: {
    // The main chunk is the framework core (React, router, query, ~170 KB gzip).
    // three.js (~250 KB gzip) is split out and only loads on pages that show the network.
    chunkSizeWarningLimit: 1000,
  },
  server: {
    port: 5173,
    // Same-origin /api in dev so the session cookie just works.
    proxy: { "/api": { target: process.env.JT_API_URL ?? "http://127.0.0.1:8000", changeOrigin: false, ws: true } },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    exclude: ["e2e/**", "node_modules/**"],
    css: false,
    // Pages are lazy-loaded; the first test in a file can wait a while on a slower machine.
    testTimeout: 20_000,
  },
});
