import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { makeClient } from "./helpers/api-client.js";
import "../public/shared/share-list.js";

const { buildListText, bookLine, priorityOf, sortBooks } = globalThis.STATOME_SHARE;

let id = 0;
const wish = (o) => ({ id: ++id, status: "Wishlist", format: "Broché", ...o });
const books = [
  wish({ title: "Fourth Wing", author: "Rebecca Yarros", series_name: "Empyrée", series_volume: 1, wish_priority: 1, publisher: "Hugo", isbn: "9782755699999", page_count: 528 }),
  wish({ title: "Les Fiancés de l'hiver", author: "Christelle Dabos", series_name: "La Passe-miroir", series_volume: 1, format: "Poche" }),
  wish({ title: "Absolu", author: "Margot Dessenne", series_name: "Absolu", series_volume: 2, wish_priority: 3 }),
  wish({ title: "Death Note", author: "Tsugumi Ohba", series_name: "Death Note", format: "Série Manga / BD / Comics" }),
  { id: 99, status: "Terminé", title: "Dune", author: "Auteur inconnu" }
];

test("une ligne : auteur, saga et tome ; pas d'auteur inconnu, pas de saga qui répète le titre", () => {
  assert.equal(bookLine(books[0]), "Fourth Wing — Rebecca Yarros (Empyrée, T.1)");
  assert.equal(bookLine(books[1]), "Les Fiancés de l'hiver — Christelle Dabos (La Passe-miroir, T.1)");
  assert.equal(bookLine(books[2]), "Absolu — Margot Dessenne (T.2)", "série du même nom que le titre : seulement le tome");
  assert.equal(bookLine(books[3]), "Death Note — Tsugumi Ohba");
  assert.equal(bookLine(books[4]), "Dune", "auteur inconnu : rien d'affiché");
  assert.equal(bookLine({ title: "X", author: "Y", series_name: "S", series_volume: 2.5 }), "X — Y (S, T.2,5)");
});

test("détails facultatifs : éditeur, format, ISBN, pages, dans cet ordre, après la ligne", () => {
  assert.equal(bookLine(books[0], { publisher: true, format: true, isbn: true, pages: true }), "Fourth Wing — Rebecca Yarros (Empyrée, T.1) · Hugo · broché · ISBN 9782755699999 · 528 p.");
  assert.equal(bookLine(books[1], { publisher: true, isbn: true }), "Les Fiancés de l'hiver — Christelle Dabos (La Passe-miroir, T.1)", "détail absent : rien d'inventé");
});

test("priorité : seule la wishlist en a une ; le reste est « normal »", () => {
  assert.deepEqual(books.map(priorityOf), [1, 2, 3, 2, 2]);
  assert.equal(priorityOf({ status: "Terminé", wish_priority: 1 }), 2);
  assert.equal(priorityOf({ status: "Wishlist", wish_priority: 7 }), 2);
});

test("ordre « priorité » : titres de groupe et numérotation continue ; un seul niveau : pas de titre", () => {
  const r = buildListText(books.slice(0, 4), { heading: "Ma wishlist", sort: "priority", style: "numbered" });
  assert.equal(r.grouped, true);
  assert.equal(r.text, [
    "Ma wishlist — 4 livres",
    "En priorité\n1. Fourth Wing — Rebecca Yarros (Empyrée, T.1)",
    "Aussi\n2. Les Fiancés de l'hiver — Christelle Dabos (La Passe-miroir, T.1)\n3. Death Note — Tsugumi Ohba",
    "Plus tard\n4. Absolu — Margot Dessenne (T.2)"
  ].join("\n\n"));
  const flat = buildListText([books[1], books[3]], { heading: "Ma wishlist", sort: "priority" });
  assert.equal(flat.grouped, false);
  assert.doesNotMatch(flat.text, /Aussi/);
});

test("styles de liste, mot d'introduction et ligne finale facultatifs", () => {
  const one = [books[3]];
  assert.equal(buildListText(one, { heading: "Ma liste", style: "checkbox" }).text, "Ma liste — 1 livre\n\n☐ Death Note — Tsugumi Ohba");
  assert.equal(buildListText(one, { heading: "Ma liste", style: "dash", intro: "Pour Noël !", footer: true }).text,
    "Pour Noël !\n\nMa liste — 1 livre\n\n- Death Note — Tsugumi Ohba\n\nListe faite avec StaTome (statome.com)");
  assert.equal(buildListText([], { heading: "Vide" }).text, "Vide — 0 livre");
});

test("ordres : auteur, titre, saga (tomes dans l'ordre), ajout récent", () => {
  const titles = (sort) => sortBooks(books.slice(0, 4), sort).map((b) => b.title);
  assert.deepEqual(titles("author"), ["Les Fiancés de l'hiver", "Absolu", "Death Note", "Fourth Wing"], "par nom de famille : Dabos, Dessenne, Ohba, Yarros");
  assert.deepEqual(titles("title"), ["Absolu", "Death Note", "Fourth Wing", "Les Fiancés de l'hiver"]);
  assert.deepEqual(titles("recent"), ["Death Note", "Absolu", "Les Fiancés de l'hiver", "Fourth Wing"]);
  const sagas = sortBooks([
    { id: 1, title: "T2", series_name: "Zeta", series_volume: 2 }, { id: 2, title: "T1", series_name: "Zeta", series_volume: 1 }, { id: 3, title: "Alpha seul" }
  ], "series").map((b) => b.title);
  assert.deepEqual(sagas, ["Alpha seul", "T1", "T2"]);
});

// ---------------------------------------------------------------- serveur : priorité enregistrée
let neon;
let c;
before(async () => { neon = await installFakeNeon(); c = makeClient(); await c.setupOwner(); });
after(() => neon.restore());

test("priorité d'un livre de la wishlist : enregistrée, effaçable, bornée, restaurée avec la sauvegarde", async () => {
  const b = await c.call("add_book", { title: "Fourth Wing", author: "Rebecca Yarros", status: "Wishlist" });
  const read = async () => (await c.call("bootstrap")).books.find((x) => x.id === b.id).wish_priority;
  assert.equal(await read(), null, "normale par défaut");
  await c.call("update_book", { book_id: b.id, data: { wish_priority: 1 } });
  assert.equal(await read(), 1);
  await c.call("update_book", { book_id: b.id, data: { wish_priority: 9 } });
  assert.equal(await read(), 3, "borné à 1..3");
  await c.call("update_book", { book_id: b.id, data: { wish_priority: null } });
  assert.equal(await read(), null, "retour à normale");
  await c.call("update_book", { book_id: b.id, data: { wish_priority: 1 } });
  const other = makeClient();
  other.setIp("10.0.0.7");
  await c.call("admin_update_settings", { beta_open: true, invite_code: "WISH123", max_users: 10 });
  const reg = await other.call("auth_register", { email: "wish@test.fr", password: "Motdepasse-solide-1", display_name: "W", invite_code: "WISH123" });
  other.setToken(reg.token);
  const backup = { app: "StaTome", books: [{ id: 1, title: "Restauré", status: "Wishlist", wish_priority: 3 }, { id: 2, title: "Autre", status: "Wishlist", wish_priority: 8 }], sessions: [] };
  await other.call("restore_backup", { backup });
  const back = (await other.call("bootstrap")).books;
  assert.equal(back.find((x) => x.title === "Restauré").wish_priority, 3);
  assert.equal(back.find((x) => x.title === "Autre").wish_priority, 3, "valeur hors 1..3 bornée, comme à la mise à jour");
});
