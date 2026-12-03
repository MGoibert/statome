/**
 * Captures d'écran de la page d'accueil (public/landing/*.webp), contre le serveur de dev (`npm run dev`).
 * Le compte de démonstration est habillé en mémoire (prénom, quatre livres très connus avec leur couverture,
 * une semaine de lecture régulière) : rien n'est enregistré sur le serveur.
 *   node scripts/landing-shots.js
 */
import fs from "node:fs";
import { launch, login, wait } from "../tests-e2e/helpers.js";

const OUT = "public/landing";
fs.mkdirSync(OUT, { recursive: true });

// Livres de démonstration : titre, autrice / auteur et couverture (Apple Books)
const BOOKS = [
  { from: "Projet Dernière Chance", title: "La femme de ménage", author: "Freida McFadden", genres: ["Thriller / Polar"], country: "États-Unis", pages: 400, current: 180,
    cover: "https://is1-ssl.mzstatic.com/image/thumb/Publication112/v4/df/c6/61/dfc661fb-7824-9cd8-7601-26b94a6439fb/9782824637167-001-x.jpeg/600x600bb.jpg" },
  { from: "Le Nom du vent", title: "L'Autre moi", author: "Franck Thilliez", genres: ["Thriller / Polar"], country: "France", pages: 432,
    cover: "https://is1-ssl.mzstatic.com/image/thumb/Publication211/v4/b4/25/b7/b425b7ce-6d10-e2e3-914e-11f43976c8b8/9782265159082.jpg/600x600bb.jpg" },
  { from: "La Vérité sur l'affaire Harry Quebert", title: "La Révolte de la reine", author: "Morgane Moncomble", genres: ["Romance"], country: "France", pages: 560,
    cover: "https://is1-ssl.mzstatic.com/image/thumb/Publication211/v4/da/31/8b/da318b1a-fe38-0855-d46f-5876e1b8dee8/9791042905842-001-x.jpeg/600x600bb.jpg" },
  { from: "Les Sept Maris d'Evelyn Hugo", title: "D'autres printemps", author: "Virginie Grimaldi", genres: ["Romance"], country: "France", pages: 384,
    cover: "https://is1-ssl.mzstatic.com/image/thumb/Publication221/v4/12/ac/4d/12ac4d7d-3bfc-87a2-65ff-d9ac57edefcf/9782080167330.jpg/600x600bb.jpg" }
];

const { browser, page, errors } = await launch();
await login(page);
await wait(3000);
await page.evaluate((books) => {
  for (const spec of books) {
    const b = window.state.books.find((x) => x.title === spec.from);
    if (!b) continue;
    Object.assign(b, { title: spec.title, author: spec.author, genres: spec.genres, fantasy_subgenres: [], author_country: spec.country, page_count: spec.pages, cover_url: spec.cover, series_name: "", series_volume: null });
    if (spec.current) b.current_page = spec.current;
  }
  // Les autres livres n'apparaissent sur aucune capture : pas de couverture à charger
  for (const b of window.state.books) if (!books.some((s) => s.title === b.title)) b.cover_url = "";
  for (const s of window.state.sessions) s.book_cover = "";
  // Prénom courant et semaine de lecture régulière (en mémoire seulement)
  const user = JSON.parse(localStorage.getItem("statome_auth_user_v1") || "{}");
  user.name = "Camille";
  localStorage.setItem("statome_auth_user_v1", JSON.stringify(user));
  const tpl = window.state.sessions[0];
  const book = window.state.books.find((b) => b.title === "La femme de ménage") || window.state.books[0];
  for (let k = 0; k < 7; k++) {
    if (k === 3) continue;
    const d = new Date();
    d.setDate(d.getDate() - k);
    d.setHours(20, 30, 0, 0);
    window.state.sessions.push({ ...tpl, id: 900000 + k, book_id: book.id, book_title: book.title, start_time: d.toISOString(), end_time: new Date(d.getTime() + 40 * 60000).toISOString(), duration_minutes: 40 + k * 4, pages_read: 24 + k * 3 });
  }
}, BOOKS);

const settle = async () => {
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), { timeout: 20000 }).catch(() => {});
  await wait(700);
};
const shoot = async (name, fn, clip) => {
  await page.evaluate(() => window.closeModal && window.closeModal());
  await page.evaluate(fn);
  await settle();
  await page.screenshot({ path: `${OUT}/${name}.webp`, type: "webp", quality: 82, ...(clip ? { clip } : {}) });
};
await shoot("lecture", () => { window.switchTab("reading"); window.state.selectedBookId = window.state.books.find((b) => b.title === "La femme de ménage").id; window.renderCurrentTab && window.renderCurrentTab(); });
await shoot("adn", () => { window.switchTab("stats"); window.setStatsSubTab("dna"); }, { x: 0, y: 0, width: 390, height: 548 }); // en-tête et carte d'archétype seulement
await shoot("stats", () => { window.switchTab("stats"); window.setStatsSubTab("summary"); });

// Bilan du mois (publication 4:5) : l'image de la première slide
await page.evaluate(() => window.exportWrapUpStory("month", 1));
await page.waitForSelector("#story-carousel-track img", { timeout: 60000 });
await page.evaluate(() => window.setStoryFormat("post"));
await wait(1200);
const img = await page.$("#story-carousel-track img");
await img.screenshot({ path: `${OUT}/bilan.webp`, type: "webp", quality: 82 });
console.log(fs.readdirSync(OUT).map((f) => `${f} ${Math.round(fs.statSync(`${OUT}/${f}`).size / 1024)} Ko`).join("\n"), errors.length ? `\nERREURS: ${errors.join(" | ")}` : "");
await browser.close();
