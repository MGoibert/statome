/**
 * Serveur de développement local : sert `public/` et route `/api` vers le vrai code du Worker,
 * avec une base Postgres en mémoire (PGlite) à la place de Neon. Aucune donnée réelle n'est touchée.
 *
 *   npm run dev            → http://localhost:8787 (compte démo : demo@statome.test / demo-statome-1)
 *   PORT=9000 npm run dev
 *   OFFLINE_API=1 npm run dev   → l'API renvoie des erreurs réseau (test du mode hors-ligne)
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installFakeNeon, TEST_CONN } from "../tests/helpers/fake-neon.js";
import { handleApiRequest } from "../api/index.js";
import worker from "../worker.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const PORT = Number(process.env.PORT || 8787);
// Clés facultatives pour tester en local avec les vraies sources : variable d'environnement ou fichier .dev.vars
//   GOOGLE_BOOKS_API_KEY=xxxx npm run dev      ou      .dev.vars :  GOOGLE_BOOKS_API_KEY=xxxx
function readDevVars() {
  const out = {};
  try {
    for (const line of fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.dev.vars"), "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
      if (m) out[m[1]] = m[2];
    }
  } catch {}
  return out;
}
const DEV_VARS = readDevVars();
const ENV = {
  GOOGLE_BOOKS_API_KEY: process.env.GOOGLE_BOOKS_API_KEY || DEV_VARS.GOOGLE_BOOKS_API_KEY || "",
  DATABASE_URL: TEST_CONN,
  JWT_SECRET: "dev-only-secret-0123456789abcdef0123456789abcdef",
  SETUP_TOKEN: "dev-setup",
  RATE_LIMIT_DISABLED: "1"
};
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm"
};

let offline = process.env.OFFLINE_API === "1";

// Applique les en-têtes de public/_headers (CSP…) comme Cloudflare, pour détecter les blocages en local
const STATIC_HEADERS = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, "_headers"), "utf8")
    .split("\n")
    .filter((l) => /^\s{2}\S/.test(l))
    .map((l) => l.trim().split(/:\s(.+)/).slice(0, 2))
);
await installFakeNeon({ allowExternal: true });

async function api(action, body, token) {
  const headers = { "cf-connecting-ip": "127.0.0.1" };
  if (token) headers.authorization = `Bearer ${token}`;
  return handleApiRequest({ query: { action }, headers, body: { action, ...body }, env: ENV, ctx: null });
}

/** Compte démo avec quelques livres et sessions. */
async function seed() {
  const owner = await api("auth_setup", {
    email: "demo@statome.test", password: "demo-statome-1", display_name: "Démo", setup_token: ENV.SETUP_TOKEN
  });
  const token = owner.data.token;
  const day = 86400000;
  const books = [
    { title: "Les Fiancés de l'hiver", series_name: "La Passe-miroir", series_volume: 1, author: "Christelle Dabos", page_count: 520, status: "En cours", genres: ["Fantasy"], fantasy_subgenres: ["High / Epic Fantasy"], format: "Broché" },
    { title: "Projet Dernière Chance", author: "Andy Weir", page_count: 480, status: "En cours", genres: ["Science-Fiction"], fantasy_subgenres: ["Hard SF"], format: "Liseuse (Kindle / Kobo)" },
    { title: "Le Nom du vent", series_name: "Chronique du tueur de roi", series_volume: 1, author: "Patrick Rothfuss", page_count: 826, status: "Terminé", genres: ["Fantasy"], fantasy_subgenres: ["High / Epic Fantasy"], author_country: "États-Unis" },
    { title: "La Vérité sur l'affaire Harry Quebert", author: "Joël Dicker", page_count: 670, status: "Terminé", genres: ["Thriller / Polar"], author_country: "Suisse" },
    { title: "Les Sept Maris d'Evelyn Hugo", author: "Taylor Jenkins Reid", page_count: 480, status: "Terminé", genres: ["Romance"], author_country: "États-Unis" },
    { title: "Dune", series_name: "Dune", series_volume: 1, author: "Frank Herbert", page_count: 830, status: "Bibliothèque", genres: ["Science-Fiction"], fantasy_subgenres: ["Space Opera"] },
    { title: "Fourth Wing", author: "Rebecca Yarros", page_count: 600, status: "Wishlist", genres: ["Romance"] }
  ];
  const ids = [];
  for (const b of books) ids.push((await api("add_book", b, token)).data.id);
  const ratings = [[4.5, 4, 5, 5, 4.5, 4], [4, 4.5, 3.5, 3, 4, 5], [5, 4, 5, 4, 4.5, 4.5]];
  for (let i = 0; i < 3; i++) {
    const [g, pacing, chars, world, writing, plot] = ratings[i];
    await api("update_book", {
      book_id: ids[2 + i],
      data: { rating_global: g, rating_pacing: pacing, rating_chars: chars, rating_world: world, rating_writing: writing, rating_plot: plot, finished_at: new Date(Date.now() - (i + 1) * 9 * day).toISOString().slice(0, 10), current_page: books[2 + i].page_count }
    }, token);
  }
  let page = 0;
  for (let d = 20; d >= 1; d--) {
    if (d % 3 === 0) continue;
    const start = Date.now() - d * day + (d % 2 ? 21 : 8) * 3600000 - new Date().getHours() * 3600000;
    await api("add_session", { book_id: ids[0], start_page: page, end_page: page + 18, duration_minutes: 25 + (d % 4) * 10, started_at: new Date(start).toISOString(), is_focused: d % 2 === 0, client_uuid: `seed-${d}` }, token);
    page += 18;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === "/__offline") {
    offline = url.searchParams.get("on") === "1";
    res.end(`offline=${offline}`);
    return;
  }
  // Proxy de couvertures : le vrai code du Worker (liste d'hôtes, types d'images, taille)
  if (url.pathname === "/api/cover-proxy") {
    const proxied = await worker.fetch(
      new Request(`http://localhost:${PORT}${req.url}`, { headers: { "sec-fetch-site": "same-origin" } }),
      { ...ENV, ASSETS: null },
      { waitUntil() {} }
    );
    res.writeHead(proxied.status, Object.fromEntries(proxied.headers));
    res.end(Buffer.from(await proxied.arrayBuffer()));
    return;
  }
  if (url.pathname.startsWith("/api")) {
    if (offline) {
      req.socket.destroy();
      return;
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
    // IP aléatoire : la limitation des tentatives de connexion ne gêne pas les tests locaux répétés
    headers["cf-connecting-ip"] = `dev-${Math.random().toString(36).slice(2)}`;
    const query = Object.fromEntries(url.searchParams.entries());
    const result = await handleApiRequest({ query, headers, body, env: ENV, ctx: null });
    res.writeHead(result.status || 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(result.data));
    return;
  }
  // En local, les fichiers sont tous versionnés « ?v=dev » : le vrai Service Worker (cache d'abord) resservirait
  // d'anciennes versions. On le remplace par un script qui vide les caches et se désinscrit.
  if (url.pathname === "/sw.js") {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
    res.end(`self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    .then(() => self.registration.unregister())
    .then(() => self.clients.matchAll({ type: "window" }))
    .then((clients) => clients.forEach((c) => c.navigate(c.url)))
));`);
    return;
  }
  let file = path.join(ROOT, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, "index.html");
  res.writeHead(200, { ...STATIC_HEADERS, "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(file).pipe(res);
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`\nLe port ${PORT} est déjà utilisé : un serveur StaTome tourne sans doute encore.`);
    console.error(`  • Ouvrez simplement http://localhost:${PORT}, ou`);
    console.error(`  • arrêtez-le avec :  pkill -f scripts/dev-server.js   (puis relancez npm run dev), ou`);
    console.error(`  • lancez-en un autre :  PORT=8788 npm run dev\n`);
    process.exit(1);
  }
  throw err;
});

await seed();
server.listen(PORT, () => {
  console.log(`StaTome dev → http://localhost:${PORT}  (demo@statome.test / demo-statome-1)`);
  console.log(ENV.GOOGLE_BOOKS_API_KEY
    ? "Google Books : clé détectée."
    : "Google Books : aucune clé (quota anonyme épuisé, les ISBN récents seront introuvables). Voir README : .dev.vars");
});
