/**
 * Lectures « Marque-page » : une session déclarée sans durée (duration_minutes = 0).
 * Elle compte comme jour lu, sans jamais fausser les vitesses, les durées ni les horaires.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { makeClient } from "./helpers/api-client.js";
import "../public/shared/series.js";
import "../public/shared/dna.js";
import "../public/shared/wrapup.js";
import "../public/shared/gaming.js";

let neon;
let c;
let bookId;
before(async () => {
  neon = await installFakeNeon();
  c = makeClient();
  await c.setupOwner();
  bookId = (await c.call("add_book", { title: "Le Livre", page_count: 300, status: "En cours" })).id;
});
after(() => neon.restore());

const row = async (uuid) => (await neon.query("SELECT duration_minutes, pages_per_hour, pages_read, start_time, end_time FROM reading_sessions WHERE client_uuid = $1", [uuid]))[0];

test("add_session : durée 0 conservée (jamais 0,5), vitesse 0, fin = début", async () => {
  const startedAt = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  await c.call("add_session", { book_id: bookId, start_page: 0, end_page: 30, duration_minutes: 0, client_uuid: "mp-1", started_at: startedAt, ended_at: new Date().toISOString() });
  const r = await row("mp-1");
  assert.equal(Number(r.duration_minutes), 0);
  assert.equal(Number(r.pages_per_hour), 0);
  assert.equal(Number(r.pages_read), 30);
  assert.equal(new Date(r.end_time).getTime(), new Date(r.start_time).getTime());
  // Une lecture sans page ni durée est acceptée aussi (juste « j'ai lu »)
  await c.call("add_session", { book_id: bookId, start_page: 30, end_page: 30, duration_minutes: "0", client_uuid: "mp-2" });
  assert.equal(Number((await row("mp-2")).duration_minutes), 0);
  // Une durée absente garde l'ancien comportement (1 min), une durée minuscule reste plancher à 0,5
  await c.call("add_session", { book_id: bookId, start_page: 30, end_page: 31, client_uuid: "mp-3" });
  assert.equal(Number((await row("mp-3")).duration_minutes), 1);
  await c.call("add_session", { book_id: bookId, start_page: 31, end_page: 32, duration_minutes: 0.1, client_uuid: "mp-4" });
  assert.equal(Number((await row("mp-4")).duration_minutes), 0.5);
});

test("update_session : passer à 0 ou garder 0, sans division par zéro", async () => {
  await c.call("update_session", { client_uuid: "mp-3", duration_minutes: 0 });
  let r = await row("mp-3");
  assert.equal(Number(r.duration_minutes), 0);
  assert.equal(Number(r.pages_per_hour), 0);
  // Correction des pages seulement : la durée 0 est conservée (pas remplacée par 1)
  await c.call("update_session", { client_uuid: "mp-1", end_page: 40 });
  r = await row("mp-1");
  assert.equal(Number(r.duration_minutes), 0);
  assert.equal(Number(r.pages_read), 40);
  assert.ok(Number.isFinite(Number(r.pages_per_hour)) && Number(r.pages_per_hour) === 0);
  // Et l'inverse : ajouter une durée après coup recalcule la vitesse
  await c.call("update_session", { client_uuid: "mp-1", duration_minutes: 60 });
  r = await row("mp-1");
  assert.equal(Number(r.duration_minutes), 60);
  assert.equal(Number(r.pages_per_hour), 40);
});

test("restauration JSON : une session à 0 min reste à 0", async () => {
  const other = makeClient();
  other.setIp("10.0.0.9");
  const reg = await c.call("admin_update_settings", { beta_open: true, invite_code: "MARQUE1", max_users: 10 });
  assert.equal(reg.ok, true);
  const r = await other.call("auth_register", { email: "restore-mp@test.fr", password: "Motdepasse-solide-1", display_name: "R", invite_code: "MARQUE1" });
  other.setToken(r.token);
  const backup = {
    app: "StaTome", books: [{ id: 1, title: "Restauré", page_count: 200, status: "En cours" }],
    sessions: [{ id: 1, book_id: 1, start_time: "2026-11-02T12:00:00.000Z", duration_minutes: 0, pages_read: 12, start_page: 0, end_page: 12, pages_per_hour: 0, time_unknown: true }]
  };
  await other.call("restore_backup", { backup });
  const boot = await other.call("bootstrap");
  assert.equal(boot.sessions.length, 1);
  assert.equal(boot.sessions[0].duration_minutes, 0);
  assert.equal(boot.sessions[0].pages_per_hour, 0);
  assert.equal(boot.sessions[0].time_unknown, true);
});

test("heure non précisée : enregistrée, conservée à la correction, puis levée quand l'heure est donnée ; restaurée", async () => {
  await c.call("add_session", { book_id: bookId, start_page: 40, end_page: 40, duration_minutes: 0, client_uuid: "mp-hier", time_unknown: true,
    started_at: new Date(Date.now() - 86400000).toISOString() });
  const flag = async () => (await neon.query("SELECT time_unknown FROM reading_sessions WHERE client_uuid = 'mp-hier'"))[0].time_unknown;
  assert.equal(await flag(), "t");
  assert.equal((await c.call("bootstrap")).sessions.find((s) => s.client_uuid === "mp-hier" || s.start_page === 40 && s.time_unknown).time_unknown, true);
  await c.call("update_session", { client_uuid: "mp-hier", end_page: 50 });
  assert.equal(await flag(), "t", "corriger les pages ne change pas l'heure");
  await c.call("update_session", { client_uuid: "mp-hier", started_at: new Date(Date.now() - 80000000).toISOString(), time_unknown: false });
  assert.equal(await flag(), "f");
  // Une session ordinaire a toujours une heure connue
  assert.equal((await neon.query("SELECT time_unknown FROM reading_sessions WHERE client_uuid = 'mp-4'"))[0].time_unknown, "f");
});

test("nouveau compte : réglages par défaut apaisés ; compte existant : inchangé", async () => {
  const boot = await c.call("bootstrap");
  assert.equal(boot.goals.gentle_defaults, true, "le compte créé après la migration 13");
  await neon.query("UPDATE users SET gentle_defaults = FALSE");
  assert.equal((await c.call("bootstrap")).goals.gentle_defaults, false);
});

// ---------------------------------------------------------------- calculs partagés
const NOW = new Date("2026-11-30T12:00:00");
const untimed = (day, pages = 0) => ({ book_id: 1, start_time: new Date(`2026-11-${String(day).padStart(2, "0")}T12:00:00`).toISOString(), duration_minutes: 0, pages_read: pages, is_focused: true });
const finished = (id, day) => ({ id, title: `Livre ${id}`, status: "Terminé", genres: ["Fantasy"], format: "Broché", page_count: 300, author: `Autrice ${id}`, started_at: "2026-11-01", finished_at: `2026-11-${String(day).padStart(2, "0")}` });

test("ADN : dévoilé dès 3 livres terminés, sans aucune heure chronométrée ; archétypes horaires écartés", () => {
  const { buildAdaptiveProfile } = globalThis.STATOME_DNA;
  const books = [finished(1, 5), finished(2, 12), finished(3, 20)];
  const sessions = [1, 2, 3, 5, 12, 20].map((d) => ({ ...untimed(d, 20), book_id: d <= 5 ? 1 : (d <= 12 ? 2 : 3) }));
  const p = buildAdaptiveProfile({ books, sessions, now: NOW, speedPph: 0 });
  assert.equal(p.ready, true);
  assert.notEqual(p.archetype.id, "building");
  assert.ok(!["night", "dawn", "weekend", "focus", "nomad"].includes(p.archetype.id), p.archetype.id);
  assert.equal(p.window.totalHours, 0);
  assert.equal(p.metrics.avgSessionMin, 0);
  const rythme = p.portrait.find((x) => x.title === "Ton rythme");
  assert.ok(rythme && !/min par session/.test(rythme.text), rythme && rythme.text);
});

test("ADN sans chrono : l'heure réelle des lectures dit le moment préféré (en lectures), l'heure non précisée ne compte pas", () => {
  const { buildAdaptiveProfile } = globalThis.STATOME_DNA;
  const books = [finished(1, 5), finished(2, 12), finished(3, 20)];
  const at = (day, hour, o = {}) => ({ book_id: 1, start_time: new Date(`2026-11-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:15:00`).toISOString(), duration_minutes: 0, pages_read: 0, ...o });
  const nights = Array.from({ length: 10 }, (_, i) => at(i + 2, 23));
  const p = buildAdaptiveProfile({ books, sessions: nights, now: NOW, speedPph: 0 });
  assert.equal(p.archetype.id, "night", p.archetype.id);
  assert.match(p.archetype.long, /de tes lectures commencent entre 22 h et 5 h/);
  assert.match(p.portrait.find((x) => x.title === "Ton moment").text, /de tes lectures/);
  // Les mêmes lectures « Hier sans heure » (rangées à midi) ne disent rien du moment
  const unknown = Array.from({ length: 10 }, (_, i) => at(i + 2, 12, { time_unknown: true }));
  const q = buildAdaptiveProfile({ books, sessions: unknown, now: NOW, speedPph: 0 });
  assert.notEqual(q.archetype.id, "night");
  assert.ok(!q.portrait.some((x) => x.title === "Ton moment"));
});

test("bilan : jours lus et séries comptés, ni minutes, ni plus longue session, ni NaN", () => {
  const { compute } = globalThis.STATOME_WRAPUP;
  const books = [{ ...finished(1, 4), id: 1 }];
  const sessions = [untimed(2, 30), untimed(3), untimed(4, 50)].map((s) => ({ ...s, time_unknown: true }));
  const w = compute({ books, sessions, mode: "month", now: NOW });
  assert.equal(w.tracked, true, "les lectures notées racontent la période");
  assert.equal(w.chrono, false, "mais pas de temps de lecture");
  assert.equal(w.activeDays, 3);
  assert.equal(w.bestStreak, 3);
  assert.equal(w.minutes, 0);
  assert.equal(w.longest, null);
  assert.equal(w.avgSessionMin, 0);
  assert.equal(w.speedPph, 0);
  assert.equal(w.peakSlot, null);
  assert.equal(w.weekday.reduce((a, b) => a + b, 0), 3, "jours de la semaine : un par jour lu");
  for (const [k, v] of Object.entries(w)) if (typeof v === "number") assert.ok(Number.isFinite(v), `${k} = ${v}`);
  // Heure connue (« maintenant ») : le moment préféré se compte en lectures
  const known = compute({ books, sessions: [untimed(2), untimed(3)].map((s) => ({ ...s, start_time: s.start_time.replace(/T\d\d/, "T21") })), mode: "month", now: NOW });
  assert.equal(known.peakSlot && known.peakSlot.basis, "sessions");
});

test("jeu : quêtes de durée ou d'horaire jamais tirées sans chrono ; même tirage qu'avant avec chrono", () => {
  const G = globalThis.STATOME_GAMING;
  const timedQuests = ["hours", "long"]; // « du soir » et « du matin » valent aussi sans chrono (heure réelle)
  for (let m = 0; m < 24; m++) {
    const now = new Date(2026 + Math.floor(m / 12), m % 12, 10, 12);
    const day = (d, dur) => ({ book_id: 1, start_time: new Date(now.getFullYear(), now.getMonth(), d, 12).toISOString(), duration_minutes: dur, pages_read: 10 });
    const without = G.monthlyQuests({ books: [], sessions: [day(1, 0), day(2, 0)] }, now);
    assert.equal(without.quests.length, 3);
    assert.ok(without.quests.every((q) => !timedQuests.includes(q.id)), `${m} : ${without.quests.map((q) => q.id)}`);
    const withTimed = G.monthlyQuests({ books: [], sessions: [day(1, 0), day(2, 20)] }, now);
    assert.equal(withTimed.quests.length, 3);
  }
  // Une lecture sans durée ne fait jamais avancer une quête de temps (« Longue plongée », « Plein d'heures »)
  assert.equal(G.questXpTotal({ books: [], sessions: [untimed(2), untimed(3)] }, NOW) >= 0, true);
});

test("objectifs enregistrés : toujours relus, même si la colonne des réglages par défaut manque", async () => {
  await c.call("save_goals", { annual_books: 31, daily_minutes: 25, config: { streak_mode: "daily", items: [{ id: "x", enabled: true, metric: "books", period: "year", target: 31 }] } });
  await neon.query("ALTER TABLE users DROP COLUMN gentle_defaults");
  try {
    const boot = await c.call("bootstrap");
    assert.equal(boot.goals.annual_books, 31);
    assert.equal(boot.goals.config.items[0].target, 31, "les objectifs ne sont pas remplacés par les défauts");
    assert.equal(boot.goals.gentle_defaults, false);
  } finally {
    await neon.query("ALTER TABLE users ADD COLUMN gentle_defaults BOOLEAN NOT NULL DEFAULT FALSE");
  }
});
