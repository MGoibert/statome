/**
 * Cache-busting automatique : remplace les marqueurs de version des assets (`?v=…` et le nom du
 * cache du Service Worker) par un identifiant unique de build (hash du commit en CI).
 *
 * Appelé par `inject-env.js` pendant le build Cloudflare. Plus besoin d'incrémenter `?v=XX` à la main :
 * dans le dépôt, les fichiers gardent le marqueur `?v=dev`.
 */
import fs from "node:fs";
import path from "node:path";

const FILES = ["public/index.html", "public/sw.js", "public/manifest.json", "public/views/add-book.js"];

export function stampVersion(rootDir, version) {
  const safe = String(version).replace(/[^0-9a-z]/gi, "").slice(0, 12) || "dev";
  for (const rel of FILES) {
    const file = path.join(rootDir, rel);
    if (!fs.existsSync(file)) continue;
    const before = fs.readFileSync(file, "utf8");
    const after = before
      .replace(/\?v=[0-9a-z]+/gi, `?v=${safe}`)
      .replace(/statome-pwa-[0-9a-z]+/gi, `statome-pwa-${safe}`);
    if (after !== before) fs.writeFileSync(file, after, "utf8");
  }
  return safe;
}
