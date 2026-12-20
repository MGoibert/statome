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
   * XP = 1 par minute lue + 5 par jour de lecture + 60 par livre terminé (+ 15 si noté) + XP des quêtes accomplies.
   * @returns {{xp:number, level:number, title:string, into:number, needed:number, pct:number, nextTitle:string}}
   */
  function levelFromStats({ minutes = 0, activeDays = 0, finishedBooks = 0, ratedBooks = 0, questXp = 0 }) {
    const xp = Math.round(minutes + activeDays * 5 + finishedBooks * 60 + ratedBooks * 15 + questXp);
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
  // Cosy : un ciel de nuit qui s'allume, du croissant de lune au voyage céleste (emblème : 🌙).
  // Pas de phases de lune à disque sombre (🌒 🌓 🌔) ni d'emojis-vignettes (🌠 🌌) : ils assombrissent le bandeau.
  const COSY_TIERS = [
    { at: 0, name: "Croissant de lune", emoji: "🌙" },
    { at: 1, name: "Première étoile", emoji: "⭐" },
    { at: 2, name: "Étoile brillante", emoji: "🌟" },
    { at: 4, name: "Étoile filante", emoji: "💫" },
    { at: 8, name: "Pleine lune", emoji: "🌕" },
    { at: 16, name: "Lune complice", emoji: "🌝" },
    { at: 26, name: "Voyage céleste", emoji: "🪐" }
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
    weekly: { name: "Cosy", emoji: "🌙", tagline: "Sous les étoiles : quelques jours par semaine, zéro pression." }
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
    // Lecture « Marque-page » (sans durée) : son heure est neutre, elle ne compte ni pour la nuit ni pour le matin
    const timed = sessions.filter((s) => Number(s.duration_minutes) > 0);

    const hourOf = (s) => new Date(s.start_time).getHours();
    const valid = sessions.filter((s) => !isNaN(new Date(s.start_time).getTime()));
    // Heure réelle de début connue (chrono, ou marque-page « maintenant » / heure précisée)
    const validTimed = valid.filter((s) => !s.time_unknown);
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
      ["first_session", "🌱", "Première page", "Noter ta première lecture", sessions.length, 1],
      ["first_book", "📕", "Premier livre", "Terminer un livre", finished.length, 1],
      ["books_5", "📚", "Petite pile", "Terminer 5 livres", finished.length, 5],
      ["books_10", "🏅", "Dix et plus", "Terminer 10 livres", finished.length, 10],
      ["books_25", "🏆", "Libraire", "Terminer 25 livres", finished.length, 25],
      ["streak_3", "🔥", "Ça chauffe", "3 jours de lecture d'affilée", ctx.bestStreak || 0, 3],
      ["streak_7", "🔥", "Brasier", "7 jours de lecture d'affilée", ctx.bestStreak || 0, 7],
      ["streak_30", "🌋", "Volcan", "30 jours de lecture d'affilée", ctx.bestStreak || 0, 30],
      ["cosy_4", "💫", "Étoile filante", "4 semaines cosy de suite", ctx.bestWeeklyStreak || 0, 4],
      ["marathon", "⏱️", "Marathon", "Une session de 2 h ou plus", longest, 120],
      ["night_owl", "🦉", "Chouette de nuit", "Lire après 23 h", validTimed.filter((s) => hourOf(s) >= 23 || hourOf(s) < 4).length, 1],
      ["early_bird", "🌅", "Lève-tôt", "Lire avant 7 h", validTimed.filter((s) => hourOf(s) >= 5 && hourOf(s) < 7).length, 1],
      ["page_day", "📖", "Journée fleuve", "100 pages en un seul jour", bestPagesDay, 100],
      ["hours_10", "⌛", "10 heures", "10 heures de lecture au total", Math.floor(totalMinutes / 60), 10],
      ["hours_50", "⏳", "50 heures", "50 heures de lecture au total", Math.floor(totalMinutes / 60), 50],
      ["hours_100", "🕰️", "Centenaire", "100 heures de lecture au total", Math.floor(totalMinutes / 60), 100],
      ["globe", "🌍", "Globe-trotter", "Lire des auteurs de 5 pays différents", countries.size, 5],
      ["explorer", "🧭", "Curieux", "Terminer des livres de 5 genres différents", genres.size, 5],
      ["pave", "🧱", "Terrasseur de pavés", "Terminer un livre de 800 pages ou plus", biggest, 800],
      ["critic", "⭐", "Critique", "Noter 10 livres terminés", rated, 10],
      ["scribe", "✍️", "Scribe", "Écrire 10 notes ou citations", notes, 10],
      ["speed", "🚀", "Lecture éclair", "Atteindre 60 pages par heure", Math.round(ctx.speedPph || 0), 60]
    ];
    // Sans aucune session chronométrée, les succès de durée sont masqués (ils seraient inatteignables)
    return defs.filter(([id]) => timed.length > 0 || !TIMED_ACHIEVEMENTS.has(id)).map(([id, emoji, name, desc, value, target]) => ({
      id, emoji, name, desc, value: Math.min(value, target), target, unlocked: value >= target
    }));
  }

  /** Succès et quêtes qui supposent le chrono (durée ou heure réelle de lecture). */
  const TIMED_ACHIEVEMENTS = new Set(["marathon", "hours_10", "hours_50", "hours_100", "speed"]);
  const TIMED_QUESTS = new Set(["hours", "long"]);
  const timedOnly = (list) => list.filter((s) => Number(s.duration_minutes) > 0);
  // Lectures dont l'heure de début est connue : les quêtes « du soir » et « du matin » valent aussi sans chrono
  const knownTime = (list) => list.filter((s) => !s.time_unknown);


  // ---------------------------------------------------------------- quêtes du mois
  const monthKeyOf = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${d.getFullYear()}-${d.getMonth()}`; };

  /** Pool de quêtes : chacune calcule sa progression sur le mois courant. */
  const QUEST_POOL = [
    { id: "days", emoji: "📅", name: "Rendez-vous réguliers", desc: (t) => `Lire ${t} jours différents ce mois-ci`, target: 12, xp: 60,
      value: (c) => new Set(c.monthSessions.map((s) => new Date(s.start_time).getDate())).size },
    { id: "hours", emoji: "⏱️", name: "Plein d'heures", desc: (t) => `Cumuler ${t} heures de lecture`, target: 10, xp: 70,
      value: (c) => Math.floor(timedOnly(c.monthSessions).reduce((a, s) => a + Number(s.duration_minutes || 0), 0) / 60) },
    { id: "pages", emoji: "📖", name: "Torrent de pages", desc: (t) => `Lire ${t} pages`, target: 600, xp: 60,
      value: (c) => c.monthSessions.reduce((a, s) => a + Number(s.pages_read || 0), 0) },
    { id: "finish2", emoji: "🏁", name: "Ligne d'arrivée", desc: (t) => `Terminer ${t} livres`, target: 2, xp: 80,
      value: (c) => c.monthFinished.length },
    { id: "evening", emoji: "🌙", name: "Lectures du soir", desc: (t) => `${t} lectures après 20 h`, target: 4, xp: 50,
      value: (c) => knownTime(c.monthSessions).filter((s) => new Date(s.start_time).getHours() >= 20).length },
    { id: "morning", emoji: "🌅", name: "Lectures du matin", desc: (t) => `${t} lectures avant 9 h`, target: 3, xp: 50,
      value: (c) => knownTime(c.monthSessions).filter((s) => { const h = new Date(s.start_time).getHours(); return h >= 4 && h < 9; }).length },
    { id: "long", emoji: "🛋️", name: "Longue plongée", desc: (t) => `Une session d'au moins ${t} minutes`, target: 60, xp: 40,
      value: (c) => Math.max(0, ...timedOnly(c.monthSessions).map((s) => Number(s.duration_minutes || 0))) },
    { id: "newgenre", emoji: "🧭", name: "Pas de côté", desc: () => "Terminer un livre d'un genre encore jamais terminé", target: 1, xp: 70,
      value: (c) => c.monthFinished.some((b) => (b.genres || []).some((g) => g && !c.pastGenres.has(g))) ? 1 : 0 },
    { id: "newcountry", emoji: "🌍", name: "Cap sur l'ailleurs", desc: () => "Terminer un livre d'un pays d'auteur encore jamais lu", target: 1, xp: 70,
      value: (c) => c.monthFinished.some((b) => { const k = String(b.author_country || "").trim(); return k && !c.pastCountries.has(k); }) ? 1 : 0 },
    { id: "pal", emoji: "📚", name: "Vider la pile", desc: () => "Terminer un livre de ta PAL", target: 1, xp: 50,
      value: (c) => c.monthFinished.filter((b) => b.pal_month).length }
  ];

  /** Tire les 3 quêtes du mois (même tirage tout le mois) et calcule leur progression à partir de `c`. */
  function buildQuests(c, now) {
    const key = `${now.getFullYear()}-${now.getMonth()}`;
    // tirage déterministe : mélange du pool selon l'année et le mois
    let seed = now.getFullYear() * 12 + now.getMonth() + 7;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const pool = [...QUEST_POOL];
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const picked = [];
    for (const q of pool) {
      if (picked.length === 3) break;
      // Même mélange pour tout le monde ; sans chrono, les quêtes de durée sont sautées
      if (c.hasTimed === false && TIMED_QUESTS.has(q.id)) continue;
      if (picked.some((p) => p.id.startsWith("new") && q.id.startsWith("new"))) continue; // pas deux « nouveauté »
      picked.push(q);
    }
    const quests = picked.map((q) => {
      const value = q.value(c);
      return { id: q.id, emoji: q.emoji, name: q.name, desc: q.desc(q.target), xp: q.xp, target: q.target,
        value: Math.min(value, q.target), done: value >= q.target, pct: Math.min(100, Math.round((value / q.target) * 100)) };
    });
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return { key, quests, done: quests.filter((q) => q.done).length,
      xp: quests.filter((q) => q.done).reduce((a, q) => a + q.xp, 0), daysLeft: lastDay - now.getDate() };
  }

  /**
   * Trois quêtes tirées pour le mois (même tirage tout le mois, nouveau tirage le mois suivant).
   * @param {object} ctx { books (tomes dépliés), sessions }
   * @param {Date} [now]
   * @returns {{key:string, quests:Array, done:number, xp:number, daysLeft:number}}
   */
  function monthlyQuests(ctx, now = new Date()) {
    const key = `${now.getFullYear()}-${now.getMonth()}`;
    const sessions = ctx.sessions || [];
    const finished = (ctx.books || []).filter((b) => b.status === "Terminé" && b.finished_at);
    const inMonth = (b) => monthKeyOf(b.finished_at) === key;
    const before = finished.filter((b) => !inMonth(b) && new Date(b.finished_at) < new Date(now.getFullYear(), now.getMonth(), 1));
    return buildQuests({
      hasTimed: sessions.some((s) => Number(s.duration_minutes) > 0),
      monthSessions: sessions.filter((s) => monthKeyOf(s.start_time) === key),
      monthFinished: finished.filter(inMonth),
      pastGenres: new Set(before.flatMap((b) => b.genres || [])),
      pastCountries: new Set(before.map((b) => String(b.author_country || "").trim()).filter(Boolean))
    }, now);
  }

  /**
   * XP gagnée par toutes les quêtes accomplies, du premier mois d'activité jusqu'au mois courant.
   * Les quêtes sont tirées de façon déterministe : un mois passé se recalcule à l'identique, rien n'est stocké.
   * Un seul passage sur les données (rangées par mois), puis un calcul par mois : le coût reste proportionnel à
   * l'historique, même après un import de 15 ans (avant : un passage complet par mois, plus d'une demi-seconde).
   */
  function questXpTotal(ctx, now = new Date()) {
    const monthIdx = (iso) => { const d = new Date(iso); return isNaN(d.getTime()) ? null : d.getFullYear() * 12 + d.getMonth(); };
    const sessionsBy = new Map();
    const finishedBy = new Map();
    let first = Infinity;
    const nowIdx = now.getFullYear() * 12 + now.getMonth();
    for (const s of ctx.sessions || []) {
      const i = monthIdx(s.start_time);
      if (i === null) continue;
      if (!sessionsBy.has(i)) sessionsBy.set(i, []);
      sessionsBy.get(i).push(s);
      if (new Date(s.start_time) <= now && i < first) first = i;
    }
    for (const b of ctx.books || []) {
      if (b.status !== "Terminé" || !b.finished_at) continue;
      const i = monthIdx(b.finished_at);
      if (i === null) continue;
      if (!finishedBy.has(i)) finishedBy.set(i, []);
      finishedBy.get(i).push(b);
      if (new Date(b.finished_at) <= now && i < first) first = i;
    }
    if (first === Infinity) return 0;
    const hasTimed = (ctx.sessions || []).some((s) => Number(s.duration_minutes) > 0);
    const pastGenres = new Set();
    const pastCountries = new Set();
    let total = 0;
    for (let i = first; i <= nowIdx; i++) {
      const y = Math.floor(i / 12), m = i % 12;
      const monthFinished = finishedBy.get(i) || [];
      total += buildQuests({
        hasTimed,
        monthSessions: sessionsBy.get(i) || [],
        monthFinished,
        pastGenres: new Set(pastGenres),
        pastCountries: new Set(pastCountries)
      }, i === nowIdx ? now : new Date(y, m, 15)).xp;
      for (const b of monthFinished) {
        for (const g of b.genres || []) pastGenres.add(g);
        const country = String(b.author_country || "").trim();
        if (country) pastCountries.add(country);
      }
    }
    return total;
  }

  root.STATOME_GAMING = { monthlyQuests, questXpTotal, levelFromStats, xpForLevel, streakTier, achievements, MODE_LABELS, FLAME_TIERS, COSY_TIERS, LEVEL_TITLES };
})(typeof globalThis !== "undefined" ? globalThis : window);
