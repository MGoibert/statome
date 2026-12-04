import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/shared/series.js";
import "../public/shared/wrapup.js";
import "../public/shared/dna.js";
import "../public/shared/gaming.js";

const S = globalThis.STATOME_SERIES;
const NOW = new Date("2026-11-30T12:00:00");

/** Tomes « dépliés » d'une série, comme le fait expandBooksForStats. */
function tomes(parentId, title, author, count, { ratings = [], seriesRating = null, month = "2026-11", genres = ["Manga / BD & Graphique"], sub = ["Manga (Shōnen)"] } = {}) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${parentId}_v_${i + 1}`, parent_book_id: parentId, parent_title: title, is_expanded_tome: true,
    title: `${title} — T.${i + 1}`, series_name: title, tome_number: String(i + 1),
    author, format: "Série Manga / BD / Comics", genres, fantasy_subgenres: sub, status: "Terminé",
    page_count: 192, finished_at: `${month}-${String(i + 1).padStart(2, "0")}`, started_at: "2026-11-01",
    rating_global: ratings[i] || null, series_rating: seriesRating, author_country: "Japon"
  }));
}
const novel = (id, o = {}) => ({ id, title: `Roman ${id}`, author: "Hugo", format: "Broché", genres: ["Fantasy"], status: "Terminé", page_count: 400, finished_at: "2026-11-10", started_at: "2026-11-01", rating_global: 4, author_country: "France", ...o });

test("collapse : 12 tomes = 1 série (titre de la série, note moyenne des tomes notés), les romans passent tels quels", () => {
  const books = [novel(1), ...tomes(7, "One Piece", "Oda", 12, { ratings: [5, 4, 3] })];
  const out = S.collapse(books);
  assert.equal(out.length, 2);
  const op = out.find((b) => b.is_series);
  assert.equal(op.title, "One Piece");
  assert.equal(op.id, 7);
  assert.equal(op.tome_count, 12);
  assert.equal(op.rating_global, 4, "moyenne de 5, 4 et 3");
  assert.equal(op.finished_at, "2026-11-12", "date du dernier tome");
  assert.equal(S.label(op), "One Piece · 12 tomes");
  assert.equal(S.tomeCount(books), 12);
});

test("collapse : la note de la série n'est utilisée qu'une fois, jamais recopiée sur chaque tome", () => {
  const out = S.collapse(tomes(7, "Berserk", "Miura", 30, { seriesRating: 4.5 }));
  assert.equal(out.length, 1);
  assert.equal(out[0].rating_global, 4.5);
  assert.equal(S.collapse(tomes(8, "Sans note", "X", 3))[0].rating_global, null);
});

test("collapse : un tome seul (one-shot) reste un livre, sans « 1 tomes »", () => {
  const out = S.collapse(tomes(9, "Akira One-shot", "Otomo", 1));
  assert.equal(out.length, 1);
  assert.equal(S.label(out[0]), "Akira One-shot");
});

test("bilan : les totaux comptent les tomes, les répartitions la série une fois", () => {
  const books = [novel(1), novel(2, { genres: ["Romance"], author: "Austen" }), ...tomes(7, "One Piece", "Oda", 12, { ratings: [5, 5, 5] })];
  const w = globalThis.STATOME_WRAPUP.compute({ books, sessions: [], mode: "month", now: NOW });
  assert.equal(w.count, 14, "14 livres lus (12 tomes + 2 romans)");
  assert.equal(w.tomeCount, 12);
  assert.equal(w.workCount, 3, "3 œuvres");
  const manga = w.genres.find((g) => g.name === "Manga / BD & Graphique");
  assert.equal(manga.count, 1, "le genre manga compte la série une fois, pas 12 fois");
  assert.equal(w.formats.graphic, 1);
  assert.equal(w.podium.filter((b) => /One Piece/.test(b.title)).length, 1, "la série n'occupe qu'une marche");
  assert.equal(w.books.length, 3, "une couverture par série");
  const oda = w.topAuthors.find((a) => a.name === "Oda");
  assert.deepEqual([oda.count, oda.tomes], [1, 12]);
  assert.equal(w.avgRating, Math.round(((5 + 4 + 4) / 3) * 100) / 100, "une note par série");
  assert.equal(w.sizes.court + w.sizes.moyen + w.sizes.long + w.sizes.pave, 2, "les tomes ne remplissent pas les tailles de romans");
});

test("objectif annuel des stories : tomes exclus si le réglage est désactivé", () => {
  const books = [novel(1), ...tomes(7, "One Piece", "Oda", 12)];
  const on = globalThis.STATOME_WRAPUP.compute({ books, sessions: [], mode: "year", now: NOW, goals: { annual_books: 24 } });
  const off = globalThis.STATOME_WRAPUP.compute({ books, sessions: [], mode: "year", now: NOW, goals: { annual_books: 24 }, countTomes: false });
  assert.equal(on.goal.done, 13);
  assert.equal(off.goal.done, 1);
});

test("ADN : la part de manga est celle du temps de lecture, pas du nombre de tomes", () => {
  const manga = tomes(7, "One Piece", "Oda", 20);
  const romans = [1, 2, 3].map((i) => novel(i));
  const sessions = [
    ...romans.map((b) => ({ book_id: b.id, start_time: "2026-11-05T20:00:00.000Z", duration_minutes: 600, pages_read: 300, is_focused: true })),
    { book_id: 7, start_time: "2026-11-06T20:00:00.000Z", duration_minutes: 300, pages_read: 3800, is_focused: false }
  ];
  const p = globalThis.STATOME_DNA.buildProfile({ books: [...romans, ...manga], sessions, totalMinutes: 2100, slots: [], peakTimeSlot: null, focusPct: 80, weekendPct: 30, speedPph: 40, now: NOW });
  // 300 min de manga sur 2 100 min = 14 %, alors que 20 tomes sur 23 lectures auraient donné 87 %
  assert.ok(p.metrics.share.graphic < 0.2, `part manga ${p.metrics.share.graphic}`);
  assert.ok(Math.abs(p.metrics.share.graphic - 300 / 2100) < 0.01);
});

test("tome proposé : celui en cours, sinon le premier non lu (même manquant), sinon le suivant", () => {
  const t = (number, status) => ({ id: `t${number}`, number: String(number), status });
  const read5 = [1, 2, 3, 4, 5].map((n) => t(n, "Terminé"));
  // Tomes 1 à 5 lus, 6 en cours, 7 absent, 8 à lire : on continue le 6, et c'est le 7 qu'il faut ajouter
  let p = S.tomePlan([...read5, t(6, "En cours"), t(8, "À lire")]);
  assert.deepEqual([p.next.kind, p.next.number, p.addNumber], ["continue", "6", "7"]);
  // 6 à lire (possédé) : on le commence
  p = S.tomePlan([...read5, t(6, "À lire"), t(8, "À lire")]);
  assert.deepEqual([p.next.kind, p.next.number], ["owned", "6"]);
  // 6 lu, 7 absent, 8 à lire : le prochain dans l'ordre est le 7, qu'il manque
  p = S.tomePlan([...read5, t(6, "Terminé"), t(8, "À lire")]);
  assert.deepEqual([p.next.kind, p.next.number, p.addNumber], ["new", "7", "7"]);
  // Tout lu sans trou : le suivant ; hors-séries ignorés ; collection commencée au tome 10 : pas de faux manquants
  p = S.tomePlan([...read5, { id: "hs", number: "9", is_hs: true, status: "À lire" }]);
  assert.deepEqual([p.next.number, p.addNumber], ["6", "6"]);
  p = S.tomePlan([t(10, "Terminé"), t(11, "À lire")]);
  assert.deepEqual([p.next.number, p.addNumber, p.gaps], ["11", "12", []]);
  assert.deepEqual([S.tomePlan([]).next.number, S.tomePlan([]).addNumber], ["1", "1"]);
});
