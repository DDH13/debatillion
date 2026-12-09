import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside workerd (the Workers runtime) against a real local D1 database
// with the real migrations applied. The Worker is configured here rather than from
// wrangler.jsonc so tests don't need a built frontend for the assets binding.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        main: "./src/index.ts",
        miniflare: {
          compatibilityDate: "2026-12-01",
          d1Databases: ["DB"],
          bindings: {
            TEST_MIGRATIONS: migrations,
            ADMIN_KEY: "test-admin",
            ANSWER_SECONDS: "25",
            GRACE_SECONDS: "2",
            FUZZY_THRESHOLD: "0.55",
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/setup.ts"],
      testTimeout: 60_000,
    },
  };
});
