import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/shared/series.js";
import "../public/shared/wrapup.js";

const { compute } = globalThis.STATOME_WRAPUP;
const NOW = new Date("2026-11-30T12:00:00");
let id = 0;
const book = (o) => ({ id: ++id, status: "Terminé", genres: ["Fantasy"], format: "Broché", page_count: 400, author: "Auteur", started_at: "2026-11-01", ...o });
const sess = (day, hour, min, pages, o = {}) => ({ book_id: 1, start_time: new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).toISOString(), duration_minutes: min, pages_read: pages, is_focused: true, ...o });

const books = [
  book({ id: 1, title: "A", finished_at: "2026-11-05", rating_global: 5, genres: ["Fantasy"], fantasy_subgenres: ["Dark Fantasy"], author: "Rothfuss", author_country: "États-Unis", page_count: 850 }),
  book({ id: 2, title: "B", finished_at: "2026-11-20", rating_global: 4, genres: ["Romance"], author: "Hugo", author_country: "France", page_count: 250 }),
  book({ id: 3, title: "C", finished_at: "2026-11-25", rating_global: null, genres: ["Fantasy"], author: "Rothfuss", author_country: "États-Unis", format: "Livre Audio", page_count: 300, started_at: "2026-11-22" }),
  book({ id: 4, title: "Octobre", finished_at: "2026-10-12", rating_global: 3, genres: ["Romance"] }),
  book({ id: 5, title: "Hors période", finished_at: "2025-03-01" }),
  book({ id: 6, title: "Abandonné", status: "DNF" })
];
const sessions = [
  sess("2026-11-02", 21, 40, 30), sess("2026-11-03", 22, 60, 50), sess("2026-11-04", 23, 30, 20), // série de 3 jours
  sess("2026-11-10", 8, 20, 15),
  sess("2026-11-20", 19, 90, 100, { is_focused: false }),
  sess("2026-10-15", 20, 100, 80) // période précédente
];

test("bilan du mois : chiffres, comparaison avec le mois précédent, records", () => {
  const w = compute({ books, sessions, mode: "month", now: NOW, goals: { annual_books: 24 } });
  assert.equal(w.label, "Novembre 2026");
  assert.equal(w.prevLabel, "octobre");
  assert.equal(w.count, 3);
  assert.equal(w.prevCount, 1);
  assert.equal(w.deltaBooks, 2);
  assert.equal(w.pages, 1400); // pages des trois livres terminés, supérieures aux 215 pages chronométrées
  assert.equal(w.prevPages, 400);
  assert.equal(w.chrono, false, "un seul des trois livres terminés a une session");
  assert.equal(w.minutes, 240);
  assert.equal(w.hours, 4);
  assert.equal(w.avgRating, 4.5);
  assert.equal(w.favorite.title, "A");
  assert.deepEqual(w.podium.map((b) => b.title), ["A", "B", "C"]);
  assert.equal(w.activeDays, 5);
  assert.equal(w.bestStreak, 3);
  assert.equal(w.bestDay.date, "2026-11-20");
  assert.equal(w.longest.duration_minutes, 90);
  assert.equal(w.sessionCount, 5);
  assert.equal(w.avgSessionMin, 48);
  assert.equal(w.focusPct, 63);
  assert.equal(w.peakSlot.label, "Soirée");
});

test("bilan : genres, auteurs, pays, formats, tailles, records de lecture", () => {
  const w = compute({ books, sessions, mode: "month", now: NOW, goals: { annual_books: 24 } });
  assert.deepEqual(w.genres.map((g) => [g.name, g.count, g.pct]), [["Fantasy", 2, 67], ["Romance", 1, 33]]);
  assert.equal(w.genreCount, 2);
  assert.deepEqual(w.topAuthors, [{ name: "Rothfuss", count: 2, tomes: 0 }, { name: "Hugo", count: 1, tomes: 0 }]);
  assert.deepEqual(w.countries.sort(), ["France", "États-Unis"]);
  assert.deepEqual(w.formats, { paper: 2, ebook: 0, audio: 1, graphic: 0 });
  assert.deepEqual(w.sizes, { court: 1, moyen: 1, long: 0, pave: 1 });
  assert.equal(w.biggest.title, "A");
  assert.equal(w.subgenres[0].name, "Dark Fantasy");
  assert.equal(w.fastest.title, "C");
  assert.equal(w.fastest.days, 4);
  assert.equal(w.goal.done, 4); // A, B, C et « Octobre » : tous finis en 2026
  assert.equal(w.goal.pct, 17);
});

test("bilan de l'année et cas limites (janvier, aucune donnée)", () => {
  const y = compute({ books, sessions, mode: "year", now: NOW, goals: {} });
  assert.equal(y.label, "2026");
  assert.equal(y.count, 4);
  assert.equal(y.prevCount, 1);
  assert.equal(y.months.length, 12);
  assert.equal(y.months[10].books, 3);
  assert.equal(y.bestMonth.label, "Nov");
  const jan = compute({ books, sessions, mode: "month", now: new Date("2026-01-15T12:00:00") });
  assert.equal(jan.prevLabel, "décembre");
  const empty = compute({ books: [], sessions: [], mode: "month", now: NOW });
  assert.equal(empty.hasData, false);
  assert.equal(empty.avgRating, null);
  assert.equal(empty.favorite, null);
  assert.ok(!/NaN|undefined/.test(JSON.stringify(empty)));
});

test("bilans : un livre importé « Terminé » sans date ni session n'est attribué à aucune période", async () => {
  const W = globalThis.STATOME_WRAPUP;
  const books = [
    { id: 1, title: "Importé", status: "Terminé", finished_at: null, created_at: "2026-11-30T10:00:00Z", page_count: 300, genres: ["Fantasy"] },
    { id: 2, title: "Daté", status: "Terminé", finished_at: "2026-11-12", page_count: 200, genres: ["Fantasy"] }
  ];
  const nov = W.compute({ books, sessions: [], mode: "month", now: new Date("2026-11-20T12:00:00") });
  assert.deepEqual(nov.books.map((b) => b.title), ["Daté"]);
  const dec = W.compute({ books, sessions: [], mode: "month", now: new Date("2026-12-02T12:00:00") });
  assert.equal(dec.books.length, 0, "la date d'ajout ne sert jamais de date de fin");
});

test("bilan d'une période passée : tous ses jours comptent (pas « 26 jours lus sur 15 »)", () => {
  const { referenceDate } = globalThis.STATOME_WRAPUP;
  const today = new Date("2026-12-04T10:00:00");
  const prev = compute({ books, sessions, mode: "month", now: referenceDate("month", 1, today) });
  assert.equal(prev.prefix, "2026-11");
  assert.equal(prev.elapsedDays, 30);
  assert.ok(prev.activeDays <= prev.elapsedDays);
  assert.equal(compute({ books, sessions, mode: "year", now: referenceDate("year", 1, today) }).elapsedDays, 365);
  assert.equal(compute({ books, sessions, mode: "month", now: referenceDate("month", 0, today) }).elapsedDays, 4, "mois en cours : jours écoulés");
  assert.equal(referenceDate("month", 1, new Date("2027-01-10T10:00:00")).getMonth(), 11, "janvier → décembre de l'année d'avant");
});

test("bilan d'une bibliothèque importée : pages justes avec une seule session, et mode « sans chrono »", () => {
  const imported = Array.from({ length: 40 }, (_, i) => book({ id: 100 + i, title: `Importé ${i}`, finished_at: "2026-05-10", page_count: 300 }));
  const one = [sess("2026-11-02", 21, 30, 30, { book_id: 100 })];
  const w = compute({ books: imported, sessions: one, mode: "year", now: NOW });
  assert.equal(w.count, 40);
  assert.equal(w.pages, 12000, "pas « 40 livres, 30 pages »");
  assert.equal(w.chrono, false);
  // La moitié des livres chronométrés suffit ; sans aucun livre terminé, les sessions racontent la période
  const half = compute({ books: imported.slice(0, 2), sessions: [sess("2026-05-09", 21, 30, 30, { book_id: 100 })], mode: "year", now: NOW });
  assert.equal(half.chrono, true);
  assert.equal(compute({ books: [], sessions: one, mode: "year", now: NOW }).chrono, true);
  assert.equal(compute({ books: imported, sessions: [], mode: "year", now: NOW }).chrono, false);
});
