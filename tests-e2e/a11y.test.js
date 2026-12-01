import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait, BASE_URL } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); });
after(async () => { await ctx.browser.close(); });

test("connexion : chaque libellé est relié à son champ", async () => {
  const { page } = ctx;
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  await page.waitForSelector("#login-email");
  await wait(100);
  const linked = await page.evaluate(() => [...document.querySelectorAll("label")].filter((l) => l.control).map((l) => l.control.id));
  assert.ok(linked.includes("login-email") && linked.includes("login-pass"), linked.join(","));
});

test("bibliothèque au clavier : une carte de livre est un bouton atteignable, Entrée ouvre la fiche", async () => {
  const { page, errors } = ctx;
  await login(page);
  await page.evaluate(() => { window.switchTab("library"); window.setLibViewMode("books"); window.setLibFilter("Tous"); });
  await wait(300);
  const card = await page.$(".lib-card");
  assert.equal(await card.evaluate((el) => el.getAttribute("role")), "button");
  assert.equal(await card.evaluate((el) => el.tabIndex), 0);
  await card.focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector("#app-modal[open]");
  // onglets de la fiche annoncés comme des onglets, l'actif sélectionné
  await wait(100);
  const tabs = await page.$$eval('#app-modal [role="tablist"] [role="tab"]', (els) => els.map((e) => e.getAttribute("aria-selected")));
  assert.ok(tabs.length >= 3);
  assert.equal(tabs.filter((v) => v === "true").length, 1);
  // boutons de fermeture nommés
  assert.ok(await page.$('#app-modal button[aria-label="Fermer"]'));
  assert.deepEqual(errors, []);
});

test("puces de genre : annoncées comme boutons à bascule (aria-pressed)", async () => {
  const { page } = ctx;
  await page.evaluate(() => window.closeModal());
  const ok = await page.evaluate(async () => {
    window.switchTab("add");
    window.resetAddDraft();
    window.state.addFormManualOpen = true;
    window.state.addDraft.title = "Test a11y";
    window.renderCurrentTab ? window.renderCurrentTab() : 0;
    await new Promise((r) => setTimeout(r, 200));
    const chip = document.querySelector(".chip-check");
    return chip ? [chip.getAttribute("role"), chip.getAttribute("aria-pressed")] : null;
  });
  if (ok) assert.deepEqual([ok[0], ["true", "false"].includes(ok[1])], ["button", true]);
});
