import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    root: path.resolve(__dirname, "../.."),
    testTimeout: 20000,
    include: [
      "apps/api/src/**/*.test.ts",
      "packages/shared/src/**/*.test.ts",
      "eval/**/*.test.ts",
      "apps/web/src/**/*.test.ts",
    ],
  },
});
