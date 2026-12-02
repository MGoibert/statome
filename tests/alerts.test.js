import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { TEST_ENV } from "./helpers/api-client.js";
import { handleApiRequest } from "../api/index.js";
import { describeError } from "../api/alerts.js";

const ENV = { ...TEST_ENV, RESEND_API_KEY: "re_test", RESEND_FROM: "StaTome <no-reply@example.com>", ALERT_EMAIL: "alerte@example.com" };
let neon, sent, realFetch;
before(async () => {
  neon = await installFakeNeon();
  realFetch = globalThis.fetch;
  const fake = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.resend.com")) { sent.push(JSON.parse(init.body)); return Response.json({ id: "e1" }); }
    return fake(url, init);
  };
});
after(() => { globalThis.fetch = realFetch; neon.restore(); });

// Un en-tête d'authentification qui n'est pas du texte provoque une vraie erreur de programmation (TypeError)
const crash = (env, action = "bootstrap") => handleApiRequest({ query: { action }, headers: { authorization: 12345 }, body: {}, env, ctx: null });

test("alertes : sans ALERT_EMAIL, aucun e-mail (fonction inactive)", async () => {
  sent = [];
  const r = await crash({ ...ENV, ALERT_EMAIL: "" });
  assert.equal(r.status, 500);
  assert.equal(sent.length, 0);
});

test("alertes : une erreur 500 envoie un e-mail à l'adresse prévue, sans donnée sensible", async () => {
  sent = [];
  const r = await crash(ENV, "alerte_test_a");
  assert.equal(r.status, 500);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ["alerte@example.com"]);
  assert.equal(sent[0].from, "StaTome <no-reply@example.com>");
  assert.match(sent[0].subject, /Erreur serveur/);
  assert.match(sent[0].html, /TypeError/);
  assert.doesNotMatch(sent[0].html, /re_test|test-secret/);
});

test("alertes : la même erreur n'envoie qu'un seul e-mail par heure", async () => {
  sent = [];
  await crash(ENV, "alerte_test_b");
  await crash(ENV, "alerte_test_b");
  await crash(ENV, "alerte_test_b");
  assert.equal(sent.length, 1);
});

test("alertes : au plus 10 e-mails par heure, tous types d'erreur confondus", async () => {
  sent = [];
  for (let i = 0; i < 20; i++) await crash(ENV, `alerte_masse_${i}`);
  assert.ok(sent.length <= 10, `${sent.length} e-mails`);
});

test("alertes : une erreur SQL ne divulgue que son nom et son code, jamais les valeurs", () => {
  const e = Object.assign(new Error('duplicate key value violates unique constraint (email)=(marie@exemple.fr)'), { code: "23505" });
  const d = describeError(e);
  assert.equal(d.message, "");
  assert.equal(d.code, "23505");
  assert.doesNotMatch(JSON.stringify(d), /marie/);
});

test("alertes : si l'envoi échoue, la réponse d'erreur au client n'est pas modifiée", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (String(url).startsWith("https://api.resend.com")) throw new Error("réseau"); return saved(url, init); };
  const r = await crash(ENV, "alerte_test_panne");
  globalThis.fetch = saved;
  assert.equal(r.status, 500);
});
