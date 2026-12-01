import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, login, wait } from "./helpers.js";

let ctx;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "statome-csv-"));
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => {
  await ctx.page.evaluate(async () => {
    for (const b of window.state.books.filter((x) => /^CSV Test/.test(x.title))) await window.apiCall("delete_book", { book_id: b.id });
    await window.syncFromServer(false);
  });
  await ctx.browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// Windows-1252 (export Babelio d'Excel) : œ = 0x9C, ’ = 0x92 ; le reste du français tient dans latin-1
const WIN1252 = { "œ": 0x9c, "Œ": 0x8c, "’": 0x92, "€": 0x80 };
const win1252 = (s) => Buffer.from([...s].map((c) => WIN1252[c] ?? c.charCodeAt(0)));
const write = (name, content, encoding = "utf8") => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, encoding === "win1252" ? win1252(content) : Buffer.from(content, encoding));
  return p;
};

async function openAndUpload(page, file) {
  await page.evaluate(() => { window.closeModal(); window.openCsvImportModal(); });
  const input = await page.waitForSelector("#csv-import-file");
  await input.uploadFile(file);
  await wait(500);
  return page.$eval("#csv-import-preview", (e) => e.innerText);
}
async function runImport(page) {
  await page.evaluate(() => { const t = document.getElementById("csv-enrich-toggle"); if (t) t.checked = false; });
  await page.evaluate(() => window.runCsvBatchImport());
  await wait(700);
}

test("Goodreads : source détectée, statuts et dates repris, doublon ignoré, import effectif", async () => {
  const { page, errors } = ctx;
  const file = write("goodreads.csv", [
    "Book Id,Title,Author,ISBN13,My Rating,Average Rating,Publisher,Number of Pages,Year Published,Date Read,Exclusive Shelf,My Review",
    '1,CSV Test Lu,Autrice Test,"=""9782070584628""",5,4.2,Gallimard,320,2019,2026/10/02,read,"Superbe, vraiment"',
    "2,CSV Test À lire,Auteur Deux,,0,3.9,Folio,210,2015,,to-read,",
    "3,CSV Test En cours,Auteur Trois,,0,4.0,Pocket,415,2010,,currently-reading,",
    "4,Dune,Frank Herbert,,0,4.3,Pocket,830,1965,,read,"          // déjà dans la bibliothèque de démonstration
  ].join("\n"));
  const preview = await openAndUpload(page, file);
  assert.match(preview, /Goodreads/);
  assert.match(preview, /\+3 nouveau/);
  assert.match(preview, /1 doublon/);
  await runImport(page);
  const books = await page.evaluate(() => window.state.books.filter((b) => /^CSV Test/.test(b.title)).map((b) => ({ t: b.title, s: b.status, r: b.rating_global, f: b.finished_at, p: b.page_count })));
  assert.equal(books.length, 3);
  const lu = books.find((b) => b.t === "CSV Test Lu");
  assert.deepEqual([lu.s, lu.r, lu.f, lu.p], ["Terminé", 5, "2026-10-02", 320]);
  assert.equal(books.find((b) => b.t === "CSV Test En cours").s, "En cours");
  assert.deepEqual(errors, []);
});

test("Babelio : séparateur point-virgule et accents Windows-1252 lus correctement", async () => {
  const { page } = ctx;
  const file = write("babelio.csv", ["Titre;Auteur;Statut;Note", "CSV Test Éléphant;Émile Zola;Lu;4", "CSV Test Été;Sœur Anne;À lire;"].join("\n"), "win1252");
  const preview = await openAndUpload(page, file);
  assert.match(preview, /Babelio/);
  await runImport(page);
  const titles = await page.evaluate(() => window.state.books.filter((b) => /^CSV Test (Éléphant|Été)/.test(b.title)).map((b) => `${b.title}|${b.author}|${b.status}`));
  assert.deepEqual(titles.sort(), ["CSV Test Éléphant|Émile Zola|Terminé", "CSV Test Été|Sœur Anne|Bibliothèque"].sort());
});

test("StoryGraph et fichiers inutilisables : message clair, rien n'est importé", async () => {
  const { page } = ctx;
  const sg = write("storygraph.csv", ["Title,Authors,ISBN/UID,Format,Read Status,Star Rating", "CSV Test Graph,Autrice SG,9782070584628,paperback,read,3.5"].join("\n"));
  assert.match(await openAndUpload(page, sg), /StoryGraph/);
  const before = await page.evaluate(() => window.state.books.length);
  const empty = await openAndUpload(page, write("vide.csv", ""));
  assert.match(empty, /Aucun livre lisible/);
  const headerOnly = await openAndUpload(page, write("entetes.csv", "Title,Author,Exclusive Shelf\n"));
  assert.match(headerOnly, /Aucun livre lisible/);
  const junk = await openAndUpload(page, write("junk.csv", "\u0000\u0001\u0002\u0003 pas un csv du tout"));
  assert.doesNotMatch(junk, /nouveau\(x\) livre/);
  assert.equal(await page.evaluate(() => window.state.books.length), before, "aucun livre ajouté");
});
