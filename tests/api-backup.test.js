import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { installFakeNeon } from "./helpers/fake-neon.js";
import { makeClient } from "./helpers/api-client.js";

let neon;
before(async () => { neon = await installFakeNeon(); });
after(() => neon.restore());

test("export JSON puis restauration complète dans un compte vide", async () => {
  const owner = makeClient();
  await owner.setupOwner();
  const b1 = (await owner.call("add_book", { title: "Livre A", author: "Auteur A", page_count: 200, status: "Terminé" })).id;
  const b2 = (await owner.call("add_book", {
    title: "Série B", format: "Série Manga / BD / Comics", page_count: 180,
    magazine_issues: [{ id: "v1", number: "1", status: "Terminé", page_count: 180, current_page: 180 }]
  })).id;
  await owner.call("update_book", { book_id: b1, data: { rating_global: 4.5, final_review: "Super" } });
  await owner.call("add_session", { book_id: b1, start_page: 0, end_page: 50, duration_minutes: 40, client_uuid: "s1" });
  await owner.call("add_note", { book_id: b2, content: "Belle case", client_uuid: "n1" });
  const boot = await owner.call("bootstrap");
  const backup = { app: "StaTome", books: boot.books, sessions: boot.sessions, notes: boot.notes, goals: boot.goals };

  await owner.call("admin_update_settings", { beta_open: true, invite_code: "RESTORE1", max_users: 10 });
  const other = makeClient();
  other.setIp("10.2.2.2");
  other.setToken((await other.call("auth_register", { invite_code: "RESTORE1", email: "r@x.fr", password: "Motdepasse-solide-1" })).token);
  const res = await other.call("restore_backup", { backup });
  assert.deepEqual({ ok: res.ok, books: res.books, sessions: res.sessions, notes: res.notes }, { ok: true, books: 2, sessions: 1, notes: 1 });

  const restored = await other.call("bootstrap");
  const a = restored.books.find((b) => b.title === "Livre A");
  assert.equal(a.rating_global, 4.5);
  assert.equal(a.final_review, "Super");
  assert.equal(restored.books.find((b) => b.title === "Série B").magazine_issues[0].id, "v1");
  assert.equal(restored.sessions[0].book_id, a.id);

  const again = await other.call("restore_backup", { backup });
  assert.equal(again.status, 409, "refusé si la bibliothèque n'est pas vide");
});
