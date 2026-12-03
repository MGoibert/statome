/**
 * Captures d'écran de la page d'accueil (public/landing/*.webp), contre le serveur de dev (`npm run dev`).
 * Les couvertures sont retirées (tuiles colorées à la place) : une page publique n'a pas à afficher les couvertures d'autrui.
 *   node scripts/landing-shots.js
 */
import fs from "node:fs";
import { launch, login, wait } from "../tests-e2e/helpers.js";

const OUT = "public/landing";
fs.mkdirSync(OUT, { recursive: true });
const { browser, page, errors } = await launch();
await login(page);
await wait(6000);
await page.evaluate(() => {
  for (const b of window.state.books) b.cover_url = "";
  for (const s of window.state.sessions) s.book_cover = "";
});
const shoot = async (name, fn) => {
  await page.evaluate(() => window.closeModal && window.closeModal());
  await page.evaluate(fn);
  await wait(900);
  await page.screenshot({ path: `${OUT}/${name}.webp`, type: "webp", quality: 82 });
};
await shoot("lecture", () => window.switchTab("reading"));
await shoot("bibliotheque", () => window.switchTab("library"));
await shoot("stats", () => { window.switchTab("stats"); window.setStatsSubTab("summary"); });

// Bilan du mois (publication 4:5) : l'image de la première slide
await page.evaluate(() => window.exportWrapUpStory("month", 1));
await page.waitForSelector("#story-carousel-track img", { timeout: 60000 });
await page.evaluate(() => window.setStoryFormat("post"));
await wait(800);
const img = await page.$("#story-carousel-track img");
await img.screenshot({ path: `${OUT}/bilan.webp`, type: "webp", quality: 82 });
await page.evaluate(() => { try { localStorage.removeItem("statome_story_format"); } catch {} });
console.log(fs.readdirSync(OUT).map((f) => `${f} ${Math.round(fs.statSync(`${OUT}/${f}`).size / 1024)} Ko`).join("\n"), errors.length ? `\nERREURS: ${errors.join(" | ")}` : "");
await browser.close();
