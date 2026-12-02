import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

async function openSearch(page, format) {
  await page.evaluate((fmt) => {
    window.switchTab("add");
    window.setAddMode("search");
    window.setQuickAddFormat(fmt);
    const input = document.getElementById("ext-search-q");
    if (input) input.value = "";
  }, format);
  await wait(300);
}

test("recherche de revue : « science » propose Science & Vie", async () => {
  const { page } = ctx;
  await openSearch(page, "Magazine / Revue");
  await page.type("#ext-search-q", "science", { delay: 30 });
  await page.waitForFunction(() => /Science & Vie/.test(document.getElementById("ext-autocomplete-box").innerText), { timeout: 15000 });
});

test("choisir un livre : la fiche reste affichée même si l'enrichissement échoue", async () => {
  const { page } = ctx;
  await openSearch(page, "Broché");
  // Simule des sources en panne : le serveur répond sans aucune information
  await page.evaluate(() => {
    const real = window.apiCall;
    window.__realApiCall = real;
    window.apiCall = async (action, payload) => {
      if (action === "enrich_book") return { ok: true, best: { title: "", author: "", genres: [], page_count: null }, results: [] };
      return real(action, payload);
    };
    window.state.autocompleteResults = [{ title: "Harry Potter à l'école des sorciers", author: "J.K. Rowling", cover_url: "https://is1-ssl.mzstatic.com/x/600x600bb.jpg", page_count: null, is_fr: true }];
    window.pickAutocompleteSuggestion(0);
  });
  await wait(1200);
  const draftTitle = await page.evaluate(() => window.state.addDraft.title);
  assert.equal(draftTitle, "Harry Potter à l'école des sorciers");
  assert.ok(await page.$("#add-title"), "le formulaire à compléter est toujours là");
  assert.equal(await page.$eval("#add-title", (el) => el.value), "Harry Potter à l'école des sorciers");
  await page.evaluate(() => { window.apiCall = window.__realApiCall; });
});

test("choisir un livre avec une source réelle : titre complet conservé", async () => {
  const { page, errors } = ctx;
  await openSearch(page, "Broché");
  await page.type("#ext-search-q", "Harry Potter 1", { delay: 30 });
  await page.waitForFunction(() => document.querySelectorAll("#ext-autocomplete-box [onclick]").length > 0, { timeout: 20000 });
  await page.evaluate(() => document.querySelector("#ext-autocomplete-box [onclick]").click());
  await page.waitForFunction(() => !document.getElementById("add-enrich-banner") || document.getElementById("add-enrich-banner").style.display === "none", { timeout: 30000 });
  await wait(500);
  assert.ok(await page.$("#add-title"), "le formulaire est affiché");
  const title = await page.$eval("#add-title", (el) => el.value);
  assert.match(title, /harry potter/i);
  assert.ok(title.length > "Harry Potter".length, `titre tronqué : « ${title} »`);
  assert.deepEqual(errors, []);
});

test("ajout : un double clic ne crée qu'un livre, et la fiche suivante repart vierge", async () => {
  const { page, errors } = ctx;
  const res = await page.evaluate(async () => {
    window.switchTab("add");
    const before = window.state.books.length;
    window.resetAddDraft();
    Object.assign(window.state.addDraft, {
      title: "Double Clic Test", author: "Autrice Précédente", series_name: "Saga X", series_volume: "2",
      genres: "Fantasy", summary: "Un résumé qui ne doit pas passer au livre suivant", publisher: "Éditeur X", status: "Bibliothèque"
    });
    window.syncAddDraft = () => {}; // le test pilote directement le brouillon
    await Promise.all([window.submitNewBook(), window.submitNewBook()]);
    const added = window.state.books.filter((b) => b.title === "Double Clic Test").length;
    const d = window.state.addDraft;
    return { added, grew: window.state.books.length - before, author: d.author, series: d.series_name, genres: d.genres, summary: d.summary, publisher: d.publisher, title: d.title };
  });
  assert.equal(res.added, 1, "un seul livre créé");
  assert.deepEqual([res.title, res.author, res.series, res.genres, res.summary, res.publisher], ["", "", "", "", "", ""]);
  assert.deepEqual(errors, []);
  // Ménage : la base de démo est partagée par toutes les suites (les tests de couvertures attendent une couverture partout)
  await page.evaluate(async () => {
    for (const b of window.state.books.filter((x) => x.title === "Double Clic Test")) await window.apiCall("delete_book", { book_id: b.id });
  });
  await page.reload({ waitUntil: "networkidle0" });
});

test("choisir un livre : si la fiche est ajoutée pendant l'enrichissement, pas de faux « déjà dans ta bibliothèque »", async () => {
  const { page } = ctx;
  await openSearch(page, "Broché");
  const popups = await page.evaluate(async () => {
    const realApi = window.apiCall;
    const realPopup = window.showDuplicateBookPopup;
    let count = 0;
    window.showDuplicateBookPopup = () => { count += 1; };
    // Le livre « existe » déjà (il vient d'être ajouté) et l'enrichissement arrive après l'ajout
    window.state.books = [...(window.state.books || []), { id: 999001, title: "Le bateau de Thésée", status: "À lire", series_name: "", series_volume: null }];
    window.apiCall = async (action, payload) => {
      if (action === "enrich_book") {
        await new Promise((r) => setTimeout(r, 600));
        return { ok: true, best: { title: "Le bateau de Thésée", author: "Toshiya Higashimoto", genres: [] }, results: [] };
      }
      return realApi(action, payload);
    };
    window.state.autocompleteResults = [{ title: "Le bateau de Thésée", author: "Toshiya Higashimoto", cover_url: "", is_fr: true }];
    const p = window.pickAutocompleteSuggestion(0);
    await new Promise((r) => setTimeout(r, 100));
    window.resetAddDraft({ render: false }); // = ajout validé pendant l'enrichissement
    await p;
    window.apiCall = realApi;
    window.showDuplicateBookPopup = realPopup;
    window.state.books = window.state.books.filter((b) => b.id !== 999001);
    return count;
  });
  assert.equal(popups, 0);
});
