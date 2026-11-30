import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

test("série manga : onglet Tomes, session sur le tome actif, tome terminé", async () => {
  const { page, errors } = ctx;
  const id = await page.evaluate(async () => {
    const res = await window.apiCall("add_book", {
      title: "Frieren", author: "Kanehito Yamada", format: "Série Manga / BD / Comics", page_count: 190, status: "En cours",
      genres: ["Manga / BD & Graphique"],
      magazine_issues: [
        { id: "f1", number: "1", is_hs: false, status: "Terminé", page_count: 190, current_page: 190, finished_at: "2026-11-01" },
        { id: "f2", number: "2", is_hs: false, status: "En cours", page_count: 190, current_page: 20 }
      ]
    });
    await window.syncFromServer();
    return res.id;
  });
  await page.evaluate((bid) => window.openBookDetailModal(bid, "issues"), id);
  await wait(300);
  const html = await page.$eval("#modal-content", (el) => el.textContent);
  assert.match(html, /Tome/);

  // Session de lecture sur le tome 2 via le chrono, jusqu'à la dernière page
  await page.evaluate((bid) => {
    window.closeModal();
    window.switchTab("reading");
    window.selectActiveBook && window.selectActiveBook(bid);
    window.state.timer = { bookId: bid, isRunning: false, startTimeMs: null, accumulatedSec: 900, isFocused: true };
  }, id);
  await page.evaluate(() => window.switchTab("reading"));
  await wait(200);
  await page.evaluate(async (bid) => {
    const el = document.getElementById("val-new-page");
    if (el) el.value = 190;
    await window.confirmTimerSession(bid, 20);
  }, id);
  await wait(500);
  const vols = await page.evaluate((bid) => window.state.books.find((b) => b.id === bid).magazine_issues, id);
  const t2 = vols.find((v) => v.id === "f2");
  assert.equal(t2.status, "Terminé");
  const s = await page.evaluate((bid) => window.state.sessions.find((x) => x.book_id === bid), id);
  assert.equal(s.volume_key, "f2");
  assert.deepEqual(errors, []);
});
