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
  await page.goto(`${BASE_URL}/?connexion`, { waitUntil: "networkidle0" });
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

test("accessibilité : seuls les éléments ajoutés sont analysés (le chrono qui défile ne coûte rien)", async () => {
  const { page } = ctx;
  const r = await page.evaluate(async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    let calls = 0;
    // on compte les analyses de la PAGE ENTIÈRE : il ne doit plus y en avoir après le démarrage
    const orig = Element.prototype.querySelectorAll;
    Element.prototype.querySelectorAll = function (...a) { if (this === document.body) calls++; return orig.apply(this, a); };
    // un texte qui change toutes les 50 ms (comme le chrono)
    host.textContent = "0";
    for (let i = 1; i <= 10; i++) { host.textContent = String(i); await new Promise((res) => setTimeout(res, 20)); }
    // un élément cliquable ajouté : il est bien rendu accessible
    host.insertAdjacentHTML("beforeend", '<div class="lib-card" onclick="void 0">Carte</div>');
    await new Promise((res) => setTimeout(res, 100));
    const card = host.querySelector(".lib-card");
    const res = { calls, role: card.getAttribute("role"), tab: card.tabIndex };
    Element.prototype.querySelectorAll = orig;
    host.remove();
    return res;
  });
  assert.equal(r.calls, 0, "aucune analyse de la page entière");
  assert.equal(r.role, "button");
  assert.equal(r.tab, 0);
});

test("accessibilité : une pastille ou un onglet qui change d'état sans être reconstruit met à jour aria-pressed / aria-selected", async () => {
  const { page } = ctx;
  const r = await page.evaluate(async () => {
    const host = document.createElement("div");
    host.innerHTML = '<span class="chip-check" onclick="void 0">Fantasy</span><div role="tablist"><button class="pill active">A</button><button class="pill">B</button></div>';
    document.body.appendChild(host);
    await new Promise((res) => setTimeout(res, 150));
    const chip = host.querySelector(".chip-check");
    const before = chip.getAttribute("aria-pressed");
    chip.classList.add("selected");
    const tabs = host.querySelectorAll('[role="tab"]');
    tabs[0].classList.remove("active"); tabs[1].classList.add("active");
    await new Promise((res) => setTimeout(res, 150));
    const out = { before, after: chip.getAttribute("aria-pressed"), tabs: [...tabs].map((t) => t.getAttribute("aria-selected")) };
    host.remove();
    return out;
  });
  assert.deepEqual(r, { before: "false", after: "true", tabs: ["false", "true"] });
});
