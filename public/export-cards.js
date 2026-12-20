/**
 * StaTome — Moteur d'Analyse ADN Lecteur & Exports Visuels « Story-Ready » (1080×1920 PNG)
 */

(function () {
  const STORY_W = 1080;
  const STORY_H = 1920;

  // ==========================================
  // 1. ANALYSEUR DE PROFIL LECTEUR (« ADN STATOME »)
  // ==========================================
  function parseDnaPeriodKey(periodKey) {
    if (!periodKey || periodKey === "now") return null;
    const m = String(periodKey).match(/^(\d{4})-(\d{2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]), 0, 23, 59, 59, 999);
  }

  function parseBookDateMs(val) {
    if (!val) return NaN;
    const s = String(val).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0).getTime();
    return new Date(s).getTime();
  }

  window.computeReaderDna = function (periodKey = "now") {
    const rawBooks = (window.state && window.state.books) || [];
    const utils = window.STATOME_UTILS || {};
    const isExcludedFromNovelSpeed = (b) => Boolean(
      !b ||
      (utils.isAudioFormat ? utils.isAudioFormat(b.format) : /audio/i.test(b.format || "")) ||
      (utils.isMagazineFormat ? utils.isMagazineFormat(b.format) : b.format === "Magazine / Revue") ||
      (utils.isGraphicOrMangaBook ? utils.isGraphicOrMangaBook(b) : b.format === "Série Manga / BD / Comics")
    );
    const allExpandedBooks = window.expandBooksForStats
      ? window.expandBooksForStats(rawBooks)
      : rawBooks.filter((b) => b.format !== "Magazine / Revue");
    const allSessions = (window.state && window.state.sessions) || [];
    const allNotes = (window.state && window.state.notes) || [];

    const asOfDate = periodKey instanceof Date ? periodKey : parseDnaPeriodKey(periodKey);
    const asOfMs = asOfDate ? asOfDate.getTime() : null;

    // Quand on consulte un mois passé, toutes les sections (héros, genres, habitudes, notes) reflètent cette époque
    const sessions = asOfMs == null
      ? allSessions
      : allSessions.filter((s) => {
        const t = new Date(s.start_time).getTime();
        return !isNaN(t) && t <= asOfMs;
      });
    const lastSessionByBook = new Map();
    if (asOfMs != null) {
      for (const s of sessions) {
        const bid = Number(s.book_id);
        const t = new Date(s.start_time).getTime();
        if (!isNaN(bid) && !isNaN(t)) {
          const prev = lastSessionByBook.get(bid);
          if (prev == null || t > prev) lastSessionByBook.set(bid, t);
        }
      }
    }
    const books = asOfMs == null
      ? allExpandedBooks
      : allExpandedBooks.filter((b) => {
        if (!b) return false;
        if (b.status === "Terminé") {
          const finMs = parseBookDateMs(b.finished_at);
          if (!isNaN(finMs)) return finMs <= asOfMs;
          return lastSessionByBook.has(Number(b.parent_book_id || b.id));
        }
        if (b.status === "DNF") {
          const dnfMs = parseBookDateMs(b.finished_at || b.updated_at);
          if (!isNaN(dnfMs)) return dnfMs <= asOfMs;
          return lastSessionByBook.has(Number(b.parent_book_id || b.id));
        }
        return true;
      });
    const notes = asOfMs == null
      ? allNotes
      : allNotes.filter((n) => {
        if (!n || !n.created_at) return false;
        const t = new Date(n.created_at).getTime();
        return !isNaN(t) && t <= asOfMs;
      });

    const booksById = {};
    for (const b of rawBooks) booksById[Number(b.id)] = b;

    const finishedBooks = books.filter((b) => b.status === "Terminé");
    const dnfBooks = books.filter((b) => b.status === "DNF");
    const totalMinutes = sessions.reduce((acc, s) => acc + Number(s.duration_minutes || 0), 0);
    const totalPages = sessions.reduce((acc, s) => acc + Number(s.pages_read || 0), 0);

    // 5 sous-critères détaillés stockés en base : pacing, chars, world, writing, plot
    const subCriteriaDefs = [
      { key: "rating_plot", label: "Intrigue", emoji: "🧩" },
      { key: "rating_chars", label: "Personnages", emoji: "🎭" },
      { key: "rating_world", label: "Worldbuilding", emoji: "🌍" },
      { key: "rating_writing", label: "Plume", emoji: "✍️" },
      { key: "rating_pacing", label: "Rythme", emoji: "⚡" }
    ];

    const ratedDetailed = books.filter(
      (b) => Number(b.rating_global || 0) > 0 &&
        subCriteriaDefs.some((c) => Number(b[c.key] || 0) > 0)
    );

    const criteriaStats = subCriteriaDefs.map((c) => {
      const pairs = ratedDetailed
        .filter((b) => Number(b[c.key] || 0) > 0)
        .map((b) => ({ x: Number(b[c.key]), y: Number(b.rating_global) }));

      if (pairs.length === 0) {
        return { ...c, avgAll: 0, avgTop: 0, corr: 0, count: 0 };
      }
      const meanX = pairs.reduce((a, p) => a + p.x, 0) / pairs.length;
      const meanY = pairs.reduce((a, p) => a + p.y, 0) / pairs.length;
      const topPairs = pairs.filter((p) => p.y >= 4.25);
      const avgTop = topPairs.length > 0
        ? topPairs.reduce((a, p) => a + p.x, 0) / topPairs.length
        : meanX;

      let num = 0, denX = 0, denY = 0;
      for (const p of pairs) {
        const dx = p.x - meanX;
        const dy = p.y - meanY;
        num += dx * dy;
        denX += dx * dx;
        denY += dy * dy;
      }
      const corr = denX > 0 && denY > 0 ? num / Math.sqrt(denX * denY) : 0;
      return {
        ...c,
        avgAll: Math.round(meanX * 100) / 100,
        avgTop: Math.round(avgTop * 100) / 100,
        corr: Math.round(corr * 100) / 100,
        count: pairs.length
      };
    });

    // Pas de conclusion sans données suffisantes (3 livres notés par critère) ni sans écart réel entre critères
    const MIN_RATED_PER_CRITERION = 3;
    const MIN_SCORE_SPREAD = 0.05;
    const criterionScore = (c) => c.corr * 0.65 + (c.avgTop / 5) * 0.35;
    const rankedCriteria = [...criteriaStats]
      .filter((c) => c.count >= MIN_RATED_PER_CRITERION)
      .sort((a, b) => criterionScore(b) - criterionScore(a));
    const scoreSpread = rankedCriteria.length >= 2
      ? criterionScore(rankedCriteria[0]) - criterionScore(rankedCriteria[rankedCriteria.length - 1])
      : 0;
    const criteriaTied = rankedCriteria.length >= 2 && scoreSpread < MIN_SCORE_SPREAD;
    const topDriver = rankedCriteria.length >= 2 && !criteriaTied ? rankedCriteria[0] : null;
    const forgivenCriterion = topDriver ? rankedCriteria[rankedCriteria.length - 1] : null;

    // 2. Dynamique de vitesse au fil d'un livre (Début / Milieu / Fin)
    const thirds = {
      start: { label: "Début (0–33%)", pages: 0, mins: 0, count: 0 },
      mid: { label: "Milieu (33–66%)", pages: 0, mins: 0, count: 0 },
      end: { label: "Fin (66–100%)", pages: 0, mins: 0, count: 0 }
    };

    for (const s of sessions) {
      const b = booksById[Number(s.book_id)];
      if (isExcludedFromNovelSpeed(b)) continue;
      const totP = Number(b.page_count || 0);
      const dur = Number(s.duration_minutes || 0);
      const pRead = Number(s.pages_read || 0);
      if (totP < 40 || dur < 3 || pRead <= 0) continue;
      const midPage = (Number(s.start_page || 0) + Number(s.end_page || 0)) / 2;
      const ratio = Math.max(0, Math.min(1, midPage / totP));
      const bucket = ratio < 0.333 ? thirds.start : (ratio < 0.666 ? thirds.mid : thirds.end);
      bucket.pages += pRead;
      bucket.mins += dur;
      bucket.count += 1;
    }

    const speedCurve = ["start", "mid", "end"].map((k) => {
      const t = thirds[k];
      const pph = t.mins > 0 ? Math.round((t.pages / t.mins) * 60) : 0;
      return { key: k, label: t.label, pph, count: t.count };
    });

    let curveInsight = "Continue d'enregistrer tes sessions pour révéler ta courbe d'engagement.";
    if (speedCurve[0].pph > 0 && speedCurve[2].pph > 0) {
      const diffPct = Math.round(((speedCurve[2].pph - speedCurve[0].pph) / speedCurve[0].pph) * 100);
      if (diffPct >= 10) {
        curveInsight = `Effet page-turner : tu accélères de +${diffPct}% dans le dernier tiers de tes romans !`;
      } else if (diffPct <= -10) {
        curveInsight = `Tu démarres vite (${speedCurve[0].pph} p/h) puis tu savoures la fin plus posément (${speedCurve[2].pph} p/h).`;
      } else {
        curveInsight = `Rythme métronomique : ta vitesse reste ultra-régulière du début (${speedCurve[0].pph} p/h) à la fin (${speedCurve[2].pph} p/h).`;
      }
    }

    // 3. Habitudes horaires, semaine vs week-end, Focus vs Détente
    const slots = [
      { id: "morning", label: "Matin (5h–11h)", emoji: "🌅", mins: 0, pages: 0, visMins: 0 },
      { id: "noon", label: "Midi (11h–14h)", emoji: "☀️", mins: 0, pages: 0, visMins: 0 },
      { id: "afternoon", label: "Après-midi (14h–18h)", emoji: "🌤️", mins: 0, pages: 0, visMins: 0 },
      { id: "evening", label: "Soirée (18h–22h)", emoji: "🌆", mins: 0, pages: 0, visMins: 0 },
      { id: "night", label: "Nocturne (22h–5h)", emoji: "🌙", mins: 0, pages: 0, visMins: 0 }
    ];

    let weekendMins = 0;
    let weekdayMins = 0;
    let focusMins = 0;
    let chillMins = 0;

    for (const s of sessions) {
      const dt = new Date(s.start_time);
      const dur = Number(s.duration_minutes || 0);
      if (isNaN(dt.getTime()) || dur <= 0) continue;
      const h = dt.getHours();
      const slotIdx = h >= 5 && h < 11 ? 0 : (h >= 11 && h < 14 ? 1 : (h >= 14 && h < 18 ? 2 : (h >= 18 && h < 22 ? 3 : 4)));
      slots[slotIdx].mins += dur;
      const b = booksById[Number(s.book_id)];
      if (!isExcludedFromNovelSpeed(b)) {
        slots[slotIdx].pages += Number(s.pages_read || 0);
        slots[slotIdx].visMins += dur;
      }
      const dow = dt.getDay();
      if (dow === 0 || dow === 6) weekendMins += dur;
      else weekdayMins += dur;
      if (s.is_focused !== false) focusMins += dur;
      else chillMins += dur;
    }

    // Sans chrono : le moment de lecture se compte en lectures (heure réelle de début), hors heures non précisées
    const knownTimed = sessions.filter((s) => !s.time_unknown && !isNaN(new Date(s.start_time).getTime()));
    const knownTimeCount = knownTimed.length;
    const slotBasis = totalMinutes > 0 ? "minutes" : (knownTimeCount > 0 ? "sessions" : "none");
    slots.forEach((sl) => { sl.count = 0; });
    let weekendCount = 0;
    for (const s of knownTimed) {
      const dt = new Date(s.start_time);
      const h = dt.getHours();
      slots[h >= 5 && h < 11 ? 0 : (h >= 11 && h < 14 ? 1 : (h >= 14 && h < 18 ? 2 : (h >= 18 && h < 22 ? 3 : 4)))].count++;
      if (dt.getDay() === 0 || dt.getDay() === 6) weekendCount++;
    }
    const weightOf = (sl) => (slotBasis === "minutes" ? sl.mins : sl.count);
    const weightTotal = slotBasis === "minutes" ? totalMinutes : knownTimeCount;
    slots.forEach((sl) => {
      sl.pct = weightTotal > 0 ? Math.round((weightOf(sl) / weightTotal) * 100) : 0;
      sl.pph = sl.visMins >= 15 && sl.pages > 0 ? Math.round((sl.pages / sl.visMins) * 60) : 0;
    });

    const peakTimeSlot = [...slots].sort((a, b) => weightOf(b) - weightOf(a))[0] || slots[3];
    const peakSpeedSlot = [...slots].filter((s) => s.pph > 0).sort((a, b) => b.pph - a.pph)[0] || null;
    const focusPct = focusMins + chillMins > 0 ? Math.round((focusMins / (focusMins + chillMins)) * 100) : 100;
    const weekendPct = slotBasis === "minutes"
      ? (weekendMins + weekdayMins > 0 ? Math.round((weekendMins / (weekendMins + weekdayMins)) * 100) : 0)
      : (knownTimeCount > 0 ? Math.round((weekendCount / knownTimeCount) * 100) : 0);

    // 4. Empreinte Genres, Sous-genres & DNF
    const genreMap = {};
    for (const b of [...finishedBooks, ...dnfBooks]) {
      const gs = Array.isArray(b.genres) && b.genres.length > 0 ? b.genres : ["Autre"];
      for (const g of gs) {
        if (!genreMap[g]) genreMap[g] = { genre: g, read: 0, dnf: 0, ratingSum: 0, ratingCnt: 0 };
        if (b.status === "Terminé") genreMap[g].read += 1;
        else if (b.status === "DNF") genreMap[g].dnf += 1;
        if (Number(b.rating_global || 0) > 0) {
          genreMap[g].ratingSum += Number(b.rating_global);
          genreMap[g].ratingCnt += 1;
        }
      }
    }
    const genreStats = Object.values(genreMap).map((g) => ({
      ...g,
      avgRating: g.ratingCnt > 0 ? Math.round((g.ratingSum / g.ratingCnt) * 100) / 100 : null,
      dnfRate: g.read + g.dnf > 0 ? Math.round((g.dnf / (g.read + g.dnf)) * 100) : 0
    }));
    const mostReadGenre = [...genreStats].sort((a, b) => b.read - a.read)[0] || null;
    const bestRatedGenre = [...genreStats].filter((g) => g.ratingCnt >= 2).sort((a, b) => b.avgRating - a.avgRating)[0] || mostReadGenre;

    // 5. Mots-clés récurrents dans les notes & critiques (nettoyage élisions, stopwords et pluriels dans shared/dna.js)
    const allTexts = [
      ...notes.map((n) => n.content || ""),
      ...books.map((b) => b.final_review || "")
    ];
    const topKeywords = window.STATOME_DNA && typeof window.STATOME_DNA.extractTopKeywords === "function"
      ? window.STATOME_DNA.extractTopKeywords(allTexts, { minCount: 2, limit: 8 })
      : [];

    // 6. Profil adaptatif (à la date sélectionnée) + frise d'évolution ancrée sur aujourd'hui
    const speeds = typeof window.computeSpeedsForDna === "function" ? window.computeSpeedsForDna() : null;
    const profile = window.STATOME_DNA.buildAdaptiveProfile({
      books: allExpandedBooks,
      sessions: allSessions,
      now: asOfDate || new Date(),
      isExcludedFromSpeed: isExcludedFromNovelSpeed,
      speedPph: asOfDate ? 0 : (speeds ? speeds.globalFocusSpeed : 0)
    });
    const timeline = window.STATOME_DNA.buildTimeline({
      books: allExpandedBooks,
      sessions: allSessions,
      isExcludedFromSpeed: isExcludedFromNovelSpeed
    }, { maxMonths: 6 });
    const archetype = profile.archetype;
    const selectedPoint = timeline.find((pt) => pt.key === (asOfDate ? periodKey : "now")) || null;

    const avgGlobal = finishedBooks.filter((b) => Number(b.rating_global || 0) > 0);
    const avgRating = avgGlobal.length > 0
      ? Math.round((avgGlobal.reduce((a, b) => a + Number(b.rating_global), 0) / avgGlobal.length) * 100) / 100
      : null;

    return {
      archetype,
      secondary: profile.secondary,
      traits: profile.traits,
      portrait: profile.portrait,
      nextStep: profile.nextStep,
      ready: profile.ready,
      progress: profile.progress,
      window: profile.window,
      overallArchetype: profile.overallArchetype,
      timeline,
      periodKey: selectedPoint ? selectedPoint.key : "now",
      periodFullLabel: selectedPoint && !selectedPoint.isCurrent ? selectedPoint.fullLabel : null,
      finishedCount: finishedBooks.length,
      dnfCount: dnfBooks.length,
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      totalPages,
      avgRating,
      criteriaStats,
      rankedCriteria,
      criteriaTied,
      topDriver,
      forgivenCriterion,
      speedCurve,
      curveInsight,
      slots,
      peakTimeSlot,
      peakSpeedSlot,
      focusPct,
      weekendPct,
      slotBasis,
      knownTimeCount,
      genreStats: genreStats.sort((a, b) => b.read - a.read).slice(0, 5),
      mostReadGenre,
      bestRatedGenre,
      topKeywords
    };
  };

  // ==========================================
  // 2. OUTILS CANVAS & PROXY COUVERTURES (SANS TAINTED CANVAS)
  // ==========================================
  function loadCoverImage(url) {
    return new Promise((resolve) => {
      if (!url) return resolve(null);
      const cleanUrl = String(url).trim();
      const proxied = cleanUrl.startsWith("https://")
        ? `/api/cover-proxy?url=${encodeURIComponent(cleanUrl)}`
        : cleanUrl;
      const img = new Image();
      img.crossOrigin = "anonymous";
      const timer = setTimeout(() => resolve(null), 5500);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = proxied;
    });
  }

  function createStoryCanvas(h = STORY_H) {
    const canvas = document.createElement("canvas");
    canvas.width = STORY_W;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    // Fond premium dégradé sombre StaTome
    const bg = ctx.createLinearGradient(0, 0, STORY_W, h);
    bg.addColorStop(0, "#0B1120");
    bg.addColorStop(0.5, "#111A33");
    bg.addColorStop(1, "#090E1C");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, STORY_W, h);

    // Halos lumineux subtils
    const glow1 = ctx.createRadialGradient(180, 220, 20, 180, 220, 520);
    glow1.addColorStop(0, "rgba(99, 102, 241, 0.24)");
    glow1.addColorStop(1, "rgba(99, 102, 241, 0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, STORY_W, h);

    const glow2 = ctx.createRadialGradient(900, h - 270, 20, 900, h - 270, 560);
    glow2.addColorStop(0, "rgba(56, 189, 248, 0.16)");
    glow2.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, STORY_W, h);

    return { canvas, ctx };
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawCoverFit(ctx, img, x, y, w, h, r = 14, fallbackTitle = "") {
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, r);
    ctx.clip();
    if (img) {
      const imgRatio = img.width / img.height;
      const boxRatio = w / h;
      let dw = w, dh = h, dx = x, dy = y;
      if (imgRatio > boxRatio) {
        dh = h;
        dw = h * imgRatio;
        dx = x - (dw - w) / 2;
      } else {
        dw = w;
        dh = w / imgRatio;
        dy = y - (dh - h) / 2;
      }
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      ctx.fillStyle = "#1E293B";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#94A3B8";
      ctx.font = `600 ${Math.max(16, Math.round(w * 0.12))}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = "center";
      wrapText(ctx, fallbackTitle || "📖", x + w / 2, y + h / 2, w - 16, Math.max(20, Math.round(w * 0.15)), 3);
    }
    ctx.restore();
    // Bordure discrète
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, r);
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 6) {
    const words = String(text || "").split(/\s+/);
    let line = "";
    let lineCount = 0;
    let curY = y;
    const drawTrimmed = (str, py) => {
      let out = str;
      while (out.length > 2 && ctx.measureText(out).width > maxWidth) {
        out = out.slice(0, -2) + "…";
      }
      ctx.fillText(out, x, py);
    };
    for (let i = 0; i < words.length; i++) {
      const testLine = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(testLine).width > maxWidth && line) {
        lineCount++;
        if (lineCount >= maxLines) {
          drawTrimmed(line.slice(0, -1) + "…", curY);
          return curY + lineHeight;
        }
        drawTrimmed(line, curY);
        line = words[i];
        curY += lineHeight;
      } else {
        line = testLine;
      }
    }
    if (line) {
      drawTrimmed(line, curY);
      curY += lineHeight;
    }
    return curY;
  }

  function drawBrandFooter(ctx, subtitle = "Mon suivi de lecture", h = STORY_H) {
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(80, h - 135);
    ctx.lineTo(STORY_W - 80, h - 135);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "800 34px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText("📖 StaTome", 80, h - 72);

    ctx.textAlign = "right";
    ctx.fillStyle = "#94A3B8";
    ctx.font = "500 25px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText(subtitle, STORY_W - 80, h - 90);
    ctx.fillStyle = "#A5B4FC";
    ctx.font = "700 29px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText("statome.com", STORY_W - 80, h - 50);
    ctx.restore();
  }

  function drawRadarPolygon(ctx, cx, cy, radius, labels, values) {
    const n = labels.length;
    ctx.save();
    // Grilles concentriques (1 à 5)
    for (let level = 1; level <= 5; level++) {
      const r = (radius * level) / 5;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        const px = cx + r * Math.cos(ang);
        const py = cy + r * Math.sin(ang);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = level === 5 ? "rgba(148,163,184,0.35)" : "rgba(148,163,184,0.16)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // Axes
    for (let i = 0; i < n; i++) {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + radius * Math.cos(ang), cy + radius * Math.sin(ang));
      ctx.strokeStyle = "rgba(148,163,184,0.18)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // Polygone des notes
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const v = Math.max(0, Math.min(5, Number(values[i] || 0)));
      const r = (radius * v) / 5;
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const px = cx + r * Math.cos(ang);
      const py = cy + r * Math.sin(ang);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = "rgba(99, 102, 241, 0.35)";
    ctx.fill();
    ctx.strokeStyle = "#818CF8";
    ctx.lineWidth = 5;
    ctx.stroke();

    // Points + Labels
    for (let i = 0; i < n; i++) {
      const v = Math.max(0, Math.min(5, Number(values[i] || 0)));
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const r = (radius * v) / 5;
      ctx.beginPath();
      ctx.arc(cx + r * Math.cos(ang), cy + r * Math.sin(ang), 8, 0, Math.PI * 2);
      ctx.fillStyle = "#38BDF8";
      ctx.fill();

      const lx = cx + (radius + 54) * Math.cos(ang);
      const ly = cy + (radius + 44) * Math.sin(ang);
      ctx.fillStyle = "#E2E8F0";
      ctx.font = "700 26px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(labels[i], lx, ly);
      ctx.fillStyle = "#818CF8";
      ctx.font = "700 24px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText(v > 0 ? `${v}/5` : "—", lx, ly + 30);
    }
    ctx.restore();
  }

  let carouselSlides = []; // [{ label, dataUrl, blob, filename }] dans le format choisi
  let carouselSources = []; // [{ label, canvas, filename }] toujours au format Story d'origine (1080×1920)
  let carouselIdx = 0;
  let carouselModalTitle = "Story";
  let carouselRender = null; // (format) => slides : redessine les images pour ce format ; sinon repli « image entière sur fond flou »

  // Formats d'export : la Story (9:16) pour Instagram / TikTok, la publication du fil Instagram (4:5, rectangle vertical)
  const POST_W = 1080;
  const POST_H = 1350;
  const FORMAT_KEY = "statome_story_format";
  let carouselFormat = (() => { try { return localStorage.getItem(FORMAT_KEY) === "post" ? "post" : "story"; } catch { return "story"; } })();

  /**
   * Adapte une image Story (1080×1920) à une publication Instagram 4:5 (1080×1350) : l'image entière est conservée
   * (rien n'est coupé par Instagram), posée sur un fond flou issu d'elle-même.
   */
  function toPostCanvas(src) {
    const out = document.createElement("canvas");
    out.width = POST_W;
    out.height = POST_H;
    const ctx = out.getContext("2d");
    // Fond : l'image réduite très petit puis agrandie (flou sans dépendre de ctx.filter, absent de certains Safari)
    const tiny = document.createElement("canvas");
    tiny.width = 27;
    tiny.height = Math.round(27 * (POST_H / POST_W));
    const tctx = tiny.getContext("2d");
    tctx.imageSmoothingQuality = "high";
    const cover = Math.max(tiny.width / src.width, tiny.height / src.height);
    const cw = src.width * cover, ch = src.height * cover;
    tctx.drawImage(src, (tiny.width - cw) / 2, (tiny.height - ch) / 2, cw, ch);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(tiny, 0, 0, POST_W, POST_H);
    ctx.fillStyle = "rgba(7,11,24,0.5)";
    ctx.fillRect(0, 0, POST_W, POST_H);
    // Image entière, à la hauteur de la publication, centrée
    const margin = 20;
    const fh = POST_H - margin * 2;
    const fw = Math.round(fh * (src.width / src.height));
    const fx = Math.round((POST_W - fw) / 2);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 40;
    drawRoundedRect(ctx, fx, margin, fw, fh, 40);
    ctx.fillStyle = "#0B1226";
    ctx.fill();
    ctx.restore();
    ctx.save();
    drawRoundedRect(ctx, fx, margin, fw, fh, 40);
    ctx.clip();
    ctx.drawImage(src, fx, margin, fw, fh);
    ctx.restore();
    return out;
  }

  async function buildCarouselSlides() {
    carouselSlides = await Promise.all(
      carouselSources.map(async (s) => {
        const canvas = carouselFormat === "post" && !carouselRender ? toPostCanvas(s.canvas) : s.canvas;
        return {
          label: s.label || "Slide",
          filename: carouselFormat === "post" && !carouselRender ? String(s.filename).replace(/\.png$/i, "-4x5.png") : s.filename,
          dataUrl: canvas.toDataURL("image/png"),
          blob: await canvasToBlobAsync(canvas)
        };
      })
    );
  }

  window.setStoryFormat = async function (fmt) {
    const next = fmt === "post" ? "post" : "story";
    if (next === carouselFormat) return;
    carouselFormat = next;
    try { localStorage.setItem(FORMAT_KEY, next); } catch {}
    if (carouselRender) {
      const raw = await carouselRender(next);
      carouselSources = raw.map((x) => ({ label: x.label || "Slide", filename: x.filename || "statome-story.png", canvas: x.canvas }));
      carouselIdx = Math.min(carouselIdx, carouselSources.length - 1);
    }
    await buildCarouselSlides();
    renderCarouselModalBody();
  };
  window.getStoryFormat = () => carouselFormat;

  function canvasToBlobAsync(canvas) {
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  }

  function updateCarouselUiState() {
    const slide = carouselSlides[carouselIdx];
    const lblEl = document.getElementById("story-carousel-label");
    if (lblEl && slide) {
      lblEl.textContent = `${slide.label} (${carouselIdx + 1}/${carouselSlides.length})`;
    }
    document.querySelectorAll(".story-carousel-dot").forEach((dot, i) => {
      dot.style.width = i === carouselIdx ? "18px" : "7px";
      dot.style.background = i === carouselIdx ? "#818CF8" : "rgba(148,163,184,0.35)";
    });
  }

  let carouselScrollTick = null;
  window.onStoryCarouselScroll = function (el) {
    if (!el || carouselSlides.length <= 1) return;
    if (carouselScrollTick) clearTimeout(carouselScrollTick);
    carouselScrollTick = setTimeout(() => {
      const w = el.clientWidth || 1;
      const newIdx = Math.max(0, Math.min(carouselSlides.length - 1, Math.round(el.scrollLeft / w)));
      if (newIdx !== carouselIdx) {
        carouselIdx = newIdx;
        updateCarouselUiState();
      }
    }, 60);
  };

  const esc = (s) => (window.STATOME_UTILS && window.STATOME_UTILS.escapeHtml)
    ? window.STATOME_UTILS.escapeHtml(s)
    : String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  function renderCarouselModalBody() {
    const slide = carouselSlides[carouselIdx];
    if (!slide) return;
    const total = carouselSlides.length;
    const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

    const navHtml = total > 1 ? `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <button class="btn" style="padding:5px 12px;font-size:0.8rem;" onclick="window.shiftStorySlide(-1)">◀️ Préc.</button>
        <div style="text-align:center;">
          <div id="story-carousel-label" style="font-size:0.78rem;font-weight:700;color:var(--primary-light);">${esc(slide.label)} (${carouselIdx + 1}/${total})</div>
          <div style="display:flex;justify-content:center;gap:6px;margin-top:4px;">
            ${carouselSlides.map((_, i) => `
              <span class="story-carousel-dot" aria-label="Slide ${i + 1}" onclick="window.setStorySlide(${i})" style="cursor:pointer;width:${i === carouselIdx ? "18px" : "7px"};height:7px;border-radius:999px;background:${i === carouselIdx ? "#818CF8" : "rgba(148,163,184,0.35)"};transition:all 0.2s;"></span>
            `).join("")}
          </div>
        </div>
        <button class="btn" style="padding:5px 12px;font-size:0.8rem;" onclick="window.shiftStorySlide(1)">Suiv. ▶️</button>
      </div>
    ` : "";

    const multiShareHtml = total > 1 ? `
      <div style="display:grid;grid-template-columns:${canShare ? "1fr 1fr" : "1fr"};gap:8px;margin-top:8px;">
        ${canShare ? `<button class="btn btn-primary" style="padding:10px;font-size:0.84rem;" onclick="window.shareAllStorySlides()">📤 Partager dans l'ordre (${total})</button>` : ""}
        <button class="btn" style="padding:10px;font-size:0.84rem;" onclick="window.downloadAllStorySlides()">⬇️ Tout télécharger (${total})</button>
      </div>
    ` : "";

    window.openModal(`
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h3 style="margin:0;font-size:0.98rem;">📸 ${esc(carouselModalTitle)}</h3>
        <button class="btn" style="padding:4px 10px;" aria-label="Fermer" onclick="window.closeModal()">✕</button>
      </div>
      <div role="group" aria-label="Format de l'image" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
        <button class="btn ${carouselFormat === "story" ? "btn-primary" : ""}" aria-pressed="${carouselFormat === "story"}" style="padding:7px;font-size:0.78rem;" onclick="window.setStoryFormat('story')">Story · 9:16</button>
        <button class="btn ${carouselFormat === "post" ? "btn-primary" : ""}" aria-pressed="${carouselFormat === "post"}" style="padding:7px;font-size:0.78rem;" onclick="window.setStoryFormat('post')">Publication · 4:5</button>
      </div>
      ${navHtml}
      <div id="story-carousel-track" onscroll="window.onStoryCarouselScroll(this)" style="display:flex;overflow-x:auto;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;scrollbar-width:none;background:#070B14;border-radius:12px;border:1px solid var(--border);">
        ${carouselSlides.map((s) => `
          <div style="flex:0 0 100%;width:100%;scroll-snap-align:center;display:flex;justify-content:center;align-items:center;padding:8px;box-sizing:border-box;">
            <img src="${s.dataUrl}" alt="${esc(s.label)}" style="max-height:54vh;max-width:100%;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,0.6);pointer-events:none;user-select:none;" />
          </div>
        `).join("")}
      </div>
      ${multiShareHtml}
      <div style="display:grid;grid-template-columns:${canShare ? "1fr 1fr" : "1fr"};gap:8px;margin-top:8px;">
        ${canShare ? `<button class="btn ${total > 1 ? "" : "btn-primary"}" style="padding:9px;font-size:0.82rem;" onclick="window.shareCurrentStorySlide()">📤 ${total > 1 ? "Partager cette slide" : "Partager (Story)"}</button>` : ""}
        <button class="btn ${!canShare && total === 1 ? "btn-primary" : ""}" style="padding:9px;font-size:0.82rem;" onclick="window.downloadCurrentStorySlide()">⬇️ ${total > 1 ? "Télécharger cette slide" : "Télécharger PNG"}</button>
      </div>
      <div style="font-size:0.72rem;color:var(--muted);text-align:center;margin-top:7px;">
        ${total > 1 ? (canShare ? "Pour Instagram : « Partager dans l'ordre », puis choisis Instagram dans la liste. Les images partent dans l'ordre des slides. " : "Les images se téléchargent dans l'ordre des slides, une par une. ") + "👈 Glisse pour parcourir • " : ""}${carouselFormat === "post" ? "1080×1350 (4:5) : publication ou carrousel du fil Instagram." : "1080×1920 (9:16) : Story Instagram, TikTok, Reels."}
      </div>
    `, { replaceTop: true });
  }

  async function openStoryCarouselModal(rawSlides, title, renderFn = null) {
    carouselModalTitle = title || "Carrousel Story";
    carouselRender = typeof renderFn === "function" ? renderFn : null;
    carouselIdx = 0;
    carouselSources = rawSlides.map((s) => ({ label: s.label || "Slide", filename: s.filename || "statome-story.png", canvas: s.canvas }));
    await buildCarouselSlides();
    renderCarouselModalBody();
  }

  /** Ouvre la fenêtre d'export avec des images dessinées pour le format choisi (Story 9:16 ou publication 4:5). */
  async function openStorySlides(build, title) {
    await openStoryCarouselModal(await build(carouselFormat), title, async (fmt) => build(fmt));
  }

  /** Nombre de lignes qu'occuperait un texte une fois coupé à la largeur donnée (même découpe que wrapText). */
  function countWrapLines(ctx, text, maxWidth) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    let line = "";
    let n = words.length ? 1 : 0;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && line) { n++; line = w; } else { line = test; }
    }
    return n;
  }

  window.setStorySlide = function (idx) {
    if (idx < 0 || idx >= carouselSlides.length) return;
    carouselIdx = idx;
    updateCarouselUiState();
    const track = document.getElementById("story-carousel-track");
    if (track) {
      track.scrollTo({ left: idx * track.clientWidth, behavior: "smooth" });
    }
  };

  window.shiftStorySlide = function (delta) {
    if (carouselSlides.length <= 1) return;
    const nextIdx = (carouselIdx + delta + carouselSlides.length) % carouselSlides.length;
    window.setStorySlide(nextIdx);
  };

  function triggerBlobDownload(blob, filename) {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  }

  window.downloadCurrentStorySlide = function () {
    const s = carouselSlides[carouselIdx];
    if (s) triggerBlobDownload(s.blob, s.filename);
  };

  // Téléchargements l'un après l'autre, dans l'ordre des slides : la galerie du téléphone classe les images par date
  // d'enregistrement, donc un envoi simultané les mélangeait.
  window.downloadAllStorySlides = async function () {
    for (const s of carouselSlides) {
      triggerBlobDownload(s.blob, s.filename);
      await new Promise((r) => setTimeout(r, 900));
    }
  };

  window.shareCurrentStorySlide = async function () {
    const s = carouselSlides[carouselIdx];
    if (!s || !s.blob) return;
    try {
      const file = new File([s.blob], s.filename, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `StaTome — ${s.label}` });
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
    triggerBlobDownload(s.blob, s.filename);
  };

  window.shareAllStorySlides = async function () {
    const files = carouselSlides
      .filter((s) => s.blob)
      .map((s) => new File([s.blob], s.filename, { type: "image/png" }));
    if (files.length === 0) return;
    try {
      if (navigator.canShare && navigator.canShare({ files })) {
        await navigator.share({ files, title: `StaTome — ${carouselModalTitle}` });
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
    window.downloadAllStorySlides();
  };

  function showExportLoading(label) {
    window.openModal(`
      <div style="text-align:center;padding:28px 14px;">
        <div style="font-size:2.4rem;margin-bottom:10px;">🎨</div>
        <div style="font-weight:700;font-size:1rem;">Génération de ta Story HD…</div>
        <div style="font-size:0.82rem;color:var(--muted);margin-top:6px;">${esc(label)}</div>
      </div>
    `, { push: true });
  }

  // ==========================================
  // 3. EXPORT 1 — CALENDRIER MENSUEL EN COUVERTURES
  // ==========================================
  window.exportMonthlyCalendarStory = async function (year, monthIdx) {
    const months = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
    const mName = months[monthIdx] || "";
    showExportLoading(`Calendrier ${mName} ${year}`);

    const sessions = (window.state && window.state.sessions) || [];
    const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
    const firstDow = (new Date(year, monthIdx, 1).getDay() + 6) % 7;

    const dayCoverMap = {};
    let totPages = 0;
    let totMins = 0;
    const uniqueCoverUrls = new Set();

    for (let d = 1; d <= daysInMonth; d++) {
      const dKey = `${year}-${String(monthIdx + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const ds = sessions.filter((s) => {
        const dt = new Date(s.start_time);
        if (isNaN(dt.getTime())) return false;
        const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
        return k === dKey;
      });
      if (ds.length > 0) {
        totPages += ds.reduce((a, s) => a + Number(s.pages_read || 0), 0);
        totMins += ds.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);
        const best = ds.find((s) => s.book_cover) || ds[0];
        dayCoverMap[d] = { cover: best.book_cover || "", title: best.book_title || "" };
        if (best.book_cover) uniqueCoverUrls.add(best.book_cover);
      }
    }

    const imgCache = {};
    await Promise.all(
      Array.from(uniqueCoverUrls).map(async (u) => {
        imgCache[u] = await loadCoverImage(u);
      })
    );

    const build = (fmt) => {
      const post = fmt === "post";
        const H = post ? POST_H : STORY_H;
        const { canvas, ctx } = createStoryCanvas(H);
      ctx.textAlign = "center";
      ctx.fillStyle = "#818CF8";
      ctx.font = "700 30px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText("CALENDRIER DE LECTURE", STORY_W / 2, post ? 100 : 130);

      ctx.fillStyle = "#F8FAFC";
      ctx.font = "800 68px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText(`${mName} ${year}`, STORY_W / 2, post ? 176 : 215);

      const activeDays = Object.keys(dayCoverMap).length;
      ctx.fillStyle = "#94A3B8";
      ctx.font = "600 30px -apple-system, BlinkMacSystemFont, sans-serif";
      // Sans chrono, pas de « 0 h » : jours lus et pages seulement
      ctx.fillText(`${activeDays} jour${activeDays > 1 ? "s" : ""} lu${activeDays > 1 ? "s" : ""}${totPages > 0 ? ` • ${totPages} pages` : ""}${totMins > 0 ? ` • ${String(Math.round((totMins / 60) * 10) / 10).replace(".", ",")} h` : ""}`, STORY_W / 2, post ? 232 : 275);

      const padX = 56;
      const gap = post ? 10 : 12;
      const cellW = Math.floor((STORY_W - padX * 2 - gap * 6) / 7);
      const rows = Math.ceil((firstDow + daysInMonth) / 7);
      const startY = post ? 318 : 365;
      const cellH = post ? Math.min(160, Math.floor((H - 160 - startY - (rows - 1) * gap) / rows)) : 195;
      const headers = ["LUN", "MAR", "MER", "JEU", "VEN", "SAM", "DIM"];

      ctx.font = "700 24px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillStyle = "#64748B";
      headers.forEach((h, i) => {
        ctx.fillText(h, padX + i * (cellW + gap) + cellW / 2, startY - (post ? 16 : 22));
      });

      for (let d = 1; d <= daysInMonth; d++) {
        const idx = firstDow + (d - 1);
        const col = idx % 7;
        const row = Math.floor(idx / 7);
        const x = padX + col * (cellW + gap);
        const y = startY + row * (cellH + gap);

        const info = dayCoverMap[d];
        if (info && info.cover && imgCache[info.cover]) {
          drawCoverFit(ctx, imgCache[info.cover], x, y, cellW, cellH, 12, info.title);
        } else {
          drawRoundedRect(ctx, x, y, cellW, cellH, 12);
          ctx.fillStyle = info ? "rgba(99,102,241,0.22)" : "rgba(30,41,59,0.55)";
          ctx.fill();
          ctx.strokeStyle = info ? "rgba(129,140,248,0.5)" : "rgba(148,163,184,0.14)";
          ctx.lineWidth = 2;
          ctx.stroke();
          if (info) {
            ctx.fillStyle = "#E2E8F0";
            ctx.font = "600 20px -apple-system, BlinkMacSystemFont, sans-serif";
            wrapText(ctx, info.title, x + cellW / 2, y + cellH / 2, cellW - 14, 24, 3);
          }
        }

        // Pastille numéro du jour
        ctx.save();
        drawRoundedRect(ctx, x + 6, y + 6, 36, 30, 8);
        ctx.fillStyle = "rgba(11,17,32,0.78)";
        ctx.fill();
        ctx.fillStyle = "#F8FAFC";
        ctx.font = "700 20px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(d), x + 24, y + 28);
        ctx.restore();
      }

      drawBrandFooter(ctx, `Calendrier ${mName} ${year}`, H);
      return [{ label: `Calendrier ${mName} ${year}`, canvas, filename: `statome-calendrier-${year}-${monthIdx + 1}${post ? "-4x5" : ""}.png` }];
    };
    await openStorySlides(build, `Calendrier ${mName} ${year}`);
  };

  // ==========================================
  // 4. EXPORT 2 — CARROUSEL BILAN DU MOIS / ANNÉE (4 SLIDES HD)
  // ==========================================
  // Outils partagés avec story-wrapup.js (bilans du mois et de l'année)
  window.STORY_KIT = {
    W: STORY_W,
    H: STORY_H,
    loadCoverImage,
    drawRoundedRect,
    wrapText,
    openStoryCarouselModal,
    showExportLoading,
    getFormat: () => carouselFormat,
    POST_H
  };

  // ==========================================
  // 5. EXPORT 3 — FICHE AVIS + RADAR 6 CRITÈRES
  // ==========================================
  window.exportBookReviewStory = async function (bookId) {
    const books = (window.state && window.state.books) || [];
    const book = books.find((b) => Number(b.id) === Number(bookId));
    if (!book) return;
    showExportLoading(`Fiche Avis : ${book.title}`);

    const coverImg = await loadCoverImage(book.cover_url);
    const radarLabels = ["Global", "Intrigue", "Persos", "Worldb.", "Plume", "Rythme"];
    const radarValues = [
      book.rating_global || 0,
      book.rating_plot || 0,
      book.rating_chars || 0,
      book.rating_world || 0,
      book.rating_writing || 0,
      book.rating_pacing || 0
    ];
    const gNote = Number(book.rating_global || 0);
    const review = book.final_review && book.final_review.trim() ? book.final_review.trim() : "";

    // Story 9:16 : tout sur une seule image
    const buildStory = () => {
      const { canvas, ctx } = createStoryCanvas();
      // Couverture centrée en haut
      drawCoverFit(ctx, coverImg, (STORY_W - 290) / 2, 105, 290, 435, 20, book.title);

      ctx.textAlign = "center";
      ctx.fillStyle = "#F8FAFC";
      ctx.font = "800 50px -apple-system, BlinkMacSystemFont, sans-serif";
      const afterTitleY = wrapText(ctx, book.title, STORY_W / 2, 605, 920, 58, 2);

      ctx.fillStyle = "#94A3B8";
      ctx.font = "600 32px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText(book.author || "", STORY_W / 2, afterTitleY + 6);

      // Note globale
      const gNote = Number(book.rating_global || 0);
      if (gNote > 0) {
        drawRoundedRect(ctx, STORY_W / 2 - 140, afterTitleY + 34, 280, 68, 34);
        ctx.fillStyle = "rgba(251, 191, 36, 0.18)";
        ctx.fill();
        ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = "#FBBF24";
        ctx.font = "800 38px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.fillText(`★ ${gNote} / 5`, STORY_W / 2, afterTitleY + 81);
      }

      // Radar 6 critères
      const radarLabels = ["Global", "Intrigue", "Persos", "Worldb.", "Plume", "Rythme"];
      const radarValues = [
        book.rating_global || 0,
        book.rating_plot || 0,
        book.rating_chars || 0,
        book.rating_world || 0,
        book.rating_writing || 0,
        book.rating_pacing || 0
      ];
      drawRadarPolygon(ctx, STORY_W / 2, 1075, 225, radarLabels, radarValues);

      // Avis écrit si présent
      if (book.final_review && book.final_review.trim()) {
        const rY = 1430;
        drawRoundedRect(ctx, 80, rY, STORY_W - 160, 290, 24);
        ctx.fillStyle = "rgba(30,41,59,0.78)";
        ctx.fill();
        ctx.strokeStyle = "rgba(148,163,184,0.22)";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = "left";
        ctx.fillStyle = "#818CF8";
        ctx.font = "700 24px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.fillText("MON AVIS", 120, rY + 52);

        ctx.fillStyle = "#E2E8F0";
        ctx.font = "italic 30px Georgia, serif";
        wrapText(ctx, `« ${book.final_review.trim()} »`, 120, rY + 106, STORY_W - 240, 42, 4);
      }


      drawBrandFooter(ctx, "Fiche Avis & Radar");
      return [{ label: `Avis : ${book.title}`, canvas, filename: `statome-avis-${book.id}.png` }];
    };

    // Publication 4:5 : couverture, titre, note et radar sur la première image ; l'avis écrit sur une seconde
    const buildPost = () => {
      const H = POST_H;
      const slides = [];
      {
        const { canvas, ctx } = createStoryCanvas(H);
        drawCoverFit(ctx, coverImg, (STORY_W - 230) / 2, 60, 230, 345, 20, book.title);
        ctx.textAlign = "center";
        ctx.fillStyle = "#F8FAFC";
        ctx.font = "800 46px -apple-system, BlinkMacSystemFont, sans-serif";
        const afterTitleY = wrapText(ctx, book.title, STORY_W / 2, 462, 920, 54, 2);
        ctx.fillStyle = "#94A3B8";
        ctx.font = "600 30px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.fillText(book.author || "", STORY_W / 2, afterTitleY + 4);
        let bottom = afterTitleY + 24;
        if (gNote > 0) {
          drawRoundedRect(ctx, STORY_W / 2 - 130, afterTitleY + 26, 260, 60, 30);
          ctx.fillStyle = "rgba(251, 191, 36, 0.18)";
          ctx.fill();
          ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.fillStyle = "#FBBF24";
          ctx.font = "800 34px -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.fillText(`★ ${gNote} / 5`, STORY_W / 2, afterTitleY + 68);
          bottom = afterTitleY + 86;
        }
        // Le radar occupe tout l'espace restant (les étiquettes dépassent d'environ 75 px de chaque côté)
        const top = bottom + 14;
        const free = H - 150 - top;
        const radius = Math.max(90, Math.min(175, Math.floor(free / 2) - 76));
        drawRadarPolygon(ctx, STORY_W / 2, top + free / 2, radius, radarLabels, radarValues);
        drawBrandFooter(ctx, "Fiche Avis & Radar", H);
        slides.push({ label: `Avis : ${book.title}`, canvas, filename: `statome-avis-${book.id}-1-4x5.png` });
      }
      if (review) {
        const { canvas, ctx } = createStoryCanvas(H);
        drawCoverFit(ctx, coverImg, 80, 80, 130, 195, 14, book.title);
        ctx.textAlign = "left";
        ctx.fillStyle = "#F8FAFC";
        ctx.font = "800 38px -apple-system, BlinkMacSystemFont, sans-serif";
        const afterTitle = wrapText(ctx, book.title, 245, 130, 755, 46, 2);
        ctx.fillStyle = "#94A3B8";
        ctx.font = "600 28px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.fillText(book.author || "", 245, afterTitle + 6);
        if (gNote > 0) {
          ctx.fillStyle = "#FBBF24";
          ctx.font = "800 30px -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.fillText(`★ ${gNote} / 5`, 245, afterTitle + 46);
        }
        const cardY = 330, cardH = H - 150 - cardY - 10;
        drawRoundedRect(ctx, 80, cardY, STORY_W - 160, cardH, 28);
        ctx.fillStyle = "rgba(30,41,59,0.78)";
        ctx.fill();
        ctx.strokeStyle = "rgba(148,163,184,0.22)";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#818CF8";
        ctx.font = "700 26px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.fillText("MON AVIS", 125, cardY + 66);
        const text = `« ${review} »`;
        // Plus gros caractère qui tient dans la carte
        const areaW = STORY_W - 250, areaH = cardH - 150;
        let fs = 40;
        for (; fs > 26; fs -= 2) {
          ctx.font = `italic ${fs}px Georgia, serif`;
          if (countWrapLines(ctx, text, areaW) * Math.round(fs * 1.42) <= areaH) break;
        }
        ctx.font = `italic ${fs}px Georgia, serif`;
        ctx.fillStyle = "#E2E8F0";
        wrapText(ctx, text, 125, cardY + 130, areaW, Math.round(fs * 1.42), Math.max(3, Math.floor(areaH / Math.round(fs * 1.42))));
        drawBrandFooter(ctx, "Mon avis", H);
        slides.push({ label: "Mon avis", canvas, filename: `statome-avis-${book.id}-2-4x5.png` });
      }
      return slides;
    };

    await openStorySlides(async (fmt) => (fmt === "post" ? buildPost() : buildStory()), `Avis : ${book.title}`);
  };

  // ==========================================
  // 6. EXPORT 4 — CARTE CITATION
  // ==========================================
  window.exportQuoteStory = async function (noteId) {
    const notes = (window.state && window.state.notes) || [];
    const books = (window.state && window.state.books) || [];
    const note = notes.find((n) => String(n.id) === String(noteId)); // « local-… » pour une note créée hors-ligne
    if (!note) return;
    const book = books.find((b) => Number(b.id) === Number(note.book_id)) || {};

    showExportLoading("Carte Citation");
    const coverImg = await loadCoverImage(book.cover_url);
    const build = (fmt) => {
      const post = fmt === "post";
      const H = post ? POST_H : STORY_H;
      const { canvas, ctx } = createStoryCanvas(H);

      // Guillemet décoratif
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(129, 140, 248, 0.32)";
      ctx.font = `800 ${post ? 170 : 220}px Georgia, serif`;
      ctx.fillText("“", STORY_W / 2, post ? 270 : 340);

      // Citation centrée : en 4:5, la taille du texte s'adapte à la place disponible
      const text = String(note.content || "").trim();
      const cardH = post ? 190 : 240;
      const cardY = post ? H - 150 - cardH - 14 : 1430;
      const textTop = post ? 350 : 460;
      let fontSize = text.length > 260 ? 38 : (text.length > 140 ? 46 : 54);
      if (post) {
        const room = cardY - 40 - textTop;
        fontSize = 54;
        for (; fontSize > 28; fontSize -= 2) {
          ctx.font = `italic ${fontSize}px Georgia, serif`;
          if (countWrapLines(ctx, text, 860) * Math.round(fontSize * 1.4) <= room) break;
        }
      }
      const lineH = Math.round(fontSize * (post ? 1.4 : 1.42));
      ctx.fillStyle = "#F8FAFC";
      ctx.font = `italic ${fontSize}px Georgia, serif`;
      wrapText(ctx, text, STORY_W / 2, textTop, 860, lineH, post ? Math.max(3, Math.floor((cardY - 40 - textTop) / lineH)) : 13);

      // Carte livre en bas
      drawRoundedRect(ctx, 90, cardY, STORY_W - 180, cardH, 24);
      ctx.fillStyle = "rgba(30,41,59,0.82)";
      ctx.fill();
      ctx.strokeStyle = "rgba(129,140,248,0.35)";
      ctx.lineWidth = 2;
      ctx.stroke();

      const cw = post ? 96 : 120, chh = post ? 144 : 180;
      drawCoverFit(ctx, coverImg, 125, cardY + (cardH - chh) / 2, cw, chh, 12, book.title || "");

      const tx = 125 + cw + 30;
      ctx.textAlign = "left";
      ctx.fillStyle = "#F8FAFC";
      ctx.font = `800 ${post ? 32 : 36}px -apple-system, BlinkMacSystemFont, sans-serif`;
      wrapText(ctx, book.title || note.book_title || "", tx, cardY + (post ? 74 : 90), STORY_W - tx - 120, post ? 40 : 44, 2);

      ctx.fillStyle = "#94A3B8";
      ctx.font = `600 ${post ? 26 : 28}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillText(
        `${book.author || ""}${note.page_number ? ` • p. ${note.page_number}` : ""}`,
        tx,
        cardY + (post ? 150 : 190)
      );

      drawBrandFooter(ctx, note.note_type || "Citation", H);
      return [{ label: "Carte Citation", canvas, filename: `statome-citation-${note.id}${post ? "-4x5" : ""}.png` }];
    };
    await openStorySlides(async (fmt) => build(fmt), "Carte Citation");
  };

  // ==========================================
  // 7. EXPORT 5 — CARTE ADN LECTEUR
  // ==========================================
  window.exportReaderDnaStory = async function (periodKey = "now") {
    showExportLoading("Carte ADN Lecteur");
    const dna = window.computeReaderDna(periodKey);
    const blocks = [
      {
        title: "🎯 MOTEUR DE MES COUPS DE CŒUR",
        val: dna.topDriver ? `${dna.topDriver.emoji} ${dna.topDriver.label} (${String(dna.topDriver.avgTop).replace(".", ",")}/5 sur mes tops)` : "En cours de calcul"
      },
      // Sans temps chronométré, pas de créneau horaire (il afficherait « 0 % du temps »)
      dna.slotBasis !== "none"
        ? { title: "🕒 CRÉNEAU DE PRÉDILECTION", val: `${dna.peakTimeSlot.emoji} ${dna.peakTimeSlot.label} (${dna.peakTimeSlot.pct}% ${dna.slotBasis === "minutes" ? "du temps" : "des lectures"})` }
        : { title: "📖 PAGES LUES", val: `${Number(dna.totalPages || 0).toLocaleString("fr-FR")} pages` },
      {
        title: "⚡ DYNAMIQUE DE LECTURE",
        val: dna.speedCurve[0].pph > 0
          ? `Début ${dna.speedCurve[0].pph} → Milieu ${dna.speedCurve[1].pph || "—"} → Fin ${dna.speedCurve[2].pph || "—"} p/h`
          : (dna.totalHours > 0 ? `${dna.focusPct}% en lecture continue` : `${dna.finishedCount} livre${dna.finishedCount > 1 ? "s" : ""} terminé${dna.finishedCount > 1 ? "s" : ""}`)
      },
      {
        title: "📚 GENRE SIGNATURE",
        val: dna.mostReadGenre
          ? `${dna.mostReadGenre.genre} (${dna.mostReadGenre.read} lus${dna.mostReadGenre.avgRating ? ` • ★ ${String(dna.mostReadGenre.avgRating).replace(".", ",")}` : ""})`
          : `${dna.finishedCount} livres terminés`
      }
    ];
    const winInfo = dna.window;
    const footerCount = winInfo ? winInfo.finishedCount : dna.finishedCount;
    const footerHours = winInfo ? winInfo.totalHours : dna.totalHours;
    const footerScope = dna.periodFullLabel
      ? ` • ${dna.periodFullLabel}`
      : (winInfo && !winInfo.isGlobal ? ` • ${winInfo.label}` : "");
    const footerText = `${footerCount} livres${footerHours > 0 ? ` • ${String(footerHours).replace(".", ",")} h lues` : ""}${footerScope}`;

    const build = (fmt) => {
      const post = fmt === "post";
      const H = post ? POST_H : STORY_H;
      const { canvas, ctx } = createStoryCanvas(H);

      ctx.textAlign = "center";
      ctx.fillStyle = "#818CF8";
      ctx.font = "700 30px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText(dna.periodFullLabel ? `MON ADN · ${dna.periodFullLabel.toUpperCase()}` : "MON ADN LECTEUR", STORY_W / 2, post ? 100 : 135);

      ctx.font = `${post ? 96 : 120}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillText(dna.archetype.emoji, STORY_W / 2, post ? 215 : 295);

      ctx.fillStyle = "#F8FAFC";
      ctx.font = `800 ${post ? 58 : 64}px -apple-system, BlinkMacSystemFont, sans-serif`;
      wrapText(ctx, dna.archetype.title, STORY_W / 2, post ? 290 : 390, 920, post ? 66 : 72, 2);

      ctx.fillStyle = "#CBD5E1";
      ctx.font = `500 ${post ? 28 : 30}px -apple-system, BlinkMacSystemFont, sans-serif`;
      wrapText(ctx, dna.archetype.desc, STORY_W / 2, post ? 372 : 485, 860, post ? 38 : 42, post ? 2 : 3);

      // 4 blocs d'insights ADN
      let curY = post ? 480 : 640;
      const blockH = post ? 160 : 175;
      const step = post ? 176 : 205;
      for (const bl of blocks) {
        drawRoundedRect(ctx, 80, curY, STORY_W - 160, blockH, 24);
        ctx.fillStyle = "rgba(30,41,59,0.82)";
        ctx.fill();
        ctx.strokeStyle = "rgba(129,140,248,0.32)";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = "left";
        ctx.fillStyle = "#818CF8";
        ctx.font = "700 24px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.fillText(bl.title, 120, curY + (post ? 50 : 58));

        ctx.fillStyle = "#F8FAFC";
        ctx.font = `800 ${post ? 34 : 36}px -apple-system, BlinkMacSystemFont, sans-serif`;
        wrapText(ctx, bl.val, 120, curY + (post ? 106 : 118), STORY_W - 240, post ? 42 : 44, 2);
        curY += step;
      }

      const slides = [];
      // Mots-clés des notes : en Story sous les blocs, en 4:5 sur une image à part (pas de place sinon)
      if (!post && dna.topKeywords.length > 0) {
        ctx.textAlign = "center";
        ctx.fillStyle = "#94A3B8";
        ctx.font = "700 24px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.fillText("MOTIFS RÉCURRENTS DANS MES NOTES", STORY_W / 2, 1510);

        ctx.fillStyle = "#38BDF8";
        ctx.font = "700 34px -apple-system, BlinkMacSystemFont, sans-serif";
        wrapText(ctx, dna.topKeywords.slice(0, 6).map((k) => `#${k.word}`).join("   "), STORY_W / 2, 1575, 900, 48, 2);
      }
      drawBrandFooter(ctx, footerText, H);
      slides.push({ label: "Mon ADN Lecteur", canvas, filename: `statome-adn-lecteur${post ? "-1-4x5" : ""}.png` });

      if (post && dna.topKeywords.length > 0) {
        const k = createStoryCanvas(H);
        const kc = k.ctx;
        kc.textAlign = "center";
        kc.fillStyle = "#818CF8";
        kc.font = "700 30px -apple-system, BlinkMacSystemFont, sans-serif";
        kc.fillText("MON ADN LECTEUR", STORY_W / 2, 100);
        kc.fillStyle = "#F8FAFC";
        kc.font = "800 58px -apple-system, BlinkMacSystemFont, sans-serif";
        kc.fillText("Motifs récurrents", STORY_W / 2, 190);
        kc.fillStyle = "#94A3B8";
        kc.font = "600 28px -apple-system, BlinkMacSystemFont, sans-serif";
        kc.fillText("dans mes notes", STORY_W / 2, 238);
        const words = dna.topKeywords.slice(0, 8).map((w) => `#${w.word}`);
        kc.fillStyle = "#38BDF8";
        kc.font = "800 58px -apple-system, BlinkMacSystemFont, sans-serif";
        words.forEach((w, i) => kc.fillText(w, STORY_W / 2, 400 + i * 100));
        drawBrandFooter(kc, footerText, H);
        slides.push({ label: "Motifs récurrents", canvas: k.canvas, filename: "statome-adn-lecteur-2-4x5.png" });
      }
      return slides;
    };
    await openStorySlides(async (fmt) => build(fmt), "Mon ADN Lecteur");
  };
})();
