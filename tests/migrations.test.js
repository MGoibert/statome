import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon, TEST_CONN } from "./helpers/fake-neon.js";
import { ensureSchema } from "../api/db.js";
import { LATEST_SCHEMA_VERSION } from "../api/migrations.js";

let neon;
before(async () => {
  neon = await installFakeNeon();
  // Base « historique » : schéma minimal d'avant les migrations, avec des orphelins.
  await neon.db.exec(`
    CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, display_name TEXT, is_admin BOOLEAN DEFAULT FALSE, plan TEXT, created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE books (id SERIAL PRIMARY KEY, user_id INTEGER, title TEXT, author TEXT, status TEXT, page_count INTEGER, current_page INTEGER, started_at DATE, finished_at DATE, format TEXT, genres TEXT);
    CREATE TABLE reading_sessions (id SERIAL PRIMARY KEY, user_id INTEGER, book_id INTEGER, start_time TIMESTAMPTZ, duration_minutes REAL, pages_read INTEGER);
    CREATE TABLE book_notes (id SERIAL PRIMARY KEY, user_id INTEGER, book_id INTEGER, content TEXT);
    CREATE TABLE active_timer (id INTEGER PRIMARY KEY, user_id INTEGER, book_id INTEGER, is_running BOOLEAN);
    INSERT INTO users (email, password_hash, is_admin) VALUES ('owner@x.fr', 'a:b', FALSE), ('reader@x.fr', 'a:b', FALSE);
    INSERT INTO books (user_id, title, status) VALUES (1, 'Gardé', 'À acheter'), (2, 'Gardé aussi', 'En cours'), (99, 'Orphelin', 'Terminé');
    INSERT INTO reading_sessions (user_id, book_id, duration_minutes) VALUES (1, 1, 10), (1, 999, 5);
    INSERT INTO book_notes (user_id, book_id, content) VALUES (2, 2, 'ok'), (2, 999, 'orpheline');
    INSERT INTO active_timer (id, user_id, book_id, is_running) VALUES (1, 1, 999, TRUE);
  `);
});
after(() => neon.restore());

test("migration d'une base existante : données conservées, orphelins nettoyés, contraintes posées", async () => {
  await ensureSchema(TEST_CONN);
  const v = await neon.query("SELECT MAX(version) AS v FROM schema_migrations");
  assert.equal(Number(v[0].v), LATEST_SCHEMA_VERSION);

  const books = await neon.query("SELECT title, status FROM books ORDER BY id");
  assert.deepEqual(books, [{ title: "Gardé", status: "Wishlist" }, { title: "Gardé aussi", status: "En cours" }]);
  assert.equal((await neon.query("SELECT COUNT(*) AS c FROM reading_sessions"))[0].c, "1");
  assert.equal((await neon.query("SELECT COUNT(*) AS c FROM book_notes"))[0].c, "1");
  assert.equal((await neon.query("SELECT book_id FROM active_timer"))[0].book_id, null);
  assert.equal((await neon.query("SELECT is_admin FROM users WHERE id = 1"))[0].is_admin, "t", "le compte n°1 garde ses droits");

  // Cascade : supprimer un livre supprime ses sessions
  await neon.query("DELETE FROM books WHERE id = 1");
  assert.equal((await neon.query("SELECT COUNT(*) AS c FROM reading_sessions"))[0].c, "0");
});

test("migration 13 : les comptes existants gardent leurs réglages, les nouveaux ont les défauts apaisés", async () => {
  const before = await neon.query("SELECT gentle_defaults FROM users ORDER BY id");
  assert.ok(before.length > 0 && before.every((u) => u.gentle_defaults === "f"), JSON.stringify(before));
  await neon.query("INSERT INTO users (email, password_hash) VALUES ('nouveau@x.fr', 'a:b')");
  assert.equal((await neon.query("SELECT gentle_defaults FROM users WHERE email = 'nouveau@x.fr'"))[0].gentle_defaults, "t");
});

test("migration 14 : les lectures sans durée de la version précédente passent en « heure non précisée »", async () => {
  const { MIGRATIONS } = await import("../api/migrations.js");
  await neon.query("INSERT INTO books (user_id, title, status) VALUES (1, 'Sessions', 'En cours')");
  const bid = (await neon.query("SELECT id FROM books WHERE title = 'Sessions'"))[0].id;
  await neon.query("INSERT INTO reading_sessions (user_id, book_id, duration_minutes, time_unknown) VALUES (1, $1, 0, FALSE), (1, $1, 25, FALSE)", [bid]);
  for (const stmt of MIGRATIONS.find((m) => m.version === 14).statements) await neon.query(stmt);
  const rows = await neon.query("SELECT duration_minutes, time_unknown FROM reading_sessions WHERE book_id = $1 ORDER BY duration_minutes", [bid]);
  assert.deepEqual(rows.map((r) => r.time_unknown), ["t", "f"]);
});

test("les migrations sont idempotentes", async () => {
  await neon.query("DELETE FROM schema_migrations");
  const { MIGRATIONS } = await import("../api/migrations.js");
  for (const m of MIGRATIONS) {
    for (const stmt of m.statements) await neon.query(stmt);
  }
  assert.ok(true);
});

test("migration des tomes/numéros JSON vers book_volumes", async () => {
  const { MIGRATIONS } = await import("../api/migrations.js");
  const issues = JSON.stringify([
    { id: "a1", number: "1", is_hs: false, title: "", status: "Terminé", page_count: 192, current_page: 192, rating: 4.5, finished_at: "2026-03-02", cover_url: "", release_date: "2026-02" },
    { id: "a2", number: "2", is_hs: false, status: "En cours", page_count: "200", current_page: 40 },
    { number: "HS 1", is_hs: true, status: "À lire" },
    "pas un objet"
  ]);
  await neon.query("INSERT INTO books (user_id, title, format, magazine_issues) VALUES (2, 'One Piece', 'Série Manga / BD / Comics', $1)", [issues]);
  await neon.query("INSERT INTO books (user_id, title, magazine_issues) VALUES (2, 'JSON cassé', '[{\"id\": ')");
  for (const stmt of MIGRATIONS.find((m) => m.version === 6).statements) await neon.query(stmt);
  const rows = await neon.query("SELECT client_key, number, is_special, status, page_count, rating, finished_at, extra FROM book_volumes ORDER BY position");
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { client_key: "a1", number: "1", is_special: "f", status: "Terminé", page_count: "192", rating: "4.5", finished_at: "2026-03-02", extra: '{"release_date": "2026-02"}' });
  assert.equal(rows[1].page_count, "200");
  assert.equal(rows[2].client_key, "k3");
  assert.equal(rows[2].is_special, "t");
});
