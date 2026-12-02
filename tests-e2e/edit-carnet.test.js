import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

test("corriger une session depuis la fiche : pages et durée enregistrées sur le serveur", async () => {
  const { page, errors } = ctx;
  const sid = await page.evaluate(() => window.state.sessions.find((s) => !s.pending).id);
  await page.evaluate((id) => window.openEditSessionModal(String(id)), sid);
  await page.waitForSelector("#es-end");
  const start = Number(await page.$eval("#es-start", (e) => e.value));
  await page.evaluate((s) => {
    document.getElementById("es-end").value = String(s + 42);
    document.getElementById("es-dur").value = "84";
  }, start);
  await page.evaluate((id) => window.saveEditedSession(String(id)), sid);
  await wait(500);
  const s = await page.evaluate(async (id) => (await window.apiCall("bootstrap")).sessions.find((x) => x.id === id), sid);
  assert.equal(s.end_page, start + 42);
  assert.equal(s.duration_minutes, 84);
  assert.equal(Math.round(s.pages_per_hour), 30);
  assert.deepEqual(errors, []);
});

test("carnet : citations et critiques réunies, recherche avec surlignage, modification d'une note", async () => {
  const { page, errors } = ctx;
  await page.evaluate(async () => {
    const b = window.state.books.find((x) => x.status === "Terminé");
    await window.recordNote({ bookId: b.id, noteType: "Citation", pageNumber: 42, content: "Les mots sont des lanternes dans le brouillard" });
    await window.syncFromServer(false);
    window.switchTab("library");
    window.setLibViewMode("notes");
  });
  await wait(300);
  assert.ok(await page.$("#lib-results-box .carnet-item"), "le carnet affiche des entrées");
  await page.evaluate(() => window.setLibSearch("lanternes"));
  await wait(200);
  const r = await page.$$eval("#lib-results-box .carnet-item", (els) => els.map((e) => e.innerHTML));
  assert.equal(r.length, 1);
  assert.match(r[0], /<mark>lanternes<\/mark>/);
  // modifier depuis le carnet
  const nid = await page.evaluate(() => window.state.notes.find((n) => /lanternes/.test(n.content)).id);
  await page.evaluate((id) => window.openEditNoteModal(String(id), "carnet"), nid);
  await page.waitForSelector("#en-content");
  await page.evaluate(() => { document.getElementById("en-content").value = "Les mots sont des phares dans le brouillard"; });
  await page.evaluate((id) => window.saveEditedNote(String(id), "carnet"), nid);
  await wait(400);
  const n = await page.evaluate(async (id) => (await window.apiCall("bootstrap")).notes.find((x) => x.id === id), nid);
  assert.equal(n.content, "Les mots sont des phares dans le brouillard");
  await page.evaluate(() => { window.setLibSearch(""); window.setLibViewMode("books"); });
  assert.deepEqual(errors, []);
});

test("une note créée hors-ligne puis corrigée part avec le texte corrigé (une seule fois)", async () => {
  const { page } = ctx;
  const r = await page.evaluate(async () => {
    const b = window.state.books[0];
    const realFetch = window.fetch;
    window.fetch = () => Promise.reject(new TypeError("offline"));
    await window.recordNote({ bookId: b.id, noteType: "Commentaire", content: "brouillon hors-ligne" });
    const local = window.state.notes.find((n) => n.content === "brouillon hors-ligne");
    await window.editNote(local.id, { content: "version finale hors-ligne", noteType: "Commentaire" });
    const pending = window.pendingCount();
    window.fetch = realFetch;
    await window.syncFromServer(false);
    const notes = (await window.apiCall("bootstrap")).notes;
    return { pending, finals: notes.filter((n) => n.content === "version finale hors-ligne").length, drafts: notes.filter((n) => n.content === "brouillon hors-ligne").length };
  });
  assert.equal(r.pending, 1, "une seule opération en file");
  assert.equal(r.finals, 1);
  assert.equal(r.drafts, 0);
});

test("fiche livre : onglet Sessions séparé (résumé + liste), l'onglet Notes ne compte que les notes", async () => {
  const { page, errors } = ctx;
  const r = await page.evaluate(async () => {
    const s = window.state.sessions.find((x) => !x.pending);
    const bookId = Number(s.book_id);
    const nSessions = window.state.sessions.filter((x) => Number(x.book_id) === bookId).length;
    const nNotes = window.state.notes.filter((x) => Number(x.book_id) === bookId).length;
    window.openBookDetailModal(bookId, "sessions");
    await new Promise((res) => setTimeout(res, 200));
    const modal = document.getElementById("app-modal");
    const tabs = [...modal.querySelectorAll('[role="tablist"] .pill')].map((b) => b.innerText.trim());
    return {
      tabs, nSessions, nNotes,
      summary: Boolean(modal.querySelector(".session-summary")),
      editBtns: modal.querySelectorAll('[aria-label="Corriger la session"]').length,
      noteForm: Boolean(modal.querySelector("#md-note-content"))
    };
  });
  assert.ok(r.tabs.includes(`Sessions (${r.nSessions})`), r.tabs.join(" | "));
  assert.ok(r.tabs.includes(`Notes (${r.nNotes})`), r.tabs.join(" | "));
  assert.equal(r.summary, true);
  assert.equal(r.editBtns, r.nSessions);
  assert.equal(r.noteForm, false, "le formulaire de note n'est pas dans l'onglet Sessions");
  assert.deepEqual(errors, []);
});

test("carte citation : une note créée hors-ligne (identifiant « local-… ») s'exporte sans erreur, depuis la fiche et le carnet", async () => {
  const { page, errors } = ctx;
  const r = await page.evaluate(async () => {
    const b = window.state.books.find((x) => x.status === "Terminé") || window.state.books[0];
    const realFetch = window.fetch;
    window.fetch = () => Promise.reject(new TypeError("offline")); // la note reste en file : identifiant local
    await window.recordNote({ bookId: b.id, noteType: "Citation", pageNumber: 7, content: "Une citation écrite sans réseau" });
    window.fetch = realFetch;
    const note = window.state.notes.find((n) => /sans réseau/.test(n.content));
    return { id: String(note.id), bookId: b.id };
  });
  assert.match(r.id, /^local-/);
  // depuis la fiche : le bouton existe et son clic ne lève aucune erreur
  await page.evaluate((id) => window.openBookDetailModal(id, "notes"), r.bookId);
  await wait(200);
  const btn = await page.$('#app-modal button[title="Exporter en Carte Citation"]');
  assert.ok(btn, "bouton d'export présent");
  await btn.click();
  await page.waitForSelector("#story-carousel-track img, #modal-content img", { timeout: 30000 });
  // depuis le carnet
  await page.evaluate(() => { window.closeModal(); window.switchTab("library"); window.setLibViewMode("notes"); window.setLibSearch("sans réseau"); });
  await wait(300);
  assert.equal(await page.$$eval("#lib-results-box .carnet-item", (e) => e.length), 1);
  assert.deepEqual(errors, []);
  await page.evaluate(() => { window.closeModal(); window.setLibSearch(""); window.setLibViewMode("books"); });
  await page.evaluate(async () => { await window.syncFromServer(false); const n = window.state.notes.find((x) => /sans réseau/.test(x.content)); if (n) await window.removeNote(n.id); });
});

test("carnet : chercher deux mots dont l'un est contenu dans l'autre ne casse pas l'affichage", async () => {
  const { page, errors } = ctx;
  await page.evaluate(async () => {
    const b = window.state.books.find((x) => x.status === "Terminé") || window.state.books[0];
    await window.recordNote({ bookId: b.id, noteType: "Citation", content: "Le marché de l'art, une marque" });
    await window.syncFromServer(false);
    window.switchTab("library"); window.setLibViewMode("notes"); window.setLibSearch("mar ar");
  });
  await wait(300);
  const html = await page.$eval("#lib-results-box .carnet-text", (e) => e.innerHTML);
  assert.match(html, /<mark>mar<\/mark>ché/);
  assert.doesNotMatch(html, /<m<|<\/m</, "pas de balise coupée en deux");
  assert.equal(await page.$$eval("#lib-results-box .carnet-text mark", (m) => m.length) >= 3, true);
  await page.evaluate(async () => {
    window.setLibSearch(""); window.setLibViewMode("books");
    const n = window.state.notes.find((x) => /marché de l'art/.test(x.content)); if (n) await window.removeNote(n.id);
  });
  assert.deepEqual(errors, []);
});
