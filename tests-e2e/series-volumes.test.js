import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
let bookId;
before(async () => { ctx = await launch(); await login(ctx.page); await wait(2500); });
after(async () => {
  if (bookId) await ctx.page.evaluate((id) => window.apiCall("delete_book", { book_id: id }), bookId);
  await ctx.browser.close();
});

/** Catalogue simulé : 8 tomes parus, 150 + n pages. */
const fakeCatalog = (page) => page.evaluate(() => {
  const real = window.__realApiCall || window.apiCall;
  window.__realApiCall = real;
  window.apiCall = (action, ...rest) => (action === "saga_volumes"
    ? Promise.resolve({ ok: true, published: 8, volumes: Array.from({ length: 8 }, (_, i) => ({ series_volume: i + 1, title: "Série Test", page_count: 151 + i, source: "bnf", cover_url: "" })) })
    : real(action, ...rest));
});

const issues = (page) => page.evaluate((id) => window.state.books.find((b) => b.id === id).magazine_issues.map((i) => ({ n: i.number, p: i.page_count, est: Boolean(i.pages_estimated) })), bookId);
const line = (page) => page.$eval("#series-published-line", (e) => e.innerText.replace(/\s+/g, " "));
const toasts = (page) => page.evaluate(() => document.body.innerText);

async function addTome(page, num) {
  await page.evaluate((n) => { document.getElementById("mag-add-num").value = n; }, String(num));
  await page.evaluate((id) => { window.addMagazineIssue(id); }, bookId);
  await wait(900);
}

test("fiche d'une série : tomes lus et parus, remplis depuis le catalogue puis corrigeables", async () => {
  const { page, errors } = ctx;
  await fakeCatalog(page);
  bookId = await page.evaluate(async () => {
    const r = await window.apiCall("add_book", { title: "Série Test", series_name: "Série Test", format: "Série Manga / BD / Comics", page_count: 192, status: "En cours",
      magazine_issues: [{ id: "a", number: "1", status: "Terminé", page_count: 151 }, { id: "b", number: "2", status: "Terminé", page_count: 152 }] });
    await window.syncFromServer();
    return r.id;
  });
  await page.evaluate((id) => window.openBookDetailModal(id, "issues"), bookId);
  await page.waitForFunction(() => /8 parus/.test(document.getElementById("series-published-line")?.innerText || ""), { timeout: 8000 });
  assert.match(await line(page), /2 lus · 8 parus en français \(d'après le catalogue BnF\)/);

  await page.evaluate((id) => { window.editSeriesPublished(id); }, bookId);
  await page.waitForSelector("#ui-dialog-input");
  await page.$eval("#ui-dialog-input", (e) => { e.value = "10"; });
  await page.click('[data-ui="ok"]');
  await wait(500);
  assert.match(await line(page), /10 parus en français \(ta correction\)/);
  await page.evaluate(() => window.syncFromServer());
  assert.equal(await page.evaluate((id) => window.state.books.find((b) => b.id === id).volumes_published_manual, bookId), 10);
  assert.deepEqual(errors, []);
});

test("ajout d'un tome : pages réelles, doublon refusé, confirmation au-delà des tomes parus", async () => {
  const { page, errors } = ctx;
  await page.evaluate((id) => window.openBookDetailModal(id, "issues"), bookId);
  await addTome(page, 3);
  assert.deepEqual((await issues(page)).find((i) => i.n === "3"), { n: "3", p: 153, est: false });

  await addTome(page, "03");
  assert.match(await toasts(page), /Le tome 03 est déjà dans ta liste/);
  assert.equal((await issues(page)).length, 3);

  // Au-delà des 10 tomes indiqués : annuler n'ajoute rien, confirmer ajoute (pages estimées)
  await addTome(page, 11);
  assert.match(await toasts(page), /Le tome 11 n'est pas encore référencé : tu as indiqué 10 tomes parus/);
  await page.click('[data-ui="cancel"]');
  await wait(400);
  assert.equal((await issues(page)).length, 3);
  await addTome(page, 11);
  await page.click('[data-ui="ok"]');
  await wait(900);
  assert.deepEqual((await issues(page)).find((i) => i.n === "11"), { n: "11", p: 192, est: true });
  assert.match(await page.$eval("#modal-content", (e) => e.innerText), /≈192p/);

  // Bouton « Ajouter le T.4 (manquant) » : pages du catalogue
  await page.evaluate((id) => window.addNextGraphicTomeWithStatus(id, "À lire", "4"), bookId);
  assert.deepEqual((await issues(page)).find((i) => i.n === "4"), { n: "4", p: 154, est: false });
  await page.evaluate(() => { window.apiCall = window.__realApiCall; window.closeModal(); });
  assert.deepEqual(errors, []);
});
