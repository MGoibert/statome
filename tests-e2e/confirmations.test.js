import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

const clickDialog = (page, which) => page.evaluate((w) => document.querySelector(`#ui-dialog [data-ui="${w}"]`).click(), which);

test("« Annuler la session » demande confirmation : Annuler garde le chrono, Confirmer le remet à zéro", async () => {
  const { page, errors } = ctx;
  await page.evaluate(() => {
    const b = window.state.books.find((x) => x.status === "En cours");
    window.state.timer = { bookId: b.id, isRunning: false, startTimeMs: null, accumulatedSec: 1200, sessionStartMs: Date.now() - 1800000, lastEndMs: Date.now() - 600000, isFocused: true };
    window.switchTab("reading");
  });
  page.evaluate(() => window.cancelTimerSession());
  await page.waitForSelector("#ui-dialog[open]");
  assert.match(await page.$eval("#ui-dialog", (d) => d.innerText), /20 min/);
  await clickDialog(page, "cancel");
  await wait(200);
  assert.equal(await page.evaluate(() => window.state.timer.accumulatedSec), 1200, "chrono conservé");
  page.evaluate(() => window.cancelTimerSession());
  await page.waitForSelector("#ui-dialog[open]");
  await clickDialog(page, "ok");
  await wait(200);
  assert.equal(await page.evaluate(() => window.state.timer.accumulatedSec), 0, "chrono remis à zéro");
  assert.deepEqual(errors, []);
});

test("supprimer une session depuis la fiche demande confirmation ; refuser ne supprime rien", async () => {
  const { page } = ctx;
  const { sid, bid, before } = await page.evaluate(() => {
    const s = window.state.sessions.find((x) => !x.pending);
    return { sid: s.id, bid: s.book_id, before: window.state.sessions.length };
  });
  page.evaluate((s, b) => window.deleteSessionFromDetail(String(s), b), sid, bid);
  await page.waitForSelector("#ui-dialog[open]");
  await clickDialog(page, "cancel");
  await wait(300);
  assert.equal(await page.evaluate(() => window.state.sessions.length), before);
});

test("une fiche fermée pendant la synchronisation ne se rouvre pas toute seule", async () => {
  const { page } = ctx;
  const reopened = await page.evaluate(async () => {
    const b = window.state.books[0];
    window.openBookDetailModal(b.id, "notes");
    const content = document.getElementById("md-note-content");
    if (content) content.value = "Note de test fermeture";
    const p = window.addNoteFromDetail(b.id);
    window.closeModal();
    await p;
    return document.getElementById("app-modal").open;
  });
  assert.equal(reopened, false);
});
