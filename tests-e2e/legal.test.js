import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait, BASE_URL } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); });
after(async () => { await ctx.browser.close(); });

test("page Confidentialité & mentions légales accessible avant connexion (et depuis Mon compte)", async () => {
  const { page, errors } = ctx;
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  await page.waitForSelector("#login-email");
  await page.evaluate(() => [...document.querySelectorAll("a")].find((a) => /Confidentialité/.test(a.textContent)).click());
  await page.waitForSelector("#app-modal[open] .legal-text");
  const txt = await page.$eval(".legal-text", (el) => el.innerText);
  for (const s of ["Éditeur", "Hébergement", "Cloudflare Web Analytics", "RGPD", "Cookies"]) assert.ok(txt.includes(s), s);
  await page.evaluate(() => window.closeModal());
  await login(page);
  await page.evaluate(() => window.openAccountModal());
  assert.ok(await page.evaluate(() => /Confidentialité/.test(document.getElementById("app-modal").innerText)));
  assert.deepEqual(errors, []);
});

test("Plotly se charge avec sa vérification d'intégrité (SRI)", async () => {
  const { page } = ctx;
  const ok = await page.evaluate(async () => {
    await window.STATOME_UTILS.loadScriptOnce("https://cdn.plot.ly/plotly-2.32.0.min.js", "sha384-7TVmlZWH60iKX5Uk7lSvQhjtcgw2tkFjuwLcXoRSR4zXTyWFJRm9aPAguMh7CIra");
    const s = [...document.scripts].find((x) => x.src.includes("plotly"));
    return { loaded: typeof window.Plotly !== "undefined", integrity: s && s.integrity };
  });
  assert.equal(ok.loaded, true);
  assert.match(ok.integrity, /^sha384-/);
});
