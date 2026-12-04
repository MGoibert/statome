import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); await wait(2500); });
after(async () => { await ctx.browser.close(); });

/** Bibliothèque « tout juste importée » : des livres terminés le mois dernier, aucune session, aucun pays. En mémoire seulement. */
async function importedLibrary(page) {
  await page.evaluate(() => {
    window.closeModal();
    const d = new Date();
    const prev = new Date(d.getFullYear(), d.getMonth() - 1, 12);
    const iso = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}-12`;
    window.state.sessions = [];
    window.state.books = Array.from({ length: 9 }, (_, i) => ({
      id: 800000 + i, title: `Importé ${i + 1}`, author: `Autrice ${i % 4}`, status: "Terminé", format: "Broché", page_count: 320 + i * 10,
      genres: [i % 2 ? "Romance" : "Fantasy"], fantasy_subgenres: [], rating_global: 3 + (i % 3), finished_at: iso, cover_url: "", magazine_issues: []
    }));
  });
}

const slides = async (page, mode, back, format) => {
  await page.evaluate(() => window.closeModal());
  await page.evaluate((m, b) => window.exportWrapUpStory(m, b), mode, back);
  await page.waitForSelector("#story-carousel-track img", { timeout: 60000 });
  await page.evaluate((f) => window.setStoryFormat(f), format);
  await wait(400);
  return page.$$eval("#story-carousel-track img", (els) => els.map((e) => ({ label: e.alt, src: e.src, w: e.naturalWidth, h: e.naturalHeight })));
};

const dump = (name, list) => {
  const dir = process.env.DUMP_DIR;
  if (dir) list.forEach((s, i) => fs.writeFileSync(`${dir}/${name}-${i + 1}.png`, Buffer.from(s.src.split(",")[1], "base64")));
};

test("bilan sans chrono : pas de slide vide (rythme du mois, habitudes), l'année garde son histogramme", async () => {
  const { page, errors } = ctx;
  const back = new Date().getMonth() === 0 ? 0 : 1; // en janvier, le mois précédent est dans l'année d'avant
  await importedLibrary(page);
  if (back === 0) return;
  const month = await slides(page, "month", back, "story");
  assert.deepEqual(month.map((s) => s.label), ["1. Bilan", "2. Univers", "3. Temps forts"]);
  dump("mois-story", month);
  const monthPost = await slides(page, "month", back, "post");
  assert.ok(monthPost.every((s) => !/Rythme|Habitudes/.test(s.label)), monthPost.map((s) => s.label).join(" | "));
  assert.ok(monthPost.every((s) => s.w === 1080 && s.h === 1350));
  dump("mois-post", monthPost);
  const year = await slides(page, "year", 0, "story");
  assert.deepEqual(year.map((s) => s.label), ["1. Bilan", "2. Rythme", "3. Univers", "4. Temps forts"]);
  dump("annee-story", year);
  const yearPost = await slides(page, "year", 0, "post");
  assert.ok(yearPost.some((s) => /Rythme/.test(s.label)) && yearPost.every((s) => !/Habitudes/.test(s.label)));
  dump("annee-post", yearPost);
  await page.evaluate(() => { window.setStoryFormat("story"); window.closeModal(); try { localStorage.removeItem("statome_story_format"); } catch {} });
  assert.deepEqual(errors, []);
});

test("carte « Ton bilan » : sur la page de statistiques, jamais sur la page de lecture", async () => {
  const { page, errors } = ctx;
  await importedLibrary(page);
  await page.evaluate(() => { window.switchTab("stats"); window.setStatsSubTab("summary"); });
  await wait(300);
  assert.match(await page.$eval("#view-stats .bilan-card", (e) => e.innerText), /Ton bilan \d{4}[\s\S]*9 livres terminés/);
  await page.evaluate(() => window.switchTab("reading"));
  await wait(300);
  assert.equal(await page.$("#view-reading .bilan-card"), null);
  assert.doesNotMatch(await page.$eval("#view-reading", (e) => e.innerText), /Ton bilan|Story/);
  // Aucun livre terminé : pas de carte
  await page.evaluate(() => { window.state.books = []; window.state.sessions = []; window.switchTab("stats"); window.setStatsSubTab("summary"); });
  await wait(300);
  assert.equal(await page.$("#view-stats .bilan-card"), null);
  assert.deepEqual(errors, []);
});
