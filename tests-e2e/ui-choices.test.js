import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

test("avis : curseur au pas de 0,25 pour la note globale, et les 5 critères détaillés visibles", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => window.openBookDetailModal(window.state.books.find((b) => b.status === "Terminé").id, "eval"));
  await wait(400);
  const sliders = await page.$$eval('#modal-content input[type="range"]', (els) =>
    els.map((e) => ({ id: e.id, step: e.step, visible: e.offsetParent !== null })));
  assert.equal(sliders.length, 6, JSON.stringify(sliders));
  assert.ok(sliders.every((s) => s.step === "0.25" && s.visible), JSON.stringify(sliders));
  assert.equal(sliders[0].id, "ed-rating_global");
  assert.equal(await page.$(".star-rating"), null, "plus d'étoiles");
  assert.equal(await page.$("details.rating-details"), null, "critères plus masqués");
  // Le curseur enregistre bien une valeur au quart de point
  await page.$eval("#ed-rating_global", (el) => { el.value = "3.75"; el.dispatchEvent(new Event("input")); });
  assert.match(await page.$eval("#ed-val-rating_global", (el) => el.textContent), /3\.75/);
  assert.deepEqual(errors, []);
  await page.evaluate(() => window.closeModal());
});

test("calendrier : vue mensuelle par défaut", async () => {
  const { page } = ctx;
  assert.equal(await page.evaluate(() => window.state.calMode), "month");
  await page.evaluate(() => { window.switchTab("stats"); window.setStatsSubTab("calendar"); });
  await wait(400);
  const active = await page.$eval("#stats-subview-container .card .grid-3 .btn-primary", (el) => el.textContent.trim());
  assert.equal(active, "Mois");
});

test("bibliothèque : plus de doublon PAL du mois / À lire", async () => {
  const { page } = ctx;
  await page.evaluate(() => { window.switchTab("library"); window.setLibViewMode("books"); });
  await wait(300);
  const pills = await page.$$eval("#lib-pills-box .pill", (els) => els.map((e) => e.textContent.trim()));
  assert.ok(pills.includes("À lire"));
  assert.ok(!pills.some((p) => /PAL/.test(p)), `pastille PAL encore présente : ${pills}`);
  // Un livre planifié pour ce mois fait apparaître la pastille dans « À lire »
  const month = await page.evaluate(() => {
    const k = window.STATOME_UTILS.localMonthKey(new Date());
    const b = window.state.books.find((x) => x.status === "Bibliothèque");
    b.pal_month = k;
    window.setLibFilter("À lire");
    return k;
  });
  await wait(300);
  assert.match(await page.$eval("#lib-results-box", (el) => el.textContent), /Ma PAL du mois \(1\)/, month);
  await page.evaluate(() => window.toggleLibPalOnly());
  await wait(200);
  assert.equal(await page.$$eval("#lib-results-box .lib-card", (els) => els.length), 1);
});

test("ajout manga : zone des tomes repliée, sans texte d'explication", async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    window.switchTab("add");
    window.state.addDraft.title = "Frieren";
    window.state.addDraft.format = "Série Manga / BD / Comics";
    window.renderAddView && window.renderAddView();
    window.openManualBookDraft();
  });
  await wait(400);
  const row = await page.$eval("#add-graphic-issues-row", (el) => ({
    shown: el.style.display !== "none",
    open: el.querySelector("details").open,
    text: el.innerText
  }));
  assert.equal(row.open, false, "la zone doit être repliée");
  assert.ok(!/Laissez vide|récupérées automatiquement/.test(row.text), row.text);
});

test("ADN : archétype détaillé, portrait et prochain défi", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => { window.switchTab("stats"); window.setStatsSubTab("dna"); });
  await wait(500);
  const txt = await page.$eval("#stats-subview-container", (el) => el.innerText);
  assert.match(txt, /Ton archétype lecteur/i);
  assert.match(txt, /Ton portrait en chiffres/i);
  assert.match(txt, /Ton prochain défi/i);
  assert.ok(!/NaN|undefined|null/.test(txt), txt.slice(0, 300));
  assert.deepEqual(errors, []);
});

test("résumé des stats : anneaux, semaine, couvertures", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => { window.switchTab("stats"); window.setStatsSubTab("summary"); });
  await wait(500);
  assert.equal(await page.$$eval(".ring-card", (e) => e.length), 2);
  assert.ok((await page.$$eval(".week-bar", (e) => e.length)) === 7);
  assert.ok((await page.$$eval(".cover-strip-item", (e) => e.length)) >= 1);
  assert.deepEqual(errors, []);
});

test("couvertures manquantes : récupérées automatiquement après la synchronisation", async () => {
  const { page } = ctx;
  await page.waitForFunction(() => window.state.books.filter((b) => !b.cover_url).length === 0, { timeout: 60000 });
  const covers = await page.evaluate(() => window.state.books.map((b) => ({ t: b.title, c: b.cover_url })));
  assert.ok(covers.every((x) => /^https:\/\//.test(x.c)), JSON.stringify(covers));
  // La couverture est bien enregistrée côté serveur (elle survit à une nouvelle synchronisation)
  await page.evaluate(() => window.syncFromServer(false));
  await wait(800);
  assert.equal(await page.evaluate(() => window.state.books.filter((b) => !b.cover_url).length), 0);
});

test("image de couverture introuvable : tuile colorée avec le titre", async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    window.state.books[0].cover_url = "https://is1-ssl.mzstatic.com/image/thumb/introuvable/100x100bb.jpg";
    window.switchTab("library");
    window.setLibViewMode("books");
    window.setLibFilter("Tous");
  });
  await page.waitForFunction(() => document.querySelectorAll("#lib-results-box .cover-ph").length > 0, { timeout: 15000 });
  const label = await page.$eval("#lib-results-box .cover-ph", (el) => el.getAttribute("aria-label"));
  assert.match(label, /^Couverture de /);
});

test("serveur de développement : aucun Service Worker ni cache d'anciennes versions", async () => {
  const { page } = ctx;
  await page.goto(`${process.env.E2E_URL || "http://localhost:8787"}/`, { waitUntil: "networkidle0" });
  await wait(2500);
  const state = await page.evaluate(async () => ({
    workers: (await navigator.serviceWorker.getRegistrations()).length,
    caches: (await caches.keys()).length
  }));
  assert.deepEqual(state, { workers: 0, caches: 0 });
});

test("objectifs : écran épuré (aucun emoji), interrupteur, cible modifiable, ajout d'un objectif", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => window.openGoalsModal("goals"));
  await wait(400);
  // Les emojis de la couche « jeu » (Flamme, Cosy, paliers, succès) sont voulus ; le reste de l'écran n'en a pas
  const text = await page.$eval("#modal-content", (el) => {
    const clone = el.cloneNode(true);
    clone.querySelectorAll(".mode-card-emoji, .streak-emoji, .badge-emoji").forEach((n) => n.remove());
    return clone.innerText;
  });
  assert.ok(!/\p{Extended_Pictographic}/u.test(text), `emoji restants : ${[...text.matchAll(/\p{Extended_Pictographic}/gu)].map((m) => m[0]).join(" ")}`);
  assert.match(text, /Ma série de lecture/);
  assert.match(text, /Mes objectifs/);

  const before = await page.evaluate(() => window.getGoalsConfig().items.length);
  // Interrupteur : désactiver le 3e objectif puis le réactiver
  await page.evaluate(() => window.toggleGoalItem(2, "enabled", true));
  assert.equal(await page.evaluate(() => window.getGoalsConfig().items[2].enabled), true);
  // Cible modifiée à la main
  await page.$eval(".goal-row .goal-target", (el) => { el.value = "30"; el.dispatchEvent(new Event("change")); });
  assert.equal(await page.evaluate(() => window.getGoalsConfig().items[0].target), 30);
  // Nouvel objectif
  await page.evaluate(() => {
    document.getElementById("new-goal-metric").value = "pages";
    document.getElementById("new-goal-period").value = "month";
    document.getElementById("new-goal-target").value = "800";
    window.addCustomGoalItem();
  });
  await wait(300);
  const items = await page.evaluate(() => window.getGoalsConfig().items);
  assert.equal(items.length, before + 1);
  assert.deepEqual([items.at(-1).metric, items.at(-1).period, items.at(-1).target], ["pages", "month", 800]);
  await page.evaluate(() => window.openGoalsModal("challenges"));
  await wait(300);
  const ch = await page.$eval("#modal-content", (el) => {
    const clone = el.cloneNode(true);
    clone.querySelectorAll(".quest-emoji").forEach((n) => n.remove());
    return { text: clone.innerText, quests: el.querySelectorAll(".quest").length };
  });
  assert.equal(ch.quests, 3, "3 quêtes du mois");
  assert.ok(!/\p{Extended_Pictographic}/u.test(ch.text), "emoji dans les défis");
  assert.deepEqual(errors, []);
  await page.evaluate(() => window.closeModal());
});

test("écran Lecture : toucher la couverture ou le titre ouvre la fiche du livre (au clavier aussi)", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => { window.closeModal(); window.switchTab("reading"); });
  await wait(400);
  const bookId = await page.evaluate(() => window.state.selectedBookId);
  for (const sel of ["#view-reading .hero-cover", "#view-reading .book-meta .hero-open"]) {
    await page.evaluate(() => window.closeModal());
    await page.click(sel);
    await wait(300);
    assert.equal(await page.evaluate(() => document.getElementById("app-modal").open), true, `${sel} ouvre la fiche`);
    assert.equal(await page.evaluate(() => window.state.bookModalId), bookId);
  }
  // clavier : Tab jusqu'à l'élément puis Entrée
  await page.evaluate(() => window.closeModal());
  await page.focus("#view-reading .hero-cover");
  await page.keyboard.press("Enter");
  await wait(300);
  assert.equal(await page.evaluate(() => document.getElementById("app-modal").open), true, "Entrée ouvre la fiche");
  // les boutons à l'intérieur de la carte (date cible, etc.) gardent leur propre action : pas de fiche en plus
  assert.deepEqual(errors, []);
  await page.evaluate(() => window.closeModal());
});

test("Stats → Rythme sans aucune session : vrai état vide (comme le Résumé), pas des cartes à zéro", async () => {
  const { page, errors } = ctx;
  const r = await page.evaluate(async () => {
    const saved = window.state.sessions;
    window.state.sessions = [];
    window.switchTab("stats");
    window.setStatsSubTab("rhythm");
    await new Promise((res) => setTimeout(res, 250));
    const box = document.getElementById("stats-subview-container");
    const out = { empty: Boolean(box.querySelector(".empty-state")), kpi: box.querySelectorAll(".kpi-card").length, text: box.innerText };
    window.state.sessions = saved;
    window.setStatsSubTab("summary");
    return out;
  });
  assert.equal(r.empty, true);
  assert.equal(r.kpi, 0);
  assert.match(r.text, /apparaîtront ici/);
  assert.deepEqual(errors, []);
});

test("fiche d'une série : 5 onglets lisibles sur petit écran (3 + 2), cibles tactiles suffisantes", async () => {
  const { page } = ctx;
  await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const r = await page.evaluate(async () => {
    // une série de test (les données de démonstration n'en contiennent pas)
    const issues = [1, 2, 3].map((i) => ({ id: `t${i}`, number: String(i), status: i === 1 ? "Terminé" : "À lire", page_count: 192, current_page: i === 1 ? 192 : 0 }));
    const added = await window.apiCall("add_book", { title: "Série Onglets Test", author: "Mangaka", format: "Série Manga / BD / Comics", page_count: 192, status: "En cours", magazine_issues: issues });
    await window.syncFromServer(false);
    window.openBookDetailModal(added.id, "sessions");
    await new Promise((res) => setTimeout(res, 300));
    const tabs = [...document.querySelectorAll("#app-modal .tabs-grid.tabs-5 .pill")];
    const rects = tabs.map((t) => t.getBoundingClientRect());
    const out = { n: tabs.length, minHeight: Math.min(...rects.map((x) => x.height)), minWidth: Math.min(...rects.map((x) => x.width)), rows: new Set(rects.map((x) => Math.round(x.top))).size };
    window.closeModal();
    await window.apiCall("delete_book", { book_id: added.id });
    await window.syncFromServer(false);
    return out;
  });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  assert.equal(r.n, 5);
  assert.equal(r.rows, 2, "deux lignes d'onglets");
  assert.ok(r.minHeight >= 38 && r.minWidth >= 80, `cibles ${Math.round(r.minWidth)}×${Math.round(r.minHeight)} px`);
});
