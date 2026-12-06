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

test("éditions étrangères détectées (titres et résumés)", () => {
  const foreign = [
    "Yumi e il pittore di incubi",
    "Il Manuale del Mago Modesto per sopravvivere nell'Inghilterra medievale",
    "Yumi and the Nightmare Painter",
    "The Way of Kings",
    "El nombre del viento",
    "Yumi a malíř nočních můr",
    "Il Mondo di Dune"
  ];
  for (const t of foreign) assert.equal(T.looksForeignTitle(t), true, `devrait être étranger : ${t}`);
  const french = [
    "Coeur d'acier", "L'Île de Noirebraise", "Ténébreux", "Réalités sur mesure", "Le Nom du vent",
    "La Passe-miroir", "Harry Potter à l'école des sorciers", "Fourth Wing", "Dune", "Mistborn",
    "Quand il pleut sur la ville", "Les Sept Maris d'Evelyn Hugo", "Le Seigneur des anneaux", "Il était une fois", "Il faut sauver le soldat Ryan"
  ];
  for (const t of french) assert.equal(T.looksForeignTitle(t), false, `devrait être accepté : ${t}`);
});

test("un résumé italien n'est pas pris pour du français", () => {
  const it = "C'è un mondo immenso in una notte serena fine. È pieno di incubi che prendono vita, forme che strisciano verso le finestre, aprono le porte, scivolano sul pavimento per raggiungere chi dorme.";
  assert.equal(T.isFrenchSummary(it), false);
  const fr = "Dans un monde où la magie a disparu, une jeune femme part à la recherche de son frère et découvre un secret que tout le monde cherche à cacher.";
  assert.equal(T.isFrenchSummary(fr), true);
});

test("note de communauté : combinaison pondérée et seuil de fiabilité", () => {
  const c = T.combineCommunityRatings;
  assert.equal(c([]), null);
  assert.equal(c([{ value: 5, count: 9, source: "Apple Books" }]), null, "9 avis : pas fiable");
  assert.deepEqual(c([{ value: 4.5, count: 762, source: "Apple Books" }]), { value: 4.5, count: 762, source: "Apple Books" });
  const both = c([{ value: 4.5, count: 700, source: "Apple Books" }, { value: 4.22, count: 300, source: "Open Library" }]);
  assert.equal(both.count, 1000);
  assert.equal(both.value, 4.42);
  assert.equal(both.source, "Apple Books + Open Library");
  // une source trop peu fournie est ignorée, l'autre est conservée
  assert.deepEqual(c([{ value: 5, count: 3, source: "Apple Books" }, { value: 4.3, count: 266, source: "Open Library" }]), { value: 4.3, count: 266, source: "Open Library" });
  assert.equal(c([{ value: 7, count: 500, source: "Apple Books" }]), null, "note hors échelle");
});

test("même livre ou non : sous-titre accepté, suite et homonyme refusés", () => {
  const m = T.titlesMatch;
  assert.equal(m("Dune", "Dune"), true);
  assert.equal(m("Dune (Poche)", "Dune"), true);
  assert.equal(m("Frieren - Tome 1", "Frieren"), true);
  assert.equal(m("Les Fiancés de l'hiver : La Passe-miroir, Tome 1", "Les Fiancés de l'hiver"), true);
  assert.equal(m("Dune Messiah", "Dune"), false);
  assert.equal(m("Harry Potter et la Chambre des secrets", "Harry Potter à l'école des sorciers"), false);
  assert.equal(m("Le Petit Prince", "Le Prince"), false);
  assert.equal(m("", "Dune"), false);
});

test("surlignage : un seul passage, HTML jamais corrompu, accents et casse ignorés", () => {
  const { highlightHtml } = globalThis.STATOME_TEXT;
  // chercher « mar » et « ar » ne casse plus le HTML (avant : <m<mark>ar</mark>k>)
  const out = highlightHtml("Le marché de l'art", ["mar", "ar"]);
  assert.equal(out, "Le <mark>mar</mark>ché de l&#39;<mark>ar</mark>t"); // l'apostrophe est échappée
  assert.doesNotMatch(highlightHtml("Un livre sur la mark", ["livre", "ar"]), /<m<|<\/m</);
  assert.equal(highlightHtml("Un livre sur la mark", ["mark", "mark"]), "Un livre sur la <mark>mark</mark>");
  // accents et casse : « ete » trouve « Été », « ELEPHANT » trouve « éléphant »
  assert.equal(highlightHtml("Été d'un éléphant", ["ete", "ELEPHANT"]), "<mark>Été</mark> d&#39;un <mark>éléphant</mark>");
  // le HTML du texte est échappé, y compris dans la zone surlignée
  assert.equal(highlightHtml("<b>gras</b> & \"quote\"", ["gras", "&"]), "&lt;b&gt;<mark>gras</mark>&lt;/b&gt; <mark>&amp;</mark> &quot;quote&quot;");
  // recouvrements fusionnés ; aucun terme → texte échappé
  assert.equal(highlightHtml("abcdef", ["abcd", "cdef"]), "<mark>abcdef</mark>");
  assert.equal(highlightHtml("a < b", []), "a &lt; b");
  assert.equal(highlightHtml(null, ["x"]), "");
});

test("rattrapage strict Apple Books (scan ISBN) : accepte le bon livre, refuse homonymes, suites et mauvais tomes", () => {
  const { pickStrictBookMatch } = globalThis.STATOME_TEXT;

  // Bon match FR (couverture + résumé)
  const hit = pickStrictBookMatch([
    { title: "Une lumière dans la brume", author: "Autre Auteur", cover_url: "https://ex/bad.jpg", is_fr: true },
    { title: "Une lumière dans la brume", author: "Juliette Sachs", cover_url: "https://ex/good.jpg", summary: "Un résumé FR.", is_fr: true }
  ], { title: "Une lumière dans la brume", author: "Juliette Sachs" });
  assert.equal(hit && hit.cover_url, "https://ex/good.jpg");

  // Conflit de tome : refuse Tome 1 si on cherche Tome 2, accepte Tome 2
  const volHit = pickStrictBookMatch([
    { title: "Absolu - Tome 1 : Les Mobilisés", author: "Margot Dessenne", cover_url: "https://ex/t1.jpg", is_fr: true },
    { title: "Absolu - Tome 2 : Les Effacés", author: "Margot Dessenne", cover_url: "https://ex/t2.jpg", is_fr: true }
  ], { title: "Les Effacés", author: "Margot Dessenne", series_name: "Absolu", series_volume: 2 });
  assert.equal(volHit && volHit.cover_url, "https://ex/t2.jpg");

  // Refuse une suite (« Dune Messiah » quand on cherche « Dune ») et une édition étrangère
  const noHit = pickStrictBookMatch([
    { title: "Dune Messiah", author: "Frank Herbert", cover_url: "https://ex/seq.jpg", is_fr: false },
    { title: "Il Signore degli Anelli", author: "Frank Herbert", cover_url: "https://ex/it.jpg", is_fr: false }
  ], { title: "Dune", author: "Frank Herbert" });
  assert.equal(noHit, null);
});
