import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { enrichBookMetadata } from "../api/enrichment.js";
import "../public/shared/taxonomy.js";

const { GENRE_TAXONOMY } = globalThis.STATOME_TAXONOMY;
let realFetch;

// Seule « Google Books » répond (un manga Glénat) ; toutes les autres sources sont muettes
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("googleapis.com")) {
      const vol = {
        id: "op1",
        volumeInfo: {
          title: "One Piece - Édition originale - Tome 01", authors: ["Eiichiro Oda"], publisher: "Glénat",
          publishedDate: "2013-07-03", pageCount: 208, language: "fr", categories: ["Comics & Graphic Novels / Manga / General"],
          description: "Nous sommes à l'ère des pirates. Luffy, un garçon espiègle, rêve de devenir le roi des pirates en trouvant le One Piece, un fabuleux trésor. Shōnen culte.",
          industryIdentifiers: [{ type: "ISBN_13", identifier: "9782723488525" }]
        }
      };
      return Response.json(/volumes\/op1/.test(u) ? vol : { totalItems: 1, items: [vol] });
    }
    return new Response("", { status: 404 });
  };
});
after(() => { globalThis.fetch = realFetch; });

test("enrichissement d'un manga : pas de plantage, genre et sous-genre issus de la taxonomie officielle", async () => {
  for (const q of ["9782723488525", "One Piece tome 1 Oda"]) {
    const { best } = await enrichBookMetadata(q, "cle-test", null, null);
    assert.ok(best && best.title, `résultat pour ${q}`);
    assert.deepEqual(best.genres, ["Manga / BD & Graphique"]);
    for (const sg of best.fantasy_subgenres || []) {
      assert.ok(GENRE_TAXONOMY["Manga / BD & Graphique"].includes(sg), `sous-genre hors taxonomie : ${sg}`);
    }
    assert.deepEqual(best.fantasy_subgenres, ["Manga (Shōnen)"]);
  }
});
