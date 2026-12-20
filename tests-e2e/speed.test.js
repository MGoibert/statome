import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); await wait(2500); });
after(async () => { await ctx.browser.close(); });

/** Un roman en cours, de 300 pages dont 100 lues, avec les sessions données. En mémoire seulement. */
const scene = (page, sessions) => page.evaluate((list) => {
  window.closeModal();
  const month = new Date().toISOString().slice(0, 7);
  window.state.books = [{ id: 900001, title: "Roman témoin", author: "A", status: "En cours", format: "Broché", page_count: 300, current_page: 100, genres: ["Romance"], fantasy_subgenres: [], magazine_issues: [], pal_month: month }];
  window.state.sessions = list.map((s, i) => ({ id: `v${i}`, book_id: 900001, book_title: "Roman témoin", start_time: new Date(Date.now() - (i + 1) * 3600000).toISOString(), ...s }));
  window.state.selectedBookId = 900001;
}, sessions);

const text = async (page, tab, view) => {
  await page.evaluate((t) => window.switchTab(t), tab);
  if (tab === "stats") await page.evaluate(() => window.setStatsSubTab("rhythm"));
  await wait(300);
  return (await page.$eval(view, (e) => e.innerText)).replace(/\s+/g, " ");
};

test("lecture fragmentée seulement : c'est sa vitesse qui sert, nommée comme telle", async () => {
  const { page, errors } = ctx;
  await scene(page, [{ duration_minutes: 60, pages_read: 20, is_focused: false }]);
  assert.match(await text(page, "reading", "#view-reading"), /200 p\. restantes · environ 10h 00 à ton rythme \(20 p\/h\)/);
  assert.match(await text(page, "stats", "#view-stats"), /sur la base de ta vitesse en lecture fragmentée de 20,0 p\/h/);
  assert.deepEqual(errors, []);
});

test("sans aucune session chronométrée : pages restantes seulement, aucun temps ni vitesse inventés", async () => {
  const { page, errors } = ctx;
  await scene(page, []);
  let reading = await text(page, "reading", "#view-reading");
  assert.match(reading, /200 p\. restantes/);
  assert.doesNotMatch(reading, /rythme|p\/h|environ/);
  // Des lectures « Marque-page » (sans durée) ne donnent pas non plus de vitesse
  await scene(page, [{ duration_minutes: 0, pages_read: 30 }, { duration_minutes: 0, pages_read: 0 }]);
  reading = await text(page, "reading", "#view-reading");
  assert.doesNotMatch(reading, /rythme|p\/h|environ/);
  const rhythm = await text(page, "stats", "#view-stats");
  assert.doesNotMatch(rhythm, /Temps estimé|NaN|Infinity/);
  assert.deepEqual(errors, []);
});

test("avec des sessions Focus : elles priment", async () => {
  const { page, errors } = ctx;
  await scene(page, [{ duration_minutes: 60, pages_read: 50, is_focused: true }, { duration_minutes: 60, pages_read: 20, is_focused: false }]);
  assert.match(await text(page, "reading", "#view-reading"), /à ton rythme \(50 p\/h\)/);
  assert.match(await text(page, "stats", "#view-stats"), /sur la base de ta vitesse de 50,0 p\/h/);
  assert.deepEqual(errors, []);
});
