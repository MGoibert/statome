import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

test("couvertures : retrouvées même si le navigateur garde d'anciens « essais » (base remise à zéro)", async () => {
  const { page } = ctx;
  await page.waitForFunction(() => window.state.books.every((b) => b.cover_url), { timeout: 60000 });
  // Simule une base de démonstration relancée : plus aucune couverture, mais le navigateur se souvient d'essais
  await page.evaluate(async () => {
    for (const b of window.state.books) await window.apiCall("update_book", { book_id: b.id, data: { cover_url: null } });
    const stale = {};
    for (const b of window.state.books) stale[b.id] = Date.now(); // ancien format fautif : numéro seul
    localStorage.setItem("statome_cover_tries_v1", JSON.stringify(stale));
    await window.syncFromServer(false);
  });
  assert.equal(await page.evaluate(() => window.state.books.filter((b) => b.cover_url).length), 0);
  await page.waitForFunction(() => window.state.books.every((b) => b.cover_url), { timeout: 60000 });
  // Un succès n'est jamais mémorisé comme un « essai »
  const tries = await page.evaluate(() => JSON.parse(localStorage.getItem("statome_cover_tries_v1") || "{}"));
  const keysWithTitle = Object.keys(tries).filter((k) => k.includes("|"));
  assert.equal(keysWithTitle.length, 0, `succès mémorisés comme essais : ${keysWithTitle}`);
});

test("couvertures : un lien mort est remplacé automatiquement par une vraie couverture", async () => {
  const { page } = ctx;
  const dead = "https://is1-ssl.mzstatic.com/image/thumb/lien-mort/600x600bb.jpg";
  const id = await page.evaluate(async (url) => {
    const b = window.state.books.find((x) => x.status === "Terminé");
    await window.apiCall("update_book", { book_id: b.id, data: { cover_url: url } });
    await window.syncFromServer(false);
    window.switchTab("library");
    window.setLibViewMode("books");
    window.setLibFilter("Tous");
    return b.id;
  }, dead);
  await page.waitForFunction((bid, url) => {
    const b = window.state.books.find((x) => x.id === bid);
    return b && b.cover_url && b.cover_url !== url;
  }, { timeout: 60000 }, id, dead);
  await wait(500);
  const fixed = await page.evaluate((bid) => window.state.books.find((b) => b.id === bid).cover_url, id);
  assert.match(fixed, /^https:\/\//);
  assert.notEqual(fixed, dead);
});
