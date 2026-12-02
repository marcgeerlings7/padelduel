import { test, expect } from "@playwright/test";
import { apiPost, login } from "./helpers";

// Niet tegen jezelf spelen + badges zichtbaar op de ladder (verzoek PO
// 2026-12-02). Eigen seed-data in Zwolle: Eigen Team (user52/53) en Ander Team
// (user52/54) delen Yara; Vreemd Team (55/56) deelt niemand. Pomp Partners
// (e2e 14) won een set met 6-0 → Brilstopper.
const EIGEN_TEAM = "00000000-0000-4000-8000-200000000026";
const ANDER_TEAM = "00000000-0000-4000-8000-200000000027";

test.describe("Niet tegen jezelf spelen en badges op de ladder", () => {
  test("een duo met een gedeelde speler is niet uit te dagen", async ({ page }) => {
    await login(page, "user53@example.com");
    await page.goto("/ladder");
    await page.getByLabel("Regio").selectOption({ label: "Zwolle" });

    await expect(page.locator("tr", { hasText: "Ander Team" })).toBeVisible();
    await expect(
      page.locator("tr", { hasText: "Ander Team" }).getByRole("button", { name: "Uitdagen" }),
    ).toHaveCount(0);
    await expect(
      page.locator("tr", { hasText: "Vreemd Team" }).getByRole("button", { name: "Uitdagen" }),
    ).toBeVisible();

    const refused = await apiPost(page, "/api/challenges", { challengerDuoId: EIGEN_TEAM, challengedDuoId: ANDER_TEAM });
    expect(refused.status).toBe(400);
    expect(refused.json).toMatchObject({ code: "shared_player" });
  });

  test("badges van een duo zijn zichtbaar op de ladder", async ({ page }) => {
    await page.goto("/ladder");
    await page.getByLabel("Regio").selectOption({ label: "Zwolle" });
    await expect(page.locator("tr", { hasText: "Pomp Partners" })).toContainText("Brilstopper");
  });
});
