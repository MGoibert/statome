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

test("revues : la date de parution accepte « AAAA-MM » (mensuel) comme « AAAA-MM-JJ » (hebdo), refuse le reste", () => {
  for (const [input, expected] of [["2026-11-15", "2026-11-15"], ["2026-11", "2026-11"], ["2026-11-15T10:00:00Z", "2026-11-15"]]) {
    const r = sanitizeBookFields({ magazine_last_release_date: input });
    assert.equal(r.ok, true, input);
    assert.equal(r.data.magazine_last_release_date, expected);
  }
  for (const bad of ["2026", "2026-13", "2026-00", "novembre", "2026-02-31x", "2026-1"]) {
    assert.equal(sanitizeBookFields({ magazine_last_release_date: bad }).ok, false, bad);
  }
  assert.equal(sanitizeBookFields({ magazine_last_release_date: "" }).data.magazine_last_release_date, null);
});

test("les valeurs que l'application envoie réellement (revues mensuelles, hebdo, livres) passent la validation", () => {
  const monthlyMagazine = { title: "Science & Vie", format: "Magazine / Revue", magazine_frequency: "Mensuel", magazine_last_release_date: "2026-11", magazine_ref_number: 1190, page_count: 1, status: "En cours" };
  const weeklyMagazine = { title: "Courrier International", format: "Magazine / Revue", magazine_frequency: "Hebdomadaire", magazine_last_release_date: "2026-11-26", magazine_ref_number: 1840 };
  const book = { title: "Livre", author: "A", format: "Broché", page_count: 300, started_at: "2026-11-01", finished_at: "2026-11-30", rating_global: 4.25, cover_url: "https://books.google.com/x.jpg", pal_month: "2026-12", pal_year: 2026 };
  for (const payload of [monthlyMagazine, weeklyMagazine, book]) assert.equal(sanitizeBookFields(payload).ok, true, payload.title);
});

test("worker : une écriture en GET est refusée (405) ; la lecture (bootstrap, auth_status) reste possible", async () => {
  const { default: worker } = await import("../worker.js");
  for (const action of ["clear_timer", "auth_logout_everywhere", "add_book", "delete_book", "save_goals", "import_books_batch"]) {
    const r = await worker.fetch(new Request(`http://localhost/api?action=${action}`, { method: "GET" }), {}, null);
    assert.equal(r.status, 405, action);
    assert.equal(r.headers.get("Allow"), "POST");
  }
  const read = await worker.fetch(new Request("http://localhost/api?action=bootstrap", { method: "GET" }), {}, null);
  assert.notEqual(read.status, 405, "bootstrap en GET : accepté (puis refusé faute de connexion, pas de méthode)");
  const post = await worker.fetch(new Request("http://localhost/api?action=clear_timer", { method: "POST", body: "{}" }), {}, null);
  assert.notEqual(post.status, 405);
});
