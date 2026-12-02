import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => {
  await ctx.page.evaluate(async () => {
    for (const b of window.state.books.filter((x) => x.title === "Série Test Tomes")) await window.apiCall("delete_book", { book_id: b.id });
    await window.syncFromServer(false);
  });
  await ctx.browser.close();
});

const today = () => new Date().toLocaleDateString("en-CA");

async function addSeries(page, n) {
  return page.evaluate(async (count, day) => {
    const issues = Array.from({ length: count }, (_, i) => ({ id: `t${i + 1}`, number: String(i + 1), status: "Terminé", page_count: 192, current_page: 192, finished_at: day, rating: i < 3 ? 5 : null }));
    await window.apiCall("add_book", { title: "Série Test Tomes", author: "Mangaka Test", format: "Série Manga / BD / Comics", page_count: 192, status: "En cours", genres: ["Manga / BD & Graphique"], fantasy_subgenres: ["Manga (Shōnen)"], author_country: "Japon", magazine_issues: issues });
    await window.syncFromServer(false);
    return window.state.books.find((b) => b.title === "Série Test Tomes").id;
  }, n, today());
}

test("Stats Genres : 12 tomes = la série compte UNE fois ; bulle « 12 tomes » ; tailles sans les tomes", async () => {
  const { page, errors } = ctx;
  await addSeries(page, 12);
  const r = await page.evaluate(async () => {
    window.switchTab("stats");
    window.setStatsSubTab("catalog");
    await new Promise((res) => setTimeout(res, 250));
    const bars = [...document.querySelectorAll("#plot-genres .ch-barh")].map((b) => ({ label: b.querySelector(".ch-barh-label").innerText, value: Number(b.querySelector(".ch-barh-value").innerText), tip: b.getAttribute("data-tip") }));
    const manga = bars.find((b) => /Manga/.test(b.label));
    const sizes = document.getElementById("plot-book-sizes").innerText;
    return { manga, sizes, kpi: document.querySelector(".kpi-grid").innerText };
  });
  assert.equal(r.manga.value, 1, "le genre manga compte 1 série, pas 12 tomes");
  assert.match(r.manga.tip, /12 tomes/);
  assert.match(r.sizes, /non compt/, "mention des séries manga exclues des tailles");
  assert.match(r.kpi, /12 tome/);
  assert.deepEqual(errors, []);
});

test("Résumé : « dont 12 tomes de manga / BD » ; réglage désactivé → l'objectif ne compte plus les tomes", async () => {
  const { page } = ctx;
  const read = () => page.evaluate(async () => {
    window.switchTab("stats");
    window.setStatsSubTab("summary");
    await new Promise((res) => setTimeout(res, 250));
    const t = document.getElementById("stats-subview-container").innerText;
    return { ring: t, goal: window.evaluateGoalItem ? window.evaluateGoalItem(window.state.goals.config.items.find((i) => i.metric === "books" && i.period === "year")).current : null };
  });
  const on = await read();
  assert.match(on.ring, /dont\s*12\s*tomes? de manga/);
  await page.evaluate(() => window.setCountTomes(false));
  await wait(300);
  await page.evaluate(() => window.closeModal());
  const off = await read();
  assert.match(off.ring, /non compt/);
  if (on.goal !== null) assert.ok(on.goal - off.goal >= 12, `objectif ${on.goal} → ${off.goal}`);
  await page.evaluate(() => window.setCountTomes(true));
  await page.evaluate(() => window.closeModal());
});

test("Notes : une série = une note (moyenne des tomes notés), pas 12 notes", async () => {
  const { page } = ctx;
  const r = await page.evaluate(async () => {
    window.switchTab("stats");
    window.setStatsSubTab("ratings");
    await new Promise((res) => setTimeout(res, 250));
    const t = document.getElementById("stats-subview-container").innerText;
    const rated = window.state.books.filter((b) => Number(b.rating_global) > 0).length;
    return { t, rated };
  });
  // 3 tomes à 5 → une seule note de 5 pour la série, comptée une fois dans « livres notés »
  const m = r.t.match(/sur (\d+) livre\(s\) noté/);
  assert.ok(m, r.t.slice(0, 300));
  assert.ok(Number(m[1]) <= r.rated + 1, `notés : ${m[1]}`);
});

test("Résumé : « Coup de cœur » et « Genre de l'année » comptent la série une fois (pas un tome)", async () => {
  const { page } = ctx;
  // la série de test a 12 tomes terminés aujourd'hui, 3 notés 5 : elle doit sortir en coup de cœur sous son nom de série
  const r = await page.evaluate(async () => {
    window.switchTab("stats");
    window.setStatsSubTab("summary");
    await new Promise((res) => setTimeout(res, 300));
    const cards = [...document.querySelectorAll("#stats-subview-container .highlight")].map((e) => e.innerText.replace(/\s+/g, " "));
    return cards;
  });
  const coup = r.find((c) => /Coup de cœur/i.test(c));
  assert.ok(coup, r.join(" | "));
  assert.match(coup, /Série Test Tomes/);
  assert.doesNotMatch(coup, /T\.\d/, "pas un titre de tome");
  const genre = r.find((c) => /^Genre \d{4}/i.test(c) || /Genre 20/.test(c));
  if (genre && /Manga/.test(genre)) assert.match(genre, /\b1 livre\b/, "la série manga compte 1 livre, pas 12");
});
