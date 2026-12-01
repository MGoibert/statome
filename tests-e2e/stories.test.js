import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

async function slidesFor(page, mode) {
  await page.evaluate(() => window.closeModal());
  await page.evaluate((m) => window.exportWrapUpStory(m), mode);
  await page.waitForSelector("#story-carousel-track img", { timeout: 90000 });
  return page.$$eval("#story-carousel-track img", (els) => els.map((e) => ({ ok: e.src.startsWith("data:image/png"), len: e.src.length })));
}

for (const mode of ["month", "year"]) {
  test(`story ${mode === "month" ? "du mois" : "de l'année"} : 4 slides 1080×1920 sans erreur`, async () => {
    const { page, errors } = ctx;
    const slides = await slidesFor(page, mode);
    assert.equal(slides.length, 4);
    assert.ok(slides.every((s) => s.ok && s.len > 30000), JSON.stringify(slides));
    const size = await page.evaluate(() => new Promise((res) => {
      const img = new Image();
      img.onload = () => res([img.width, img.height]);
      img.src = document.querySelector("#story-carousel-track img").src;
    }));
    assert.deepEqual(size, [1080, 1920]);
    assert.deepEqual(errors, []);
  });
}

test("story : aucune donnée sur la période → message, pas de carrousel vide", async () => {
  const { page } = ctx;
  await page.evaluate(() => { window.closeModal(); window.state.sessions = []; window.state.books.forEach((b) => { b.status = "Bibliothèque"; b.finished_at = null; b.magazine_issues = []; }); });
  await page.evaluate(() => window.exportWrapUpStory("month"));
  await wait(1500);
  assert.equal(await page.$("dialog[open] #story-carousel-track"), null);
  assert.match(await page.$eval("#toast-host", (el) => el.innerText), /Rien à raconter/);
});

test("stats : un livre « Terminé » sans date de fin apparaît quand même dans les derniers livres terminés", async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    const b = window.state.books.find((x) => x.status === "Terminé") || window.state.books[0];
    window.state.books.push({ ...b, id: 987654, title: "Malice (test)", status: "Terminé", finished_at: null, parent_book_id: undefined, created_at: new Date().toISOString() });
    window.switchTab("stats");
    window.setStatsSubTab && window.setStatsSubTab("summary");
  });
  await wait(500);
  const html = await page.$eval("#view-stats", (el) => el.innerHTML);
  assert.match(html, /openBookDetailModal\(987654/);
  await page.evaluate(() => { window.state.books = window.state.books.filter((x) => x.id !== 987654); });
});

test("stats : boutons de story pour le mois précédent et l'année", async () => {
  const { page } = ctx;
  const labels = await page.$$eval("#view-stats .story-bar .btn", (els) => els.map((e) => e.innerText.trim()));
  const prev = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toLocaleDateString("fr-FR", { month: "long" });
  assert.ok(labels.some((l) => l.toLowerCase().includes(`story de ${prev}`)), labels.join(" | "));
  assert.ok(labels.some((l) => l.includes(`Story ${new Date().getFullYear()}`)), labels.join(" | "));
  await page.evaluate(() => window.exportWrapUpStory("month", 1));
  await wait(2500);
  const open = await page.evaluate(() => Boolean(document.querySelector("#modal-content canvas, #modal-content img")) || /Rien à raconter/.test(document.getElementById("toast-host")?.innerText || ""));
  assert.ok(open);
});
