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
