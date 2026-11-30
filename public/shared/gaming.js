/**
 * StaTome — Couche « jeu » : expérience (XP), niveaux, paliers de série et succès.
 *
 * Fonctions pures : tout est recalculé à partir des sessions et des livres, rien n'est stocké.
 * Un lecteur ne perd donc jamais ses niveaux ni ses succès, et un import (CSV, sauvegarde) en donne aussitôt.
 */
(function initStaTomeGaming(root) {
  // ---------------------------------------------------------------- niveaux
  const LEVEL_TITLES = [
    "Lecteur novice", "Apprenti page-turner", "Rat de bibliothèque", "Dévoreur de chapitres", "Chevalier des pages",
    "Enchanteur de récits", "Archiviste", "Maître des tomes", "Archimage des livres", "Légende de la bibliothèque"
  ];

  /** XP cumulée nécessaire pour atteindre le niveau n (niveau 1 = 0). */
  const xpForLevel = (n) => (n <= 1 ? 0 : Math.round(90 * Math.pow(n - 1, 1.55)));

  /**
   * XP = 1 par minute lue + 5 par jour de lecture + 60 par livre terminé (+ 15 si noté).
   * @returns {{xp:number, level:number, title:string, into:number, needed:number, pct:number, nextTitle:string}}
   */
  function levelFromStats({ minutes = 0, activeDays = 0, finishedBooks = 0, ratedBooks = 0 }) {
    const xp = Math.round(minutes + activeDays * 5 + finishedBooks * 60 + ratedBooks * 15);
    let level = 1;
    while (xp >= xpForLevel(level + 1)) level++;
    const base = xpForLevel(level);
    const next = xpForLevel(level + 1);
    const titleOf = (n) => LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.floor((n - 1) / 3))];
    return {
      xp, level, title: titleOf(level), into: xp - base, needed: next - base,
      pct: Math.round(((xp - base) / (next - base)) * 100), nextTitle: titleOf(level + 1)
    };
  }

  // ---------------------------------------------------------------- séries
  const FLAME_TIERS = [
    { at: 0, name: "Éteinte", emoji: "🪵" },
    { at: 1, name: "Étincelle", emoji: "✨" },
    { at: 3, name: "Flamme", emoji: "🔥" },
    { at: 7, name: "Brasier", emoji: "🔥" },
    { at: 14, name: "Fournaise", emoji: "🌋" },
    { at: 30, name: "Volcan", emoji: "🌋" },
    { at: 100, name: "Supernova", emoji: "☄️" }
  ];
  const COSY_TIERS = [
    { at: 0, name: "Thé refroidi", emoji: "🫖" },
    { at: 1, name: "Première tasse", emoji: "☕" },
    { at: 2, name: "Plaid & thé", emoji: "🍵" },
    { at: 4, name: "Coin du feu", emoji: "🕯️" },
    { at: 8, name: "Bibliothèque cosy", emoji: "🛋️" },
    { at: 26, name: "Maison de hobbit", emoji: "🏡" }
  ];

  /**
   * Palier courant et prochain palier d'une série.
   * @param {'daily'|'weekly'} mode
   * @param {number} value jours (quotidien) ou semaines (cosy)
   */
  function streakTier(mode, value) {
    const tiers = mode === "weekly" ? COSY_TIERS : FLAME_TIERS;
    let idx = 0;
    for (let i = 0; i < tiers.length; i++) if (value >= tiers[i].at) idx = i;
    const cur = tiers[idx];
    const next = tiers[idx + 1] || null;
    return {
      ...cur, value, next,
      remaining: next ? next.at - value : 0,
      pct: next ? Math.round(((value - cur.at) / (next.at - cur.at)) * 100) : 100
    };
  }

  const MODE_LABELS = {
    daily: { name: "Flamme", emoji: "🔥", tagline: "Un peu chaque jour, sans lâcher la flamme." },
    weekly: { name: "Cosy", emoji: "🍵", tagline: "À ton rythme : quelques jours par semaine, zéro pression." }
  };

  // ---------------------------------------------------------------- succès
  /**
   * @param {object} ctx { books (tomes dépliés), sessions, bestStreak, speedPph }
   * @returns {Array<{id,emoji,name,desc,unlocked,value,target}>}
   */
  function achievements(ctx) {
    const books = ctx.books || [];
    const sessions = ctx.sessions || [];
    const finished = books.filter((b) => b.status === "Terminé");
    const totalMinutes = sessions.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);

    const hourOf = (s) => new Date(s.start_time).getHours();
    const valid = sessions.filter((s) => !isNaN(new Date(s.start_time).getTime()));
    const pagesByDay = {};
    for (const s of valid) {
      const d = new Date(s.start_time);
      const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      pagesByDay[k] = (pagesByDay[k] || 0) + Number(s.pages_read || 0);
    }
    const bestPagesDay = Math.max(0, ...Object.values(pagesByDay));
    const longest = Math.max(0, ...sessions.map((s) => Number(s.duration_minutes || 0)));
    const countries = new Set(finished.map((b) => String(b.author_country || "").trim()).filter(Boolean));
    const genres = new Set(finished.flatMap((b) => (Array.isArray(b.genres) ? b.genres : [])));
    const rated = finished.filter((b) => Number(b.rating_global) > 0).length;
    const biggest = Math.max(0, ...finished.filter((b) => !/manga|bd|comics/i.test(String(b.format || ""))).map((b) => Number(b.page_count || 0)));
    const notes = (ctx.notesCount || 0);

    const defs = [
      ["first_session", "🌱", "Première page", "Enregistrer ta première session de lecture", sessions.length, 1],
      ["first_book", "📕", "Premier livre", "Terminer un livre", finished.length, 1],
      ["books_5", "📚", "Petite pile", "Terminer 5 livres", finished.length, 5],
      ["books_10", "🏅", "Dix et plus", "Terminer 10 livres", finished.length, 10],
      ["books_25", "🏆", "Libraire", "Terminer 25 livres", finished.length, 25],
      ["streak_3", "🔥", "Ça chauffe", "3 jours de lecture d'affilée", ctx.bestStreak || 0, 3],
      ["streak_7", "🔥", "Brasier", "7 jours de lecture d'affilée", ctx.bestStreak || 0, 7],
      ["streak_30", "🌋", "Volcan", "30 jours de lecture d'affilée", ctx.bestStreak || 0, 30],
      ["cosy_4", "🍵", "Semaines cosy", "4 semaines cosy de suite", ctx.bestWeeklyStreak || 0, 4],
      ["marathon", "⏱️", "Marathon", "Une session de 2 h ou plus", longest, 120],
      ["night_owl", "🦉", "Chouette de nuit", "Lire après 23 h", valid.filter((s) => hourOf(s) >= 23 || hourOf(s) < 4).length, 1],
      ["early_bird", "🌅", "Lève-tôt", "Lire avant 7 h", valid.filter((s) => hourOf(s) >= 5 && hourOf(s) < 7).length, 1],
      ["page_day", "📖", "Journée fleuve", "100 pages en un seul jour", bestPagesDay, 100],
      ["hours_10", "⌛", "10 heures", "10 heures de lecture au total", Math.floor(totalMinutes / 60), 10],
      ["hours_50", "⏳", "50 heures", "50 heures de lecture au total", Math.floor(totalMinutes / 60), 50],
      ["hours_100", "🕰️", "Centenaire", "100 heures de lecture au total", Math.floor(totalMinutes / 60), 100],
      ["globe", "🌍", "Globe-trotter", "Lire des auteurs de 5 pays différents", countries.size, 5],
      ["explorer", "🧭", "Curieux", "Terminer des livres de 5 genres différents", genres.size, 5],
      ["pave", "🧱", "Terrasseur de pavés", "Terminer un livre de 800 pages ou plus", biggest, 800],
      ["critic", "⭐", "Critique", "Noter 10 livres terminés", rated, 10],
      ["scribe", "✍️", "Scribe", "Écrire 10 notes ou citations", notes, 10],
      ["speed", "🚀", "Lecture éclair", "Atteindre 60 pages par heure en Focus", Math.round(ctx.speedPph || 0), 60]
    ];
    return defs.map(([id, emoji, name, desc, value, target]) => ({
      id, emoji, name, desc, value: Math.min(value, target), target, unlocked: value >= target
    }));
  }

  root.STATOME_GAMING = { levelFromStats, xpForLevel, streakTier, achievements, MODE_LABELS, FLAME_TIERS, COSY_TIERS, LEVEL_TITLES };
})(typeof globalThis !== "undefined" ? globalThis : window);
