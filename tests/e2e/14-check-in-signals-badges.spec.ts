import { test, expect } from "@playwright/test";
import { apiPost, login } from "./helpers";

// QR-check-in, signalen en badges (akkoord PO 2026-12-02). Eigen seed-data in
// regio Zwolle (users 44-51, duo's 22-25):
// - QR Queens (user44) vs. Scan Squad (user46): geaccepteerde challenge.
// - Pomp Partners (user48) vs. Punt Pakkers (user50): vier bevestigde
//   wedstrijden, om beurten gewonnen, zonder check-in.
test.describe("QR-check-in, signalen en badges", () => {
  test("check-in: het ene duo toont de code, het andere scant hem", async ({ browser }) => {
    const hostContext = await browser.newContext();
    const host = await hostContext.newPage();
    await login(host, "user44@example.com");
    await host.goto("/challenges");
    const hostCard = host.locator("li", { hasText: "vs. Scan Squad" });
    await hostCard.getByRole("switch").click(); // zonder locatie
    await hostCard.getByRole("button", { name: "Toon QR-code" }).click();
    const codeText = hostCard.getByTestId("check-in-code");
    await expect(codeText).toHaveText(/^[A-Z2-9]{6}$/);
    await expect(hostCard.getByRole("img", { name: /QR-code voor check-in/ })).toBeVisible();
    const code = (await codeText.textContent())!.trim();

    // Het eigen duo kan zijn eigen code niet inwisselen.
    const own = await apiPost(host, "/api/check-in", { code });
    expect(own.status).toBe(400);
    expect(own.json).toMatchObject({ code: "same_duo" });

    // De tegenstander scant de QR: de camera opent /check-in?code=…
    const guestContext = await browser.newContext();
    const guest = await guestContext.newPage();
    await login(guest, "user46@example.com");
    await guest.goto(`/check-in?code=${code}`);
    await expect(guest.getByRole("status").filter({ hasText: "Ingecheckt" })).toBeVisible();

    await host.reload();
    await expect(host.locator("li", { hasText: "vs. Scan Squad" })).toContainText("Op de baan ingecheckt");

    // Een tweede keer inwisselen kan niet.
    const again = await apiPost(guest, "/api/check-in", { code });
    expect(again.status).toBe(400);

    await hostContext.close();
    await guestContext.close();
  });

  test("signalen: beheerder ziet steeds dezelfde tegenstander zonder check-in", async ({ page }) => {
    await login(page, "admin@example.com");
    await page.goto("/admin/signals");
    await expect(page.getByRole("heading", { name: "Signalen", level: 1 })).toBeVisible();
    const signal = page
      .locator("li")
      .filter({ hasText: "Steeds dezelfde tegenstander" })
      .filter({ hasText: "Pomp Partners" });
    await expect(signal).toContainText("Punt Pakkers");
    await expect(signal).toContainText("Hoog");
    await expect(signal).toContainText("4 wedstrijden tegen elkaar");
  });

  test("badges: dashboard en profiel tonen behaalde badges en voortgang", async ({ page }) => {
    await login(page, "user48@example.com");
    const strip = page.getByRole("link", { name: /Jouw badges/ });
    await expect(strip).toBeVisible();
    await strip.click();
    await page.waitForURL("**/profile#badges");

    const section = page.getByRole("region", { name: "Badges" });
    await expect(section.locator("li[data-earned]", { hasText: "Founding Duo" })).toBeVisible();
    const next = section.locator("li", { hasText: "Op dreef" });
    await expect(next).toContainText("nog niet behaald");
    await expect(next).toContainText("4 / 10");
  });
});
