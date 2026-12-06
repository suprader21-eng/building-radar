import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { include: ["tests/integration/**/*.test.ts"], environment: "node", testTimeout: 600_000, hookTimeout: 600_000, fileParallelism: false },
});
