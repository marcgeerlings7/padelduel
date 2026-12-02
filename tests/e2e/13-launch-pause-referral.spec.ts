import { test, expect } from "@playwright/test";
import { apiPost, login } from "./helpers";

// Lancering, pauze & groepslink (akkoord PO 2026-12-02). Eigen seed-data:
// - Regio Zwijndrecht in pre-launch (drempel 5, uiterlijk over 30 dagen) met
//   Eerste Opslag (user38/39) en Wacht Even (user40/41).
// - Pauze Paleis (user42/43) in Zwolle, zonder lopende uitdaging.
const PAUZE_PALEIS_ID = "00000000-0000-4000-8000-200000000021";
const NIEUW_TALENT_ID = "00000000-0000-4000-8000-200000000014";

test.describe("Lancering, pauze en groepslink", () => {
  test("pre-launch: teller zichtbaar en uitdagen pas na de opening", async ({ browser }) => {
    const playerContext = await browser.newContext();
    const player = await playerContext.newPage();
    await login(player, "user38@example.com");

    await expect(player.getByText("Zwijndrecht is nog niet open.")).toBeVisible();

    await player.goto("/ladder");
    await player.getByLabel("Regio").selectOption({ label: "Zwijndrecht" });
    const launch = player.getByRole("region", { name: "Zwijndrecht gaat binnenkort open" });
    await expect(launch).toContainText("Nog 3 duo's nodig");
    await expect(launch).toContainText("2 duo's ingeschreven");
    await expect(
      player.locator("tr", { hasText: "Wacht Even" }).getByRole("button", { name: "Uitdagen" }),
    ).toBeDisabled();

    // Admin opent de regio handmatig.
    const adminContext = await browser.newContext();
    const admin = await adminContext.newPage();
    await login(admin, "admin@example.com");
    await admin.goto("/admin/regions");
    await expect(admin.getByRole("heading", { name: "Lancering", level: 1 })).toBeVisible();
    await admin.locator("section", { hasText: "Zwijndrecht" }).getByRole("button", { name: "Nu openen" }).click();
    await admin.getByRole("button", { name: "Regio openen" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "Zwijndrecht is open." })).toBeVisible();

    await player.reload();
    await player.getByLabel("Regio").selectOption({ label: "Zwijndrecht" });
    await expect(player.getByRole("region", { name: "Zwijndrecht gaat binnenkort open" })).toHaveCount(0);
    await player.locator("tr", { hasText: "Wacht Even" }).getByRole("button", { name: "Uitdagen" }).click();
    await expect(player.getByText("Uitdaging verstuurd aan Wacht Even.")).toBeVisible();

    await playerContext.close();
    await adminContext.close();
  });

  test("pauze: gepauzeerd duo kan niet uitdagen, stoppen start de wachttijd", async ({ page }) => {
    await login(page, "user42@example.com");
    const card = page.locator("section", { hasText: "Pauze Paleis" });
    await expect(card).toContainText("Founding Duo");

    await card.getByRole("button", { name: "Pauze Paleis pauzeren" }).click();
    await card.getByLabel("Hoe lang?").selectOption({ label: "2 weken" });
    await card.getByRole("button", { name: "Pauze starten" }).click();
    await expect(card.getByText(/Gepauzeerd tot/)).toBeVisible();

    const blocked = await apiPost(page, "/api/challenges", {
      challengerDuoId: PAUZE_PALEIS_ID,
      challengedDuoId: NIEUW_TALENT_ID,
    });
    expect(blocked.status).toBe(400);
    expect(blocked.json).toMatchObject({ code: "challenger_paused" });

    await page.goto("/ladder");
    await page.getByLabel("Regio").selectOption({ label: "Zwolle" });
    await expect(page.getByText("Pauze Paleis is gepauzeerd.")).toBeVisible();
    await expect(page.locator("tr", { hasText: "Pauze Paleis" })).toContainText("Pauze");

    await page.goto("/dashboard");
    await card.getByRole("button", { name: "Pauze stoppen" }).click();
    await expect(card.getByText(/Gepauzeerd tot/)).toHaveCount(0);

    // Direct opnieuw pauzeren mag niet: de wachttijd loopt vanaf het stoppen.
    await card.getByRole("button", { name: "Pauze Paleis pauzeren" }).click();
    await card.getByRole("button", { name: "Pauze starten" }).click();
    await expect(card.getByRole("alert")).toContainText("weer pauzeren vanaf");
  });

  test("groepslink: aanmelden via de link toont de uitnodiging", async ({ browser }) => {
    const ownerContext = await browser.newContext();
    const owner = await ownerContext.newPage();
    await login(owner, "user40@example.com");
    const card = owner.getByRole("region", { name: "Jouw groepslink" });
    await expect(card).toContainText("Nog niemand aangemeld via jouw link.");
    const link = await card.getByLabel("Groepslink").inputValue();
    expect(link).toMatch(/\/register\?ref=[A-Z2-9]{8}$/);

    const guestContext = await browser.newContext();
    const guest = await guestContext.newPage();
    await guest.goto(link);
    await expect(guest.getByText("Je bent uitgenodigd via een groepslink.")).toBeVisible();
    await guest.getByLabel("Je naam").fill("Groeps Gast");
    await guest.fill('input[type="email"]', "groepsgast@example.com");
    await guest.fill('input[type="password"] >> nth=0', "SterkWachtwoord1");
    await guest.fill('input[type="password"] >> nth=1', "SterkWachtwoord1");
    await guest.getByRole("button", { name: "Account aanmaken" }).click();
    await expect(guest.getByText("Controleer je e-mail")).toBeVisible();

    // Dezelfde link blijft stabiel (code wordt één keer aangemaakt).
    await owner.reload();
    await expect(owner.getByRole("region", { name: "Jouw groepslink" }).getByLabel("Groepslink")).toHaveValue(link);

    await ownerContext.close();
    await guestContext.close();
  });
});
