/**
 * StaTome — Profil « ADN lecteur » : archétype, traits, portrait chiffré et prochain défi.
 *
 * Fonction pure (aucun accès au DOM ni à l'état global) : `STATOME_DNA.buildProfile(ctx)`.
 * Chaque archétype reçoit un score de 0 à 1 selon les habitudes réelles ; le plus fort devient l'archétype,
 * les suivants deviennent des « traits ». Aucun archétype n'est affiché sans données suffisantes.
 */
(function initStaTomeDna(root) {
  const DAY = 86400000;
  const MIN_BOOKS = 3;
  const MIN_HOURS = 3;

  const GENRE_EMOJI = {
    "Fantasy": "🐉",
    "Science-Fiction": "🚀",
    "Thriller / Polar": "🕵️",
    "Romance": "💞",
    "Littérature & Contemporain": "🪶",
    "Historique": "🏛️",
    "Horreur & Fantastique": "👻",
    "Manga / BD & Graphique": "🗯️",
    "Non-Fiction & Essais": "🧠"
  };

  const pct = (n) => Math.round(n * 100);
  const clamp01 = (n) => Math.max(0, Math.min(1, n));
  // 0,5 quand le seuil est atteint, jusqu'à 1 au plafond
  const score = (value, threshold, ceiling) => 0.5 + 0.5 * clamp01((value - threshold) / Math.max(0.0001, ceiling - threshold));
  const median = (arr) => {
    if (arr.length === 0) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  };
  const fr = (n, d = 1) => String(Math.round(n * 10 ** d) / 10 ** d).replace(".", ",");
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

  function formatKind(b) {
    const f = String((b && b.format) || "");
    if (/audio/i.test(f)) return "audio";
    if (/num[ée]rique|liseuse|e-?book|kindle|kobo/i.test(f)) return "ebook";
    const genres = Array.isArray(b && b.genres) ? b.genres : [];
    if (/manga|bd|comics/i.test(f) || genres.includes("Manga / BD & Graphique")) return "graphic";
    return "paper";
  }

  function primaryAuthorKey(b) {
    const a = String((b && b.author) || "").split(/\s*(?:,|;|&)\s*/)[0].trim().toLowerCase();
    return /inconnu|collectif|rédaction|redaction/.test(a) ? "" : a;
  }

  function dayKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  /**
   * @param {object} ctx
   * @param {Array}  ctx.books       livres (tomes de séries déjà « dépliés »)
   * @param {Array}  ctx.sessions    sessions de lecture
   * @param {number} ctx.totalMinutes
   * @param {Array}  ctx.slots       tranches horaires { id, label, mins, pct }
   * @param {object} ctx.peakTimeSlot
   * @param {number} ctx.focusPct
   * @param {number} ctx.weekendPct
   * @param {number} ctx.speedPph    vitesse Focus globale (pages/h), 0 si inconnue
   * @param {Date}   [ctx.now]
   */
  function buildProfile(ctx) {
    const now = ctx.now || new Date();
    const books = ctx.books || [];
    const sessions = ctx.sessions || [];
    const S = root.STATOME_SERIES;
    // Tomes → séries : une série entière = une œuvre pour décrire les goûts (genres, auteurs, notes, sagas)
    const finished = S.collapse(books.filter((b) => b.status === "Terminé"));
    const dnf = books.filter((b) => b.status === "DNF");
    const totalHours = (ctx.totalMinutes || 0) / 60;
    const progress = {
      books: finished.length, needBooks: MIN_BOOKS,
      hours: Math.round(totalHours * 10) / 10, needHours: MIN_HOURS
    };
    const ready = finished.length >= MIN_BOOKS && totalHours >= MIN_HOURS;

    // ---------- Mesures ----------
    const m = {};
    m.sessionCount = sessions.length;
    m.avgSessionMin = sessions.length > 0 ? Math.round((ctx.totalMinutes || 0) / sessions.length) : 0;

    const days30 = new Set();
    const since30 = now.getTime() - 30 * DAY;
    for (const s of sessions) {
      const t = new Date(s.start_time);
      if (!isNaN(t.getTime()) && t.getTime() >= since30 && t.getTime() <= now.getTime() + DAY) days30.add(dayKey(t));
    }
    m.readingDays30 = days30.size;

    const since365 = now.getTime() - 365 * DAY;
    const finishedYear = finished.filter((b) => b.finished_at && new Date(b.finished_at).getTime() >= since365);
    m.booksPerMonth = finishedYear.length / 12;

    // Genres
    const genreCount = {};
    for (const b of finished) {
      const gs = Array.isArray(b.genres) && b.genres.length > 0 ? b.genres : [];
      for (const g of gs) genreCount[g] = (genreCount[g] || 0) + 1;
    }
    const genreRanking = Object.entries(genreCount).sort((a, b) => b[1] - a[1]);
    const genreTotal = genreRanking.reduce((a, [, c]) => a + c, 0);
    m.topGenre = genreRanking[0] ? genreRanking[0][0] : "";
    m.topGenreShare = genreTotal > 0 ? genreRanking[0][1] / genreTotal : 0;
    m.genreDistinct = genreRanking.length;
    m.genreMix = genreRanking.slice(0, 3).map(([g, c]) => ({ genre: g, share: genreTotal > 0 ? c / genreTotal : 0 }));

    // Formats : part du TEMPS de lecture par type (un tome de manga se lit en 30 min, pas comme un roman) ;
    // à défaut de sessions, part des œuvres terminées
    const kinds = { paper: 0, ebook: 0, audio: 0, graphic: 0 };
    const kindOfBook = {};
    for (const b of books) kindOfBook[Number(b.parent_book_id || b.id)] = formatKind(b);
    let kindMinutes = 0;
    for (const s of sessions) {
      const k = kindOfBook[Number(s.book_id)];
      if (!k) continue;
      kinds[k] += Number(s.duration_minutes || 0);
      kindMinutes += Number(s.duration_minutes || 0);
    }
    if (kindMinutes <= 0) {
      for (const k of Object.keys(kinds)) kinds[k] = 0;
      for (const b of finished) kinds[formatKind(b)] += 1;
      kindMinutes = finished.length;
    }
    const kindTotal = kindMinutes || 1;
    m.share = {
      paper: kinds.paper / kindTotal, ebook: kinds.ebook / kindTotal,
      audio: kinds.audio / kindTotal, graphic: kinds.graphic / kindTotal
    };

    // Longueur
    const pages = finished.filter((b) => formatKind(b) !== "graphic" && Number(b.page_count) > 20).map((b) => Number(b.page_count));
    m.medianPages = median(pages);
    m.pageSample = pages.length;

    // Séries et fidélité aux auteurs
    m.sagaShare = finished.length > 0 ? finished.filter((b) => Boolean(b.series_name)).length / finished.length : 0;
    const authorCount = {};
    for (const b of finished) {
      const k = primaryAuthorKey(b);
      if (k) authorCount[k] = (authorCount[k] || 0) + 1;
    }
    const authorKeys = Object.keys(authorCount);
    m.authorDistinct = authorKeys.length;
    const authored = authorKeys.reduce((a, k) => a + authorCount[k], 0);
    m.authorRepeatShare = authored > 0 ? authorKeys.filter((k) => authorCount[k] >= 2).reduce((a, k) => a + authorCount[k], 0) / authored : 0;

    // Notes
    const rated = finished.filter((b) => Number(b.rating_global) > 0);
    m.ratedCount = rated.length;
    m.avgRating = rated.length > 0 ? rated.reduce((a, b) => a + Number(b.rating_global), 0) / rated.length : 0;
    m.topRatedShare = rated.length > 0 ? rated.filter((b) => Number(b.rating_global) >= 4.5).length / rated.length : 0;

    // Abandons
    m.dnfRate = finished.length + dnf.length > 0 ? dnf.length / (finished.length + dnf.length) : 0;

    // Temps pour finir un livre
    const spans = [];
    for (const b of finished) {
      if (!b.started_at || !b.finished_at) continue;
      const d = Math.round((new Date(b.finished_at) - new Date(b.started_at)) / DAY) + 1;
      if (d >= 1 && d <= 180) spans.push(d);
    }
    m.finishSpans = spans.length;
    m.avgFinishDays = spans.length > 0 ? Math.round(spans.reduce((a, d) => a + d, 0) / spans.length) : 0;

    const peak = ctx.peakTimeSlot || { id: "", pct: 0, label: "" };
    const focusPct = ctx.focusPct == null ? 100 : ctx.focusPct;
    const weekendPct = ctx.weekendPct || 0;
    const enoughBooks = finished.length >= MIN_BOOKS;

    // ---------- Archétypes candidats ----------
    const cands = [];
    const add = (c) => { if (c.score >= 0.5) cands.push(c); };

    add({
      id: "night", emoji: "🌙", title: "Noctambule immersif",
      tagline: "Quand la maison s'endort, tu ouvres ton livre.",
      fact: `${peak.pct} % de ton temps de lecture se passe entre 22 h et 5 h.`,
      score: peak.id === "night" ? score(peak.pct, 30, 70) : 0
    });
    add({
      id: "dawn", emoji: "🌅", title: "Lecteur de l'aube",
      tagline: "Tu démarres tes journées un livre à la main, avant le tumulte.",
      fact: `${peak.pct} % de ta lecture a lieu entre 5 h et 11 h.`,
      score: peak.id === "morning" ? score(peak.pct, 28, 65) : 0
    });
    add({
      id: "sagas", emoji: "🐉", title: "Dévoreur de sagas",
      tagline: "Tu aimes les grands univers au long cours, où l'on s'attache sur plusieurs tomes.",
      fact: `${pct(m.sagaShare)} % de tes livres terminés font partie d'une série.`,
      score: enoughBooks ? score(m.sagaShare, 0.55, 0.95) : 0
    });
    add({
      id: "specialist", emoji: GENRE_EMOJI[m.topGenre] || "🎯", title: m.topGenre ? `Passionné de ${m.topGenre}` : "Passionné",
      tagline: "Tu sais ce que tu aimes et tu y reviens avec bonheur.",
      fact: `${pct(m.topGenreShare)} % de tes lectures terminées sont du ${m.topGenre}.`,
      score: finished.length >= 5 && m.topGenre ? score(m.topGenreShare, 0.6, 0.95) : 0
    });
    add({
      id: "explorer", emoji: "🧭", title: "Explorateur littéraire",
      tagline: "Tu butines d'un genre à l'autre sans te fixer de frontières.",
      fact: `${plural(m.genreDistinct, "genre", "genres")} différents sur ${plural(finished.length, "livre terminé", "livres terminés")}.`,
      score: finished.length >= 5 && m.genreDistinct >= 5 && m.topGenreShare < 0.4 ? score(m.genreDistinct, 5, 9) : 0
    });
    add({
      id: "weekend", emoji: "🛋️", title: "Marathonien du week-end",
      tagline: "Tu profites de tes week-ends pour enchaîner de longues sessions.",
      fact: `${weekendPct} % de ton temps de lecture tombe un samedi ou un dimanche.`,
      score: score(weekendPct, 45, 80)
    });
    add({
      id: "focus", emoji: "🎯", title: "Lecteur chirurgical",
      tagline: "Des sessions concentrées et intenses, où chaque minute compte.",
      fact: `${focusPct} % de tes sessions sont en mode Focus.`,
      score: (ctx.totalMinutes || 0) >= 120 ? score(focusPct, 80, 100) : 0
    });
    add({
      id: "nomad", emoji: "🚆", title: "Lecteur nomade",
      tagline: "Tu lis par petits morceaux : transports, salles d'attente, pauses.",
      fact: `${100 - focusPct} % de tes sessions se font en mode Détente, avec ${m.avgSessionMin} min en moyenne par session.`,
      score: (ctx.totalMinutes || 0) >= 120 && sessions.length >= 8 ? score(100 - focusPct, 45, 85) : 0
    });
    add({
      id: "metronome", emoji: "⏱️", title: "Métronome",
      tagline: "Tu lis presque chaque jour : la lecture fait partie de ta routine.",
      fact: `${m.readingDays30} jours de lecture sur les 30 derniers.`,
      score: score(m.readingDays30, 20, 29)
    });
    add({
      id: "lightning", emoji: "⚡", title: "Lecteur éclair",
      tagline: "Un livre commencé est vite terminé : tu ne traînes pas.",
      fact: `Tu finis un livre en ${m.avgFinishDays} jours en moyenne.`,
      score: m.finishSpans >= 3 ? score(6 - m.avgFinishDays, 1, 4) : 0
    });
    add({
      id: "savourer", emoji: "🍷", title: "Savoureur",
      tagline: "Tu prends ton temps : un livre se déguste, il ne se dévore pas.",
      fact: `Tu mets en moyenne ${m.avgFinishDays} jours pour finir un livre.`,
      score: m.finishSpans >= 3 ? score(m.avgFinishDays, 25, 60) : 0
    });
    add({
      id: "bricks", emoji: "🧱", title: "Amateur de pavés",
      tagline: "Plus c'est épais, plus tu es content.",
      fact: `Ton livre médian fait ${m.medianPages} pages.`,
      score: m.pageSample >= 4 ? score(m.medianPages, 480, 800) : 0
    });
    add({
      id: "short", emoji: "✂️", title: "Fan de formats courts",
      tagline: "Efficace et direct : tu préfères les livres qu'on finit d'une traite.",
      fact: `Ton livre médian fait ${m.medianPages} pages.`,
      score: m.pageSample >= 4 ? score(300 - m.medianPages, 50, 150) : 0
    });
    add({
      id: "critic", emoji: "🧐", title: "Critique exigeant",
      tagline: "Les 5 étoiles se méritent : tu notes avec sévérité.",
      fact: `Ta note moyenne est de ${fr(m.avgRating)}/5 sur ${plural(m.ratedCount, "livre noté", "livres notés")}.`,
      score: m.ratedCount >= 5 ? score(3.5 - m.avgRating, 0, 1) : 0
    });
    add({
      id: "enthusiast", emoji: "🤩", title: "Lecteur enthousiaste",
      tagline: "Tu t'emballes facilement : la plupart de tes lectures te plaisent.",
      fact: `${pct(m.topRatedShare)} % de tes livres notés reçoivent 4,5/5 ou plus.`,
      score: m.ratedCount >= 5 ? score(m.avgRating, 4.2, 4.9) : 0
    });
    add({
      id: "selective", emoji: "🚪", title: "Lecteur sélectif",
      tagline: "La vie est trop courte pour les mauvais livres : tu sais refermer sans regret.",
      fact: `${plural(dnf.length, "livre abandonné", "livres abandonnés")} pour ${plural(finished.length, "terminé", "terminés")}.`,
      score: finished.length + dnf.length >= 6 ? score(m.dnfRate, 0.25, 0.5) : 0
    });
    add({
      id: "listener", emoji: "🎧", title: "Oreille attentive",
      tagline: "Tu lis aussi avec les oreilles, et ça te réussit.",
      fact: `${pct(m.share.audio)} % de tes livres terminés sont des livres audio.`,
      score: enoughBooks ? score(m.share.audio, 0.3, 0.8) : 0
    });
    add({
      id: "graphic", emoji: "🗯️", title: "Chasseur de cases",
      tagline: "Manga, BD, comics : tu lis avec les yeux et l'imagination.",
      fact: `${pct(m.share.graphic)} % de ton temps de lecture est consacré aux mangas ou aux BD.`,
      score: enoughBooks ? score(m.share.graphic, 0.4, 0.9) : 0
    });
    add({
      id: "loyal", emoji: "🤝", title: "Fidèle à ses auteurs",
      tagline: "Quand un auteur te plaît, tu le suis partout.",
      fact: `${pct(m.authorRepeatShare)} % de tes livres terminés viennent d'un auteur que tu as lu plusieurs fois.`,
      score: finished.length >= 6 ? score(m.authorRepeatShare, 0.5, 0.9) : 0
    });

    cands.sort((a, b) => b.score - a.score);
    const fallback = {
      id: "curious", emoji: "📚", title: "Lecteur curieux",
      tagline: "Un profil équilibré, qui se précisera au fil de tes lectures.",
      fact: finished.length > 0 ? `${plural(finished.length, "livre terminé", "livres terminés")} pour l'instant.` : "",
      score: 0.5
    };

    let archetype;
    let secondary = null;
    let traits = [];
    if (!ready) {
      archetype = {
        id: "building", emoji: "🌱", title: "Profil en construction",
        desc: "Ton archétype se révélera avec quelques lectures de plus.",
        long: `Encore ${Math.max(0, MIN_BOOKS - finished.length)} livre(s) terminé(s) et ${Math.max(0, Math.ceil(MIN_HOURS - totalHours))} h de lecture enregistrée pour dévoiler ton archétype. En attendant, voici déjà ce que tes premières lectures disent de toi.`
      };
    } else {
      const main = cands[0] || fallback;
      archetype = {
        id: main.id, emoji: main.emoji, title: main.title, desc: main.tagline,
        long: [main.tagline, main.fact, cands[1] ? `Tu es aussi ${cands[1].title.toLowerCase().replace(/^(le |la |l')/, "")}.` : ""].filter(Boolean).join(" ")
      };
      secondary = cands[1] ? { id: cands[1].id, emoji: cands[1].emoji, title: cands[1].title } : null;
      traits = cands.slice(main === cands[0] ? 1 : 0, 6).map((c) => ({ id: c.id, emoji: c.emoji, label: c.title, detail: c.fact }));
    }

    // ---------- Portrait chiffré ----------
    const portrait = [];
    if (sessions.length > 0) {
      const perMonth = m.booksPerMonth > 0 ? `, ${fr(m.booksPerMonth)} livre${m.booksPerMonth >= 1.5 ? "s" : ""} par mois sur l'année` : "";
      portrait.push({
        emoji: "⏱️", title: "Ton rythme",
        text: `${m.avgSessionMin} min par session en moyenne, ${plural(m.readingDays30, "jour lu", "jours lus")} sur les 30 derniers${perMonth}.`
      });
    }
    if ((ctx.totalMinutes || 0) > 0 && peak.label) {
      portrait.push({
        emoji: "🕒", title: "Ton moment",
        text: `Tu lis surtout ${String(peak.label).replace(/\s*\(.*\)/, "").toLowerCase()} (${peak.pct} % du temps) ; ${weekendPct} % de ta lecture a lieu le week-end.`
      });
    }
    if (finished.length > 0) {
      const parts = [
        ["papier", m.share.paper], ["numérique", m.share.ebook], ["audio", m.share.audio], ["manga / BD", m.share.graphic]
      ].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${pct(v)} % ${k}`);
      portrait.push({ emoji: "📖", title: "Tes formats", text: parts.join(" · ") });
    }
    if (m.pageSample >= 2) {
      const kind = m.medianPages >= 480 ? "tu assumes les pavés" : (m.medianPages <= 280 ? "plutôt des livres courts" : "des longueurs moyennes");
      portrait.push({ emoji: "📏", title: "Tes longueurs", text: `Livre médian : ${m.medianPages} pages (${kind}).` });
    }
    if (m.genreMix.length > 0) {
      portrait.push({
        emoji: GENRE_EMOJI[m.topGenre] || "📚", title: "Tes genres",
        text: m.genreMix.map((g) => `${g.genre} ${pct(g.share)} %`).join(" · ") + (m.genreDistinct > 3 ? ` · ${m.genreDistinct - 3} autre${m.genreDistinct - 3 > 1 ? "s" : ""}` : "")
      });
    }
    if (m.authorDistinct >= 3) {
      const loyal = m.authorRepeatShare >= 0.5 ? "tu retrouves volontiers tes auteurs" : (m.authorRepeatShare <= 0.15 ? "tu aimes changer d'auteur" : "un bon équilibre entre habitués et découvertes");
      portrait.push({ emoji: "✍️", title: "Tes auteurs", text: `${plural(m.authorDistinct, "auteur différent", "auteurs différents")} sur ${plural(finished.length, "livre", "livres")} : ${loyal}.` });
    }
    if (m.ratedCount >= 3) {
      const tone = m.avgRating >= 4.2 ? "plutôt généreux" : (m.avgRating <= 3.4 ? "plutôt exigeant" : "juste et nuancé");
      portrait.push({ emoji: "⭐", title: "Tes notes", text: `Moyenne de ${fr(m.avgRating)}/5 sur ${plural(m.ratedCount, "livre noté", "livres notés")} : tu es ${tone}.` });
    }
    if (m.finishSpans >= 3) {
      portrait.push({ emoji: "🏁", title: "Tes fins de livre", text: `Un livre te prend ${m.avgFinishDays} jours en moyenne${dnf.length > 0 ? `, et tu en as abandonné ${dnf.length}` : ", et tu vas jusqu'au bout"}.` });
    } else if (dnf.length > 0) {
      portrait.push({ emoji: "🏁", title: "Tes abandons", text: `${plural(dnf.length, "livre abandonné", "livres abandonnés")} sur ${plural(finished.length + dnf.length, "commencé", "commencés")}.` });
    }
    if ((ctx.speedPph || 0) > 0) {
      const speed = ctx.speedPph >= 55 ? "rapide" : (ctx.speedPph <= 30 ? "posée" : "régulière");
      portrait.push({ emoji: "🚀", title: "Ta vitesse", text: `${Math.round(ctx.speedPph)} pages par heure en Focus : une lecture ${speed}.` });
    }

    // ---------- Prochain défi (une seule suggestion, la plus utile) ----------
    let nextStep = "";
    if (!ready) {
      nextStep = "Enregistre tes sessions avec le chrono et note tes livres terminés : ton profil gagnera en précision à chaque lecture.";
    } else if (m.genreDistinct <= 2 && finished.length >= 5) {
      nextStep = `Tu restes surtout dans ${m.topGenre || "un seul genre"} : essaie un genre voisin pour élargir ton horizon.`;
    } else if (m.readingDays30 < 8) {
      nextStep = "Vise 10 minutes de lecture par jour : une petite série quotidienne change vite le rythme d'une année.";
    } else if (m.share.audio === 0 && m.avgSessionMin < 25) {
      nextStep = "Tes sessions sont courtes : un livre audio pourrait transformer tes trajets en temps de lecture.";
    } else if (m.ratedCount < Math.ceil(finished.length / 2)) {
      nextStep = "Note tes livres terminés (même rapidement) : ton ADN deviendra bien plus précis, notamment sur ce qui te fait vibrer.";
    } else if (m.authorRepeatShare >= 0.6) {
      nextStep = "Tu es fidèle à tes auteurs : ose un premier roman d'un auteur que tu ne connais pas encore.";
    } else {
      nextStep = "Tu as un beau profil équilibré : fixe-toi un défi thématique dans « Objectifs » pour pimenter l'année.";
    }

    return { ready, progress, archetype, secondary, traits, portrait, nextStep, metrics: m };
  }

  root.STATOME_DNA = { buildProfile, MIN_BOOKS, MIN_HOURS };
})(typeof globalThis !== "undefined" ? globalThis : window);
