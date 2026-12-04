import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { makeClient, TEST_ENV } from "./helpers/api-client.js";

const PASS = "Motdepasse-solide-1";
let neon, owner, realFetch;
let external = 0;
before(async () => {
  neon = await installFakeNeon();
  realFetch = globalThis.fetch;
  const fake = globalThis.fetch;
  // Seules les sources de livres sont simulées : Google Books renvoie un livre, le reste est muet
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes("googleapis.com")) {
      external++;
      return Response.json({ items: [{ id: "x", volumeInfo: { title: "Livre Cache", authors: ["Autrice Cache"], language: "fr", categories: ["Fiction / Romance"], description: "Une histoire d'amour au bord de la mer, avec des secrets de famille." } }] });
    }
    if (/^https?:\/\/(?!fake-neon)/.test(u)) { external++; return new Response("{}", { status: 404 }); }
    return fake(url, init);
  };
  owner = makeClient();
  await owner.setupOwner();
  await owner.call("admin_update_settings", { beta_open: true, invite_code: "INVITE-TEST", max_users: 50 });
});
after(() => { globalThis.fetch = realFetch; neon.restore(); });

let ipN = 0;
const anon = () => { const c = makeClient(TEST_ENV); c.setIp(`10.9.0.${++ipN}`); return c; };
async function register(email, extra = {}) {
  const c = anon();
  const r = await c.call("auth_register", { invite_code: "invite-test", email, password: PASS, display_name: "Test", ...extra });
  assert.equal(r.status, 200, r.error);
  c.setToken(r.token);
  return { c, uid: r.user.uid };
}

test("inscription : provenance filtrée et accord e-mail seulement s'il est donné", async () => {
  const a = await register("a@test.fr", { source: "insta", email_opt_in: true });
  const b = await register("b@test.fr", { source: "<script>", email_opt_in: "oui" });
  const adm = await owner.call("admin_get_dashboard");
  const ua = adm.users.find((u) => u.id === a.uid), ub = adm.users.find((u) => u.id === b.uid);
  assert.deepEqual([ua.source, ua.email_opt_in], ["insta", true]);
  assert.deepEqual([ub.source, ub.email_opt_in], ["", false]);
  assert.equal((await a.c.call("bootstrap")).email_opt_in, true);
  await a.c.call("set_email_opt_in", { email_opt_in: false });
  assert.equal((await a.c.call("bootstrap")).email_opt_in, false);
});

test("mesure du retour : un point par jour d'ouverture et par compte, cohortes J+1 / J+7", async () => {
  const c = await register("c@test.fr", { source: "threads" });
  await c.c.call("bootstrap");
  await c.c.call("bootstrap");
  const days = await neon.query("SELECT COUNT(*) AS n FROM user_activity_days WHERE user_id = $1", [c.uid]);
  assert.equal(Number(days[0].n), 1, "deux ouvertures le même jour = un seul point");

  // Compte vieilli de 10 jours, revenu le lendemain et au 8e jour, avec un livre
  await c.c.call("add_book", { title: "Un livre", author: "X", page_count: 100, status: "À lire" });
  await neon.query("UPDATE users SET created_at = NOW() - INTERVAL '10 days' WHERE id = $1", [c.uid]);
  await neon.query("INSERT INTO user_activity_days (user_id, day) VALUES ($1, (NOW() AT TIME ZONE 'UTC')::date - 10), ($1, (NOW() AT TIME ZONE 'UTC')::date - 9), ($1, (NOW() AT TIME ZONE 'UTC')::date - 2)", [c.uid]);
  const adm = await owner.call("admin_get_dashboard");
  const th = adm.cohorts.find((x) => x.source === "threads");
  assert.deepEqual([th.accounts, th.with_book, th.with_session, th.d1, th.d1_eligible, th.d7, th.d7_eligible], [1, 1, 0, 1, 1, 1, 1]);
  assert.ok(!adm.cohorts.some((x) => x.accounts === 0));
  // Détail par compte : dernière visite (le jour même, après le bootstrap ci-dessus ou le plus récent noté) et jours actifs sur 14
  const row = adm.users.find((u) => u.id === c.uid);
  const seen = await neon.query("SELECT MAX(day)::text AS last, COUNT(*) FILTER (WHERE day > (NOW() AT TIME ZONE 'UTC')::date - 14) AS n FROM user_activity_days WHERE user_id = $1", [c.uid]);
  assert.equal(row.last_seen, String(seen[0].last).slice(0, 10));
  assert.equal(row.active_days_14, Number(seen[0].n));
  assert.ok(row.active_days_14 >= 3);
});

test("app installée : notée une seule fois, visible dans le parcours d'entrée et sur le compte", async () => {
  const f = await register("installe@test.fr", { source: "salon" });
  await f.c.call("mark_installed");
  const first = (await neon.query("SELECT installed_at FROM users WHERE id = $1", [f.uid]))[0].installed_at;
  await f.c.call("mark_installed");
  assert.equal(String((await neon.query("SELECT installed_at FROM users WHERE id = $1", [f.uid]))[0].installed_at), String(first));
  const adm = await owner.call("admin_get_dashboard");
  assert.equal(adm.users.find((u) => u.id === f.uid).installed, true);
  assert.equal(adm.users.find((u) => u.is_admin).installed, false);
});

test("suppression d'un compte : ses jours d'activité disparaissent", async () => {
  const d = await register("d@test.fr");
  await d.c.call("bootstrap");
  await owner.call("admin_delete_user", { target_user_id: d.uid });
  const left = await neon.query("SELECT COUNT(*) AS n FROM user_activity_days WHERE user_id = $1", [d.uid]);
  assert.equal(Number(left[0].n), 0);
});

test("import : le compte rendu signale les livres terminés sans date", async () => {
  const e = await register("e@test.fr");
  const r = await e.c.call("import_books_batch", { books: [
    { title: "Lu daté", author: "A", status: "Terminé", finished_at: "2026-03-01" },
    { title: "Lu sans date", author: "B", status: "Terminé" },
    { title: "Pas lu", author: "C", status: "Wishlist" }
  ] });
  assert.equal(r.imported_count, 3);
  assert.equal(r.finished_without_date, 1);
});

test("recherche sans IA (import) : mise en cache sous sa propre clé, jamais servie à une recherche avec IA", async () => {
  const f = await register("f@test.fr");
  external = 0;
  const first = await f.c.call("enrich_book", { q: "Livre Cache Autrice", skip_ai: true });
  assert.equal(first.ok, true);
  const callsFirst = external;
  const second = await f.c.call("enrich_book", { q: "Livre Cache Autrice", skip_ai: true });
  const keys = (await neon.query("SELECT query_key FROM catalog_cache")).map((x) => x.query_key);
  assert.deepEqual(first.warnings || [], [], "les sources simulées ne doivent pas être jugées dégradées (sinon rien n'est mis en cache)");
  assert.ok(keys.includes("noai:livre cache autrice"), keys.join(" | "));
  assert.ok(!keys.includes("livre cache autrice"));
  assert.equal(second.cached, true);
  assert.equal(external, callsFirst, "aucun appel externe la seconde fois");
  const withAi = await f.c.call("enrich_book", { q: "Livre Cache Autrice" });
  assert.notEqual(withAi.cached, true, "la recherche avec IA ne reprend pas le résultat sans IA");
});
