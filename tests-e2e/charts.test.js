import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, login, setOffline, wait } from "./helpers.js";

let ctx;
before(async () => { ctx = await launch(); await login(ctx.page); });
after(async () => { await setOffline(false); await ctx.browser.close(); });

test("Stats Rythme / Genres / Notes : graphiques affichés sans connexion, détail au toucher", async () => {
  const { page, errors } = ctx;
  await setOffline(true);
  const r = await page.evaluate(async () => {
    const out = {};
    for (const tab of ["rhythm", "catalog", "ratings"]) {
      window.switchTab("stats");
      window.setStatsSubTab(tab);
      await new Promise((res) => setTimeout(res, 150));
      const box = document.getElementById("stats-subview-container");
      out[tab] = {
        charts: box.querySelectorAll(".ch-wrap, .ch-radar, .ch-empty").length,
        offlineMsg: /indisponibles hors-ligne/.test(box.innerText),
        external: [...document.scripts].some((s) => /plot\.ly/.test(s.src))
      };
    }
    // toucher une barre affiche les livres concernés
    window.setStatsSubTab("catalog");
    await new Promise((res) => setTimeout(res, 150));
    const bar = document.querySelector("#plot-genres .ch-barh");
    bar.click();
    const tip = document.querySelector(".ch-tip");
    out.detail = tip && !tip.hidden ? tip.innerText : "";
    document.body.click(); // toucher ailleurs referme la bulle
    out.closed = tip.hidden;
    return out;
  });
  await setOffline(false);
  for (const tab of ["rhythm", "catalog", "ratings"]) {
    assert.ok(r[tab].charts >= 2, `${tab} : graphiques présents`);
    assert.equal(r[tab].offlineMsg, false);
    assert.equal(r[tab].external, false, "aucun script externe chargé");
  }
  assert.match(r.detail, /livre/);
  assert.equal(r.closed, true, "toucher ailleurs referme la bulle");
  assert.deepEqual(errors, []);
});
