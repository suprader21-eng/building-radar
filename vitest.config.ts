import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    // Tests purs : aucune connexion n'est ouverte (postgres.js ne se connecte qu'au premier appel)
    env: { DATABASE_URL: "postgres://unused@localhost/unused", AUTH_SECRET: "test-secret-test-secret-test-secret-00" },
  },
});
