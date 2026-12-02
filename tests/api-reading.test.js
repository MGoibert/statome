import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { makeClient } from "./helpers/api-client.js";

let neon;
let c;
let bookId;
before(async () => {
  neon = await installFakeNeon();
  c = makeClient();
  await c.setupOwner();
  bookId = (await c.call("add_book", { title: "Le Livre", page_count: 300, status: "Bibliothèque" })).id;
});
after(() => neon.restore());

test("une session rejouée (même client_uuid) n'est enregistrée qu'une fois", async () => {
  const payload = { book_id: bookId, start_page: 0, end_page: 40, duration_minutes: 30, client_uuid: "uuid-1" };
  assert.equal((await c.call("add_session", payload)).ok, true);
  assert.equal((await c.call("add_session", payload)).ok, true);
  const boot = await c.call("bootstrap");
  assert.equal(boot.sessions.length, 1);
  const book = boot.books.find((b) => b.id === bookId);
  assert.equal(book.current_page, 40);
  assert.equal(book.status, "En cours", "une première session passe le livre en cours");
});

test("la session est datée de son DÉBUT réel", async () => {
  const started = new Date(Date.now() - 3 * 3600 * 1000);
  await c.call("add_session", {
    book_id: bookId, start_page: 40, end_page: 60, duration_minutes: 45,
    client_uuid: "uuid-2", started_at: started.toISOString()
  });
  const boot = await c.call("bootstrap");
  const s = boot.sessions.find((x) => x.end_page === 60);
  assert.ok(Math.abs(new Date(s.start_time).getTime() - started.getTime()) < 1000);
  assert.ok(Math.abs(new Date(s.end_time).getTime() - (started.getTime() + 45 * 60000)) < 1000);
});

test("session validée le lendemain : début et fin réels conservés, durée = temps de lecture effectif", async () => {
  const start = new Date(Date.now() - 10 * 3600 * 1000);          // lecture commencée il y a 10 h
  const pause = new Date(start.getTime() + 30 * 60000);           // pause 30 min plus tard, session validée seulement maintenant
  await c.call("add_session", {
    book_id: bookId, start_page: 63, end_page: 80, duration_minutes: 30,
    client_uuid: "uuid-night", started_at: start.toISOString(), ended_at: pause.toISOString(), from_timer: true
  });
  const s = (await c.call("bootstrap")).sessions.find((x) => x.end_page === 80);
  assert.equal(Number(s.duration_minutes), 30, "durée = 30 min, pas 10 h");
  assert.ok(Math.abs(new Date(s.start_time).getTime() - start.getTime()) < 1000);
  assert.ok(Math.abs(new Date(s.end_time).getTime() - pause.getTime()) < 1000, "fin = instant de la pause");
  // Fin incohérente (avant le début + durée) ou dans le futur : bornée
  await c.call("add_session", {
    book_id: bookId, start_page: 80, end_page: 81, duration_minutes: 20, client_uuid: "uuid-bad-end",
    started_at: start.toISOString(), ended_at: new Date(start.getTime() + 60000).toISOString()
  });
  const bad = (await c.call("bootstrap")).sessions.find((x) => x.end_page === 81);
  assert.ok(new Date(bad.end_time).getTime() >= new Date(bad.start_time).getTime() + 20 * 60000 - 1000);
  await c.call("add_session", {
    book_id: bookId, start_page: 81, end_page: 82, duration_minutes: 5, client_uuid: "uuid-future-end",
    started_at: start.toISOString(), ended_at: new Date(Date.now() + 86400000).toISOString()
  });
  const fut = (await c.call("bootstrap")).sessions.find((x) => x.end_page === 82);
  assert.ok(new Date(fut.end_time).getTime() <= Date.now() + 1000);
});

test("le chrono mémorise le début et la fin réels de la session (reprise sur un autre appareil)", async () => {
  const t0 = Date.now() - 3600000;
  await c.call("save_timer", { book_id: bookId, is_running: false, start_time: null, accumulated_seconds: 600, session_started_ms: t0, last_end_ms: t0 + 600000 });
  const t = (await c.call("bootstrap")).active_timer;
  assert.equal(t.session_started_ms, t0);
  assert.equal(t.last_end_ms, t0 + 600000);
  await c.call("clear_timer");
});

test("une date de début dans le futur est ramenée à maintenant", async () => {
  await c.call("add_session", {
    book_id: bookId, start_page: 60, end_page: 61, duration_minutes: 5,
    client_uuid: "uuid-3", started_at: new Date(Date.now() + 86400000).toISOString()
  });
  const boot = await c.call("bootstrap");
  const s = boot.sessions.find((x) => x.end_page === 61);
  assert.ok(new Date(s.start_time).getTime() <= Date.now());
});

test("une session manuelle ne remet pas le chrono à zéro, une session du chrono oui", async () => {
  await c.call("save_timer", { book_id: bookId, is_running: true, start_time: Date.now() / 1000, accumulated_seconds: 0 });
  await c.call("add_session", { book_id: bookId, start_page: 61, end_page: 62, duration_minutes: 5, client_uuid: "uuid-4" });
  assert.ok((await c.call("bootstrap")).active_timer, "chrono conservé");
  await c.call("add_session", { book_id: bookId, start_page: 62, end_page: 63, duration_minutes: 5, client_uuid: "uuid-5", from_timer: true });
  assert.equal((await c.call("bootstrap")).active_timer, null, "chrono remis à zéro");
});

test("note rejouée sans doublon, suppression par client_uuid", async () => {
  const note = { book_id: bookId, content: "Belle phrase", note_type: "Citation", client_uuid: "note-1" };
  await c.call("add_note", note);
  await c.call("add_note", note);
  assert.equal((await c.call("bootstrap")).notes.length, 1);
  await c.call("delete_note", { client_uuid: "note-1" });
  assert.equal((await c.call("bootstrap")).notes.length, 0);
});

test("un livre ajouté sans genre ni pays n'en reçoit pas d'inventé", async () => {
  const id = (await c.call("add_book", { title: "Sans métadonnées", page_count: 100 })).id;
  const b = (await c.call("bootstrap")).books.find((x) => x.id === id);
  assert.deepEqual(b.genres, []);
  assert.equal(b.author_country, "");
});

test("résumé à la demande : renvoyé avec sa source, jamais stocké", async () => {
  const id = (await c.call("add_book", { title: "Résumé test", page_count: 100 })).id;
  const res = await c.call("fetch_book_summary", { book_id: id });
  assert.equal(res.ok, true);
  assert.equal(typeof res.source, "string");
  const row = await neon.query("SELECT summary FROM books WHERE id = $1", [id]);
  assert.equal(row[0].summary, null);
});

test("aucun appel réseau vers Goodreads", async () => {
  await c.call("enrich_book", { q: "Le Nom du vent Rothfuss", skip_ai: true });
  await c.call("quick_autocomplete", { q: "Dune" });
  await c.call("saga_volumes", { series_name: "Dune", author: "Herbert" });
  assert.ok(neon.externalCalls.length > 0, "des sources externes sont bien interrogées");
  assert.equal(neon.externalCalls.filter((u) => /goodreads/i.test(u)).length, 0);
});

test("tomes d'une série : création, modification, suppression et format API inchangé", async () => {
  const id = (await c.call("add_book", {
    title: "Blue Lock", format: "Série Manga / BD / Comics", page_count: 192,
    magazine_issues: [
      { id: "t1", number: "1", is_hs: false, status: "Terminé", page_count: 192, current_page: 192, finished_at: "2026-01-10" },
      { id: "t2", number: "2", is_hs: false, status: "À lire", page_count: 192, current_page: 0, custom_field: "conservé" }
    ]
  })).id;
  let book = (await c.call("bootstrap")).books.find((b) => b.id === id);
  assert.equal(book.magazine_issues.length, 2);
  assert.equal(book.magazine_issues[1].custom_field, "conservé", "les champs inconnus sont conservés");

  const updated = book.magazine_issues.filter((i) => i.id !== "t1").map((i) => ({ ...i, status: "En cours", current_page: 50 }));
  updated.push({ id: "t3", number: "3", is_hs: false, status: "Wishlist" });
  await c.call("update_book", { book_id: id, data: { magazine_issues: updated } });
  book = (await c.call("bootstrap")).books.find((b) => b.id === id);
  assert.deepEqual(book.magazine_issues.map((i) => `${i.id}:${i.status}:${i.current_page}`), ["t2:En cours:50", "t3:Wishlist:0"]);

  await c.call("add_session", { book_id: id, start_page: 0, end_page: 50, duration_minutes: 20, client_uuid: "vol-s1", volume_key: "t2" });
  const s = (await c.call("bootstrap")).sessions.find((x) => x.book_id === id);
  assert.equal(s.volume_key, "t2");

  await c.call("delete_book", { book_id: id });
  const left = await neon.query("SELECT COUNT(*) AS n FROM book_volumes WHERE book_id = $1", [id]);
  assert.equal(left[0].n, "0");
});

test("revues : les titres courants sont proposés même si la BnF ne les renvoie pas", async () => {
  const { fetchQuickAutocomplete } = await import("../api/enrichment.js");
  const res = await fetchQuickAutocomplete("science", "Magazine / Revue");
  const titles = res.map((r) => r.title);
  assert.ok(titles.includes("Science & Vie"), `« Science & Vie » absent : ${titles.join(" | ")}`);
  assert.ok(titles.includes("Sciences Humaines"));
  assert.equal(res[0].format, "Magazine / Revue");
  assert.equal(res[0].magazine_frequency, "monthly");
  const exact = await fetchQuickAutocomplete("sciences et vie", "Magazine / Revue");
  assert.ok(exact.length === 0 || exact.every((r) => typeof r.title === "string"));
  const fluide = await fetchQuickAutocomplete("fluide", "Magazine / Revue");
  assert.equal(fluide[0].title, "Fluide Glacial");
});

test("note de communauté : nombre d'avis et source conservés, effacés si la note est modifiée à la main", async () => {
  const id = (await c.call("add_book", { title: "Avec note", page_count: 100, popularity_score: 4.43, popularity_count: 1000, popularity_source: "Apple Books + Open Library" })).id;
  let b = (await c.call("bootstrap")).books.find((x) => x.id === id);
  assert.deepEqual([b.popularity_score, b.popularity_count, b.popularity_source], [4.43, 1000, "Apple Books + Open Library"]);
  await c.call("update_book", { book_id: id, data: { popularity_score: 3.5, popularity_count: null, popularity_source: null } });
  b = (await c.call("bootstrap")).books.find((x) => x.id === id);
  assert.deepEqual([b.popularity_score, b.popularity_count, b.popularity_source], [3.5, null, ""]);
});

test("Google Books : le motif exact de l'erreur remonte (clé restreinte, quota) et rien de dégradé n'est mis en cache", async () => {
  const realFetch = globalThis.fetch;
  const cases = [
    [403, { error: { message: "Requests from referer <empty> are blocked.", errors: [{ reason: "API_KEY_HTTP_REFERRER_BLOCKED" }] } }, /^google_books_error:API_KEY_HTTP_REFERRER_BLOCKED$/],
    [429, { error: { message: "Quota exceeded for quota metric 'Queries'" } }, /^google_books_(quota|no_key)$/]
  ];
  for (const [status, body, expected] of cases) {
    globalThis.fetch = async (url, init) => String(url).includes("googleapis.com/books")
      ? new Response(JSON.stringify(body), { status })
      : realFetch(url, init);
    try {
      const r = await c.call("enrich_book", { q: `9780000000${status}`, skip_ai: true });
      assert.ok(r.warnings.some((w) => expected.test(w)), JSON.stringify(r.warnings));
      const cached = await neon.query("SELECT COUNT(*) AS n FROM catalog_cache WHERE query_key LIKE $1", [`9780000000${status}%`]);
      assert.equal(cached[0].n, "0", "un résultat dégradé ne doit pas être mis en cache");
    } finally {
      globalThis.fetch = realFetch;
    }
  }
});

test("corriger une session : pages, durée et date recalculent la vitesse ; seule la sienne est modifiable", async () => {
  await c.call("add_session", { book_id: bookId, start_page: 100, end_page: 110, duration_minutes: 10, client_uuid: "uuid-edit" });
  let s = (await c.call("bootstrap")).sessions.find((x) => x.end_page === 110 && x.start_page === 100);
  const r = await c.call("update_session", { session_id: s.id, end_page: 130, duration_minutes: 60, started_at: "2026-11-20T20:00:00.000Z", is_focused: false });
  assert.equal(r.ok, true);
  s = (await c.call("bootstrap")).sessions.find((x) => x.id === s.id);
  assert.equal(s.pages_read, 30);
  assert.equal(s.duration_minutes, 60);
  assert.equal(Math.round(s.pages_per_hour), 30);
  assert.equal(s.is_focused, false);
  assert.equal(new Date(s.start_time).toISOString(), "2026-11-20T20:00:00.000Z");
  // par client_uuid (session créée hors-ligne sur cet appareil)
  assert.equal((await c.call("update_session", { client_uuid: "uuid-edit", end_page: 120 })).ok, true);
  // une session qui n'existe pas (ou d'un autre compte) : introuvable
  const intruder = await c.call("update_session", { session_id: 999999, end_page: 1 });
  assert.equal(intruder.status, 404);
});

test("corriger une note : contenu, type et page ; une note vide est refusée", async () => {
  await c.call("add_note", { book_id: bookId, content: "Premier jet", note_type: "Citation", page_number: 12, client_uuid: "note-edit" });
  let n = (await c.call("bootstrap")).notes.find((x) => x.content === "Premier jet");
  assert.equal((await c.call("update_note", { note_id: n.id, content: "Version corrigée", note_type: "Commentaire", page_number: 15 })).ok, true);
  n = (await c.call("bootstrap")).notes.find((x) => x.id === n.id);
  assert.deepEqual([n.content, n.note_type, n.page_number], ["Version corrigée", "Commentaire", 15]);
  assert.equal((await c.call("update_note", { note_id: n.id, content: "   " })).status, 400);
});

test("ajout de livre rejoué (même client_uuid, ex. hors-ligne) : un seul livre créé", async () => {
  const payload = { title: "Livre Hors Ligne", author: "A", page_count: 200, status: "Bibliothèque", client_uuid: "book-uuid-1" };
  const a = await c.call("add_book", payload);
  const b = await c.call("add_book", payload);
  assert.equal(a.ok, true);
  assert.equal(b.id, a.id);
  assert.equal((await c.call("bootstrap")).books.filter((x) => x.title === "Livre Hors Ligne").length, 1);
});

test("revue mensuelle : ajout et mise à jour avec une date « AAAA-MM » acceptés (régression validation)", async () => {
  const added = await c.call("add_book", { title: "Science & Vie (test)", format: "Magazine / Revue", magazine_frequency: "Mensuel", magazine_last_release_date: "2026-11", magazine_ref_number: 1190, page_count: 1 });
  assert.equal(added.ok, true, JSON.stringify(added));
  const upd = await c.call("update_book", { book_id: added.id, data: { magazine_last_release_date: "2026-12", magazine_ref_number: 1191 } });
  assert.equal(upd.ok, true, JSON.stringify(upd));
  const book = (await c.call("bootstrap")).books.find((b) => b.id === added.id);
  assert.equal(book.magazine_last_release_date, "2026-12");
});
