import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

const modalText = (page) => page.$eval("#modal-content", (el) => el.innerText);

test("objectifs : modes Flamme et Cosy (plus de « Souple »), jours par semaine en pastilles ; le niveau est dans Succès", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => { window.setGoalsStreakMode("daily"); });
  await wait(400);
  let text = await modalText(page);
  assert.doesNotMatch(text, /NIV\./, "le niveau quitte l'onglet Objectifs");
  assert.match(text, /Flamme/);
  assert.match(text, /Cosy/);
  assert.ok(!/Souple/.test(text), "l'ancien nom « Souple » ne doit plus apparaître");
  assert.match(text, /de suite/);

  // Passage en mode Cosy : paliers de semaines et jours par semaine
  await page.evaluate(() => window.setGoalsStreakMode("weekly"));
  await wait(400);
  text = await modalText(page);
  assert.match(text, /semaine/);
  assert.equal((await page.$$(".goal-days-pills .pill")).length, 7, "jours par semaine : pastilles 1 à 7");
  await page.evaluate(() => [...document.querySelectorAll(".goal-days-pills .pill")][4].click());
  await wait(300);
  assert.equal(await page.evaluate(() => window.getGoalsConfig().weekly_days_target), 5);
  assert.equal(await page.$eval(".goal-days-pills .pill.active", (el) => el.textContent.trim()), "5");
  assert.match(text, /Cette semaine : \d+ \/ \d+ jours lus/);
  assert.equal(await page.$eval(".mode-card.mode-weekly", (el) => el.getAttribute("aria-pressed")), "true");

  await page.evaluate(() => window.setGoalsStreakMode("daily"));
  await wait(300);
  assert.equal(await page.$eval(".mode-card.mode-daily", (el) => el.getAttribute("aria-pressed")), "true");
  await page.evaluate(() => window.openGoalsModal("achievements"));
  await wait(300);
  assert.match(await modalText(page), /NIV\./);
  assert.deepEqual(errors, []);
});

test("succès : onglet avec une vingtaine de badges, débloqués en premier", async () => {
  const { page } = ctx;
  await page.evaluate(() => window.openGoalsModal("achievements"));
  await wait(400);
  const badges = await page.$$eval(".badge", (els) => els.map((e) => e.classList.contains("on")));
  assert.ok(badges.length >= 20, `${badges.length} badges`);
  const firstLocked = badges.indexOf(false);
  assert.ok(firstLocked === -1 || badges.slice(firstLocked).every((x) => !x), "les badges débloqués passent en premier");
  assert.match(await modalText(page), /succès débloqués sur \d+/);
});

test("célébrations : rien d'annoncé la 1re fois, puis un toast pour un nouveau succès ou niveau", async () => {
  const { page } = ctx;
  await page.evaluate(() => { window.closeModal(); localStorage.removeItem("statome_game_seen_v1"); document.getElementById("toast-host")?.replaceChildren(); });
  await page.evaluate(() => window.checkGameProgress());
  assert.equal(await page.$$eval("#toast-host .toast", (e) => e.length), 0, "pas d'annonce lors de la mémorisation initiale");
  assert.ok(await page.evaluate(() => localStorage.getItem("statome_game_seen_v1")));

  // On « oublie » un succès et le niveau : ils sont redécouverts et annoncés
  await page.evaluate(() => {
    const seen = JSON.parse(localStorage.getItem("statome_game_seen_v1"));
    seen.badges = seen.badges.slice(1);
    seen.level = Math.max(0, seen.level - 1);
    localStorage.setItem("statome_game_seen_v1", JSON.stringify(seen));
    window.checkGameProgress();
  });
  await wait(300);
  const toasts = await page.$$eval("#toast-host .toast", (els) => els.map((e) => e.textContent));
  assert.ok(toasts.some((t) => /Succès débloqué/.test(t)), toasts.join(" | "));
  assert.ok(toasts.some((t) => /Niveau \d+ atteint/.test(t)), toasts.join(" | "));
  // Pas d'annonce en double
  await page.evaluate(() => { document.getElementById("toast-host").replaceChildren(); window.checkGameProgress(); });
  assert.equal(await page.$$eval("#toast-host .toast", (e) => e.length), 0);
});

test("écran Lecture : bandeau compact (série sur une ligne) ; le bandeau complet reste dans Stats", async () => {
  const { page } = ctx;
  await page.evaluate(() => { window.switchTab("reading"); });
  await wait(400);
  assert.ok(await page.$("#view-reading .rb.rb-compact.rb-flame, #view-reading .rb.rb-compact.rb-cosy"), "bandeau compact aux couleurs du mode");
  const banner = await page.$eval("#view-reading .rb-compact", (el) => ({ text: el.innerText, label: el.querySelector(".rb-row").getAttribute("aria-label") }));
  assert.match(banner.text, /Objectifs ›/);
  assert.doesNotMatch(banner.text, /niv|Quêtes|succès|record/i, "niveau, quêtes et succès quittent l'écran Lecture");
  assert.match(banner.label, /Étincelle|Flamme|Brasier|Éteinte|Fournaise|Volcan|Supernova|Croissant de lune|Première étoile|Étoile brillante|Étoile filante|Pleine lune|Lune complice|Voyage céleste/);
  // Stats → Rythme : le bandeau complet (niveau, quêtes, succès)
  await page.evaluate(() => { window.switchTab("stats"); window.setStatsSubTab("rhythm"); });
  await wait(400);
  const full = await page.$eval("#view-stats .rb", (el) => el.innerText);
  assert.match(full, /niv/i);
  assert.match(full, /Quêtes \d\/3/);
  assert.match(full, /\d+\/\d+ succès/);
});
