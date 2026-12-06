import { defineConfig } from "@playwright/test";

// Démarre l'application (build de production) et le worker, puis joue le parcours utilisateur.
export default defineConfig({
  testDir: ".",
  outputDir: "./results",
  timeout: 8 * 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  use: { baseURL: "http://localhost:3000", trace: "off", screenshot: "only-on-failure", viewport: { width: 1440, height: 900 } },
  // Web et worker dans une même commande : la sonde de santé ne couvre que le web,
  // deux entrées séparées feraient croire à Playwright que le worker est déjà lancé.
  webServer: { command: "npm run worker & npm start", url: "http://localhost:3000/api/health", reuseExistingServer: false, timeout: 120_000, cwd: "../.." },
});
