import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fetchQuickAutocomplete } from "../api/enrichment.js";

let realFetch;

const rec = (vol, isbn, pub) => `<mxc:record id="ark${vol}"><mxc:datafield tag="010"><mxc:subfield code="a">${isbn}</mxc:subfield></mxc:datafield>
<mxc:datafield tag="200"><mxc:subfield code="a">Le bateau de Thésée</mxc:subfield><mxc:subfield code="h">${vol}</mxc:subfield><mxc:subfield code="f">Toshiya Higashimoto</mxc:subfield></mxc:datafield>
<mxc:datafield tag="214"><mxc:subfield code="c">${pub}</mxc:subfield></mxc:datafield>
<mxc:datafield tag="700"><mxc:subfield code="a">Higashimoto</mxc:subfield><mxc:subfield code="b">Toshiya</mxc:subfield></mxc:datafield></mxc:record>`;

before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("catalogue.bnf.fr")) {
      return new Response(`<srw>${rec(3, "978-2-37950-023-7", "Véga")}${rec(1, "978-2-37950-011-4", "Véga")}${rec(2, "978-2-37950-016-9", "Véga")}</srw>`, { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };
});
after(() => { globalThis.fetch = realFetch; });

test("l'autocomplétion propose le manga du catalogue BnF avec son auteur, au tome 1", async () => {
  const res = await fetchQuickAutocomplete("le bateau de thésée");
  const hit = res.find((r) => r.title === "Le bateau de Thésée");
  assert.ok(hit, "le manga doit être proposé");
  assert.equal(hit.author, "Toshiya Higashimoto");
  assert.equal(hit.series_volume, 1);
  assert.equal(hit.isbn, "9782379500114");
  assert.equal(res.filter((r) => r.title === "Le bateau de Thésée").length, 1, "une seule entrée par série");
});
