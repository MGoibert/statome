import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, BASE_URL, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); });
after(async () => { await ctx.browser.close(); });

const visible = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return getComputedStyle(el).display !== "none" && r.width > 0 && r.height > 0;
}, sel);

test("visiteur neuf : la page de présentation s'affiche, pas l'écran de connexion", async () => {
  const { page, errors } = ctx;
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  assert.ok(await visible(page, "#landing"), "présentation visible");
  assert.equal(await visible(page, "#view-auth"), false, "connexion masquée");
  assert.equal(await visible(page, "#bottom-nav"), false, "pas de barre de navigation");
  assert.match(await page.$eval("#landing h1", (e) => e.innerText), /suivi de lecture/i);
  assert.ok((await page.$$("#landing .landing-features li")).length >= 6, "liste des fonctions");
  assert.match(await page.$eval("#landing", (e) => e.innerText), /contact@tomefab\.com/);
  // Les captures se chargent
  const broken = await page.$$eval("#landing .landing-shots img", (imgs) => Promise.all(imgs.map((i) => fetch(i.src).then((r) => (r.ok ? null : i.src)))));
  assert.deepEqual(broken.filter(Boolean), []);
  assert.deepEqual(errors, []);
});

test("« Se connecter » ouvre la connexion, « Découvrir StaTome » revient à la présentation", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => window.showLogin("login"));
  assert.ok(await visible(page, "#login-email"));
  assert.equal(await visible(page, "#landing"), false);
  await page.evaluate(() => window.showLogin("register"));
  assert.ok(await visible(page, "#reg-code") || await visible(page, "#login-email"), "inscription sur invitation, ou connexion si les inscriptions sont fermées");
  await page.evaluate(() => window.backToLanding());
  assert.ok(await visible(page, "#landing"));
  assert.deepEqual(errors, []);
});

test("une fois connectée, on arrive directement dans l'app à la visite suivante", async () => {
  const { page, errors } = ctx;
  await login(page);
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  await wait(500);
  assert.equal(await visible(page, "#landing"), false, "pas de présentation pour une personne connectée");
  assert.ok(await visible(page, "#bottom-nav"), "l'app s'affiche");
  // Après déconnexion, l'écran de connexion s'affiche directement (pas la présentation)
  await page.evaluate(() => { localStorage.setItem("statome_auth_token_v1", ""); });
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  assert.equal(await visible(page, "#landing"), false);
  assert.ok(await visible(page, "#login-email"));
  assert.deepEqual(errors, []);
});
