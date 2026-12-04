import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); await wait(4000); });
after(async () => {
  await ctx.page.evaluate(() => window.apiCall("save_radar_prefs", { followed_authors: [], muted_authors: [], hidden_keys: [] }));
  await ctx.browser.close();
});

// Apple Books simulé : lent, avec une sortie à venir en français pour l'autrice suivie, plus deux éditions étrangères
async function fakeApple(page, delayMs) {
  await page.evaluate((delay) => {
    const real = window.__realFetch || window.fetch;
    window.__realFetch = real;
    const next = `${new Date().getFullYear() + 1}-01-13`;
    const book = (trackName, description) => ({ kind: "ebook", wrapperType: "track", trackName, description, artistName: "Autrice Radar", artistId: 424242, releaseDate: `${next}T08:00:00Z`, genres: ["Fantasy"], artworkUrl100: "" });
    window.fetch = (u, i) => {
      if (!String(u).includes("itunes.apple.com")) return real(u, i);
      const items = /Autrice%20Radar|424242/.test(String(u)) ? [
        book("Un Palais de Brume Oubliée", ""),
        book("Hof van vergeten nevelën", "Het verhaal gaat verder en niemand weet wat er van het hof zal worden. De oude vijanden keren terug."),
        book("Die Flammengeküsste Rückkehr", "Die Geschichte geht weiter und niemand weiß, was aus dem Hof wird. Die alten Feinde kehren zurück.")
      ] : [];
      return new Promise((r) => setTimeout(r, delay)).then(() => new Response(JSON.stringify({ results: items }), { status: 200 }));
    };
  }, delayMs);
}

test("radar : suivre une autrice pendant qu'un chargement est en cours ne perd pas sa sortie", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => window.apiCall("save_radar_prefs", { followed_authors: [], muted_authors: [], hidden_keys: [] }));
  await page.evaluate(() => { window.state.radarPrefs = { followed_authors: [], muted_authors: [], hidden_keys: [] }; window.state.radarData = null; });
  await fakeApple(page, 1500);
  await page.evaluate(() => { window.switchTab("library"); window.setLibViewMode("releases"); });
  await wait(200);
  assert.equal(await page.evaluate(() => window.state.radarLoading), true, "un premier chargement est en cours");
  await page.evaluate(async () => { await window.setAuthorFollowed("Autrice Radar", true, 424242); await window.loadReleasesRadar(true); });
  await page.waitForFunction(() => !window.state.radarLoading && window.state.radarData, { timeout: 30000 });
  await page.waitForFunction(() => (window.state.radarData.upcoming || []).length > 0, { timeout: 20000 });
  const r = await page.evaluate(() => ({ tracked: window.state.radarData.tracked_authors.map((a) => a.name), titles: window.state.radarData.upcoming.map((x) => x.title) }));
  assert.deepEqual(r.tracked, ["Autrice Radar"]);
  assert.ok(r.titles.includes("Un Palais de Brume Oubliée"), r.titles.join(" | "));
  // Les éditions néerlandaise et allemande, au résumé étranger, sont écartées malgré leurs accents
  assert.deepEqual(r.titles, ["Un Palais de Brume Oubliée"]);
  assert.deepEqual(errors, []);
});

test("radar : si Apple Books refuse de répondre, c'est dit (pas un « rien à paraître » trompeur)", async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    const real = window.__realFetch;
    window.fetch = (u, i) => (String(u).includes("itunes.apple.com") ? Promise.resolve(new Response("", { status: 403 })) : real(u, i));
    window.state.radarData = null;
    return window.loadReleasesRadar(true);
  });
  await page.waitForFunction(() => !window.state.radarLoading, { timeout: 20000 });
  assert.match(await page.evaluate(() => document.getElementById("view-library").innerText), /Apple Books ne répond pas/i);
  await page.evaluate(() => { window.fetch = window.__realFetch; });
});
