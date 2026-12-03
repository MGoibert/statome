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
  // Compte de démonstration présentable : un prénom courant et une semaine de lecture régulière (en mémoire seulement)
  const user = JSON.parse(localStorage.getItem("statome_auth_user_v1") || "{}");
  user.name = "Camille";
  localStorage.setItem("statome_auth_user_v1", JSON.stringify(user));
  const tpl = window.state.sessions[0];
  const book = window.state.books.find((b) => b.status === "En cours") || window.state.books[0];
  for (let k = 0; k < 7; k++) {
    if (k === 3) continue;
    const d = new Date();
    d.setDate(d.getDate() - k);
    d.setHours(20, 30, 0, 0);
    window.state.sessions.push({ ...tpl, id: 900000 + k, book_id: book.id, book_title: book.title, start_time: d.toISOString(), end_time: new Date(d.getTime() + 40 * 60000).toISOString(), duration_minutes: 40 + k * 4, pages_read: 24 + k * 3 });
  }
});
const shoot = async (name, fn) => {
  await page.evaluate(() => window.closeModal && window.closeModal());
  await page.evaluate(fn);
  await wait(900);
  await page.screenshot({ path: `${OUT}/${name}.webp`, type: "webp", quality: 82 });
};
await shoot("lecture", () => window.switchTab("reading"));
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
