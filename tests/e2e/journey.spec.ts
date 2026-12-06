/**
 * Parcours complet d'un artisan, avec les vraies sources publiques :
 * inscription → secteur → synchronisation réelle → opportunités → fiche → CRM → carte → sources → export RGPD.
 */
import { expect, test } from "@playwright/test";

test("parcours artisan de bout en bout", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const email = `e2e-${Date.now()}@test.local`;

  // Inscription
  await page.goto("/register");
  await page.locator('input[name="companyName"]').fill("Électricité Test");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill("motdepasse-solide-1");
  await page.locator('input[name="acceptTerms"]').check();
  await page.getByRole("button", { name: /créer|inscri/i }).click();
  await expect(page).toHaveURL(/sectors/);
  await page.goto("/dashboard");
  await expect(page.getByText("Aucun secteur surveillé")).toBeVisible();

  // Création d'un secteur (commune d'Assas) : la synchronisation démarre aussitôt
  await page.goto("/sectors");
  await page.getByRole("button", { name: "Nouveau secteur" }).click();
  await page.getByPlaceholder("Montpellier Nord").fill("Assas E2E");
  await page.getByPlaceholder("Nom de commune, code INSEE ou code postal").fill("Assas");
  await page.getByRole("button", { name: /^Assas/ }).first().click();
  await page.getByRole("button", { name: "Créer et synchroniser" }).click();
  await expect(page.getByText("Assas E2E")).toBeVisible();

  // Attente de la fin de la synchronisation réelle (worker)
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(/^(Terminée|Terminée avec erreurs)$/)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 6 * 60_000, intervals: [5_000] });

  // Liste des opportunités
  await page.goto("/opportunities");
  const first = page.locator('a[href^="/opportunities/"]').first();
  await expect(first).toBeVisible();
  await first.click();

  // Fiche : score expliqué, faits, inconnues
  await expect(page.getByText(/Pourquoi ce score/)).toBeVisible();
  await expect(page.getByText("Faits vérifiés")).toBeVisible();
  await expect(page.getByText("Informations inconnues")).toBeVisible();

  // CRM : statut + note
  await page.getByRole("button", { name: "À contacter" }).click();
  await page.getByPlaceholder(/Compte rendu d'appel/).fill("Note de test E2E");
  await page.getByRole("button", { name: "Ajouter la note" }).click();
  await expect(page.getByText("Note de test E2E")).toBeVisible();
  await expect(page.getByText(/Statut : Nouveau → À contacter/)).toBeVisible();

  // Carte : chargement des points
  await page.goto("/map");
  await expect(page.getByText(/opportunités localisées/)).toBeVisible({ timeout: 30_000 });

  // Sources : Sitadel réellement connectée
  await page.goto("/sources");
  await expect(page.locator("text=Sitadel").first()).toBeVisible();
  await expect(page.getByText("Connectée").first()).toBeVisible();

  // Export RGPD
  const res = await page.request.get("/api/account/export");
  expect(res.status()).toBe(200);
  expect(Object.keys(await res.json())).toContain("opportunities");

  expect(errors).toEqual([]);
});
