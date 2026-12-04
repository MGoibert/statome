import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); await wait(2500); });
after(async () => { await ctx.browser.close(); });

test("administration : chaque compte indique sa dernière visite et ses jours actifs", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => window.openAdminModal());
  await page.waitForSelector(".admin-activity", { timeout: 10000 });
  assert.match(await page.$eval(".admin-activity", (e) => e.innerText), /Vu aujourd'hui · actif \d+ jours? sur les 14 derniers/);
  assert.deepEqual(errors, []);
});
