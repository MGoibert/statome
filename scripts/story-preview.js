/**
 * Génère les stories (PNG 1080×1920) contre le serveur de dev et les enregistre dans un dossier.
 *   node scripts/story-preview.js [dossier] [month|year|dna|review]
 */
import fs from "node:fs";
import { launch, login, wait } from "../tests-e2e/helpers.js";

const OUT = process.argv[2] || "stories";
const WHAT = process.argv[3] || "month";
fs.mkdirSync(OUT, { recursive: true });
const { browser, page, errors } = await launch();
await login(page);
await wait(6000); // couvertures récupérées automatiquement
await page.evaluate((what) => {
  if (what === "dna") return window.exportReaderDnaStory();
  if (what === "review") return window.exportBookReviewStory(window.state.books.find((b) => b.status === "Terminé").id);
  return window.exportWrapUpStory(what);
}, WHAT);
await page.waitForSelector("#story-carousel-track img", { timeout: 90000 });
const urls = await page.$$eval("#story-carousel-track img", (els) => els.map((e) => e.src));
urls.forEach((u, i) => fs.writeFileSync(`${OUT}/${WHAT}-${i + 1}.png`, Buffer.from(u.split(",")[1], "base64")));
console.log(`${urls.length} slide(s) → ${OUT}/ ${errors.length ? "ERREURS: " + errors.join(" | ") : ""}`);
await browser.close();
