/**
 * Captures d'écran mobiles (390 px) des principaux écrans, contre le serveur de dev (`npm run dev`).
 *   node scripts/screenshots.js [dossier-de-sortie]
 */
import { launch, login, wait } from "../tests-e2e/helpers.js";

const OUT = process.argv[2] || "screenshots";
const SCREENS = {
  lecture: () => window.switchTab("reading"),
  bibliotheque: () => window.switchTab("library"),
  ajouter: () => { window.switchTab("add"); window.setAddMode("search"); },
  stats: () => { window.switchTab("stats"); window.setStatsSubTab("summary"); },
  adn: () => { window.switchTab("stats"); window.setStatsSubTab("dna"); },
  fiche: () => window.openBookDetailModal(window.state.books.find((b) => b.status === "Terminé").id, "info"),
  evaluation: () => window.openBookDetailModal(window.state.books.find((b) => b.status === "Terminé").id, "eval"),
  compte: () => window.openAccountModal(),
  tomes: () => {
    const serie = window.state.books.find((b) => (b.magazine_issues || []).length > 0);
    if (serie) window.openBookDetailModal(serie.id, "issues");
  },
  objectifs: () => window.openGoalsModal(),
  calendrier: () => { window.switchTab("stats"); window.setStatsSubTab("calendar"); window.setCalMode("month"); },
  noteComm: () => { const b = window.state.books.find((x) => x.popularity_score) || window.state.books[0]; window.openBookDetailModal(b.id, "info"); },
  succes: () => window.openGoalsModal("achievements"),
  manga: () => { window.switchTab("add"); window.setAddMode("search"); window.setQuickAddFormat("Série Manga / BD / Comics"); window.openManualBookDraft(); },
  radar: async () => {
    window.switchTab("library");
    window.setLibViewMode("releases");
    window.state.radarPrefs = { followed_authors: ["Brandon Sanderson"], muted_authors: [], hidden_keys: [] };
    window.state.radarData = null;
    await window.loadReleasesRadar(true);
  }
};

const fs = await import("node:fs");
fs.mkdirSync(OUT, { recursive: true });
const { browser, page } = await launch();
await login(page);
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
for (const [name, fn] of Object.entries(SCREENS)) {
  if (only && !only.includes(name)) continue;
  await page.evaluate(() => window.closeModal && window.closeModal());
  await page.evaluate(fn);
  await wait(700);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}
await browser.close();
console.log(`captures → ${OUT}/`);
