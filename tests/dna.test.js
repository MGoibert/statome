import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/shared/series.js";
import "../public/shared/dna.js";

const { buildProfile } = globalThis.STATOME_DNA;
const NOW = new Date("2026-11-30T12:00:00");

let n = 0;
const book = (o = {}) => ({
  id: ++n, status: "Terminé", genres: ["Fantasy"], format: "Broché", page_count: 400, author: `Auteur ${n}`,
  series_name: "", rating_global: 4, started_at: "2026-10-01", finished_at: "2026-10-10", ...o
});
const slots = (id, pct) => [{ id, label: id === "night" ? "Nocturne (22h–5h)" : "Soirée (18h–22h)", pct }];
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
