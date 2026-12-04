import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait, timeFinishedBooks } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

async function slidesFor(page, mode) {
  await page.evaluate(() => window.closeModal());
  await timeFinishedBooks(page);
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

test("stats : « Terminé » sans date → daté par sa dernière session ; livre importé sans date ni session → aucune date inventée", async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    const b = window.state.books.find((x) => x.status === "Terminé") || window.state.books[0];
    // Malice : terminé sans date mais avec une session de lecture
    window.state.books.push({ ...b, id: 987654, title: "Malice (test)", status: "Terminé", finished_at: null, parent_book_id: undefined, created_at: "2020-01-01T00:00:00Z" });
    window.state.sessions.unshift({ id: "s-malice", book_id: 987654, start_time: new Date().toISOString(), end_time: new Date().toISOString(), duration_minutes: 20, pages_read: 10 });
    // Livre importé « déjà lu » : ni date, ni session, ajouté aujourd'hui
    window.state.books.push({ ...b, id: 987655, title: "Importé (test)", status: "Terminé", finished_at: null, parent_book_id: undefined, created_at: new Date().toISOString() });
    window.switchTab("stats");
    window.setStatsSubTab && window.setStatsSubTab("summary");
  });
  await wait(500);
  const html = await page.$eval("#view-stats", (el) => el.innerHTML);
  assert.match(html, /openBookDetailModal\(987654/, "Malice apparaît");
  assert.doesNotMatch(html, /openBookDetailModal\(987655/, "le livre importé n'est pas daté du jour de l'import");
  await page.evaluate(() => {
    window.state.books = window.state.books.filter((x) => x.id !== 987654 && x.id !== 987655);
    window.state.sessions = window.state.sessions.filter((x) => x.id !== "s-malice");
  });
});

test("stats : boutons de story pour le mois précédent et l'année", async () => {
  const { page } = ctx;
  const labels = await page.$$eval("#view-stats .story-bar .btn", (els) => els.map((e) => e.innerText.trim()));
  const prev = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toLocaleDateString("fr-FR", { month: "long" });
  assert.ok(labels.some((l) => l.toLowerCase().includes(`story de ${prev}`)), labels.join(" | "));
  // L'année en cours a sa carte « Ton bilan » (des livres y sont terminés) : pas de second bouton pour elle
  const year = new Date().getMonth() <= 1 ? new Date().getFullYear() - 1 : new Date().getFullYear();
  assert.match(await page.$eval("#view-stats .bilan-card", (e) => e.innerText), new RegExp(`Ton bilan ${year}`));
  assert.ok(!labels.some((l) => l === `Story ${year}`), labels.join(" | "));
  await page.evaluate(() => window.exportWrapUpStory("month", 1));
  await wait(2500);
  const open = await page.evaluate(() => Boolean(document.querySelector("#modal-content canvas, #modal-content img")) || /Rien à raconter/.test(document.getElementById("toast-host")?.innerText || ""));
  assert.ok(open);
});
