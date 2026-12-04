import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { makeClient } from "./helpers/api-client.js";
import { fetchSagaVolumes, publishedVolumeCount } from "../api/enrichment.js";
import "../public/shared/series.js";

const { findIssue, publishedInfo } = globalThis.STATOME_SERIES;

const field = (tag, subs) => `<mxc:datafield tag="${tag}">${Object.entries(subs).map(([c, v]) => `<mxc:subfield code="${c}">${v}</mxc:subfield>`).join("")}</mxc:datafield>`;
let n = 0;
const record = ({ title, vol, pages, subtitle, author = "Nanao", support }) =>
  `<mxc:record id="ark:/12148/x${++n}">` +
  field("200", { a: title, ...(vol ? { h: vol } : {}), ...(subtitle ? { e: subtitle } : {}) }) +
  field("215", { a: support || `1 vol. (${pages} p.)` }) +
  field("700", { a: author }) +
  "</mxc:record>";

const NAME = "Les carnets de l'apothicaire";
const RECORDS = [
  ...[1, 2, 3, 4, 5].map((v) => record({ title: NAME, vol: v, pages: 160 + v })),
  record({ title: NAME, vol: 2, pages: 404, author: "Hyuuga" }), // le roman
  record({ title: NAME, vol: 12, support: "4 DVD vidéo", author: "Hyuuga" }),
  ...[1, 8, 9].map((v) => record({ title: NAME, vol: v, pages: 170, subtitle: "enquêtes à la cour" })),
  record({ title: "Le guide des carnets de l'apothicaire", vol: 30, pages: 90 }),
  record({ title: NAME, vol: "1-3", pages: 160 })
];

let realFetch;
let neon;
let bnfDown = false;
before(async () => {
  neon = await installFakeNeon();
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("catalogue.bnf.fr")) {
      if (bnfDown) return new Response("", { status: 503 });
      return new Response(`<srw:numberOfRecords>${RECORDS.length}</srw:numberOfRecords>${RECORDS.join("")}`);
    }
    if (u.includes("googleapis.com")) {
      return Response.json({ items: [{ id: "g", volumeInfo: { title: `${NAME} - Tome 99`, authors: ["Nanao"], language: "fr" } }] });
    }
    if (/openlibrary|apple|itunes/.test(u)) return new Response("", { status: 404 });
    return realFetch(url, opts);
  };
});
after(() => { globalThis.fetch = realFetch; neon.restore(); });

test("tomes d'un manga : ni roman, ni DVD, ni série dérivée, ni plage ; pages du bon format", async () => {
  const volumes = await fetchSagaVolumes(NAME, "Natsu Hyuuga", "cle", { graphic: true });
  assert.deepEqual(volumes.map((v) => v.series_volume), [1, 2, 3, 4, 5]);
  assert.equal(publishedVolumeCount(volumes), 5);
  assert.equal(volumes.find((v) => v.series_volume === 2).page_count, 162);
});

test("série dérivée saisie avec son nom complet : ses propres tomes", async () => {
  const volumes = await fetchSagaVolumes(`${NAME} enquêtes à la cour`, "", "", { graphic: true });
  assert.equal(publishedVolumeCount(volumes), 9);
});

test("action saga_volumes : nombre de tomes parus, relevé conservé si la BnF tombe ; champs du livre enregistrés", async () => {
  const c = makeClient();
  await c.setupOwner();
  const first = await c.call("saga_volumes", { series_name: NAME, author: "", graphic: true });
  assert.equal(first.published, 5);
  await neon.query("UPDATE catalog_cache SET updated_at = NOW() - INTERVAL '30 days'");
  bnfDown = true;
  const later = await c.call("saga_volumes", { series_name: NAME, author: "", graphic: true });
  assert.equal(later.published, 5);
  bnfDown = false;

  const added = await c.call("add_book", { title: NAME, format: "Série Manga / BD / Comics" });
  await c.call("update_book", { book_id: added.id, data: { volumes_published: 5, volumes_published_manual: 7, volumes_checked_at: "2026-12-04" } });
  const read = async () => (await c.call("bootstrap")).books.find((b) => b.id === added.id);
  let b = await read();
  assert.deepEqual([b.volumes_published, b.volumes_published_manual, b.volumes_checked_at], [5, 7, "2026-12-04"]);
  await c.call("update_book", { book_id: added.id, data: { volumes_published_manual: null } });
  b = await read();
  assert.equal(b.volumes_published_manual, null);
});

test("doublon et tomes parus : « 06 » vaut 6, un hors-série reste distinct, la correction manuelle prime", () => {
  const issues = [{ number: "06" }, { number: "6", is_hs: true }, { number: "21" }];
  assert.ok(findIssue(issues, 6));
  assert.ok(findIssue(issues, "6", true));
  assert.equal(findIssue(issues, 7), null);
  assert.deepEqual(publishedInfo({ volumes_published: 19, magazine_issues: issues }), { known: 19, shown: 21, source: "catalog" });
  assert.deepEqual(publishedInfo({ volumes_published: 19, volumes_published_manual: 20, magazine_issues: issues }), { known: 20, shown: 20, source: "manual" });
  assert.deepEqual(publishedInfo({}), { known: null, shown: null, source: null });
});
