/**
 * Écran Lecture : « Marque-page » (lecture notée sans chrono) et « Chrono », sans réglage ni question préalable.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
let bookId;
before(async () => {
  ctx = await launch();
  await login(ctx.page);
  await wait(2500);
  bookId = await ctx.page.evaluate(async () => {
    const r = await window.apiCall("add_book", { title: "Roman Marque-page", author: "A", page_count: 320, status: "En cours", current_page: 40 });
    await window.syncFromServer();
    return r.id;
  });
});
after(async () => {
  await ctx.page.evaluate((id) => window.apiCall("delete_book", { book_id: id }), bookId);
  await ctx.browser.close();
});

const showBook = (page) => page.evaluate((id) => {
  window.closeModal();
  window.resetTimer();
  window.state.selectedBookId = id;
  window.switchTab("reading");
}, bookId);
const sessionsOfBook = (page) => page.evaluate((id) => window.state.sessions.filter((s) => Number(s.book_id) === id)
  .map((s) => ({ dur: Number(s.duration_minutes), pages: Number(s.pages_read), day: new Date(s.start_time).toLocaleDateString("en-CA"), hour: new Date(s.start_time).getHours(), pph: Number(s.pages_per_hour) })), bookId);
const localDay = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString("en-CA"); };

test("au repos : deux cartes Marque-page et Chrono, sans cadran 00:00 ni Focus / Détente ; barre basse à 3 actions", async () => {
  const { page, errors } = ctx;
  await showBook(page);
  await wait(300);
  const v = await page.evaluate(() => ({
    choices: [...document.querySelectorAll("#view-reading .log-choice")].map((b) => b.innerText.replace(/\s+/g, " ").trim()),
    digits: Boolean(document.getElementById("live-timer-digits")),
    text: document.getElementById("view-reading").innerText,
    zen: [...document.querySelectorAll("#view-reading .zen-btn")].map((b) => b.innerText.trim())
  }));
  assert.deepEqual(v.choices, ["Marque-page Je note ma lecture du jour", "Chrono Je mesure ma lecture du début à la fin"]);
  assert.equal(v.digits, false);
  assert.doesNotMatch(v.text, /Focus|Détente|00:00/);
  assert.deepEqual(v.zen, ["Note", "Terminé", "Fiche"]);
  assert.deepEqual(errors, []);
});

test("Marque-page en 2 appuis : un jour lu, sans durée ni vitesse", async () => {
  const { page, errors } = ctx;
  await showBook(page);
  await page.click("#view-reading .log-choice:first-child");
  await page.waitForSelector("#bm-page");
  assert.match(await page.$eval("#modal-content", (e) => e.innerText), /Tu as lu \?[\s\S]*Aujourd'hui[\s\S]*Hier[\s\S]*Où en es-tu \?[\s\S]*facultatif/);
  await page.click("#modal-content .btn-primary");
  await wait(900);
  const s = await sessionsOfBook(page);
  assert.equal(s.length, 1);
  assert.deepEqual({ dur: s[0].dur, pages: s[0].pages, pph: s[0].pph, day: s[0].day }, { dur: 0, pages: 0, pph: 0, day: localDay(0) });
  assert.ok(s[0].hour <= 12, "midi (heure neutre), ou maintenant si on est le matin");
  assert.match(await page.evaluate(() => document.body.innerText), /Lecture notée/);
  // Le jour compte dans la série
  assert.equal(await page.evaluate(() => window.computeReadingStreakAndGoals().readToday), true);
  assert.deepEqual(errors, []);
});

test("Marque-page « Hier » en 3 appuis, avec une page : midi la veille, pages comptées, livre avancé", async () => {
  const { page, errors } = ctx;
  await showBook(page);
  await page.click("#view-reading .log-choice:first-child");
  await page.waitForSelector("#bm-page");
  await page.click('[data-bm-day="yesterday"]');
  await page.$eval("#bm-page", (e) => { e.value = "75"; });
  await page.click("#modal-content .btn-primary");
  await wait(900);
  const s = (await sessionsOfBook(page)).find((x) => x.day === localDay(-1));
  assert.ok(s, "session datée d'hier");
  assert.deepEqual({ dur: s.dur, pages: s.pages, hour: s.hour, pph: s.pph }, { dur: 0, pages: 35, hour: 12, pph: 0 });
  assert.equal(await page.evaluate((id) => window.state.books.find((b) => b.id === id).current_page, bookId), 75);
  // Historique de la fiche : « Lu », jamais « 0 min • 0 p/h »
  await page.evaluate((id) => window.openBookDetailModal(id, "sessions"), bookId);
  await wait(300);
  const hist = await page.$eval("#modal-content", (e) => e.innerText);
  assert.match(hist, /\+35 p\..*Lu/);
  assert.doesNotMatch(hist, /0 min|0 p\/h/);
  assert.deepEqual(errors, []);
});

test("Chrono en 1 appui ; « Lecture fragmentée » cochable pendant la session et reprise dans la validation", async () => {
  const { page, errors } = ctx;
  await showBook(page);
  await page.click("#view-reading .log-choice:nth-child(2)");
  await wait(300);
  assert.equal(await page.evaluate(() => window.state.timer.isRunning), true, "le chrono tourne après un seul appui");
  assert.ok(await page.$("#live-timer-digits"));
  assert.equal(await page.$eval(".fragment-pill", (b) => b.getAttribute("aria-pressed")), "false");
  await page.click(".fragment-pill");
  await wait(200);
  assert.equal(await page.evaluate(() => window.state.timer.isFocused), false);
  assert.match(await page.$eval(".timer-status", (e) => e.innerText), /fragmentée/);
  await page.evaluate(() => { window.state.timer.accumulatedSec = 600; });
  await page.$eval(".timer-controls .btn:not(.btn-warning)", (b) => b.click()); // Terminer
  await wait(300);
  assert.match(await page.$eval("#view-reading", (e) => e.innerText), /Enregistrer la session[\s\S]*Lecture fragmentée/);
  // Une nouvelle session repart en lecture continue
  await page.evaluate(() => window.resetTimer());
  await page.click("#view-reading .log-choice:nth-child(2)");
  await wait(200);
  assert.equal(await page.evaluate(() => window.state.timer.isFocused), true);
  await page.evaluate(() => window.resetTimer());
  assert.deepEqual(errors, []);
});

test("compte sans chrono : stats en jours lus et en pages, jamais « 0 min » ; objectifs existants inchangés", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => {
    window.closeModal();
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(12, 0, 0, 0); return d.toISOString(); };
    window.state.books = [{ id: 930001, title: "Sans chrono", author: "A", status: "En cours", format: "Broché", page_count: 300, current_page: 90, genres: ["Romance"], fantasy_subgenres: [], magazine_issues: [] }];
    window.state.sessions = [0, 1, 3].map((n) => ({ id: `u${n}`, book_id: 930001, book_title: "Sans chrono", start_time: day(n), duration_minutes: 0, pages_read: n === 1 ? 30 : 0, pages_per_hour: 0 }));
    window.switchTab("stats");
    window.setStatsSubTab("summary");
  });
  await wait(300);
  const summary = (await page.$eval("#view-stats", (e) => e.innerText)).replace(/\s+/g, " ");
  assert.match(summary, /\d+ jours? de lecture cette semaine/);
  assert.match(summary, /jours? lus? en \d{4}/);
  assert.match(summary, /Cette semaine/);
  assert.doesNotMatch(summary, /\b0 min\b|NaN/);
  await page.evaluate(() => { window.setStatsSubTab("calendar"); });
  await wait(300);
  assert.match(await page.$eval("#view-stats", (e) => e.innerText), /✓/);
  await page.evaluate(() => { window.setStatsSubTab("rhythm"); });
  await wait(300);
  assert.doesNotMatch(await page.$eval("#view-stats", (e) => e.innerText), /NaN|Infinity/);
  // Comptes existants : un réglage « Flamme » (quotidien) enregistré reste quotidien
  const kept = await page.evaluate(() => window.normalizeGoalsConfig({ annual_books: 20, daily_minutes: 30, config: { streak_mode: "daily", weekly_days_target: 4, items: [] } }));
  assert.equal(kept.streak_mode, "daily");
  // Compte ancien jamais configuré : défauts d'origine ; compte nouveau : Cosy, 3 jours, minutes non épinglées
  const legacy = await page.evaluate(() => window.normalizeGoalsConfig({ annual_books: 24, daily_minutes: 30, config: null }));
  assert.equal(legacy.streak_mode, "daily");
  const fresh = await page.evaluate(() => window.normalizeGoalsConfig({ annual_books: 24, daily_minutes: 30, config: null, gentle_defaults: true }));
  assert.deepEqual([fresh.streak_mode, fresh.weekly_days_target, fresh.items.find((x) => x.id === "g_daily_min").pinned], ["weekly", 3, false]);
  await page.evaluate(() => window.syncFromServer());
  assert.deepEqual(errors, []);
});
