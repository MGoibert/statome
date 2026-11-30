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
