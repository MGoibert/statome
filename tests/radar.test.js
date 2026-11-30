import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/shared/taxonomy.js";
import "../public/shared/text.js";
import "../public/shared/utils.js";

const U = globalThis.STATOME_UTILS;
const FR = "Dans un monde où la magie a disparu, une jeune femme part à la recherche de son frère et découvre un secret que tout le monde cherche à cacher.";
const IT = "C'è un mondo immenso in una notte serena fine. È pieno di incubi che prendono vita, forme che strisciano verso le finestre, aprono le porte, scivolano sul pavimento per raggiungere chi dorme.";
const art = "https://is1-ssl.mzstatic.com/image/thumb/x/100x100bb.jpg";
const item = (trackName, description, releaseDate = "2026-02-25T08:00:00Z") => ({
  kind: "ebook", trackName, description, releaseDate, artistName: "Brandon Sanderson", artistId: 1, artistIds: [1],
  artworkUrl100: art, genres: ["Fantasy", "Livres"]
});

test("radar des sorties : les éditions italiennes ou anglaises sont écartées, les françaises gardées", async () => {
  const items = [
    item("L'Île de Noirebraise", FR),
    item("Coeur d'acier", FR, "2025-10-29T08:00:00Z"),
    item("Yumi e il pittore di incubi", IT, "2026-07-07T08:00:00Z"),
    item("Il Manuale del Mago Modesto per sopravvivere nell'Inghilterra medievale", IT, "2025-09-23T08:00:00Z"),
    item("Yumi and the Nightmare Painter", FR, "2025-08-01T08:00:00Z"),
    item("Yumi a malíř nočních můr", FR, "2025-08-02T08:00:00Z")
  ];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ results: items });
  try {
    const res = await U.computeAppleReleasesRadarClient([], { followed_authors: ["Brandon Sanderson"], muted_authors: [], hidden_keys: [] });
    const titles = [...res.upcoming, ...res.recent].map((x) => x.title);
    assert.ok(titles.some((t) => /Noirebraise/.test(t)), `édition française absente : ${titles}`);
    assert.ok(titles.some((t) => /Coeur d'acier/.test(t)));
    assert.ok(!titles.some((t) => /Yumi|Manuale/.test(t)), `édition étrangère présente : ${titles}`);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("suggestions d'auteurs : une couverture est toujours proposée, jamais un titre étranger", async () => {
  const items = [
    item("Yumi e il pittore di incubi", IT),
    item("Ténébreux, Tome 1", "Texte sans résumé exploitable.", "2026-09-16T08:00:00Z"),
    item("L'Île de Noirebraise", FR)
  ];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ results: items });
  try {
    const res = await U.searchAppleAuthorsClient("Brandon Sanderson", []);
    assert.equal(res.length, 1);
    assert.ok(res[0].cover_url, "pas de couverture : vignette grise");
    assert.ok(!res[0].sample_books.some((t) => /Yumi/.test(t)), `titre étranger proposé : ${res[0].sample_books}`);
    assert.ok(res[0].sample_books.length >= 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("note de communauté : sources combinées, éditions étrangères et livres homonymes ignorés", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("itunes.apple.com")) {
      return Response.json({ results: [
        { trackName: "Dune", artistName: "Frank Herbert", averageUserRating: 4.5, userRatingCount: 700 },
        { trackName: "Dune (édition collector)", artistName: "Frank Herbert", averageUserRating: 4.5, userRatingCount: 30 },
        { trackName: "Il Mondo di Dune", artistName: "Frank Herbert", averageUserRating: 1, userRatingCount: 5000 },
        { trackName: "Dune", artistName: "Quelqu'un d'autre", averageUserRating: 2, userRatingCount: 9000 }
      ] });
    }
    if (u.includes("openlibrary.org") && u.includes("isbn=")) return Response.json({ docs: [{ title: "Dune", ratings_average: 4.32, ratings_count: 300 }] });
    if (u.includes("openlibrary.org")) return Response.json({ docs: [{ title: "Dune Messiah", author_name: ["Frank Herbert"], ratings_average: 3.9, ratings_count: 999 }] });
    return new Response("", { status: 404 });
  };
  try {
    const r = await U.fetchCommunityRatingClient("Dune", "Frank Herbert", "9782266320481");
    assert.equal(r.source, "Apple Books + Open Library");
    assert.equal(r.count, 1000);
    assert.equal(r.value, 4.45);
    // sans ISBN, « Dune Messiah » ne doit pas être pris pour « Dune » (le titre doit correspondre)
    const r2 = await U.fetchCommunityRatingClient("Dune", "Frank Herbert", "");
    assert.equal(r2.source, "Apple Books", JSON.stringify(r2));
    assert.equal(r2.count, 700);
  } finally {
    globalThis.fetch = realFetch;
  }
});
