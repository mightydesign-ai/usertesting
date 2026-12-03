import path from "node:path";

const __dirname = import.meta.dirname;
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // "server-only" throws outside Next's server bundle; unit tests run server code directly.
      "server-only": path.resolve(__dirname, "test/server-only-stub.ts"),
      "@usertest/core": path.resolve(__dirname, "packages/core/src/index.ts"),
      "@": path.resolve(__dirname, "apps/web/src"),
    },
  },
  test: {
    include: ["packages/**/*.test.ts", "apps/web/src/**/*.test.ts"],
    environment: "node",
  },
});
