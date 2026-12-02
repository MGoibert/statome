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

test("pages et durées démesurées : bornées, jamais une erreur de base", async () => {
  const bookId = (await c.call("bootstrap")).books[0].id;
  const r = await c.call("add_session", { book_id: bookId, start_page: 5e12, end_page: 9e12, duration_minutes: 9e9, client_uuid: "huge-1" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const s = (await c.call("bootstrap")).sessions.find((x) => x.start_page === 1000000);
  assert.ok(s, "page bornée à 1 000 000");
  assert.ok(s.duration_minutes <= 1440, "durée bornée à 24 h");
  assert.equal((await c.call("update_session", { session_id: s.id, end_page: 9e15 })).ok, true);
});

test("ajout de livre rejoué EN MÊME TEMPS (deux onglets) : un seul livre, même identifiant", async () => {
  const payload = { title: "Livre Concurrent", author: "A", page_count: 100, client_uuid: "concurrent-1" };
  const results = await Promise.all([c.call("add_book", payload), c.call("add_book", payload), c.call("add_book", payload)]);
  assert.ok(results.every((r) => r.ok), JSON.stringify(results));
  assert.equal(new Set(results.map((r) => r.id)).size, 1, "tous renvoient le même livre");
  assert.equal((await c.call("bootstrap")).books.filter((b) => b.title === "Livre Concurrent").length, 1);
});

test("import : le plafond ne compte que les livres réellement ajoutés (les doublons ne bloquent pas un ré-import)", async () => {
  const have = (await c.call("bootstrap")).books;
  const saved = LIMITS.books;
  LIMITS.books = have.length + 1; // une seule place libre
  try {
    const sameBooks = have.slice(0, 4).map((b) => ({ title: b.title, author: b.author }));
    const reimport = await c.call("import_books_batch", { books: [...sameBooks, { title: "Seul vrai nouveau", author: "Z" }] });
    assert.equal(reimport.ok, true, JSON.stringify(reimport));
    assert.equal(reimport.imported_count, 1);
    const tooMany = await c.call("import_books_batch", { books: [{ title: "Nouveau A", author: "Z" }, { title: "Nouveau B", author: "Z" }] });
    assert.equal(tooMany.status, 403);
  } finally {
    LIMITS.books = saved;
  }
});

test("réglages et historique de relectures : bornés (objet simple, taille limitée)", async () => {
  const huge = { items: Array.from({ length: 5000 }, (_, i) => ({ id: `g${i}`, label: "x".repeat(50) })) };
  const saved = await c.call("save_goals", { annual_books: 30, daily_minutes: 30, config: huge });
  assert.equal(saved.ok, true);
  assert.equal(saved.goals.config, null, "config trop volumineuse ignorée");
  assert.equal((await c.call("save_goals", { annual_books: 30, daily_minutes: 30, config: [1, 2] })).goals.config, null, "un tableau n'est pas un réglage");
  assert.deepEqual((await c.call("save_goals", { annual_books: 30, daily_minutes: 30, config: { streak_mode: "weekly" } })).goals.config, { streak_mode: "weekly" });
  const id = (await c.call("bootstrap")).books[0].id;
  const hist = Array.from({ length: 80 }, (_, i) => ({ read_num: i, finished_at: "2026-01-01", note: "n".repeat(500), nested: { a: 1 } }));
  assert.equal((await c.call("update_book", { book_id: id, data: { read_history: hist } })).ok, true);
  const stored = (await c.call("bootstrap")).books.find((b) => b.id === id).read_history;
  assert.ok(stored.length <= 50 && stored.every((h) => !("nested" in h) && String(h.note).length <= 200));
});

test("restauration : livres invalides ignorés, adresse de couverture et réglages contrôlés", async () => {
  // un compte vide, créé par inscription ouverte, pour restaurer dedans
  const admin = makeClient(); admin.setIp("10.7.7.8");
  admin.setToken((await admin.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" })).token);
  await admin.call("admin_update_settings", { beta_open: true, invite_code: "RESTORE1", max_users: 10 });
  const reg = await makeClient().call("auth_register", { invite_code: "RESTORE1", email: "restore@test.fr", password: "Restore-passe-1", display_name: "R" });
  assert.equal(reg.ok, true, JSON.stringify(reg));
  const user = makeClient(); user.setIp("10.7.7.9"); user.setToken(reg.token);
  const backup = {
    app: "StaTome",
    books: [
      { id: 1, title: "Bon livre", author: "A", page_count: 100, status: "Terminé", cover_url: "javascript:alert(1)", genres: Array.from({ length: 90 }, (_, i) => `g${i}`) },
      { id: 2, title: "Mauvaise page", author: "A", page_count: "abc" },
      { id: 3, title: "Date impossible", author: "A", finished_at: "2026-02-31" },
      "n'importe quoi"
    ],
    sessions: [{ book_id: 1, start_time: "2026-11-01T10:00:00Z", duration_minutes: 10, start_page: 0, end_page: 5 }, { book_id: 2, start_time: "2026-11-01T10:00:00Z", duration_minutes: 10, end_page: 3 }],
    notes: [],
    goals: { annual_books: 20, daily_minutes: 20, config: [1, 2, 3] }
  };
  const r = await user.call("restore_backup", { backup });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.books, 1);
  assert.equal(r.skipped_books, 3);
  assert.equal(r.sessions, 1, "la session du livre ignoré n'est pas restaurée");
  const boot = await user.call("bootstrap");
  assert.equal(boot.books[0].cover_url, "", "javascript: refusé");
  assert.ok(boot.books[0].genres.length <= 30);
  assert.equal(boot.goals.config, null);
});

test("relecture : la critique archivée garde toute sa longueur, et l'historique n'est jamais effacé s'il est trop gros", async () => {
  const id = (await c.call("bootstrap")).books[0].id;
  const longReview = "Une critique très détaillée. ".repeat(500); // ~14 500 caractères
  const first = [{ read_num: 1, started_at: "2025-01-01", finished_at: "2025-02-01", rating_global: 4.5, review: longReview }];
  assert.equal((await c.call("update_book", { book_id: id, data: { read_history: first } })).ok, true);
  let stored = (await c.call("bootstrap")).books.find((b) => b.id === id).read_history;
  assert.equal(stored[0].review, longReview, "critique intacte (avant : coupée à 200 caractères)");
  assert.equal(stored[0].rating_global, 4.5);

  // trop gros : 50 relectures de 20 000 caractères → on garde les plus RÉCENTES, on n'efface rien d'un coup
  const many = Array.from({ length: 50 }, (_, i) => ({ read_num: i + 1, finished_at: "2026-01-01", review: "x".repeat(20000) }));
  assert.equal((await c.call("update_book", { book_id: id, data: { read_history: many } })).ok, true);
  stored = (await c.call("bootstrap")).books.find((b) => b.id === id).read_history;
  assert.ok(stored.length >= 5 && stored.length < 50, `${stored.length} relectures gardées`);
  assert.equal(stored[stored.length - 1].read_num, 50, "la plus récente est conservée");
  assert.ok(stored.every((h) => h.review.length === 20000));
});
