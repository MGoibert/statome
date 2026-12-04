import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, setOffline, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); });
after(async () => { await setOffline(false); await ctx.browser.close(); });

test("une session enregistrée hors-ligne survit à la sync et part au retour du réseau", async () => {
  const { page, errors } = ctx;
  await login(page);
  const bookId = await page.evaluate(() => window.state.books.find((b) => b.status === "En cours").id);
  const before = await page.evaluate(() => window.state.sessions.length);

  await setOffline(true);
  const res = await page.evaluate((id) => window.recordSession({
    bookId: id, startPage: 400, endPage: 430, durationMin: 20, isFocused: true
  }), bookId);
  assert.equal(res.queued, true);
  await page.evaluate(() => window.syncFromServer(false));
  assert.equal(await page.evaluate(() => window.state.sessions.length), before + 1, "la session locale n'est pas écrasée");
  assert.equal(await page.evaluate(() => window.pendingCount()), 1);
  assert.match(await page.$eval("#sync-text", (el) => el.textContent), /en attente/);

  // Simule un rechargement de l'app hors-ligne : la session est toujours là
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.state && window.state.sessions.length > 0);
  assert.equal(await page.evaluate(() => window.state.sessions.length), before + 1);

  await setOffline(false);
  await page.evaluate(() => window.syncFromServer(false));
  await wait(300);
  assert.equal(await page.evaluate(() => window.pendingCount()), 0);
  const after = await page.evaluate(() => window.state.sessions.filter((s) => !s.pending).length);
  assert.equal(after, before + 1, "la session est arrivée une seule fois sur le serveur");
  assert.deepEqual(errors, []);
});

test("file hors-ligne : une opération créée par un autre compte n'est jamais rejouée sur celui-ci", async () => {
  const { page } = ctx;
  await login(page);
  const res = await page.evaluate(async () => {
    const before = JSON.stringify(window.state.goals);
    localStorage.setItem("statome_outbox_v1", JSON.stringify([
      { action: "save_goals", payload: { annual_books: 999, daily_minutes: 1 }, queued_at: Date.now(), owner: 987654321 }
    ]));
    await window.syncFromServer(false);
    const boot = await window.apiCall("bootstrap");
    return { pending: window.pendingCount(), annual: boot.goals && boot.goals.annual_books, before };
  });
  assert.equal(res.pending, 0, "file vidée");
  assert.notEqual(Number(res.annual), 999, "l'objectif de l'autre compte n'a pas été appliqué");
});

test("erreur serveur passagère (500) : la session est gardée puis envoyée, sans doublon", async () => {
  const { page } = ctx;
  await login(page);
  const r = await page.evaluate(async () => {
    const id = window.state.books.find((b) => b.status === "En cours").id;
    const realFetch = window.fetch;
    window.fetch = (url, init) => (String(url).includes("action=add_session")
      ? Promise.resolve(new Response(JSON.stringify({ ok: false, error: "Erreur serveur inattendue" }), { status: 500, headers: { "Content-Type": "application/json" } }))
      : realFetch(url, init));
    const res = await window.recordSession({ bookId: id, startPage: 10, endPage: 11, durationMin: 7, isFocused: true });
    const pending = window.pendingCount();
    window.fetch = realFetch;
    await window.syncFromServer(false);
    const boot = await window.apiCall("bootstrap");
    return { queued: res.queued, pending, after: window.pendingCount(), onServer: boot.sessions.filter((s) => Number(s.duration_minutes) === 7 && s.end_page === 11).length };
  });
  assert.equal(r.queued, true);
  assert.equal(r.pending, 1);
  assert.equal(r.after, 0);
  assert.equal(r.onServer, 1);
});

test("chrono : refus définitif du serveur → le chrono est restauré, rien n'est perdu", async () => {
  const { page } = ctx;
  await login(page);
  const r = await page.evaluate(async () => {
    const book = window.state.books.find((b) => b.status === "En cours");
    window.switchTab("reading");
    window.state.timer = { bookId: book.id, isRunning: false, startTimeMs: null, accumulatedSec: 900, sessionStartMs: Date.now() - 3600000, lastEndMs: Date.now() - 2700000, isFocused: true };
    const before = window.state.sessions.length;
    const realFetch = window.fetch;
    window.fetch = (url, init) => (String(url).includes("action=add_session")
      ? Promise.resolve(new Response(JSON.stringify({ ok: false, error: "Livre introuvable." }), { status: 404, headers: { "Content-Type": "application/json" } }))
      : realFetch(url, init));
    await window.confirmTimerSession(book.id, Number(book.current_page || 0));
    window.fetch = realFetch;
    return { acc: window.state.timer.accumulatedSec, sessions: window.state.sessions.length - before, pending: window.pendingCount() };
  });
  assert.equal(r.acc, 900, "chrono restauré");
  assert.equal(r.sessions, 0, "pas de session fantôme");
  assert.equal(r.pending, 0);
});

test("ajout de livre hors connexion : visible tout de suite, sessions possibles, envoyé une seule fois au retour du réseau", async () => {
  const { page, errors } = ctx;
  await login(page);
  await setOffline(true);
  const local = await page.evaluate(async () => {
    window.switchTab("add");
    window.resetAddDraft();
    Object.assign(window.state.addDraft, { title: "Livre de Librairie Hors Ligne", author: "Autrice X", page_count: 250, status: "En cours" });
    window.syncAddDraft = () => {};
    await window.submitNewBook();
    const b = window.state.books.find((x) => x.title === "Livre de Librairie Hors Ligne");
    // on lit déjà dessus, toujours sans réseau
    await window.recordSession({ bookId: b.id, startPage: 0, endPage: 20, durationMin: 15, isFocused: true });
    return { id: b.id, pending: b.pending, queue: window.pendingCount() };
  });
  assert.ok(local.id < 0, "numéro provisoire");
  assert.equal(local.pending, true);
  assert.equal(local.queue, 2, "ajout + session en file");
  await setOffline(false);
  await page.evaluate(() => window.syncFromServer(false));
  await wait(300);
  const after = await page.evaluate(async () => {
    const boot = await window.apiCall("bootstrap");
    const books = boot.books.filter((b) => b.title === "Livre de Librairie Hors Ligne");
    const s = boot.sessions.filter((x) => books[0] && x.book_id === books[0].id);
    for (const b of books) await window.apiCall("delete_book", { book_id: b.id });
    await window.syncFromServer(false);
    return { count: books.length, sessions: s.length, realId: books[0] && books[0].id, queue: window.pendingCount() };
  });
  assert.equal(after.count, 1, "un seul livre créé");
  assert.ok(after.realId > 0);
  assert.equal(after.sessions, 1, "la session hors-ligne est rattachée au vrai livre");
  assert.equal(after.queue, 0);
  assert.deepEqual(errors, []);
});

test("livre ajouté hors-ligne puis refusé : ses sessions et notes en attente sont annulées avec lui, un seul message", async () => {
  const { page } = ctx;
  await login(page);
  const r = await page.evaluate(async () => {
    const owner = JSON.parse(localStorage.getItem("statome_auth_user_v1") || "{}");
    const temp = -Date.now();
    const bookPayload = { title: "Livre Refusé Test", author: "A", page_count: "pas-un-nombre", format: "Broché", status: "En cours", client_uuid: "refused-book-1", _temp_id: temp };
    window.addPendingLocalBook(bookPayload, temp);
    localStorage.setItem("statome_outbox_v1", JSON.stringify([
      { action: "add_book", payload: bookPayload, queued_at: Date.now(), owner: owner.uid || null },
      { action: "add_session", payload: { book_id: temp, start_page: 0, end_page: 9, duration_minutes: 8, client_uuid: "dep-s1" }, queued_at: Date.now(), owner: owner.uid || null },
      { action: "add_note", payload: { book_id: temp, content: "note liée", client_uuid: "dep-n1" }, queued_at: Date.now(), owner: owner.uid || null }
    ]));
    document.getElementById("toast-host")?.replaceChildren();
    await window.syncFromServer(false);
    const toasts = [...document.querySelectorAll("#toast-host .toast")].map((e) => e.innerText);
    return { toasts, pending: window.pendingCount(), stillThere: window.state.books.some((b) => b.title === "Livre Refusé Test") };
  });
  assert.equal(r.toasts.length, 1, `un seul message : ${r.toasts.join(" || ")}`);
  assert.match(r.toasts[0], /Livre Refusé Test/);
  assert.match(r.toasts[0], /2 enregistrements/);
  assert.equal(r.pending, 0, "file vidée");
  assert.equal(r.stillThere, false, "le livre fantôme a disparu");
});

test("session refusée par le serveur : la progression affichée revient à celle du serveur", async () => {
  const { page } = ctx;
  await login(page);
  const r = await page.evaluate(async () => {
    const b = window.state.books.find((x) => x.status === "En cours" && !/audio|manga|magazine/i.test(x.format || ""));
    const serverPage = Number((await window.apiCall("bootstrap")).books.find((x) => x.id === b.id).current_page);
    const realFetch = window.fetch;
    window.fetch = (u, i) => (String(u).includes("action=add_session")
      ? Promise.resolve(new Response(JSON.stringify({ ok: false, error: "Livre introuvable." }), { status: 404, headers: { "Content-Type": "application/json" } }))
      : realFetch(u, i));
    window.openManualSessionModal(b.id);
    document.getElementById("m-sess-start").value = String(serverPage);
    document.getElementById("m-sess-end").value = String(serverPage + 33);
    document.getElementById("m-sess-dur").value = "20";
    await window.saveManualSession(b.id);
    await new Promise((res) => setTimeout(res, 500));
    window.fetch = realFetch;
    const local = window.state.books.find((x) => x.id === b.id).current_page;
    return { serverPage, local, sessionsGhost: window.state.sessions.some((s) => s.pending && s.client_uuid && Number(s.end_page) === serverPage + 33) };
  });
  assert.equal(r.local, r.serverPage, "pas de progression fantôme");
  assert.equal(r.sessionsGhost, false);
});

test("stockage local plein : copie réduite aux sessions récentes et message (au lieu d'un échec silencieux)", async () => {
  const { page } = ctx;
  await login(page);
  const r = await page.evaluate(() => {
    const realSet = Storage.prototype.setItem;
    const sessions = window.state.sessions;
    window.state.sessions = Array.from({ length: 3000 }, (_, i) => ({ ...sessions[0], id: `bulk-${i}` }));
    document.getElementById("toast-host")?.replaceChildren();
    // le navigateur refuse tout ce qui dépasse ~300 Ko
    Storage.prototype.setItem = function (k, v) { if (String(v).length > 300000) throw new DOMException("quota", "QuotaExceededError"); return realSet.call(this, k, v); };
    window.saveLocalCache();
    Storage.prototype.setItem = realSet;
    const stored = JSON.parse(localStorage.getItem("statome_data_cache_v3") || "{}");
    window.state.sessions = sessions;
    return { storedSessions: (stored.sessions || []).length, toast: document.getElementById("toast-host").innerText };
  });
  assert.equal(r.storedSessions, 400);
  assert.match(r.toast, /400 dernières sessions/);
});
