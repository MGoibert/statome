import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { makeClient, TEST_ENV } from "./helpers/api-client.js";

let neon;
before(async () => { neon = await installFakeNeon(); });
after(() => neon.restore());

test("auth_setup exige le SETUP_TOKEN et ne fonctionne qu'une fois", async () => {
  const c = makeClient();
  const bad = await c.call("auth_setup", { email: "x@y.fr", password: "Motdepasse-solide-1", setup_token: "nope" });
  assert.equal(bad.status, 403);
  const ok = await c.setupOwner();
  assert.equal(ok.ok, true);
  assert.equal(ok.user.admin, true);
  const again = await c.setupOwner("other@test.fr");
  assert.equal(again.status, 403);
});

test("le rôle admin est relu en base, pas dans le token", async () => {
  const c = makeClient();
  const login = await c.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" });
  c.setToken(login.token);
  assert.equal((await c.call("admin_get_dashboard")).ok, true);
  await neon.query("UPDATE users SET is_admin = FALSE WHERE email = 'owner@test.fr'");
  assert.equal((await c.call("admin_get_dashboard")).status, 403);
  await neon.query("UPDATE users SET is_admin = TRUE WHERE email = 'owner@test.fr'");
});

test("changer de mot de passe révoque les autres sessions", async () => {
  const a = makeClient();
  const b = makeClient();
  a.setToken((await a.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" })).token);
  b.setToken((await b.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" })).token);
  const chg = await a.call("auth_change_password", { current_password: "Motdepasse-solide-1", new_password: "Nouveau-passe-2" });
  assert.equal(chg.ok, true);
  a.setToken(chg.token);
  assert.equal((await b.call("bootstrap")).status, 401, "l'autre appareil est déconnecté");
  assert.equal((await a.call("bootstrap")).ok, true, "l'appareil courant reste connecté");
  await a.call("auth_change_password", { current_password: "Nouveau-passe-2", new_password: "Motdepasse-solide-1" });
});

test("un token signé avec un autre secret est refusé", async () => {
  const other = makeClient({ ...TEST_ENV, JWT_SECRET: "un-autre-secret-0123456789abcdef0123456789" });
  const r = await other.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" });
  const c = makeClient();
  assert.equal((await c.call("bootstrap", {}, { token: r.token })).status, 401);
});

test("JWT_SECRET absent : erreur générique, jamais de token forgeable", async () => {
  const c = makeClient({ ...TEST_ENV, JWT_SECRET: "" });
  const r = await c.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" });
  assert.equal(r.status, 500);
  assert.ok(!/JWT|SQL|Neon/i.test(r.error));
});

test("limitation des tentatives de connexion", async () => {
  const c = makeClient();
  c.setIp("10.9.9.9");
  let last;
  for (let i = 0; i < 9; i++) {
    last = await c.call("auth_login", { email: "victim@test.fr", password: "mauvais-mdp" });
  }
  assert.equal(last.status, 429);
});

test("inscription : code requis, mot de passe robuste, pas d'énumération brute", async () => {
  const owner = makeClient();
  await owner.setToken((await owner.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" })).token);
  await owner.call("admin_update_settings", { beta_open: true, invite_code: "LECTURE42", max_users: 10 });
  const c = makeClient();
  c.setIp("10.1.1.1");
  assert.equal((await c.call("auth_register", { invite_code: "FAUX", email: "a@b.fr", password: "Motdepasse-solide-1" })).status, 403);
  assert.equal((await c.call("auth_register", { invite_code: "lecture42", email: "a@b.fr", password: "court" })).status, 400);
  const ok = await c.call("auth_register", { invite_code: "lecture42", email: "a@b.fr", password: "Motdepasse-solide-1" });
  assert.equal(ok.ok, true);
  assert.equal(ok.user.admin, false);
  const dup = await c.call("auth_register", { invite_code: "lecture42", email: "A@b.fr", password: "Motdepasse-solide-1" });
  assert.equal(dup.status, 400);
});

test("isolation : impossible d'écrire sur le livre d'un autre utilisateur", async () => {
  const owner = makeClient();
  owner.setToken((await owner.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" })).token);
  const book = await owner.call("add_book", { title: "Livre privé", page_count: 100 });
  const intruder = makeClient();
  intruder.setToken((await intruder.call("auth_login", { email: "a@b.fr", password: "Motdepasse-solide-1" })).token);
  assert.equal((await intruder.call("add_session", { book_id: book.id, start_page: 0, end_page: 10, duration_minutes: 5 })).status, 404);
  assert.equal((await intruder.call("add_note", { book_id: book.id, content: "x" })).status, 404);
  assert.equal((await intruder.call("delete_book", { book_id: book.id })).status, 404);
  await intruder.call("update_book", { book_id: book.id, data: { title: "piraté" } });
  const boot = await owner.call("bootstrap");
  assert.equal(boot.books.find((b) => b.id === book.id).title, "Livre privé");
});

test("suppression de compte : mot de passe requis et effacement complet", async () => {
  const c = makeClient();
  c.setToken((await c.call("auth_login", { email: "a@b.fr", password: "Motdepasse-solide-1" })).token);
  const b = await c.call("add_book", { title: "À effacer", page_count: 50 });
  await c.call("add_session", { book_id: b.id, start_page: 0, end_page: 10, duration_minutes: 5 });
  await c.call("submit_feedback", { message: "Super app" });
  assert.equal((await c.call("delete_my_account", { password: "faux" })).status, 401);
  assert.equal((await c.call("delete_my_account", { password: "Motdepasse-solide-1" })).ok, true);
  const left = await neon.query(
    "SELECT (SELECT COUNT(*) FROM users WHERE email='a@b.fr') AS u, (SELECT COUNT(*) FROM beta_feedback WHERE message='Super app') AS f, (SELECT COUNT(*) FROM books WHERE title='À effacer') AS b"
  );
  assert.deepEqual(left[0], { u: "0", f: "0", b: "0" });
});

test("les erreurs SQL ne fuient pas vers le client", async () => {
  const c = makeClient();
  c.setToken((await c.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" })).token);
  // Une valeur invalide est refusée proprement (400, message clair)…
  const bad = await c.call("update_book", { book_id: 1, data: { page_count: "pas-un-nombre" } });
  assert.equal(bad.status, 400);
  assert.match(bad.error, /nombre de pages/);
  // …un identifiant démesuré est « introuvable » (plus jamais une erreur SQL)…
  for (const [action, body] of [["update_book", { book_id: 1e12, data: { title: "x" } }], ["delete_book", { book_id: 1e12 }],
    ["add_session", { book_id: 1e12, start_page: 0, end_page: 1, duration_minutes: 5 }], ["add_note", { book_id: 1e12, content: "x" }],
    ["update_session", { session_id: 1e12, end_page: 5 }], ["update_note", { note_id: 1e12, content: "x" }]]) {
    const gone = await c.call(action, body);
    assert.equal(gone.status, 404, action);
  }
  // …et une vraie panne de base reste un message générique, sans détail SQL (on casse une table le temps du test)
  const silence = console.error;
  console.error = () => {};
  try {
    await neon.query("ALTER TABLE book_notes RENAME TO book_notes_cassee");
    const bookId = (await c.call("add_book", { title: "Pour la panne", author: "A", page_count: 10 })).id;
    const r = await c.call("add_note", { book_id: bookId, content: "x" });
    assert.equal(r.status, 500);
    assert.ok(!/SQL|syntax|relation|book_notes|Neon/i.test(r.error), r.error);
  } finally {
    await neon.query("ALTER TABLE book_notes_cassee RENAME TO book_notes");
    console.error = silence;
  }
});

test("mot de passe démesuré refusé (pas de calcul scrypt sur des Mo), connexion inconnue sans court-circuit", async () => {
  // Les tests précédents épuisent la limite de tentatives sur ce compte : on la neutralise ici
  const env = { ...TEST_ENV, RATE_LIMIT_DISABLED: "1" };
  const c = makeClient(env);
  const huge = "x".repeat(300) + "A1!";
  const r = await c.call("auth_login", { email: "owner@test.fr", password: huge });
  assert.equal(r.status, 401);
  const unknown = await c.call("auth_login", { email: "personne@test.fr", password: "Motdepasse-solide-1" });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.error, r.error, "même message pour un email inconnu");
  const a = makeClient(env);
  a.setToken((await a.call("auth_login", { email: "owner@test.fr", password: "Motdepasse-solide-1" })).token);
  const chg = await a.call("auth_change_password", { current_password: "Motdepasse-solide-1", new_password: "y".repeat(257) });
  assert.equal(chg.ok, false);
  assert.match(chg.error, /256/);
});
