import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); await wait(2500); });
after(async () => { await ctx.browser.close(); });

/** Compte débutant simulé en mémoire. */
const scene = (page, { books = 0, sessions = 0, goal = false } = {}) => page.evaluate((o) => {
  window.closeModal();
  try { Object.keys(localStorage).filter((k) => /onboarding_hidden|install_hidden/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch {}
  window.state.books = Array.from({ length: o.books }, (_, i) => ({ id: 910000 + i, title: `Débutant ${i + 1}`, author: "A", status: "En cours", format: "Broché", page_count: 200, current_page: 10, genres: [], fantasy_subgenres: [], magazine_issues: [] }));
  window.state.sessions = Array.from({ length: o.sessions }, (_, i) => ({ id: `d${i}`, book_id: 910000, start_time: new Date().toISOString(), duration_minutes: 10, pages_read: 8, is_focused: true }));
  window.state.goalsChosen = o.goal;
  window.state.selectedBookId = null;
  window.switchTab("reading");
}, { books, sessions, goal });

const card = (page, sel) => page.evaluate((s) => document.querySelector(s)?.innerText.replace(/\s+/g, " ") || null, sel);

test("« Pour bien démarrer » : étapes cochées d'après les données, disparaît une fois tout fait", async () => {
  const { page, errors } = ctx;
  await scene(page);
  assert.match(await card(page, ".onboarding-card"), /Pour bien démarrer 0 \/ 3.*Ajoute un livre.*Enregistre ta première lecture.*Choisis un objectif/);
  await scene(page, { books: 1 });
  assert.match(await card(page, ".onboarding-card"), /1 \/ 3/);
  await scene(page, { books: 1, sessions: 1, goal: true });
  assert.equal(await card(page, ".onboarding-card"), null);
  await scene(page, { books: 1, sessions: 6 });
  assert.equal(await card(page, ".onboarding-card"), null, "une personne installée dans ses habitudes n'est pas sollicitée");
  assert.deepEqual(errors, []);
});

test("choisir un objectif depuis la carte l'enregistre ; la croix la masque durablement", async () => {
  const { page, errors } = ctx;
  await scene(page, { books: 1, sessions: 1 });
  await page.evaluate(() => { window.__saved = []; window.__realApiCall = window.apiCall; window.apiCall = (a, p) => { if (a === "save_goals") { window.__saved.push(p); return Promise.resolve({ ok: true }); } return window.__realApiCall(a, p); }; });
  await page.evaluate(() => { window.chooseFirstGoal(); });
  await page.waitForSelector("#ui-dialog-input");
  await page.click('[data-ui="ok"]');
  await wait(500);
  assert.equal(await page.evaluate(() => window.__saved[0].annual_books), 12, "objectif en livres pour l'année");
  assert.equal(await card(page, ".onboarding-card"), null);
  await scene(page, { books: 1 });
  await page.click(".onboarding-card .btn-icon");
  await page.evaluate(() => window.switchTab("reading"));
  assert.equal(await card(page, ".onboarding-card"), null);
  await page.evaluate(() => { window.apiCall = window.__realApiCall; });
  assert.deepEqual(errors, []);
});

test("installation : gestes iPhone après la première session, jamais avant ni après un refus ni dans l'app installée", async () => {
  const { page, errors } = ctx;
  await page.setUserAgent(IPHONE);
  await page.evaluate("deferredInstallPrompt = null"); // Safari n'a pas de bouton d'installation (Chrome de test, si)
  await scene(page, { books: 1 });
  assert.equal(await card(page, ".install-card"), null, "pas avant la première session");
  await scene(page, { books: 1, sessions: 1, goal: true });
  assert.match(await card(page, ".install-card"), /Partager.*Sur l'écran d'accueil/);
  await page.$eval(".install-card .btn-icon", (b) => b.click()); // en bas de page : sous la barre d'onglets pour un clic aux coordonnées
  await page.evaluate(() => window.switchTab("reading"));
  assert.equal(await card(page, ".install-card"), null);
  await scene(page, { books: 1, sessions: 1, goal: true });
  await page.evaluate(() => { Object.defineProperty(navigator, "standalone", { value: true, configurable: true }); window.switchTab("reading"); });
  assert.equal(await card(page, ".install-card"), null);
  await page.evaluate(() => { delete navigator.standalone; });
  // Android / ordinateur : le bouton du navigateur quand il le propose
  await page.setUserAgent("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36");
  await page.evaluate(() => { const e = new Event("beforeinstallprompt"); e.prompt = async () => { window.__prompted = true; }; e.userChoice = Promise.resolve({ outcome: "accepted" }); window.dispatchEvent(e); });
  await scene(page, { books: 1, sessions: 1, goal: true });
  await page.$eval(".install-card .btn-primary", (b) => b.click()); // en bas de page : sous la barre d'onglets pour un clic aux coordonnées
  await wait(300);
  assert.equal(await page.evaluate(() => window.__prompted), true);
  assert.deepEqual(errors, []);
});

test("mangas : « compléter les pages » ne remplace que les pages par défaut ou estimées", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => {
    window.closeModal();
    window.state.books = [{ id: 920000, title: "Manga témoin", series_name: "Manga témoin", author: "A", status: "En cours", format: "Série Manga / BD / Comics", page_count: 192, genres: [], fantasy_subgenres: [], volumes_published: 4, volumes_checked_at: "2099-01-01",
      magazine_issues: [
        { id: "a", number: "1", status: "Terminé", page_count: 192, current_page: 192 },
        { id: "b", number: "2", status: "En cours", page_count: 230, current_page: 50 },
        { id: "c", number: "3", status: "À lire", page_count: 192, pages_estimated: false },
        { id: "d", number: "4", status: "À lire", page_count: 200, pages_estimated: true }
      ] }];
    window.__realApiCall = window.apiCall;
    window.__realSync = window.syncFromServer;
    window.syncFromServer = async () => {};
    window.apiCall = (action) => Promise.resolve(action === "saga_volumes"
      ? { ok: true, published: 4, volumes: [1, 2, 3, 4].map((n) => ({ series_volume: n, page_count: 160 + n, source: "bnf" })) }
      : { ok: true });
    window.completeMangaPages();
  });
  await page.waitForSelector('[data-ui="ok"]');
  await page.click('[data-ui="ok"]');
  await wait(700);
  assert.deepEqual(await page.evaluate(() => window.state.books[0].magazine_issues.map((i) => [i.page_count, i.current_page || 0])), [[161, 161], [230, 50], [192, 0], [164, 0]]);
  assert.match(await page.evaluate(() => document.body.innerText), /2 tome\(s\) complété\(s\) dans 1 série/);
  await page.evaluate(() => { window.apiCall = window.__realApiCall; window.syncFromServer = window.__realSync; });
  assert.deepEqual(errors, []);
});
