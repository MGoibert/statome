import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

const serverBook = (page, id) => page.evaluate(async (bid) => {
  const boot = await window.apiCall("bootstrap");
  return boot.books.find((b) => b.id === bid);
}, id);

test("fiche livre : la page modifiée rapidement est bien enregistrée sur le serveur", async () => {
  const { page, errors } = ctx;
  const id = await page.evaluate(() => window.state.books.find((b) => b.status === "En cours" && !/audio|manga|magazine/i.test(b.format || "")).id);
  await page.evaluate((bid) => window.openBookDetailModal(bid, "info"), id);
  await page.waitForSelector("#m-quick-page");
  await page.evaluate(() => {
    const el = document.getElementById("m-quick-page");
    el.value = "123";
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await wait(1200);
  assert.equal((await serverBook(page, id)).current_page, 123);
  assert.deepEqual(errors, []);
});

test("fiche livre : le statut changé rapidement (→ Terminé) est enregistré, avec une date de fin", async () => {
  const { page, errors } = ctx;
  const id = await page.evaluate(() => window.state.books.find((b) => b.status === "En cours").id);
  await page.evaluate((bid) => window.openBookDetailModal(bid, "info"), id);
  await page.waitForSelector("#m-quick-status");
  await page.evaluate(() => {
    const el = document.getElementById("m-quick-status");
    el.value = "Terminé";
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await wait(1200);
  const b = await serverBook(page, id);
  assert.equal(b.status, "Terminé");
  assert.match(String(b.finished_at || ""), /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(errors, []);
});
