import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { makeClient, TEST_ENV } from "./helpers/api-client.js";

const PASS = "Motdepasse-solide-1";
const ENV = { ...TEST_ENV, RESEND_API_KEY: "re_test", RESEND_FROM: "StaTome <test@example.com>" };

let neon;
let sent; // emails « envoyés » (capturés)
let realFetch;
before(async () => {
  neon = await installFakeNeon();
  realFetch = globalThis.fetch;
  sent = [];
  const fake = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.resend.com")) { sent.push(JSON.parse(init.body)); return Response.json({ id: "email-1" }); }
    return fake(url, init);
  };
  await makeClient(ENV).setupOwner();
});
after(() => { globalThis.fetch = realFetch; neon.restore(); });

const codeFrom = (mail) => (mail.html.match(/>(\d{6})</) || [])[1];
let ipN = 0;
const anon = (env = ENV) => { const c = makeClient(env); c.setIp(`10.1.0.${++ipN}`); return c; };

test("mot de passe oublié : sans service d'email, message clair (pas de plantage)", async () => {
  const r = await anon(TEST_ENV).call("auth_forgot_request", { email: "owner@test.fr" });
  assert.equal(r.status, 503);
  assert.match(r.error, /email/);
});

test("mot de passe oublié : même réponse pour un email connu ou inconnu, un seul email par minute", async () => {
  sent.length = 0;
  const known = await anon().call("auth_forgot_request", { email: "owner@test.fr" });
  const unknown = await anon().call("auth_forgot_request", { email: "personne@test.fr" });
  assert.equal(known.ok, true);
  assert.equal(known.message, unknown.message, "aucun indice sur l'existence du compte");
  assert.equal(sent.length, 1, "seul l'email connu reçoit un code");
  assert.deepEqual(sent[0].to, ["owner@test.fr"]);
  assert.match(codeFrom(sent[0]), /^\d{6}$/);
  // le code n'est pas stocké en SHA-256 « nu » : impossible à retrouver par force brute depuis la base seule
  const stored = (await neon.query("SELECT reset_code_hash FROM users WHERE LOWER(email) = 'owner@test.fr'"))[0].reset_code_hash;
  const { createHash } = await import("node:crypto");
  assert.notEqual(stored, createHash("sha256").update(codeFrom(sent[0])).digest("hex"));
  await anon().call("auth_forgot_request", { email: "owner@test.fr" });
  assert.equal(sent.length, 1, "pas de 2e email dans la minute");
});

test("réinitialisation complète : bon code → nouveau mot de passe, anciennes sessions révoquées, code à usage unique", async () => {
  const code = codeFrom(sent[0]);
  const logged = anon();
  logged.setToken((await logged.call("auth_login", { email: "owner@test.fr", password: PASS })).token);
  const c = anon();
  assert.equal((await c.call("auth_forgot_confirm", { email: "owner@test.fr", code, new_password: "court" })).status, 400, "mot de passe trop faible");
  const ok = await c.call("auth_forgot_confirm", { email: "owner@test.fr", code, new_password: "Nouveau-passe-9" });
  assert.equal(ok.ok, true);
  assert.equal((await logged.call("bootstrap")).status, 401, "l'ancienne session est révoquée");
  assert.equal((await anon().call("auth_login", { email: "owner@test.fr", password: PASS })).status, 401, "l'ancien mot de passe ne marche plus");
  assert.equal((await anon().call("auth_login", { email: "owner@test.fr", password: "Nouveau-passe-9" })).ok, true);
  assert.equal((await anon().call("auth_forgot_confirm", { email: "owner@test.fr", code, new_password: "Encore-un-autre-1" })).status, 400, "le code ne sert qu'une fois");
  // on remet le mot de passe d'origine pour la suite
  const reset = anon();
  reset.setToken((await reset.call("auth_login", { email: "owner@test.fr", password: "Nouveau-passe-9" })).token);
  await reset.call("auth_change_password", { current_password: "Nouveau-passe-9", new_password: PASS });
});

test("code erroné : refusé, et 5 essais ratés invalident même le bon code ; un code expiré est refusé", async () => {
  sent.length = 0;
  await neon.query("UPDATE users SET reset_code_expires_at = NULL, reset_code_hash = NULL WHERE LOWER(email) = 'owner@test.fr'");
  await anon().call("auth_forgot_request", { email: "owner@test.fr" });
  const good = codeFrom(sent[0]);
  const wrong = good === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) {
    const r = await anon().call("auth_forgot_confirm", { email: "owner@test.fr", code: wrong, new_password: "Nouveau-passe-9" });
    assert.equal(r.status, 400);
  }
  const late = await anon().call("auth_forgot_confirm", { email: "owner@test.fr", code: good, new_password: "Nouveau-passe-9" });
  assert.equal(late.status, 400, "trop de tentatives : le bon code est lui aussi refusé");

  sent.length = 0;
  await neon.query("UPDATE users SET reset_code_expires_at = NULL WHERE LOWER(email) = 'owner@test.fr'");
  await anon().call("auth_forgot_request", { email: "owner@test.fr" });
  const fresh = codeFrom(sent[0]);
  await neon.query("UPDATE users SET reset_code_expires_at = NOW() - INTERVAL '1 minute' WHERE LOWER(email) = 'owner@test.fr'");
  const expired = await anon().call("auth_forgot_confirm", { email: "owner@test.fr", code: fresh, new_password: "Nouveau-passe-9" });
  assert.equal(expired.status, 400);
  assert.match(expired.error, /expiré/);
});

test("administration : réservée à l'administrateur ; réglages, plan, mot de passe et suppression d'un compte", async () => {
  const admin = anon();
  admin.setToken((await admin.call("auth_login", { email: "owner@test.fr", password: PASS })).token);
  // ouvrir les inscriptions puis créer un compte ordinaire
  assert.equal((await admin.call("admin_update_settings", { beta_open: true, invite_code: "BETA2026", max_users: 10 })).ok, true);
  const reg = await anon().call("auth_register", { invite_code: "beta2026", email: "lectrice@test.fr", password: "Lectrice-passe-1", display_name: "Lectrice" });
  assert.equal(reg.ok, true, JSON.stringify(reg));
  const user = anon();
  user.setToken(reg.token);

  // une utilisatrice ordinaire n'a accès à aucune action d'administration
  for (const [action, body] of [["admin_get_dashboard", {}], ["admin_update_settings", { beta_open: true }], ["admin_set_plan", { target_user_id: 1, plan: "premium" }],
    ["admin_reset_password", { target_user_id: 1, new_password: "Piratage-passe-1" }], ["admin_delete_user", { target_user_id: 1 }]]) {
    assert.equal((await user.call(action, body)).status, 403, action);
  }

  const dash = await admin.call("admin_get_dashboard");
  const target = dash.users.find((u) => u.email === "lectrice@test.fr");
  assert.ok(target);
  assert.equal(target.plan, "beta");
  assert.equal((await admin.call("admin_set_plan", { target_user_id: target.id, plan: "premium" })).ok, true);
  assert.equal((await admin.call("admin_set_plan", { target_user_id: target.id, plan: "nimporte" })).status, 400, "plan inconnu refusé");
  assert.equal((await admin.call("admin_get_dashboard")).users.find((u) => u.id === target.id).plan, "premium");

  assert.equal((await admin.call("admin_reset_password", { target_user_id: target.id, new_password: "faible" })).status, 400);
  assert.equal((await admin.call("admin_reset_password", { target_user_id: target.id, new_password: "Reinitialise-passe-1" })).ok, true);
  assert.equal((await user.call("bootstrap")).status, 401, "ses sessions sont révoquées");
  assert.equal((await anon().call("auth_login", { email: "lectrice@test.fr", password: "Reinitialise-passe-1" })).ok, true);

  assert.equal((await admin.call("admin_delete_user", { target_user_id: 1 })).status, 400, "pas de suppression de son propre compte");
  assert.equal((await admin.call("admin_delete_user", { target_user_id: target.id })).ok, true);
  assert.equal((await anon().call("auth_login", { email: "lectrice@test.fr", password: "Reinitialise-passe-1" })).status, 401);
  // inscriptions fermées : refusées
  await admin.call("admin_update_settings", { beta_open: false, invite_code: "BETA2026", max_users: 10 });
  assert.equal((await anon().call("auth_register", { invite_code: "BETA2026", email: "x@test.fr", password: "Lectrice-passe-1", display_name: "X" })).status, 403);
});
