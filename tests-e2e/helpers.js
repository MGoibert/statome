/**
 * Outils E2E : pilote le Chrome installé (puppeteer-core) contre le serveur de dev (`npm run dev`).
 * Variables : E2E_URL (défaut http://localhost:8787), CHROME_PATH.
 */
import puppeteer from "puppeteer-core";

export const BASE_URL = process.env.E2E_URL || "http://localhost:8787";
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export async function launch() {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-first-run"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Toute violation de la CSP (public/_headers) fait échouer les tests
  page.on("console", (msg) => {
    if (msg.type() === "error" && /Content Security Policy/i.test(msg.text())) errors.push(msg.text());
  });
  page.on("dialog", (d) => d.accept());
  return { browser, page, errors };
}

export async function login(page, email = "demo@statome.test", password = "demo-statome-1") {
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  await page.evaluate(() => localStorage.clear());
  // « ?connexion » passe la page de présentation et ouvre directement l'écran de connexion
  await page.goto(`${BASE_URL}/?connexion`, { waitUntil: "networkidle0" });
  await page.waitForSelector("#login-email");
  await page.type("#login-email", email);
  await page.type("#login-pass", password);
  await page.evaluate(() => window.submitLogin());
  await page.waitForFunction(() => window.state && window.state.books.length > 0, { timeout: 10000 });
}

/**
 * Donne une session à chaque livre terminé (en mémoire) : le bilan est alors « chronométré » et affiche toutes ses slides,
 * quelles que soient les données laissées par les autres tests.
 */
export async function timeFinishedBooks(page) {
  await page.evaluate(() => {
    window.state.books.filter((b) => b.status === "Terminé" && b.finished_at).forEach((b, i) => {
      const day = String(b.finished_at).slice(0, 10);
      window.state.sessions.push({ id: `timed-${b.id}-${i}`, book_id: b.id, book_title: b.title, start_time: new Date(`${day}T21:00:00`).toISOString(), duration_minutes: 35, pages_read: 30, is_focused: true });
    });
  });
}

export async function setOffline(on) {
  await fetch(`${BASE_URL}/__offline?on=${on ? 1 : 0}`);
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
