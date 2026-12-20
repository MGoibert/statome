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
  const MIN_TIMED_READS = 8; // lectures sans chrono, à l'heure connue, pour parler de moment de lecture

  const ADAPTIVE_WINDOWS = [
    { days: 30, label: "30 derniers jours", shortLabel: "30 j" },
    { days: 60, label: "2 derniers mois", shortLabel: "2 mois" },
    { days: 90, label: "3 derniers mois", shortLabel: "3 mois" },
    { days: 180, label: "6 derniers mois", shortLabel: "6 mois" },
    { days: 365, label: "12 derniers mois", shortLabel: "12 mois" },
    { days: null, label: "Depuis tes débuts", shortLabel: "Global" }
  ];

  const MONTHS_SHORT_FR = ["Janv.", "Fév.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."];
  const MONTHS_FULL_FR = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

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

  // Mots-outils, verbes très courants et termes génériques de critique (normalisés sans accents)
  const KEYWORD_STOP_WORDS = new Set([
    "alors", "apres", "assez", "aucun", "aucune", "aussi", "autant", "autour", "autre", "autres",
    "avant", "avec", "avoir", "avais", "avait", "avions", "aviez", "avaient", "aura", "aurait",
    "auront", "ayant", "beaucoup", "bien", "bientot", "cela", "celle", "celles", "celui",
    "cependant", "certain", "certaine", "certaines", "certains", "cette", "ceux", "chacun",
    "chacune", "chaque", "chez", "comme", "comment", "contre", "dans", "dedans", "dehors", "deja",
    "depuis", "derriere", "devant", "donc", "dont", "durant", "elle", "elles", "encore", "enfin",
    "ensuite", "entre", "envers", "environ", "est-ce", "etre", "etais", "etait", "etions", "etiez",
    "etaient", "sera", "serait", "seront", "etant", "suis", "sommes", "etes", "sont", "faire",
    "fais", "fait", "faisons", "faites", "font", "faisait", "fera", "ferait", "aller", "vais",
    "allait", "allez", "vont", "dire", "disent", "disait", "voir", "vois", "voit", "voient",
    "voyait", "pouvoir", "peux", "peut", "peut-etre", "pouvons", "peuvent", "pouvait", "pourrait",
    "vouloir", "veux", "veut", "veulent", "voulait", "voudrais", "savoir", "sais", "sait", "savent",
    "savait", "devoir", "dois", "doit", "doivent", "devait", "devrait", "falloir", "faut", "fallait",
    "faudra", "venir", "viens", "vient", "viennent", "venait", "prendre", "prends", "prend",
    "prennent", "pris", "prise", "mettre", "mets", "mettent", "trouver", "trouve", "trouves",
    "trouvent", "trouvait", "passer", "passe", "passes", "passent", "passait", "rester", "reste",
    "restent", "restait", "sembler", "semble", "semblent", "semblait", "paraitre", "parait",
    "donner", "donne", "donnent", "donnait", "lire", "lisez", "lisent", "lisait", "lues", "aime",
    "aimes", "aiment", "aimait", "adore", "adores", "adorent", "adorait", "deteste", "prefere",
    "preferee", "commence", "commencer", "fini", "finit", "finir", "termine", "terminer", "pense",
    "penser", "pensais", "crois", "croit", "croyais", "laisse", "laisser", "garde", "garder",
    "arrive", "arriver", "devient", "devenir", "devenu", "devenue", "rend", "rendre", "rendu",
    "rendue", "attend", "attendre", "attendu", "attendais", "comprends", "comprend", "compris",
    "guere", "hors", "jamais", "jusqu", "laquelle", "lequel", "lesquelles", "lesquels", "leur",
    "leurs", "lorsque", "maintenant", "mais", "malgre", "meme", "memes", "moins", "neanmoins",
    "notre", "notres", "nous", "nulle", "parce", "parfois", "parmi", "partout", "pendant",
    "personne", "plus", "plusieurs", "plutot", "pour", "pourquoi", "pourtant", "pres", "presque",
    "puis", "puisque", "quand", "quant", "quel", "quelle", "quelles", "quels", "quelque",
    "quelques", "quitte", "quoi", "quoique", "rien", "sans", "sauf", "selon", "seulement", "sinon",
    "soit", "sous", "souvent", "surtout", "tant", "tandis", "telle", "telles", "tels", "toujours",
    "tous", "tout", "toute", "toutes", "tres", "trop", "vers", "voici", "voila", "votre", "votres",
    "vous", "vraiment", "tellement", "enormement", "totalement", "completement", "entierement",
    "franchement", "honnetement", "clairement", "particulierement", "egalement", "notamment",
    "finalement", "heureusement", "malheureusement",
    "livre", "livres", "roman", "romans", "tome", "tomes", "serie", "series", "lecture", "lectures",
    "page", "pages", "chapitre", "chapitres", "histoire", "histoires", "recit", "recits", "auteur",
    "auteurs", "autrice", "autrices", "ecrivain", "personnage", "personnages", "debut", "milieu",
    "suite", "partie", "parties", "moment", "moments", "temps", "fois", "chose", "choses", "facon",
    "maniere", "cote", "cotes", "genre", "genres", "point", "points", "coup", "coups", "fond",
    "forme", "sorte", "espece", "niveau", "sens", "place", "endroit", "monde", "grand", "grande",
    "grands", "grandes", "petit", "petite", "petits", "petites", "gros", "grosse", "bonne", "bons",
    "bonnes", "mauvais", "mauvaise", "beau", "belle", "beaux", "belles", "joli", "jolie", "vrai",
    "vraie", "faux", "fausse", "nouveau", "nouvelle", "nouveaux", "nouvelles", "vieux", "vieille",
    "premier", "premiere", "premiers", "premieres", "deuxieme", "dernier", "derniere", "derniers",
    "dernieres", "seul", "seule", "seuls", "seules", "deux", "trois", "quatre", "cinq", "juste",
    "super", "sympa", "genial", "geniale", "cool", "bref", "soir", "soirs", "jour", "jours",
    "nuit", "nuits", "annee", "annees", "mois", "semaine", "semaines", "heure", "heures",
    "minute", "minutes", "seconde", "secondes"
  ]);

  function foldAccents(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  /**
   * Extrait les mots-clés récurrents des notes et critiques :
   * - supprime les élisions françaises (j', c', l', d', n', qu', etc., apostrophe droite ou courbe)
   * - filtre les mots-outils et termes génériques de lecture (insensible aux accents)
   * - regroupe les variantes d'accents et les pluriels simples (s / x) quand le singulier existe aussi
   */
  function extractTopKeywords(texts, opts = {}) {
    const minCount = opts.minCount == null ? 2 : opts.minCount;
    const limit = opts.limit == null ? 8 : opts.limit;
    const buckets = new Map();

    for (const txt of texts || []) {
      const tokens = String(txt || "")
        .toLowerCase()
        .replace(/[’‘`]/g, "'")
        .replace(/[^a-zàâäéèêëîïôöùûüçœ'-]/g, " ")
        .split(/\s+/);

      for (const raw of tokens) {
        let w = raw
          .replace(/^['-]+|['-]+$/g, "")
          .replace(/^(?:aujourd'|jusqu'|lorsqu'|puisqu'|presqu'|quelqu'|qu'|[cdjlmnst]')+/i, "")
          .replace(/^['-]+|['-]+$/g, "");
        if (!w || w.includes("'") || w.length < 4) continue;
        const norm = foldAccents(w);
        if (norm.length < 4 || KEYWORD_STOP_WORDS.has(norm)) continue;

        let entry = buckets.get(norm);
        if (!entry) {
          entry = { count: 0, forms: new Map() };
          buckets.set(norm, entry);
        }
        entry.count += 1;
        entry.forms.set(w, (entry.forms.get(w) || 0) + 1);
      }
    }

    // Fusionne pluriel → singulier uniquement si la forme singulière existe aussi dans le corpus
    for (const [norm, entry] of [...buckets.entries()]) {
      if (norm.length < 5 || !(norm.endsWith("s") || norm.endsWith("x"))) continue;
      const singular = norm.slice(0, -1);
      const target = buckets.get(singular);
      if (!target) continue;
      target.count += entry.count;
      buckets.delete(norm);
    }

    return [...buckets.entries()]
      .filter(([, e]) => e.count >= minCount)
      .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0], "fr"))
      .slice(0, limit)
      .map(([, e]) => {
        const bestForm = [...e.forms.entries()].sort((a, b) => b[1] - a[1])[0][0];
        return { word: bestForm, count: e.count };
      });
  }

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

  function parseDateMs(val) {
    if (!val) return NaN;
    const s = String(val).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0).getTime();
    return new Date(s).getTime();
  }

  function defaultIsExcludedFromSpeed(b) {
    if (!b) return true;
    const f = String(b.format || "");
    if (/audio/i.test(f) || f === "Magazine / Revue" || f === "Série Manga / BD / Comics") return true;
    const gs = Array.isArray(b.genres) ? b.genres : [];
    return /manga|bd|comics/i.test(f) || gs.includes("Manga / BD & Graphique");
  }

  function computeSessionMetrics(sessions, allBooks, isExcludedFromSpeed) {
    const excluded = typeof isExcludedFromSpeed === "function" ? isExcludedFromSpeed : defaultIsExcludedFromSpeed;
    const booksById = {};
    for (const b of allBooks || []) {
      if (b && b.id != null) booksById[Number(b.id)] = b;
      if (b && b.parent_book_id != null && !booksById[Number(b.parent_book_id)]) {
        booksById[Number(b.parent_book_id)] = b;
      }
    }

    const slots = [
      { id: "morning", label: "Matin (5h–11h)", emoji: "🌅", mins: 0, pages: 0, visMins: 0 },
      { id: "noon", label: "Midi (11h–14h)", emoji: "☀️", mins: 0, pages: 0, visMins: 0 },
      { id: "afternoon", label: "Après-midi (14h–18h)", emoji: "🌤️", mins: 0, pages: 0, visMins: 0 },
      { id: "evening", label: "Soirée (18h–22h)", emoji: "🌆", mins: 0, pages: 0, visMins: 0 },
      { id: "night", label: "Nocturne (22h–5h)", emoji: "🌙", mins: 0, pages: 0, visMins: 0 }
    ];

    let totalMinutes = 0;
    let weekendMins = 0;
    let weekdayMins = 0;
    let focusMins = 0;
    let chillMins = 0;
    let speedPages = 0;
    let speedMins = 0;

    // Sans chrono, le moment de lecture se compte en lectures (heure réelle de début), hors heures non précisées
    let knownTimeCount = 0;
    let weekendCount = 0;
    for (const sl of slots) sl.count = 0;
    for (const s of sessions || []) {
      const dt = new Date(s.start_time);
      if (isNaN(dt.getTime()) || s.time_unknown) continue;
      knownTimeCount++;
      slots[slotOfHour(dt.getHours())].count++;
      if (dt.getDay() === 0 || dt.getDay() === 6) weekendCount++;
    }

    for (const s of sessions || []) {
      const dt = new Date(s.start_time);
      const dur = Number(s.duration_minutes || 0);
      if (isNaN(dt.getTime()) || dur <= 0) continue;
      totalMinutes += dur;
      const slotIdx = slotOfHour(dt.getHours());
      slots[slotIdx].mins += dur;
      const b = booksById[Number(s.book_id)];
      const pages = Number(s.pages_read || 0);
      if (b && !excluded(b)) {
        slots[slotIdx].pages += pages;
        slots[slotIdx].visMins += dur;
        if (s.is_focused !== false && pages > 0 && dur >= 2) {
          speedPages += pages;
          speedMins += dur;
        }
      }
      const dow = dt.getDay();
      if (dow === 0 || dow === 6) weekendMins += dur;
      else weekdayMins += dur;
      if (s.is_focused !== false) focusMins += dur;
      else chillMins += dur;
    }

    // Avec du temps chronométré : part du temps ; sinon : part des lectures (jamais un mélange des deux)
    const slotBasis = totalMinutes > 0 ? "minutes" : (knownTimeCount > 0 ? "sessions" : "none");
    const weightOf = (sl) => (slotBasis === "minutes" ? sl.mins : sl.count);
    const weightTotal = slotBasis === "minutes" ? totalMinutes : knownTimeCount;
    for (const sl of slots) {
      sl.pct = weightTotal > 0 ? Math.round((weightOf(sl) / weightTotal) * 100) : 0;
      sl.pph = sl.visMins >= 15 && sl.pages > 0 ? Math.round((sl.pages / sl.visMins) * 60) : 0;
    }

    const peakTimeSlot = [...slots].sort((a, b) => weightOf(b) - weightOf(a))[0] || slots[3];
    const focusPct = focusMins + chillMins > 0 ? Math.round((focusMins / (focusMins + chillMins)) * 100) : 100;
    const weekendPct = slotBasis === "minutes"
      ? Math.round((weekendMins / Math.max(1, weekendMins + weekdayMins)) * 100)
      : (knownTimeCount > 0 ? Math.round((weekendCount / knownTimeCount) * 100) : 0);
    const speedPph = speedMins >= 15 && speedPages > 0 ? Math.round((speedPages / speedMins) * 60) : 0;

    return { totalMinutes, slots, peakTimeSlot, focusPct, weekendPct, speedPph, slotBasis, knownTimeCount };
  }

  /** Tranche horaire d'une heure de début : matin, midi, après-midi, soirée, nuit. */
  function slotOfHour(h) {
    return h >= 5 && h < 11 ? 0 : (h >= 11 && h < 14 ? 1 : (h >= 14 && h < 18 ? 2 : (h >= 18 && h < 22 ? 3 : 4)));
  }

  function sliceForWindow(books, sessions, endMs, days) {
    const sinceMs = days == null ? -Infinity : endMs - days * DAY;
    const winSessions = [];
    const lastSessionByBook = new Map();

    for (const s of sessions || []) {
      const t = new Date(s.start_time).getTime();
      if (isNaN(t) || t > endMs) continue;
      const bid = Number(s.book_id);
      if (!isNaN(bid)) {
        const prev = lastSessionByBook.get(bid);
        if (prev == null || t > prev) lastSessionByBook.set(bid, t);
      }
      if (t >= sinceMs) winSessions.push(s);
    }

    const winBooks = [];
    for (const b of books || []) {
      if (!b) continue;
      if (b.status === "Terminé") {
        const finMs = parseDateMs(b.finished_at);
        if (!isNaN(finMs)) {
          if (finMs >= sinceMs && finMs <= endMs) winBooks.push(b);
        } else {
          const fallbackMs = lastSessionByBook.get(Number(b.parent_book_id || b.id));
          if (fallbackMs != null && fallbackMs >= sinceMs && fallbackMs <= endMs) {
            winBooks.push(b);
          } else if (days == null && fallbackMs == null) {
            winBooks.push(b);
          }
        }
      } else if (b.status === "DNF") {
        const dnfMs = parseDateMs(b.finished_at || b.updated_at);
        if (!isNaN(dnfMs)) {
          if (dnfMs >= sinceMs && dnfMs <= endMs) winBooks.push(b);
        } else {
          const fallbackMs = lastSessionByBook.get(Number(b.parent_book_id || b.id));
          if (fallbackMs != null && fallbackMs >= sinceMs && fallbackMs <= endMs) {
            winBooks.push(b);
          } else if (days == null && fallbackMs == null) {
            winBooks.push(b);
          }
        }
      }
    }
    return { winBooks, winSessions };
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
    // L'archétype se dévoile dès 3 œuvres terminées, avec ou sans chrono. Les archétypes liés à l'heure
    // ou au week-end exigent, eux, assez de temps chronométré pour être fiables (MIN_HOURS).
    const ready = finished.length >= MIN_BOOKS;
    // Moment de lecture fiable : 3 h chronométrées, ou à défaut une dizaine de lectures à l'heure connue
    const bySessions = ctx.slotBasis === "sessions";
    const enoughTime = totalHours >= MIN_HOURS || (bySessions && (ctx.knownTimeCount || 0) >= MIN_TIMED_READS);

    // ---------- Mesures ----------
    const m = {};
    m.sessionCount = sessions.length;
    // Durée moyenne : sur les seules sessions chronométrées (une lecture « Marque-page » n'a pas de durée)
    const timedCount = sessions.filter((s) => Number(s.duration_minutes) > 0).length;
    m.avgSessionMin = timedCount > 0 ? Math.round((ctx.totalMinutes || 0) / timedCount) : 0;

    const days30 = new Set();
    const since30 = now.getTime() - 30 * DAY;
    for (const s of sessions) {
      const t = new Date(s.start_time);
      if (!isNaN(t.getTime()) && t.getTime() >= since30 && t.getTime() <= now.getTime() + DAY) days30.add(dayKey(t));
    }
    m.readingDays30 = days30.size;

    const since365 = now.getTime() - 365 * DAY;
    const windowDays = ctx.windowDays != null ? Number(ctx.windowDays) : null;
    if (windowDays && windowDays > 0) {
      m.booksPerMonth = finished.length / (windowDays / 30);
    } else {
      const finishedYear = finished.filter((b) => b.finished_at && parseDateMs(b.finished_at) >= since365);
      m.booksPerMonth = finishedYear.length / 12;
    }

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
    for (const b of (ctx.allBooks || books)) kindOfBook[Number(b.parent_book_id || b.id)] = formatKind(b);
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
      fact: bySessions ? `${peak.pct} % de tes lectures commencent entre 22 h et 5 h.` : `${peak.pct} % de ton temps de lecture se passe entre 22 h et 5 h.`,
      score: enoughTime && peak.id === "night" ? score(peak.pct, 30, 70) : 0
    });
    add({
      id: "dawn", emoji: "🌅", title: "Lecteur de l'aube",
      tagline: "Tu démarres tes journées un livre à la main, avant le tumulte.",
      fact: bySessions ? `${peak.pct} % de tes lectures commencent entre 5 h et 11 h.` : `${peak.pct} % de ta lecture a lieu entre 5 h et 11 h.`,
      score: enoughTime && peak.id === "morning" ? score(peak.pct, 28, 65) : 0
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
      fact: bySessions ? `${weekendPct} % de tes lectures ont lieu un samedi ou un dimanche.` : `${weekendPct} % de ton temps de lecture tombe un samedi ou un dimanche.`,
      score: enoughTime ? score(weekendPct, 45, 80) : 0
    });
    add({
      id: "focus", emoji: "🎯", title: "Lecteur chirurgical",
      tagline: "Des sessions concentrées et intenses, où chaque minute compte.",
      fact: `${focusPct} % de ton temps chronométré est une lecture continue.`,
      score: (ctx.totalMinutes || 0) >= 120 ? score(focusPct, 80, 100) : 0
    });
    add({
      id: "nomad", emoji: "🚆", title: "Lecteur nomade",
      tagline: "Tu lis par petits morceaux : transports, salles d'attente, pauses.",
      fact: `${100 - focusPct} % de ton temps chronométré est une lecture fragmentée, avec ${m.avgSessionMin} min en moyenne par session.`,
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
        long: `Encore ${Math.max(0, MIN_BOOKS - finished.length)} livre(s) terminé(s) pour dévoiler ton archétype. En attendant, voici déjà ce que tes premières lectures disent de toi.`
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
      const rateScope = windowDays === 30 ? "ce mois-ci" : (windowDays ? "sur la période" : "sur l'année");
      const perMonth = m.booksPerMonth > 0
        ? (windowDays === 30
          ? `, ${plural(finished.length, "livre terminé", "livres terminés")} sur 30 jours`
          : `, ${fr(m.booksPerMonth)} livre${m.booksPerMonth >= 1.5 ? "s" : ""} par mois ${rateScope}`)
        : "";
      portrait.push({
        emoji: "⏱️", title: "Ton rythme",
        text: m.avgSessionMin > 0
          ? `${m.avgSessionMin} min par session en moyenne, ${plural(m.readingDays30, "jour lu", "jours lus")} sur les 30 derniers${perMonth}.`
          : `${plural(m.readingDays30, "jour lu", "jours lus")} sur les 30 derniers${perMonth}.`
      });
    }
    if (((ctx.totalMinutes || 0) > 0 || (bySessions && (ctx.knownTimeCount || 0) >= 3)) && peak.label) {
      portrait.push({
        emoji: "🕒", title: "Ton moment",
        text: `Tu lis surtout ${String(peak.label).replace(/\s*\(.*\)/, "").toLowerCase()} (${peak.pct} % ${bySessions ? "de tes lectures" : "du temps"}) ; ${weekendPct} % de ${bySessions ? "tes lectures ont" : "ta lecture a"} lieu le week-end.`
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
      portrait.push({ emoji: "🚀", title: "Ta vitesse", text: `${Math.round(ctx.speedPph)} pages par heure : une lecture ${speed}.` });
    }

    // ---------- Prochain défi (une seule suggestion, la plus utile) ----------
    let nextStep = "";
    if (!ready) {
      nextStep = "Note tes lectures (marque-page ou chrono) et tes livres terminés : ton profil gagnera en précision à chaque lecture.";
    } else if (m.genreDistinct <= 2 && finished.length >= 5) {
      nextStep = `Tu restes surtout dans ${m.topGenre || "un seul genre"} : essaie un genre voisin pour élargir ton horizon.`;
    } else if (m.readingDays30 < 8) {
      nextStep = "Glisse une petite lecture dans la plupart de tes journées : la régularité change vite le rythme d'une année.";
    } else if (m.share.audio === 0 && m.avgSessionMin > 0 && m.avgSessionMin < 25) {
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

  /**
   * Profil ADN à fenêtre roulante adaptative (zéro réglage pour le lecteur) :
   * essaie 30 j → 60 j → 90 j → 180 j → 365 j → Depuis tes débuts,
   * et retient la plus courte fenêtre contenant au moins 3 œuvres terminées (avec ou sans chrono).
   * Les gros lecteurs (5+ livres sur 30 j) débloquent naturellement les archétypes plus fins en bonus.
   */
  function buildAdaptiveProfile(ctx) {
    const now = ctx.now || new Date();
    const endMs = now.getTime();
    const books = ctx.books || [];
    const sessions = ctx.sessions || [];
    const isExcluded = ctx.isExcludedFromSpeed;

    let selectedProfile = null;
    let selectedWindow = ADAPTIVE_WINDOWS[ADAPTIVE_WINDOWS.length - 1];
    let selectedSlice = null;
    let selectedMetrics = null;

    for (const win of ADAPTIVE_WINDOWS) {
      const slice = sliceForWindow(books, sessions, endMs, win.days);
      const metrics = computeSessionMetrics(slice.winSessions, books, isExcluded);
      const prof = buildProfile({
        books: slice.winBooks,
        allBooks: books,
        sessions: slice.winSessions,
        totalMinutes: metrics.totalMinutes,
        slots: metrics.slots,
        peakTimeSlot: metrics.peakTimeSlot,
        focusPct: metrics.focusPct,
        weekendPct: metrics.weekendPct,
        slotBasis: metrics.slotBasis,
        knownTimeCount: metrics.knownTimeCount,
        speedPph: metrics.speedPph || (win.days == null ? (ctx.speedPph || 0) : 0),
        now,
        windowDays: win.days
      });
      selectedProfile = prof;
      selectedWindow = win;
      selectedSlice = slice;
      selectedMetrics = metrics;
      if (prof.ready) break;
    }

    // Si une fenêtre récente a été retenue, on compare avec l'ADN global (« depuis tes débuts »)
    let overallArchetype = null;
    if (selectedProfile.ready && selectedWindow.days != null) {
      const gSlice = sliceForWindow(books, sessions, endMs, null);
      const gMetrics = computeSessionMetrics(gSlice.winSessions, books, isExcluded);
      const gProf = buildProfile({
        books: gSlice.winBooks,
        allBooks: books,
        sessions: gSlice.winSessions,
        totalMinutes: gMetrics.totalMinutes,
        slots: gMetrics.slots,
        peakTimeSlot: gMetrics.peakTimeSlot,
        focusPct: gMetrics.focusPct,
        weekendPct: gMetrics.weekendPct,
        slotBasis: gMetrics.slotBasis,
        knownTimeCount: gMetrics.knownTimeCount,
        speedPph: gMetrics.speedPph || ctx.speedPph || 0,
        now,
        windowDays: null
      });
      if (gProf.ready && gProf.archetype.id !== selectedProfile.archetype.id) {
        overallArchetype = {
          id: gProf.archetype.id,
          emoji: gProf.archetype.emoji,
          title: gProf.archetype.title
        };
      }
    }

    const winFinished = (selectedSlice ? selectedSlice.winBooks : []).filter((b) => b.status === "Terminé");
    const rated = winFinished.filter((b) => Number(b.rating_global || 0) > 0);
    const avgRating = rated.length > 0
      ? Math.round((rated.reduce((a, b) => a + Number(b.rating_global), 0) / rated.length) * 100) / 100
      : null;

    return {
      ...selectedProfile,
      window: {
        days: selectedWindow.days,
        label: selectedWindow.label,
        shortLabel: selectedWindow.shortLabel,
        isGlobal: selectedWindow.days == null,
        finishedCount: winFinished.length,
        totalHours: Math.round(((selectedMetrics ? selectedMetrics.totalMinutes : 0) / 60) * 10) / 10,
        avgRating
      },
      overallArchetype
    };
  }

  /**
   * Frise d'évolution du profil dans le temps :
   * 1 point figé à la fin de chaque mois révolu actif (jusqu'aux 6 derniers mois) + « En ce moment ».
   * Calculé à la volée, sans stockage supplémentaire.
   */
  function buildTimeline(ctx, opts = {}) {
    const now = ctx.now || new Date();
    const maxMonths = opts.maxMonths == null ? 6 : opts.maxMonths;
    const books = ctx.books || [];
    const sessions = ctx.sessions || [];
    const isExcluded = ctx.isExcludedFromSpeed;
    const points = [];

    for (let offset = maxMonths; offset >= 1; offset--) {
      const mStart = new Date(now.getFullYear(), now.getMonth() - offset, 1, 0, 0, 0, 0);
      const mEnd = new Date(now.getFullYear(), now.getMonth() - offset + 1, 0, 23, 59, 59, 999);
      const startMs = mStart.getTime();
      const endMs = mEnd.getTime();

      const hadSession = sessions.some((s) => {
        const t = new Date(s.start_time).getTime();
        return !isNaN(t) && t >= startMs && t <= endMs;
      });
      const hadFinish = !hadSession && books.some((b) => {
        if (!b || b.status !== "Terminé" || !b.finished_at) return false;
        const t = parseDateMs(b.finished_at);
        return !isNaN(t) && t >= startMs && t <= endMs;
      });
      if (!hadSession && !hadFinish) continue;

      const prof = buildAdaptiveProfile({ books, sessions, now: mEnd, isExcludedFromSpeed: isExcluded });
      if (!prof.ready) continue;

      const y = mStart.getFullYear();
      const mIdx = mStart.getMonth();
      points.push({
        key: `${y}-${String(mIdx + 1).padStart(2, "0")}`,
        label: MONTHS_SHORT_FR[mIdx],
        fullLabel: `${MONTHS_FULL_FR[mIdx]} ${y}`,
        asOf: mEnd.toISOString(),
        archetype: {
          id: prof.archetype.id,
          emoji: prof.archetype.emoji,
          title: prof.archetype.title
        },
        windowDays: prof.window.days,
        windowLabel: prof.window.shortLabel,
        isCurrent: false
      });
    }

    const current = buildAdaptiveProfile({ books, sessions, now, isExcludedFromSpeed: isExcluded });
    if (current.ready) {
      points.push({
        key: "now",
        label: "Actuel",
        fullLabel: current.window.label,
        asOf: null,
        archetype: {
          id: current.archetype.id,
          emoji: current.archetype.emoji,
          title: current.archetype.title
        },
        windowDays: current.window.days,
        windowLabel: current.window.shortLabel,
        isCurrent: true
      });
    }

    return points;
  }

  root.STATOME_DNA = {
    buildProfile,
    buildAdaptiveProfile,
    buildTimeline,
    extractTopKeywords,
    ADAPTIVE_WINDOWS,
    MIN_BOOKS,
    MIN_HOURS
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
