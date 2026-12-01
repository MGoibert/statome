import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

test("chrono : pause puis validation 9 h plus tard → début et fin réels, durée = temps de lecture", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => window.switchTab("reading"));
  await wait(400);
  const info = await page.evaluate(async () => {
    const book = window.state.books.find((b) => b.status === "En cours");
    const now = Date.now();
    // Démarré il y a 10 h, mis en pause 30 min plus tard, jamais validé
    window.state.selectedBookId = book.id;
    window.startTimer(book.id);
    window.state.timer.sessionStartMs = now - 10 * 3600000;
    window.state.timer.startTimeMs = now - 10 * 3600000;
    window.pauseTimer(book.id);
    // pauseTimer a utilisé « maintenant » : on simule les valeurs réelles d'il y a 10 h
    window.state.timer.accumulatedSec = 1800;
    window.state.timer.lastEndMs = now - 9.5 * 3600000;
    const before = window.state.sessions.length;
    await window.confirmTimerSession(book.id, Number(book.current_page || 0));
    // Après la resynchronisation, la liste est triée par date de début : on retrouve la session par son début réel
    const target = now - 10 * 3600000;
    const s = [...window.state.sessions].sort((a, b) => Math.abs(new Date(a.start_time) - target) - Math.abs(new Date(b.start_time) - target))[0];
    return { before, after: window.state.sessions.length, start: s.start_time, end: s.end_time, dur: s.duration_minutes, now };
  });
  assert.equal(info.after, info.before + 1);
  assert.equal(Number(info.dur), 30, "30 minutes, pas 10 h");
  const start = new Date(info.start).getTime();
  const end = new Date(info.end).getTime();
  assert.ok(Math.abs(start - (info.now - 10 * 3600000)) < 5000, "début = premier démarrage");
  assert.ok(Math.abs(end - (info.now - 9.5 * 3600000)) < 5000, "fin = instant de la pause");
  assert.deepEqual(errors, []);
});

test("fin de lecture : la date proposée par défaut est celle de la dernière session", async () => {
  const { page } = ctx;
  const r = await page.evaluate(() => {
    const id = 424242;
    window.state.sessions.unshift({ id: "x1", book_id: id, start_time: "2026-11-20T21:00:00.000Z", duration_minutes: 20 });
    window.state.sessions.unshift({ id: "x2", book_id: id, start_time: "2026-11-25T10:00:00.000Z", duration_minutes: 20 });
    return { withSessions: window.defaultFinishDate(id), none: window.defaultFinishDate(999999), today: new Date().toLocaleDateString("en-CA") };
  });
  assert.equal(r.withSessions, "2026-11-25");
  assert.equal(r.none, r.today);
});
