/**
 * Partager une liste de livres : bouton dans la bibliothèque, fenêtre avec livres cochés, aperçu du texte,
 * priorités de la wishlist, copie et partage système.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
const created = [];
before(async () => {
  ctx = await launch();
  await login(ctx.page);
  await wait(2500);
  const ids = await ctx.page.evaluate(async () => {
    const out = [];
    for (const [title, author, extra] of [
      ["Fourth Wing", "Rebecca Yarros", { series_name: "Empyrée", series_volume: 1 }],
      ["Les Fiancés de l'hiver", "Christelle Dabos", { series_name: "La Passe-miroir", series_volume: 1 }],
      ["Absolu", "Margot Dessenne", {}]
    ]) {
      out.push((await window.apiCall("add_book", { title: `${title} (test partage)`, author, status: "Wishlist", page_count: 400, ...extra })).id);
    }
    await window.apiCall("update_book", { book_id: out[0], data: { wish_priority: 1 } });
    await window.apiCall("update_book", { book_id: out[2], data: { wish_priority: 3 } });
    await window.syncFromServer();
    return out;
  });
  created.push(...ids);
});
after(async () => {
  await ctx.page.evaluate(async (ids) => { for (const id of ids) await window.apiCall("delete_book", { book_id: id }); await window.syncFromServer(); }, created);
  await ctx.browser.close();
});

const openShare = async (page, filter = "Wishlist") => {
  await page.evaluate((f) => { window.closeModal(); window.switchTab("library"); window.setLibViewMode("books"); window.setLibFilter(f); }, filter);
  await wait(400);
  await page.$eval(".lib-share-btn", (b) => b.click());
  await page.waitForSelector("#share-preview");
};
const preview = (page) => page.$eval("#share-preview", (e) => e.value);

test("bouton Partager : tous les livres de la liste affichée sont cochés, avec leur aperçu groupé par priorité", async () => {
  const { page, errors } = ctx;
  await openShare(page);
  const n = await page.evaluate(() => window.state.books.filter((b) => b.status === "Wishlist").length);
  assert.match(await page.$eval("#share-count", (e) => e.innerText), new RegExp(`^${n} sur ${n} livres`));
  const text = await preview(page);
  assert.match(text, new RegExp(`^Ma wishlist — ${n} livres`));
  assert.match(text, /En priorité\n- Fourth Wing \(test partage\) — Rebecca Yarros \(Empyrée, T\.1\)/);
  assert.match(text, /Plus tard\n- Absolu \(test partage\) — Margot Dessenne/);
  assert.match(text, /Liste faite avec StaTome \(statome\.com\)$/);
  assert.doesNotMatch(text, /note|avis|prêt/i, "rien de personnel");
  assert.deepEqual(errors, []);
});

test("décocher un livre le retire du texte ; style numéroté, mot d'introduction et détails facultatifs", async () => {
  const { page, errors } = ctx;
  const n = await page.evaluate(() => window.state.books.filter((b) => b.status === "Wishlist").length);
  await page.evaluate(() => { document.querySelector('#share-rows input[aria-label="Absolu (test partage)"]').click(); });
  assert.match(await page.$eval("#share-count", (e) => e.innerText), new RegExp(`^${n - 1} sur ${n}`));
  assert.doesNotMatch(await preview(page), /Absolu/);
  await page.select("#share-style", "numbered");
  assert.match(await preview(page), /\n1\. /);
  await page.$eval(".share-more", (d) => { d.open = true; });
  await page.type("#share-intro", "Pour Noël, voici mes envies !");
  assert.match(await preview(page), /^Pour Noël, voici mes envies !\n\nMa wishlist/);
  await page.evaluate(() => document.querySelector('.share-checks input[onchange*="pages"]').click());
  assert.match(await preview(page), /Fourth Wing \(test partage\) — Rebecca Yarros \(Empyrée, T\.1\) · 400 p\./);
  await page.evaluate(() => window.shareAll(false));
  assert.equal(await page.$eval("#share-actions .btn-primary", (b) => b.disabled), true, "aucun livre : pas d'envoi");
  await page.evaluate(() => window.shareAll(true));
  assert.deepEqual(errors, []);
});

test("priorité : un appui sur la pastille la change (normale → haute → basse) et elle est enregistrée", async () => {
  const { page, errors } = ctx;
  const id = created[1]; // « Les Fiancés de l'hiver » : normale
  const sel = `[data-prio="${id}"]`;
  assert.equal(await page.$eval(sel, (e) => e.textContent), "Normale");
  await page.$eval(sel, (b) => b.click());
  assert.equal(await page.$eval(sel, (e) => e.textContent), "Haute");
  assert.match(await preview(page), /En priorité\n[\s\S]*Les Fiancés de l'hiver/);
  await wait(600);
  assert.equal(await page.evaluate((i) => window.state.books.find((b) => b.id === i).wish_priority, id), 1);
  await page.$eval(sel, (b) => b.click());
  await page.$eval(sel, (b) => b.click());
  assert.equal(await page.$eval(sel, (e) => e.textContent), "Normale");
  await wait(600);
  await page.evaluate(() => window.syncFromServer());
  assert.equal(await page.evaluate((i) => window.state.books.find((b) => b.id === i).wish_priority, id), null, "revenue à normale, relue du serveur");
  assert.deepEqual(errors, []);
});

test("Copier et Partager : le texte exact de l'aperçu est envoyé", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => {
    window.__copied = null; window.__shared = null;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true });
    navigator.share = async (d) => { window.__shared = d; };
  });
  await page.evaluate(() => window.closeModal());
  await page.$eval(".lib-share-btn", (b) => b.click());
  await page.waitForSelector("#share-preview");
  const text = await preview(page);
  await page.$eval("#share-actions .btn-primary", (b) => b.click());
  await wait(300);
  assert.equal(await page.evaluate(() => window.__copied), text);
  assert.match(await page.evaluate(() => document.body.innerText), /Liste copiée/);
  assert.ok(await page.$$eval("#share-actions .btn", (els) => els.length === 3), "Copier, Partager et Mail");
  await page.$$eval("#share-actions .btn", (els) => els[1].click());
  await wait(300);
  assert.deepEqual(await page.evaluate(() => window.__shared), { title: "Ma wishlist", text });
  assert.deepEqual(errors, []);
});

test("recherche ou autre filtre : « Ma sélection » ; autres statuts : pas de priorité, ordre par auteur", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => { window.closeModal(); window.setLibSearch("Fourth Wing (test partage)"); });
  await wait(400);
  await page.$eval(".lib-share-btn", (b) => b.click());
  await page.waitForSelector("#share-preview");
  assert.match(await preview(page), /^Ma sélection — 1 livre\n/);
  await page.evaluate(() => { window.closeModal(); window.setLibSearch(""); });
  await openShare(page, "Terminé");
  const text = await preview(page);
  assert.match(text, /^Mes lectures terminées — \d+ livres?/);
  assert.doesNotMatch(text, /En priorité|Aussi/);
  assert.equal(await page.$("#share-rows .share-prio"), null, "pas de priorité hors wishlist");
  assert.ok(!(await page.$eval("#share-sort", (s) => [...s.options].some((o) => o.value === "priority"))), "ordre par priorité proposé seulement avec des envies");
  await page.evaluate(() => window.closeModal());
  assert.deepEqual(errors, []);
});

test("fiche d'un livre de la wishlist : priorité réglable (haute, normale, basse), pas pour les autres statuts", async () => {
  const { page, errors } = ctx;
  const id = created[1];
  await page.evaluate((i) => window.openBookDetailModal(i, "info"), id);
  await page.waitForSelector("#m-wish-priority");
  await page.select("#m-wish-priority", "3");
  await wait(600);
  assert.equal(await page.evaluate((i) => window.state.books.find((b) => b.id === i).wish_priority, id), 3);
  await page.select("#m-wish-priority", "2");
  await wait(600);
  assert.equal(await page.evaluate((i) => window.state.books.find((b) => b.id === i).wish_priority, id), null);
  await page.evaluate(() => window.closeModal());
  const done = await page.evaluate(() => window.state.books.find((b) => b.status === "Terminé").id);
  await page.evaluate((i) => window.openBookDetailModal(i, "info"), done);
  await wait(300);
  assert.equal(await page.$("#m-wish-priority"), null);
  await page.evaluate(() => window.closeModal());
  assert.deepEqual(errors, []);
});
