import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait, timeFinishedBooks } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); await wait(6000); });
after(async () => { await ctx.browser.close(); });

test("story : le choix « Publication 4:5 » donne des images 1080×1350 (Instagram fil), « Story 9:16 » les remet en 1080×1920", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => { try { localStorage.removeItem("statome_story_format"); } catch {} });
  // Mois précédent : il contient des livres dans les données de démonstration, contrairement au mois en cours
  await page.evaluate(() => window.closeModal());
  await timeFinishedBooks(page);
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
  // En 4:5 les images sont redessinées (et réparties sur davantage de slides), pas seulement réduites
  const count = await page.$$eval("#story-carousel-track img", (els) => els.length);
  assert.ok(count >= 6 && count <= 7, `slides 4:5 : ${count}`);
  const allSizes = await page.$$eval("#story-carousel-track img", (els) => els.map((e) => [e.naturalWidth, e.naturalHeight]));
  assert.ok(allSizes.every(([w, h]) => w === 1080 && h === 1350), JSON.stringify(allSizes));
  const names = await page.evaluate(() => window.STORY_KIT && true);
  assert.ok(names);
  const pressed = await page.$$eval('[aria-label="Format de l\'image"] button', (b) => b.map((x) => x.getAttribute("aria-pressed")));
  assert.deepEqual(pressed, ["false", "true"]);

  await page.evaluate(() => window.setStoryFormat("story"));
  assert.deepEqual(await sizeOfFirst(), [1080, 1920]);
  await page.evaluate(() => { try { localStorage.removeItem("statome_story_format"); } catch {} });
  assert.deepEqual(errors, []);
});

test("story : une carte seule (citation) est redessinée en 1080×1350, puis revient en 1080×1920", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => { try { localStorage.removeItem("statome_story_format"); } catch {} });
  await page.evaluate(() => window.closeModal());
  await page.evaluate(() => {
    const b = window.state.books[0];
    window.state.notes = [{ id: "local-test", book_id: b.id, page_number: 12, note_type: "Citation", content: "Une phrase de test, assez longue pour occuper plusieurs lignes de la carte et vérifier que la taille du texte s'adapte à la place disponible." }];
    return window.exportQuoteStory("local-test");
  });
  await page.waitForSelector("#story-carousel-track img", { timeout: 60000 });
  const size = () => page.$eval("#story-carousel-track img", (e) => [e.naturalWidth, e.naturalHeight]);
  assert.deepEqual(await size(), [1080, 1920]);
  await page.evaluate(() => window.setStoryFormat("post"));
  assert.deepEqual(await size(), [1080, 1350]);
  await page.evaluate(() => window.setStoryFormat("story"));
  assert.deepEqual(await size(), [1080, 1920]);
  await page.evaluate(() => { try { localStorage.removeItem("statome_story_format"); } catch {} });
  assert.deepEqual(errors, []);
});

test("story : « Partager dans l'ordre » envoie les images dans l'ordre des slides, et le téléchargement groupé aussi", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => window.closeModal());
  // Faux partage (le navigateur de test n'a pas de feuille de partage) et faux téléchargements qui notent l'ordre
  await page.evaluate(() => {
    window.__shared = [];
    window.__downloaded = [];
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(navigator, "share", { value: async (d) => { window.__shared = (d.files || []).map((f) => f.name); }, configurable: true });
    const realClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) { window.__downloaded.push(this.download); return; }
      return realClick.call(this);
    };
  });
  await page.evaluate(() => window.exportWrapUpStory("month", 1));
  await page.waitForSelector("#story-carousel-track img", { timeout: 60000 });
  await page.evaluate(() => window.setStoryFormat("post"));
  const labels = await page.$$eval("#story-carousel-track img", (els) => els.map((e) => e.alt));
  await page.evaluate(() => window.shareAllStorySlides());
  const shared = await page.evaluate(() => window.__shared);
  assert.equal(shared.length, labels.length);
  const numbers = (names) => names.map((n) => Number((n.match(/-(\d+)-[a-z-]+-4x5\.png$/) || [])[1]));
  assert.deepEqual(numbers(shared), numbers(shared).slice().sort((a, b) => a - b), "ordre du partage");
  assert.deepEqual(numbers(shared), shared.map((_, i) => i + 1), "numérotation continue 1, 2, 3…");

  await page.evaluate(() => window.downloadAllStorySlides());
  const downloaded = await page.evaluate(() => window.__downloaded);
  assert.deepEqual(downloaded, shared, "le téléchargement groupé suit le même ordre");
  await page.evaluate(() => { try { localStorage.removeItem("statome_story_format"); } catch {} });
  assert.deepEqual(errors, []);
});
