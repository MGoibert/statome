import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); await wait(6000); });
after(async () => { await ctx.browser.close(); });

test("story : le choix « Publication 4:5 » donne des images 1080×1350 (Instagram fil), « Story 9:16 » les remet en 1080×1920", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => { try { localStorage.removeItem("statome_story_format"); } catch {} });
  // Mois précédent : il contient des livres dans les données de démonstration, contrairement au mois en cours
  await page.evaluate(() => window.closeModal());
  await page.evaluate(() => window.exportWrapUpStory("month", 1));
  await page.waitForSelector("#story-carousel-track img", { timeout: 60000 });
  const sizeOfFirst = () => page.evaluate(() => new Promise((res) => {
    const img = new Image();
    img.onload = () => res([img.width, img.height]);
    img.src = document.querySelector("#story-carousel-track img").src;
  }));
  assert.deepEqual(await sizeOfFirst(), [1080, 1920], "par défaut : Story 9:16");

  await page.evaluate(() => window.setStoryFormat("post"));
  assert.deepEqual(await sizeOfFirst(), [1080, 1350]);
  assert.equal(await page.$$eval("#story-carousel-track img", (els) => els.length), 4, "toutes les slides sont converties");
  const pressed = await page.$$eval('[aria-label="Format de l\'image"] button', (b) => b.map((x) => x.getAttribute("aria-pressed")));
  assert.deepEqual(pressed, ["false", "true"]);

  await page.evaluate(() => window.setStoryFormat("story"));
  assert.deepEqual(await sizeOfFirst(), [1080, 1920]);
  await page.evaluate(() => { try { localStorage.removeItem("statome_story_format"); } catch {} });
  assert.deepEqual(errors, []);
});
