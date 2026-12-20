/**
 * StaTome — Stories « Bilan du mois » et « Bilan de l'année » : carrousel de 4 slides 1080×1920 (Story) ou de 6 à 7 slides 1080×1350 (publication Instagram 4:5, redessinées).
 * Les chiffres viennent de `shared/wrapup.js` ; ce fichier ne fait que dessiner (Canvas).
 * Dépend de `export-cards.js` (window.STORY_KIT : chargement des couvertures, carrousel, partage).
 */
(function () {
  const W = 1080;
  const STORY_H = 1920;
  const POST_H = 1350; // publication Instagram 4:5
  let H = STORY_H; // hauteur de l'image en cours de dessin (Story ou publication)
  const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  let TOTAL = 4; // nombre de slides du carrousel en cours

  const THEMES = {
    indigo: { a: "#818CF8", b: "#C4B5FD", glow: "99,102,241", label: "#C7D2FE" },
    teal: { a: "#2DD4BF", b: "#7DD3FC", glow: "20,184,166", label: "#99F6E4" },
    pink: { a: "#F472B6", b: "#E879F9", glow: "217,70,239", label: "#FBCFE8" },
    amber: { a: "#FBBF24", b: "#FB7185", glow: "245,158,11", label: "#FDE68A" }
  };

  // ------------------------------------------------------------------ primitives
  const font = (ctx, weight, size) => { ctx.font = `${weight} ${size}px ${FONT}`; };

  function text(ctx, str, x, y, { size = 32, weight = 600, color = "#F8FAFC", align = "left", spacing = 0 } = {}) {
    ctx.save();
    font(ctx, weight, size);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    try { ctx.letterSpacing = `${spacing}px`; } catch {}
    ctx.fillText(String(str), x, y);
    ctx.restore();
  }

  function fit(ctx, str, maxW, weight, size, minSize = 18) {
    let s = size;
    ctx.save();
    font(ctx, weight, s);
    while (ctx.measureText(str).width > maxW && s > minSize) { s -= 2; font(ctx, weight, s); }
    ctx.restore();
    return s;
  }

  /** Texte tronqué avec « … » pour tenir dans maxW. */
  /** Tronque proprement : le texte entier s'il tient, sinon le plus long début suivi de « … » qui tienne dans maxW. */
  function ellipsize(ctx, str, maxW, weight, size) {
    ctx.save();
    font(ctx, weight, size);
    const full = String(str);
    let out = full;
    if (ctx.measureText(full).width > maxW) {
      let s = full;
      while (s.length > 1 && ctx.measureText(`${s.trimEnd()}…`).width > maxW) s = s.slice(0, -1);
      out = `${s.trimEnd()}…`;
    }
    ctx.restore();
    return out;
  }

  function rr(ctx, x, y, w, h, r) {
    const K = window.STORY_KIT;
    K.drawRoundedRect(ctx, x, y, w, h, r);
  }

  function card(ctx, x, y, w, h, { r = 34, fill = "rgba(255,255,255,0.065)", stroke = "rgba(255,255,255,0.13)" } = {}) {
    ctx.save();
    rr(ctx, x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function pill(ctx, label, cx, cy, { size = 28, weight = 700, fg = "#F8FAFC", bg = "rgba(255,255,255,0.1)", border = "rgba(255,255,255,0.18)", padX = 26, h = 56 } = {}) {
    ctx.save();
    font(ctx, weight, size);
    const w = Math.ceil(ctx.measureText(label).width) + padX * 2;
    rr(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(label, cx, cy + size * 0.35);
    ctx.restore();
    return w;
  }

  function hueOf(str) {
    let h = 7;
    for (const ch of String(str || "")) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  }

  /** Couverture : image recadrée, sinon tuile colorée portant le titre. */
  function cover(ctx, img, x, y, w, h, r, title, rating) {
    ctx.save();
    rr(ctx, x, y, w, h, r);
    ctx.clip();
    if (img) {
      const ir = img.width / img.height;
      const br = w / h;
      let dw = w, dh = h, dx = x, dy = y;
      if (ir > br) { dw = h * ir; dx = x - (dw - w) / 2; } else { dh = w / ir; dy = y - (dh - h) / 2; }
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      const hue = hueOf(title);
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, `hsl(${hue} 42% 34%)`);
      g.addColorStop(1, `hsl(${(hue + 45) % 360} 48% 18%)`);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.textAlign = "center";
      if (w < 90) {
        // Trop petite pour un titre lisible : les initiales des mots significatifs
        const initials = String(title || "").split(/\s+/).filter((t) => t.length > 2 || /^\d+$/.test(t)).map((t) => t[0]).join("").slice(0, 3).toUpperCase() || String(title || "").slice(0, 2).toUpperCase();
        font(ctx, 800, Math.round(w * 0.38));
        ctx.fillText(initials, x + w / 2, y + h / 2 + Math.round(w * 0.13));
      } else {
        font(ctx, 800, Math.max(18, Math.round(w * 0.13)));
        window.STORY_KIT.wrapText(ctx, title || "", x + w / 2, y + h / 2 - 10, w - 24, Math.max(22, Math.round(w * 0.16)), 4);
      }
    }
    ctx.restore();
    ctx.save();
    rr(ctx, x, y, w, h, r);
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    if (rating > 0) {
      const label = `★ ${String(rating).replace(".", ",")}`;
      ctx.save();
      font(ctx, 800, Math.max(20, Math.round(w * 0.1)));
      const bw = ctx.measureText(label).width + 22;
      const bh = Math.max(34, Math.round(w * 0.14));
      rr(ctx, x + w - bw - 8, y + h - bh - 8, bw, bh, bh / 2);
      ctx.fillStyle = "rgba(8,12,24,0.88)";
      ctx.fill();
      ctx.fillStyle = "#FBBF24";
      ctx.textAlign = "center";
      ctx.fillText(label, x + w - bw / 2 - 8, y + h - bh / 2 - 8 + Math.max(20, Math.round(w * 0.1)) * 0.35);
      ctx.restore();
    }
  }

  // ------------------------------------------------------------------ cadre commun
  function newSlide(theme, index, total = TOTAL) {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    const t = THEMES[theme];

    const base = ctx.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0, "#101a3a");
    base.addColorStop(0.55, "#0B1226");
    base.addColorStop(1, "#070B18");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);

    const g1 = ctx.createRadialGradient(130, 120, 10, 130, 120, 820);
    g1.addColorStop(0, `rgba(${t.glow},0.58)`);
    g1.addColorStop(1, `rgba(${t.glow},0)`);
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    const g2 = ctx.createRadialGradient(W - 90, H - 260, 10, W - 90, H - 260, 760);
    g2.addColorStop(0, `rgba(${t.glow},0.28)`);
    g2.addColorStop(1, `rgba(${t.glow},0)`);
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // Fine bande d'accent en haut
    const bar = ctx.createLinearGradient(0, 0, W, 0);
    bar.addColorStop(0, t.a);
    bar.addColorStop(1, t.b);
    ctx.fillStyle = bar;
    ctx.fillRect(0, 0, W, 10);

    // Points d'avancement
    for (let i = 0; i < total; i++) {
      const on = i === index;
      rr(ctx, 70 + i * 52, 70, on ? 40 : 26, 10, 5);
      ctx.fillStyle = on ? t.a : "rgba(255,255,255,0.22)";
      ctx.fill();
    }
    return { canvas, ctx, t };
  }

  function heading(ctx, t, kicker, title) {
    text(ctx, kicker, W / 2, 150, { size: 30, weight: 800, color: t.label, align: "center", spacing: 7 });
    text(ctx, title, W / 2, 238, { size: 76, weight: 900, align: "center" });
  }

  function footer(ctx, t, logo, right) {
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(70, H - 150);
    ctx.lineTo(W - 70, H - 150);
    ctx.stroke();
    ctx.restore();
    if (logo) {
      ctx.save();
      rr(ctx, 70, H - 118, 58, 58, 14);
      ctx.clip();
      ctx.drawImage(logo, 70, H - 118, 58, 58);
      ctx.restore();
    }
    text(ctx, "StaTome", logo ? 146 : 70, H - 76, { size: 40, weight: 900 });
    text(ctx, right, W - 70, H - 96, { size: 27, weight: 600, color: "#94A3B8", align: "right" });
    text(ctx, "statome.com", W - 70, H - 52, { size: 30, weight: 800, color: "#A5B4FC", align: "right" });
  }

  function gradientText(ctx, str, x, y, size, t) {
    ctx.save();
    font(ctx, 900, size);
    const w = ctx.measureText(str).width;
    const g = ctx.createLinearGradient(x - w / 2, y - size, x + w / 2, y);
    g.addColorStop(0, "#FFFFFF");
    g.addColorStop(0.55, t.b);
    g.addColorStop(1, t.a);
    ctx.fillStyle = g;
    ctx.textAlign = "center";
    ctx.shadowColor = `rgba(${t.glow},0.55)`;
    ctx.shadowBlur = 50;
    ctx.fillText(str, x, y);
    ctx.restore();
  }

  const plural = (n, one, many) => (n > 1 ? many : one);
  const fr = (n) => String(n).replace(".", ",");
  const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min} min`);

  // ------------------------------------------------------------------ slides
  function slideOverview(w, imgs, logo) {
    const { ctx, canvas, t } = newSlide("indigo", 0);
    heading(ctx, t, w.mode === "month" ? `BILAN DE ${w.shortLabel.toUpperCase()}` : "BILAN DE L'ANNÉE", w.label);

    // Hero : nombre de livres
    gradientText(ctx, String(w.count), W / 2, 560, w.count >= 100 ? 300 : 380, t);
    text(ctx, plural(w.count, "livre lu", "livres lus"), W / 2, 650, { size: 68, weight: 800, align: "center" });
    if (w.tomeCount > 0) {
      text(ctx, `dont ${w.tomeCount} ${plural(w.tomeCount, "tome", "tomes")} de manga / BD`, W / 2, 696, { size: 28, weight: 600, color: "#CBD5E1", align: "center" });
    }

    // Comparaison avec la période précédente
    if (w.prevCount > 0 || w.count > 0) {
      const d = w.deltaBooks;
      const label = d > 0 ? `+${d} par rapport à ${w.prevLabel}` : (d < 0 ? `${d} par rapport à ${w.prevLabel}`.replace("-", "−") : `Autant qu'en ${w.prevLabel}`);
      pill(ctx, label, W / 2, 735, d > 0
        ? { fg: "#6EE7B7", bg: "rgba(16,185,129,0.16)", border: "rgba(16,185,129,0.5)" }
        : (d < 0 ? { fg: "#FCD34D", bg: "rgba(245,158,11,0.14)", border: "rgba(245,158,11,0.45)" } : {}));
    }

    // Trois chiffres clés
    const tiles = [
      { v: w.pages.toLocaleString("fr-FR"), l: "pages" },
      w.chrono ? { v: hm(w.minutes), l: "de lecture" } : { v: String(w.genreCount), l: plural(w.genreCount, "genre", "genres") },
      { v: w.avgRating ? `${fr(w.avgRating)}★` : "–", l: "note moyenne" }
    ];
    const tw = 300, tg = 30, tx = (W - (tw * 3 + tg * 2)) / 2;
    tiles.forEach((k, i) => {
      const x = tx + i * (tw + tg);
      card(ctx, x, 810, tw, 150, { r: 30 });
      text(ctx, k.v, x + tw / 2, 890, { size: fit(ctx, k.v, tw - 30, 900, 58), weight: 900, align: "center" });
      text(ctx, k.l, x + tw / 2, 936, { size: 26, weight: 600, color: "#94A3B8", align: "center" });
    });

    // Mosaïque des couvertures
    const list = w.books.slice(0, w.mode === "year" ? 10 : 8);
    if (list.length > 0) {
      const cols = list.length <= 3 ? list.length : (list.length <= 6 ? 3 : (list.length <= 8 ? 4 : 5));
      const gap = 22, areaW = 960, areaH = 520;
      let cw = Math.min(list.length === 1 ? 300 : 260, Math.floor((areaW - gap * (cols - 1)) / cols));
      const rows = Math.ceil(list.length / cols);
      let ch = Math.round(cw * 1.5);
      if (rows * ch + (rows - 1) * gap > areaH) { ch = Math.floor((areaH - (rows - 1) * gap) / rows); cw = Math.round(ch / 1.5); }
      const totalW = cols * cw + (cols - 1) * gap;
      const x0 = (W - totalW) / 2;
      const totalH = rows * ch + (rows - 1) * gap;
      const y0 = 1010 + (areaH - totalH) / 2;
      list.forEach((b, i) => {
        const c = i % cols, r = Math.floor(i / cols);
        const inRow = r === rows - 1 ? list.length - r * cols : cols;
        const rowOffset = r === rows - 1 ? ((cols - inRow) * (cw + gap)) / 2 : 0;
        cover(ctx, imgs[b.cover_url], x0 + rowOffset + c * (cw + gap), y0 + r * (ch + gap), cw, ch, 16, b.title, Number(b.rating_global));
      });
      if (w.books.length > list.length) {
        text(ctx, `+ ${w.books.length - list.length} autre${w.books.length - list.length > 1 ? "s" : ""}`, W - 80, 1010 + areaH + 36, { size: 26, weight: 700, color: "#94A3B8", align: "right" });
      }
    } else {
      text(ctx, "Aucun livre terminé sur cette période", W / 2, 1250, { size: 36, weight: 700, color: "#64748B", align: "center" });
    }

    // Coup de cœur
    const fav = w.favorite;
    if (fav) {
      card(ctx, 70, 1585, W - 140, 170, { r: 34, fill: `rgba(${t.glow},0.2)`, stroke: `rgba(${t.glow},0.55)` });
      cover(ctx, imgs[fav.cover_url], 100, 1605, 90, 130, 12, fav.title, 0);
      text(ctx, "COUP DE CŒUR", 220, 1650, { size: 24, weight: 800, color: "#FBBF24", spacing: 4 });
      text(ctx, ellipsize(ctx, fav.title, 740, 900, 40), 220, 1702, { size: 40, weight: 900 });
      const review = String(fav.final_review || "").replace(/\s+/g, " ").trim();
      const sub = review ? `« ${review.slice(0, 54)}${review.length > 54 ? "…" : ""} »` : `${fav.author || ""}${Number(fav.rating_global) > 0 ? ` · ★ ${fr(fav.rating_global)}/5` : ""}`;
      text(ctx, ellipsize(ctx, sub, 740, 500, 27), 220, 1740, { size: 27, weight: 500, color: "#CBD5E1" });
    }
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  function slideRhythm(w, imgs, logo, dayCovers) {
    const { ctx, canvas, t } = newSlide("teal", 1);
    heading(ctx, t, "TON RYTHME", w.mode === "month" ? `Ton ${w.shortLabel}` : `Ton année`);

    if (w.mode === "month") {
      const [yy, mm] = w.prefix.split("-").map(Number);
      const daysInMonth = new Date(yy, mm, 0).getDate();
      const firstDow = (new Date(yy, mm - 1, 1).getDay() + 6) % 7;
      const pad = 60, gap = 9;
      const cw = Math.floor((W - pad * 2 - gap * 6) / 7);
      const ch = 100;
      const y0 = 340;
      "LMMJVSD".split("").forEach((d, i) => text(ctx, d, pad + i * (cw + gap) + cw / 2, y0 - 16, { size: 24, weight: 800, color: "#5EEAD4", align: "center" }));
      const maxMin = Math.max(1, ...Object.values(w.dayMinutes || {}));
      for (let d = 1; d <= daysInMonth; d++) {
        const key = `${w.prefix}-${String(d).padStart(2, "0")}`;
        const idx = firstDow + d - 1;
        const x = pad + (idx % 7) * (cw + gap);
        const y = y0 + Math.floor(idx / 7) * (ch + gap);
        const mins = (w.dayMinutes || {})[key] || 0;
        const read = Boolean((w.dayRead || {})[key]);
        const url = dayCovers[key];
        // Case teintée selon le temps lu ce jour-là (teinte fixe pour une lecture notée sans chrono) ; petite couverture du livre lu
        const a = mins > 0 ? 0.25 + 0.55 * Math.min(1, mins / maxMin) : 0.45;
        card(ctx, x, y, cw, ch, { r: 14, fill: read ? `rgba(45,212,191,${a})` : "rgba(255,255,255,0.045)", stroke: read ? "rgba(94,234,212,0.7)" : "rgba(255,255,255,0.07)" });
        if (read && url && imgs[url]) cover(ctx, imgs[url], x + cw - 50, y + ch - 70, 40, 60, 6, "", 0);
        text(ctx, String(d), x + 12, y + 31, { size: 24, weight: 800, color: read ? "#FFFFFF" : "#64748B" });
        if (mins > 0) text(ctx, `${Math.round(mins)}'`, x + 12, y + ch - 14, { size: 20, weight: 700, color: "rgba(255,255,255,0.85)" });
      }
    } else {
      const m = w.months;
      const maxB = Math.max(1, ...m.map((x) => x.books));
      card(ctx, 60, 330, W - 120, 700, { r: 36 });
      const bw = 58, bg = (W - 120 - 70 - bw * 12) / 11, bx0 = 95;
      m.forEach((x, i) => {
        const bx = bx0 + i * (bw + bg);
        const bh = Math.round((x.books / maxB) * 470);
        const by = 930 - bh;
        const best = w.bestMonth && w.bestMonth.m === x.m && x.books > 0;
        const g = ctx.createLinearGradient(0, by, 0, 930);
        g.addColorStop(0, best ? "#FDE68A" : t.b);
        g.addColorStop(1, best ? "#F59E0B" : t.a);
        rr(ctx, bx, bh > 0 ? by : 922, bw, bh > 0 ? bh : 8, 14);
        ctx.fillStyle = x.books > 0 ? g : "rgba(255,255,255,0.12)";
        ctx.fill();
        if (x.books > 0) text(ctx, String(x.books), bx + bw / 2, by - 14, { size: 30, weight: 900, align: "center", color: best ? "#FDE68A" : "#F8FAFC" });
        text(ctx, x.label, bx + bw / 2, 980, { size: 21, weight: 700, color: best ? "#FDE68A" : "#94A3B8", align: "center" });
      });
      text(ctx, "Livres terminés par mois", W / 2, 400, { size: 28, weight: 700, color: "#94A3B8", align: "center" });
    }

    if (!w.tracked) { footer(ctx, t, logo, w.label); return canvas; } // aucune lecture notée : ni série, ni jours, ni sessions
    const topY = w.mode === "month" ? 1030 : 1075;
    // Série et jours actifs
    const half = (W - 140 - 28) / 2;
    card(ctx, 70, topY, half, 200, { fill: `rgba(${t.glow},0.18)`, stroke: `rgba(${t.glow},0.5)` });
    text(ctx, "MEILLEURE SÉRIE", 70 + 34, topY + 52, { size: 22, weight: 800, color: t.label, spacing: 3 });
    text(ctx, `${w.bestStreak}`, 70 + 34, topY + 148, { size: 100, weight: 900 });
    text(ctx, plural(w.bestStreak, "jour de suite", "jours de suite"), 70 + 34 + (String(w.bestStreak).length * 58) + 20, topY + 146, { size: 28, weight: 700, color: "#CBD5E1" });
    card(ctx, 70 + half + 28, topY, half, 200);
    text(ctx, "JOURS DE LECTURE", 70 + half + 28 + 34, topY + 52, { size: 22, weight: 800, color: t.label, spacing: 3 });
    text(ctx, `${w.activeDays}`, 70 + half + 28 + 34, topY + 148, { size: 100, weight: 900 });
    text(ctx, `sur ${w.elapsedDays}`, 70 + half + 28 + 34 + (String(w.activeDays).length * 58) + 20, topY + 146, { size: 28, weight: 700, color: "#CBD5E1" });

    // Jours de la semaine
    const wy = topY + 230;
    card(ctx, 70, wy, W - 140, 250);
    text(ctx, "TES JOURS DE LECTURE", 104, wy + 52, { size: 22, weight: 800, color: t.label, spacing: 3 });
    const names = ["L", "M", "M", "J", "V", "S", "D"];
    const maxW = Math.max(1, ...w.weekday);
    const best = w.weekday.indexOf(Math.max(...w.weekday));
    const barW = 70, barGap = (W - 140 - 68 - barW * 7) / 6;
    w.weekday.forEach((v, i) => {
      const bx = 104 + i * (barW + barGap);
      const bh = Math.max(8, Math.round((v / maxW) * 120));
      rr(ctx, bx, wy + 188 - bh, barW, bh, 14);
      ctx.fillStyle = i === best && v > 0 ? t.a : "rgba(255,255,255,0.2)";
      ctx.fill();
      text(ctx, names[i], bx + barW / 2, wy + 230, { size: 24, weight: 800, color: i === best ? t.label : "#94A3B8", align: "center" });
    });

    // Petites stats
    const stats = [
      w.avgSessionMin > 0 ? { v: `${w.avgSessionMin} min`, l: "par session" } : null,
      w.speedPph > 0 ? { v: `${w.speedPph} p/h`, l: "de vitesse" } : null,
      w.peakSlot ? { v: w.peakSlot.label, l: `${w.peakSlot.pct} % ${w.peakSlot.basis === "sessions" ? "des lectures" : "du temps"}` } : null
    ].filter(Boolean);
    const sy = wy + 275;
    const sw = (W - 140 - (stats.length - 1) * 20) / Math.max(1, stats.length);
    stats.forEach((s, i) => {
      const x = 70 + i * (sw + 20);
      card(ctx, x, sy, sw, 130, { r: 28 });
      text(ctx, s.v, x + sw / 2, sy + 70, { size: fit(ctx, s.v, sw - 30, 900, 44), weight: 900, align: "center" });
      text(ctx, s.l, x + sw / 2, sy + 108, { size: 23, weight: 600, color: "#94A3B8", align: "center" });
    });
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  function donut(ctx, cx, cy, rOut, rIn, parts) {
    const total = parts.reduce((a, p) => a + p.count, 0) || 1;
    let a0 = -Math.PI / 2;
    parts.forEach((p) => {
      const a1 = a0 + (p.count / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, a0 + 0.02, a1 - 0.02);
      ctx.arc(cx, cy, rIn, a1 - 0.02, a0 + 0.02, true);
      ctx.closePath();
      ctx.fillStyle = p.color;
      ctx.fill();
      a0 = a1;
    });
  }

  function slideUniverse(w, imgs, logo, at = 2) {
    const { ctx, canvas, t } = newSlide("pink", at);
    heading(ctx, t, "TES UNIVERS", "Ce que tu as lu");

    if (w.genres.length > 0) {
      card(ctx, 70, 310, W - 140, 470, { r: 40 });
      donut(ctx, 290, 545, 170, 104, w.genres);
      text(ctx, String(w.genreCount), 290, 566, { size: 84, weight: 900, align: "center" });
      text(ctx, plural(w.genreCount, "genre", "genres"), 290, 610, { size: 26, weight: 700, color: "#94A3B8", align: "center" });
      const legendTop = 545 - ((Math.min(w.genres.length, 6) - 1) * 62) / 2 + 10;
      w.genres.slice(0, 6).forEach((g, i) => {
        const y = legendTop + i * 62;
        ctx.beginPath();
        ctx.arc(520, y - 9, 12, 0, Math.PI * 2);
        ctx.fillStyle = g.color;
        ctx.fill();
        text(ctx, ellipsize(ctx, g.name, 330, 700, 31), 548, y, { size: 31, weight: 700 });
        text(ctx, `${g.pct} %`, W - 110, y, { size: 31, weight: 900, color: g.color, align: "right" });
      });
    } else {
      card(ctx, 70, 310, W - 140, 200);
      text(ctx, "Pas encore de genre sur cette période", W / 2, 420, { size: 34, weight: 700, color: "#64748B", align: "center" });
    }

    // Auteurs
    const ay = 815;
    card(ctx, 70, ay, W - 140, 350);
    text(ctx, "AUTEURS LES PLUS LUS", 104, ay + 58, { size: 24, weight: 800, color: t.label, spacing: 3 });
    if (w.topAuthors.length > 0) {
      w.topAuthors.forEach((a, i) => {
        const y = ay + 138 + i * 84;
        ctx.beginPath();
        ctx.arc(140, y - 12, 28, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? "#FBBF24" : "rgba(255,255,255,0.14)";
        ctx.fill();
        text(ctx, String(i + 1), 140, y - 1, { size: 30, weight: 900, color: i === 0 ? "#1E1B4B" : "#F8FAFC", align: "center" });
        text(ctx, ellipsize(ctx, a.name, a.tomes > 0 ? 450 : 600, 800, 38), 192, y, { size: 38, weight: 800 });
        const detail = a.tomes > 0 ? `${a.count} ${plural(a.count, "œuvre", "œuvres")} · ${a.tomes} ${plural(a.tomes, "tome", "tomes")}` : `${a.count} ${plural(a.count, "livre", "livres")}`;
        text(ctx, detail, W - 104, y, { size: 30, weight: 700, color: "#CBD5E1", align: "right" });
      });
    } else {
      text(ctx, "Aucun auteur à mettre en avant", 104, ay + 150, { size: 30, weight: 600, color: "#64748B" });
    }

    // Sous-genres
    const sy = ay + 380;
    const sizeTotal = w.sizes.court + w.sizes.moyen + w.sizes.long + w.sizes.pave;
    if (w.subgenres.length === 0 && sizeTotal > 0) {
      card(ctx, 70, sy, W - 140, 230);
      text(ctx, "LA TAILLE DE TES LIVRES", 104, sy + 58, { size: 24, weight: 800, color: t.label, spacing: 3 });
      const bars = [["Court", w.sizes.court, "< 300 p."], ["Moyen", w.sizes.moyen, "300–499"], ["Long", w.sizes.long, "500–799"], ["Pavé", w.sizes.pave, "800 +"]];
      const maxS = Math.max(1, ...bars.map((b) => b[1]));
      const bw2 = 190, gap2 = (W - 140 - 68 - bw2 * 4) / 3;
      bars.forEach(([name, n, sub], i) => {
        const bx = 104 + i * (bw2 + gap2);
        const bh = Math.max(8, Math.round((n / maxS) * 80));
        rr(ctx, bx, sy + 172 - bh, bw2, bh, 14);
        ctx.fillStyle = n > 0 ? t.a : "rgba(255,255,255,0.14)";
        ctx.fill();
        text(ctx, `${name} · ${n}`, bx + bw2 / 2, sy + 207, { size: 24, weight: 800, align: "center" });
      });
    }
    // Nuances : étiquettes sur 2 lignes maximum, jamais plus larges que la carte ; le surplus devient « +N »
    let subCardH = 200;
    if (w.subgenres.length > 0) {
      const left = 104, right = W - 104, rowH = 66, maxRows = 2;
      const measure = (label) => { ctx.save(); font(ctx, 700, 29); const m = ctx.measureText(label).width + 52; ctx.restore(); return m; };
      const items = w.subgenres.map((s) => {
        const raw = `${s.name}${s.count > 1 ? ` · ${s.count}` : ""}`;
        const label = ellipsize(ctx, raw, right - left - 52, 700, 29);
        return { label, pw: measure(label) };
      });
      // Placement ligne par ligne ; ce qui ne rentre pas dans les 2 lignes est compté dans une pastille « +N »
      const place = (list, extra) => {
        const out = [];
        let x = left, row = 0;
        for (const it of list.concat(extra ? [extra] : [])) {
          if (x + it.pw > right) { row++; x = left; }
          if (row >= maxRows) return null;
          out.push({ ...it, x, row });
          x += it.pw + 14;
        }
        return out;
      };
      let shown = items.length;
      let placed = place(items, null);
      while (!placed && shown > 1) {
        shown--;
        const more = { label: `+${items.length - shown}`, pw: measure(`+${items.length - shown}`) };
        placed = place(items.slice(0, shown), more);
      }
      if (!placed) placed = place(items.slice(0, 1), null) || [];
      const rows = placed.reduce((m, it) => Math.max(m, it.row + 1), 1);
      subCardH = 134 + rows * rowH;
      card(ctx, 70, sy, W - 140, subCardH);
      text(ctx, "TES NUANCES", 104, sy + 58, { size: 24, weight: 800, color: t.label, spacing: 3 });
      placed.forEach((it) => {
        pill(ctx, it.label, it.x + it.pw / 2, sy + 125 + it.row * rowH, { size: 29, bg: `rgba(${t.glow},0.22)`, border: `rgba(${t.glow},0.6)`, fg: "#FBCFE8", h: 54 });
      });
    }

    // Formats, pays, taille
    const ty = w.subgenres.length > 0 ? sy + subCardH + 30 : (sizeTotal > 0 ? sy + 260 : sy);
    const fmtTotal = Math.max(1, w.formats.paper + w.formats.ebook + w.formats.audio + w.formats.graphic);
    const fmtMain = Object.entries({ Papier: w.formats.paper, Liseuse: w.formats.ebook, Audio: w.formats.audio, "Manga / BD": w.formats.graphic }).sort((a, b) => b[1] - a[1])[0];
    const tilesInfo = [
      { v: fmtMain && fmtMain[1] > 0 ? `${Math.round((fmtMain[1] / fmtTotal) * 100)} %` : "–", l: fmtMain && fmtMain[1] > 0 ? fmtMain[0].toLowerCase() : "format", c: "#38BDF8" },
      w.countries.length > 0 ? { v: String(w.countries.length), l: plural(w.countries.length, "pays d'auteur", "pays d'auteurs"), c: "#34D399" } : null,
      { v: w.avgPages > 0 ? String(w.avgPages) : "–", l: "pages par livre", c: "#FBBF24" }
    ].filter(Boolean);
    const infoW = (W - 140 - (tilesInfo.length - 1) * 20) / tilesInfo.length;
    tilesInfo.forEach((k, i) => {
      const x = 70 + i * (infoW + 20);
      card(ctx, x, ty, infoW, 200, { r: 32 });
      text(ctx, k.v, x + infoW / 2, ty + 106, { size: fit(ctx, k.v, infoW - 30, 900, 78), weight: 900, color: k.c, align: "center" });
      text(ctx, k.l, x + infoW / 2, ty + 157, { size: 26, weight: 700, color: "#CBD5E1", align: "center" });
    });
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  function slideHighlights(w, imgs, logo, archetype, at = 3) {
    const { ctx, canvas, t } = newSlide("amber", at);
    heading(ctx, t, "TEMPS FORTS", w.mode === "month" ? `${w.label}` : "Le palmarès");

    // Podium (le n°1 au centre, plus grand)
    const pod = w.podium;
    if (pod.length > 0) {
      const slots = pod.length === 1
        ? [{ b: pod[0], rank: 1, cx: W / 2, cw: 280 }]
        : (pod.length === 2
          ? [{ b: pod[1], rank: 2, cx: W / 2 + 170, cw: 220 }, { b: pod[0], rank: 1, cx: W / 2 - 170, cw: 270 }]
          : [{ b: pod[1], rank: 2, cx: 205, cw: 220 }, { b: pod[0], rank: 1, cx: W / 2, cw: 290 }, { b: pod[2], rank: 3, cx: W - 205, cw: 220 }]);
      slots.forEach((s) => {
        const ch = Math.round(s.cw * 1.5);
        const bottom = 740;
        const x = s.cx - s.cw / 2, y = bottom - ch;
        cover(ctx, imgs[s.b.cover_url], x, y, s.cw, ch, 18, s.b.title, Number(s.b.rating_global));
        const col = s.rank === 1 ? "#FBBF24" : (s.rank === 2 ? "#CBD5E1" : "#FB923C");
        ctx.beginPath();
        ctx.arc(x + 4, y + 4, 34, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        text(ctx, String(s.rank), x + 4, y + 17, { size: 40, weight: 900, color: "#1E1B4B", align: "center" });
        text(ctx, ellipsize(ctx, s.b.title, s.cw + 40, 800, 26), s.cx, bottom + 44, { size: 26, weight: 800, align: "center" });
      });
    } else {
      card(ctx, 70, 330, W - 140, 300);
      text(ctx, "Termine un livre pour remplir ton podium", W / 2, 490, { size: 34, weight: 700, color: "#64748B", align: "center" });
    }

    // Records
    const records = [];
    if (w.biggest) records.push({ k: "PLUS GROS PAVÉ", v: `${w.biggest.page_count} pages`, s: w.biggest.title });
    if (w.longest && Number(w.longest.duration_minutes) >= 5) records.push({ k: "PLUS LONGUE SESSION", v: hm(Math.round(w.longest.duration_minutes)), s: w.longest.book_title || "" });
    if (w.bestDay && w.bestDay.pages > 0) {
      const [yy, mm, dd] = w.bestDay.date.split("-").map(Number);
      records.push({ k: "PLUS GROSSE JOURNÉE", v: `${w.bestDay.pages} pages`, s: new Date(yy, mm - 1, dd).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) });
    }
    if (w.fastest) records.push({ k: "LECTURE EXPRESS", v: `${w.fastest.days} ${plural(w.fastest.days, "jour", "jours")}`, s: w.fastest.title });
    const ry = 850;
    const rowH = 124;
    records.slice(0, 4).forEach((r, i) => {
      const y = ry + i * (rowH + 14);
      card(ctx, 70, y, W - 140, rowH, { r: 30 });
      rr(ctx, 70, y + 18, 8, rowH - 36, 4);
      ctx.fillStyle = i % 2 ? t.b : t.a;
      ctx.fill();
      text(ctx, r.k, 108, y + 44, { size: 21, weight: 800, color: t.label, spacing: 3 });
      text(ctx, ellipsize(ctx, r.s, 420, 600, 28), 108, y + 90, { size: 28, weight: 600, color: "#CBD5E1" });
      text(ctx, r.v, W - 104, y + 78, { size: fit(ctx, r.v, 400, 900, 54), weight: 900, align: "right" });
    });

    // Profil de lecteur (ADN)
    const py = ry + Math.min(4, records.length) * (rowH + 14) + 14;
    if (archetype) {
      const g = ctx.createLinearGradient(70, py, W - 70, py + 210);
      g.addColorStop(0, `rgba(${t.glow},0.38)`);
      g.addColorStop(1, "rgba(251,113,133,0.22)");
      card(ctx, 70, py, W - 140, 210, { r: 38, fill: g, stroke: `rgba(${t.glow},0.7)` });
      text(ctx, archetype.emoji || "📚", 150, py + 128, { size: 92, align: "center" });
      text(ctx, "MON PROFIL DE LECTEUR", 232, py + 62, { size: 22, weight: 800, color: "#FDE68A", spacing: 3 });
      text(ctx, ellipsize(ctx, archetype.title, 760, 900, 52), 232, py + 124, { size: fit(ctx, archetype.title, 760, 900, 52), weight: 900 });
      text(ctx, ellipsize(ctx, archetype.desc || "", 770, 500, 26), 232, py + 168, { size: 26, weight: 500, color: "#E2E8F0" });
    }

    // Objectif annuel
    if (w.goal.target > 0) {
      const gy = Math.min(H - 150 - 112, py + 215 + 10);
      text(ctx, `Objectif ${new Date().getFullYear()}`, 70, gy + 28, { size: 26, weight: 800, color: t.label });
      text(ctx, `${w.goal.done} / ${w.goal.target} livres`, W - 70, gy + 28, { size: 26, weight: 800, align: "right" });
      rr(ctx, 70, gy + 48, W - 140, 22, 11);
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      ctx.fill();
      if (w.goal.pct > 0) {
        rr(ctx, 70, gy + 48, Math.max(30, ((W - 140) * w.goal.pct) / 100), 22, 11);
        const bg = ctx.createLinearGradient(70, 0, W - 70, 0);
        bg.addColorStop(0, t.a);
        bg.addColorStop(1, t.b);
        ctx.fillStyle = bg;
        ctx.fill();
      }
    }
    footer(ctx, t, logo, w.label);
    return canvas;
  }


  // ================================================================== Publication Instagram 4:5 (1080×1350)
  // Mise en page redessinée pour 1350 px de haut : mêmes blocs, plus compacts, répartis sur davantage de slides.
  const BODY_END = () => H - 165; // fin de la zone utile (le pied de page commence à H − 150)

  function postOverview(w, imgs, logo, idx, total) {
    const { ctx, canvas, t } = newSlide("indigo", idx, total);
    heading(ctx, t, w.mode === "month" ? `BILAN DE ${w.shortLabel.toUpperCase()}` : "BILAN DE L'ANNÉE", w.label);
    gradientText(ctx, String(w.count), W / 2, 485, w.count >= 100 ? 230 : 290, t);
    text(ctx, plural(w.count, "livre lu", "livres lus"), W / 2, 553, { size: 60, weight: 800, align: "center" });
    if (w.tomeCount > 0) {
      text(ctx, `dont ${w.tomeCount} ${plural(w.tomeCount, "tome", "tomes")} de manga / BD`, W / 2, 590, { size: 26, weight: 600, color: "#CBD5E1", align: "center" });
    }
    if (w.prevCount > 0 || w.count > 0) {
      const d = w.deltaBooks;
      const label = d > 0 ? `+${d} par rapport à ${w.prevLabel}` : (d < 0 ? `${d} par rapport à ${w.prevLabel}`.replace("-", "−") : `Autant qu'en ${w.prevLabel}`);
      pill(ctx, label, W / 2, 638, d > 0
        ? { fg: "#6EE7B7", bg: "rgba(16,185,129,0.16)", border: "rgba(16,185,129,0.5)" }
        : (d < 0 ? { fg: "#FCD34D", bg: "rgba(245,158,11,0.14)", border: "rgba(245,158,11,0.45)" } : {}));
    }
    const tiles = [
      { v: w.pages.toLocaleString("fr-FR"), l: "pages" },
      w.chrono ? { v: hm(w.minutes), l: "de lecture" } : { v: String(w.genreCount), l: plural(w.genreCount, "genre", "genres") },
      { v: w.avgRating ? `${fr(w.avgRating)}★` : "–", l: "note moyenne" }
    ];
    const tw = 300, tg = 30, tx = (W - (tw * 3 + tg * 2)) / 2, ty = 686;
    tiles.forEach((k, i) => {
      const x = tx + i * (tw + tg);
      card(ctx, x, ty, tw, 118, { r: 28 });
      text(ctx, k.v, x + tw / 2, ty + 70, { size: fit(ctx, k.v, tw - 30, 900, 52), weight: 900, align: "center" });
      text(ctx, k.l, x + tw / 2, ty + 103, { size: 24, weight: 600, color: "#94A3B8", align: "center" });
    });

    // Mosaïque sur une seule rangée
    const list = w.books.slice(0, 7);
    const areaY = 826, areaH = 218;
    if (list.length > 0) {
      const gap = 14;
      let cw = Math.min(150, Math.floor((960 - gap * (list.length - 1)) / list.length));
      let ch = Math.round(cw * 1.5);
      if (ch > areaH) { ch = areaH; cw = Math.round(ch / 1.5); }
      const x0 = (W - (list.length * cw + (list.length - 1) * gap)) / 2;
      const y0 = areaY + (areaH - ch) / 2;
      list.forEach((b, i) => cover(ctx, imgs[b.cover_url], x0 + i * (cw + gap), y0, cw, ch, 14, b.title, Number(b.rating_global)));
      if (w.books.length > list.length) {
        const more = w.books.length - list.length;
        text(ctx, `+ ${more} autre${more > 1 ? "s" : ""}`, W - 80, areaY + areaH + 26, { size: 24, weight: 700, color: "#94A3B8", align: "right" });
      }
    } else {
      text(ctx, "Aucun livre terminé sur cette période", W / 2, areaY + 100, { size: 34, weight: 700, color: "#64748B", align: "center" });
    }

    const fav = w.favorite;
    if (fav) {
      const fy = 1066, fh = 118;
      card(ctx, 70, fy, W - 140, fh, { r: 30, fill: `rgba(${t.glow},0.2)`, stroke: `rgba(${t.glow},0.55)` });
      cover(ctx, imgs[fav.cover_url], 94, fy + 14, 64, 90, 10, fav.title, 0);
      text(ctx, "COUP DE CŒUR", 186, fy + 38, { size: 21, weight: 800, color: "#FBBF24", spacing: 4 });
      text(ctx, ellipsize(ctx, fav.title, 780, 900, 36), 186, fy + 76, { size: 36, weight: 900 });
      const review = String(fav.final_review || "").replace(/\s+/g, " ").trim();
      const sub = review ? `« ${review.slice(0, 60)}${review.length > 60 ? "…" : ""} »` : `${fav.author || ""}${Number(fav.rating_global) > 0 ? ` · ★ ${fr(fav.rating_global)}/5` : ""}`;
      text(ctx, ellipsize(ctx, sub, 780, 500, 25), 186, fy + 104, { size: 25, weight: 500, color: "#CBD5E1" });
    }
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  function postRhythm(w, imgs, logo, dayCovers, idx, total) {
    const { ctx, canvas, t } = newSlide("teal", idx, total);
    heading(ctx, t, "TON RYTHME", w.mode === "month" ? `Ton ${w.shortLabel}` : "Ton année");
    let endY;
    if (w.mode === "month") {
      const [yy, mm] = w.prefix.split("-").map(Number);
      const daysInMonth = new Date(yy, mm, 0).getDate();
      const firstDow = (new Date(yy, mm - 1, 1).getDay() + 6) % 7;
      const rows = Math.ceil((firstDow + daysInMonth) / 7);
      const pad = 60, gap = 8;
      const cw = Math.floor((W - pad * 2 - gap * 6) / 7);
      const ch = rows >= 6 ? 82 : 100;
      const y0 = 340;
      "LMMJVSD".split("").forEach((d, i) => text(ctx, d, pad + i * (cw + gap) + cw / 2, y0 - 14, { size: 22, weight: 800, color: "#5EEAD4", align: "center" }));
      const maxMin = Math.max(1, ...Object.values(w.dayMinutes || {}));
      for (let d = 1; d <= daysInMonth; d++) {
        const key = `${w.prefix}-${String(d).padStart(2, "0")}`;
        const ix = firstDow + d - 1;
        const x = pad + (ix % 7) * (cw + gap);
        const y = y0 + Math.floor(ix / 7) * (ch + gap);
        const mins = (w.dayMinutes || {})[key] || 0;
        const read = Boolean((w.dayRead || {})[key]);
        const url = dayCovers[key];
        const a = mins > 0 ? 0.25 + 0.55 * Math.min(1, mins / maxMin) : 0.45;
        card(ctx, x, y, cw, ch, { r: 14, fill: read ? `rgba(45,212,191,${a})` : "rgba(255,255,255,0.045)", stroke: read ? "rgba(94,234,212,0.7)" : "rgba(255,255,255,0.07)" });
        if (read && url && imgs[url]) cover(ctx, imgs[url], x + cw - 40, y + ch - 60, 32, 48, 5, "", 0);
        text(ctx, String(d), x + 11, y + 28, { size: 23, weight: 800, color: read ? "#FFFFFF" : "#64748B" });
        if (mins > 0) text(ctx, `${Math.round(mins)}'`, x + 11, y + ch - 12, { size: 19, weight: 700, color: "rgba(255,255,255,0.85)" });
      }
      endY = y0 + rows * (ch + gap) - gap;
    } else {
      const m = w.months;
      const maxB = Math.max(1, ...m.map((x) => x.books));
      card(ctx, 60, 320, W - 120, 540, { r: 36 });
      text(ctx, "Livres terminés par mois", W / 2, 378, { size: 26, weight: 700, color: "#94A3B8", align: "center" });
      const bw = 58, bg = (W - 120 - 70 - bw * 12) / 11, bx0 = 95, base = 800;
      m.forEach((x, i) => {
        const bx = bx0 + i * (bw + bg);
        const bh = Math.round((x.books / maxB) * 320);
        const by = base - bh;
        const best = w.bestMonth && w.bestMonth.m === x.m && x.books > 0;
        const g = ctx.createLinearGradient(0, by, 0, base);
        g.addColorStop(0, best ? "#FDE68A" : t.b);
        g.addColorStop(1, best ? "#F59E0B" : t.a);
        rr(ctx, bx, bh > 0 ? by : base - 8, bw, bh > 0 ? bh : 8, 14);
        ctx.fillStyle = x.books > 0 ? g : "rgba(255,255,255,0.12)";
        ctx.fill();
        if (x.books > 0) text(ctx, String(x.books), bx + bw / 2, by - 12, { size: 28, weight: 900, align: "center", color: best ? "#FDE68A" : "#F8FAFC" });
        text(ctx, x.label, bx + bw / 2, base + 38, { size: 21, weight: 700, color: best ? "#FDE68A" : "#94A3B8", align: "center" });
      });
      endY = 860;
    }
    if (!w.tracked) { footer(ctx, t, logo, w.label); return canvas; }
    // Série et jours actifs
    const topY = endY + 34;
    const half = (W - 140 - 28) / 2;
    const ch2 = 170;
    card(ctx, 70, topY, half, ch2, { fill: `rgba(${t.glow},0.18)`, stroke: `rgba(${t.glow},0.5)` });
    text(ctx, "MEILLEURE SÉRIE", 70 + 34, topY + 46, { size: 21, weight: 800, color: t.label, spacing: 3 });
    text(ctx, `${w.bestStreak}`, 70 + 34, topY + 132, { size: 90, weight: 900 });
    text(ctx, plural(w.bestStreak, "jour de suite", "jours de suite"), 70 + 34 + String(w.bestStreak).length * 52 + 18, topY + 128, { size: 26, weight: 700, color: "#CBD5E1" });
    card(ctx, 70 + half + 28, topY, half, ch2);
    text(ctx, "JOURS DE LECTURE", 70 + half + 28 + 34, topY + 46, { size: 21, weight: 800, color: t.label, spacing: 3 });
    text(ctx, `${w.activeDays}`, 70 + half + 28 + 34, topY + 132, { size: 90, weight: 900 });
    text(ctx, `sur ${w.elapsedDays}`, 70 + half + 28 + 34 + String(w.activeDays).length * 52 + 18, topY + 128, { size: 26, weight: 700, color: "#CBD5E1" });
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  function postHabits(w, imgs, logo, idx, total) {
    const { ctx, canvas, t } = newSlide("teal", idx, total);
    heading(ctx, t, "TES HABITUDES", "Quand tu lis");
    const wy = 320;
    card(ctx, 70, wy, W - 140, 470);
    text(ctx, "TES JOURS DE LECTURE", 104, wy + 58, { size: 22, weight: 800, color: t.label, spacing: 3 });
    const names = ["L", "M", "M", "J", "V", "S", "D"];
    const maxW = Math.max(1, ...w.weekday);
    const best = w.weekday.indexOf(Math.max(...w.weekday));
    const barW = 78, barGap = (W - 140 - 68 - barW * 7) / 6;
    w.weekday.forEach((v, i) => {
      const bx = 104 + i * (barW + barGap);
      const bh = Math.max(8, Math.round((v / maxW) * 270));
      rr(ctx, bx, wy + 400 - bh, barW, bh, 16);
      ctx.fillStyle = i === best && v > 0 ? t.a : "rgba(255,255,255,0.2)";
      ctx.fill();
      text(ctx, names[i], bx + barW / 2, wy + 446, { size: 26, weight: 800, color: i === best ? t.label : "#94A3B8", align: "center" });
    });
    const stats = [
      w.avgSessionMin > 0 ? { v: `${w.avgSessionMin} min`, l: "par session" } : null,
      w.speedPph > 0 ? { v: `${w.speedPph} p/h`, l: "de vitesse" } : null,
      w.peakSlot ? { v: w.peakSlot.label, l: `${w.peakSlot.pct} % ${w.peakSlot.basis === "sessions" ? "des lectures" : "du temps"}` } : null
    ].filter(Boolean);
    const sy = wy + 500;
    const sw = (W - 140 - (Math.max(1, stats.length) - 1) * 20) / Math.max(1, stats.length);
    stats.forEach((s, i) => {
      const x = 70 + i * (sw + 20);
      card(ctx, x, sy, sw, 190, { r: 30 });
      text(ctx, s.v, x + sw / 2, sy + 104, { size: fit(ctx, s.v, sw - 30, 900, 52), weight: 900, align: "center" });
      text(ctx, s.l, x + sw / 2, sy + 150, { size: 25, weight: 600, color: "#94A3B8", align: "center" });
    });
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  function postUniverse(w, imgs, logo, idx, total) {
    const { ctx, canvas, t } = newSlide("pink", idx, total);
    heading(ctx, t, "TES UNIVERS", "Ce que tu as lu");
    let y = 300;
    if (w.genres.length > 0) {
      card(ctx, 70, y, W - 140, 370, { r: 40 });
      const cy = y + 185;
      donut(ctx, 270, cy, 140, 86, w.genres);
      text(ctx, String(w.genreCount), 270, cy + 22, { size: 72, weight: 900, align: "center" });
      text(ctx, plural(w.genreCount, "genre", "genres"), 270, cy + 60, { size: 24, weight: 700, color: "#94A3B8", align: "center" });
      const n = Math.min(w.genres.length, 5);
      const legendTop = cy - ((n - 1) * 54) / 2 + 10;
      w.genres.slice(0, n).forEach((g, i) => {
        const ly = legendTop + i * 54;
        ctx.beginPath();
        ctx.arc(490, ly - 9, 11, 0, Math.PI * 2);
        ctx.fillStyle = g.color;
        ctx.fill();
        text(ctx, ellipsize(ctx, g.name, 360, 700, 29), 516, ly, { size: 29, weight: 700 });
        text(ctx, `${g.pct} %`, W - 110, ly, { size: 29, weight: 900, color: g.color, align: "right" });
      });
      y += 370 + 22;
    } else {
      card(ctx, 70, y, W - 140, 170);
      text(ctx, "Pas encore de genre sur cette période", W / 2, y + 100, { size: 32, weight: 700, color: "#64748B", align: "center" });
      y += 170 + 24;
    }
    const authors = w.topAuthors.slice(0, 3);
    const ah = authors.length > 0 ? 104 + authors.length * 74 : 170;
    card(ctx, 70, y, W - 140, ah);
    text(ctx, "AUTEURS LES PLUS LUS", 104, y + 54, { size: 22, weight: 800, color: t.label, spacing: 3 });
    if (authors.length > 0) {
      authors.forEach((a, i) => {
        const ry = y + 128 + i * 74;
        ctx.beginPath();
        ctx.arc(140, ry - 11, 26, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? "#FBBF24" : "rgba(255,255,255,0.14)";
        ctx.fill();
        text(ctx, String(i + 1), 140, ry - 1, { size: 28, weight: 900, color: i === 0 ? "#1E1B4B" : "#F8FAFC", align: "center" });
        text(ctx, ellipsize(ctx, a.name, a.tomes > 0 ? 440 : 600, 800, 35), 190, ry, { size: 35, weight: 800 });
        const detail = a.tomes > 0 ? `${a.count} ${plural(a.count, "œuvre", "œuvres")} · ${a.tomes} ${plural(a.tomes, "tome", "tomes")}` : `${a.count} ${plural(a.count, "livre", "livres")}`;
        text(ctx, detail, W - 104, ry, { size: 28, weight: 700, color: "#CBD5E1", align: "right" });
      });
    } else {
      text(ctx, "Aucun auteur à mettre en avant", 104, y + 120, { size: 28, weight: 600, color: "#64748B" });
    }
    y += ah + 22;
    const fmtTotal = Math.max(1, w.formats.paper + w.formats.ebook + w.formats.audio + w.formats.graphic);
    const fmtMain = Object.entries({ Papier: w.formats.paper, Liseuse: w.formats.ebook, Audio: w.formats.audio, "Manga / BD": w.formats.graphic }).sort((a, b) => b[1] - a[1])[0];
    const tilesInfo = [
      { v: fmtMain && fmtMain[1] > 0 ? `${Math.round((fmtMain[1] / fmtTotal) * 100)} %` : "–", l: fmtMain && fmtMain[1] > 0 ? fmtMain[0].toLowerCase() : "format", c: "#38BDF8" },
      w.countries.length > 0 ? { v: String(w.countries.length), l: plural(w.countries.length, "pays d'auteur", "pays d'auteurs"), c: "#34D399" } : null,
      { v: w.avgPages > 0 ? String(w.avgPages) : "–", l: "pages par livre", c: "#FBBF24" }
    ].filter(Boolean);
    const infoW = (W - 140 - (tilesInfo.length - 1) * 20) / tilesInfo.length;
    const th = Math.min(128, BODY_END() - y);
    tilesInfo.forEach((k, i) => {
      const x = 70 + i * (infoW + 20);
      card(ctx, x, y, infoW, th, { r: 28 });
      text(ctx, k.v, x + infoW / 2, y + th * 0.58, { size: fit(ctx, k.v, infoW - 30, 900, 56), weight: 900, color: k.c, align: "center" });
      text(ctx, k.l, x + infoW / 2, y + th * 0.86, { size: 22, weight: 700, color: "#CBD5E1", align: "center" });
    });
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  /** Nuances (sous-genres) et taille des livres : slide supplémentaire, seulement s'il y a quelque chose à montrer. */
  function hasNuances(w) {
    const sizeTotal = w.sizes.court + w.sizes.moyen + w.sizes.long + w.sizes.pave;
    return w.subgenres.length > 0 || sizeTotal > 0;
  }

  function postNuances(w, imgs, logo, idx, total) {
    const { ctx, canvas, t } = newSlide("pink", idx, total);
    heading(ctx, t, "TES NUANCES", "Dans le détail");
    let y = 310;
    if (w.subgenres.length > 0) {
      const left = 104, right = W - 104, rowH = 70, maxRows = 5;
      const measure = (label) => { ctx.save(); font(ctx, 700, 30); const m = ctx.measureText(label).width + 52; ctx.restore(); return m; };
      const items = w.subgenres.map((s) => {
        const label = ellipsize(ctx, `${s.name}${s.count > 1 ? ` · ${s.count}` : ""}`, right - left - 52, 700, 30);
        return { label, pw: measure(label) };
      });
      const place = (list, extra) => {
        const out = [];
        let x = left, row = 0;
        for (const it of list.concat(extra ? [extra] : [])) {
          if (x + it.pw > right) { row++; x = left; }
          if (row >= maxRows) return null;
          out.push({ ...it, x, row });
          x += it.pw + 14;
        }
        return out;
      };
      let shown = items.length;
      let placed = place(items, null);
      while (!placed && shown > 1) {
        shown--;
        const more = { label: `+${items.length - shown}`, pw: measure(`+${items.length - shown}`) };
        placed = place(items.slice(0, shown), more);
      }
      if (!placed) placed = place(items.slice(0, 1), null) || [];
      const rows = placed.reduce((m, it) => Math.max(m, it.row + 1), 1);
      const ch = 130 + rows * rowH;
      card(ctx, 70, y, W - 140, ch);
      text(ctx, "TES NUANCES", 104, y + 58, { size: 22, weight: 800, color: t.label, spacing: 3 });
      placed.forEach((it) => {
        pill(ctx, it.label, it.x + it.pw / 2, y + 122 + it.row * rowH, { size: 30, bg: `rgba(${t.glow},0.22)`, border: `rgba(${t.glow},0.6)`, fg: "#FBCFE8", h: 56 });
      });
      y += ch + 30;
    }
    const sizeTotal = w.sizes.court + w.sizes.moyen + w.sizes.long + w.sizes.pave;
    if (sizeTotal > 0 && y < BODY_END() - 260) {
      const sh = 330;
      card(ctx, 70, y, W - 140, sh);
      text(ctx, "LA TAILLE DE TES LIVRES", 104, y + 58, { size: 22, weight: 800, color: t.label, spacing: 3 });
      const bars = [["Court", w.sizes.court, "< 300 p."], ["Moyen", w.sizes.moyen, "300–499"], ["Long", w.sizes.long, "500–799"], ["Pavé", w.sizes.pave, "800 +"]];
      const maxS = Math.max(1, ...bars.map((b) => b[1]));
      const bw2 = 190, gap2 = (W - 140 - 68 - bw2 * 4) / 3;
      bars.forEach(([name, n], i) => {
        const bx = 104 + i * (bw2 + gap2);
        const bh = Math.max(8, Math.round((n / maxS) * 150));
        rr(ctx, bx, y + 235 - bh, bw2, bh, 14);
        ctx.fillStyle = n > 0 ? t.a : "rgba(255,255,255,0.14)";
        ctx.fill();
        text(ctx, `${name} · ${n}`, bx + bw2 / 2, y + 282, { size: 25, weight: 800, align: "center" });
        text(ctx, bars[i][2], bx + bw2 / 2, y + 312, { size: 20, weight: 600, color: "#94A3B8", align: "center" });
      });
    }
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  function postPodium(w, imgs, logo, archetype, idx, total) {
    const { ctx, canvas, t } = newSlide("amber", idx, total);
    heading(ctx, t, "TEMPS FORTS", w.mode === "month" ? `${w.label}` : "Le palmarès");
    const pod = w.podium;
    const bottom = 690;
    if (pod.length > 0) {
      const big = 240, small = 190;
      const slots = pod.length === 1
        ? [{ b: pod[0], rank: 1, cx: W / 2, cw: big }]
        : (pod.length === 2
          ? [{ b: pod[1], rank: 2, cx: W / 2 + 150, cw: small }, { b: pod[0], rank: 1, cx: W / 2 - 150, cw: big }]
          : [{ b: pod[1], rank: 2, cx: 205, cw: small }, { b: pod[0], rank: 1, cx: W / 2, cw: big }, { b: pod[2], rank: 3, cx: W - 205, cw: small }]);
      slots.forEach((s) => {
        const ch = Math.round(s.cw * 1.5);
        const x = s.cx - s.cw / 2, y = bottom - ch;
        cover(ctx, imgs[s.b.cover_url], x, y, s.cw, ch, 16, s.b.title, Number(s.b.rating_global));
        const col = s.rank === 1 ? "#FBBF24" : (s.rank === 2 ? "#CBD5E1" : "#FB923C");
        ctx.beginPath();
        ctx.arc(x + 4, y + 4, 32, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        text(ctx, String(s.rank), x + 4, y + 16, { size: 38, weight: 900, color: "#1E1B4B", align: "center" });
        text(ctx, ellipsize(ctx, s.b.title, s.cw + 50, 800, 25), s.cx, bottom + 44, { size: 25, weight: 800, align: "center" });
      });
    } else {
      card(ctx, 70, 330, W - 140, 280);
      text(ctx, "Termine un livre pour remplir ton podium", W / 2, 480, { size: 32, weight: 700, color: "#64748B", align: "center" });
    }
    if (archetype) {
      const py = 800, ph = 230;
      const g = ctx.createLinearGradient(70, py, W - 70, py + ph);
      g.addColorStop(0, `rgba(${t.glow},0.38)`);
      g.addColorStop(1, "rgba(251,113,133,0.22)");
      card(ctx, 70, py, W - 140, ph, { r: 38, fill: g, stroke: `rgba(${t.glow},0.7)` });
      text(ctx, archetype.emoji || "📚", 150, py + 138, { size: 92, align: "center" });
      text(ctx, "MON PROFIL DE LECTEUR", 232, py + 66, { size: 22, weight: 800, color: "#FDE68A", spacing: 3 });
      text(ctx, ellipsize(ctx, archetype.title, 760, 900, 52), 232, py + 132, { size: fit(ctx, archetype.title, 760, 900, 52), weight: 900 });
      text(ctx, ellipsize(ctx, archetype.desc || "", 770, 500, 26), 232, py + 180, { size: 26, weight: 500, color: "#E2E8F0" });
    }
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  function hasRecords(w) {
    return Boolean(w.biggest || (w.longest && Number(w.longest.duration_minutes) >= 5) || (w.bestDay && w.bestDay.pages > 0) || w.fastest || w.goal.target > 0);
  }

  function postRecords(w, imgs, logo, idx, total) {
    const { ctx, canvas, t } = newSlide("amber", idx, total);
    heading(ctx, t, "RECORDS", w.mode === "month" ? `${w.label}` : "En chiffres");
    const records = [];
    if (w.biggest) records.push({ k: "PLUS GROS PAVÉ", v: `${w.biggest.page_count} pages`, s: w.biggest.title });
    if (w.longest && Number(w.longest.duration_minutes) >= 5) records.push({ k: "PLUS LONGUE SESSION", v: hm(Math.round(w.longest.duration_minutes)), s: w.longest.book_title || "" });
    if (w.bestDay && w.bestDay.pages > 0) {
      const [yy, mm, dd] = w.bestDay.date.split("-").map(Number);
      records.push({ k: "PLUS GROSSE JOURNÉE", v: `${w.bestDay.pages} pages`, s: new Date(yy, mm - 1, dd).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) });
    }
    if (w.fastest) records.push({ k: "LECTURE EXPRESS", v: `${w.fastest.days} ${plural(w.fastest.days, "jour", "jours")}`, s: w.fastest.title });
    const rowH = 168;
    records.slice(0, 4).forEach((r, i) => {
      const y = 320 + i * (rowH + 20);
      card(ctx, 70, y, W - 140, rowH, { r: 32 });
      rr(ctx, 70, y + 22, 8, rowH - 44, 4);
      ctx.fillStyle = i % 2 ? t.b : t.a;
      ctx.fill();
      text(ctx, r.k, 108, y + 60, { size: 22, weight: 800, color: t.label, spacing: 3 });
      text(ctx, ellipsize(ctx, r.s, 430, 600, 30), 108, y + 118, { size: 30, weight: 600, color: "#CBD5E1" });
      text(ctx, r.v, W - 104, y + 106, { size: fit(ctx, r.v, 400, 900, 58), weight: 900, align: "right" });
    });
    if (w.goal.target > 0) {
      const gy = Math.min(BODY_END() - 80, 320 + Math.min(4, records.length) * (rowH + 20) + 24);
      text(ctx, `Objectif ${new Date().getFullYear()}`, 70, gy + 28, { size: 27, weight: 800, color: t.label });
      text(ctx, `${w.goal.done} / ${w.goal.target} livres`, W - 70, gy + 28, { size: 27, weight: 800, align: "right" });
      rr(ctx, 70, gy + 50, W - 140, 24, 12);
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      ctx.fill();
      if (w.goal.pct > 0) {
        rr(ctx, 70, gy + 50, Math.max(30, ((W - 140) * w.goal.pct) / 100), 24, 12);
        const bg = ctx.createLinearGradient(70, 0, W - 70, 0);
        bg.addColorStop(0, t.a);
        bg.addColorStop(1, t.b);
        ctx.fillStyle = bg;
        ctx.fill();
      }
    }
    footer(ctx, t, logo, w.label);
    return canvas;
  }

  /** Slides 4:5 : certaines n'existent que s'il y a de quoi les remplir (nuances, records). */
  function buildPostSlides(w, imgs, logo, dayCovers, archetype) {
    const list = [
      { label: "1. Bilan", file: "1-bilan", make: (i, n) => postOverview(w, imgs, logo, i, n) },
      hasRhythm(w) ? { label: "2. Rythme", file: "2-rythme", make: (i, n) => postRhythm(w, imgs, logo, dayCovers, i, n) } : null,
      w.tracked ? { label: "3. Habitudes", file: "3-habitudes", make: (i, n) => postHabits(w, imgs, logo, i, n) } : null,
      { label: "4. Univers", file: "4-univers", make: (i, n) => postUniverse(w, imgs, logo, i, n) },
      hasNuances(w) ? { label: "5. Nuances", file: "5-nuances", make: (i, n) => postNuances(w, imgs, logo, i, n) } : null,
      { label: "Temps forts", file: "temps-forts", make: (i, n) => postPodium(w, imgs, logo, archetype, i, n) },
      hasRecords(w) ? { label: "Records", file: "records", make: (i, n) => postRecords(w, imgs, logo, i, n) } : null
    ].filter(Boolean);
    return list.map((s, i) => ({ label: s.label.replace(/^\d+\.\s*/, `${i + 1}. `), filename: `statome-${w.prefix}-${i + 1}-${s.file.replace(/^\d+-/, "")}-4x5.png`, canvas: s.make(i, list.length) }));
  }

  /** La slide « Rythme » a quelque chose à montrer : un calendrier des lectures notées, ou les livres par mois de l'année. */
  function hasRhythm(w) {
    return w.tracked || w.mode === "year";
  }

  // ------------------------------------------------------------------ point d'entrée
  /** `back` = nombre de mois (ou d'années) en arrière : 1 → le mois précédent, ou l'année précédente. */
  window.exportWrapUpStory = async function (mode = "month", back = 0) {
    const K = window.STORY_KIT;
    const today = new Date();
    const now = window.STATOME_WRAPUP.referenceDate(mode, back, today);
    K.showExportLoading(mode === "month" ? "Bilan du mois" : "Bilan de l'année");

    const st = window.state || {};
    const books = window.expandBooksForStats ? window.expandBooksForStats(st.books || []) : (st.books || []);
    const w = window.STATOME_WRAPUP.compute({ books, sessions: st.sessions || [], mode, now, goals: st.goals, countTomes: !(st.goals && st.goals.config && st.goals.config.count_tomes === false) });
    if (!w.hasData) {
      window.closeModal();
      toast(`Rien à raconter pour ${w.shortLabel} : note une lecture ou termine un livre, puis reviens !`, "info", 5000);
      return;
    }

    // Minutes par jour et couverture du jour (pour le calendrier du mois)
    const coverOf = {};
    for (const b of st.books || []) coverOf[Number(b.id)] = b.cover_url || "";
    w.dayMinutes = {};
    w.dayRead = {};
    const dayCovers = {};
    for (const s of st.sessions || []) {
      const d = new Date(s.start_time);
      if (isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (!key.startsWith(w.prefix)) continue;
      w.dayMinutes[key] = (w.dayMinutes[key] || 0) + Number(s.duration_minutes || 0);
      w.dayRead[key] = true;
      const url = coverOf[Number(s.book_id)] || s.book_cover || "";
      if (url && !dayCovers[key]) dayCovers[key] = url;
    }

    const urls = new Set();
    w.books.slice(0, 12).forEach((b) => b.cover_url && urls.add(b.cover_url));
    if (w.favorite && w.favorite.cover_url) urls.add(w.favorite.cover_url);
    if (mode === "month") Object.values(dayCovers).forEach((u) => urls.add(u));
    const imgs = {};
    const [logo] = await Promise.all([
      K.loadCoverImage("/logo.png"),
      ...Array.from(urls).map(async (u) => { imgs[u] = await K.loadCoverImage(u); })
    ]);

    let archetype = null;
    try { archetype = window.computeReaderDna ? window.computeReaderDna().archetype : null; } catch {}
    if (archetype && archetype.id === "building") archetype = null;

    // Une fonction par format : l'utilisatrice peut basculer entre Story (9:16) et publication du fil (4:5) dans la fenêtre d'export
    const build = (fmt) => {
      const post = fmt === "post";
      H = post ? POST_H : STORY_H;
      try {
        if (post) return buildPostSlides(w, imgs, logo, dayCovers, archetype);
        // Un mois sans chrono n'a pas de calendrier à montrer : la slide « Rythme » est retirée (l'année garde son histogramme)
        const rhythm = hasRhythm(w);
        TOTAL = rhythm ? 4 : 3;
        const slides = [
          { label: "Bilan", file: "bilan", canvas: slideOverview(w, imgs, logo) },
          rhythm ? { label: "Rythme", file: "rythme", canvas: slideRhythm(w, imgs, logo, dayCovers) } : null,
          { label: "Univers", file: "univers", canvas: slideUniverse(w, imgs, logo, rhythm ? 2 : 1) },
          { label: "Temps forts", file: "temps-forts", canvas: slideHighlights(w, imgs, logo, archetype, rhythm ? 3 : 2) }
        ].filter(Boolean);
        return slides.map((x, i) => ({ label: `${i + 1}. ${x.label}`, canvas: x.canvas, filename: `statome-${w.prefix}-${i + 1}-${x.file}.png` }));
      } finally {
        H = STORY_H;
        TOTAL = 4;
      }
    };
    await K.openStoryCarouselModal(build(K.getFormat()), `Bilan ${w.label}`, async (fmt) => build(fmt));
  };
})();
