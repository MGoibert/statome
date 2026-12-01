import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, setOffline, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); });
after(async () => { await setOffline(false); await ctx.browser.close(); });

test("une session enregistrée hors-ligne survit à la sync et part au retour du réseau", async () => {
  const { page, errors } = ctx;
  await login(page);
  const bookId = await page.evaluate(() => window.state.books.find((b) => b.status === "En cours").id);
  const before = await page.evaluate(() => window.state.sessions.length);

  await setOffline(true);
  const res = await page.evaluate((id) => window.recordSession({
    bookId: id, startPage: 400, endPage: 430, durationMin: 20, isFocused: true
  }), bookId);
  assert.equal(res.queued, true);
  await page.evaluate(() => window.syncFromServer(false));
  assert.equal(await page.evaluate(() => window.state.sessions.length), before + 1, "la session locale n'est pas écrasée");
  assert.equal(await page.evaluate(() => window.pendingCount()), 1);
  assert.match(await page.$eval("#sync-text", (el) => el.textContent), /en attente/);

  // Simule un rechargement de l'app hors-ligne : la session est toujours là
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.state && window.state.sessions.length > 0);
  assert.equal(await page.evaluate(() => window.state.sessions.length), before + 1);

  await setOffline(false);
  await page.evaluate(() => window.syncFromServer(false));
  await wait(300);
  assert.equal(await page.evaluate(() => window.pendingCount()), 0);
  const after = await page.evaluate(() => window.state.sessions.filter((s) => !s.pending).length);
  assert.equal(after, before + 1, "la session est arrivée une seule fois sur le serveur");
  assert.deepEqual(errors, []);
});

test("file hors-ligne : une opération créée par un autre compte n'est jamais rejouée sur celui-ci", async () => {
  const { page } = ctx;
  await login(page);
  const res = await page.evaluate(async () => {
    const before = JSON.stringify(window.state.goals);
    localStorage.setItem("statome_outbox_v1", JSON.stringify([
      { action: "save_goals", payload: { annual_books: 999, daily_minutes: 1 }, queued_at: Date.now(), owner: 987654321 }
    ]));
    await window.syncFromServer(false);
    const boot = await window.apiCall("bootstrap");
    return { pending: window.pendingCount(), annual: boot.goals && boot.goals.annual_books, before };
  });
  assert.equal(res.pending, 0, "file vidée");
  assert.notEqual(Number(res.annual), 999, "l'objectif de l'autre compte n'a pas été appliqué");
});
