import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait, timeFinishedBooks } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

async function goToAdd(page) {
  await page.evaluate(() => { window.closeModal(); window.switchTab("add"); window.setAddMode("camera"); window.resetAddDraft(); });
  await wait(300);
}

test("scanner : un ISBN connu remplit la fiche", async () => {
  const { page, errors } = ctx;
  await goToAdd(page);
  await page.evaluate(() => window.handleDetectedIsbn("9782070584628"));
  await page.waitForFunction(() => window.state.addDraft.title && window.state.addDraft.title.length > 3, { timeout: 40000 });
  await wait(500);
  assert.ok(await page.$("#add-title"), "le formulaire est affiché");
  const title = await page.$eval("#add-title", (el) => el.value);
  assert.match(title, /harry potter/i);
  assert.ok(!/Goodreads|⏳/.test(title), title);
  assert.equal(await page.$eval("#add-isbn", (el) => el.value), "9782070584628");
  assert.deepEqual(errors, []);
});

test("scanner : un ISBN inconnu garde la fiche affichée, avec le code, à compléter", async () => {
  const { page, errors } = ctx;
  await goToAdd(page);
  await page.evaluate(() => window.handleDetectedIsbn("9780000000002"));
  await page.waitForFunction(() => window.state.addFormManualOpen === true && window.state.lastScannedCode === "9780000000002", { timeout: 40000 });
  await wait(2500);
  assert.ok(await page.$("#add-title"), "le formulaire doit rester affiché");
  assert.equal(await page.$eval("#add-isbn", (el) => el.value), "9780000000002");
  assert.deepEqual(errors, []);
});

test("scanner et recherche : sources en panne, la fiche reste affichée", async () => {
  const { page } = ctx;
  await goToAdd(page);
  await page.evaluate(() => {
    window.__realApi = window.apiCall;
    window.apiCall = async (action, p) => {
      if (action === "enrich_book") return { ok: true, best: { title: "", author: "", genres: [] }, results: [] };
      return window.__realApi(action, p);
    };
  });
  await page.evaluate(() => window.handleDetectedIsbn("9782266320481"));
  await wait(1500);
  assert.ok(await page.$("#add-title"));
  assert.equal(await page.$eval("#add-isbn", (el) => el.value), "9782266320481");

  await page.evaluate(() => { window.setAddMode("search"); window.resetAddDraft(); });
  await wait(300);
  await page.type("#ext-search-q", "Un titre introuvable xyz", { delay: 10 });
  await page.evaluate(() => window.runExternalSearch());
  await page.waitForFunction(() => document.getElementById("add-title"), { timeout: 20000 });
  assert.equal(await page.$eval("#add-title", (el) => el.value), "Un titre introuvable xyz");
  await page.evaluate(() => { window.apiCall = window.__realApi; });
});

test("stories : boutons mois précédent / mois / année affichés une seule fois (Résumé), génération réelle", async () => {
  const { page, errors } = ctx;
  const now = new Date();
  const mName = (o) => new Date(now.getFullYear(), now.getMonth() - o, 1).toLocaleDateString("fr-FR", { month: "long" });
  // L'année mise en avant a sa carte « Ton bilan » : elle n'a pas de second bouton dans la barre
  const featured = now.getMonth() <= 1 ? now.getFullYear() - 1 : now.getFullYear();
  const expected = [`Story de ${mName(1)}`, `Story de ${mName(0)}`];
  if (featured !== now.getFullYear()) expected.push(`Story ${now.getFullYear()}`);
  await page.evaluate(() => { window.closeModal(); window.switchTab("stats"); window.setStatsSubTab("summary"); });
  await wait(400);
  const labels = await page.$$eval("#stats-subview-container .story-bar .btn", (els) => els.map((e) => e.textContent.trim()));
  assert.deepEqual(labels, expected, `résumé : ${labels}`);
  // plus de doublon dans le calendrier
  await page.evaluate(() => window.setStatsSubTab("calendar"));
  await wait(400);
  assert.equal(await page.$$eval("#stats-subview-container .story-bar", (els) => els.length), 0, "pas de barre Story dans le calendrier");
  await timeFinishedBooks(page);
  await page.evaluate(() => window.exportWrapUpStory("month"));
  await page.waitForSelector("#story-carousel-track img", { timeout: 60000 });
  const slides = await page.$$eval("#story-carousel-track img", (els) => els.map((e) => e.src.slice(0, 22)));
  assert.equal(slides.length, 4, "carrousel de 4 slides");
  assert.ok(slides.every((s) => s.startsWith("data:image/png")), slides.join(","));
  await page.evaluate(() => window.closeModal());
  await page.evaluate(() => window.exportWrapUpStory("year"));
  await page.waitForSelector("#story-carousel-track img", { timeout: 60000 });
  assert.equal((await page.$$("#story-carousel-track img")).length, 4);
  assert.deepEqual(errors, []);
});

test("calendrier : une vignette (ou sa tuile) pour chaque jour lu, en vue mois, semaine et année", async () => {
  const { page } = ctx;
  await page.evaluate(() => { window.closeModal(); window.switchTab("stats"); window.setStatsSubTab("calendar"); });
  for (const mode of ["month", "week", "year"]) {
    // La semaine en cours peut être vide (début de semaine) : on regarde la semaine précédente
    await page.evaluate((m) => { window.state.weekOffset = m === "week" ? -1 : 0; window.setCalMode(m); }, mode);
    await wait(400);
    const n = await page.$$eval("#stats-subview-container img.cover-img, #stats-subview-container .cover-ph", (e) => e.length);
    assert.ok(n > 0, `aucune vignette en vue ${mode}`);
  }
  // Livre sans couverture : tuile de repli, jamais un trou
  await page.evaluate(() => {
    window.state.books.forEach((b) => { b.cover_url = ""; });
    window.state.sessions.forEach((s) => { s.book_cover = ""; });
    window.setCalMode("month");
  });
  await wait(400);
  assert.ok((await page.$$eval("#stats-subview-container .cover-ph", (e) => e.length)) > 0, "tuile de repli absente");
});

test("notes de communauté : récupérées pour les livres de la bibliothèque et affichées avec leur source", async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    localStorage.removeItem("statome_rating_tries_v1"); // la récupération automatique a déjà tourné au lancement
    window.state.books.forEach((b) => { b.popularity_score = null; });
    window.backfillCommunityRatings();
  });
  await page.waitForFunction(
    () => window.state.books.some((b) => Number(b.popularity_score) > 0 && b.popularity_source && b.popularity_count > 0),
    { timeout: 60000 }
  );
  const id = await page.evaluate(() => window.state.books.find((b) => b.popularity_score).id);
  await page.evaluate((bid) => window.openBookDetailModal(bid, "info"), id);
  await wait(500);
  const header = await page.$eval("#modal-content", (el) => el.innerText.slice(0, 400));
  assert.match(header, /communauté/);
  assert.match(header, /avis/);
});

test("scanner : livre trop récent pour les bases → recherche par titre avec le code conservé", async () => {
  const { page, errors } = ctx;
  await goToAdd(page);
  const CODE = "9782000000019";
  await page.evaluate(() => {
    window.__realApi2 = window.apiCall;
    window.apiCall = async (action, p) => {
      if (action === "enrich_book") return { ok: true, best: { title: "", author: "", genres: [] }, results: [], warnings: ["google_books_no_key"] };
      return window.__realApi2(action, p);
    };
  });
  await page.evaluate((c) => window.handleDetectedIsbn(c), CODE);
  await page.waitForSelector(".scan-notice", { timeout: 20000 });
  assert.match(await page.$eval(".scan-notice", (el) => el.innerText), new RegExp(CODE));

  await page.click(".scan-notice .btn-primary");
  await page.waitForSelector("#ext-search-q", { timeout: 5000 });
  await page.evaluate(() => { window.apiCall = window.__realApi2; });
  await page.type("#ext-search-q", "Là où dort la lumière", { delay: 20 });
  await page.waitForFunction(
    () => /Là où dort la lumière/i.test(document.getElementById("ext-autocomplete-box").innerText),
    { timeout: 20000 }
  );
  await page.evaluate(() => {
    const row = [...document.querySelectorAll("#ext-autocomplete-box [onclick]")].find((el) => /Là où dort la lumière/i.test(el.innerText));
    row.click();
  });
  await page.waitForFunction(() => /Là où dort la lumière/i.test(window.state.addDraft.title || ""), { timeout: 40000 });
  await wait(1500);
  assert.equal(await page.evaluate(() => window.state.addDraft.isbn), CODE, "le code scanné doit rester sur la fiche");
  // Les infos viennent de la fiche ebook (Apple Books) mais le livre scanné est un papier
  const filled = await page.evaluate(() => ({ f: window.state.addDraft.format, a: window.state.addDraft.author, c: window.state.addDraft.cover_url, s: (window.state.addDraft.summary || "").length }));
  assert.equal(filled.f, "Broché");
  assert.match(filled.a, /Cadenet/i);
  assert.match(filled.c, /^https:\/\//);
  assert.equal(await page.$(".scan-notice"), null, "l'encadré disparaît une fois le livre trouvé");
  assert.equal(await page.$eval("#add-title", (el) => el.value).then((v) => /lumière/i.test(v)), true);
  assert.deepEqual(errors, []);
});
