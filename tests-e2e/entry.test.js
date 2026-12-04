import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, login, wait, BASE_URL } from "./helpers.js";

const CODE = "E2E-INVITE";
const NEW_EMAIL = `invitee-${Date.now()}@statome.test`;
let owner, visitor;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "statome-entry-"));

const setSignups = (open) => owner.page.evaluate(
  (o, code) => window.apiCall("admin_update_settings", { beta_open: o, invite_code: code, max_users: 500 }), open, CODE
);

before(async () => {
  owner = await launch();
  await login(owner.page);
  await setSignups(true);
  visitor = await launch();
});
after(async () => {
  await owner.page.evaluate(async (email) => {
    const adm = await window.apiCall("admin_get_dashboard");
    for (const u of adm.users.filter((x) => x.email === email)) await window.apiCall("admin_delete_user", { target_user_id: u.id });
  }, NEW_EMAIL);
  await setSignups(false);
  await visitor.browser.close();
  await owner.browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const visible = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return getComputedStyle(el).display !== "none" && r.width > 0 && r.height > 0;
}, sel);

async function freshVisit(page, url) {
  await page.goto(BASE_URL, { waitUntil: "networkidle0" });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(url, { waitUntil: "networkidle0" });
}

test("lien d'invitation : code prérempli, double saisie de l'email, provenance et accord enregistrés", async () => {
  const { page, errors } = visitor;
  await freshVisit(page, `${BASE_URL}/?invite=${CODE}&src=insta`);
  assert.match(await page.$eval("#landing-invite-btn", (e) => e.innerText), /invitation appliquée/i);
  await page.click("#landing-invite-btn");
  await page.waitForSelector("#reg-email2");
  assert.deepEqual(await page.$eval("#reg-code", (e) => [e.value, e.readOnly]), [CODE, true]);
  assert.equal(await page.$eval("#reg-optin", (e) => e.checked), false, "accord e-mail jamais coché d'avance");

  await page.type("#reg-name", "Camille");
  await page.type("#reg-email", NEW_EMAIL);
  await page.type("#reg-email2", `autre-${NEW_EMAIL}`);
  await page.type("#reg-pass", "motdepasse-solide-9");
  await page.evaluate(() => window.submitBetaRegister());
  await wait(500);
  assert.match(await page.evaluate(() => document.getElementById("toast-host")?.innerText || ""), /différentes/);
  assert.ok(await visible(page, "#reg-email2"), "toujours sur le formulaire");

  await page.$eval("#reg-email2", (e) => { e.value = ""; });
  await page.type("#reg-email2", NEW_EMAIL);
  await page.click("#reg-optin");
  await page.evaluate(() => window.submitBetaRegister());
  await page.waitForFunction(() => getComputedStyle(document.getElementById("bottom-nav")).display !== "none", { timeout: 15000 });

  const user = await owner.page.evaluate(async (email) => (await window.apiCall("admin_get_dashboard")).users.find((u) => u.email === email), NEW_EMAIL);
  assert.deepEqual([user.source, user.email_opt_in], ["insta", true]);
  assert.deepEqual(errors, []);
});

test("code refusé : le champ redevient modifiable", async () => {
  const { page } = visitor;
  await freshVisit(page, `${BASE_URL}/?invite=MAUVAIS-CODE`);
  await page.click("#landing-invite-btn");
  await page.waitForSelector("#reg-email2");
  await page.type("#reg-name", "X");
  await page.type("#reg-email", "x@statome.test");
  await page.type("#reg-email2", "x@statome.test");
  await page.type("#reg-pass", "motdepasse-solide-9");
  await page.evaluate(() => window.submitBetaRegister());
  await page.waitForFunction(() => !document.getElementById("reg-code").readOnly, { timeout: 10000 });
});

test("clic immédiat sur « J'ai un code » avec un serveur lent : le formulaire d'inscription ne se referme pas tout seul", async () => {
  const { browser } = visitor;
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluateOnNewDocument(() => {
    const real = window.fetch;
    window.fetch = (u, i) => (String(u).includes("auth_status") ? new Promise((r) => setTimeout(r, 1500)).then(() => real(u, i)) : real(u, i));
  });
  await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof window.showLogin === "function");
  await page.evaluate(() => window.showLogin("register"));
  assert.ok(await page.$("#reg-email2"), "formulaire affiché sans attendre le serveur");
  await wait(2500);
  assert.ok(await page.$("#reg-email2"), "toujours là une fois la réponse arrivée (inscriptions ouvertes)");
  await page.close();
});

test("inscriptions fermées : message clair au lieu d'un retour silencieux à la connexion", async () => {
  const { page } = visitor;
  await setSignups(false);
  await freshVisit(page, BASE_URL);
  await page.evaluate(() => window.showLogin("register"));
  await page.waitForSelector("#login-email");
  assert.match(await page.$eval("#view-auth", (e) => e.innerText), /inscriptions sont fermées/i);
  await setSignups(true);
});

test("navigateur intégré d'Instagram : bandeau « ouvre dans Safari », lien d'invitation conservé, refermable", async () => {
  const { browser } = visitor;
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.1");
  await freshVisit(page, `${BASE_URL}/?invite=${CODE}&src=threads`);
  await page.waitForSelector("#inapp-banner");
  assert.match(await page.$eval("#inapp-banner", (e) => e.innerText), /Safari/);
  const link = await page.evaluate(async () => {
    let copied = "";
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { copied = t; } }, configurable: true });
    document.getElementById("inapp-copy").click();
    await new Promise((r) => setTimeout(r, 100));
    return copied;
  });
  assert.match(link, new RegExp(`invite=${CODE}`));
  assert.match(link, /src=threads/);
  await page.click("#inapp-close");
  assert.equal(await page.$("#inapp-banner"), null);
  await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
  await freshVisit(page, BASE_URL);
  assert.equal(await page.$("#inapp-banner"), null, "pas de bandeau dans Safari");
  await page.close();
});

test("import CSV : envoi par lots de 500, option « to-read » → PAL, livres sans date signalés", async () => {
  const { page, errors } = owner;
  const rows = ["Title,Author,Exclusive Shelf,Date Read"];
  for (let i = 1; i <= 1100; i++) rows.push(`Lot Test ${i},Autrice ${i},to-read,`);
  rows.push("Lot Test Lu,Autrice Z,read,");
  const file = path.join(dir, "gros.csv");
  fs.writeFileSync(file, rows.join("\n"));
  await page.evaluate(() => { window.closeModal(); window.openCsvImportModal(); });
  await (await page.waitForSelector("#csv-import-file")).uploadFile(file);
  await page.waitForSelector("#csv-toread-pal", { timeout: 15000 });
  const result = await page.evaluate(async () => {
    const real = window.apiCall;
    const batches = [];
    // Rien n'est écrit sur le serveur de démonstration : l'envoi est observé puis simulé
    window.apiCall = async (action, payload) => {
      if (action !== "import_books_batch") return real(action, payload);
      batches.push({ size: payload.books.length, statuses: [...new Set(payload.books.map((b) => b.status))], leaked: payload.books.some((b) => "_to_read" in b) });
      return { ok: true, imported_count: payload.books.length, skipped_count: 0, imported_ids: [], finished_without_date: payload.books.filter((b) => b.status === "Terminé" && !b.finished_at).length };
    };
    document.getElementById("csv-toread-pal").checked = true;
    document.getElementById("csv-enrich-toggle").checked = false;
    await window.runCsvBatchImport();
    window.apiCall = real;
    return { batches, report: document.getElementById("csv-import-preview").innerText };
  });
  assert.deepEqual(result.batches.map((b) => b.size), [500, 500, 101]);
  assert.deepEqual(result.batches[0].statuses, ["Bibliothèque"], "to-read rangés dans la PAL");
  assert.ok(result.batches.every((b) => !b.leaked));
  assert.match(result.report, /1101 livre\(s\) importé\(s\)/);
  assert.match(result.report, /1 livre\(s\) « Terminé » sans date/);
  await page.evaluate(() => window.closeModal());
  assert.deepEqual(errors, []);
});

test("file hors ligne : une écriture porte le compte qui l'a faite et n'est jamais rejouée sur un autre", async () => {
  const { page } = owner;
  const r = await page.evaluate(async () => {
    const me = JSON.parse(localStorage.getItem("statome_auth_user_v1") || "{}");
    const book = window.state.books[0];
    // Une opération d'un autre compte est écartée sans être envoyée
    localStorage.setItem("statome_outbox_v1", JSON.stringify([
      { action: "add_note", payload: { book_id: book.id, content: "note d'un autre compte", client_uuid: "autre-compte-1" }, queued_at: Date.now(), owner: me.uid + 1000 }
    ]));
    await window.syncFromServer(false);
    const leaked = window.state.notes.some((n) => /autre compte/.test(n.content || ""));
    // Une écriture mise en file enregistre bien le compte courant
    const realFetch = window.fetch;
    window.fetch = (u, i) => (String(u).includes("action=add_note") ? Promise.reject(new TypeError("Failed to fetch")) : realFetch(u, i));
    await window.apiCall("add_note", { book_id: book.id, content: "note en attente", client_uuid: "en-attente-1" });
    const queued = JSON.parse(localStorage.getItem("statome_outbox_v1") || "[]");
    window.fetch = realFetch;
    localStorage.setItem("statome_outbox_v1", "[]");
    return { leaked, owner: queued[0] && queued[0].owner, uid: me.uid };
  });
  assert.equal(r.leaked, false);
  assert.ok(r.uid > 0);
  assert.equal(r.owner, r.uid);
});
