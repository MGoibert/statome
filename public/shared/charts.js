/**
 * StaTome — Graphiques légers (HTML + SVG), sans bibliothèque externe.
 *
 * Remplace Plotly (3,5 Mo chargés depuis un CDN) : les Stats s'affichent instantanément et fonctionnent hors-ligne.
 * Chaque fonction renvoie une chaîne HTML. Une bulle flottante montre le détail (nombre, livres concernés) :
 * au survol de la souris sur ordinateur, au toucher sur téléphone (toucher ailleurs la referme), au focus au clavier.
 */
(function initStaTomeCharts(root) {
  const esc = (s) => String(s === null || s === undefined ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const PALETTE = ["#818CF8", "#38BDF8", "#34D399", "#FBBF24", "#F472B6", "#A78BFA", "#FB923C", "#2DD4BF", "#E879F9", "#94A3B8"];
  let uid = 0;
  const nextId = () => `ch${Date.now().toString(36)}${(uid++).toString(36)}`;

  /** Plus de zone de détail sous le graphique : la bulle flottante la remplace. */
  function detailBox() {
    return "";
  }
  /** Attributs portant le contenu de la bulle (titre + jusqu'à 5 livres). */
  function detailAttrs(_id, title, lines) {
    const list = lines || [];
    const html = `<b>${esc(title)}</b>${list.length ? `<ul>${list.slice(0, 5).map((l) => `<li>${esc(l)}</li>`).join("")}${list.length > 5 ? `<li class="more">… et ${list.length - 5} autre${list.length - 5 > 1 ? "s" : ""}</li>` : ""}</ul>` : ""}`;
    return `data-tip="${esc(html)}"`;
  }

  // ------------------------------------------------------------------ bulle flottante
  let tipEl = null;
  let pinned = null; // élément touché (téléphone) : la bulle reste jusqu'à un toucher ailleurs
  function tip() {
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.className = "ch-tip";
      tipEl.setAttribute("role", "tooltip");
      tipEl.hidden = true;
      document.body.appendChild(tipEl);
    }
    return tipEl;
  }
  function showTip(el) {
    const t = tip();
    t.innerHTML = el.getAttribute("data-tip") || "";
    t.hidden = false;
    document.querySelectorAll(".ch-wrap .is-picked").forEach((n) => n.classList.remove("is-picked"));
    el.classList.add("is-picked");
    // Au-dessus de l'élément, centrée, sans sortir de l'écran (en dessous s'il n'y a pas la place)
    const r = el.getBoundingClientRect();
    const tw = t.offsetWidth, th = t.offsetHeight, m = 8;
    let x = r.left + r.width / 2 - tw / 2;
    x = Math.max(m, Math.min(window.innerWidth - tw - m, x));
    let y = r.top - th - 10;
    if (y < m) y = Math.min(window.innerHeight - th - m, r.bottom + 10);
    t.style.left = `${Math.round(x + window.scrollX)}px`;
    t.style.top = `${Math.round(y + window.scrollY)}px`;
  }
  function hideTip() {
    if (tipEl) tipEl.hidden = true;
    pinned = null;
    document.querySelectorAll(".ch-wrap .is-picked").forEach((n) => n.classList.remove("is-picked"));
  }
  if (typeof document !== "undefined") {
    const target = (e) => (e.target && e.target.closest ? e.target.closest(".ch-wrap [data-tip]") : null);
    document.addEventListener("pointerover", (e) => {
      if (e.pointerType !== "mouse") return;
      const el = target(e);
      if (el) showTip(el);
    });
    document.addEventListener("pointerout", (e) => {
      if (e.pointerType !== "mouse" || pinned) return;
      const el = target(e);
      if (el && !el.contains(e.relatedTarget)) hideTip();
    });
    document.addEventListener("click", (e) => {
      const el = target(e);
      if (el) {
        if (pinned === el) { hideTip(); return; }
        showTip(el);
        pinned = el;
      } else if (pinned || (tipEl && !tipEl.hidden)) {
        hideTip();
      }
    });
    document.addEventListener("focusin", (e) => { const el = target(e); if (el) showTip(el); });
    document.addEventListener("focusout", (e) => { if (target(e) && !pinned) hideTip(); });
    window.addEventListener("scroll", () => { if (tipEl && !tipEl.hidden) hideTip(); }, { passive: true });
  }
  function show(_id, el) { showTip(el); }

  const empty = (msg) => `<div class="ch-empty">${esc(msg)}</div>`;

  /**
   * Barres horizontales triées. items : [{ label, value, lines?, color? }]
   */
  function barsH(items, { color = "#6366F1", unit = "livre", emptyMsg = "Rien à afficher sur ce périmètre." } = {}) {
    if (!items.length) return empty(emptyMsg);
    const id = nextId();
    const max = Math.max(1, ...items.map((i) => i.value));
    return `<div class="ch-wrap">
      <div class="ch-barsh" role="list">
        ${items.map((i) => `
          <button type="button" class="ch-barh" role="listitem" aria-label="${esc(`${i.label} : ${i.value} ${unit}${i.value > 1 ? "s" : ""}`)}" ${detailAttrs(id, `${i.label} · ${i.value} ${unit}${i.value > 1 ? "s" : ""}`, i.lines)}>
            <span class="ch-barh-label">${esc(i.label)}</span>
            <span class="ch-barh-track"><span class="ch-barh-fill" style="width:${Math.max(3, (i.value / max) * 100)}%;background:${i.color || color};"></span></span>
            <span class="ch-barh-value">${i.value}</span>
          </button>`).join("")}
      </div>
      ${detailBox(id, "Touche une barre pour voir les livres.")}
    </div>`;
  }

  /**
   * Colonnes groupées. groups : [{ label, values: [number…], lines? }], series : [{ name, color, unit }]
   * Chaque série a sa propre échelle (pages et minutes n'ont pas la même unité).
   */
  function columns(groups, series, { emptyMsg = "Pas encore de données." } = {}) {
    if (!groups.length) return empty(emptyMsg);
    const id = nextId();
    const maxBy = series.map((_, s) => Math.max(1, ...groups.map((g) => Number(g.values[s] || 0))));
    return `<div class="ch-wrap">
      <div class="ch-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>
      <div class="ch-cols" style="--n:${groups.length}">
        ${groups.map((g) => {
          const summary = series.map((s, k) => `${s.name} : ${g.values[k]}${s.unit ? ` ${s.unit}` : ""}`);
          const title = g.title || g.label;
          return `
          <button type="button" class="ch-col" aria-label="${esc(`${title} — ${summary.join(", ")}`)}" ${detailAttrs(id, `${title} · ${summary.join(" · ")}`, g.lines)}>
            <span class="ch-col-bars">
              ${series.map((s, k) => `<span class="ch-col-bar" style="height:${Math.max(2, (Number(g.values[k] || 0) / maxBy[k]) * 100)}%;background:${s.color};"></span>`).join("")}
            </span>
            <span class="ch-col-label">${esc(g.label)}</span>
          </button>`;
        }).join("")}
      </div>
      ${detailBox(id, "Touche une colonne pour le détail.")}
    </div>`;
  }

  /** Anneau (donut) avec légende. items : [{ label, value, lines? }] */
  function donut(items, { emptyMsg = "Rien à afficher sur ce périmètre.", maxSlices = 7 } = {}) {
    const all = items.filter((i) => i.value > 0);
    if (!all.length) return empty(emptyMsg);
    let slices = all.slice(0, maxSlices);
    if (all.length > maxSlices) {
      const rest = all.slice(maxSlices);
      slices.push({ label: "Autres", value: rest.reduce((a, i) => a + i.value, 0), lines: rest.map((i) => `${i.label} (${i.value})`) });
    }
    slices = slices.map((s, i) => ({ ...s, color: s.color || PALETTE[i % PALETTE.length] }));
    const total = slices.reduce((a, s) => a + s.value, 0);
    const id = nextId();
    const R = 60, C = 2 * Math.PI * R;
    let off = 0;
    const arcs = slices.map((s) => {
      const len = (s.value / total) * C;
      const arc = `<circle class="ch-arc" cx="80" cy="80" r="${R}" fill="none" stroke="${s.color}" stroke-width="26"
        stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 80 80)"
        tabindex="0" role="button" aria-label="${esc(`${s.label} : ${Math.round((s.value / total) * 100)} %`)}" ${detailAttrs(id, `${s.label} · ${s.value} (${Math.round((s.value / total) * 100)} %)`, s.lines)}></circle>`;
      off += len;
      return arc;
    }).join("");
    return `<div class="ch-wrap ch-donut-wrap">
      <svg class="ch-donut" viewBox="0 0 160 160" role="img" aria-label="Répartition">
        ${arcs}
        <text x="80" y="78" text-anchor="middle" class="ch-donut-total">${total}</text>
        <text x="80" y="98" text-anchor="middle" class="ch-donut-sub">au total</text>
      </svg>
      <div class="ch-donut-legend">
        ${slices.map((s) => `
          <button type="button" class="ch-leg" ${detailAttrs(id, `${s.label} · ${s.value} (${Math.round((s.value / total) * 100)} %)`, s.lines)}>
            <i style="background:${s.color}"></i><span>${esc(s.label)}</span><b>${Math.round((s.value / total) * 100)} %</b>
          </button>`).join("")}
      </div>
      ${detailBox(id, "")}
    </div>`;
  }

  /**
   * Carte proportionnelle colorée (treemap « squarified ») : chaque rectangle a une surface proportionnelle à sa valeur.
   * items : [{ label, value, lines? }] triés du plus grand au plus petit.
   */
  function treemap(items, { emptyMsg = "Aucun tag ni trope renseigné sur ce périmètre.", unit = "livre" } = {}) {
    const data = items.filter((i) => i.value > 0).sort((x, y) => y.value - x.value);
    if (!data.length) return empty(emptyMsg);
    const W = 100, H = 62; // proportions de la zone (largeur 100 %, hauteur fixée en CSS)
    const total = data.reduce((a, i) => a + i.value, 0);
    const areas = data.map((i) => ({ ...i, area: (i.value / total) * W * H }));
    const rects = [];
    let x = 0, y = 0, w = W, h = H;
    const worst = (row, side) => {
      const s = row.reduce((a, r) => a + r.area, 0);
      const mx = Math.max(...row.map((r) => r.area)), mn = Math.min(...row.map((r) => r.area));
      return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
    };
    const layoutRow = (row) => {
      const s = row.reduce((a, r) => a + r.area, 0);
      if (w >= h) { // colonne à gauche
        const cw = s / h;
        let cy = y;
        for (const r of row) { const rh = r.area / cw; rects.push({ ...r, x, y: cy, w: cw, h: rh }); cy += rh; }
        x += cw; w -= cw;
      } else { // ligne en haut
        const rh = s / w;
        let cx = x;
        for (const r of row) { const rw = r.area / rh; rects.push({ ...r, x: cx, y, w: rw, h: rh }); cx += rw; }
        y += rh; h -= rh;
      }
    };
    let row = [];
    for (const item of areas) {
      const side = Math.min(w, h);
      if (row.length === 0 || worst([...row, item], side) <= worst(row, side)) row.push(item);
      else { layoutRow(row); row = [item]; }
    }
    if (row.length) layoutRow(row);
    return `<div class="ch-wrap">
      <div class="ch-treemap" role="list">
        ${rects.map((r, k) => {
          const c = PALETTE[k % PALETTE.length];
          const small = r.w < 14 || r.h < 9;
          const label = `${r.label} · ${r.value} ${unit}${r.value > 1 ? "s" : ""}`;
          const low = r.h < 18;
          return `<button type="button" class="ch-tile${low ? " is-low" : ""}" role="listitem" aria-label="${esc(label)}" ${detailAttrs("", label, r.lines)}
            style="left:${((r.x / W) * 100).toFixed(3)}%;top:${((r.y / H) * 100).toFixed(3)}%;width:${((r.w / W) * 100).toFixed(3)}%;height:${((r.h / H) * 100).toFixed(3)}%;background:${c};">
            ${small ? "" : `<span class="ch-tile-label">${esc(r.label)}</span><span class="ch-tile-value">${r.value}</span>`}
          </button>`;
        }).join("")}
      </div>
    </div>`;
  }

  /** Radar (toile) sur 0–max. axes : [{ label, value }] */
  function radar(axes, { max = 5, color = "#818CF8" } = {}) {
    const n = axes.length;
    const cx = 150, cy = 130, R = 95;
    const pt = (k, r) => {
      const a = -Math.PI / 2 + (2 * Math.PI * k) / n;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    };
    const rings = [1, 2, 3, 4, 5].map((v) => {
      const pts = axes.map((_, k) => pt(k, (v / max) * R).map((x) => x.toFixed(1)).join(",")).join(" ");
      return `<polygon points="${pts}" fill="none" stroke="#334155" stroke-width="1"/>`;
    }).join("");
    const spokes = axes.map((_, k) => { const [x, y] = pt(k, R); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#334155"/>`; }).join("");
    const shape = axes.map((a, k) => pt(k, (Math.min(max, a.value) / max) * R).map((x) => x.toFixed(1)).join(",")).join(" ");
    const labels = axes.map((a, k) => {
      const [x, y] = pt(k, R + 22);
      return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" class="ch-radar-label">${esc(a.label)}<tspan x="${x.toFixed(1)}" dy="14" class="ch-radar-val">${a.value ? a.value.toFixed(2) : "–"}</tspan></text>`;
    }).join("");
    return `<svg class="ch-radar" viewBox="0 0 300 270" role="img" aria-label="${esc(axes.map((a) => `${a.label} ${a.value ? a.value.toFixed(2) : "non noté"}`).join(", "))}">
      ${rings}${spokes}
      <polygon points="${shape}" fill="${color}" fill-opacity="0.3" stroke="${color}" stroke-width="2"/>
      ${labels}
    </svg>`;
  }

  /** Nuage de points avec diagonale « accord parfait ». points : [{ x, y, label }] */
  function scatter(points, { xMin = 2, xMax = 5, yMin = 1, yMax = 5, xLabel = "", yLabel = "" } = {}) {
    if (!points.length) return empty("Pas encore de points.");
    const id = nextId();
    const W = 300, H = 230, L = 36, B = 34, T = 10, Rr = 10;
    const sx = (x) => L + ((x - xMin) / (xMax - xMin)) * (W - L - Rr);
    const sy = (y) => H - B - ((y - yMin) / (yMax - yMin)) * (H - B - T);
    const ticks = (a, b) => { const out = []; for (let v = Math.ceil(a); v <= b; v++) out.push(v); return out; };
    const grid = ticks(xMin, xMax).map((v) => `<line x1="${sx(v)}" y1="${T}" x2="${sx(v)}" y2="${H - B}" stroke="#1e293b"/><text x="${sx(v)}" y="${H - B + 14}" text-anchor="middle" class="ch-axis">${v}</text>`).join("")
      + ticks(yMin, yMax).map((v) => `<line x1="${L}" y1="${sy(v)}" x2="${W - Rr}" y2="${sy(v)}" stroke="#1e293b"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end" class="ch-axis">${v}</text>`).join("");
    const lo = Math.max(xMin, yMin), hi = Math.min(xMax, yMax);
    const diag = `<line x1="${sx(lo)}" y1="${sy(lo)}" x2="${sx(hi)}" y2="${sy(hi)}" stroke="#64748B" stroke-dasharray="5 4"/>`;
    const dots = points.map((p) => `<circle class="ch-dot" cx="${sx(Math.min(xMax, Math.max(xMin, p.x))).toFixed(1)}" cy="${sy(Math.min(yMax, Math.max(yMin, p.y))).toFixed(1)}" r="6"
      tabindex="0" role="button" aria-label="${esc(`${p.label} : communauté ${p.x}, toi ${p.y}`)}" ${detailAttrs(id, p.label, [`Communauté : ${p.x} / 5`, `Ta note : ${p.y} / 5`])}></circle>`).join("");
    return `<div class="ch-wrap">
      <svg class="ch-scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${points.length} livres comparés`)}">
        ${grid}${diag}${dots}
        <text x="${(L + W - Rr) / 2}" y="${H - 4}" text-anchor="middle" class="ch-axis-title">${esc(xLabel)}</text>
        <text x="12" y="${(T + H - B) / 2}" text-anchor="middle" transform="rotate(-90 12 ${(T + H - B) / 2})" class="ch-axis-title">${esc(yLabel)}</text>
      </svg>
      ${detailBox(id, "Touche un point pour voir le livre. Au-dessus de la diagonale : tu as préféré à la moyenne.")}
    </div>`;
  }

  root.STATOME_CHARTS = { barsH, columns, donut, treemap, radar, scatter, show, PALETTE };
})(typeof globalThis !== "undefined" ? globalThis : window);
