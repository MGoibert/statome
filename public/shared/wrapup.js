/**
 * StaTome — Statistiques d'un bilan (mois ou année) pour les stories.
 *
 * Fonction pure : `STATOME_WRAPUP.compute(ctx)` ne touche ni au DOM ni à l'état global.
 * Elle compare toujours la période à la précédente et prépare les records, séries, genres, auteurs, formats…
 */
(function initStaTomeWrapup(root) {
  const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const GENRE_COLORS = ["#818CF8", "#38BDF8", "#34D399", "#FBBF24", "#F472B6", "#A78BFA"];
  const DAY_MS = 86400000;

  const two = (n) => String(n).padStart(2, "0");
  const dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const round1 = (n) => Math.round(n * 10) / 10;

  function formatKind(b) {
    const f = String((b && b.format) || "");
    if (/audio/i.test(f)) return "audio";
    if (/num[ée]rique|liseuse|e-?book|kindle|kobo/i.test(f)) return "ebook";
    const genres = Array.isArray(b && b.genres) ? b.genres : [];
    if (/manga|bd|comics/i.test(f) || genres.includes("Manga / BD & Graphique")) return "graphic";
    return "paper";
  }

  function periodBounds(mode, now) {
    const y = now.getFullYear();
    const m = now.getMonth();
    if (mode === "month") {
      const prev = new Date(y, m - 1, 1);
      return {
        prefix: `${y}-${two(m + 1)}`,
        prevPrefix: `${prev.getFullYear()}-${two(prev.getMonth() + 1)}`,
        label: `${cap(MONTHS[m])} ${y}`,
        shortLabel: MONTHS[m],
        prevLabel: MONTHS[prev.getMonth()],
        start: new Date(y, m, 1),
        daysTotal: new Date(y, m + 1, 0).getDate()
      };
    }
    return {
      prefix: String(y),
      prevPrefix: String(y - 1),
      label: String(y),
      shortLabel: String(y),
      prevLabel: String(y - 1),
      start: new Date(y, 0, 1),
      daysTotal: (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 366 : 365
    };
  }

  /**
   * @param {object} ctx
   * @param {Array}  ctx.books     livres (tomes de séries « dépliés »)
   * @param {Array}  ctx.sessions
   * @param {'month'|'year'} ctx.mode
   * @param {Date}   [ctx.now]
   * @param {object} [ctx.goals]   { annual_books }
   */
  function compute(ctx) {
    const now = ctx.now || new Date();
    const mode = ctx.mode === "year" ? "year" : "month";
    const books = ctx.books || [];
    const sessions = ctx.sessions || [];
    const per = periodBounds(mode, now);

    const sessionDay = (s) => {
      const d = new Date(s.start_time);
      return isNaN(d.getTime()) ? "" : dayKey(d);
    };
    const lastSessionByBook = {};
    for (const s of sessions) {
      const k = sessionDay(s);
      const id = Number(s.book_id);
      if (k && (!lastSessionByBook[id] || k > lastSessionByBook[id])) lastSessionByBook[id] = k;
    }
    const finishedDay = (b) => {
      if (b.finished_at) return String(b.finished_at).slice(0, 10);
      return lastSessionByBook[Number(b.parent_book_id || b.id)] || "";
    };
    const inPeriod = (prefix) => books.filter((b) => b.status === "Terminé" && finishedDay(b).startsWith(prefix));
    const sessionsIn = (prefix) => sessions.filter((s) => sessionDay(s).startsWith(prefix));
    const sum = (arr, f) => arr.reduce((a, x) => a + Number(f(x) || 0), 0);

    // ---- Période et période précédente
    const periodBooks = inPeriod(per.prefix).sort((a, b) =>
      Number(b.rating_global || 0) - Number(a.rating_global || 0) || finishedDay(b).localeCompare(finishedDay(a)));
    // Tomes (quantité) vs séries (goûts) : les totaux comptent les tomes, les répartitions la série une fois
    const S = root.STATOME_SERIES;
    const works = S.collapse(periodBooks).sort((a, b) =>
      Number(b.rating_global || 0) - Number(a.rating_global || 0) || String(finishedDay(b)).localeCompare(String(finishedDay(a))));
    const tomeCount = S.tomeCount(periodBooks);
    const prevBooks = inPeriod(per.prefix === per.prevPrefix ? "-" : per.prevPrefix);
    const pSessions = sessionsIn(per.prefix);
    const prevSessions = sessionsIn(per.prevPrefix);

    // Pages : le plus grand entre les pages des sessions et celles des livres terminés (une bibliothèque importée n'a pas
    // de sessions : sans cela, une seule session donnait « 40 livres lus, 30 pages »). Même règle pour la période précédente.
    const pages = Math.max(sum(pSessions, (s) => s.pages_read), sum(periodBooks, (b) => b.page_count));
    const prevPages = Math.max(sum(prevSessions, (s) => s.pages_read), sum(prevBooks, (b) => b.page_count));
    // Les lectures notées racontent-elles la période ? Au moins la moitié des livres terminés ont une session
    // (chronométrée ou « Marque-page »). Sinon le bilan n'affiche ni séries, ni jours (ils seraient vides ou trompeurs).
    const trackedIds = new Set(pSessions.map((s) => Number(s.book_id)));
    const trackedBooks = periodBooks.filter((b) => trackedIds.has(Number(b.parent_book_id || b.id))).length;
    const tracked = pSessions.length > 0 && (periodBooks.length === 0 || trackedBooks * 2 >= periodBooks.length);
    // Le temps de lecture ne vient que des sessions chronométrées : sans elles, ni minutes, ni durées, ni horaires
    const timedSessions = pSessions.filter((s) => Number(s.duration_minutes) > 0);
    const chrono = tracked && timedSessions.length > 0;
    const minutes = Math.round(sum(pSessions, (s) => s.duration_minutes));
    const prevMinutes = Math.round(sum(prevSessions, (s) => s.duration_minutes));

    const rated = works.filter((b) => Number(b.rating_global) > 0);
    const avgRating = rated.length > 0 ? Math.round((sum(rated, (b) => b.rating_global) / rated.length) * 100) / 100 : null;

    // ---- Activité
    const activeDays = new Set(pSessions.map(sessionDay).filter(Boolean));
    const isCurrent = mode === "month"
      ? per.prefix === `${now.getFullYear()}-${two(now.getMonth() + 1)}`
      : per.prefix === String(now.getFullYear());
    const elapsedDays = isCurrent ? Math.max(1, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - per.start) / DAY_MS) + 1) : per.daysTotal;

    let bestStreak = 0;
    let run = 0;
    for (let i = 0; i < elapsedDays; i++) {
      const d = new Date(per.start.getTime() + i * DAY_MS);
      if (activeDays.has(dayKey(d))) { run++; bestStreak = Math.max(bestStreak, run); } else { run = 0; }
    }

    const byDay = {};
    for (const s of pSessions) {
      const k = sessionDay(s);
      if (!k) continue;
      byDay[k] = byDay[k] || { date: k, pages: 0, minutes: 0 };
      byDay[k].pages += Number(s.pages_read || 0);
      byDay[k].minutes += Number(s.duration_minutes || 0);
    }
    const bestDay = Object.values(byDay).sort((a, b) => b.pages - a.pages || b.minutes - a.minutes)[0] || null;
    const longest = [...timedSessions].sort((a, b) => Number(b.duration_minutes) - Number(a.duration_minutes))[0] || null;

    // Jours de la semaine : minutes lues avec le chrono, sinon nombre de jours lus
    const weekday = [0, 0, 0, 0, 0, 0, 0];
    if (minutes > 0) {
      for (const s of pSessions) {
        const d = new Date(s.start_time);
        if (!isNaN(d.getTime())) weekday[(d.getDay() + 6) % 7] += Number(s.duration_minutes || 0);
      }
    } else {
      for (const k of activeDays) {
        const [yy, mm, dd] = k.split("-").map(Number);
        weekday[(new Date(yy, mm - 1, dd).getDay() + 6) % 7] += 1;
      }
    }
    const slotNames = ["Matin", "Midi", "Après-midi", "Soirée", "Nuit"];
    const slotMins = [0, 0, 0, 0, 0];
    for (const s of pSessions) {
      const d = new Date(s.start_time);
      if (isNaN(d.getTime())) continue;
      const h = d.getHours();
      slotMins[h >= 5 && h < 11 ? 0 : (h >= 11 && h < 14 ? 1 : (h >= 14 && h < 18 ? 2 : (h >= 18 && h < 22 ? 3 : 4)))] += Number(s.duration_minutes || 0);
    }
    // Sans chrono : les lectures à l'heure connue (heure réelle de début) disent le moment préféré
    const slotReads = [0, 0, 0, 0, 0];
    for (const s of pSessions) {
      const d = new Date(s.start_time);
      if (isNaN(d.getTime()) || s.time_unknown) continue;
      const h = d.getHours();
      slotReads[h >= 5 && h < 11 ? 0 : (h >= 11 && h < 14 ? 1 : (h >= 14 && h < 18 ? 2 : (h >= 18 && h < 22 ? 3 : 4)))] += 1;
    }
    const slotByTime = slotMins.reduce((a, b) => a + b, 0) > 0;
    const slotWeights = slotByTime ? slotMins : slotReads;
    const slotTotal = slotWeights.reduce((a, b) => a + b, 0);
    const slotIdx = slotWeights.indexOf(Math.max(...slotWeights));
    const focusMinutes = sum(pSessions.filter((s) => s.is_focused !== false), (s) => s.duration_minutes);
    const focusPages = sum(pSessions.filter((s) => s.is_focused !== false), (s) => s.pages_read);

    // Année : minutes et livres par mois
    const months = Array.from({ length: 12 }, (_, m) => {
      const pre = `${now.getFullYear()}-${two(m + 1)}`;
      return {
        m,
        label: cap(MONTHS[m]).slice(0, 3),
        minutes: Math.round(sum(sessionsIn(pre), (s) => s.duration_minutes)),
        books: books.filter((b) => b.status === "Terminé" && finishedDay(b).startsWith(pre)).length
      };
    });
    const bestMonth = mode === "year" ? [...months].sort((a, b) => b.books - a.books || b.minutes - a.minutes)[0] : null;

    // ---- Genres, auteurs, formats, tailles
    const genreCount = {};
    for (const b of works) for (const g of (Array.isArray(b.genres) ? b.genres : [])) genreCount[g] = (genreCount[g] || 0) + 1;
    const genreRanking = Object.entries(genreCount).sort((a, b) => b[1] - a[1]);
    const genreTotal = genreRanking.reduce((a, [, c]) => a + c, 0) || 1;
    const topGenres = genreRanking.slice(0, 5).map(([name, count], i) => ({ name, count, pct: Math.round((count / genreTotal) * 100), color: GENRE_COLORS[i] }));
    const otherCount = genreRanking.slice(5).reduce((a, [, c]) => a + c, 0);
    if (otherCount > 0) topGenres.push({ name: "Autres", count: otherCount, pct: Math.round((otherCount / genreTotal) * 100), color: GENRE_COLORS[5] });

    const subCount = {};
    for (const b of works) for (const sg of (Array.isArray(b.fantasy_subgenres) ? b.fantasy_subgenres : [])) subCount[sg] = (subCount[sg] || 0) + 1;
    const subgenres = Object.entries(subCount).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, count]) => ({ name, count }));

    // Auteurs : classés par nombre d'ŒUVRES (une série = une œuvre), avec le détail des tomes
    const authorCount = {};
    for (const b of works) {
      const a = String(b.author || "").split(/\s*(?:,|;|&)\s*/)[0].trim();
      if (!a || /inconnu|collectif|rédaction|redaction/i.test(a)) continue;
      authorCount[a] = authorCount[a] || { count: 0, tomes: 0 };
      authorCount[a].count += 1;
      authorCount[a].tomes += Number(b.tome_count || 0);
    }
    const topAuthors = Object.entries(authorCount).sort((a, b) => b[1].count - a[1].count || b[1].tomes - a[1].tomes)
      .slice(0, 3).map(([name, v]) => ({ name, count: v.count, tomes: v.tomes }));

    const countries = Array.from(new Set(works.map((b) => String(b.author_country || "").trim()).filter(Boolean)));

    const formats = { paper: 0, ebook: 0, audio: 0, graphic: 0 };
    for (const b of works) formats[formatKind(b)] += 1;

    const sizes = { court: 0, moyen: 0, long: 0, pave: 0 };
    const novels = works.filter((b) => formatKind(b) !== "graphic" && Number(b.page_count) > 20);
    for (const b of novels) {
      const p = Number(b.page_count);
      if (p < 300) sizes.court++; else if (p < 500) sizes.moyen++; else if (p < 800) sizes.long++; else sizes.pave++;
    }
    const biggest = [...novels].sort((a, b) => Number(b.page_count) - Number(a.page_count))[0] || null;

    // Lecture express : livre fini le plus vite
    let fastest = null;
    for (const b of works) {
      if (formatKind(b) === "graphic" || !b.started_at || !b.finished_at || Number(b.page_count) < 100) continue;
      const days = Math.round((new Date(b.finished_at) - new Date(b.started_at)) / DAY_MS) + 1;
      if (days >= 1 && days <= 120 && (!fastest || days < fastest.days)) fastest = { title: b.title, days, pages: Number(b.page_count) };
    }

    // ---- Objectif annuel
    const yearPrefix = String(now.getFullYear());
    const yearTarget = Number((ctx.goals && ctx.goals.annual_books) || 0);
    // Objectif annuel : selon le réglage « Les tomes comptent » (ctx.countTomes, vrai par défaut)
    const yearDone = books.filter((b) => b.status === "Terminé" && finishedDay(b).startsWith(yearPrefix)
      && (ctx.countTomes !== false || !b.is_expanded_tome)).length;

    const dnf = books.filter((b) => b.status === "DNF").length;
    const favorite = rated[0] || works[0] || null;

    return {
      mode, label: per.label, shortLabel: per.shortLabel, prevLabel: per.prevLabel, prefix: per.prefix,
      hasData: periodBooks.length > 0 || pSessions.length > 0,
      books: works, count: periodBooks.length, tomeCount, workCount: works.length,
      prevCount: prevBooks.length, deltaBooks: periodBooks.length - prevBooks.length,
      chrono, tracked, pages, prevPages, minutes, hours: round1(minutes / 60), prevMinutes,
      avgRating, ratedCount: rated.length,
      favorite, podium: works.slice(0, 3),
      activeDays: activeDays.size, elapsedDays, daysTotal: per.daysTotal, bestStreak,
      bestDay, longest, weekday, months, bestMonth,
      sessionCount: pSessions.length, avgSessionMin: timedSessions.length > 0 ? Math.round(minutes / timedSessions.length) : 0,
      focusPct: minutes > 0 ? Math.round((focusMinutes / minutes) * 100) : 100,
      speedPph: focusMinutes > 0 && focusPages > 0 ? Math.round((focusPages / focusMinutes) * 60) : 0,
      peakSlot: slotTotal > 0 ? { label: slotNames[slotIdx], pct: Math.round((slotWeights[slotIdx] / slotTotal) * 100), basis: slotByTime ? "minutes" : "sessions" } : null,
      genres: topGenres, genreCount: genreRanking.length, subgenres, topAuthors, countries,
      formats, sizes, avgPages: novels.length > 0 ? Math.round(sum(novels, (b) => b.page_count) / novels.length) : 0, biggest, fastest,
      goal: { target: yearTarget, done: yearDone, pct: yearTarget > 0 ? Math.min(100, Math.round((yearDone / yearTarget) * 100)) : 0 },
      dnf
    };
  }

  /**
   * Date de référence d'un bilan : aujourd'hui pour la période en cours ; pour une période passée, son DERNIER jour
   * (sinon un mois terminé serait compté comme à moitié écoulé : « 26 jours lus sur 15 »).
   * `back` : nombre de mois (ou d'années) en arrière.
   */
  function referenceDate(mode, back, today = new Date()) {
    if (!(back > 0)) return today;
    return mode === "year"
      ? new Date(today.getFullYear() - back, 11, 31, 12)
      : new Date(today.getFullYear(), today.getMonth() - back + 1, 0, 12);
  }

  root.STATOME_WRAPUP = { compute, referenceDate, GENRE_COLORS };
})(typeof globalThis !== "undefined" ? globalThis : window);
