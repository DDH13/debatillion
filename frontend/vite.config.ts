/// <reference types="vitest" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.VITE_API_TARGET || "http://localhost:8787";
  return {
    plugins: [react()],
    server: {
      port: 5183,
      strictPort: true,
      // The API is a Cloudflare Worker (`wrangler dev`, port 8787); the dev server proxies /v1 to it.
      proxy: { "/v1": { target, changeOrigin: true } },
    },
    preview: { port: 5183, strictPort: true, proxy: { "/v1": { target, changeOrigin: true } } },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/test/setup.ts"],
      css: false,
    },
  };
});
