/**
 * StaTome PWA — Noyau central (État global, Cache Local-First, Sync Neon, Vitesses, Objectifs & Revues)
 * Dépend de `public/shared/taxonomy.js` et `public/shared/utils.js`.
 */

const CACHE_KEY = "statome_data_cache_v3";
const TIMER_KEY = "statome_timer_local_v3";
const AUTH_TOKEN_KEY = "statome_auth_token_v1";
const AUTH_USER_KEY = "statome_auth_user_v1";

const {
  STATUS_COLORS,
  BOOK_STATUSES,
  BOOK_FORMATS,
  FRENCH_MONTHS,
  GENRE_TAXONOMY,
  MAIN_GENRES,
  ALL_SUBGENRES,
  VALID_BOOK_TROPES,
  getSubgenresForGenres,
  normalizeBookStatus
} = window.STATOME_TAXONOMY;

const { icon, toast, confirmDialog, promptDialog, infoDialog, cover: renderCover } = window.STATOME_UI;

const {
  escapeHtml,
  escapeJsAttr,
  localDateKey,
  localMonthKey,
  formatFrenchMonthYear,
  normStr,
  loadScriptOnce,
  isAudioFormat,
  isEbookFormat,
  isMagazineFormat,
  isGraphicSeriesFormat,
  isIssueTrackedFormat,
  isGraphicOrMangaBook,
  cleanFrenchSummary,
  isFrenchSummaryText,
  normalizePrimaryAuthorClient,
  authorOrderAgnosticKeyClient,
  searchAppleAuthorsClient,
  fetchAppleFrenchSummaryClient,
  computeAppleReleasesRadarClient,
  fetchCommunityRatingClient
} = window.STATOME_UTILS;

/** Fiche d'ajout vierge (valeurs par défaut). */
function newAddDraft() {
  return {
    isbn: "",
    title: "",
    author: "",
    author_country: "",
    series_name: "",
    series_volume: "",
    publisher: "",
    publication_year: new Date().getFullYear(),
    page_count: 320,
    chapter_count: "",
    price: "",
    format: "Broché",
    audio_duration_hours: "",
    audio_duration_mins: "",
    magazine_issues_raw: "",
    magazine_issues_status: "À lire",
    magazine_issues_past: false,
    magazine_frequency: "",
    magazine_est_current_num: null,
    magazine_est_current_label: "",
    magazine_ref_number: null,
    magazine_ref_date: "",
    genres: "",
    tags: "",
    ai_debug: "",
    fantasy_subgenres: [],
    popularity_score: "",
    cover_url: "",
    summary: "",
    status: "Bibliothèque",
    pal_month_name: "Aucun",
    pal_year_val: String(new Date().getFullYear())
  };
}
window.newAddDraft = newAddDraft;

let state = {
  books: [],
  sessions: [],
  notes: [],
  activeTab: "reading",
  selectedBookId: null,
  // Bibliothèque, Sagas & Radar des Sorties
  libViewMode: "books", // "books" | "sagas" | "releases" | "notes"
  libNotesType: "Tous",
  radarPrefs: { followed_authors: [], muted_authors: [], hidden_keys: [] },
  radarData: null,
  radarLoading: false,
  radarError: "",
  radarManageOpen: false,
  radarAuthorQuery: "",
  radarAuthorSuggestions: [],
  radarAuthorSearching: false,
  libFilter: "Tous",
  libPalOnly: false,
  libSearch: "",
  libAdvOpen: false,
  libSort: "recent", // "recent" | "finished" | "rating" | "pages_desc" | "pages_asc" | "title" | "author"
  libGenre: "Tous",
  libSubgenre: "Tous",
  libTrope: "Tous",
  // Ajouter un livre
  addMode: "camera", // "camera" | "search"
  addFormManualOpen: false,
  cameraActive: false,
  cameraZoom: 1,
  cameraTorch: false,
  cameraHasTorch: false,
  rearCameras: [],
  rearCameraIdx: 0,
  cameraError: null,
  cameraSlowHint: false,
  lastScannedCode: "",
  scanNotFound: "", // code scanné sans fiche trouvée
  addDraft: newAddDraft(),
  quickFormatChoice: null,
  extSearchQuery: "",
  autocompleteResults: [],
  autocompleteLoading: false,
  enrichLoadingText: "",
  valInputMode: "default",
  searchResults: [],
  // Statistiques
  statsScope: "read",
  statsTimeFilter: "all",
  statsSubTab: "summary", // "summary" | "calendar" | "dna" | "rhythm" | "catalog" | "ratings"
  calMode: "month",
  weekOffset: 0,
  monthOffset: 0,
  yearOffset: 0,
  // Modale Fiche Livre
  bookModalId: null,
  bookModalTab: "info",
  editModalGenres: [],
  editModalSubgenres: [],
  // Objectifs & Chronomètre
  goals: {
    annual_books: 24,
    daily_minutes: 30
  },
  timer: {
    bookId: null,
    isRunning: false,
    startTimeMs: null,
    accumulatedSec: 0,
    isFocused: true
  }
};
window.state = state;

// ==========================================
// CACHE & SYNC ENGINE
// ==========================================
/**
 * Objectifs par défaut. `gentle` (comptes créés après la migration 13) : série Cosy à 3 jours par semaine,
 * sans objectif de minutes épinglé sur l'écran Lecture. Les comptes plus anciens gardent les réglages d'origine.
 */
function createDefaultGoalsConfig(annualBooks = 24, dailyMinutes = 30, gentle = false) {
  return {
    streak_mode: gentle ? "weekly" : "daily", // "daily" (Flamme) | "weekly" (Cosy)
    count_tomes: true, // les tomes de manga / BD comptent dans l'objectif de livres et les quêtes
    weekly_days_target: gentle ? 3 : 4,
    flame_min_minutes: 0, // Flamme : minutes cumulées pour valider une journée (0 = une lecture suffit)
    show_on_reading: true, // série et objectifs en haut de l'écran Lecture (faux : écran zen)
    items: [
      { id: "g_year_books", enabled: true, pinned: true, metric: "books", period: "year", target: Number(annualBooks || (gentle ? 12 : 24)), label: "Livres cette année" },
      { id: "g_daily_min", enabled: !gentle, pinned: !gentle, metric: "minutes", period: "day", target: Number(dailyMinutes || 30), label: "Lecture quotidienne" },
      { id: "g_year_pages", enabled: false, pinned: false, metric: "pages", period: "year", target: 10000, label: "Pages cette année" },
      { id: "g_week_hours", enabled: false, pinned: false, metric: "hours", period: "week", target: 4, label: "Heures cette semaine" }
    ],
    challenges: [
      { id: "ch_countries", enabled: true, type: "countries", target: 5, label: "🌍 Tour du monde (pays d'auteurs)" },
      { id: "ch_genres", enabled: true, type: "genres", target: 4, label: "🎨 Explorateur (genres différents)" },
      { id: "ch_subgenres", enabled: false, type: "subgenres", target: 6, label: "✨ Curieux (sous-genres)" },
      { id: "ch_pal", enabled: false, type: "pal_finished", target: 12, label: "📚 Défi PAL (livres PAL terminés)" }
    ]
  };
}

/** Minimums proposés pour la Flamme (minutes par jour) ; 0 = une lecture suffit. */
const FLAME_MINIMUMS = [0, 10, 20, 30, 60];

function normalizeGoalsConfig(rawGoals) {
  const gentle = Boolean(rawGoals && rawGoals.gentle_defaults);
  const cfg = rawGoals && rawGoals.config && typeof rawGoals.config === "object" ? rawGoals.config : null;
  // Nouveau compte jamais configuré : 12 livres par an (le serveur garde 24 par défaut tant que rien n'est enregistré)
  const annual = Number((rawGoals && rawGoals.annual_books) || 24);
  const daily = Number((rawGoals && rawGoals.daily_minutes) || 30);
  const base = createDefaultGoalsConfig(gentle && !cfg ? 12 : annual, daily, gentle);
  if (!cfg) return base;
  return {
    streak_mode: cfg.streak_mode === "weekly" ? "weekly" : "daily",
    count_tomes: cfg.count_tomes !== false,
    weekly_days_target: Math.max(1, Math.min(7, Number(cfg.weekly_days_target || 4))),
    flame_min_minutes: FLAME_MINIMUMS.includes(Number(cfg.flame_min_minutes)) ? Number(cfg.flame_min_minutes) : 0,
    show_on_reading: cfg.show_on_reading !== false,
    // Une liste vide est un choix (« aucun objectif ») : elle n'est jamais remplacée par les défauts
    items: Array.isArray(cfg.items) ? cfg.items : base.items,
    challenges: Array.isArray(cfg.challenges) && cfg.challenges.length > 0 ? cfg.challenges : base.challenges
  };
}

function loadLocalCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state.books = parsed.books || [];
      state.sessions = parsed.sessions || [];
      state.notes = parsed.notes || [];
      if (parsed.goals) {
        state.goals = {
          annual_books: parsed.goals.gentle_defaults && !parsed.goals.config ? 12 : Number(parsed.goals.annual_books || 24),
          daily_minutes: Number(parsed.goals.daily_minutes || 30),
          gentle_defaults: Boolean(parsed.goals.gentle_defaults),
          config: normalizeGoalsConfig(parsed.goals)
        };
      }
      if (parsed.radarPrefs && typeof parsed.radarPrefs === "object") {
        state.radarPrefs = {
          followed_authors: Array.isArray(parsed.radarPrefs.followed_authors) ? parsed.radarPrefs.followed_authors : [],
          muted_authors: Array.isArray(parsed.radarPrefs.muted_authors) ? parsed.radarPrefs.muted_authors : [],
          hidden_keys: Array.isArray(parsed.radarPrefs.hidden_keys) ? parsed.radarPrefs.hidden_keys : []
        };
      }
    }
    const rawTimer = localStorage.getItem(TIMER_KEY);
    if (rawTimer) {
      const t = JSON.parse(rawTimer);
      state.timer = {
        bookId: t.bookId || null,
        isRunning: Boolean(t.isRunning),
        startTimeMs: t.startTimeMs ? Number(t.startTimeMs) : null,
        accumulatedSec: Number(t.accumulatedSec || 0),
        sessionStartMs: t.sessionStartMs ? Number(t.sessionStartMs) : null,
        lastEndMs: t.lastEndMs ? Number(t.lastEndMs) : null,
        isFocused: t.isFocused !== false
      };
    }
  } catch (e) {
    console.warn("Cache load warning:", e);
  }
}

let cacheWarned = false;
function warnCacheOnce(message) {
  if (cacheWarned) return;
  cacheWarned = true;
  toast(message, "info", 9000);
}

/**
 * Copie locale pour le mode hors-ligne (le navigateur limite le stockage à ~5 Mo). Si une très grosse bibliothèque ne tient pas,
 * on garde une copie réduite (sessions récentes) et on le dit une fois, au lieu d'échouer en silence.
 */
function saveLocalCache() {
  const snapshot = (sessions) => JSON.stringify({
    books: state.books,
    sessions,
    notes: state.notes,
    goals: state.goals,
    radarPrefs: state.radarPrefs,
    updatedAt: Date.now()
  });
  try {
    localStorage.setItem(CACHE_KEY, snapshot(state.sessions));
    return;
  } catch {}
  try {
    localStorage.setItem(CACHE_KEY, snapshot((state.sessions || []).slice(0, 400)));
    warnCacheOnce("Ta bibliothèque est volumineuse : le mode hors-ligne ne garde que tes 400 dernières sessions. Tout reste enregistré en ligne.");
  } catch {
    try { localStorage.removeItem(CACHE_KEY); } catch {}
    warnCacheOnce("L'espace de stockage de cet appareil est plein : l'app ne pourra pas démarrer hors-ligne. Tout reste enregistré en ligne.");
  }
}

function saveLocalTimer() {
  try {
    localStorage.setItem(TIMER_KEY, JSON.stringify(state.timer));
  } catch (e) {}
}

function setSyncStatus(syncing, text) {
  const dot = document.getElementById("sync-dot");
  const label = document.getElementById("sync-text");
  if (!dot || !label) return;
  if (syncing) {
    dot.classList.add("syncing");
    label.textContent = text || "Sync...";
  } else {
    dot.classList.remove("syncing");
    label.textContent = text || "Synchronisé";
  }
}

window.isAuthorFollowed = function (rawAuthor) {
  const key = authorOrderAgnosticKeyClient(rawAuthor || "");
  if (key.length < 3 || /\b(inconnu|collectif|redaction|anonyme)\b/.test(key)) return false;
  const list = (state.radarPrefs && Array.isArray(state.radarPrefs.followed_authors)) ? state.radarPrefs.followed_authors : [];
  return list.some((a) => authorOrderAgnosticKeyClient(typeof a === "object" ? a.name : a) === key);
};

window.setAuthorFollowed = async function (rawAuthor, shouldFollow, artistId = null) {
  const cleanName = normalizePrimaryAuthorClient(rawAuthor || "");
  const key = authorOrderAgnosticKeyClient(cleanName);
  if (key.length < 3 || /\b(inconnu|collectif|redaction|anonyme)\b/.test(key)) return false;
  const prefs = state.radarPrefs || { followed_authors: [], muted_authors: [], hidden_keys: [] };
  const filtered = (prefs.followed_authors || []).filter(
    (a) => authorOrderAgnosticKeyClient(typeof a === "object" ? a.name : a) !== key
  );
  if (shouldFollow) {
    filtered.push(artistId ? { name: cleanName, artist_id: Number(artistId) } : cleanName);
  }
  prefs.followed_authors = filtered;
  state.radarPrefs = prefs;
  state.radarData = null;
  saveLocalCache();
  await apiCall("save_radar_prefs", prefs);
  return shouldFollow;
};
window.setAuthorFollowed = guardAction(window.setAuthorFollowed, "Auteur non mis à jour");

function getAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

/** Efface les données locales du compte (cache, chrono, caches annexes). Partagé par la déconnexion et l'expiration. */
function clearLocalUserData({ keepOutbox = false } = {}) {
  const keys = [AUTH_TOKEN_KEY, AUTH_USER_KEY, CACHE_KEY, TIMER_KEY,
    "statome_cover_tries_v1", "statome_rating_tries_v1", "statome_summary_cache_v1", "statome_game_seen_v1"];
  if (!keepOutbox) keys.push(OUTBOX_KEY);
  for (const k of keys) {
    try { localStorage.removeItem(k); } catch {}
  }
  state.books = [];
  state.sessions = [];
  state.notes = [];
  state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, sessionStartMs: null, lastEndMs: null, isFocused: true };
}
window.clearLocalUserData = clearLocalUserData;

function getAuthUser() {
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// ==========================================
// API & FILE D'ATTENTE HORS-LIGNE
// ==========================================
// Les écritures « de suivi » sont mises en file si le réseau manque, puis rejouées dans l'ordre.
// Les sessions et notes portent un `client_uuid` : un rejeu ne crée jamais de doublon côté serveur.
const OUTBOX_KEY = "statome_outbox_v1";
const QUEUEABLE_ACTIONS = new Set([
  "add_book", "add_session", "add_note", "update_book", "delete_session", "delete_note", "update_session", "update_note",
  "save_goals", "save_radar_prefs", "save_timer", "clear_timer"
]);

function newClientUuid() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

function loadOutbox() {
  try {
    const raw = JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveOutbox(list) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(list));
  } catch {}
}

function pendingCount() {
  return loadOutbox().length;
}
window.pendingCount = pendingCount;

/** Appel réseau brut. Lève `err.network = true` si le serveur est injoignable. */
async function rawApiCall(action, payload) {
  const isGet = !payload && (action === "bootstrap" || action === "auth_status");
  const token = getAuthToken();
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  let resp;
  try {
    resp = await fetch(`/api?action=${encodeURIComponent(action)}`, {
      method: isGet ? "GET" : "POST",
      headers,
      body: isGet ? undefined : JSON.stringify({ action, tz_offset_min: new Date().getTimezoneOffset(), ...payload })
    });
  } catch (e) {
    const err = new Error("Pas de connexion internet.");
    err.network = true;
    throw err;
  }
  let data = {};
  try {
    data = await resp.json();
  } catch {
    const err = new Error("Le serveur ne répond pas correctement. Réessaie.");
    err.network = resp.status >= 500;
    throw err;
  }
  if (resp.status === 401 || data.auth_required) {
    const err = new Error(data.error || "Session expirée, reconnecte-toi.");
    err.authRequired = true;
    throw err;
  }
  if (!data.ok) {
    const err = new Error(data.error || "Erreur serveur");
    err.status = resp.status;
    throw err;
  }
  return data;
}

async function apiCall(action, payload = null) {
  if ((action === "add_session" || action === "add_note") && payload && !payload.client_uuid) {
    payload = { ...payload, client_uuid: newClientUuid() };
  }
  // Une session/note encore en file d'attente est simplement retirée de la file.
  if ((action === "delete_session" || action === "delete_note") && payload && payload.client_uuid) {
    const box = loadOutbox();
    const kept = box.filter((op) => !(op.payload && op.payload.client_uuid === payload.client_uuid));
    if (kept.length !== box.length) {
      saveOutbox(kept);
      return { ok: true, queued: true };
    }
  }
  // Livre ajouté hors-ligne puis supprimé avant l'envoi : on retire de la file son ajout et tout ce qui le concerne
  if (action === "delete_book" && payload && Number(payload.book_id) < 0) {
    const temp = Number(payload.book_id);
    saveOutbox(loadOutbox().filter((op) => !(op.payload && (Number(op.payload.book_id) === temp || Number(op.payload._temp_id) === temp))));
    state.books = state.books.filter((b) => b.id !== temp);
    state.sessions = state.sessions.filter((s) => Number(s.book_id) !== temp);
    state.notes = state.notes.filter((n) => Number(n.book_id) !== temp);
    saveLocalCache();
    return { ok: true, queued: true };
  }
  // Corriger une session / note encore en file d'attente : on modifie directement l'envoi prévu
  if ((action === "update_session" || action === "update_note") && payload && payload.client_uuid) {
    const box = loadOutbox();
    const addAction = action === "update_session" ? "add_session" : "add_note";
    const pending = box.find((op) => op.action === addAction && op.payload && op.payload.client_uuid === payload.client_uuid);
    if (pending) {
      const { client_uuid, ...fields } = payload;
      Object.assign(pending.payload, fields);
      saveOutbox(box);
      return { ok: true, queued: true };
    }
  }
  const outbox = loadOutbox();
  const mustQueueBehind = QUEUEABLE_ACTIONS.has(action) && outbox.length > 0;
  if (!mustQueueBehind) {
    try {
      const data = await rawApiCall(action, payload);
      invalidateRadarIfNeeded(action, payload);
      return data;
    } catch (err) {
      // Réseau coupé OU erreur serveur passagère (5xx) : l'écriture est gardée et renvoyée plus tard
      // (les sessions et notes sont idempotentes grâce à client_uuid : jamais de doublon)
      const retryable = err.network || Number(err.status) >= 500;
      if (!(retryable && QUEUEABLE_ACTIONS.has(action))) throw err;
    }
  }
  // Hors-ligne (ou file non vide, pour garder l'ordre) : mise en file
  const owner = getAuthUser();
  outbox.push({ action, payload: payload || {}, queued_at: Date.now(), owner: owner && owner.uid ? Number(owner.uid) : null });
  saveOutbox(outbox);
  invalidateRadarIfNeeded(action, payload);
  setSyncStatus(false, `Hors ligne · ${outbox.length} en attente`);
  return { ok: true, queued: true };
}

function invalidateRadarIfNeeded(action, payload) {
  if (
    ["update_book", "delete_book", "import_books_batch"].includes(action) ||
    (action === "add_book" && (!payload || !payload._keepRadar))
  ) {
    state.radarData = null;
  }
}

/**
 * Rejoue la file dans l'ordre. S'arrête à la première erreur réseau.
 * Une opération refusée par le serveur (ex. livre supprimé entre-temps) est abandonnée.
 * @returns {Promise<boolean>} true si la file est vide à la fin
 */
let flushing = null;
async function flushOutbox() {
  if (flushing) return flushing;
  flushing = (async () => {
    // Une opération créée par un autre compte (appareil partagé, session expirée) n'est jamais rejouée sur celui-ci
    const me = getAuthUser();
    const myId = me && me.uid ? Number(me.uid) : null;
    let box = loadOutbox();
    const mine = box.filter((op) => !op.owner || !myId || Number(op.owner) === myId);
    if (mine.length !== box.length) {
      console.warn(`${box.length - mine.length} opération(s) hors-ligne d'un autre compte ignorée(s).`);
      saveOutbox(mine);
      box = mine;
    }
    const abandoned = [];
    while (box.length > 0) {
      const op = box[0];
      try {
        const res = await rawApiCall(op.action, op.payload);
        // Livre créé hors-ligne : son numéro provisoire est remplacé partout par le vrai
        if (op.action === "add_book" && op.payload && Number(op.payload._temp_id) < 0 && res && res.id) {
          remapTempBookId(Number(op.payload._temp_id), Number(res.id));
        }
      } catch (err) {
        if (err.network) return false;
        if (err.authRequired) throw err;
        // Erreur serveur passagère : on réessaiera à la prochaine synchronisation (5 essais au maximum)
        if (Number(err.status) >= 500 && Number(op.attempts || 0) < 4) {
          const cur = loadOutbox();
          if (cur[0]) { cur[0].attempts = Number(cur[0].attempts || 0) + 1; saveOutbox(cur); }
          return false;
        }
        console.warn("Opération hors-ligne abandonnée :", op.action, err.message);
        const entry = { action: op.action, message: err.message };
        // Livre refusé : ses sessions et notes en attente n'ont plus de livre, on les annule avec lui (un seul message)
        const temp = op.action === "add_book" && op.payload ? Number(op.payload._temp_id) : 0;
        if (temp < 0) {
          const current = loadOutbox();
          const dependents = current.slice(1).filter((o) => o.payload && Number(o.payload.book_id) === temp);
          saveOutbox([current[0], ...current.slice(1).filter((o) => !(o.payload && Number(o.payload.book_id) === temp))]);
          state.books = state.books.filter((b) => b.id !== temp);
          state.sessions = state.sessions.filter((s) => Number(s.book_id) !== temp);
          state.notes = state.notes.filter((n) => Number(n.book_id) !== temp);
          saveLocalCache();
          entry.title = op.payload.title;
          entry.cascade = dependents.length;
        }
        abandoned.push(entry);
      }
      box = loadOutbox().slice(1);
      saveOutbox(box);
    }
    if (abandoned.length > 0) announceAbandonedOps(abandoned);
    return true;
  })();
  try {
    return await flushing;
  } finally {
    flushing = null;
  }
}
window.flushOutbox = flushOutbox;

const OP_LABELS = {
  add_session: "une session de lecture", add_note: "une note", add_book: "un livre", update_book: "une modification de livre",
  delete_book: "une suppression de livre", update_session: "une correction de session", update_note: "une correction de note",
  delete_session: "une suppression de session", delete_note: "une suppression de note", save_goals: "tes objectifs"
};

/** Le serveur a refusé définitivement des enregistrements faits hors-ligne : on le dit, au lieu de les perdre en silence. */
function announceAbandonedOps(list) {
  const refusedBooks = list.filter((o) => o.action === "add_book" && o.title);
  if (refusedBooks.length > 0) {
    const first = refusedBooks[0];
    const linked = refusedBooks.reduce((a, o) => a + (o.cascade || 0), 0);
    toast(`Le livre « ${String(first.title).slice(0, 60)} » n'a pas pu être ajouté${first.message ? ` (${String(first.message).slice(0, 90)})` : ""}${linked > 0 ? `, ni ses ${linked} enregistrement${linked > 1 ? "s" : ""} (sessions, notes) saisis hors-ligne` : ""}.`, "error", 10000);
    list = list.filter((o) => !(o.action === "add_book" && o.title));
    if (list.length === 0) return;
  }
  const names = [...new Set(list.map((o) => OP_LABELS[o.action] || "un enregistrement"))];
  const why = list[0] && list[0].message ? ` (${String(list[0].message).slice(0, 90)})` : "";
  toast(`${list.length > 1 ? `${list.length} enregistrements n'ont` : "1 enregistrement n'a"} pas pu être envoyé${list.length > 1 ? "s" : ""} : ${names.join(", ")}${why}. Vérifie ta bibliothèque.`, "error", 10000);
}

// ==========================================
// ERREURS VISIBLES : plus aucune action n'échoue en silence
// ==========================================
let lastErrorToastAt = 0;
/** Message pour une erreur d'action ; au plus un message toutes les 3 s pour ne pas empiler les alertes. */
function reportActionError(err, label = "L'action n'a pas abouti") {
  const now = Date.now();
  if (now - lastErrorToastAt < 3000) return;
  lastErrorToastAt = now;
  const msg = err && err.message ? String(err.message).slice(0, 140) : "erreur inconnue";
  toast(err && err.network ? `${label} : pas de connexion. Réessaie dans un instant.` : `${label} : ${msg}`, "error", 6500);
}

/**
 * Enveloppe une action : si elle échoue, l'utilisatrice est prévenue (au lieu d'un clic qui ne fait rien)
 * et l'écran est resynchronisé avec le serveur pour ne pas afficher une modification qui n'a pas eu lieu.
 */
function guardAction(fn, label) {
  return async function guarded(...args) {
    try {
      return await fn.apply(this, args);
    } catch (err) {
      reportActionError(err, label);
      if (err && !err.network && !err.authRequired) { try { await window.syncFromServer(false); } catch {} }
      return undefined;
    }
  };
}
window.guardAction = guardAction;

// Filet de sécurité : toute erreur d'API non rattrapée par une action devient un message clair
window.addEventListener("unhandledrejection", (e) => {
  const err = e.reason;
  if (!err || typeof err !== "object" || !("message" in err)) return;
  if (err.authRequired) { reportActionError(err, "Session expirée"); return; }
  if (err.network || err.status) { e.preventDefault(); reportActionError(err); }
});

/** Remplace le numéro provisoire (négatif) d'un livre ajouté hors-ligne par son vrai numéro, partout. */
function remapTempBookId(tempId, realId) {
  const box = loadOutbox();
  for (const op of box) {
    if (op.payload && Number(op.payload.book_id) === tempId) op.payload.book_id = realId;
  }
  saveOutbox(box);
  for (const b of state.books) if (b.id === tempId) { b.id = realId; delete b.pending; }
  for (const s of state.sessions) if (Number(s.book_id) === tempId) s.book_id = realId;
  for (const n of state.notes) if (Number(n.book_id) === tempId) n.book_id = realId;
  if (Number(state.timer.bookId) === tempId) { state.timer.bookId = realId; saveLocalTimer(); }
  if (Number(state.selectedBookId) === tempId) state.selectedBookId = realId;
  if (Number(state.bookModalId) === tempId) state.bookModalId = realId;
  try { if (window.moveCachedSummary) window.moveCachedSummary(tempId, realId); } catch {}
  saveLocalCache();
}

/**
 * Livre ajouté sans connexion : visible tout de suite (numéro provisoire négatif, marqué « en attente »),
 * envoyé au retour du réseau.
 */
function addPendingLocalBook(payload, tempId) {
  const arr = (v) => (Array.isArray(v) ? v : String(v || "").split(",").map((s) => s.trim()).filter(Boolean));
  state.books.unshift({
    ...payload,
    id: tempId,
    pending: true,
    genres: arr(payload.genres),
    tags: arr(payload.tags),
    fantasy_subgenres: arr(payload.fantasy_subgenres),
    current_page: Number(payload.current_page || 0),
    page_count: Math.max(1, Number(payload.page_count || 1)),
    magazine_issues: Array.isArray(payload.magazine_issues) ? payload.magazine_issues : [],
    created_at: new Date().toISOString()
  });
  saveLocalCache();
}
window.addPendingLocalBook = addPendingLocalBook;

window.addEventListener("online", () => window.syncFromServer(false));
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && pendingCount() > 0) window.syncFromServer(false);
});

/** Date locale `YYYY-MM-DD` d'un instant (ms). */
function localIsoDate(ms) {
  return localDateKey(new Date(ms));
}

/**
 * Enregistre une session de lecture : mise à jour locale immédiate (progression, historique),
 * puis envoi au serveur (ou mise en file hors-ligne).
 */
/**
 * Durée d'une session en minutes : 0 exact = lecture déclarée sans chrono (« Marque-page ») ;
 * sinon au moins 0,5 min. Même règle que le serveur (api/index.js, sessionDuration).
 */
function sessionMinutes(raw) {
  if (raw === 0 || raw === "0") return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.max(0.5, Math.round(n * 100) / 100) : 0.5;
}

/** Au moins une session chronométrée (durée réelle) : débloque les statistiques de temps. */
function hasAnyTimedSession(sessions = state.sessions) {
  return (sessions || []).some((s) => Number(s.duration_minutes) > 0);
}

/** Au moins une session chronométrée avec des pages : permet d'estimer un temps restant à TA vitesse. */
function hasTimedHistory(sessions = state.sessions) {
  return (sessions || []).some((s) => Number(s.duration_minutes) > 0 && Number(s.pages_read) > 0);
}
window.hasAnyTimedSession = hasAnyTimedSession;
window.hasTimedHistory = hasTimedHistory;

window.recordSession = async function ({ bookId, startPage, endPage, durationMin, isFocused, audioEndMinutes = null, startedAtMs = null, endedAtMs = null, fromTimer = false, volumeKey = null, timeUnknown = false }) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const duration = sessionMinutes(durationMin);
  const startMs = startedAtMs || (Date.now() - duration * 60000);
  // Fin réelle (dernière pause), jamais avant « début + durée de lecture » ; lecture sans durée : fin = début
  const endMs = duration === 0 ? startMs : Math.max(startMs + duration * 60000, Math.min(Date.now(), Number(endedAtMs) || 0));
  const pagesRead = Math.max(0, Number(endPage) - Number(startPage));
  const clientUuid = newClientUuid();

  state.sessions.unshift({
    id: `local-${clientUuid}`,
    client_uuid: clientUuid,
    pending: true,
    book_id: Number(bookId),
    book_title: book ? book.title : "",
    book_cover: book ? book.cover_url : "",
    start_time: new Date(startMs).toISOString(),
    end_time: new Date(endMs).toISOString(),
    duration_minutes: duration,
    start_page: Number(startPage),
    end_page: Number(endPage),
    pages_read: pagesRead,
    pages_per_hour: duration > 0 ? Math.round((pagesRead / duration) * 600) / 10 : 0,
    is_focused: isFocused !== false,
    volume_key: volumeKey,
    time_unknown: Boolean(timeUnknown)
  });
  if (book) {
    if (Number(endPage) > Number(book.current_page || 0)) book.current_page = Number(endPage);
    if (audioEndMinutes !== null && audioEndMinutes > Number(book.audio_current_minutes || 0)) {
      book.audio_current_minutes = audioEndMinutes;
    }
    if (["Bibliothèque", "Wishlist"].includes(book.status)) book.status = "En cours";
    if (!book.started_at) book.started_at = localIsoDate(startMs);
  }
  saveLocalCache();
  try { checkGameProgress(); } catch {}

  try {
    return await apiCall("add_session", {
      client_uuid: clientUuid,
      book_id: Number(bookId),
      start_page: Number(startPage),
      end_page: Number(endPage),
      duration_minutes: duration,
      is_focused: isFocused !== false,
      audio_end_minutes: audioEndMinutes,
      started_at: new Date(startMs).toISOString(),
      ended_at: new Date(endMs).toISOString(),
      from_timer: fromTimer,
      volume_key: volumeKey,
      time_unknown: Boolean(timeUnknown)
    });
  } catch (err) {
    // Refus définitif (ex. livre supprimé entre-temps) : la session locale est retirée et l'appelant prévenu
    state.sessions = state.sessions.filter((x) => x.client_uuid !== clientUuid);
    saveLocalCache();
    throw err;
  }
};

/**
 * Corrige une session (pages, durée, date, mode) : mise à jour locale immédiate, puis serveur ou file d'attente.
 * @param {string|number} sessionId
 * @param {{startPage:number, endPage:number, durationMin:number, startedAtMs:number|null, isFocused:boolean}} f
 */
window.editSession = async function (sessionId, f) {
  const s = state.sessions.find((x) => String(x.id) === String(sessionId));
  if (!s) return { ok: false };
  const given = f.durationMin !== undefined && f.durationMin !== null && f.durationMin !== "";
  const duration = sessionMinutes(given ? f.durationMin : s.duration_minutes);
  const startPage = Math.max(0, Math.round(Number(f.startPage)));
  const endPage = Math.max(startPage, Math.round(Number(f.endPage)));
  const startMs = f.startedAtMs || new Date(s.start_time).getTime();
  Object.assign(s, {
    start_page: startPage, end_page: endPage, pages_read: endPage - startPage, duration_minutes: duration,
    pages_per_hour: duration > 0 ? Math.round(((endPage - startPage) / duration) * 600) / 10 : 0, is_focused: f.isFocused !== false,
    start_time: new Date(startMs).toISOString(),
    end_time: new Date(Math.max(startMs + duration * 60000, f.startedAtMs ? 0 : new Date(s.end_time || 0).getTime())).toISOString(),
    // `timeUnknown` absent : l'heure garde son statut (connue ou non)
    ...(typeof f.timeUnknown === "boolean" ? { time_unknown: f.timeUnknown } : {})
  });
  saveLocalCache();
  const payload = {
    start_page: startPage, end_page: endPage, duration_minutes: duration, is_focused: f.isFocused !== false,
    ...(f.startedAtMs ? { started_at: new Date(f.startedAtMs).toISOString() } : {}),
    ...(typeof f.timeUnknown === "boolean" ? { time_unknown: f.timeUnknown } : {})
  };
  if (s.pending) return apiCall("update_session", { client_uuid: s.client_uuid, ...payload });
  return apiCall("update_session", { session_id: Number(s.id), ...payload });
};

/** Corrige une note / citation (texte, type, page, chapitre). */
window.editNote = async function (noteId, f) {
  const n = state.notes.find((x) => String(x.id) === String(noteId));
  if (!n) return { ok: false };
  Object.assign(n, {
    content: String(f.content || "").trim(), note_type: f.noteType || n.note_type,
    page_number: Number(f.pageNumber) > 0 ? Number(f.pageNumber) : null,
    chapter_number: Number(f.chapterNumber) > 0 ? Number(f.chapterNumber) : null
  });
  saveLocalCache();
  const payload = { content: n.content, note_type: n.note_type, page_number: n.page_number, chapter_number: n.chapter_number };
  if (n.pending) return apiCall("update_note", { client_uuid: n.client_uuid, ...payload });
  return apiCall("update_note", { note_id: Number(n.id), ...payload });
};

/** Enregistre une note/citation (locale immédiate puis serveur ou file d'attente). */
window.recordNote = async function ({ bookId, noteType, pageNumber = null, chapterNumber = null, content }) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const clientUuid = newClientUuid();
  state.notes.unshift({
    id: `local-${clientUuid}`,
    client_uuid: clientUuid,
    pending: true,
    book_id: Number(bookId),
    book_title: book ? book.title : "",
    created_at: new Date().toISOString(),
    page_number: pageNumber,
    chapter_number: chapterNumber,
    note_type: noteType,
    content
  });
  saveLocalCache();
  return apiCall("add_note", {
    client_uuid: clientUuid,
    book_id: Number(bookId),
    note_type: noteType,
    page_number: pageNumber,
    chapter_number: chapterNumber,
    content
  });
};

/** Supprime une session (ou la retire de la file si elle n'a jamais été envoyée). */
window.removeSession = async function (sessionId) {
  const s = state.sessions.find((x) => String(x.id) === String(sessionId));
  state.sessions = state.sessions.filter((x) => String(x.id) !== String(sessionId));
  saveLocalCache();
  if (s && s.pending) return apiCall("delete_session", { client_uuid: s.client_uuid });
  return apiCall("delete_session", { session_id: Number(sessionId) });
};

window.removeNote = async function (noteId) {
  const n = state.notes.find((x) => String(x.id) === String(noteId));
  state.notes = state.notes.filter((x) => String(x.id) !== String(noteId));
  saveLocalCache();
  if (n && n.pending) return apiCall("delete_note", { client_uuid: n.client_uuid });
  return apiCall("delete_note", { note_id: Number(noteId) });
};

window.syncFromServer = async function (manual = false) {
  if (!getAuthToken()) {
    await window.checkAuthAndBoot();
    return;
  }
  setSyncStatus(true, "Synchronisation…");
  try {
    // 1. Envoyer d'abord ce qui attend : tant que la file n'est pas vide, on garde l'état local.
    const flushed = await flushOutbox();
    if (!flushed) {
      setSyncStatus(false, `Hors ligne · ${pendingCount()} en attente`);
      showAppShell(true);
      renderCurrentTab();
      return;
    }
    const data = await rawApiCall("bootstrap");
    state.books = data.books || [];
    state.sessions = data.sessions || [];
    state.notes = data.notes || [];
    if (typeof data.email_opt_in === "boolean") state.emailOptIn = data.email_opt_in;
    if (data.goals) state.goalsChosen = Boolean(data.goals.config);
    if (data.goals) {
      state.goals = {
        annual_books: data.goals.gentle_defaults && !data.goals.config ? 12 : Number(data.goals.annual_books || 24),
        daily_minutes: Number(data.goals.daily_minutes || 30),
        gentle_defaults: Boolean(data.goals.gentle_defaults),
        config: normalizeGoalsConfig(data.goals)
      };
    }
    if (data.radar_prefs) {
      state.radarPrefs = {
        followed_authors: Array.isArray(data.radar_prefs.followed_authors) ? data.radar_prefs.followed_authors : [],
        muted_authors: Array.isArray(data.radar_prefs.muted_authors) ? data.radar_prefs.muted_authors : [],
        hidden_keys: Array.isArray(data.radar_prefs.hidden_keys) ? data.radar_prefs.hidden_keys : []
      };
    }
    if (data.user) {
      localStorage.setItem(AUTH_USER_KEY, JSON.stringify(data.user));
    }
    // Session glissante : le serveur renvoie un nouveau token quand l'actuel a plus de 7 jours
    if (data.token) {
      localStorage.setItem(AUTH_TOKEN_KEY, data.token);
    }

    if (!state.timer.isRunning && state.timer.accumulatedSec <= 0 && data.active_timer) {
      const st = data.active_timer;
      state.timer = {
        bookId: st.book_id,
        isRunning: Boolean(st.is_running),
        startTimeMs: st.start_time ? st.start_time * 1000 : null,
        accumulatedSec: Number(st.accumulated_seconds || 0),
        sessionStartMs: st.session_started_ms ? Number(st.session_started_ms) : null,
        lastEndMs: st.last_end_ms ? Number(st.last_end_ms) : null,
        isFocused: st.is_focused !== false
      };
      saveLocalTimer();
    }

    saveLocalCache();
    setSyncStatus(false, "Synchronisé");
    showAppShell(true);
    renderCurrentTab();
    try { checkGameProgress(); } catch {}
    window.reportInstalled();
    setTimeout(async () => {
      await backfillMissingCovers();
      await backfillCommunityRatings();
    }, 1500);
  } catch (err) {
    if (err.authRequired) {
      // Session expirée : la file hors-ligne est CONSERVÉE (chaque opération connaît son compte, elle sera envoyée
      // après la reconnexion de la même personne, et ignorée pour un autre compte). Le reste est effacé.
      clearLocalUserData({ keepOutbox: true });
      await window.checkAuthAndBoot();
      return;
    }
    const waiting = pendingCount();
    setSyncStatus(false, waiting > 0 ? `Hors ligne · ${waiting} en attente` : "Hors ligne");
    if (manual) {
      toast(err.network
        ? "Pas de connexion pour le moment. Tes lectures restent sur cet appareil et seront envoyées automatiquement."
        : err.message, err.network ? "info" : "error", 4500);
    }
  }
};

// ==========================================
// COUVERTURES MANQUANTES : récupération automatique (Apple Books FR) puis enregistrement
// ==========================================
const COVER_TRIES_KEY = "statome_cover_tries_v1";
const COVER_RETRY_MS = 7 * 86400000;
let coverBackfillRunning = false;

function readCoverTries() {
  try {
    return JSON.parse(localStorage.getItem(COVER_TRIES_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

async function findCoverForBook(book) {
  const T = window.STATOME_TEXT;
  const bare = T.cleanTitleBare(book.title || "");
  const author = normalizePrimaryAuthorClient(book.author || "");
  const items = await fetchAppleBooksFrClient(`${bare} ${author}`.trim(), 8);
  const authTok = T.authorLastNameToken(author);
  const unknownAuthor = !authTok || /inconnu|collectif|redaction/.test(normStr(author));
  // Une couverture se trompe sans gravité : titre identique d'abord, puis titre contenu (même auteur obligatoire)
  const wantNorm = normStr(bare);
  const candidates = items.filter((it) =>
    it.cover_url && !T.looksForeignTitle(it.title) && (unknownAuthor || normStr(it.author).includes(authTok)));
  const exact = candidates.find((it) => T.titlesMatch(it.title, bare));
  const loose = candidates.find((it) => {
    const n = normStr(T.cleanTitleBare(it.title));
    return n.includes(wantNorm) || wantNorm.includes(n);
  });
  return (exact || loose || {}).cover_url || "";
}

// Liens de couverture qui n'ont pas pu se charger pendant cette session (anciens imports, hôtes qui refusent)
const brokenCovers = new Set();
let brokenCoverTimer = null;
window.onCoverBroken = function (url) {
  if (!url || brokenCovers.has(url)) return;
  brokenCovers.add(url);
  clearTimeout(brokenCoverTimer);
  brokenCoverTimer = setTimeout(backfillMissingCovers, 2500);
};

// Seuls les ÉCHECS sont mémorisés (pour ne pas réessayer en boucle) : un succès n'est jamais mémorisé.
// La clé contient le titre, pour qu'une base remise à zéro ne réutilise pas les numéros d'un autre livre.
const coverTryKey = (b) => `${b.id}|${normStr(b.title || "").slice(0, 40)}`;

async function backfillMissingCovers() {
  if (coverBackfillRunning || !navigator.onLine || !getAuthToken()) return;
  const tries = readCoverTries();
  const now = Date.now();
  const todo = state.books
    .filter((b) =>
      b.title && !isMagazineFormat(b.format) &&
      (!b.cover_url || brokenCovers.has(b.cover_url)) &&
      !(tries[coverTryKey(b)] && now - tries[coverTryKey(b)] < COVER_RETRY_MS))
    .slice(0, 12);
  if (todo.length === 0) return;
  coverBackfillRunning = true;
  let found = 0;
  try {
    for (let i = 0; i < todo.length; i += 2) {
      await Promise.all(todo.slice(i, i + 2).map(async (b) => {
        try {
          const url = await findCoverForBook(b);
          if (!url) {
            tries[coverTryKey(b)] = Date.now();
            return;
          }
          delete tries[coverTryKey(b)];
          b.cover_url = url;
          found++;
          await apiCall("update_book", { book_id: b.id, data: { cover_url: url } });
        } catch {
          tries[coverTryKey(b)] = Date.now();
        }
      }));
    }
  } finally {
    coverBackfillRunning = false;
    try { localStorage.setItem(COVER_TRIES_KEY, JSON.stringify(tries)); } catch {}
  }
  if (found > 0) {
    saveLocalCache();
    if (!document.querySelector("dialog[open]")) renderCurrentTab();
  }
}
window.backfillMissingCovers = backfillMissingCovers;

// ==========================================
// NOTES DE COMMUNAUTÉ MANQUANTES (Apple Books FR + Open Library)
// ==========================================
const RATING_TRIES_KEY = "statome_rating_tries_v1";
const RATING_RETRY_MS = 30 * 86400000;
let ratingBackfillRunning = false;

async function backfillCommunityRatings() {
  if (ratingBackfillRunning || !navigator.onLine || !getAuthToken()) return;
  let tries = {};
  try { tries = JSON.parse(localStorage.getItem(RATING_TRIES_KEY) || "{}") || {}; } catch {}
  const now = Date.now();
  const todo = state.books
    .filter((b) => !(Number(b.popularity_score) > 0) && b.title && !isMagazineFormat(b.format) && !(tries[coverTryKey(b)] && now - tries[coverTryKey(b)] < RATING_RETRY_MS))
    .slice(0, 10);
  if (todo.length === 0) return;
  ratingBackfillRunning = true;
  let found = 0;
  try {
    for (let i = 0; i < todo.length; i += 2) {
      await Promise.all(todo.slice(i, i + 2).map(async (b) => {
        try {
          const r = await fetchCommunityRatingClient(b.title, b.author, b.isbn);
          if (!r) {
            tries[coverTryKey(b)] = Date.now(); // seuls les échecs sont mémorisés
            return;
          }
          b.popularity_score = r.value;
          b.popularity_count = r.count;
          b.popularity_source = r.source;
          found++;
          await apiCall("update_book", { book_id: b.id, data: { popularity_score: r.value, popularity_count: r.count, popularity_source: r.source } });
        } catch {}
      }));
    }
  } finally {
    ratingBackfillRunning = false;
    try { localStorage.setItem(RATING_TRIES_KEY, JSON.stringify(tries)); } catch {}
  }
  if (found > 0) {
    saveLocalCache();
    if (!document.querySelector("dialog[open]") && ["library", "stats"].includes(state.activeTab)) renderCurrentTab();
  }
}
window.backfillCommunityRatings = backfillCommunityRatings;

/**
 * Date de fin d'un livre terminé. Une fiche « Terminé » sans date de fin (ajout direct, import, champ laissé vide)
 * ne doit pas disparaître des bilans : on se rabat sur sa dernière session de lecture (donnée réelle), jamais sur sa date d'ajout.
 * @returns {(b:object)=>string} `YYYY-MM-DD`, ou "" si rien n'est connu
 */
function finishDateResolver() {
  const lastSession = {};
  for (const x of state.sessions || []) {
    const k = localDateKey(x.start_time);
    const id = Number(x.book_id);
    if (k && (!lastSession[id] || k > lastSession[id])) lastSession[id] = k;
  }
  return (b) => {
    if (b && b.finished_at) return String(b.finished_at).slice(0, 10);
    if (!b || b.status !== "Terminé") return "";
    // Pas de repli sur la date d'ajout : un livre importé « déjà lu » ne doit pas se voir attribuer la date de l'import
    return lastSession[Number(b.parent_book_id || b.id)] || "";
  };
}
window.finishDateResolver = finishDateResolver;

/** Date de fin proposée par défaut : jour de la dernière session de lecture du livre, sinon aujourd'hui. */
window.defaultFinishDate = function (bookId) {
  let last = "";
  for (const x of state.sessions || []) {
    if (Number(x.book_id) !== Number(bookId)) continue;
    const k = localDateKey(x.start_time);
    if (k && k > last) last = k;
  }
  return last || localDateKey(new Date());
};

function expandBooksForStats(booksList = state.books) {
  const out = [];
  for (const b of booksList || []) {
    if (!b || isMagazineFormat(b.format)) continue;
    if (isGraphicSeriesFormat(b.format)) {
      const issues = Array.isArray(b.magazine_issues) ? b.magazine_issues : [];
      if (issues.length > 0) {
        for (const iss of issues) {
          const numStr = String(iss.number || "").trim();
          const parsedVol = !iss.is_hs ? parseFloat(numStr.replace(",", ".")) : NaN;
          const issStatus = iss.status === "À lire" ? "Bibliothèque" : normalizeBookStatus(iss.status || "Bibliothèque");
          const lbl = iss.is_hs ? `HS ${numStr}` : `T.${numStr}`;
          out.push({
            ...b,
            id: `${b.id}_v_${iss.id}`,
            parent_book_id: b.id,
            parent_title: b.title,
            tome_number: numStr,
            // La note de la série n'est PAS recopiée sur chaque tome (elle serait comptée autant de fois que de tomes)
            series_rating: b.rating_global ? Number(b.rating_global) : null,
            is_expanded_tome: true,
            title: `${b.title} — ${lbl}${iss.title ? ` : ${iss.title}` : ""}`,
            series_name: b.series_name || b.title,
            series_volume: !isNaN(parsedVol) ? parsedVol : null,
            page_count: Math.max(1, Number(iss.page_count || b.page_count || 192)),
            current_page: Number(iss.current_page || 0),
            status: issStatus,
            finished_at: iss.finished_at || null,
            rating_global: iss.rating ? Number(iss.rating) : null,
            cover_url: iss.cover_url || b.cover_url || ""
          });
        }
        continue;
      }
    }
    out.push(b);
  }
  return out;
}
window.expandBooksForStats = expandBooksForStats;

function getActiveGraphicTome(book) {
  if (!book || !isGraphicSeriesFormat(book.format)) return null;
  const issues = Array.isArray(book.magazine_issues) ? book.magazine_issues : [];
  if (issues.length === 0) return null;
  const sortAsc = (a, b) => {
    const na = parseFloat(String(a.number || "").replace(",", "."));
    const nb = parseFloat(String(b.number || "").replace(",", "."));
    if (!isNaN(na) && !isNaN(nb)) return na - nb;
    return String(a.number || "").localeCompare(String(b.number || ""));
  };
  const reading = issues.filter((i) => i.status === "En cours").sort(sortAsc);
  if (reading.length > 0) return reading[0];
  const todo = issues.filter((i) => i.status === "À lire").sort(sortAsc);
  if (todo.length > 0) return todo[0];
  return null;
}
window.getActiveGraphicTome = getActiveGraphicTome;

const DEFAULT_SPEED_PPH = 45;

function computeSpeeds(bookId = null) {
  const audioBookIds = new Set(
    state.books.filter((b) => isAudioFormat(b.format)).map((b) => Number(b.id))
  );
  const excludedFromGlobalSpeedIds = new Set(
    state.books
      .filter((b) => isAudioFormat(b.format) || isMagazineFormat(b.format) || isGraphicOrMangaBook(b))
      .map((b) => Number(b.id))
  );
  // Seules les sessions chronométrées mesurent une vitesse (une lecture « Marque-page » n'a pas de durée)
  const timed = state.sessions.filter((s) => Number(s.duration_minutes) > 0);
  const novelSessions = timed.filter((s) => !excludedFromGlobalSpeedIds.has(Number(s.book_id)));
  const focusAll = novelSessions.filter((s) => s.is_focused !== false);
  const chillAll = novelSessions.filter((s) => s.is_focused === false);

  const calc = (arr) => {
    const mins = arr.reduce((acc, s) => acc + Number(s.duration_minutes || 0), 0);
    const pages = arr.reduce((acc, s) => acc + Number(s.pages_read || 0), 0);
    return mins > 0 && pages > 0 ? (pages / mins) * 60 : 0;
  };

  const globalFocusSpeed = calc(focusAll);
  const globalChillSpeed = calc(chillAll);

  let bookFocusSpeed = 0;
  let bookChillSpeed = 0;
  let graphic = false;
  if (bookId && !audioBookIds.has(Number(bookId))) {
    const thisBook = timed.filter((s) => Number(s.book_id) === Number(bookId));
    bookFocusSpeed = calc(thisBook.filter((s) => s.is_focused !== false));
    bookChillSpeed = calc(thisBook.filter((s) => s.is_focused === false));
    graphic = isGraphicOrMangaBook(state.books.find((b) => Number(b.id) === Number(bookId)));
  }

  // Vitesse servant aux estimations : toujours la tienne quand elle existe (Focus d'abord, sinon Détente) ;
  // un manga préfère son propre rythme à celui des romans. À défaut : une moyenne, annoncée comme telle.
  const candidates = [
    [bookFocusSpeed, "focus"], ...(graphic ? [[bookChillSpeed, "chill"]] : []),
    [globalFocusSpeed, "focus"], [bookChillSpeed, "chill"], [globalChillSpeed, "chill"], [DEFAULT_SPEED_PPH, "default"]
  ];
  const [refSpeed, refSource] = candidates.find(([v]) => v > 0);

  return {
    refSpeed,
    refSource,
    globalFocusSpeed,
    globalChillSpeed,
    focusCount: focusAll.length,
    chillCount: chillAll.length
  };
}

window.computeSpeedsForDna = () => computeSpeeds();

function formatAudioHM(totalMinutes) {
  const m = Math.max(0, Math.round(Number(totalMinutes || 0)));
  if (m <= 0) return "0 min";
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h <= 0) return `${rem} min`;
  return `${h}h ${String(rem).padStart(2, "0")}`;
}

/**
 * Progression d'un livre telle qu'on l'affiche : en heures pour un livre audio, sur le tome en cours pour une
 * série manga / BD, en pages sinon.
 * @returns {{ pct: number, label: string }}
 */
function bookProgress(b) {
  const audioTotal = Number(b.audio_duration_minutes || 0);
  if (isAudioFormat(b.format) && audioTotal > 0) {
    const cur = Math.min(audioTotal, Number(b.audio_current_minutes || 0));
    return { pct: Math.min(100, Math.round((cur / audioTotal) * 100)), label: `${formatAudioHM(cur)} / ${formatAudioHM(audioTotal)}` };
  }
  const tome = isGraphicSeriesFormat(b.format) ? getActiveGraphicTome(b) : null;
  if (tome) {
    const tot = Math.max(1, Number(tome.page_count || b.page_count || 1));
    const cur = Math.min(tot, Number(tome.current_page || 0));
    const num = String(tome.number || "").trim();
    return { pct: Math.min(100, Math.round((cur / tot) * 100)), label: `${num ? `T.${num} · ` : ""}${cur} / ${tot} p.` };
  }
  const tot = Math.max(1, Number(b.page_count || 1));
  const cur = Math.min(tot, Number(b.current_page || 0));
  return { pct: Math.min(100, Math.round((cur / tot) * 100)), label: `${cur} / ${tot} p.` };
}
window.bookProgress = bookProgress;

function formatHoursMinutes(hours) {
  if (!hours || hours <= 0) return "~0 min";
  const hInt = Math.floor(hours);
  const mInt = Math.round((hours - hInt) * 60);
  if (mInt === 60) return `~${hInt + 1}h 00`;
  return hInt > 0 ? `~${hInt}h ${String(mInt).padStart(2, "0")}` : `~${Math.max(1, mInt)} min`;
}

const MAGAZINE_FREQUENCIES = [
  { value: "", label: "Aucune / Arrêtée" },
  { value: "weekly", label: "Hebdomadaire (7 j)" },
  { value: "biweekly", label: "Bimensuel (15 j)" },
  { value: "monthly", label: "Mensuel (1 mois)" },
  { value: "bimonthly", label: "Bimestriel (2 mois)" },
  { value: "quarterly", label: "Trimestriel (3 mois)" },
  { value: "semiannual", label: "Semestriel (6 mois)" },
  { value: "annual", label: "Annuel (1 an)" }
];

function isMonthlyGranularityFreq(freq) {
  return ["monthly", "bimonthly", "quarterly", "semiannual", "annual"].includes(freq);
}

function addMonthsToYm(ymOrIso, monthsToAdd) {
  const m = String(ymOrIso || "").match(/^(\d{4})-(\d{2})/);
  if (!m) return "";
  const dt = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1 + monthsToAdd, 1);
  return localMonthKey(dt);
}

function addPeriodToIsoDate(isoDate, freq) {
  const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const dt = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  if (freq === "weekly") dt.setDate(dt.getDate() + 7);
  else if (freq === "biweekly") dt.setDate(dt.getDate() + 15);
  else return "";
  return localDateKey(dt);
}

function formatShortFrenchDate(isoDate) {
  const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const mo = months[parseInt(m[2], 10) - 1] || m[2];
  return `${parseInt(m[3], 10)} ${mo} ${m[1]}`;
}

function getHighestRegularIssueNumber(book) {
  const issues = Array.isArray(book && book.magazine_issues) ? book.magazine_issues : [];
  let maxN = null;
  for (const iss of issues) {
    if (iss.is_hs) continue;
    const match = String(iss.number || "").match(/^\s*(\d+)/);
    if (!match) continue;
    const n = parseInt(match[1], 10);
    if (!isNaN(n) && (maxN === null || n > maxN)) maxN = n;
  }
  return maxN;
}

const magAnchorProbedIds = {};

async function fetchLatestMagazineAnchorClient(title) {
  const cleanT = String(title || "").trim();
  if (cleanT.length < 2) return null;
  const normBase = cleanT
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!normBase) return null;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 2600) : null;
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanT)}&country=fr&media=ebook&limit=50`;
    const resp = await fetch(url, { signal: controller ? controller.signal : undefined });
    if (!resp.ok) return null;
    const json = await resp.json();
    const results = Array.isArray(json && json.results) ? json.results : [];
    let best = null;
    let fallbackCover = "";
    for (const r of results) {
      const name = String(r.trackName || "").trim();
      const relIso = String(r.releaseDate || "").slice(0, 10);
      const rawArt = String(r.artworkUrl100 || "");
      const coverUrl = rawArt ? rawArt.replace(/100x100bb/i, "400x400bb") : "";
      if (!name) continue;
      const normName = name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      if (!normName.includes(normBase)) continue;
      if (!fallbackCover && coverUrl) fallbackCover = coverUrl;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(relIso)) continue;
      if (/\b(?:hors[- ]?s[ée]rie|hs|int[ée]grale|coffret|best\s*of|anthologie|sp[ée]cial\s+compilation)\b/i.test(name)) continue;
      // Extraire le numéro de fascicule (ex: "n° 117", "Tome 604", "- 604", "#117", "586")
      const explicitM = name.match(/(?:\bn[°o.]|\bnum[ée]ro|\btome|\bvol\.?|#)\s*(\d{1,4})\b/i);
      const dashM = name.match(/[-–—]\s*(\d{1,4})\b/);
      const tailM = name.match(/\b(\d{1,4})\s*$/);
      const rawNum = (explicitM && explicitM[1]) || (dashM && dashM[1]) || (tailM && tailM[1]) || "";
      if (!rawNum) continue;
      const num = parseInt(rawNum, 10);
      if (isNaN(num) || num <= 0 || (num >= 1950 && num <= 2035)) continue;
      if (!best || num > best.refNumber || (num === best.refNumber && relIso > best.refDateIso)) {
        best = { refNumber: num, refDateIso: relIso, refMonth: relIso.slice(0, 7), coverUrl: coverUrl || fallbackCover };
      }
    }
    if (best) {
      if (!best.coverUrl && fallbackCover) best.coverUrl = fallbackCover;
      return best;
    }
    return fallbackCover ? { refNumber: null, refDateIso: "", refMonth: "", coverUrl: fallbackCover } : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function addDaysToIso(isoDate, days) {
  const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const dt = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10) + days);
  return localDateKey(dt);
}

function getHighestValidRegularIssueNumber(book, maxAllowed) {
  const issues = Array.isArray(book && book.magazine_issues) ? book.magazine_issues : [];
  let maxN = null;
  for (const iss of issues) {
    if (iss.is_hs) continue;
    const match = String(iss.number || "").match(/^\s*(\d+)/);
    if (!match) continue;
    const n = parseInt(match[1], 10);
    if (!isNaN(n) && n <= maxAllowed && (maxN === null || n > maxN)) maxN = n;
  }
  return maxN;
}

function autoProbeMissingMagazineAnchors(booksList) {
  const list = Array.isArray(booksList) ? booksList : [];
  for (const b of list) {
    if (b.format !== "Magazine / Revue" || magAnchorProbedIds[b.id]) continue;
    const needsAnchor = Boolean(b.magazine_frequency && !b.magazine_ref_number);
    const needsCover = !String(b.cover_url || "").trim();
    if (!needsAnchor && !needsCover) continue;
    magAnchorProbedIds[b.id] = true;
    fetchLatestMagazineAnchorClient(b.title).then(async (anchor) => {
      if (!anchor) return;
      const target = state.books.find((x) => x.id === b.id);
      if (!target) return;
      const patch = {};
      if (target.magazine_frequency && !target.magazine_ref_number && anchor.refNumber) {
        const refVal = isMonthlyGranularityFreq(target.magazine_frequency || "") ? anchor.refMonth : anchor.refDateIso;
        target.magazine_ref_number = anchor.refNumber;
        target.magazine_last_release_date = refVal;
        patch.magazine_ref_number = anchor.refNumber;
        patch.magazine_last_release_date = refVal;
      }
      if (!String(target.cover_url || "").trim() && anchor.coverUrl) {
        target.cover_url = anchor.coverUrl;
        patch.cover_url = anchor.coverUrl;
      }
      if (Object.keys(patch).length === 0) return;
      await apiCall("update_book", { book_id: target.id, data: patch }).catch(() => {});
      if (state.activeTab === "library") renderLibraryView();
      if (state.bookModalId === target.id && state.bookModalTab === "issues") {
        window.openBookDetailModal(target.id, "issues");
      }
    });
  }
}

function computeMagazineReleaseStatus(book) {
  if (!book || book.format !== "Magazine / Revue" || !book.magazine_frequency) {
    return { active: false };
  }
  const freq = book.magazine_frequency;
  const userMaxNum = getHighestRegularIssueNumber(book);
  const refNum = book.magazine_ref_number ? Number(book.magazine_ref_number) : null;
  const rawRef = String(book.magazine_last_release_date || "").trim();

  const evaluateWithAnchor = (mode, currentEstNum, currentEstDate, nextEstDate, refDateStr, fmtFn) => {
    const maxPlausible = currentEstNum + 2;
    const suspectNumber = (userMaxNum !== null && userMaxNum > maxPlausible) ? userMaxNum : null;
    const validMaxNum = suspectNumber !== null ? getHighestValidRegularIssueNumber(book, maxPlausible) : userMaxNum;
    const isUpToDate = validMaxNum !== null && validMaxNum >= currentEstNum;
    const status = suspectNumber !== null && !isUpToDate ? "suspect" : (isUpToDate ? "up_to_date" : "due");
    return {
      active: true,
      mode,
      hasAnchor: true,
      status,
      freq,
      lastNumber: validMaxNum,
      suspectNumber,
      currentEstNum,
      currentEstLabel: fmtFn(currentEstDate),
      nextNumber: isUpToDate ? Math.max(validMaxNum, currentEstNum) + 1 : currentEstNum,
      lastDate: refDateStr,
      nextDate: isUpToDate ? nextEstDate : currentEstDate,
      lastLabel: fmtFn(refDateStr),
      nextLabel: fmtFn(isUpToDate ? nextEstDate : currentEstDate)
    };
  };

  if (isMonthlyGranularityFreq(freq)) {
    const refYm = /^\d{4}-\d{2}/.test(rawRef) ? rawRef.slice(0, 7) : "";
    if (!refYm) {
      return { active: true, mode: "month", status: "needs_date", freq, lastNumber: userMaxNum, nextNumber: userMaxNum !== null ? userMaxNum + 1 : null };
    }
    const step = { monthly: 1, bimonthly: 2, quarterly: 3, semiannual: 6, annual: 12 }[freq] || 1;
    const todayYm = localMonthKey(new Date());

    if (refNum && refNum > 0) {
      const [ry, rm] = refYm.split("-").map(Number);
      const [ty, tm] = todayYm.split("-").map(Number);
      const monthsElapsed = (ty - ry) * 12 + (tm - rm);
      const stepsElapsed = Math.max(0, Math.floor(monthsElapsed / step));
      const currentEstNum = refNum + stepsElapsed;
      const currentEstYm = addMonthsToYm(refYm, stepsElapsed * step);
      const nextEstYm = addMonthsToYm(refYm, (stepsElapsed + 1) * step);
      return evaluateWithAnchor("month", currentEstNum, currentEstYm, nextEstYm, refYm, formatFrenchMonthYear);
    }

    // Sans numéro de repère : ne pas afficher de faux "À jour" tant que le repère n'est pas vérifié
    if (!magAnchorProbedIds[book.id]) {
      return { active: true, mode: "month", status: "needs_date", freq, lastNumber: userMaxNum, nextNumber: userMaxNum !== null ? userMaxNum + 1 : null };
    }
    const nextYm = addMonthsToYm(refYm, step);
    const status = todayYm >= nextYm ? "due" : "up_to_date";
    return {
      active: true,
      mode: "month",
      hasAnchor: false,
      status,
      freq,
      lastNumber: userMaxNum,
      nextNumber: userMaxNum !== null ? userMaxNum + 1 : null,
      lastDate: refYm,
      nextDate: nextYm,
      lastLabel: formatFrenchMonthYear(refYm),
      nextLabel: formatFrenchMonthYear(nextYm)
    };
  }

  // Périodicités courtes (hebdomadaire / bimensuel) : calcul à la date
  const refDate = /^\d{4}-\d{2}-\d{2}$/.test(rawRef) ? rawRef : "";
  if (!refDate) {
    return { active: true, mode: "date", status: "needs_date", freq, lastNumber: userMaxNum, nextNumber: userMaxNum !== null ? userMaxNum + 1 : null };
  }
  const stepDays = freq === "weekly" ? 7 : 15;
  const todayIso = localDateKey(new Date());

  if (refNum && refNum > 0) {
    const [ry, rm, rd] = refDate.split("-").map(Number);
    const [ty, tm, td] = todayIso.split("-").map(Number);
    const daysElapsed = Math.floor((new Date(ty, tm - 1, td) - new Date(ry, rm - 1, rd)) / 86400000);
    const stepsElapsed = Math.max(0, Math.floor(daysElapsed / stepDays));
    const currentEstNum = refNum + stepsElapsed;
    const currentEstDate = addDaysToIso(refDate, stepsElapsed * stepDays);
    const nextEstDate = addDaysToIso(refDate, (stepsElapsed + 1) * stepDays);
    return evaluateWithAnchor("date", currentEstNum, currentEstDate, nextEstDate, refDate, formatShortFrenchDate);
  }

  if (!magAnchorProbedIds[book.id]) {
    return { active: true, mode: "date", status: "needs_date", freq, lastNumber: userMaxNum, nextNumber: userMaxNum !== null ? userMaxNum + 1 : null };
  }
  const nextDate = addPeriodToIsoDate(refDate, freq);
  if (!nextDate) return { active: false };
  const status = todayIso >= nextDate ? "due" : "up_to_date";
  return {
    active: true,
    mode: "date",
    hasAnchor: false,
    status,
    freq,
    lastNumber: userMaxNum,
    nextNumber: userMaxNum !== null ? userMaxNum + 1 : null,
    lastDate: refDate,
    nextDate,
    lastLabel: formatShortFrenchDate(refDate),
    nextLabel: formatShortFrenchDate(nextDate)
  };
}

function getGoalsConfig() {
  if (!state.goals || !state.goals.config) {
    const gentle = Boolean(state.goals && state.goals.gentle_defaults);
    state.goals = {
      annual_books: Number((state.goals && state.goals.annual_books) || (gentle ? 12 : 24)),
      daily_minutes: Number((state.goals && state.goals.daily_minutes) || 30),
      gentle_defaults: gentle,
      config: createDefaultGoalsConfig(
        Number((state.goals && state.goals.annual_books) || 24),
        Number((state.goals && state.goals.daily_minutes) || 30),
        gentle
      )
    };
  }
  return state.goals.config;
}

function getMondayOfDate(d) {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (copy.getDay() + 6) % 7; // 0 = Lundi
  copy.setDate(copy.getDate() - day);
  return copy;
}

/**
 * Série Flamme pour un minimum donné (minutes cumulées par jour ; 0 = une lecture suffit), sur tout l'historique.
 * @returns {{current:number, best:number, validToday:boolean, todayMinutes:number}}
 */
function flameStreak(minMinutes = 0) {
  const minutesByDay = new Map();
  for (const s of state.sessions) {
    const dk = localDateKey(s.start_time);
    if (dk) minutesByDay.set(dk, (minutesByDay.get(dk) || 0) + Number(s.duration_minutes || 0));
  }
  const valid = new Set([...minutesByDay].filter(([, m]) => minMinutes <= 0 || m >= minMinutes).map(([dk]) => dk));
  const today = new Date();
  const todayKey = localDateKey(today);
  const validToday = valid.has(todayKey);
  let current = 0;
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!validToday) cursor.setDate(cursor.getDate() - 1);
  while (valid.has(localDateKey(cursor))) {
    current++;
    cursor.setDate(cursor.getDate() - 1);
  }
  let best = current;
  let run = 0;
  let prev = null;
  for (const dk of [...valid].sort()) {
    const [y, m, d] = dk.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    run = prev && Math.round((date - prev) / 86400000) === 1 ? run + 1 : 1;
    if (run > best) best = run;
    prev = date;
  }
  return { current, best, validToday, todayMinutes: Math.round(minutesByDay.get(todayKey) || 0) };
}
window.flameStreak = flameStreak;

function computeReadingStreakAndGoals() {
  const cfg = getGoalsConfig();
  const activeDaySet = new Set();
  const today = new Date();
  const todayKey = localDateKey(today);
  const currentYear = today.getFullYear();

  // Toute session compte comme jour lu, y compris une lecture déclarée sans durée ni page (« Marque-page »)
  for (const s of state.sessions) {
    const dk = localDateKey(s.start_time);
    if (dk) activeDaySet.add(dk);
  }

  // 1. Série quotidienne (Flamme) : avec un minimum, seuls les jours qui l'atteignent comptent
  const flameMin = Number(cfg.flame_min_minutes || 0);
  const flame = flameStreak(flameMin);
  const readToday = flame.validToday;
  const currentStreak = flame.current;
  const bestStreak = flame.best;

  // 2. Streak Hebdomadaire bienveillant (semaines consécutives avec >= N jours lus)
  const weekCounts = {};
  for (const dk of activeDaySet) {
    const [y, m, day] = dk.split("-").map(Number);
    const mon = getMondayOfDate(new Date(y, m - 1, day));
    const wkKey = localDateKey(mon);
    weekCounts[wkKey] = (weekCounts[wkKey] || 0) + 1;
  }
  const thisMon = getMondayOfDate(today);
  const thisWeekKey = localDateKey(thisMon);
  const thisWeekDays = weekCounts[thisWeekKey] || 0;
  const weeklyTarget = Math.max(1, Math.min(7, Number(cfg.weekly_days_target || 4)));

  let weeklyStreak = 0;
  const wCursor = new Date(thisMon.getTime());
  if (thisWeekDays >= weeklyTarget) {
    weeklyStreak = 1;
  }
  wCursor.setDate(wCursor.getDate() - 7);
  while ((weekCounts[localDateKey(wCursor)] || 0) >= weeklyTarget) {
    weeklyStreak++;
    wCursor.setDate(wCursor.getDate() - 7);
  }

  let bestWeeklyStreak = weeklyStreak;
  const sortedWeeks = Object.keys(weekCounts).sort();
  let wRun = 0;
  let prevMon = null;
  for (const wk of sortedWeeks) {
    if ((weekCounts[wk] || 0) < weeklyTarget) {
      wRun = 0;
      prevMon = null;
      continue;
    }
    const [y, m, day] = wk.split("-").map(Number);
    const monDt = new Date(y, m - 1, day);
    if (prevMon && Math.round((monDt - prevMon) / 86400000) === 7) {
      wRun++;
    } else {
      wRun = 1;
    }
    if (wRun > bestWeeklyStreak) bestWeeklyStreak = wRun;
    prevMon = monDt;
  }

  return {
    streakMode: cfg.streak_mode || "daily",
    currentStreak,
    bestStreak,
    readToday,
    readAnyToday: activeDaySet.has(todayKey),
    flameMin,
    todayMinutes: flame.todayMinutes,
    weeklyTarget,
    thisWeekDays,
    weeklyStreak,
    bestWeeklyStreak,
    currentYear,
    config: cfg
  };
}

/**
 * Livres comptés dans l'objectif et les quêtes : tous les tomes de manga / BD, ou seulement les livres ordinaires
 * et les séries entières si le réglage « Les tomes comptent » est désactivé (Objectifs).
 */
function booksForGoal() {
  const all = expandBooksForStats(state.books);
  const cfg = state.goals && state.goals.config;
  return cfg && cfg.count_tomes === false ? all.filter((b) => !b.is_expanded_tome) : all;
}
window.booksForGoal = booksForGoal;

function evaluateGoalItem(item) {
  const today = new Date();
  const todayKey = localDateKey(today);
  const curYear = today.getFullYear();
  const curMonthPrefix = todayKey.slice(0, 7);
  const thisMon = getMondayOfDate(today);
  const thisSun = new Date(thisMon.getFullYear(), thisMon.getMonth(), thisMon.getDate() + 6, 23, 59, 59);

  const inPeriod = (dateStrOrIso) => {
    if (!dateStrOrIso) return false;
    const dk = localDateKey(dateStrOrIso);
    if (!dk) return false;
    if (item.period === "day") return dk === todayKey;
    if (item.period === "month") return dk.startsWith(curMonthPrefix);
    if (item.period === "year") return dk.startsWith(String(curYear));
    if (item.period === "week") {
      const [y, m, d] = dk.split("-").map(Number);
      const dt = new Date(y, m - 1, d, 12, 0, 0);
      return dt >= thisMon && dt <= thisSun;
    }
    return false;
  };

  let current = 0;
  if (item.metric === "books") {
    const fin = finishDateResolver();
    current = booksForGoal().filter((b) => b.status === "Terminé" && inPeriod(fin(b))).length;
  } else if (item.metric === "days") {
    // Jours de lecture : jours distincts avec au moins une lecture, chronométrée ou notée avec Marque-page
    current = new Set(state.sessions.filter((s) => inPeriod(s.start_time)).map((s) => localDateKey(s.start_time))).size;
  } else {
    for (const s of state.sessions) {
      if (!inPeriod(s.start_time)) continue;
      if (item.metric === "pages") current += Number(s.pages_read || 0);
      if (item.metric === "minutes") current += Number(s.duration_minutes || 0);
      if (item.metric === "hours") current += Number(s.duration_minutes || 0) / 60;
    }
  }

  const target = Math.max(1, Number(item.target || 1));
  const displayCur = item.metric === "hours" ? Math.round(current * 10) / 10 : Math.round(current);
  const pct = Math.min(100, Math.round((current / target) * 100));

  const unitLabelMap = { books: "livres", pages: "p.", minutes: "min", hours: "h", days: "j." };
  const periodLabelMap = { day: "aujourd'hui", week: "cette sem.", month: "ce mois", year: String(curYear) };
  const unit = unitLabelMap[item.metric] || "";
  const periodLbl = periodLabelMap[item.period] || "";

  // Pace Tracker (avance / retard) sur semaine, mois et année
  let paceText = "";
  let paceColor = "var(--muted)";
  if (current >= target) {
    paceText = "Objectif atteint";
    paceColor = "#34D399";
  } else if (item.period !== "day") {
    let dayIndex = 1;
    let totalDays = 1;
    if (item.period === "week") {
      dayIndex = ((today.getDay() + 6) % 7) + 1;
      totalDays = 7;
    } else if (item.period === "month") {
      dayIndex = today.getDate();
      totalDays = new Date(curYear, today.getMonth() + 1, 0).getDate();
    } else if (item.period === "year") {
      const startY = new Date(curYear, 0, 1);
      dayIndex = Math.floor((today - startY) / 86400000) + 1;
      totalDays = (curYear % 4 === 0 && (curYear % 100 !== 0 || curYear % 400 === 0)) ? 366 : 365;
    }
    const expected = (target * dayIndex) / totalDays;
    const delta = current - expected;

    const fmtDelta = item.metric === "hours" ? Math.abs(delta).toFixed(1) : Math.round(Math.abs(delta));
    // Formulation encourageante : projection au rythme actuel plutôt qu'un « retard »
    const projected = (current * totalDays) / Math.max(1, dayIndex);
    const fmtProj = item.metric === "hours" ? projected.toFixed(1) : Math.round(projected);
    if (delta >= Math.max(0.5, target * 0.03)) {
      paceText = `En avance de ${fmtDelta} ${unit}`;
      paceColor = "#34D399";
    } else if (delta <= -Math.max(0.5, target * 0.04)) {
      const remaining = item.metric === "hours" ? (target - current).toFixed(1) : Math.ceil(target - current);
      paceText = current > 0
        ? `À ce rythme : ~${fmtProj} ${unit} · encore ${remaining} pour l'objectif`
        : `Encore ${remaining} ${unit} pour l'objectif`;
      paceColor = "#CBD5E1";
    } else {
      paceText = "Dans le rythme";
      paceColor = "#38BDF8";
    }
  }

  return {
    current: displayCur,
    target,
    pct,
    unit,
    periodLbl,
    paceText,
    paceColor
  };
}
window.evaluateGoalItem = evaluateGoalItem;

function evaluateChallenge(ch) {
  const curYear = String(new Date().getFullYear());
  const fin = finishDateResolver();
  const yearBooks = expandBooksForStats(state.books).filter((b) => b.status === "Terminé" && fin(b).startsWith(curYear));

  let current = 0;
  let details = [];
  if (ch.type === "countries") {
    const set = new Set(yearBooks.map((b) => (b.author_country || "").trim()).filter(Boolean));
    current = set.size;
    details = Array.from(set).slice(0, 5);
  } else if (ch.type === "genres") {
    const set = new Set();
    yearBooks.forEach((b) => (b.genres || []).forEach((g) => { if (g.trim()) set.add(g.trim()); }));
    current = set.size;
    details = Array.from(set).slice(0, 5);
  } else if (ch.type === "subgenres") {
    const set = new Set();
    yearBooks.forEach((b) => (b.fantasy_subgenres || []).forEach((s) => { if (s.trim()) set.add(s.trim()); }));
    current = set.size;
    details = Array.from(set).slice(0, 5);
  } else if (ch.type === "pal_finished") {
    current = yearBooks.filter((b) => Boolean(b.pal_month)).length;
  }

  const target = Math.max(1, Number(ch.target || 1));
  const pct = Math.min(100, Math.round((current / target) * 100));
  return { current, target, pct, details };
}

function computeCostPerHour(books, sessions) {
  const minsByBook = {};
  for (const s of sessions) {
    const bid = Number(s.book_id);
    minsByBook[bid] = (minsByBook[bid] || 0) + Number(s.duration_minutes || 0);
  }

  let totalCost = 0;
  let totalHours = 0;
  let trackedCount = 0;
  let bestDeal = null;

  for (const b of books) {
    const price = Number(b.price || 0);
    const mins = minsByBook[Number(b.id)] || 0;
    if (price > 0 && mins >= 5) {
      const hrs = mins / 60;
      const cph = price / hrs;
      totalCost += price;
      totalHours += hrs;
      trackedCount++;
      if (!bestDeal || cph < bestDeal.costPerHour) {
        bestDeal = { title: b.title, costPerHour: cph, hours: hrs, price };
      }
    }
  }

  return {
    avgCostPerHour: totalHours > 0 ? totalCost / totalHours : null,
    totalHours,
    trackedCount,
    bestDeal
  };
}

/**
 * Objectifs montrés sur l'écran Lecture (2 au plus) : les objectifs actifs épinglés. Un ancien réglage sans aucune
 * épingle (`pinned` jamais défini) garde son repli sur les deux premiers. Les objectifs de temps (minutes, heures)
 * attendent une première session chronométrée : pas de « 0/30 min » pour qui lit sans chrono.
 */
function readingBannerGoals(cfg, timed = hasTimedHistory()) {
  const items = (cfg && cfg.items) || [];
  const enabled = items.filter((it) => it && it.enabled);
  const pinDefined = items.some((it) => it && typeof it.pinned === "boolean");
  return (pinDefined ? enabled.filter((it) => it.pinned) : enabled)
    .filter((it) => timed || !["minutes", "hours"].includes(it.metric))
    .slice(0, 2);
}
window.readingBannerGoals = readingBannerGoals;

function renderStreakGoalsBannerHtml(expanded = false) {
  const sg = computeReadingStreakAndGoals();
  const cfg = sg.config;
  const enabledItems = (cfg.items || []).filter((it) => it.enabled);
  const shownItems = expanded ? enabledItems : readingBannerGoals(cfg);
  if (!expanded) return compactBannerHtml(sg, shownItems);

  const isWeekly = sg.streakMode === "weekly";

  // Objectifs : version discrète (une ligne chacun, barre fine)
  const goalsGridHtml = shownItems.length > 0
    ? `<div class="rb-goals">
        ${shownItems.map((it) => {
          const ev = evaluateGoalItem(it);
          return `
            <div class="rb-goal">
              <div class="rb-goal-top"><span>${escapeHtml(it.label || `${ev.unit} (${ev.periodLbl})`)}</span><b style="color:${ev.pct >= 100 ? "#34D399" : "var(--text)"};">${ev.current}/${ev.target}</b></div>
              <div class="progress-track rb-goal-bar"><div class="progress-fill ${ev.pct >= 100 ? "is-done" : ""}" style="width:${ev.pct}%;"></div></div>
              ${expanded && ev.paceText ? `<div style="font-size:0.72rem;color:${ev.paceColor};margin-top:3px;font-weight:600;">${ev.paceText}</div>` : ""}
            </div>`;
        }).join("")}
      </div>`
    : "";

  let challengesHtml = "";
  if (expanded) {
    const activeCh = (cfg.challenges || []).filter((c) => c.enabled);
    if (activeCh.length > 0) {
      challengesHtml = `
        <div class="rb-goals" style="margin-top:8px;">
          ${activeCh.map((ch) => {
            const ev = evaluateChallenge(ch);
            return `
              <div class="rb-goal">
                <div class="rb-goal-top"><span>${escapeHtml(plainLabel(ch.label))}</span><b>${ev.current}/${ev.target}</b></div>
                <div class="progress-track rb-goal-bar"><div class="progress-fill rb-challenge ${ev.pct >= 100 ? "is-done" : ""}" style="width:${ev.pct}%;"></div></div>
              </div>`;
          }).join("")}
        </div>`;
    }
  }

  // Couche « jeu » : la série est la vedette, le niveau un petit anneau, quêtes et succès une ligne de liens
  const g = gamingSnapshot();
  const lv = g.level;
  const unlockedCount = g.achievements.filter((a) => a.unlocked).length;
  const streakVal = isWeekly ? sg.weeklyStreak : sg.currentStreak;
  const unit = isWeekly ? (streakVal > 1 ? "semaines" : "semaine") : (streakVal > 1 ? "jours" : "jour");
  // Cosy s'allume dès le premier jour lu de la semaine (la série compte des semaines entières)
  const lit = streakVal > 0 || (isWeekly && sg.thisWeekDays > 0);
  const anim = lit ? (isWeekly ? "cosy-glow" : "flame-flicker") : "";
  const status = isWeekly
    ? `Cette semaine ${sg.thisWeekDays}/${sg.weeklyTarget} j. · record ${sg.bestWeeklyStreak} sem.`
    : `${sg.readToday ? "Entretenue aujourd'hui" : "Pas encore lu aujourd'hui"} · record ${sg.bestStreak} j.`;
  const nextTier = g.tier.next ? `encore ${g.tier.remaining} pour « ${g.tier.next.name} »` : "palier maximal";
  const ringR = 19, ringC = 2 * Math.PI * ringR;

  return `
    <div class="card rb ${isWeekly ? "rb-cosy" : "rb-flame"} ${lit ? "" : "rb-off"}">
      <div class="rb-hero">
        <button type="button" class="rb-streak" onclick="window.openGoalsModal('goals')" aria-label="Série de ${streakVal} ${unit}, palier ${escapeHtml(g.tier.name)}">
          <span class="rb-emoji ${anim}" aria-hidden="true">${g.tier.emoji}</span>
          <span class="rb-streak-text">
            <span class="rb-streak-line"><b class="rb-num">${streakVal}</b> <span class="rb-unit">${unit}</span> <span class="rb-tier">${escapeHtml(g.tier.name)}</span></span>
            <span class="rb-sub">${status}</span>
            <span class="rb-sub rb-next">${nextTier}</span>
          </span>
        </button>
        <button type="button" class="rb-level" onclick="window.openGoalsModal('goals')" title="Niveau ${lv.level} · ${escapeHtml(lv.title)} · ${lv.into}/${lv.needed} XP" aria-label="Niveau ${lv.level}">
          <svg viewBox="0 0 46 46" width="46" height="46" aria-hidden="true">
            <circle cx="23" cy="23" r="${ringR}" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="4"/>
            <circle cx="23" cy="23" r="${ringR}" fill="none" stroke="#FBBF24" stroke-width="4" stroke-linecap="round"
              stroke-dasharray="${(ringC * lv.pct / 100).toFixed(1)} ${ringC.toFixed(1)}" transform="rotate(-90 23 23)"/>
          </svg>
          <span class="rb-level-num"><small>niv</small>${lv.level}</span>
        </button>
      </div>
      ${goalsGridHtml}
      ${challengesHtml}
      <div class="rb-links">
        <button type="button" onclick="window.openGoalsModal('challenges')">🎯 Quêtes ${g.quests.done}/${g.quests.quests.length}</button>
        <button type="button" onclick="window.openGoalsModal('achievements')">🏅 ${unlockedCount}/${g.achievements.length} succès</button>
        <button type="button" onclick="window.openGoalsModal('goals')">${icon("target", { size: 14 })} Objectifs</button>
      </div>
    </div>
  `;
}

/**
 * Bandeau de l'écran Lecture : la série sur une ligne (pastilles de la semaine en Cosy), puis 1 ou 2 objectifs.
 * Aucun bandeau si l'écran zen est choisi (« show_on_reading » faux). Niveau, quêtes et succès restent dans Stats.
 */
function compactBannerHtml(sg, goals) {
  if (sg.config.show_on_reading === false) return "";
  const isWeekly = sg.streakMode === "weekly";
  const val = isWeekly ? sg.weeklyStreak : sg.currentStreak;
  const tier = window.STATOME_GAMING.streakTier(isWeekly ? "weekly" : "daily", val);
  // Cosy s'allume dès le premier jour lu de la semaine ; à 0 semaine et 0 jour, une veilleuse (jamais un fond gris)
  const lit = val > 0 || (isWeekly && sg.thisWeekDays > 0);
  const anim = lit ? (isWeekly ? "cosy-glow" : "flame-flicker") : "";
  const weekText = `Cette semaine : ${sg.thisWeekDays} / ${sg.weeklyTarget} jours lus`;
  const dots = Array.from({ length: sg.weeklyTarget }, (_, i) => `<i class="${i < sg.thisWeekDays ? "on" : ""}"></i>`).join("");
  const label = isWeekly
    ? `Série de ${val} semaine${val > 1 ? "s" : ""} (${tier.name}). ${weekText}. Ouvrir les objectifs`
    : `Série de ${val} jour${val > 1 ? "s" : ""} (${tier.name}), ${sg.flameMin > 0
      ? (sg.readToday ? "flamme entretenue aujourd'hui" : `aujourd'hui ${sg.todayMinutes} sur ${sg.flameMin} minutes`)
      : (sg.readToday ? "lu aujourd'hui" : "pas encore lu aujourd'hui")}. Ouvrir les objectifs`;
  return `
    <div class="card rb rb-compact ${isWeekly ? "rb-cosy" : "rb-flame"} ${lit ? "" : "rb-off"}">
      <button type="button" class="rb-row" onclick="window.openGoalsModal('goals')" aria-label="${escapeHtml(label)}">
        <span class="rb-emoji-s ${anim}" aria-hidden="true">${tier.emoji}</span>
        <span class="rb-main"><b>${val}</b> ${isWeekly ? "sem." : "j."}</span>
        <span class="rb-tier">${escapeHtml(tier.name)}</span>
        ${isWeekly
          ? `<span class="rb-dots" title="${escapeHtml(weekText)}" aria-hidden="true">${dots}</span>`
          : `<span class="rb-state">${sg.flameMin > 0
            ? (sg.readToday ? "Entretenue" : `${sg.todayMinutes}/${sg.flameMin} min`)
            : (sg.readToday ? "Lu aujourd'hui" : "Pas encore lu")}</span>`}
        <span class="rb-more">Objectifs ›</span>
      </button>
      ${goals.length > 0 ? `
        <div class="rb-goals">
          ${goals.map((it) => {
            const ev = evaluateGoalItem(it);
            return `
              <div class="rb-goal">
                <div class="rb-goal-top"><span>${escapeHtml(plainLabel(it.label) || `${ev.unit} (${ev.periodLbl})`)}</span><b style="color:${ev.pct >= 100 ? "#34D399" : "var(--text)"};">${ev.current}/${ev.target}</b></div>
                <div class="progress-track rb-goal-bar"><div class="progress-fill ${ev.pct >= 100 ? "is-done" : ""}" style="width:${ev.pct}%;"></div></div>
              </div>`;
          }).join("")}
        </div>` : ""}
    </div>
  `;
}

let goalsModalTab = "goals";

// ==========================================
// COUCHE « JEU » : niveau, séries Flamme / Cosy, succès (calculs dans shared/gaming.js)
// ==========================================
function gamingSnapshot() {
  const G = window.STATOME_GAMING;
  const sg = computeReadingStreakAndGoals();
  const books = expandBooksForStats(state.books);
  const sessions = state.sessions || [];
  const days = new Set(sessions.map((x) => localDateKey(x.start_time)).filter(Boolean));
  const minutes = sessions.reduce((a, x) => a + Number(x.duration_minutes || 0), 0);
  const finished = books.filter((b) => b.status === "Terminé");
  const level = G.levelFromStats({
    minutes,
    activeDays: days.size,
    finishedBooks: finished.length,
    ratedBooks: finished.filter((b) => Number(b.rating_global) > 0).length,
    questXp: G.questXpTotal({ books, sessions })
  });
  const achievements = G.achievements({
    books, sessions, bestStreak: sg.bestStreak, bestWeeklyStreak: sg.bestWeeklyStreak,
    speedPph: computeSpeeds().globalFocusSpeed, notesCount: (state.notes || []).length
  });
  const isWeekly = sg.streakMode === "weekly";
  const tier = G.streakTier(isWeekly ? "weekly" : "daily", isWeekly ? sg.weeklyStreak : sg.currentStreak);
  const quests = G.monthlyQuests({ books: booksForGoal(), sessions });
  return { sg, level, achievements, tier, isWeekly, quests };
}
window.gamingSnapshot = gamingSnapshot;

const GAME_SEEN_KEY = "statome_game_seen_v1";

/** Petites célébrations : nouveau niveau, nouveau succès. La toute première fois, on mémorise sans rien annoncer. */
function checkGameProgress() {
  let seen = null;
  try { seen = JSON.parse(localStorage.getItem(GAME_SEEN_KEY) || "null"); } catch {}
  const snap = gamingSnapshot();
  const unlockedIds = snap.achievements.filter((a) => a.unlocked).map((a) => a.id);
  if (seen && Array.isArray(seen.badges)) {
    if (snap.level.level > Number(seen.level || 1)) {
      toast(`Niveau ${snap.level.level} atteint : ${snap.level.title} !`, "success", 5500);
    }
    snap.achievements
      .filter((a) => a.unlocked && !seen.badges.includes(a.id))
      .slice(0, 2)
      .forEach((a) => toast(`Succès débloqué : ${a.emoji} ${a.name}`, "success", 5500));
  }
  try { localStorage.setItem(GAME_SEEN_KEY, JSON.stringify({ badges: unlockedIds, level: snap.level.level })); } catch {}
}
window.checkGameProgress = checkGameProgress;

/** Retire l'emoji décoratif en tête d'un libellé enregistré (« 🌍 Tour du monde » → « Tour du monde »). */
function plainLabel(label) {
  return String(label || "").replace(/^[\p{Extended_Pictographic}️‍\s]+/u, "").trim();
}

window.openGoalsModal = function (tab = "goals") {
  goalsModalTab = tab;
  const cfg = getGoalsConfig();
  const isWeekly = cfg.streak_mode === "weekly";
  const flameMin = Number(cfg.flame_min_minutes || 0);
  const G = window.STATOME_GAMING;
  const g = gamingSnapshot();
  const unlockedCount = g.achievements.filter((x) => x.unlocked).length;

  const pinDefined = cfg.items.some((it) => it && typeof it.pinned === "boolean");
  const timed = hasTimedHistory();
  const goalRow = (it, idx) => {
    const ev = evaluateGoalItem(it);
    const custom = String(it.id || "").startsWith("g_custom_");
    // Où l'objectif apparaît : sur Lecture, seulement dans Stats, ou après une première session chronométrée
    const where = pinDefined && !it.pinned
      ? `Dans Stats uniquement · <button type="button" class="link-btn" onclick="window.toggleGoalItem(${idx}, 'pinned', true)">Afficher sur Lecture</button>`
      : (["minutes", "hours"].includes(it.metric) && !timed ? "Sur Lecture dès ta première session chronométrée" : "Sur l'écran Lecture");
    return `
      <div class="goal-row">
        <div class="goal-row-top">
          <div class="goal-row-title">${escapeHtml(plainLabel(it.label))}</div>
          ${custom
            ? `<button type="button" class="link-btn danger" onclick="window.deleteGoalItem(${idx})">Supprimer</button>`
            : `<button type="button" class="link-btn" onclick="window.removeGoalItem(${idx})">Retirer</button>`}
        </div>
        <div class="goal-row-progress">
          <div class="progress-track"><div class="progress-fill" style="width:${ev.pct}%;${ev.pct >= 100 ? "background:#10B981;" : ""}"></div></div>
          <div class="goal-row-figures">
            <b>${ev.current}</b> /
            <input class="goal-target" type="number" min="1" max="100000" value="${it.target}" aria-label="Cible : ${escapeHtml(plainLabel(it.label))}" onchange="window.updateGoalItemTarget(${idx}, this.value)" />
            <span>${escapeHtml(ev.unit)}</span>
          </div>
        </div>
        <div class="goal-row-meta">
          <span>${escapeHtml(ev.periodLbl)}${ev.paceText ? ` · <span style="color:${ev.paceColor};">${ev.paceText}</span>` : ""}</span>
        </div>
        <div class="goal-row-where">${where}</div>
      </div>
    `;
  };
  const activeRows = cfg.items.map((it, idx) => (it && it.enabled ? goalRow(it, idx) : "")).join("");
  const isActive = (p) => cfg.items.some((x) => x.enabled && x.metric === p.metric && x.period === p.period);
  const presetBtn = (p) => `<button type="button" class="goal-preset" onclick="window.addGoalPreset('${p.metric}', '${p.period}')">${icon("plus", { size: 14 })} ${escapeHtml(p.label)}</button>`;
  const softPresets = GOAL_PRESETS.filter((p) => !p.chrono && !isActive(p));
  // Objectifs retirés sans proposition équivalente (objectifs personnalisés) : réactivables, jamais perdus
  const dormant = cfg.items.map((it, idx) => ({ it, idx }))
    .filter(({ it }) => it && !it.enabled && !GOAL_PRESETS.some((p) => p.metric === it.metric && p.period === it.period));
  // En Flamme avec un minimum, « minutes par jour » ferait doublon avec la série
  const chronoPresets = GOAL_PRESETS.filter((p) => p.chrono && !isActive(p) && !(!isWeekly && flameMin > 0 && p.metric === "minutes" && p.period === "day"));
  const weekDays = Math.max(1, Math.min(7, Number(cfg.weekly_days_target || 4)));
  const sgv = g.sg;
  const streakNow = isWeekly ? sgv.weeklyStreak : sgv.currentStreak;
  const playerCardHtml = `
    <div class="player-card">
      <div class="player-level"><b>${g.level.level}</b><span>NIV.</span></div>
      <div class="player-info">
        <div class="player-title">${escapeHtml(g.level.title)}</div>
        <div class="progress-track" style="height:9px;"><div class="progress-fill" style="width:${g.level.pct}%;"></div></div>
        <div class="player-xp">${g.level.into} / ${g.level.needed} XP${g.level.nextTitle !== g.level.title ? ` · prochain titre : ${escapeHtml(g.level.nextTitle)}` : ""}</div>
      </div>
    </div>`;

  const goalsTabHtml = `
    <div class="goal-section">
      <div class="goal-section-title">Ma série de lecture</div>
      <div class="mode-cards">
        ${["weekly", "daily"].map((m) => {
          const ml = G.MODE_LABELS[m];
          const on = (m === "weekly") === isWeekly;
          return `
            <button type="button" class="mode-card mode-${m} ${on ? "on" : ""}" aria-pressed="${on}" onclick="window.setGoalsStreakMode('${m}')">
              <span class="mode-card-emoji" aria-hidden="true">${ml.emoji}</span>
              <span class="mode-card-name">${ml.name}</span>
              <span class="mode-card-tag">${ml.tagline}</span>
            </button>`;
        }).join("")}
      </div>
      ${isWeekly ? `
        <div class="goal-help" style="margin-bottom:6px;">Jours de lecture par semaine pour la valider :</div>
        <div class="goal-days-pills" role="group" aria-label="Jours de lecture par semaine">
          ${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" class="pill ${n === weekDays ? "active" : ""}" aria-pressed="${n === weekDays}" onclick="window.updateWeeklyDaysTarget(${n}, true)">${n}</button>`).join("")}
        </div>
        <div class="goal-status">Cette semaine : <b>${sgv.thisWeekDays}</b> / ${sgv.weeklyTarget} jours lus · série de ${streakNow} semaine${streakNow > 1 ? "s" : ""}</div>
      ` : `
        <div class="goal-help" style="margin-bottom:6px;">Pour entretenir la flamme chaque jour :</div>
        <div class="goal-days-pills goal-flame-pills" role="group" aria-label="Minimum de lecture par jour">
          ${FLAME_MINIMUMS.map((n) => `<button type="button" class="pill ${n === flameMin ? "active" : ""}" aria-pressed="${n === flameMin}" onclick="window.setFlameMinimum(${n})">${n === 0 ? "Une lecture suffit" : (n === 60 ? "1 h" : `${n} min`)}</button>`).join("")}
        </div>
        ${flameMin > 0 ? `<div class="goal-help" style="margin-top:6px;">Seules les lectures avec une durée comptent : le chrono, ou Marque-page avec une durée.</div>` : ""}
        <div class="goal-status"><b>${streakNow}</b> jour${streakNow > 1 ? "s" : ""} de suite · ${flameMin > 0
          ? (sgv.readToday ? "flamme entretenue aujourd'hui" : `aujourd'hui : ${sgv.todayMinutes} / ${flameMin} min`)
          : (sgv.readToday ? "lu aujourd'hui" : "pas encore lu aujourd'hui")}</div>
      `}
    </div>

    <div class="goal-section">
      <div class="goal-section-title">Mes objectifs</div>
      ${activeRows || `<div class="goal-empty">Aucun objectif actif. Tu lis librement, à ton rythme.</div>`}
    </div>

    <details class="add-volume-box goal-add-box">
      <summary>Ajouter un objectif</summary>
      ${softPresets.length > 0 ? `<div class="goal-presets">${softPresets.map(presetBtn).join("")}</div>` : ""}
      ${chronoPresets.length > 0 ? `
        <div class="goal-presets-title">Avec le chrono</div>
        <div class="goal-presets">${chronoPresets.map(presetBtn).join("")}</div>` : ""}
      ${dormant.length > 0 ? `
        <div class="goal-presets-title">Tes objectifs retirés</div>
        <div class="goal-presets">${dormant.map(({ it, idx }) => `<button type="button" class="goal-preset" onclick="window.reactivateGoalItem(${idx})">${icon("refresh", { size: 14 })} ${escapeHtml(plainLabel(it.label) || `${it.metric} / ${it.period}`)} · ${Number(it.target)}</button>`).join("")}</div>` : ""}
      <details class="goal-custom">
        <summary>Personnalisé</summary>
        <div class="goal-add">
          <select id="new-goal-metric" aria-label="Mesure">
            <option value="books">Livres</option>
            <option value="days">Jours de lecture</option>
            <option value="pages">Pages</option>
            <option value="minutes">Minutes</option>
            <option value="hours">Heures</option>
          </select>
          <select id="new-goal-period" aria-label="Période">
            <option value="day">par jour</option>
            <option value="week">par semaine</option>
            <option value="month">par mois</option>
            <option value="year">par an</option>
          </select>
          <input type="number" id="new-goal-target" min="1" value="150" aria-label="Cible" />
        </div>
        <button class="btn btn-primary" style="width:100%;margin-top:8px;" onclick="window.addCustomGoalItem()">${icon("plus", { size: 16 })} Ajouter</button>
      </details>
    </details>

    <details class="add-volume-box goal-prefs">
      <summary>Préférences</summary>
      <div class="goal-row">
        <div class="goal-row-top">
          <div class="goal-row-title">Afficher la série et les objectifs sur l'écran Lecture</div>
          <label class="switch" title="Afficher sur l'écran Lecture">
            <input type="checkbox" ${cfg.show_on_reading !== false ? "checked" : ""} aria-label="Afficher la série et les objectifs sur l'écran Lecture" onchange="window.setShowOnReading(this.checked)" />
            <span class="switch-track"></span>
          </label>
        </div>
        <div class="goal-row-meta"><span>${cfg.show_on_reading !== false ? "Une ligne discrète en haut de l'écran Lecture." : "Écran Lecture épuré : un lien « Objectifs & série » sous tes actions."}</span></div>
      </div>
      <div class="goal-row">
        <div class="goal-row-top">
          <div class="goal-row-title">Les tomes de manga / BD comptent dans l'objectif de livres</div>
          <label class="switch" title="Compter chaque tome">
            <input type="checkbox" ${cfg.count_tomes !== false ? "checked" : ""} aria-label="Les tomes de manga et BD comptent dans l'objectif de livres" onchange="window.setCountTomes(this.checked)" />
            <span class="switch-track"></span>
          </label>
        </div>
        <div class="goal-row-meta"><span>${cfg.count_tomes !== false ? "Chaque tome terminé compte pour un livre (et pour les quêtes)." : "Seules les séries entières comptent : les tomes ne remplissent plus l'objectif."}</span></div>
      </div>
    </details>
  `;

  const mq = g.quests;
  const questsHtml = `
    <div class="quest-head">
      <div>
        <div class="goal-section-title" style="margin:0;">Quêtes du mois</div>
        <div class="goal-help" style="margin:2px 0 0;">${mq.done === mq.quests.length ? "Toutes accomplies, bravo !" : `${mq.done}/${mq.quests.length} accomplies · encore ${mq.daysLeft} jour${mq.daysLeft > 1 ? "s" : ""}`}</div>
      </div>
      ${mq.xp > 0 ? `<span class="quest-xp-total">+${mq.xp} XP</span>` : ""}
    </div>
    <div class="quest-list">
      ${mq.quests.map((q) => `
        <div class="quest ${q.done ? "done" : ""}">
          <div class="quest-emoji" aria-hidden="true">${q.done ? "✅" : q.emoji}</div>
          <div class="quest-body">
            <div class="quest-name">${escapeHtml(q.name)}<span class="quest-xp">+${q.xp} XP</span></div>
            <div class="quest-desc">${escapeHtml(q.desc)}</div>
            <div class="progress-track"><div class="progress-fill" style="width:${q.pct}%;background:${q.done ? "#10B981" : "#F59E0B"};"></div></div>
          </div>
        </div>`).join("")}
    </div>
    <div class="goal-section-title" style="margin-top:16px;">Défis de l'année</div>`;

  const challengesTabHtml = `
    ${questsHtml}
    <div class="goal-help" style="margin-bottom:10px;">Des défis thématiques qui se mettent à jour tout seuls avec tes lectures terminées de l'année.</div>
    ${(cfg.challenges || []).map((ch, idx) => {
      const ev = evaluateChallenge(ch);
      return `
        <div class="goal-row ${ch.enabled ? "" : "off"}">
          <div class="goal-row-top">
            <div class="goal-row-title">${escapeHtml(plainLabel(ch.label))}</div>
            <label class="switch" title="Activer ce défi">
              <input type="checkbox" ${ch.enabled ? "checked" : ""} aria-label="Activer le défi ${escapeHtml(plainLabel(ch.label))}" onchange="window.toggleChallengeItem(${idx}, this.checked)" />
              <span class="switch-track"></span>
            </label>
          </div>
          <div class="goal-row-progress">
            <div class="progress-track"><div class="progress-fill" style="width:${ev.pct}%;background:${ev.pct >= 100 ? "#10B981" : "#E879F9"};"></div></div>
            <div class="goal-row-figures">
              <b>${ev.current}</b> /
              <input class="goal-target" type="number" min="1" max="200" value="${ch.target}" aria-label="Cible" onchange="window.updateChallengeTarget(${idx}, this.value)" />
            </div>
          </div>
          ${ev.details.length > 0 ? `<div class="goal-row-meta"><span>${escapeHtml(ev.details.join(" · "))}</span></div>` : ""}
        </div>
      `;
    }).join("")}
  `;

  const achievementsTabHtml = `
    ${playerCardHtml}
    <div class="goal-help" style="margin-bottom:10px;"><b>${unlockedCount}</b> succès débloqués sur ${g.achievements.length}. Ils se débloquent tout seuls en lisant.</div>
    <div class="badge-grid">
      ${[...g.achievements].sort((x, y) => Number(y.unlocked) - Number(x.unlocked)).map((a) => `
        <div class="badge ${a.unlocked ? "on" : ""}" title="${escapeHtml(a.desc)}">
          <div class="badge-emoji" aria-hidden="true">${a.emoji}</div>
          <div class="badge-name">${escapeHtml(a.name)}</div>
          <div class="badge-desc">${escapeHtml(a.desc)}</div>
          ${a.unlocked
            ? `<div class="badge-state">Débloqué</div>`
            : `<div class="badge-bar"><i style="width:${Math.round((a.value / a.target) * 100)}%"></i></div><div class="badge-state">${a.value} / ${a.target}</div>`}
        </div>`).join("")}
    </div>
  `;

  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Objectifs</h3>
      <button class="btn btn-icon" onclick="window.closeModal()" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div class="tabs-grid tabs-3" style="margin:12px 0;" role="tablist">
      <button type="button" role="tab" aria-selected="${goalsModalTab === "goals"}" class="pill ${goalsModalTab === "goals" ? "active" : ""}" onclick="window.openGoalsModal('goals')">Objectifs</button>
      <button type="button" role="tab" aria-selected="${goalsModalTab === "achievements"}" class="pill ${goalsModalTab === "achievements" ? "active" : ""}" onclick="window.openGoalsModal('achievements')">Succès</button>
      <button type="button" role="tab" aria-selected="${goalsModalTab === "challenges"}" class="pill ${goalsModalTab === "challenges" ? "active" : ""}" onclick="window.openGoalsModal('challenges')">Défis${g.quests.done > 0 ? ` (${g.quests.done}/${g.quests.quests.length})` : ""}</button>
    </div>
    ${goalsModalTab === "goals" ? goalsTabHtml : (goalsModalTab === "achievements" ? achievementsTabHtml : challengesTabHtml)}
    <button class="btn btn-primary" style="width:100%;margin-top:14px;padding:13px;" onclick="window.saveGoalsConfigToServer(true)">Terminé</button>
  `);
};

window.setCountTomes = function (checked) {
  const cfg = getGoalsConfig();
  cfg.count_tomes = Boolean(checked);
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

window.setGoalsStreakMode = function (mode) {
  const cfg = getGoalsConfig();
  cfg.streak_mode = mode === "weekly" ? "weekly" : "daily";
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

window.updateWeeklyDaysTarget = function (val, reopen = false) {
  const cfg = getGoalsConfig();
  cfg.weekly_days_target = Math.max(1, Math.min(7, Number(val || 4)));
  window.saveGoalsConfigToServer(false);
  if (reopen) window.openGoalsModal("goals");
};

/**
 * Minimum de la Flamme. La série est recalculée sur tout l'historique : si elle raccourcit, on prévient avant.
 * Un objectif « minutes par jour » actif ferait doublon : il est retiré (gardé, réactivable).
 */
window.setFlameMinimum = async function (minutes) {
  const cfg = getGoalsConfig();
  const next = FLAME_MINIMUMS.includes(Number(minutes)) ? Number(minutes) : 0;
  const before = flameStreak(Number(cfg.flame_min_minutes || 0)).current;
  const after = flameStreak(next).current;
  if (after < before) {
    const ok = await confirmDialog(
      `Ta série passerait de ${before} à ${after} jour${after > 1 ? "s" : ""} : les jours où tu as lu moins de ${next} minutes (ou sans durée) ne comptent plus.`,
      { title: "Changer le minimum de la flamme ?", confirmLabel: "Appliquer" }
    );
    if (!ok) return window.openGoalsModal("goals");
  }
  cfg.flame_min_minutes = next;
  if (next > 0) {
    for (const it of cfg.items) if (it.metric === "minutes" && it.period === "day") Object.assign(it, { enabled: false, pinned: false });
  }
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

/** Réactive un objectif retiré tel qu'il était (cible gardée), épinglé s'il reste de la place sur Lecture. */
window.reactivateGoalItem = function (idx) {
  const cfg = getGoalsConfig();
  const it = cfg.items[idx];
  if (!it) return;
  const room = cfg.items.filter((x) => x.enabled && x.pinned).length < 2;
  Object.assign(it, { enabled: true, pinned: room });
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

/** « Retirer » : l'objectif quitte la liste et l'écran Lecture, sans être effacé (un preset le réactive tel quel). */
window.removeGoalItem = function (idx) {
  const cfg = getGoalsConfig();
  if (cfg.items[idx]) Object.assign(cfg.items[idx], { enabled: false, pinned: false });
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

/** Préférence « écran Lecture » : bandeau compact (vrai) ou écran zen sans série ni objectifs (faux). */
window.setShowOnReading = function (checked) {
  const cfg = getGoalsConfig();
  cfg.show_on_reading = Boolean(checked);
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

window.toggleGoalItem = function (idx, field, val) {
  const cfg = getGoalsConfig();
  if (cfg.items[idx]) cfg.items[idx][field] = Boolean(val);
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

window.updateGoalItemTarget = function (idx, val) {
  const cfg = getGoalsConfig();
  if (cfg.items[idx]) cfg.items[idx].target = Math.max(1, Number(val || 1));
  window.saveGoalsConfigToServer(false);
};

window.deleteGoalItem = function (idx) {
  const cfg = getGoalsConfig();
  cfg.items.splice(idx, 1);
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

window.addCustomGoalItem = function () {
  const cfg = getGoalsConfig();
  const metric = document.getElementById("new-goal-metric").value;
  const period = document.getElementById("new-goal-period").value;
  const target = Math.max(1, Number(document.getElementById("new-goal-target").value || 10));
  const mNames = { books: "Livres", pages: "Pages", minutes: "Minutes", hours: "Heures", days: "Jours de lecture" };
  const pNames = { day: "par jour", week: "par semaine", month: "par mois", year: "cette année" };
  cfg.items.push({
    id: `g_custom_${Date.now()}`,
    enabled: true,
    pinned: cfg.items.filter((x) => x.pinned).length < 2,
    metric,
    period,
    target,
    label: `${mNames[metric] || metric} ${pNames[period] || ""}`.trim()
  });
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

/**
 * Objectifs proposés en un appui : d'abord les plus doux, puis ceux qui supposent le chrono.
 * Pas de « jours par semaine » : c'est déjà la série Cosy.
 */
const GOAL_PRESETS = [
  { metric: "books", period: "year", target: 12, label: "Livres cette année" },
  { metric: "books", period: "month", target: 2, label: "Livres ce mois-ci" },
  { metric: "days", period: "month", target: 12, label: "Jours de lecture ce mois-ci" },
  { metric: "pages", period: "year", target: 5000, label: "Pages cette année" },
  { metric: "minutes", period: "day", target: 20, label: "Minutes par jour", chrono: true },
  { metric: "hours", period: "week", target: 4, label: "Heures par semaine", chrono: true }
];
window.GOAL_PRESETS = GOAL_PRESETS;

/**
 * Ajoute un objectif proposé. Appariement par mesure + période (jamais par identifiant) : un objectif retiré
 * auparavant est réactivé tel quel (sa cible est gardée), jamais dupliqué. Épinglé s'il reste de la place (2 au plus).
 */
window.addGoalPreset = function (metric, period) {
  const preset = GOAL_PRESETS.find((p) => p.metric === metric && p.period === period);
  if (!preset) return;
  const cfg = getGoalsConfig();
  const room = cfg.items.filter((x) => x.enabled && x.pinned).length < 2;
  const existing = cfg.items.find((x) => x.metric === metric && x.period === period);
  if (existing) {
    if (!existing.enabled) Object.assign(existing, { enabled: true, pinned: room });
  } else {
    cfg.items.push({ id: `g_${metric}_${period}`, enabled: true, pinned: room, metric, period, target: preset.target, label: preset.label });
  }
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

window.toggleChallengeItem = function (idx, checked) {
  const cfg = getGoalsConfig();
  if (cfg.challenges[idx]) cfg.challenges[idx].enabled = Boolean(checked);
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("challenges");
};

window.updateChallengeTarget = function (idx, val) {
  const cfg = getGoalsConfig();
  if (cfg.challenges[idx]) cfg.challenges[idx].target = Math.max(1, Number(val || 1));
  window.saveGoalsConfigToServer(false);
};

window.saveGoalsConfigToServer = async function (closeAfter = false) {
  const cfg = getGoalsConfig();
  const yearBooksItem = cfg.items.find((x) => x.metric === "books" && x.period === "year");
  const dailyMinItem = cfg.items.find((x) => x.metric === "minutes" && x.period === "day");
  state.goals.annual_books = yearBooksItem ? Number(yearBooksItem.target) : 24;
  state.goals.daily_minutes = dailyMinItem ? Number(dailyMinItem.target) : 30;
  state.goals.config = cfg;
  state.goalsChosen = true;
  saveLocalCache();
  if (closeAfter) window.closeModal();
  renderCurrentTab();
  try {
    await apiCall("save_goals", {
      annual_books: state.goals.annual_books,
      daily_minutes: state.goals.daily_minutes,
      config: cfg
    });
  } catch (e) {
    console.warn("save_goals warning:", e);
  }
};

window.openTargetDateModal = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const curVal = book.target_finish_date || "";
  const minDate = localDateKey(new Date());
  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h3 style="margin:0;">🎯 Date cible de fin</h3>
      <button class="btn" style="padding:4px 10px;" aria-label="Fermer" onclick="window.closeModal()">✕</button>
    </div>
    <div style="font-size:0.82rem;color:var(--muted);margin:8px 0 12px;">
      Idéal pour un club de lecture ou une lecture commune : StaTome calcule automatiquement combien de pages lire par jour pour finir <b>${escapeHtml(book.title)}</b> à temps !
    </div>
    <label>Date souhaitée pour terminer ce livre</label>
    <input type="date" id="book-target-date-input" min="${minDate}" value="${escapeHtml(curVal)}" />
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px;">
      <button class="btn btn-primary" onclick="window.saveBookTargetDate(${book.id}, false)">💾 Enregistrer</button>
      <button class="btn btn-danger" onclick="window.saveBookTargetDate(${book.id}, true)">🗑️ Effacer</button>
    </div>
  `);
};

window.saveBookTargetDate = async function (bookId, clearDate = false) {
  const val = clearDate ? "" : (document.getElementById("book-target-date-input").value || "");
  const book = state.books.find((b) => b.id === Number(bookId));
  if (book) book.target_finish_date = val;
  saveLocalCache();
  window.closeModal();
  renderCurrentTab();
  try {
    await apiCall("update_book", { book_id: bookId, data: { target_finish_date: val || null } });
  } catch (e) {
    toast("Erreur lors de la sauvegarde : " + e.message, "error");
  }
};

const formatMonthYearFrench = formatFrenchMonthYear;

window.switchTab = async function (tab) {
  if (state.activeTab === "add" && tab !== "add" && state.cameraActive) {
    await window.stopBarcodeCamera();
  }
  state.activeTab = tab;
  ["reading", "library", "add", "stats"].forEach((t) => {
    const el = document.getElementById(`view-${t}`);
    if (el) el.style.display = t === tab ? "block" : "none";
  });
  document.querySelectorAll(".nav-item").forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle("active", active);
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  renderCurrentTab();
};

function renderCurrentTab() {
  if (state.activeTab === "reading") renderReadingView();
  else if (state.activeTab === "library") renderLibraryView();
  else if (state.activeTab === "add") renderAddView();
  else if (state.activeTab === "stats") renderStatsView();
}

