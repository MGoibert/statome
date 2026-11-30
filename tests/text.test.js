import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/shared/text.js";

const T = globalThis.STATOME_TEXT;

test("extraction série/tome : formats courants", () => {
  assert.deepEqual(T.extractSeriesInfo("The Way of Kings (The Stormlight Archive, #1)"), { seriesName: "The Stormlight Archive", seriesVolume: 1 });
  assert.deepEqual(T.extractSeriesInfo("La Passe-miroir - Tome 2 : Les Disparus du Clairdelune"), { seriesName: "La Passe-miroir", seriesVolume: 2 });
  assert.deepEqual(T.extractSeriesInfo("Dune, tome 1"), { seriesName: "Dune", seriesVolume: 1 });
  assert.deepEqual(T.extractSeriesInfo("Le Seigneur des anneaux (Le Seigneur des anneaux, tome 1.1)"), { seriesName: "Le Seigneur des anneaux", seriesVolume: 1 });
  assert.deepEqual(T.extractSeriesInfo("Un roman sans série"), { seriesName: null, seriesVolume: null });
});

test("titres nettoyés", () => {
  assert.equal(T.cleanTitleFromSeries("Dune (Poche)"), "Dune");
  assert.equal(T.cleanTitleFromSeries("La Passe-miroir, tome 1 : Les Fiancés de l'hiver"), "Les Fiancés de l'hiver");
  assert.equal(T.cleanTitleBare("La Passe-miroir - Tome 1 - Les Fiancés de l'hiver (French Edition)"), "Les Fiancés de l'hiver");
});

test("normalisation et clés d'auteur", () => {
  assert.equal(T.normStr("  Élise d'Ô — Tôme 2 "), "elise d o tome 2");
  assert.equal(T.authorOrderAgnosticKey("Sanderson, Brandon"), T.authorOrderAgnosticKey("Brandon Sanderson"));
  assert.equal(T.normalizePrimaryAuthor("Christelle Dabos, Jean Dupont"), "Christelle Dabos");
  assert.equal(T.authorLastNameToken("J. R. R. Tolkien"), "tolkien");
});

test("résumés : typographie réparée et détection du français", () => {
  assert.equal(T.formatCleanSummary("<p>Résumé : C est l histoire d une fille.</p>"), "C'est l'histoire d'une fille.");
  assert.equal(T.isFrenchSummary("Dans un monde où la magie a disparu, une jeune femme part à la recherche de son frère."), true);
  assert.equal(T.isFrenchSummary("In a world where magic has vanished, a young woman searches for her brother and the truth."), false);
});
