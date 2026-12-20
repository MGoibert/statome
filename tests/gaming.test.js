import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/shared/gaming.js";

const G = globalThis.STATOME_GAMING;

test("niveaux : progression régulière et titres", () => {
  const l1 = G.levelFromStats({});
  assert.deepEqual([l1.level, l1.xp, l1.title], [1, 0, "Lecteur novice"]);
  let prev = 0;
  for (const minutes of [50, 200, 600, 1500, 4000, 12000]) {
    const l = G.levelFromStats({ minutes });
    assert.ok(l.level >= prev, `niveau décroissant à ${minutes} min`);
    assert.ok(l.pct >= 0 && l.pct <= 100 && l.into >= 0 && l.into < l.needed);
    prev = l.level;
  }
  const big = G.levelFromStats({ minutes: 12000, finishedBooks: 60, activeDays: 300 });
  assert.ok(big.level >= 10, `niveau ${big.level}`);
  assert.notEqual(big.title, "Lecteur novice");
  assert.equal(G.levelFromStats({ minutes: 30, finishedBooks: 1, ratedBooks: 1, activeDays: 2 }).xp, 115);
});

test("série Flamme (jours) et série Cosy (semaines) : paliers, prochain palier, progression", () => {
  const f = G.streakTier("daily", 0);
  assert.equal(f.name, "Éteinte");
  assert.equal(G.streakTier("daily", 1).name, "Étincelle");
  const flame = G.streakTier("daily", 5);
  assert.equal(flame.name, "Flamme");
  assert.equal(flame.next.name, "Brasier");
  assert.equal(flame.remaining, 2);
  assert.equal(flame.pct, 50);
  assert.equal(G.streakTier("daily", 400).name, "Supernova");
  assert.equal(G.streakTier("daily", 400).next, null);
  assert.equal(G.streakTier("weekly", 0).name, "Croissant de lune");
  assert.equal(G.streakTier("weekly", 1).emoji, "⭐");
  assert.equal(G.streakTier("weekly", 3).name, "Étoile brillante");
  assert.equal(G.streakTier("weekly", 3).next.name, "Étoile filante");
  assert.equal(G.streakTier("weekly", 8).emoji, "🌕");
  assert.equal(G.MODE_LABELS.weekly.emoji, "🌙");
  assert.deepEqual([G.MODE_LABELS.daily.name, G.MODE_LABELS.weekly.name], ["Flamme", "Cosy"]);
});

test("succès : déblocage selon les vraies données", () => {
  const day = (d, h, min, pages) => ({ start_time: new Date(`2026-11-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00`).toISOString(), duration_minutes: min, pages_read: pages });
  const books = [
    { status: "Terminé", genres: ["Fantasy"], author_country: "France", rating_global: 4, page_count: 850, format: "Broché" },
    { status: "Terminé", genres: ["Romance"], author_country: "Suisse", page_count: 200, format: "Broché" },
    { status: "Bibliothèque", genres: ["Fantasy"], page_count: 300 }
  ];
  const sessions = [day(1, 23, 150, 120), day(2, 6, 30, 20)];
  const a = Object.fromEntries(G.achievements({ books, sessions, bestStreak: 2, speedPph: 70, notesCount: 3 }).map((x) => [x.id, x]));
  assert.equal(a.first_session.unlocked, true);
  assert.equal(a.first_book.unlocked, true);
  assert.equal(a.books_5.unlocked, false);
  assert.equal(a.books_5.value, 2);
  assert.equal(a.marathon.unlocked, true);
  assert.equal(a.night_owl.unlocked, true);
  assert.equal(a.early_bird.unlocked, true);
  assert.equal(a.page_day.unlocked, true);
  assert.equal(a.pave.unlocked, true);
  assert.equal(a.streak_3.unlocked, false);
  assert.equal(a.streak_3.value, 2);
  assert.equal(a.speed.unlocked, true);
  assert.equal(a.scribe.value, 3);
  assert.equal(a.globe.value, 2);
  assert.ok(G.achievements({ books: [], sessions: [] }).every((x) => !x.unlocked), "rien n'est débloqué sans données");
  assert.ok(G.achievements({ sessions }).length >= 20);
  // Sans aucune session chronométrée : les succès de durée sont masqués ; ceux d'horaire restent (heure réelle de début)
  const ids = G.achievements({}).map((x) => x.id);
  for (const id of ["marathon", "hours_10", "hours_50", "hours_100", "speed"]) assert.ok(!ids.includes(id), id);
  assert.ok(ids.includes("first_session") && ids.includes("streak_3") && ids.includes("night_owl"));
  // Une lecture sans chrono à 23 h débloque « Chouette de nuit » ; une lecture « Hier, sans heure » (rangée à midi), non
  const owl = (s) => G.achievements({ sessions: [s] }).find((x) => x.id === "night_owl").unlocked;
  assert.equal(owl({ start_time: new Date("2026-11-03T23:30:00").toISOString(), duration_minutes: 0 }), true);
  assert.equal(owl({ start_time: new Date("2026-11-03T12:00:00").toISOString(), duration_minutes: 0, time_unknown: true }), false);
});

test("quêtes du mois : 3 quêtes stables, progression réelle, nouveau tirage le mois suivant", () => {
  const now = new Date("2026-11-20T12:00:00");
  const sessions = [1, 2, 3].map((d) => ({ start_time: new Date(`2026-11-0${d}T21:00:00`).toISOString(), duration_minutes: 90, pages_read: 100 }));
  const books = [
    { status: "Terminé", finished_at: "2026-11-05", genres: ["Polar"], author_country: "Japon", pal_month: "2026-11" },
    { status: "Terminé", finished_at: "2026-09-05", genres: ["Fantasy"], author_country: "France" }
  ];
  const a = G.monthlyQuests({ books, sessions }, now);
  const b = G.monthlyQuests({ books, sessions }, now);
  assert.equal(a.quests.length, 3);
  assert.deepEqual(a.quests.map((q) => q.id), b.quests.map((q) => q.id));
  for (const q of a.quests) assert.ok(q.pct >= 0 && q.pct <= 100 && q.value <= q.target);
  assert.equal(a.daysLeft, 10);
  const next = G.monthlyQuests({ books, sessions }, new Date("2026-12-02T12:00:00"));
  assert.notDeepEqual(a.quests.map((q) => q.id), next.quests.map((q) => q.id));
  assert.equal(next.quests.filter((q) => q.done).length <= 3, true);
});

test("XP des quêtes : comptée dans le niveau, mois passés compris", () => {
  const sessions = [];
  for (let d = 1; d <= 28; d++) sessions.push({ start_time: new Date(2026, 9, d, 21).toISOString(), duration_minutes: 60, pages_read: 40 });
  const books = [{ status: "Terminé", finished_at: "2026-10-10", genres: ["Polar"], author_country: "Japon" }, { status: "Terminé", finished_at: "2026-10-20", genres: ["Fantasy"] }];
  const now = new Date("2026-12-02T12:00:00");
  const october = G.monthlyQuests({ books, sessions }, new Date(2026, 9, 15));
  assert.ok(october.xp > 0, "des quêtes d'octobre sont accomplies");
  const total = G.questXpTotal({ books, sessions }, now);
  assert.ok(total >= october.xp);
  const without = G.levelFromStats({ minutes: 1680, activeDays: 28, finishedBooks: 2 });
  const withQ = G.levelFromStats({ minutes: 1680, activeDays: 28, finishedBooks: 2, questXp: total });
  assert.equal(withQ.xp - without.xp, total);
  assert.equal(G.questXpTotal({ books: [], sessions: [] }, now), 0);
});

test("XP des quêtes : même résultat que le calcul mois par mois, et rapide sur 15 ans d'historique", () => {
  // référence : l'ancien calcul (un passage complet sur les données pour chaque mois)
  const reference = (ctx, now) => {
    const dates = [...ctx.sessions.map((s) => new Date(s.start_time)), ...ctx.books.filter((b) => b.status === "Terminé" && b.finished_at).map((b) => new Date(b.finished_at))].filter((d) => !isNaN(d.getTime()) && d <= now);
    if (dates.length === 0) return 0;
    const first = new Date(Math.min(...dates.map((d) => d.getTime())));
    let total = 0;
    for (let y = first.getFullYear(), m = first.getMonth(); y < now.getFullYear() || (y === now.getFullYear() && m <= now.getMonth()); m++) {
      if (m > 11) { m = 0; y++; if (y > now.getFullYear()) break; }
      total += G.monthlyQuests(ctx, y === now.getFullYear() && m === now.getMonth() ? now : new Date(y, m, 15)).xp;
    }
    return total;
  };
  let seed = 42;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const now = new Date("2026-12-02T12:00:00");
  const genres = ["Fantasy", "Polar", "Romance", "SF", "Manga / BD & Graphique"];
  const countries = ["France", "Japon", "États-Unis", "Royaume-Uni", ""];
  const make = (years, nSessions, nBooks) => {
    const from = now.getTime() - years * 365 * 864e5;
    const at = () => new Date(from + rnd() * (now.getTime() - from));
    return {
      sessions: Array.from({ length: nSessions }, () => ({ start_time: at().toISOString(), duration_minutes: 10 + Math.floor(rnd() * 120), pages_read: Math.floor(rnd() * 80) })),
      books: Array.from({ length: nBooks }, () => ({ status: rnd() < 0.9 ? "Terminé" : "En cours", finished_at: at().toISOString().slice(0, 10), genres: [genres[Math.floor(rnd() * 5)]], author_country: countries[Math.floor(rnd() * 5)], pal_month: rnd() < 0.2 ? "2026-01" : null }))
    };
  };
  for (const [years, ns, nb] of [[1, 120, 20], [3, 400, 60], [8, 900, 200]]) {
    const ctx = make(years, ns, nb);
    assert.equal(G.questXpTotal(ctx, now), reference(ctx, now), `${years} an(s)`);
  }
  const big = make(15, 5000, 1500);
  const t0 = performance.now();
  const total = G.questXpTotal(big, now);
  const ms = performance.now() - t0;
  assert.equal(total, reference(big, now), "15 ans : même total");
  assert.ok(ms < 100, `15 ans d'historique : ${Math.round(ms)} ms (avant : ~500 ms)`);
});
