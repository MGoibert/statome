import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/shared/series.js";
import "../public/shared/dna.js";

const { buildProfile, buildAdaptiveProfile, buildTimeline, extractTopKeywords } = globalThis.STATOME_DNA;
const NOW = new Date("2026-11-30T12:00:00");

let n = 0;
const book = (o = {}) => ({
  id: ++n, status: "Terminé", genres: ["Fantasy"], format: "Broché", page_count: 400, author: `Auteur ${n}`,
  series_name: "", rating_global: 4, started_at: "2026-10-01", finished_at: "2026-10-10", ...o
});
const sessionsOn = (days, startHour = 20, minutes = 30) => Array.from({ length: days }, (_, i) => {
  const d = new Date(NOW.getTime() - i * 86400000); d.setHours(startHour, 0, 0, 0);
  return { start_time: d.toISOString(), duration_minutes: minutes, pages_read: 20, is_focused: true };
});
const base = (o) => ({ now: NOW, slots: [], peakTimeSlot: { id: "evening", pct: 40, label: "Soirée (18h–22h)" }, focusPct: 60, weekendPct: 30, speedPph: 40, ...o });

test("moins de 3 livres ou 3 h : profil en construction, avec progression et portrait partiel", () => {
  const sessions = sessionsOn(3);
  const p = buildProfile(base({ books: [book(), book()], sessions, totalMinutes: 90 }));
  assert.equal(p.ready, false);
  assert.equal(p.archetype.id, "building");
  assert.deepEqual(p.progress, { books: 2, needBooks: 3, hours: 1.5, needHours: 3 });
  assert.ok(p.portrait.length >= 2, "le portrait partiel n'est pas vide");
  assert.ok(p.nextStep.length > 20);
});

test("sagas : un lecteur de séries est un « dévoreur de sagas »", () => {
  const books = Array.from({ length: 8 }, (_, i) => book({ series_name: "Fondation", genres: i % 2 ? ["Fantasy"] : ["Science-Fiction"] }));
  const p = buildProfile(base({ books, sessions: sessionsOn(10), totalMinutes: 600 }));
  assert.equal(p.archetype.id, "sagas");
  assert.match(p.archetype.long, /100 %/);
});

test("passionné d'un genre : le genre apparaît dans le titre", () => {
  const books = Array.from({ length: 8 }, () => book({ genres: ["Romance"] }));
  const p = buildProfile(base({ books, sessions: sessionsOn(10), totalMinutes: 600 }));
  assert.equal(p.archetype.id, "specialist");
  assert.equal(p.archetype.title, "Passionné de Romance");
  assert.equal(p.archetype.emoji, "💞");
});

test("noctambule : le moment de lecture l'emporte quand il est très marqué", () => {
  const books = [book({ genres: ["Fantasy"] }), book({ genres: ["Romance"] }), book({ genres: ["Historique"] }), book({ genres: ["Thriller / Polar"] })];
  const p = buildProfile(base({ books, sessions: sessionsOn(12, 23), totalMinutes: 800, peakTimeSlot: { id: "night", pct: 65, label: "Nocturne (22h–5h)" } }));
  assert.equal(p.archetype.id, "night");
  assert.ok(p.traits.length >= 1, "des traits secondaires accompagnent l'archétype");
});

test("critique exigeant et lecteur sélectif se distinguent", () => {
  const harsh = Array.from({ length: 6 }, () => book({ rating_global: 2.5, genres: ["Romance"], series_name: "" }));
  const dnf = Array.from({ length: 3 }, () => book({ status: "DNF", genres: ["Romance"] }));
  const p = buildProfile(base({ books: [...harsh, ...dnf], sessions: sessionsOn(10), totalMinutes: 700 }));
  const ids = [p.archetype.id, ...p.traits.map((t) => t.id)];
  assert.ok(ids.includes("critic"), `critique attendu : ${ids}`);
  assert.ok(ids.includes("selective"), `sélectif attendu : ${ids}`);
});

test("les 5 profils distincts donnent 5 archétypes différents", () => {
  const profiles = {
    sagas: base({ books: Array.from({ length: 8 }, () => book({ series_name: "S", genres: ["Fantasy"] })), sessions: sessionsOn(5), totalMinutes: 500 }),
    audio: base({ books: Array.from({ length: 8 }, (_, i) => book({ format: "Livre Audio", genres: [["Fantasy", "Romance", "Historique", "Thriller / Polar"][i % 4]], author: `A${i}` })), sessions: sessionsOn(5), totalMinutes: 500 }),
    graphic: base({ books: Array.from({ length: 8 }, (_, i) => book({ genres: ["Manga / BD & Graphique"], format: "Série Manga / BD / Comics", author: `M${i}` })), sessions: sessionsOn(5), totalMinutes: 500 }),
    bricks: base({ books: Array.from({ length: 8 }, (_, i) => book({ page_count: 800, genres: [["Fantasy", "Romance", "Historique", "Thriller / Polar"][i % 4]], author: `B${i}` })), sessions: sessionsOn(5), totalMinutes: 500 }),
    metronome: base({ books: Array.from({ length: 4 }, (_, i) => book({ genres: [["Fantasy", "Romance", "Historique", "Thriller / Polar"][i % 4]], author: `C${i}` })), sessions: sessionsOn(28), totalMinutes: 840 })
  };
  const ids = Object.fromEntries(Object.entries(profiles).map(([k, c]) => [k, buildProfile(c).archetype.id]));
  assert.equal(new Set(Object.values(ids)).size, 5, JSON.stringify(ids));
});

test("aucune valeur absurde : pas de NaN ni d'undefined dans les textes", () => {
  const books = Array.from({ length: 5 }, () => book({ started_at: null, finished_at: null, rating_global: null, author: "Auteur inconnu" }));
  const p = buildProfile(base({ books, sessions: sessionsOn(4), totalMinutes: 400, speedPph: 0 }));
  const text = JSON.stringify([p.archetype, p.traits, p.portrait, p.nextStep]);
  assert.ok(!/NaN|undefined|null|Infinity/.test(text), text);
});

test("mots-clés récurrents : élimine élisions (j'ai, c'est, l'univers), stopwords et regroupe pluriels/accents", () => {
  const texts = [
    "J'ai adoré l'univers et l'ambiance ! C'est vraiment un livre plein d'émotion et de magie.",
    "C’est rare que j’ai autant d’émotions : la magie, l'univers et les dragons m'ont transportée.",
    "Un dragon magnifique, une ambiance sombre, et j'ai trouvé que c'était très fluide."
  ];
  const kw = extractTopKeywords(texts);
  const byWord = Object.fromEntries(kw.map((k) => [k.word, k.count]));

  for (const forbidden of ["j'ai", "c'est", "c'était", "vraiment", "adoré", "trouvé", "livre", "plein", "autant"]) {
    assert.equal(byWord[forbidden], undefined, `mot parasite présent : ${forbidden}`);
  }
  assert.equal(byWord["univers"], 2, "l'univers doit être normalisé en univers");
  assert.equal(byWord["ambiance"], 2, "l'ambiance et ambiance doivent fusionner");
  assert.equal(byWord["magie"], 2);
  assert.equal(byWord["émotion"], 2, "d'émotion et d'émotions doivent fusionner en émotion");
  assert.equal(byWord["dragon"], 2, "dragon et dragons doivent fusionner en dragon");
});

test("fenêtre adaptative : 30 jours roulants dès 3 livres et 3 h, élargissement auto sinon", () => {
  const now = new Date("2026-12-06T12:00:00");
  // Cas 1 : 4 livres finis dans les 30 derniers jours + 4 h de lecture -> fenêtre 30 j
  const recentBooks = [
    book({ finished_at: "2026-11-15", series_name: "S1" }),
    book({ finished_at: "2026-11-22", series_name: "S2" }),
    book({ finished_at: "2026-11-29", series_name: "S3" }),
    book({ finished_at: "2026-12-03", series_name: "S4" })
  ];
  const recentSessions = recentBooks.map((b, i) => ({
    book_id: b.id, start_time: new Date(now.getTime() - (i + 1) * 3 * 86400000).toISOString(),
    duration_minutes: 65, pages_read: 40, is_focused: true
  }));
  const p30 = buildAdaptiveProfile({ books: recentBooks, sessions: recentSessions, now });
  assert.equal(p30.ready, true);
  assert.equal(p30.window.days, 30);
  assert.equal(p30.window.label, "30 derniers jours");

  // Cas 2 : 1 livre par mois sur 3 mois -> s'élargit automatiquement à 90 j (3 derniers mois)
  const slowBooks = [
    book({ finished_at: "2026-09-25" }),
    book({ finished_at: "2026-10-25" }),
    book({ finished_at: "2026-11-25" })
  ];
  const slowSessions = [
    { book_id: slowBooks[0].id, start_time: "2026-09-24T21:00:00", duration_minutes: 90, pages_read: 45, is_focused: true },
    { book_id: slowBooks[1].id, start_time: "2026-10-24T21:00:00", duration_minutes: 90, pages_read: 45, is_focused: true },
    { book_id: slowBooks[2].id, start_time: "2026-11-24T21:00:00", duration_minutes: 90, pages_read: 45, is_focused: true }
  ];
  const p90 = buildAdaptiveProfile({ books: slowBooks, sessions: slowSessions, now });
  assert.equal(p90.ready, true);
  assert.equal(p90.window.days, 90);
  assert.equal(p90.window.label, "3 derniers mois");

  // Cas 3 : gros lecteur (6 livres notés >= 4.5 en 30 j) -> bonus d'archétypes plus fins débloqué sur 30 j
  const heavyBooks = Array.from({ length: 6 }, (_, i) => book({
    finished_at: `2026-11-${String(12 + i * 3).padStart(2, "0")}`,
    rating_global: 4.8,
    genres: [["Fantasy", "Romance", "Historique", "Thriller / Polar", "Science-Fiction", "Non-Fiction & Essais"][i]]
  }));
  const heavySessions = heavyBooks.map((b, i) => ({
    book_id: b.id, start_time: `2026-11-${String(12 + i * 3).padStart(2, "0")}T19:00:00`,
    duration_minutes: 45, pages_read: 30, is_focused: true
  }));
  const pHeavy = buildAdaptiveProfile({ books: heavyBooks, sessions: heavySessions, now });
  assert.equal(pHeavy.window.days, 30);
  const heavyIds = [pHeavy.archetype.id, ...pHeavy.traits.map((t) => t.id)];
  assert.ok(heavyIds.includes("enthusiast") || heavyIds.includes("explorer"), `bonus gros lecteur attendu : ${heavyIds}`);
});

test("frise d'évolution : suit le changement de profil d'un mois à l'autre et reste figée sur les mois passés", () => {
  const now = new Date("2026-12-06T12:00:00");
  // Octobre : lectures de sagas en journée (8 livres + sessions matin/midi)
  const octBooks = Array.from({ length: 5 }, (_, i) => book({
    finished_at: `2026-10-${String(5 + i * 5).padStart(2, "0")}`,
    series_name: "Grande Saga", genres: ["Fantasy"]
  }));
  const octSessions = octBooks.map((b, i) => ({
    book_id: b.id, start_time: `2026-10-${String(5 + i * 5).padStart(2, "0")}T13:00:00`,
    duration_minutes: 60, pages_read: 35, is_focused: true
  }));
  // Novembre : changement d'habitudes -> lectures nocturnes (23h) hors saga
  const novBooks = Array.from({ length: 4 }, (_, i) => book({
    finished_at: `2026-11-${String(10 + i * 5).padStart(2, "0")}`,
    series_name: "", genres: [["Romance", "Historique", "Thriller / Polar", "Science-Fiction"][i]]
  }));
  const novSessions = novBooks.map((b, i) => ({
    book_id: b.id, start_time: `2026-11-${String(10 + i * 5).padStart(2, "0")}T23:30:00`,
    duration_minutes: 90, pages_read: 50, is_focused: true
  }));

  const books = [...octBooks, ...novBooks];
  const sessions = [...octSessions, ...novSessions];
  const timeline = buildTimeline({ books, sessions, now }, { maxMonths: 4 });

  // Les mois sans activité avant octobre ne doivent pas apparaître
  assert.deepEqual(timeline.map((p) => p.key), ["2026-10", "2026-11", "now"]);
  assert.equal(timeline[0].archetype.id, "sagas");
  assert.equal(timeline[1].archetype.id, "night");
  assert.equal(timeline[2].isCurrent, true);

  // Vérifie que le profil récent détecte la différence avec le profil global si elle existe
  const current = buildAdaptiveProfile({ books, sessions, now });
  assert.equal(current.window.days, 30);
  assert.equal(current.archetype.id, "night");
});
