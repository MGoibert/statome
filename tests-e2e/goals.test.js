/**
 * Objectifs et série : configuration (liste vide respectée, préférences), objectifs montrés sur l'écran Lecture,
 * objectif « jours de lecture », presets, bandeau compact et modale simplifiée.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
let original;
before(async () => {
  ctx = await launch();
  await login(ctx.page);
  await wait(2500);
  original = await ctx.page.evaluate(() => JSON.parse(JSON.stringify(window.getGoalsConfig())));
});
// Les objectifs du compte de démonstration sont remis comme avant (les autres tests en dépendent)
after(async () => {
  await ctx.page.evaluate(async (cfg) => {
    window.closeModal();
    window.state.goals.config = cfg;
    await window.saveGoalsConfigToServer(false);
  }, original);
  await ctx.browser.close();
});

const item = (id, metric, period, o = {}) => ({ id, enabled: true, metric, period, target: 10, label: id, ...o });

test("configuration : liste vide respectée, préférence d'affichage par défaut, défauts apaisés des nouveaux comptes", async () => {
  const { page, errors } = ctx;
  const r = await page.evaluate(() => {
    const n = window.normalizeGoalsConfig;
    return {
      empty: n({ config: { streak_mode: "weekly", items: [] } }).items.length,
      legacy: n({ config: { streak_mode: "daily", items: [{ id: "a", enabled: true, metric: "books", period: "year", target: 5 }] } }),
      fresh: n({ annual_books: 24, daily_minutes: 30, config: null, gentle_defaults: true }),
      old: n({ annual_books: 24, daily_minutes: 30, config: null })
    };
  });
  assert.equal(r.empty, 0, "« aucun objectif » n'est pas remplacé par les défauts");
  assert.equal(r.legacy.show_on_reading, true);
  assert.equal(r.legacy.items.length, 1);
  const yb = (cfg) => cfg.items.find((x) => x.id === "g_year_books");
  const dm = (cfg) => cfg.items.find((x) => x.id === "g_daily_min");
  assert.deepEqual([yb(r.fresh).target, dm(r.fresh).enabled, r.fresh.show_on_reading], [12, false, true]);
  assert.deepEqual([yb(r.old).target, dm(r.old).enabled, dm(r.old).pinned], [24, true, true], "comptes existants inchangés");
  assert.deepEqual(errors, []);
});

test("objectifs sur Lecture : épinglés seulement, repli pour les anciens réglages, pas d'objectif de temps sans chrono", async () => {
  const { page } = ctx;
  const ids = (cfg, timed) => page.evaluate((c, t) => window.readingBannerGoals(c, t).map((x) => x.id), cfg, timed);
  const books = item("livres", "books", "year", { pinned: true });
  const minutes = item("minutes", "minutes", "day", { pinned: true });
  assert.deepEqual(await ids({ items: [books, minutes] }, false), ["livres"], "pas de « 0/30 min » sans session chronométrée");
  assert.deepEqual(await ids({ items: [books, minutes] }, true), ["livres", "minutes"]);
  assert.deepEqual(await ids({ items: [{ ...books, pinned: false }, { ...minutes, pinned: false }] }, true), [], "zéro épinglé : aucune ligne");
  const noPin = [item("a", "books", "year"), item("b", "pages", "year"), item("c", "books", "month")];
  assert.deepEqual(await ids({ items: noPin }, true), ["a", "b"], "ancien réglage sans épingle : les deux premiers");
});

test("objectif « jours de lecture » : jours distincts, Marque-page compris ; presets sans doublon", async () => {
  const { page, errors } = ctx;
  const r = await page.evaluate(() => {
    const keep = window.state.sessions;
    const d = (dayOffset, h) => { const x = new Date(); x.setDate(x.getDate() - dayOffset); x.setHours(h, 0, 0, 0); return x.toISOString(); };
    const sameMonth = (iso) => iso.slice(0, 7) === new Date().toISOString().slice(0, 7);
    window.state.sessions = [
      { id: "g1", book_id: 1, start_time: d(0, 9), duration_minutes: 0, pages_read: 0 },
      { id: "g2", book_id: 1, start_time: d(0, 21), duration_minutes: 30, pages_read: 20 }
    ];
    const today = window.evaluateGoalItem({ metric: "days", period: "month", target: 12 });
    const yesterdayIso = d(1, 12);
    window.state.sessions.push({ id: "g3", book_id: 1, start_time: yesterdayIso, duration_minutes: 0, pages_read: 0, time_unknown: true });
    const withYesterday = window.evaluateGoalItem({ metric: "days", period: "month", target: 12 });
    window.state.sessions = keep;
    return { today: today.current, unit: today.unit, withYesterday: withYesterday.current, yesterdayInMonth: sameMonth(yesterdayIso) };
  });
  assert.equal(r.today, 1, "deux lectures le même jour = un jour");
  assert.equal(r.unit, "j.");
  assert.equal(r.withYesterday, r.yesterdayInMonth ? 2 : 1);

  // Presets : ajout, puis réactivation d'un objectif retiré sans doublon
  const cfg = await page.evaluate(() => {
    window.closeModal();
    window.addGoalPreset("days", "month");
    window.addGoalPreset("days", "month");
    const c = window.getGoalsConfig();
    const daily = c.items.find((x) => x.metric === "minutes" && x.period === "day");
    const n = c.items.length;
    if (daily) { daily.enabled = false; daily.target = 45; }
    window.addGoalPreset("minutes", "day");
    const after = window.getGoalsConfig();
    window.closeModal();
    return { days: after.items.filter((x) => x.metric === "days" && x.period === "month").length, sameCount: after.items.length === n,
      daily: after.items.find((x) => x.metric === "minutes" && x.period === "day") };
  });
  assert.equal(cfg.days, 1, "pas de doublon");
  assert.equal(cfg.sameCount, true, "réactivé, pas recréé");
  assert.deepEqual([cfg.daily.enabled, cfg.daily.target], [true, 45], "cible d'origine gardée");
  assert.deepEqual(errors, []);
});

test("bandeau compact : tient sur une ligne à 375 px ; écran zen sans bandeau, avec un lien vers les objectifs", async () => {
  const { page, errors } = ctx;
  await page.setViewport({ width: 375, height: 812, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluate(async () => {
    window.closeModal();
    const c = window.getGoalsConfig();
    c.streak_mode = "weekly";
    c.weekly_days_target = 7;
    c.show_on_reading = true;
    await window.saveGoalsConfigToServer(false);
    window.switchTab("reading");
  });
  await wait(300);
  const row = await page.$eval("#view-reading .rb-row", (el) => ({ h: el.getBoundingClientRect().height, sw: el.scrollWidth, cw: el.clientWidth, dots: el.querySelectorAll(".rb-dots i").length }));
  assert.equal(row.dots, 7);
  assert.ok(row.h < 48 && row.sw <= row.cw + 1, `une seule ligne sans débordement : ${JSON.stringify(row)}`);
  assert.ok((await page.$$("#view-reading .rb-goal")).length <= 2);
  // Écran zen
  await page.evaluate(async () => {
    const c = window.getGoalsConfig();
    c.show_on_reading = false;
    await window.saveGoalsConfigToServer(false);
    window.switchTab("reading");
  });
  await wait(300);
  const zen = await page.evaluate(() => ({ banner: Boolean(document.querySelector("#view-reading .rb")), link: document.querySelector("#view-reading .zen-goals-link")?.innerText }));
  assert.equal(zen.banner, false);
  // Sans livre en cours, l'écran Lecture n'a pas de barre d'actions : le lien n'y figure alors pas
  if (await page.$("#view-reading .zen-actions")) assert.match(zen.link || "", /Objectifs & série/);
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  assert.deepEqual(errors, []);
});

test("modale : objectifs actifs seulement, « Retirer » sans effacer, propositions puis « Avec le chrono », écran zen dans Préférences", async () => {
  const { page, errors } = ctx;
  await page.evaluate(async () => {
    const c = window.getGoalsConfig();
    c.show_on_reading = true;
    c.items = [
      { id: "g_year_books", enabled: true, pinned: true, metric: "books", period: "year", target: 12, label: "Livres cette année" },
      { id: "g_daily_min", enabled: false, pinned: false, metric: "minutes", period: "day", target: 30, label: "Lecture quotidienne" },
      { id: "g_custom_1", enabled: true, pinned: false, metric: "pages", period: "month", target: 400, label: "Pages par mois" }
    ];
    await window.saveGoalsConfigToServer(false);
    window.openGoalsModal("goals");
  });
  await wait(300);
  const text = await page.$eval("#modal-content", (el) => el.innerText);
  assert.match(text, /Ma série de lecture[\s\S]*Mes objectifs[\s\S]*Ajouter un objectif[\s\S]*Préférences/);
  assert.equal((await page.$$("#modal-content .goal-row-figures")).length, 2, "objectif inactif absent de la liste");
  assert.match(text, /Dans Stats uniquement/);
  // « Retirer » : désactivé et désépinglé, gardé dans la config
  await page.evaluate(() => window.removeGoalItem(0));
  await wait(200);
  const after = await page.evaluate(() => window.getGoalsConfig().items[0]);
  assert.deepEqual([after.id, after.enabled, after.pinned], ["g_year_books", false, false]);
  // Propositions : douces d'abord, puis « Avec le chrono » ; un objectif personnalisé se supprime
  await page.$eval(".goal-add-box", (d) => { d.open = true; });
  const presets = await page.$eval(".goal-add-box", (el) => el.innerText);
  assert.match(presets, /Livres cette année[\s\S]*Jours de lecture ce mois-ci[\s\S]*Avec le chrono[\s\S]*Minutes par jour/);
  assert.match(await page.$eval("#modal-content", (el) => el.innerText), /Supprimer/);
  // Plus aucun objectif : message apaisé
  await page.evaluate(() => { window.deleteGoalItem(2); });
  await wait(200);
  assert.match(await page.$eval("#modal-content", (el) => el.innerText), /Aucun objectif actif/);
  // Préférences : écran zen
  await page.evaluate(() => window.setShowOnReading(false));
  await wait(200);
  assert.equal(await page.evaluate(() => window.getGoalsConfig().show_on_reading), false);
  await page.evaluate(() => window.setShowOnReading(true));
  await page.evaluate(() => window.closeModal());
  assert.deepEqual(errors, []);
});
