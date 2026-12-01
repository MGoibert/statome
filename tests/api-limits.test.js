import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { makeClient } from "./helpers/api-client.js";
import { LIMITS, sanitizeBookFields } from "../api/validation.js";

let neon;
let c;
before(async () => {
  neon = await installFakeNeon();
  c = makeClient();
  await c.setupOwner();
});
after(() => neon.restore());

test("import de livres : chaque livre est validé, les invalides et doublons sont ignorés, rien ne plante", async () => {
  const r = await c.call("import_books_batch", {
    books: [
      { title: "Livre valide", author: "Autrice", page_count: 300, status: "Terminé", finished_at: "2026-10-01", rating_global: 4.5, genres: ["Fantasy"] },
      { title: "Page invalide", author: "X", page_count: "abc" },          // type impossible → ignoré
      { title: "Date invalide", author: "X", finished_at: "hier" },        // date impossible → ignoré
      { title: "", author: "Sans titre" },                                 // sans titre → ignoré
      "pas un livre",                                                     // pas un objet → ignoré
      { title: "Note démesurée", author: "Y", rating_global: 99 },        // bornée à 5, importée
      { title: "Beaucoup de genres", author: "Z", genres: Array.from({ length: 80 }, (_, i) => "G".repeat(300) + i) },
      { title: "Livre valide", author: "Autrice" }                         // doublon du 1er → ignoré
    ]
  });
  assert.equal(r.ok, true);
  assert.equal(r.imported_count, 3);
  assert.equal(r.skipped_count, 5);
  const books = (await c.call("bootstrap")).books;
  assert.equal(books.find((b) => b.title === "Note démesurée").rating_global, 5);
  const many = books.find((b) => b.title === "Beaucoup de genres");
  assert.ok(many.genres.length <= 30 && many.genres.every((g) => g.length <= 100), "listes bornées");
});

test("listes de genres bornées aussi à l'ajout et à la modification", () => {
  const r = sanitizeBookFields({ genres: Array.from({ length: 100 }, () => "x".repeat(500)), tags: "t".repeat(5000) });
  assert.equal(r.data.genres.length, 30);
  assert.equal(r.data.genres[0].length, 100);
  assert.equal(r.data.tags.length, 1000);
  assert.equal(sanitizeBookFields({ genres: { evil: 1 } }).ok, false);
});

test("plafond de livres par compte : l'ajout et l'import sont refusés proprement", async () => {
  const before = (await c.call("bootstrap")).books.length;
  const saved = LIMITS.books;
  LIMITS.books = before + 1; // un seul livre de marge
  try {
    assert.equal((await c.call("add_book", { title: "Dernier autorisé", author: "A", page_count: 100 })).ok, true);
    const refused = await c.call("add_book", { title: "Un de trop", author: "A", page_count: 100 });
    assert.equal(refused.status, 403);
    assert.match(refused.error, /Limite atteinte/);
    const imp = await c.call("import_books_batch", { books: [{ title: "Import de trop", author: "A" }] });
    assert.equal(imp.status, 403);
  } finally {
    LIMITS.books = saved;
  }
});

test("plafonds de sessions et de notes par compte", async () => {
  const bookId = (await c.call("bootstrap")).books[0].id;
  const saved = { s: LIMITS.reading_sessions, n: LIMITS.book_notes };
  const s0 = (await c.call("bootstrap")).sessions.length;
  const n0 = (await c.call("bootstrap")).notes.length;
  LIMITS.reading_sessions = s0 + 1;
  LIMITS.book_notes = n0 + 1;
  try {
    assert.equal((await c.call("add_session", { book_id: bookId, start_page: 0, end_page: 5, duration_minutes: 5, client_uuid: "lim-s1" })).ok, true);
    assert.equal((await c.call("add_session", { book_id: bookId, start_page: 5, end_page: 9, duration_minutes: 5, client_uuid: "lim-s2" })).status, 403);
    assert.equal((await c.call("add_note", { book_id: bookId, content: "ok", client_uuid: "lim-n1" })).ok, true);
    assert.equal((await c.call("add_note", { book_id: bookId, content: "trop", client_uuid: "lim-n2" })).status, 403);
  } finally {
    LIMITS.reading_sessions = saved.s;
    LIMITS.book_notes = saved.n;
  }
});

test("recherches externes : plafond horaire par compte (429), sans effet sur les autres actions", async () => {
  // La limite est de 600/h : on simule un compte déjà au plafond en pré-remplissant le compteur
  const me = (await c.call("bootstrap")).user;
  await neon.query(`INSERT INTO auth_rate_limits (key, hits, window_start) VALUES ($1, 600, NOW()) ON CONFLICT (key) DO UPDATE SET hits = 600, window_start = NOW()`, [`ext:u${me.uid}`]);
  const blocked = await c.call("quick_autocomplete", { q: "dune" });
  assert.equal(blocked.status, 429);
  assert.match(blocked.error, /Trop de recherches/);
  assert.equal((await c.call("bootstrap")).ok, true, "le reste de l'app n'est pas touché");
});
