/**
 * Image d'aperçu affichée quand on partage le lien statome.com (1200×630) : public/og.png.
 *   node scripts/og-image.js      (utilise les captures de public/landing/)
 */
import fs from "node:fs";
import puppeteer from "puppeteer-core";

const data = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString("base64")}`;
const logo = data("public/logo-512.png", "image/png");
const lecture = data("public/landing/lecture.webp", "image/webp");
const bilan = data("public/landing/bilan.webp", "image/webp");

const html = `<!doctype html><meta charset="utf-8"><style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { width: 1200px; height: 630px; overflow: hidden; position: relative; color: #f8fafc;
         font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
         background: radial-gradient(700px 500px at 8% 10%, rgba(76,141,255,.34), transparent 70%), radial-gradient(600px 500px at 96% 100%, rgba(255,107,74,.22), transparent 70%), #0e1116; }
  .text { position: absolute; left: 70px; top: 0; bottom: 0; width: 610px; display: flex; flex-direction: column; justify-content: center; }
  .brand { display: flex; align-items: center; gap: 24px; font-size: 84px; font-weight: 850; letter-spacing: -2px; }
  .brand img { width: 108px; height: 108px; border-radius: 24px; }
  .tag { font-size: 44px; font-weight: 750; line-height: 1.22; margin-top: 36px; letter-spacing: -0.5px; }
  .sub { font-size: 27px; color: #cbd5e1; margin-top: 22px; line-height: 1.45; }
  .url { font-size: 30px; font-weight: 800; color: #a5b4fc; margin-top: 34px; }
  .shot { position: absolute; border-radius: 28px; border: 2px solid rgba(255,255,255,.16); box-shadow: 0 30px 70px rgba(0,0,0,.65); }
</style>
<div class="text">
  <div class="brand"><img src="${logo}">StaTome</div>
  <div class="tag">Ton suivi de lecture,<br>à ton rythme.</div>
  <div class="sub">Chrono, sagas et mangas, statistiques<br>et bilans à partager.</div>
  <div class="url">statome.com</div>
</div>
<img class="shot" src="${lecture}" style="width:262px;left:712px;top:62px;transform:rotate(-5deg)">
<img class="shot" src="${bilan}" style="width:330px;left:850px;top:150px;transform:rotate(5deg)">`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: "load" });
await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
await page.screenshot({ path: "public/og.png" });
await browser.close();
console.log(`public/og.png : ${Math.round(fs.statSync("public/og.png").size / 1024)} Ko`);
