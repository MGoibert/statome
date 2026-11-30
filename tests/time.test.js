import { test } from "node:test";
import assert from "node:assert/strict";
import { computeLocalDayInfo } from "../api/index.js";

test("fuseau par défaut : Europe/Paris avec heure d'été", () => {
  // 30 juin 22h30 UTC = 1er juillet 0h30 à Paris (UTC+2)
  assert.equal(computeLocalDayInfo("2026-06-30T22:30:00Z").localDateStr, "2026-07-01");
  // 30 janvier 22h30 UTC = 30 janvier 23h30 à Paris (UTC+1)
  assert.equal(computeLocalDayInfo("2026-01-30T22:30:00Z").localDateStr, "2026-01-30");
});

test("le décalage envoyé par l'appareil prime", () => {
  // Montréal en hiver : getTimezoneOffset() = 300
  assert.equal(computeLocalDayInfo("2026-01-31T03:00:00Z", 300).localDateStr, "2026-01-30");
  assert.equal(computeLocalDayInfo("2026-01-31T12:00:00Z", 300).isWeekend, true);
});
