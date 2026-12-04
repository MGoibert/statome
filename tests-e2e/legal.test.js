import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, BASE_URL } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); });
after(async () => { await ctx.browser.close(); });

test("page Confidentialité & mentions légales accessible avant connexion (et depuis Mon compte)", async () => {
  const { page, errors } = ctx;
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  // Visiteur : la page de présentation affiche déjà le lien vers les mentions légales
  await page.waitForSelector("#landing .landing-foot a");
  await page.evaluate(() => [...document.querySelectorAll("#landing a")].find((a) => /Confidentialité/.test(a.textContent)).click());
  await page.waitForSelector("#app-modal[open] .legal-text");
  const txt = await page.$eval(".legal-text", (el) => el.innerText);
  for (const s of ["Éditeur", "Hébergement", "Cloudflare Web Analytics", "RGPD", "Cookies"]) assert.ok(txt.includes(s), s);
  // Contact renseigné ; adresse et SIRET masqués tant qu'ils sont vides ; plus aucun « à compléter » visible
  assert.ok(txt.includes("contact@tomefab.com"), "contact affiché");
  assert.ok(!/à compléter/i.test(txt), "aucun « à compléter » ne doit rester");
  assert.ok(!/SIRET/.test(txt) && !/Adresse :/.test(txt), "adresse et SIRET vides sont masqués");
  assert.match(txt, /non professionnel/i, "régime de l'éditeur non professionnel");
  assert.match(txt, /101 Townsend/, "coordonnées de l'hébergeur");
  assert.match(txt, /responsable de ces données/i);
  await page.evaluate(() => window.closeModal());
  await login(page);
  await page.evaluate(() => window.openAccountModal());
  assert.ok(await page.evaluate(() => /Confidentialité/.test(document.getElementById("app-modal").innerText)));
  assert.deepEqual(errors, []);
});
