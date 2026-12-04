import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

const toasts = (page) => page.$$eval("#toast-host .toast", (els) => els.map((e) => e.innerText));
const clearToasts = (page) => page.evaluate(() => { document.getElementById("toast-host")?.replaceChildren(); });

test("une action de la fiche refusée par le serveur affiche un message (au lieu de ne rien faire)", async () => {
  const { page } = ctx;
  await clearToasts(page);
  await page.evaluate(() => { window.__realFetch = window.fetch; window.fetch = (u, i) => (String(u).includes("action=update_book")
    ? Promise.resolve(new Response(JSON.stringify({ ok: false, error: "Valeur invalide pour le nombre de pages." }), { status: 400, headers: { "Content-Type": "application/json" } }))
    : window.__realFetch(u, i)); });
  await page.evaluate(() => { const b = window.state.books.find((x) => x.status === "En cours"); window.openBookDetailModal(b.id, "ratings"); window.openBookDetailModal(b.id, "eval"); });
  await wait(200);
  await page.evaluate(() => window.saveBookRatings(window.state.bookModalId || window.state.books.find((x) => x.status === "En cours").id));
  await wait(400);
  await page.evaluate(() => { window.fetch = window.__realFetch; });
  const t = (await toasts(page)).join(" | ");
  assert.match(t, /Avis non enregistré/);
  assert.match(t, /nombre de pages/);
});

test("une erreur d'API non rattrapée devient un message clair (filet de sécurité)", async () => {
  const { page } = ctx;
  await wait(3200); // antispam : un message toutes les 3 s
  await clearToasts(page);
  // Le Chrome piloté par les tests n'émet pas « unhandledrejection » de lui-même : on envoie le même événement qu'un vrai navigateur
  await page.evaluate(() => {
    const e = new Error("Quota dépassé."); e.status = 429;
    window.dispatchEvent(new PromiseRejectionEvent("unhandledrejection", { promise: Promise.resolve(), reason: e, cancelable: true }));
  });
  await wait(300);
  assert.match((await toasts(page)).join(" | "), /Quota dépassé/);
});

test("opération hors-ligne refusée définitivement : l'utilisatrice est prévenue", async () => {
  const { page } = ctx;
  await wait(100);
  await clearToasts(page);
  const r = await page.evaluate(async () => {
    const owner = JSON.parse(localStorage.getItem("statome_auth_user_v1") || "{}");
    localStorage.setItem("statome_outbox_v1", JSON.stringify([
      { action: "add_session", payload: { book_id: 999999999, start_page: 0, end_page: 5, duration_minutes: 5, client_uuid: "refused-1" }, queued_at: Date.now(), owner: owner.uid || null }
    ]));
    await window.syncFromServer(false);
    return { pending: window.pendingCount(), toast: document.getElementById("toast-host").innerText };
  });
  assert.equal(r.pending, 0);
  assert.match(r.toast, /n'a pas pu être envoyé/);
  assert.match(r.toast, /session de lecture/);
});

test("bandeau « nouvelle version » : affiché une seule fois, bouton Recharger", async () => {
  const { page } = ctx;
  const r = await page.evaluate(() => {
    window.showUpdateBanner(); window.showUpdateBanner();
    const n = document.querySelectorAll("#update-banner").length;
    const hasReload = Boolean(document.querySelector("#update-banner button.btn-primary"));
    document.querySelector(".update-banner-close").click();
    return { n, hasReload, closed: !document.getElementById("update-banner") };
  });
  assert.deepEqual(r, { n: 1, hasReload: true, closed: true });
});

test("fiche : un changement de statut ou de progression refusé affiche un message et l'écran se resynchronise", async () => {
  const { page } = ctx;
  await wait(3200); // antispam des messages
  await clearToasts(page);
  const r = await page.evaluate(async () => {
    const b = window.state.books.find((x) => x.status === "En cours" && !/audio|manga|magazine/i.test(x.format || ""));
    const serverPage = Number((await window.apiCall("bootstrap")).books.find((x) => x.id === b.id).current_page);
    window.__realFetch2 = window.fetch;
    window.fetch = (u, i) => (String(u).includes("action=update_book")
      ? Promise.resolve(new Response(JSON.stringify({ ok: false, error: "Valeur invalide pour la page actuelle." }), { status: 400, headers: { "Content-Type": "application/json" } }))
      : window.__realFetch2(u, i));
    window.openBookDetailModal(b.id, "info");
    const inp = document.getElementById("m-quick-page");
    inp.value = String(serverPage + 77);
    await window.quickUpdateBookProgress(b.id);
    await new Promise((res) => setTimeout(res, 400));
    window.fetch = window.__realFetch2;
    return { toast: document.getElementById("toast-host").innerText, pageAfter: window.state.books.find((x) => x.id === b.id).current_page, serverPage };
  });
  assert.match(r.toast, /Progression non enregistrée/);
  assert.equal(r.pageAfter, r.serverPage, "la page affichée est revenue à celle du serveur");
});
