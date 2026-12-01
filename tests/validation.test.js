import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeBookFields } from "../api/validation.js";

test("validation des livres : conversions, bornes, refus clairs, champs absents intacts", () => {
  const r = sanitizeBookFields({ page_count: "320", rating_global: 9, price: "12,5", title: "x".repeat(900), summary: "" });
  assert.equal(r.ok, true);
  assert.equal(r.data.page_count, 320);
  assert.equal(r.data.rating_global, 5, "note bornée à 5");
  assert.equal(r.data.price, 12.5);
  assert.equal(r.data.title.length, 500);
  assert.equal(r.data.summary, null);
  assert.ok(!("author" in r.data), "un champ absent reste absent (mise à jour partielle)");

  assert.equal(sanitizeBookFields({ page_count: "abc" }).ok, false);
  assert.equal(sanitizeBookFields({ finished_at: "hier" }).ok, false);
  assert.equal(sanitizeBookFields({ title: { $evil: 1 } }).ok, false);
  assert.equal(sanitizeBookFields({ finished_at: "2026-11-30" }).data.finished_at, "2026-11-30");
  assert.equal(sanitizeBookFields({ cover_url: "javascript:alert(1)" }).data.cover_url, null);
  assert.equal(sanitizeBookFields({ cover_url: "https://covers.openlibrary.org/b/id/1-L.jpg" }).data.cover_url, "https://covers.openlibrary.org/b/id/1-L.jpg");
  assert.equal(sanitizeBookFields({ current_page: -5 }).data.current_page, 0);
});

test("worker : une requête de plus d'1 Mo est refusée (413), sauf restauration / import", async () => {
  const { default: worker } = await import("../worker.js");
  const big = JSON.stringify({ action: "update_book", data: { summary: "x".repeat(1.2 * 1024 * 1024) } });
  const r = await worker.fetch(new Request("http://localhost/api?action=update_book", { method: "POST", body: big }), {}, null);
  assert.equal(r.status, 413);
  const bulk = await worker.fetch(new Request("http://localhost/api?action=restore_backup", { method: "POST", body: big }), {}, null);
  assert.notEqual(bulk.status, 413, "la restauration accepte les gros fichiers");
});
