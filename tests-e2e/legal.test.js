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
