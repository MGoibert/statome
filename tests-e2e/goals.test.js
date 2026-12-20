/**
 * Objectifs et série : configuration (liste vide respectée, préférences), objectifs montrés sur l'écran Lecture,
 * objectif « jours de lecture », presets, bandeau compact et modale simplifiée.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); await wait(2500); });
after(async () => {
  await ctx.page.evaluate(() => window.syncFromServer());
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
