import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await ctx.browser.close(); });

const SCREENS = [
  ["Lecture", () => window.switchTab("reading")],
  ["Bibliothèque", () => window.switchTab("library")],
  ["Sagas", () => { window.switchTab("library"); window.setLibViewMode("sagas"); }],
  ["Ajouter", () => window.switchTab("add")],
  ["Stats", () => window.switchTab("stats")],
  ["Stats ADN", () => { window.switchTab("stats"); window.setStatsSubTab("dna"); }],
  ["Stats rythme", () => window.setStatsSubTab("rhythm")],
  ["Stats catalogue", () => window.setStatsSubTab("catalog")],
  ["Stats notes", () => window.setStatsSubTab("ratings")],
  ["Fiche livre", () => window.openBookDetailModal(window.state.books[0].id, "info")],
  ["Fiche évaluation", () => window.openBookDetailModal(window.state.books[0].id, "eval")],
  ["Fiche notes", () => window.openBookDetailModal(window.state.books[0].id, "notes")],
  ["Session manuelle", () => window.openManualSessionModal(window.state.books[0].id)],
  ["Objectifs", () => window.openGoalsModal()],
  ["Compte", () => window.openAccountModal()],
  ["Administration", () => window.openAdminModal()],
  ["Stats résumé", () => { window.closeModal(); window.switchTab("stats"); window.setStatsSubTab("summary"); }],
  ["Confirmation", () => { window.STATOME_UI.confirmDialog("Test ?"); document.getElementById("ui-dialog").close(); }],
  ["Toast", () => window.STATOME_UI.toast("Bonjour", "success")]
];

for (const [name, fn] of SCREENS) {
  test(`écran ${name} sans erreur JS`, async () => {
    const { page, errors } = ctx;
    const before = errors.length;
    await page.evaluate(fn);
    await wait(250);
    assert.deepEqual(errors.slice(before), []);
  });
}
