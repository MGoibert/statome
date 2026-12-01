import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

test("progression affichée : heures pour un livre audio, tome en cours pour une série manga", async () => {
  const { page } = ctx;
  const r = await page.evaluate(() => ({
    audio: window.bookProgress({ format: "Livre Audio", audio_duration_minutes: 600, audio_current_minutes: 90, page_count: 400, current_page: 60 }),
    manga: window.bookProgress({ format: "Série Manga / BD / Comics", page_count: 192, magazine_issues: [
      { id: 1, number: "1", status: "Terminé", page_count: 192, current_page: 192 },
      { id: 2, number: "2", status: "En cours", page_count: 200, current_page: 50 }
    ] }),
    paper: window.bookProgress({ format: "Broché", page_count: 300, current_page: 150 })
  }));
  assert.equal(r.audio.label, "1h 30 / 10h 00");
  assert.equal(r.audio.pct, 15);
  assert.equal(r.manga.label, "T.2 · 50 / 200 p.");
  assert.equal(r.manga.pct, 25);
  assert.deepEqual(r.paper, { pct: 50, label: "150 / 300 p." });
});

test("session manuelle sur une série manga : rattachée au tome en cours", async () => {
  const { page, errors } = ctx;
  const r = await page.evaluate(async () => {
    const add = await window.apiCall("add_book", {
      title: "Manga Test Progression", author: "Mangaka", format: "Série Manga / BD / Comics", page_count: 180, status: "En cours",
      magazine_issues: [{ id: "t1", number: "1", status: "En cours", page_count: 180, current_page: 20 }, { id: "t2", number: "2", status: "À lire", page_count: 180, current_page: 0 }]
    });
    await window.syncFromServer(false);
    const book = window.state.books.find((b) => b.id === add.id);
    window.openManualSessionModal(book.id);
    document.getElementById("m-sess-start").value = "20";
    document.getElementById("m-sess-end").value = "60";
    document.getElementById("m-sess-dur").value = "25";
    await window.saveManualSession(book.id);
    await window.syncFromServer(false);
    const b2 = window.state.books.find((b) => b.id === add.id);
    const s = window.state.sessions.find((x) => Number(x.book_id) === add.id);
    const tome1 = b2.magazine_issues.find((i) => String(i.number) === "1");
    await window.apiCall("delete_book", { book_id: add.id });
    await window.syncFromServer(false);
    return { volumeKey: s && s.volume_key, tomePage: tome1 && tome1.current_page };
  });
  assert.ok(r.volumeKey, "session rattachée à un tome");
  assert.equal(Number(r.tomePage), 60);
  assert.deepEqual(errors, []);
});
