/**
 * Images Instagram (1080×1350, 4:5) et Stories « à la Une » (1080×1920), à partir d'un PROFIL D'EXEMPLE inventé
 * (« Camille », lectrice de fantasy / romantasy). Les données sont créées sur le serveur de démonstration local.
 *
 *   npm run dev            (serveur fraîchement démarré : sa base est en mémoire et sera remplacée par le profil)
 *   node scripts/instagram-kit.js [dossier]        (par défaut : branding/instagram)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, login, wait } from "../tests-e2e/helpers.js";

const OUT = process.argv[2] || "branding/instagram";
fs.mkdirSync(OUT, { recursive: true });

const A = "https://is1-ssl.mzstatic.com/image/thumb/";
const C = {
  fw: A + "Publication126/v4/14/cd/59/14cd594a-dd90-ec8f-ae3b-049575aa977b/9782755673081-001-x.jpeg/600x600bb.jpg",
  iron: A + "Publication116/v4/76/d3/38/76d3384e-61fd-908d-360a-461cd5a7f003/9782755673098-001-x.jpeg/600x600bb.jpg",
  acotar1: A + "Publication221/v4/0c/5e/ee/0c5eee77-b948-0783-f33c-9b0884f99b43/9791040127888.jpg/600x600bb.jpg",
  acotar2: A + "Publication221/v4/4f/d8/d1/4fd8d1c4-e186-13fb-20b1-ecb6a75ff6c7/9791040127857.jpg/600x600bb.jpg",
  prince: A + "Publication211/v4/94/3a/3c/943a3c2f-a9b9-3fd0-83fe-53f704119e40/9782700263510-001-x.jpeg/600x600bb.jpg",
  powerless: A + "Publication211/v4/54/2a/e4/542ae442-aa9a-837a-aa56-c4bdd8f92c52/9782073141453.jpg/600x600bb.jpg",
  revolte: A + "Publication211/v4/da/31/8b/da318b1a-fe38-0855-d46f-5876e1b8dee8/9791042905842-001-x.jpeg/600x600bb.jpg",
  fiances: A + "Publication211/v4/3d/10/19/3d1019e0-8184-bdda-ab71-96861ba4e5db/9782075062824.jpg/600x600bb.jpg",
  crows: A + "Publication221/v4/d7/55/ff/d755ffe1-36e5-5bc2-a8d8-f3bfeb46b8e5/9782745984401-001-x.jpeg/600x600bb.jpg"
};

const ROM = ["Romantasy / Romantic Fantasy"];
// finish : date de fin ; days : jours de lecture avant la fin
const BOOKS = [
  { t: "Fourth Wing", a: "Rebecca Yarros", c: C.fw, pages: 700, saga: "The Empyrean", vol: 1, finish: "2026-11-08", days: 7, note: 5, country: "États-Unis" },
  { t: "Powerless", a: "Lauren Roberts", c: C.powerless, pages: 600, saga: "Powerless", vol: 1, finish: "2026-11-16", days: 7, note: 4.5, country: "États-Unis" },
  { t: "Le Prince cruel", a: "Holly Black", c: C.prince, pages: 480, saga: "Le Peuple de l'air", vol: 1, finish: "2026-11-22", days: 5, note: 4, country: "États-Unis" },
  { t: "La Révolte de la reine", a: "Morgane Moncomble", c: C.revolte, pages: 560, saga: "La Révolte de la reine", vol: 1, finish: "2026-11-30", days: 7, note: 4.5, country: "France" },
  { t: "Un palais d'épines et de roses", a: "Sarah J. Maas", c: C.acotar1, pages: 530, saga: "Un palais d'épines et de roses", vol: 1, finish: "2026-10-12", days: 8, note: 5, country: "États-Unis" },
  { t: "Un palais de colère et de brume", a: "Sarah J. Maas", c: C.acotar2, pages: 720, saga: "Un palais d'épines et de roses", vol: 2, finish: "2026-10-27", days: 10, note: 5, country: "États-Unis" },
  { t: "Les Fiancés de l'hiver", a: "Christelle Dabos", c: C.fiances, pages: 520, saga: "La Passe-miroir", vol: 1, finish: "2026-09-14", days: 8, note: 4.5, country: "France" },
  { t: "Six of Crows", a: "Leigh Bardugo", c: C.crows, pages: 540, saga: "Six of Crows", vol: 1, finish: "2026-09-29", days: 9, note: 4.5, country: "États-Unis" },
  { t: "Iron Flame", a: "Rebecca Yarros", c: C.iron, pages: 880, saga: "The Empyrean", vol: 2, reading: 384, country: "États-Unis" }
];

const iso = (day, hour, min = 0) => new Date(`${day}T${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}:00`).toISOString();
const shift = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

const { browser, page, errors } = await launch();
await login(page);
await wait(2500);

await page.evaluate(async () => {
  for (const b of window.state.books) await window.apiCall("delete_book", { book_id: b.id });
  await window.syncFromServer(false);
});

let n = 0;
for (const b of BOOKS) {
  const id = await page.evaluate(async (x, rom) => (await window.apiCall("add_book", {
    title: x.t, author: x.a, page_count: x.pages, status: "En cours", format: "Broché", genres: ["Fantasy"], fantasy_subgenres: rom,
    series_name: x.saga, series_volume: x.vol, cover_url: x.c, author_country: x.country
  })).id, b, ROM);
  const end = b.finish || new Date().toISOString().slice(0, 10);
  const total = b.finish ? b.pages : b.reading;
  const days = b.finish ? b.days : 5;
  let from = 0;
  for (let k = days - 1; k >= 0; k--) {
    const day = shift(end, k);
    const to = k === 0 ? total : Math.round((total * (days - k)) / days);
    const weekend = [0, 6].includes(new Date(`${day}T12:00:00`).getDay());
    const pages = to - from;
    const focused = (n % 3) !== 0;
    const minutes = Math.round((pages / (focused ? 58 : 48)) * 60);
    await page.evaluate((p) => window.apiCall("add_session", p), {
      book_id: id, start_page: from, end_page: to, duration_minutes: minutes, is_focused: focused,
      started_at: iso(day, weekend ? 15 : 22, 10 + (n % 4) * 10), client_uuid: `ig-${id}-${k}`
    });
    from = to;
    n++;
  }
  if (b.finish) {
    await page.evaluate(async (bookId, x) => {
      await window.apiCall("update_book", { book_id: bookId, data: { status: "Terminé", current_page: x.pages, finished_at: x.finish, rating_global: x.note, rating_chars: Math.min(5, x.note + 0.25), rating_plot: x.note, rating_world: Math.min(5, x.note + 0.5), rating_writing: Math.max(3, x.note - 0.5), rating_pacing: x.note } });
    }, id, b);
  }
}
await page.evaluate(async () => {
  await window.apiCall("save_goals", { annual_books: 30, daily_minutes: 45 });
  const user = JSON.parse(localStorage.getItem("statome_auth_user_v1") || "{}");
  user.name = "Camille";
  localStorage.setItem("statome_auth_user_v1", JSON.stringify(user));
  await window.syncFromServer(false);
});
await wait(1500);

// ------------------------------------------------------------------ captures de l'application
const settle = async () => {
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), { timeout: 25000 }).catch(() => {});
  await wait(900);
};
const shot = async (fn, clip) => {
  // La synchronisation réécrit le profil enregistré : le prénom d'exemple est reposé avant chaque capture
  await page.evaluate(() => {
    const user = JSON.parse(localStorage.getItem("statome_auth_user_v1") || "{}");
    user.name = "Camille";
    localStorage.setItem("statome_auth_user_v1", JSON.stringify(user));
  });
  await page.evaluate(() => { window.closeModal(); document.getElementById("toast-host")?.replaceChildren(); window.scrollTo(0, 0); });
  await page.evaluate(fn);
  await settle();
  await page.evaluate(() => document.getElementById("toast-host")?.replaceChildren());
  return `data:image/png;base64,${await page.screenshot({ encoding: "base64", ...(clip ? { clip } : {}) })}`;
};
const lecture = await shot(() => { window.switchTab("reading"); });
const sagas = await shot(() => { window.switchTab("library"); window.setLibViewMode("sagas"); });
const stats = await shot(() => { window.switchTab("stats"); window.setStatsSubTab("summary"); });

// Import : écran vide puis fichier Goodreads d'exemple reconnu
const importEmpty = await shot(() => window.openCsvImportModal());
const csv = path.join(os.tmpdir(), "goodreads_exemple.csv");
const rows = ["Book Id,Title,Author,ISBN13,My Rating,Average Rating,Publisher,Number of Pages,Year Published,Date Read,Exclusive Shelf,My Review"];
[["Caraval", "Stephanie Garber", 5, "2026/03/02", "read"], ["Le Roi maléfique", "Holly Black", 4, "2026/04/11", "read"], ["Shadow and Bone", "Leigh Bardugo", 4, "2026/05/20", "read"],
  ["Throne of Glass", "Sarah J. Maas", 5, "2026/06/18", "read"], ["Divine Rivals", "Rebecca Ross", 0, "", "to-read"], ["Onyx Storm", "Rebecca Yarros", 0, "", "to-read"],
  ["Once Upon a Broken Heart", "Stephanie Garber", 0, "", "to-read"], ["Serpent and Dove", "Shelby Mahurin", 0, "", "currently-reading"]]
  .forEach((r, i) => rows.push(`${i + 1},"${r[0]}",${r[1]},,${r[2]},4.1,Éditeur,420,2020,${r[3]},${r[4]},`));
fs.writeFileSync(csv, rows.join("\n"));
await page.evaluate(() => { window.closeModal(); window.openCsvImportModal(); });
await (await page.waitForSelector("#csv-import-file")).uploadFile(csv);
await wait(1200);
const importPreview = `data:image/png;base64,${await page.screenshot({ encoding: "base64" })}`;

// Détail de l'ADN : les cartes « Focus / Détente » et « Dynamique de vitesse » de l'onglet « Mon ADN »
await shot(() => { window.switchTab("stats"); window.setStatsSubTab("dna"); });
// Les barres fixes recouvriraient les cartes photographiées une à une
const bars = await page.addStyleTag({ content: ".topbar, .bottom-nav { visibility: hidden !important; }" });
const dnaCards = [];
for (const wanted of ["Dynamique de vitesse", "Habitudes horaires"]) {
  for (const handle of await page.$$("#stats-subview-container .card")) {
    if (!(await handle.evaluate((e, w) => e.innerText.includes(w), wanted))) continue;
    await handle.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await wait(400);
    dnaCards.push(`data:image/png;base64,${await handle.screenshot({ encoding: "base64" })}`);
    break;
  }
}
await bars.evaluate((el) => el.remove());

// Exports de l'application en publication 4:5 : bilan de novembre et ADN
const exportSlides = async (fn) => {
  await page.evaluate(() => window.closeModal());
  await page.evaluate(fn);
  await page.waitForSelector("#story-carousel-track img", { timeout: 90000 });
  await page.evaluate(() => window.setStoryFormat("post"));
  await wait(1500);
  return page.$$eval("#story-carousel-track img", (els) => els.map((e) => e.src));
};
const bilan = await exportSlides(() => window.exportWrapUpStory("month", 1));
const adn = await exportSlides(() => window.exportReaderDnaStory());
const archetype = await page.evaluate(() => window.computeReaderDna().archetype.title);

// ------------------------------------------------------------------ sagas : un manga tome par tome, et les sorties à venir
// (ajouté APRÈS les bilans et l'ADN, pour qu'ils restent ceux d'une lectrice de romantasy)
const TOMES = [
  "Publication126/v4/d0/3b/94/d03b9494-9a48-2026-c526-a8d655d3ec50/9791032715444.jpg",
  "Publication126/v4/43/8c/86/438c86f1-44d4-1f5a-b362-98c878008d91/9791032715451.jpg",
  "Publication126/v4/e7/4f/09/e74f0983-dac3-5eb2-467d-9179941d28df/9791032715468.jpg",
  "Publication126/v4/57/1e/4f/571e4ff7-58ee-d0b1-1d8a-6142296ec0da/9791032715475.jpg",
  "Publication126/v4/6f/fb/ad/6ffbad44-6963-e468-b900-f606be46f475/9791032715482.jpg",
  "Publication116/v4/f6/d7/2d/f6d72d7e-89b5-4a5d-3a35-d5a175522c55/9791032715499.jpg",
  "Publication116/v4/16/1d/48/161d4855-aaa2-24a4-8ca5-06da01bd1f52/9791032715505.jpg",
  "Publication126/v4/83/7e/58/837e5890-40ef-a30e-c0b2-56aad7aae926/9791032715512.jpg"
].map((id) => `${A}${id}/400x400bb.jpg`);
const mangaId = await page.evaluate(async (covers) => {
  // Tomes 1 à 5 lus, 6 en cours, 8 acheté et à lire : le tome 7 manque
  const status = { 1: "Terminé", 2: "Terminé", 3: "Terminé", 4: "Terminé", 5: "Terminé", 6: "En cours", 8: "À lire" };
  const issues = Object.entries(status).map(([num, st]) => ({ id: `t${num}`, number: num, status: st, page_count: 180, current_page: st === "Terminé" ? 180 : (st === "En cours" ? 72 : 0), cover_url: covers[num - 1], rating: st === "Terminé" ? 4.5 : null, finished_at: st === "Terminé" ? "2026-08-20" : null }));
  const r = await window.apiCall("add_book", { title: "Les Carnets de l'apothicaire", author: "Natsu Hyuga", series_name: "Les Carnets de l'apothicaire", format: "Série Manga / BD / Comics", page_count: 180, status: "En cours", genres: ["Manga / BD & Graphique"], fantasy_subgenres: ["Manga (Seinen)"], author_country: "Japon", cover_url: covers[0], magazine_issues: issues });
  await window.syncFromServer(false);
  return r.id;
}, TOMES);
await page.evaluate((id) => { window.__manga = id; }, mangaId);
const manga = await shot(() => window.openBookDetailModal(window.__manga, "issues"));
const sagas2 = await shot(() => { window.switchTab("library"); window.setLibViewMode("sagas"); });

// Radar des sorties : données réelles des catalogues. Seule l'édition française est gardée sur l'image.
await page.evaluate(async () => {
  window.state.radarPrefs = { followed_authors: ["Sarah J. Maas"], muted_authors: [], hidden_keys: [] };
  window.state.radarData = null;
  await window.apiCall("save_radar_prefs", window.state.radarPrefs);
  window.closeModal();
  window.switchTab("library");
  window.setLibViewMode("releases");
});
await page.waitForFunction(() => /Sortie le/.test(document.getElementById("view-library").innerText), { timeout: 90000 });
await wait(2000);
const radarKept = await page.evaluate(() => {
  let kept = "";
  for (const key of Object.keys(window.state.radarData || {})) {
    const list = window.state.radarData[key];
    if (!Array.isArray(list) || !list.some((x) => x && x.title)) continue;
    window.state.radarData[key] = list.filter((x) => /^Un Palais/i.test(x.title || ""));
    if (window.state.radarData[key][0]) kept = String(window.state.radarData[key][0].title);
  }
  window.renderCurrentTab();
  window.scrollTo(0, 0);
  return kept;
});
await settle();
const radar = `data:image/png;base64,${await page.screenshot({ encoding: "base64" })}`;
console.log(radarKept ? `Sortie montrée : ${radarKept}` : "ATTENTION : aucune sortie française trouvée par le radar, vérifie post4-4.");

// ------------------------------------------------------------------ ambiance Cosy (en dernier : elle change le mode de série)
const cosy = await shot(async () => {
  window.openGoalsModal("goals");
  await window.setGoalsStreakMode("weekly");
});

// ------------------------------------------------------------------ mise en page
const logo = `data:image/png;base64,${fs.readFileSync("public/logo-512.png").toString("base64")}`;
const canvasPage = await browser.newPage();

const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #f8fafc; }
  .s { width: 1080px; height: 1350px; position: relative; overflow: hidden; display: flex; flex-direction: column; align-items: center; text-align: center;
       background: radial-gradient(900px 700px at 12% 6%, rgba(76,141,255,.30), transparent 70%), radial-gradient(800px 700px at 95% 98%, rgba(255,107,74,.20), transparent 70%), #0e1116; }
  h1 { font-size: 66px; line-height: 1.14; letter-spacing: -1.5px; font-weight: 850; padding: 0 90px; }
  p.sub { font-size: 33px; line-height: 1.45; color: #cbd5e1; padding: 0 110px; margin-top: 22px; }
  .kicker { font-size: 26px; font-weight: 800; letter-spacing: 6px; text-transform: uppercase; color: #93b8ff; margin-bottom: 20px; }
  .phone { margin-top: 44px; border-radius: 44px; border: 2px solid rgba(255,255,255,.14); box-shadow: 0 30px 80px rgba(0,0,0,.6); overflow: hidden; background: #0f172a; flex: 0 0 auto; }
  .phone img { display: block; width: 100%; }
  .foot { position: absolute; left: 90px; right: 90px; bottom: 38px; display: flex; align-items: center; justify-content: space-between; }
  .brand { display: flex; align-items: center; gap: 16px; font-size: 32px; font-weight: 850; }
  .brand img { width: 54px; height: 54px; border-radius: 13px; }
  .url { font-size: 28px; font-weight: 750; color: #a5b4fc; }
  .badge { position: absolute; top: 34px; right: 40px; font-size: 22px; font-weight: 750; color: #fde68a; background: rgba(245,158,11,.16); border: 2px solid rgba(251,191,36,.5); padding: 8px 18px; border-radius: 999px; }
  .pill { display: inline-block; font-size: 32px; font-weight: 800; padding: 22px 46px; border-radius: 999px; background: #4c8dff; margin-top: 54px; }
  .center { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; padding-bottom: 90px; }
  .list { display: grid; gap: 22px; margin-top: 50px; width: 860px; text-align: left; }
  .item { display: flex; gap: 24px; align-items: center; font-size: 33px; font-weight: 700; padding: 28px 32px; border-radius: 28px; background: rgba(255,255,255,.07); border: 2px solid rgba(255,255,255,.1); }
  .item span.e { font-size: 44px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 46px; width: 900px; }
  .grid .item { font-size: 27px; padding: 26px 24px; }
`;

async function render(file, html, { w = 1080, h = 1350, transparent = false } = {}) {
  await canvasPage.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await canvasPage.setContent(`<!doctype html><meta charset="utf-8"><style>${CSS}</style><body>${html}</body>`, { waitUntil: "load" });
  await canvasPage.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
  await canvasPage.screenshot({ path: path.join(OUT, file), omitBackground: transparent });
}

const foot = `<div class="foot"><div class="brand"><img src="${logo}">StaTome</div><div class="url">statome.com</div></div>`;
const example = `<div class="badge">Profil d'exemple</div>`;
const slide = (inner, badge = false) => `<div class="s">${badge ? example : ""}${inner}${foot}</div>`;
const phoneSlide = (kicker, title, img, { width = 410, top = 108, height = 888 } = {}) =>
  slide(`<div style="height:${top}px"></div><div class="kicker">${kicker}</div><h1>${title}</h1><div class="phone" style="width:${width}px;height:${height}px"><img src="${img}"></div>`, true);
const textSlide = (inner, badge = false) => slide(`<div class="center">${inner}</div>`, badge);
const item = (e, t) => `<div class="item"><span class="e">${e}</span><span>${t}</span></div>`;

// Post 1 — présentation (à épingler)
await render("post1-1.png", textSlide(`<img src="${logo}" style="width:230px;height:230px;border-radius:52px;box-shadow:0 20px 70px rgba(76,141,255,.45)"><h1 style="font-size:110px;margin-top:44px">StaTome</h1><p class="sub" style="font-size:46px;color:#f8fafc">L'app de suivi de lecture<br>que je rêvais d'avoir</p><div class="pill">Bêta gratuite · lien en bio</div>`));
await render("post1-2.png", phoneSlide("Chrono", "Chronomètre tes lectures", lecture));
await render("post1-3.png", phoneSlide("Sagas", "Tes sagas, tome par tome", sagas));
await render("post1-4.png", phoneSlide("Stats", "Vois ton rythme semaine après semaine", stats));
await render("post1-5.png", slide(`<div style="height:108px"></div><div class="kicker">Bilans</div><h1>Des bilans prêts à poster</h1><div class="phone" style="width:700px;height:875px"><img src="${bilan[0]}"></div>`, true));
await render("post1-6.png", phoneSlide("Import", "Tu viens de Goodreads, StoryGraph ou Babelio ?", importPreview, { top: 92, width: 376, height: 814 }));
await render("post1-7.png", textSlide(`<div class="kicker">Bêta gratuite</div><h1>Viens la tester</h1><p class="sub">Je la développe seule : tes retours décident de la suite.</p><div class="pill">Lien en bio</div>`));

// Post 2 — pourquoi (la 1re image se pose sur TA photo dans Canva)
await render("post2-1-titre-transparent.png", `<div style="width:1080px;height:1350px;position:relative;background:linear-gradient(to bottom,transparent 45%,rgba(8,10,16,.88) 100%)"><div style="position:absolute;left:80px;right:80px;bottom:110px;text-align:left"><div class="kicker">Coulisses</div><h1 style="padding:0;font-size:78px;text-shadow:0 4px 24px rgba(0,0,0,.6)">Derrière StaTome, il y a une lectrice</h1></div></div>`, { transparent: true });
await render("post2-2.png", textSlide(`<div class="kicker">Le problème</div><h1>Ce qui me manquait</h1><div class="list">${item("🌙", "Lire sans pression, sans culpabiliser pour un soir sauté")}${item("🔎", "Savoir comment je lis : le soir, le week-end, à quel rythme")}${item("🐉", "Suivre mes sagas et mes mangas sans oublier un tome")}${item("📊", "Partager de jolis bilans sans tout faire à la main")}</div>`));
await render("post2-3.png", phoneSlide("À ton rythme", "Flamme ou Cosy : c'est toi qui choisis", cosy));
await render("post2-4.png", textSlide(`<div class="kicker">La suite</div><h1>Alors je l'ai codée</h1><p class="sub">Pour les soirs où je dévore 200 pages,<br>et ceux où je n'en lis que trois.</p><p class="sub">Elle est en bêta : tout n'est pas parfait,<br>et c'est maintenant que tout se décide.</p>`));
await render("post2-5.png", textSlide(`<div class="kicker">À toi</div><h1>Qu'est-ce qui manque à ton app de lecture ?</h1><p class="sub">Dis-le-moi en commentaire :<br>je code la suite avec vous.</p>`));

// Post 3 — exemple de bilan (export de l'application, avec la mention « exemple »)
for (let i = 0; i < bilan.length; i++) {
  await render(`post3-${i + 1}.png`, `<div style="width:1080px;height:1350px;position:relative"><img src="${bilan[i]}" style="width:1080px;height:1350px;display:block"><div class="badge">Profil d'exemple</div></div>`);
}

// Post 4 — sagas
await render("post4-1.png", textSlide(`<div class="kicker">Sagas &amp; mangas</div><h1 style="font-size:84px">« J'en étais à quel tome, déjà ? »</h1><p class="sub">Plus jamais cette question.</p>`));
await render("post4-2.png", phoneSlide("Tome par tome", "Lus, en cours, à lire", manga));
await render("post4-3.png", phoneSlide("Toutes tes sagas", "Et le tome qui te manque, signalé", sagas2));
await render("post4-4.png", phoneSlide("Prochaines sorties", "Les nouveautés des autrices que tu suis", radar));
await render("post4-5.png", textSlide(`<div class="kicker">En librairie</div><h1>Scanne le code-barres, le livre s'ajoute</h1><p class="sub">Couverture et informations comprises.</p><div class="pill">Bêta gratuite · lien en bio</div>`));

// Post 5 — ADN de lecteur
await render("post5-1.png", textSlide(`<div class="kicker">ADN de lecteur</div><h1 style="font-size:78px">L'app a analysé les lectures de Camille…</h1><p class="sub">Verdict à la page suivante 👀</p>`, true));
await render("post5-2.png", `<div style="width:1080px;height:1350px;position:relative"><img src="${adn[0]}" style="width:1080px;height:1350px;display:block"><div class="badge">Profil d'exemple</div></div>`);
const others = [["🌙", "Noctambule immersif"], ["🌅", "Lecteur de l'aube"], ["🐉", "Dévoreur de sagas"], ["🧭", "Explorateur littéraire"], ["🛋️", "Marathonien du week-end"], ["🎯", "Lecteur chirurgical"], ["🚆", "Lecteur nomade"], ["⚡", "Lecteur éclair"], ["🍷", "Savoureur"], ["🧱", "Amateur de pavés"], ["🧐", "Critique exigeant"], ["🎧", "Oreille attentive"]];
await render("post5-3.png", slide(`<div style="height:100px"></div><div class="kicker">Pas seulement quoi</div><h1>Comment tu lis</h1>${dnaCards.map((c, i) => `<img src="${c}" style="max-width:880px;max-height:${i === 0 ? 390 : 500}px;margin-top:${i === 0 ? 40 : 28}px;border-radius:24px">`).join("")}`, true));
await render("post5-4.png", textSlide(`<div class="kicker">Il y en a d'autres</div><h1>Et toi, tu serais lequel ?</h1><div class="grid">${others.map(([e, t]) => item(e, t)).join("")}</div>`));

// Post 6 — importer sa bibliothèque
await render("post6-1.png", textSlide(`<div class="kicker">Changer d'app sans tout ressaisir</div><h1 style="font-size:76px">Importe ta bibliothèque Goodreads, StoryGraph ou Babelio</h1>`));
await render("post6-2.png", phoneSlide("Étape 1", "Choisis ton fichier d'export", importEmpty));
await render("post6-3.png", phoneSlide("Étape 2", "Vérifie ce qui va entrer", importPreview));
await render("post6-4.png", textSlide(`<div class="kicker">Ce qui est repris</div><h1>Ton histoire de lecture</h1><div class="list">${item("📚", "Tes livres et leurs statuts")}${item("⭐", "Tes notes et tes avis")}${item("📅", "Tes dates de lecture, quand le fichier les contient")}${item("✨", "Couvertures et genres complétés ensuite")}</div><div class="pill">Lien en bio</div>`));

// Stories « à la Une » (1080×1920) : couvertures des bulles et guide d'installation
const story = (inner) => `<div class="s" style="height:1920px">${inner}<div class="foot" style="bottom:200px">${`<div class="brand"><img src="${logo}">StaTome</div><div class="url">statome.com</div>`}</div></div>`;
for (const [name, emoji, label] of [["installer", "📲", "Installer"], ["importer", "📥", "Importer"], ["coulisses", "🛠️", "Coulisses"]]) {
  await render(`une-couverture-${name}.png`, `<div class="s" style="height:1920px;justify-content:center"><div style="font-size:260px">${emoji}</div><h1 style="margin-top:30px">${label}</h1></div>`, { h: 1920 });
}
const steps = (title, list) => story(`<div style="height:300px"></div><div class="kicker">Installer StaTome</div><h1>${title}</h1><div class="list">${list.map((t, i) => item(["1️⃣", "2️⃣", "3️⃣", "4️⃣"][i], t)).join("")}</div>`);
await render("une-installer-iphone.png", steps("Sur iPhone", ["Ouvre statome.com dans Safari", "Touche le bouton Partager", "Choisis « Sur l'écran d'accueil »", "Touche « Ajouter »"]), { h: 1920 });
await render("une-installer-android.png", steps("Sur Android", ["Ouvre statome.com dans Chrome", "Touche le menu ⋮", "Choisis « Installer l'application » ou « Ajouter à l'écran d'accueil »", "Confirme"]), { h: 1920 });

console.log(`Archétype du profil d'exemple : ${archetype}`);
console.log(`${fs.readdirSync(OUT).filter((f) => f.endsWith(".png")).length} images dans ${OUT}`, errors.length ? `ERREURS : ${errors.join(" | ")}` : "");
await browser.close();
