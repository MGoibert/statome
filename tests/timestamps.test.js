import { test } from "node:test";
import assert from "node:assert/strict";
import { pgTimestampIso, normalizeSession } from "../api/db.js";

test("horodatages Postgres : une valeur sans fuseau est de l'UTC (pas l'heure locale du navigateur)", () => {
  // Colonne « timestamp » sans fuseau (base créée avant les migrations) : 12 h 47 UTC = 13 h 47 à Paris l'hiver
  assert.equal(pgTimestampIso("2026-12-21 12:47:00.123456"), "2026-12-21T12:47:00.123Z");
  assert.equal(pgTimestampIso("2026-12-21 12:47:00"), "2026-12-21T12:47:00.000Z");
  // Colonne « timestamptz » : le fuseau renvoyé par Postgres est respecté
  assert.equal(pgTimestampIso("2026-12-21 12:47:00.5+00"), "2026-12-21T12:47:00.500Z");
  assert.equal(pgTimestampIso("2026-12-21 13:47:00+01"), "2026-12-21T12:47:00.000Z");
  assert.equal(pgTimestampIso("2026-07-01 23:30:00+0530"), "2026-07-01T18:00:00.000Z");
  assert.equal(pgTimestampIso("2026-12-21T12:47:00.000Z"), "2026-12-21T12:47:00.000Z");
  assert.equal(pgTimestampIso(null), null);
  assert.equal(pgTimestampIso(""), "");
  // Une session renvoyée par le serveur porte une heure lisible pareil partout
  const s = normalizeSession({ id: 1, book_id: 2, start_time: "2026-12-21 12:47:00", end_time: "2026-12-21 13:17:00", duration_minutes: "30" }, {});
  assert.equal(s.start_time, "2026-12-21T12:47:00.000Z");
  assert.equal(new Date(s.end_time).getTime() - new Date(s.start_time).getTime(), 30 * 60000);
});
