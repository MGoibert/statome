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
