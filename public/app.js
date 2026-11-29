/**
 * StaTome PWA — Moteur Front-End Local-First (0.01s au démarrage + Sync Neon en arrière-plan)
 * S'appuie sur `public/shared/taxonomy.js` (taxonomie unique) et `public/shared/utils.js`.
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

const {
  escapeHtml,
  escapeJsAttr,
  localDateKey,
  localMonthKey,
  formatFrenchMonthYear,
  loadScriptOnce
} = window.STATOME_UTILS;

let state = {
  books: [],
  sessions: [],
  notes: [],
  activeTab: "reading",
  selectedBookId: null,
  // Bibliothèque & Sagas
  libViewMode: "books", // "books" | "sagas"
  libFilter: "Tous",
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
  addDraft: {
    isbn: "",
    title: "",
    author: "",
    author_country: "France",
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
    magazine_frequency: "",
    magazine_est_current_num: null,
    magazine_est_current_label: "",
    magazine_ref_number: null,
    magazine_ref_date: "",
    genres: "Fantasy",
    tags: "",
    ai_debug: "",
    fantasy_subgenres: [],
    popularity_score: "",
    cover_url: "",
    summary: "",
    status: "Bibliothèque",
    pal_month_name: "Aucun",
    pal_year_val: String(new Date().getFullYear())
  },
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
  statsSubTab: "calendar", // "calendar" | "dna" | "rhythm" | "catalog" | "ratings"
  calMode: "week",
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
function createDefaultGoalsConfig(annualBooks = 24, dailyMinutes = 30) {
  return {
    streak_mode: "daily", // "daily" | "weekly"
    weekly_days_target: 4,
    items: [
      { id: "g_year_books", enabled: true, pinned: true, metric: "books", period: "year", target: Number(annualBooks || 24), label: "Livres cette année" },
      { id: "g_daily_min", enabled: true, pinned: true, metric: "minutes", period: "day", target: Number(dailyMinutes || 30), label: "Lecture quotidienne" },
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

function normalizeGoalsConfig(rawGoals) {
  const annual = Number((rawGoals && rawGoals.annual_books) || 24);
  const daily = Number((rawGoals && rawGoals.daily_minutes) || 30);
  const base = createDefaultGoalsConfig(annual, daily);
  const cfg = rawGoals && rawGoals.config && typeof rawGoals.config === "object" ? rawGoals.config : null;
  if (!cfg) return base;
  return {
    streak_mode: cfg.streak_mode === "weekly" ? "weekly" : "daily",
    weekly_days_target: Math.max(1, Math.min(7, Number(cfg.weekly_days_target || 4))),
    items: Array.isArray(cfg.items) && cfg.items.length > 0 ? cfg.items : base.items,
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
          annual_books: Number(parsed.goals.annual_books || 24),
          daily_minutes: Number(parsed.goals.daily_minutes || 30),
          config: normalizeGoalsConfig(parsed.goals)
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
        isFocused: t.isFocused !== false
      };
    }
  } catch (e) {
    console.warn("Cache load warning:", e);
  }
}

function saveLocalCache() {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        books: state.books,
        sessions: state.sessions,
        notes: state.notes,
        goals: state.goals,
        updatedAt: Date.now()
      })
    );
  } catch (e) {}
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

function getAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function getAuthUser() {
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function apiCall(action, payload = null) {
  const isGet = !payload && (action === "bootstrap" || action === "auth_status");
  const url = `/api?action=${action}`;
  const token = getAuthToken();
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const resp = await fetch(url, {
    method: isGet ? "GET" : "POST",
    headers,
    body: isGet ? undefined : JSON.stringify({ action, tz_offset_min: new Date().getTimezoneOffset(), ...payload })
  });
  const data = await resp.json();
  if (resp.status === 401 || data.auth_required) {
    const err = new Error(data.error || "Authentification requise");
    err.authRequired = true;
    throw err;
  }
  if (!data.ok) throw new Error(data.error || "Erreur serveur");
  return data;
}

window.syncFromServer = async function (manual = false) {
  if (!getAuthToken()) {
    await window.checkAuthAndBoot();
    return;
  }
  setSyncStatus(true, "Sync Neon...");
  try {
    const data = await apiCall("bootstrap");
    state.books = data.books || [];
    state.sessions = data.sessions || [];
    state.notes = data.notes || [];
    if (data.goals) {
      state.goals = {
        annual_books: Number(data.goals.annual_books || 24),
        daily_minutes: Number(data.goals.daily_minutes || 30),
        config: normalizeGoalsConfig(data.goals)
      };
    }
    if (data.user) {
      localStorage.setItem(AUTH_USER_KEY, JSON.stringify(data.user));
    }

    if (!state.timer.isRunning && state.timer.accumulatedSec <= 0 && data.active_timer) {
      const st = data.active_timer;
      state.timer = {
        bookId: st.book_id,
        isRunning: Boolean(st.is_running),
        startTimeMs: st.start_time ? st.start_time * 1000 : null,
        accumulatedSec: Number(st.accumulated_seconds || 0),
        isFocused: st.is_focused !== false
      };
      saveLocalTimer();
    }

    saveLocalCache();
    setSyncStatus(false, "Synchronisé");
    showAppShell(true);
    renderCurrentTab();
  } catch (err) {
    if (err.authRequired) {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      localStorage.removeItem(AUTH_USER_KEY);
      localStorage.removeItem(CACHE_KEY);
      localStorage.removeItem(TIMER_KEY);
      state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, isFocused: true };
      await window.checkAuthAndBoot();
      return;
    }
    setSyncStatus(false, "Hors-Ligne");
    if (manual) alert("Impossible de joindre Neon : " + err.message);
  }
};

function computeSpeeds(bookId = null) {
  const audioBookIds = new Set(
    state.books.filter((b) => /audio/i.test(b.format || "")).map((b) => Number(b.id))
  );
  const visualSessions = state.sessions.filter((s) => !audioBookIds.has(Number(s.book_id)));
  const focusAll = visualSessions.filter((s) => s.is_focused !== false);
  const chillAll = visualSessions.filter((s) => s.is_focused === false);

  const calc = (arr) => {
    const mins = arr.reduce((acc, s) => acc + Number(s.duration_minutes || 0), 0);
    const pages = arr.reduce((acc, s) => acc + Number(s.pages_read || 0), 0);
    return mins > 0 && pages > 0 ? (pages / mins) * 60 : 0;
  };

  const globalFocusSpeed = calc(focusAll);
  const globalChillSpeed = calc(chillAll);

  let bookFocusSpeed = 0;
  if (bookId && !audioBookIds.has(Number(bookId))) {
    bookFocusSpeed = calc(focusAll.filter((s) => Number(s.book_id) === Number(bookId)));
  }

  return {
    refFocusSpeed: bookFocusSpeed > 0 ? bookFocusSpeed : (globalFocusSpeed > 0 ? globalFocusSpeed : 45),
    globalFocusSpeed,
    globalChillSpeed,
    focusCount: focusAll.length,
    chillCount: chillAll.length
  };
}

function formatAudioHM(totalMinutes) {
  const m = Math.max(0, Math.round(Number(totalMinutes || 0)));
  if (m <= 0) return "0 min";
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h <= 0) return `${rem} min`;
  return `${h}h ${String(rem).padStart(2, "0")}`;
}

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
    state.goals = {
      annual_books: Number((state.goals && state.goals.annual_books) || 24),
      daily_minutes: Number((state.goals && state.goals.daily_minutes) || 30),
      config: createDefaultGoalsConfig(
        Number((state.goals && state.goals.annual_books) || 24),
        Number((state.goals && state.goals.daily_minutes) || 30)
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

function computeReadingStreakAndGoals() {
  const cfg = getGoalsConfig();
  const activeDaySet = new Set();
  const today = new Date();
  const todayKey = localDateKey(today);
  const currentYear = today.getFullYear();

  for (const s of state.sessions) {
    const mins = Number(s.duration_minutes || 0);
    const pages = Number(s.pages_read || 0);
    if (mins <= 0 && pages <= 0) continue;
    const dk = localDateKey(s.start_time);
    if (dk) activeDaySet.add(dk);
  }

  const readToday = activeDaySet.has(todayKey);

  // 1. Streak Quotidien (jours consécutifs)
  let currentStreak = 0;
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!readToday) cursor.setDate(cursor.getDate() - 1);
  while (activeDaySet.has(localDateKey(cursor))) {
    currentStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  let bestStreak = currentStreak;
  const sortedDays = Array.from(activeDaySet).sort();
  let run = 0;
  let prevDate = null;
  for (const dk of sortedDays) {
    const [y, m, day] = dk.split("-").map(Number);
    const curDate = new Date(y, m - 1, day);
    if (prevDate) {
      const diffDays = Math.round((curDate - prevDate) / 86400000);
      run = diffDays === 1 ? run + 1 : 1;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prevDate = curDate;
  }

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
    weeklyTarget,
    thisWeekDays,
    weeklyStreak,
    bestWeeklyStreak,
    currentYear,
    config: cfg
  };
}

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
    current = state.books.filter((b) => b.status === "Terminé" && b.format !== "Magazine / Revue" && inPeriod(b.finished_at)).length;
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

  const unitLabelMap = { books: "livres", pages: "p.", minutes: "min", hours: "h" };
  const periodLabelMap = { day: "aujourd'hui", week: "cette sem.", month: "ce mois", year: String(curYear) };
  const unit = unitLabelMap[item.metric] || "";
  const periodLbl = periodLabelMap[item.period] || "";

  // Pace Tracker (avance / retard) sur semaine, mois et année
  let paceText = "";
  let paceColor = "var(--muted)";
  if (current >= target) {
    paceText = "🏆 Objectif atteint !";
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
    const daysLeft = Math.max(1, totalDays - dayIndex + 1);
    const neededPerDay = (target - current) / daysLeft;

    const fmtDelta = item.metric === "hours" ? Math.abs(delta).toFixed(1) : Math.round(Math.abs(delta));
    if (delta >= Math.max(0.5, target * 0.03)) {
      paceText = `🟢 En avance (+${fmtDelta} ${unit})`;
      paceColor = "#34D399";
    } else if (delta <= -Math.max(0.5, target * 0.04)) {
      const needFmt = item.metric === "books"
        ? `${(neededPerDay * 30).toFixed(1)}/mois`
        : `${item.metric === "hours" ? (neededPerDay * 60).toFixed(0) + " min/j" : Math.ceil(neededPerDay) + " " + unit + "/j"}`;
      paceText = `🟡 Retard (-${fmtDelta} ${unit}) • ${needFmt}`;
      paceColor = "#FBBF24";
    } else {
      paceText = "🔵 Dans le rythme";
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

function evaluateChallenge(ch) {
  const curYear = String(new Date().getFullYear());
  const yearBooks = state.books.filter((b) => {
    if (b.status === "Terminé" && b.finished_at && String(b.finished_at).startsWith(curYear)) return true;
    return false;
  });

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

function renderStreakGoalsBannerHtml(expanded = false) {
  const sg = computeReadingStreakAndGoals();
  const cfg = sg.config;
  const enabledItems = (cfg.items || []).filter((it) => it.enabled);
  const shownItems = expanded
    ? enabledItems
    : (enabledItems.filter((it) => it.pinned).length > 0 ? enabledItems.filter((it) => it.pinned).slice(0, 2) : enabledItems.slice(0, 2));

  const isWeekly = sg.streakMode === "weekly";
  const streakTitle = isWeekly
    ? `🌿 ${sg.weeklyStreak} sem.`
    : `🔥 ${sg.currentStreak} j.`;
  const streakColor = (isWeekly ? sg.weeklyStreak : sg.currentStreak) > 0 ? (isWeekly ? "#34D399" : "#F59E0B") : "var(--muted)";
  const streakSub = isWeekly
    ? `Record : <b>${sg.bestWeeklyStreak} sem.</b> • Cette sem. : <b style="color:${sg.thisWeekDays >= sg.weeklyTarget ? "#34D399" : "#FBBF24"};">${sg.thisWeekDays}/${sg.weeklyTarget} j.</b>`
    : `Record : <b>${sg.bestStreak} j.</b> • ${sg.readToday ? '<span style="color:#34D399;">✅ Lu aujourd\'hui</span>' : '<span style="color:#FBBF24;">⏳ À lire aujourd\'hui</span>'}`;

  const goalsGridHtml = shownItems.length > 0
    ? `<div class="${shownItems.length === 1 ? "" : "grid-2"}" style="gap:10px;">
        ${shownItems.map((it) => {
          const ev = evaluateGoalItem(it);
          const barCol = ev.pct >= 100 ? "#10B981" : (it.metric === "books" ? "#8B5CF6" : (it.metric === "pages" ? "#38BDF8" : "var(--primary)"));
          return `
            <div style="background:rgba(15,23,42,0.45);padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.06);">
              <div style="display:flex;justify-content:space-between;font-size:0.73rem;color:var(--muted);margin-bottom:3px;gap:4px;">
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(it.label || `${ev.unit} (${ev.periodLbl})`)}</span>
                <span style="flex-shrink:0;"><b style="color:${ev.pct >= 100 ? "#34D399" : "var(--text)"};">${ev.current}</b> / ${ev.target} ${ev.unit}</span>
              </div>
              <div class="progress-track" style="height:5px;"><div class="progress-fill" style="width:${ev.pct}%;background:${barCol};"></div></div>
              ${ev.paceText ? `<div style="font-size:0.68rem;color:${ev.paceColor};margin-top:4px;font-weight:600;">${ev.paceText}</div>` : ""}
            </div>
          `;
        }).join("")}
      </div>`
    : `<div style="font-size:0.78rem;color:var(--muted);">Aucun objectif actif. Cliquez sur « 🎯 Objectifs & Défis » pour personnaliser.</div>`;

  let challengesHtml = "";
  if (expanded) {
    const activeCh = (cfg.challenges || []).filter((c) => c.enabled);
    if (activeCh.length > 0) {
      challengesHtml = `
        <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);">
          <div style="font-size:0.78rem;font-weight:700;color:var(--primary-light);margin-bottom:8px;">🏆 Défis thématiques ${sg.currentYear}</div>
          <div class="grid-2" style="gap:8px;">
            ${activeCh.map((ch) => {
              const ev = evaluateChallenge(ch);
              return `
                <div style="background:rgba(15,23,42,0.5);padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.06);">
                  <div style="display:flex;justify-content:space-between;font-size:0.73rem;margin-bottom:3px;">
                    <span>${escapeHtml(ch.label)}</span>
                    <b style="color:${ev.pct >= 100 ? "#34D399" : "var(--text)"};">${ev.current}/${ev.target}</b>
                  </div>
                  <div class="progress-track" style="height:4px;"><div class="progress-fill" style="width:${ev.pct}%;background:${ev.pct >= 100 ? "#10B981" : "#E879F9"};"></div></div>
                  ${ev.details.length > 0 ? `<div style="font-size:0.66rem;color:var(--muted);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(ev.details.join(" • "))}</div>` : ""}
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    }
  }

  return `
    <div class="card" style="padding:12px 14px;margin-bottom:12px;border-color:rgba(99,102,241,0.35);">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:1.1rem;font-weight:800;color:${streakColor};">${streakTitle}</span>
          <span style="font-size:0.74rem;color:var(--muted);">${streakSub}</span>
        </div>
        <button class="btn" style="padding:4px 9px;font-size:0.74rem;flex-shrink:0;" onclick="window.openGoalsModal('goals')">🎯 Objectifs & Défis</button>
      </div>
      ${goalsGridHtml}
      ${challengesHtml}
    </div>
  `;
}

let goalsModalTab = "goals";

window.openGoalsModal = function (tab = "goals") {
  goalsModalTab = tab;
  const cfg = getGoalsConfig();
  const isWeekly = cfg.streak_mode === "weekly";

  const metricOpts = [
    ["books", "📚 Livres"],
    ["pages", "📄 Pages"],
    ["minutes", "⏱️ Minutes"],
    ["hours", "⌛ Heures"]
  ];
  const periodOpts = [
    ["day", "Par jour"],
    ["week", "Par semaine"],
    ["month", "Par mois"],
    ["year", "Par an"]
  ];

  const goalsTabHtml = `
    <div style="background:rgba(15,23,42,0.55);padding:10px 12px;border-radius:10px;border:1px solid var(--border);margin-bottom:12px;">
      <div style="font-weight:700;font-size:0.84rem;margin-bottom:6px;">🔥 Mode de Série (Streak)</div>
      <div class="mode-toggle" style="margin-bottom:6px;">
        <button class="mode-btn ${!isWeekly ? "active-focus" : ""}" onclick="window.setGoalsStreakMode('daily')">🔥 Quotidien (chaque jour)</button>
        <button class="mode-btn ${isWeekly ? "active-focus" : ""}" onclick="window.setGoalsStreakMode('weekly')">🌿 Hebdo bienveillant</button>
      </div>
      ${isWeekly ? `
        <div style="display:flex;align-items:center;gap:8px;margin-top:6px;font-size:0.8rem;color:var(--muted);">
          <span>Jours lus par semaine pour valider la série :</span>
          <input type="number" id="goal-weekly-days" min="1" max="7" value="${cfg.weekly_days_target || 4}" style="width:64px;padding:5px 8px;" onchange="window.updateWeeklyDaysTarget(this.value)" />
        </div>
      ` : `<div style="font-size:0.75rem;color:var(--muted);">Compte vos jours consécutifs de lecture (tolère jusqu'à minuit avant de casser la série).</div>`}
    </div>

    <div style="font-weight:700;font-size:0.85rem;margin-bottom:6px;">🎯 Vos objectifs personnalisés <span style="font-weight:400;color:var(--muted);font-size:0.75rem;">(📌 = affiché sur l'écran Lecture)</span></div>
    <div style="display:grid;gap:8px;margin-bottom:12px;">
      ${cfg.items.map((it, idx) => {
        const ev = evaluateGoalItem(it);
        return `
          <div style="background:rgba(30,41,59,0.65);padding:9px 10px;border-radius:9px;border:1px solid ${it.enabled ? "rgba(99,102,241,0.45)" : "var(--border)"};">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer;color:var(--text);font-size:0.83rem;">
                <input type="checkbox" ${it.enabled ? "checked" : ""} onchange="window.toggleGoalItem(${idx}, 'enabled', this.checked)" />
                <b>${escapeHtml(it.label)}</b>
              </label>
              <div style="display:flex;align-items:center;gap:5px;">
                <button class="btn ${it.pinned ? "btn-primary" : ""}" style="padding:3px 7px;font-size:0.72rem;" title="Épingler sur l'écran Lecture" onclick="window.toggleGoalItem(${idx}, 'pinned', ${!it.pinned})">📌</button>
                ${cfg.items.length > 1 ? `<button class="btn btn-danger" style="padding:3px 7px;font-size:0.72rem;" onclick="window.deleteGoalItem(${idx})">🗑️</button>` : ""}
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;margin-top:7px;">
              <input type="number" min="1" max="100000" value="${it.target}" style="width:90px;padding:5px 8px;font-size:0.82rem;" onchange="window.updateGoalItemTarget(${idx}, this.value)" />
              <span style="font-size:0.78rem;color:var(--muted);">${ev.unit} (${ev.periodLbl}) • Actuel : <b style="color:var(--text);">${ev.current}</b></span>
            </div>
            ${ev.paceText ? `<div style="font-size:0.72rem;color:${ev.paceColor};margin-top:4px;">${ev.paceText}</div>` : ""}
          </div>
        `;
      }).join("")}
    </div>

    <div style="background:rgba(15,23,42,0.55);padding:10px 12px;border-radius:10px;border:1px dashed var(--primary-light);">
      <div style="font-weight:700;font-size:0.82rem;color:var(--primary-light);margin-bottom:6px;">➕ Créer un nouvel objectif</div>
      <div class="grid-3" style="gap:6px;">
        <select id="new-goal-metric" style="padding:6px;font-size:0.8rem;">
          ${metricOpts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}
        </select>
        <select id="new-goal-period" style="padding:6px;font-size:0.8rem;">
          ${periodOpts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}
        </select>
        <input type="number" id="new-goal-target" min="1" value="150" placeholder="Cible" style="padding:6px;font-size:0.8rem;" />
      </div>
      <button class="btn btn-primary" style="width:100%;margin-top:8px;padding:8px;font-size:0.82rem;" onclick="window.addCustomGoalItem()">
        ➕ Ajouter cet objectif
      </button>
    </div>
  `;

  const challengesTabHtml = `
    <div style="font-size:0.8rem;color:var(--muted);margin-bottom:10px;">
      Activez les défis thématiques qui vous inspirent : ils se mettent à jour automatiquement selon vos lectures terminées de l'année !
    </div>
    <div style="display:grid;gap:8px;">
      ${(cfg.challenges || []).map((ch, idx) => {
        const ev = evaluateChallenge(ch);
        return `
          <div style="background:rgba(30,41,59,0.65);padding:10px;border-radius:9px;border:1px solid ${ch.enabled ? "rgba(232,121,249,0.45)" : "var(--border)"};">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer;color:var(--text);font-size:0.83rem;">
                <input type="checkbox" ${ch.enabled ? "checked" : ""} onchange="window.toggleChallengeItem(${idx}, this.checked)" />
                <b>${escapeHtml(ch.label)}</b>
              </label>
              <span style="font-size:0.78rem;font-weight:700;color:${ev.pct >= 100 ? "#34D399" : "#E879F9"};">${ev.current} / ${ev.target}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;margin-top:7px;">
              <span style="font-size:0.76rem;color:var(--muted);">Objectif :</span>
              <input type="number" min="1" max="200" value="${ch.target}" style="width:76px;padding:5px 8px;font-size:0.82rem;" onchange="window.updateChallengeTarget(${idx}, this.value)" />
            </div>
            <div class="progress-track" style="height:5px;margin-top:7px;"><div class="progress-fill" style="width:${ev.pct}%;background:${ev.pct >= 100 ? "#10B981" : "#E879F9"};"></div></div>
            ${ev.details.length > 0 ? `<div style="font-size:0.7rem;color:var(--muted);margin-top:4px;">Déjà validé : ${escapeHtml(ev.details.join(" • "))}</div>` : ""}
          </div>
        `;
      }).join("")}
    </div>
  `;

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h3 style="margin:0;">🎯 Objectifs & Défis</h3>
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
    </div>
    <div class="mode-toggle" style="margin:10px 0 12px;">
      <button class="mode-btn ${goalsModalTab === "goals" ? "active-focus" : ""}" onclick="window.openGoalsModal('goals')">🎯 Objectifs & Streak</button>
      <button class="mode-btn ${goalsModalTab === "challenges" ? "active-focus" : ""}" onclick="window.openGoalsModal('challenges')">🏆 Défis (${(cfg.challenges || []).filter((c) => c.enabled).length})</button>
    </div>
    ${goalsModalTab === "goals" ? goalsTabHtml : challengesTabHtml}
    <button class="btn btn-success" style="width:100%;margin-top:14px;padding:12px;" onclick="window.saveGoalsConfigToServer(true)">
      💾 Enregistrer & Fermer
    </button>
  `);
};

window.setGoalsStreakMode = function (mode) {
  const cfg = getGoalsConfig();
  cfg.streak_mode = mode === "weekly" ? "weekly" : "daily";
  window.saveGoalsConfigToServer(false);
  window.openGoalsModal("goals");
};

window.updateWeeklyDaysTarget = function (val) {
  const cfg = getGoalsConfig();
  cfg.weekly_days_target = Math.max(1, Math.min(7, Number(val || 4)));
  window.saveGoalsConfigToServer(false);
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
  const mNames = { books: "Livres", pages: "Pages", minutes: "Minutes", hours: "Heures" };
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
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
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
    alert("Erreur lors de la sauvegarde : " + e.message);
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
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  renderCurrentTab();
};

function renderCurrentTab() {
  if (state.activeTab === "reading") renderReadingView();
  else if (state.activeTab === "library") renderLibraryView();
  else if (state.activeTab === "add") renderAddView();
  else if (state.activeTab === "stats") renderStatsView();
}

// ==========================================
// 1. VUE LECTURE (MODE ZEN + FOCUS/DÉTENTE)
// ==========================================
function getTimerSeconds() {
  let sec = Number(state.timer.accumulatedSec || 0);
  if (state.timer.isRunning && state.timer.startTimeMs) {
    sec += Math.max(0, (Date.now() - state.timer.startTimeMs) / 1000);
  }
  return Math.floor(sec);
}

function formatHMS(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function renderReadingView() {
  const el = document.getElementById("view-reading");
  const currentBooks = state.books.filter((b) => b.status === "En cours");

  if (currentBooks.length === 0) {
    el.innerHTML = `
      ${renderStreakGoalsBannerHtml()}
      <div class="card" style="text-align:center; padding:32px 18px;">
        <div style="font-size:2.8rem;">📖</div>
        <h3 style="margin:10px 0 6px;">Aucune lecture en cours</h3>
        <p style="color:var(--muted); font-size:0.9rem; margin-bottom:18px;">
          Choisissez un livre dans votre bibliothèque pour démarrer une session.
        </p>
        <button class="btn btn-primary" onclick="window.switchTab('library')">📚 Ouvrir ma bibliothèque</button>
      </div>
    `;
    return;
  }

  if (!state.selectedBookId || !currentBooks.some((b) => b.id === Number(state.selectedBookId))) {
    state.selectedBookId = state.timer.bookId && currentBooks.some((b) => b.id === Number(state.timer.bookId))
      ? Number(state.timer.bookId)
      : currentBooks[0].id;
  }

  const book = currentBooks.find((b) => b.id === Number(state.selectedBookId)) || currentBooks[0];
  const curP = Number(book.current_page || 0);
  const totP = Math.max(Number(book.page_count || 1), 1);
  const isAudio = book.format === "Audio";
  const isEbook = book.format === "Numérique";
  const audioTotal = Number(book.audio_duration_minutes || 0);
  const audioCur = Number(book.audio_current_minutes || 0);
  const useAudioTracking = isAudio && audioTotal > 0;

  const pct = useAudioTracking
    ? Math.min(100, Math.round((audioCur / audioTotal) * 1000) / 10)
    : Math.min(100, Math.round((curP / totP) * 1000) / 10);
  const pagesLeft = Math.max(0, totP - curP);
  const audioMinsLeft = Math.max(0, audioTotal - audioCur);

  const { refFocusSpeed, globalChillSpeed } = computeSpeeds(book.id);
  const hoursLeftFocus = refFocusSpeed > 0 ? pagesLeft / refFocusSpeed : 0;
  const estFocusStr = formatHoursMinutes(hoursLeftFocus);
  const chillEstPart = globalChillSpeed > 0
    ? ` • 🛋️ <b>${formatHoursMinutes(pagesLeft / globalChillSpeed)}</b> (${Math.round(globalChillSpeed)} p/h)`
    : "";

  let targetDateHtml = `
    <div style="margin-top:7px;">
      <button class="btn" style="padding:4px 9px;font-size:0.73rem;color:var(--primary-light);border-style:dashed;" onclick="window.openTargetDateModal(${book.id})">
        🎯 Fixer une date cible (club de lecture / défi)
      </button>
    </div>
  `;
  const hasRemaining = useAudioTracking ? audioMinsLeft > 0 : pagesLeft > 0;
  if (book.target_finish_date && hasRemaining) {
    const todayMid = new Date();
    todayMid.setHours(0, 0, 0, 0);
    const [ty, tm, td] = book.target_finish_date.split("-").map(Number);
    const targetDt = new Date(ty, tm - 1, td);
    const daysLeft = Math.max(1, Math.ceil((targetDt - todayMid) / 86400000) + 1);
    const dateFr = `${td} ${FRENCH_MONTHS[tm - 1].slice(0, 4)}.`;
    const isOverdue = targetDt < todayMid;
    const paceStr = useAudioTracking
      ? `<b>${Math.ceil(audioMinsLeft / daysLeft)} min/jour</b> d'écoute`
      : `<b>${Math.ceil(pagesLeft / daysLeft)} p./jour</b> (~${Math.max(1, Math.round((Math.ceil(pagesLeft / daysLeft) / refFocusSpeed) * 60))} min/j)`;
    targetDateHtml = `
      <div onclick="window.openTargetDateModal(${book.id})" style="cursor:pointer;margin-top:8px;padding:6px 9px;border-radius:8px;background:${isOverdue ? "rgba(239,68,68,0.14)" : "rgba(99,102,241,0.14)"};border:1px solid ${isOverdue ? "rgba(239,68,68,0.4)" : "rgba(99,102,241,0.38)"};font-size:0.75rem;color:${isOverdue ? "#fca5a5" : "#c7d2fe"};display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <span>${isOverdue ? "⚠️ Date cible dépassée" : `🎯 Finir avant le <b>${dateFr}</b> (${daysLeft} j.) : ${paceStr}`}</span>
        <span>✏️</span>
      </div>
    `;
  }

  const selectorHtml = currentBooks.length > 1
    ? `<select style="margin-bottom:12px;" onchange="window.selectActiveBook(this.value)">
        ${currentBooks.map((b) => `<option value="${b.id}" ${b.id === book.id ? "selected" : ""}>📖 ${escapeHtml(b.title)} — ${escapeHtml(b.author)}</option>`).join("")}
       </select>`
    : "";

  const coverHtml = book.cover_url
    ? `<img class="book-cover" src="${escapeHtml(book.cover_url)}" alt="Couverture" />`
    : `<div class="book-cover">📖</div>`;

  const seriesHtml = book.series_name
    ? `<div class="book-series">${escapeHtml(book.series_name)}${book.series_volume ? ` • Tome ${book.series_volume}` : ""}</div>`
    : "";
  const rereadBadgeHtml = Array.isArray(book.read_history) && book.read_history.length > 0
    ? `<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:0.7rem;font-weight:700;background:rgba(56,189,248,0.16);color:#38BDF8;border:1px solid rgba(56,189,248,0.4);">🔁 Relecture #${book.read_history.length + 1}</span></div>`
    : "";
  const activeMagIssues = book.format === "Magazine / Revue"
    ? (book.magazine_issues || []).filter((iss) => iss.status === "En cours")
    : [];
  const magIssueBadgeHtml = activeMagIssues.length > 0
    ? `<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:0.7rem;font-weight:700;background:rgba(245,158,11,0.16);color:#FBBF24;border:1px solid rgba(245,158,11,0.4);">📰 En cours : ${activeMagIssues.map((i) => (i.is_hs ? `HS ${i.number}` : `n° ${i.number}`)).join(", ")}</span></div>`
    : "";

  // Rappel discret des notes/personnages des tomes précédents (uniquement si tome > 1 et notes existantes)
  let prevSagaNotesHtml = "";
  if (book.series_name && Number(book.series_volume || 0) > 1) {
    const prevBookIds = new Set(
      state.books
        .filter(
          (b) =>
            b.series_name &&
            b.series_name.toLowerCase() === book.series_name.toLowerCase() &&
            Number(b.series_volume || 0) > 0 &&
            Number(b.series_volume) < Number(book.series_volume)
        )
        .map((b) => b.id)
    );
    const prevNotesCount = state.notes.filter((n) => prevBookIds.has(Number(n.book_id))).length;
    if (prevNotesCount > 0) {
      prevSagaNotesHtml = `
        <div style="margin-top:6px;">
          <button class="btn" style="padding:4px 9px;font-size:0.73rem;color:#E879F9;border-color:rgba(232,121,249,0.4);" onclick="window.openSagaNotesModal('${escapeHtml(book.series_name).replace(/'/g, "\\'")}', ${Number(book.series_volume)})">
            🧠 Relire mes notes des tomes précédents (${prevNotesCount})
          </button>
        </div>
      `;
    }
  }

  const isFoc = state.timer.isFocused !== false;
  const curSec = getTimerSeconds();
  const isRunning = state.timer.isRunning;
  const timerColor = isRunning ? "#34D399" : (curSec > 0 ? "#F59E0B" : "#F8FAFC");
  const statusText = isRunning
    ? (isFoc ? "🟢 En direct • 🎯 Mode Focus" : "🟢 En direct • 🛋️ Mode Détente")
    : (curSec > 0 ? "🟡 En pause — Prêt à reprendre ou enregistrer" : "⚪ Prêt à démarrer");

  let validationHtml = "";
  if (!isRunning && curSec > 0) {
    const showPctToggle = useAudioTracking || isEbook || isAudio;
    const isPctMode = showPctToggle && state.valInputMode === "pct";
    const sugAudioMin = useAudioTracking ? Math.min(audioTotal, Math.round(audioCur + curSec / 60)) : 0;
    const sugPage = Math.min(totP, curP + Math.max(1, Math.round((curSec / 3600) * refFocusSpeed)));
    const sugPct = useAudioTracking
      ? Math.min(100, Math.round((sugAudioMin / audioTotal) * 100))
      : Math.min(100, Math.round((sugPage / totP) * 100));

    let inputBlockHtml = "";
    if (isPctMode) {
      const previewTxt = useAudioTracking
        ? `= ${formatAudioHM(Math.round((sugPct / 100) * audioTotal))} / ${formatAudioHM(audioTotal)}`
        : `= p. ${Math.round((sugPct / 100) * totP)} / ${totP}`;
      inputBlockHtml = `
        <label>Progression atteinte (%) :</label>
        <div style="display:flex;align-items:center;gap:10px;">
          <input type="number" id="val-new-pct" min="0" max="100" value="${sugPct}" oninput="window.updateValPctPreview(${book.id})" style="max-width:120px;" />
          <span id="val-pct-preview" style="font-size:0.84rem;color:var(--primary-light);font-weight:700;">${previewTxt}</span>
        </div>
      `;
    } else if (useAudioTracking) {
      inputBlockHtml = `
        <label>Position atteinte dans le livre audio :</label>
        <div class="grid-2">
          <div>
            <label style="font-size:0.74rem;">Heures</label>
            <input type="number" id="val-audio-h" min="0" value="${Math.floor(sugAudioMin / 60)}" />
          </div>
          <div>
            <label style="font-size:0.74rem;">Minutes</label>
            <input type="number" id="val-audio-m" min="0" max="59" value="${sugAudioMin % 60}" />
          </div>
        </div>
      `;
    } else {
      inputBlockHtml = `
        <label>Nouvelle page atteinte :</label>
        <input type="number" id="val-new-page" min="${curP}" max="${totP}" value="${sugPage}" />
      `;
    }

    const startBadge = useAudioTracking
      ? `Départ : <b>${formatAudioHM(audioCur)}</b>`
      : `Départ : <b>p. ${curP}</b>`;

    const endBtnLabel = isPctMode
      ? "🏁 Fin du livre (100%)"
      : (useAudioTracking ? `🏁 Fin du livre (${formatAudioHM(audioTotal)})` : `🏁 Fin du livre (p. ${totP})`);

    validationHtml = `
      <div class="card" style="border-color: var(--primary);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <div style="font-weight:700; font-size:0.98rem;">📝 Enregistrer votre session</div>
          ${showPctToggle ? `
            <div style="display:flex;gap:4px;">
              <button class="pill ${!isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.setValInputMode('default')">${useAudioTracking ? "🎧 h / min" : "📖 Pages"}</button>
              <button class="pill ${isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.setValInputMode('pct')">📊 %</button>
            </div>
          ` : ""}
        </div>
        <div style="font-size:0.83rem; color:var(--muted); margin-bottom:10px;">
          Durée : <b style="color:var(--text);">${formatHMS(curSec)}</b> (${Math.max(0.1, Math.round((curSec / 60) * 10) / 10)} min) •
          ${isAudio ? "<b>🎧 Audio</b>" : `Mode : <b>${isFoc ? "🎯 Focus" : "🛋️ Détente"}</b>`} • ${startBadge}
        </div>
        ${inputBlockHtml}
        <div style="margin-top:8px;">
          <button type="button" class="btn" style="padding:5px 10px;font-size:0.76rem;color:#34D399;border-color:rgba(52,211,153,0.45);" onclick="window.fillEndOfBookInput('timer', ${book.id})">
            ${endBtnLabel}
          </button>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:12px;">
          <button class="btn btn-success" onclick="window.confirmTimerSession(${book.id}, ${curP})">✅ Enregistrer</button>
          <button class="btn btn-danger" onclick="window.resetTimer()">🗑️ Effacer (00:00)</button>
        </div>
      </div>
    `;
  }

  const bookSessions = state.sessions.filter((s) => Number(s.book_id) === book.id);
  const bookNotes = state.notes.filter((n) => Number(n.book_id) === book.id);

  const progressRowLeft = useAudioTracking
    ? `<span>🎧 <b>${formatAudioHM(audioCur)}</b> / ${formatAudioHM(audioTotal)}</span>`
    : `<span>${isEbook ? "📱 " : (isAudio ? "🎧 " : "")}<b>${curP}</b> / ${totP} p.</span>`;

  const timeEstHtml = useAudioTracking
    ? `⏳ <b>${formatAudioHM(audioMinsLeft)}</b> d'écoute restantes`
    : (isAudio
      ? `🎧 Livre audio • Ajoutez la durée totale dans <b>⚙️ Fiche</b> pour le suivi en heures`
      : `⏳ <b>${pagesLeft} p.</b> restantes • 🎯 <b>${estFocusStr}</b> (${Math.round(refFocusSpeed)} p/h)${chillEstPart}`);

  el.innerHTML = `
    ${renderStreakGoalsBannerHtml()}
    ${selectorHtml}
    <div class="card">
      <div class="book-hero">
        ${coverHtml}
        <div class="book-meta">
          <div class="book-title">${escapeHtml(book.title)}</div>
          <div class="book-author">${escapeHtml(book.author)}</div>
          ${seriesHtml}
          ${rereadBadgeHtml}
          ${magIssueBadgeHtml}
          <div class="progress-row">
            ${progressRowLeft}
            <span style="color:var(--primary-light); font-weight:700;">${pct}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
          <div class="time-est">
            ${timeEstHtml}
          </div>
          ${targetDateHtml}
          ${prevSagaNotesHtml}
        </div>
      </div>
    </div>

    ${!isAudio ? `
      <div class="mode-toggle">
        <button class="mode-btn ${isFoc ? "active-focus" : ""}" onclick="window.setTimerMode(true)">
          🎯 Lecture Focus
        </button>
        <button class="mode-btn ${!isFoc ? "active-chill" : ""}" onclick="window.setTimerMode(false)">
          🛋️ Lecture Détente
        </button>
      </div>
      <div class="mode-hint">
        ${isFoc
          ? "🎯 Lecture concentrée : compte dans votre vitesse de référence (pages/h)"
          : "🛋️ Transports, TV, interruptions : compte vos pages sans fausser votre vitesse Focus"}
      </div>
    ` : `
      <div class="mode-hint" style="margin-bottom:10px;">
        🎧 Écoute audio : votre temps compte dans vos objectifs et votre calendrier sans fausser votre vitesse de lecture (pages/h).
      </div>
    `}

    <div class="card timer-card">
      <div class="timer-digits" id="live-timer-digits" style="color:${timerColor}">${formatHMS(curSec)}</div>
      <div class="timer-status">${statusText}</div>
      <div class="timer-controls">
        ${!isRunning
          ? `<button class="btn btn-primary" onclick="window.startTimer(${book.id})">▶️ ${curSec > 0 ? "Reprendre" : "Démarrer"}</button>`
          : `<button class="btn btn-warning" onclick="window.pauseTimer(${book.id})">⏸️ Pause</button>`
        }
        <button class="btn" onclick="window.stopTimer(${book.id})" ${(!isRunning && curSec <= 0) ? "disabled" : ""}>⏹️ Terminer</button>
      </div>
    </div>

    ${validationHtml}

    <div class="zen-actions">
      <button class="zen-btn" onclick="window.openQuickNoteModal(${book.id})">
        <span class="icon">✍️</span>
        <span>Note</span>
      </button>
      <button class="zen-btn" onclick="window.openManualSessionModal(${book.id})">
        <span class="icon">➕</span>
        <span>Manuel</span>
      </button>
      <button class="zen-btn" onclick="window.openFinishBookModal(${book.id})">
        <span class="icon">🏁</span>
        <span>Terminé</span>
      </button>
      <button class="zen-btn" onclick="window.openBookDetailModal(${book.id}, 'info')">
        <span class="icon">⚙️</span>
        <span>Fiche (${bookSessions.length + bookNotes.length})</span>
      </button>
    </div>
  `;
}

window.selectActiveBook = function (id) {
  state.selectedBookId = Number(id);
  renderReadingView();
};

window.setTimerMode = function (isFocused) {
  state.timer.isFocused = Boolean(isFocused);
  saveLocalTimer();
  renderReadingView();
  if (state.timer.isRunning || state.timer.accumulatedSec > 0) {
    apiCall("save_timer", {
      book_id: state.timer.bookId || state.selectedBookId,
      is_running: state.timer.isRunning,
      start_time: state.timer.startTimeMs ? state.timer.startTimeMs / 1000 : null,
      accumulated_seconds: state.timer.accumulatedSec,
      is_focused: state.timer.isFocused
    }).catch(() => {});
  }
};

window.startTimer = function (bookId) {
  state.timer.bookId = Number(bookId);
  state.timer.isRunning = true;
  state.timer.startTimeMs = Date.now();
  saveLocalTimer();
  renderReadingView();
  apiCall("save_timer", {
    book_id: bookId,
    is_running: true,
    start_time: state.timer.startTimeMs / 1000,
    accumulated_seconds: state.timer.accumulatedSec,
    is_focused: state.timer.isFocused
  }).catch(() => {});
};

window.pauseTimer = function (bookId) {
  if (state.timer.isRunning && state.timer.startTimeMs) {
    const elapsed = Math.max(1, (Date.now() - state.timer.startTimeMs) / 1000);
    state.timer.accumulatedSec = Number(state.timer.accumulatedSec || 0) + elapsed;
  }
  state.timer.isRunning = false;
  state.timer.startTimeMs = null;
  saveLocalTimer();
  renderReadingView();
  apiCall("save_timer", {
    book_id: bookId,
    is_running: false,
    start_time: null,
    accumulated_seconds: state.timer.accumulatedSec,
    is_focused: state.timer.isFocused
  }).catch(() => {});
};

window.stopTimer = function (bookId) {
  window.pauseTimer(bookId);
};

window.resetTimer = function () {
  state.timer = {
    bookId: null,
    isRunning: false,
    startTimeMs: null,
    accumulatedSec: 0,
    isFocused: state.timer.isFocused
  };
  saveLocalTimer();
  renderReadingView();
  apiCall("clear_timer", {}).catch(() => {});
};

window.fillEndOfBookInput = function (context, bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const totP = Math.max(1, Number(book.page_count || 1));
  const audioTotal = Number(book.audio_duration_minutes || 0);
  if (context === "timer") {
    const pctEl = document.getElementById("val-new-pct");
    const ahEl = document.getElementById("val-audio-h");
    const amEl = document.getElementById("val-audio-m");
    const pageEl = document.getElementById("val-new-page");
    if (pctEl) {
      pctEl.value = 100;
      window.updateValPctPreview(bookId);
    } else if (ahEl && amEl && audioTotal > 0) {
      ahEl.value = Math.floor(audioTotal / 60);
      amEl.value = audioTotal % 60;
    } else if (pageEl) {
      pageEl.value = totP;
    }
  } else {
    const pctEl = document.getElementById("m-sess-end-pct");
    const ahEl = document.getElementById("m-sess-audio-h");
    const amEl = document.getElementById("m-sess-audio-m");
    const pageEl = document.getElementById("m-sess-end");
    if (pctEl) {
      pctEl.value = 100;
    } else if (ahEl && amEl && audioTotal > 0) {
      ahEl.value = Math.floor(audioTotal / 60);
      amEl.value = audioTotal % 60;
    } else if (pageEl) {
      pageEl.value = totP;
    }
  }
};

window.setValInputMode = function (mode) {
  state.valInputMode = mode === "pct" ? "pct" : "default";
  renderReadingView();
};

window.updateValPctPreview = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const inp = document.getElementById("val-new-pct");
  const prev = document.getElementById("val-pct-preview");
  if (!book || !inp || !prev) return;
  const pct = Math.max(0, Math.min(100, Number(inp.value || 0)));
  const audioTotal = Number(book.audio_duration_minutes || 0);
  if (book.format === "Audio" && audioTotal > 0) {
    prev.textContent = `= ${formatAudioHM(Math.round((pct / 100) * audioTotal))} / ${formatAudioHM(audioTotal)}`;
  } else {
    const totP = Math.max(1, Number(book.page_count || 1));
    prev.textContent = `= p. ${Math.round((pct / 100) * totP)} / ${totP}`;
  }
};

window.confirmTimerSession = async function (bookId, startPage) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const totP = Math.max(1, Number((book && book.page_count) || 1));
  const audioTotal = Number((book && book.audio_duration_minutes) || 0);
  const useAudioTracking = Boolean(book && book.format === "Audio" && audioTotal > 0);

  let endPage = startPage;
  let audioEndMinutes = null;

  const pctInput = document.getElementById("val-new-pct");
  const audioHInput = document.getElementById("val-audio-h");
  const audioMInput = document.getElementById("val-audio-m");
  const pageInput = document.getElementById("val-new-page");

  if (pctInput) {
    const pctVal = Math.max(0, Math.min(100, Number(pctInput.value || 0)));
    if (useAudioTracking) {
      audioEndMinutes = Math.min(audioTotal, Math.round((pctVal / 100) * audioTotal));
      endPage = Math.min(totP, Math.max(startPage, Math.round((pctVal / 100) * totP)));
    } else {
      endPage = Math.min(totP, Math.max(startPage, Math.round((pctVal / 100) * totP)));
    }
  } else if (useAudioTracking && audioHInput && audioMInput) {
    const h = Math.max(0, Number(audioHInput.value || 0));
    const m = Math.max(0, Number(audioMInput.value || 0));
    audioEndMinutes = Math.min(audioTotal, Math.round(h * 60 + m));
    endPage = Math.min(totP, Math.max(startPage, Math.round((audioEndMinutes / audioTotal) * totP)));
  } else {
    endPage = Number(pageInput ? pageInput.value : startPage);
  }

  const totalSec = getTimerSeconds();
  const durationMin = Math.max(0.5, Math.round((totalSec / 60) * 100) / 100);
  const isFocused = book && book.format === "Audio" ? false : (state.timer.isFocused !== false);

  if (book) {
    if (endPage > book.current_page) book.current_page = endPage;
    if (audioEndMinutes !== null && audioEndMinutes > Number(book.audio_current_minutes || 0)) {
      book.audio_current_minutes = audioEndMinutes;
    }
  }
  const pagesRead = Math.max(0, endPage - startPage);
  state.sessions.unshift({
    id: Date.now(),
    book_id: bookId,
    book_title: book ? book.title : "",
    book_cover: book ? book.cover_url : "",
    start_time: new Date().toISOString(),
    duration_minutes: Math.round(durationMin * 10) / 10,
    start_page: startPage,
    end_page: endPage,
    pages_read: pagesRead,
    pages_per_hour: Math.round((pagesRead / durationMin) * 600) / 10,
    is_focused: isFocused
  });

  state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, isFocused: state.timer.isFocused };
  saveLocalTimer();
  saveLocalCache();
  renderReadingView();

  try {
    setSyncStatus(true, "Enregistrement...");
    await apiCall("add_session", {
      book_id: bookId,
      start_page: startPage,
      end_page: endPage,
      duration_minutes: durationMin,
      is_focused: isFocused,
      audio_end_minutes: audioEndMinutes
    });
    await window.syncFromServer();
    const reachedEnd = useAudioTracking ? (audioEndMinutes !== null && audioEndMinutes >= audioTotal) : (endPage >= totP);
    if (reachedEnd && book && book.status === "En cours") {
      window.openFinishBookModal(bookId);
    }
  } catch (err) {
    setSyncStatus(false, "Erreur sync");
    alert("Erreur lors de la sauvegarde : " + err.message);
  }
};

setInterval(() => {
  if (state.timer.isRunning && state.activeTab === "reading") {
    const el = document.getElementById("live-timer-digits");
    if (el) el.textContent = formatHMS(getTimerSeconds());
  }
}, 1000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.activeTab === "reading") {
    const el = document.getElementById("live-timer-digits");
    if (el) el.textContent = formatHMS(getTimerSeconds());
  }
});

// ==========================================
// 2. VUE BIBLIOTHÈQUE
// ==========================================
function renderSagasResultsHtml(resultsEl) {
  const q = state.libSearch.toLowerCase().trim();
  const subTarget = state.libSubgenre && state.libSubgenre !== "Tous" ? state.libSubgenre.toLowerCase() : "";

  const sagaMap = {};
  for (const b of state.books) {
    const sName = (b.series_name || "").trim();
    if (!sName) continue;
    const key = sName.toLowerCase();
    if (!sagaMap[key]) sagaMap[key] = { name: sName, books: [] };
    sagaMap[key].books.push(b);
  }

  let sagas = Object.values(sagaMap).map((sg) => {
    sg.books.sort((a, b) => Number(a.series_volume || 999) - Number(b.series_volume || 999));
    const finished = sg.books.filter((b) => b.status === "Terminé").length;
    const inProgress = sg.books.some((b) => b.status === "En cours");
    const rated = sg.books.map((b) => Number(b.rating_global || 0)).filter((r) => r > 0);
    const avgRating = rated.length > 0 ? rated.reduce((a, b) => a + b, 0) / rated.length : null;
    const author = sg.books[0] ? sg.books[0].author : "";
    const bookIds = new Set(sg.books.map((b) => b.id));
    const notesCount = state.notes.filter((n) => bookIds.has(Number(n.book_id))).length;

    // Détection simple de trous de numérotation (ex: T.1 et T.3 possédés -> T.2 manquant)
    const intVols = sg.books
      .map((b) => Number(b.series_volume || 0))
      .filter((v) => Number.isInteger(v) && v >= 1 && v <= 50);
    const maxVol = intVols.length > 0 ? Math.max(...intVols) : 0;
    const volSet = new Set(intVols);
    const missingVols = [];
    for (let v = 1; v < maxVol; v++) {
      if (!volSet.has(v)) missingVols.push(v);
    }

    return { ...sg, finished, total: sg.books.length, inProgress, avgRating, author, notesCount, missingVols };
  });

  if (subTarget) {
    sagas = sagas.filter((sg) =>
      sg.books.some((b) => (b.fantasy_subgenres || []).some((s) => s.toLowerCase() === subTarget))
    );
  }
  if (q) {
    sagas = sagas.filter(
      (sg) =>
        sg.name.toLowerCase().includes(q) ||
        sg.author.toLowerCase().includes(q) ||
        sg.books.some((b) => (b.title || "").toLowerCase().includes(q))
    );
  }

  sagas.sort((a, b) => {
    if (a.inProgress !== b.inProgress) return a.inProgress ? -1 : 1;
    const aDone = a.finished === a.total ? 1 : 0;
    const bDone = b.finished === b.total ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    return b.total - a.total;
  });

  const statusEmoji = {
    "Terminé": "✅",
    "En cours": "📖",
    "Bibliothèque": "📚",
    "Wishlist": "💫",
    "DNF": "❌"
  };

  const html = sagas
    .map((sg) => {
      const pct = Math.round((sg.finished / Math.max(1, sg.total)) * 100);
      const cover = sg.books.find((b) => b.cover_url)?.cover_url || "";
      const safeName = escapeHtml(sg.name).replace(/'/g, "\\'");
      return `
        <div class="card" style="padding:12px;margin-bottom:10px;border-color:${sg.inProgress ? "rgba(99,102,241,0.5)" : "var(--border)"};">
          <div style="display:flex;gap:10px;align-items:flex-start;cursor:pointer;" onclick="window.openSagaDetailModal('${safeName}')">
            ${cover
              ? `<img src="${escapeHtml(cover)}" style="width:46px;height:68px;object-fit:cover;border-radius:6px;flex-shrink:0;" />`
              : `<div style="width:46px;height:68px;background:#334155;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0;">🐉</div>`
            }
            <div style="flex:1;min-width:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <div style="font-weight:800;font-size:0.96rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(sg.name)}</div>
                ${sg.avgRating ? `<span style="color:#FBBF24;font-size:0.78rem;font-weight:700;flex-shrink:0;">⭐ ${sg.avgRating.toFixed(2).replace(/\.?0+$/, "")}</span>` : ""}
              </div>
              <div style="font-size:0.78rem;color:var(--muted);margin-bottom:5px;display:flex;justify-content:space-between;gap:6px;">
                <span>${escapeHtml(sg.author)} • <b>${sg.finished}/${sg.total}</b> lu(s)</span>
                <span style="color:var(--primary-light);font-weight:600;flex-shrink:0;">Toute la saga ▸</span>
              </div>
              <div class="progress-track" style="height:5px;"><div class="progress-fill" style="width:${pct}%;background:${pct === 100 ? "#10B981" : "var(--primary)"};"></div></div>
              ${sg.missingVols.length > 0 ? `<div style="font-size:0.71rem;color:#FBBF24;margin-top:4px;">⚠️ Tome(s) manquant(s) : ${sg.missingVols.map((v) => "T." + v).join(", ")}</div>` : ""}
            </div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:9px;align-items:center;">
            ${sg.books.map((b) => {
              const col = STATUS_COLORS[b.status] || "#64748B";
              const volLbl = b.series_volume ? `T.${b.series_volume}` : b.title.slice(0, 12);
              return `<button class="btn" style="padding:3px 8px;font-size:0.73rem;border-color:${col}66;background:${col}18;color:var(--text);" onclick="window.openBookDetailModal(${b.id}, 'info')">${statusEmoji[b.status] || "📖"} ${escapeHtml(volLbl)}</button>`;
            }).join("")}
            ${sg.notesCount > 0 ? `<button class="btn" style="padding:3px 8px;font-size:0.73rem;color:#E879F9;border-color:rgba(232,121,249,0.4);margin-left:auto;" onclick="window.openSagaNotesModal('${safeName}', 9999)">🧠 Notes (${sg.notesCount})</button>` : ""}
          </div>
        </div>
      `;
    })
    .join("");

  resultsEl.innerHTML = `
    <div style="font-size:0.78rem;color:var(--muted);margin-bottom:10px;"><b>${sagas.length}</b> saga(s) suivie(s)</div>
    ${html || `<div style="text-align:center;color:var(--muted);padding:30px;">Aucune saga trouvée. Renseignez le champ « Série / Saga » sur vos livres !</div>`}
  `;
}

let currentSagaExternalVolumes = [];
let currentSagaModalName = "";

function renderSagaDetailTimeline(seriesName, externalVolumes = [], loadingExternal = false) {
  const target = String(seriesName || "").toLowerCase();
  const ownedBooks = state.books
    .filter((b) => b.series_name && b.series_name.toLowerCase() === target)
    .sort((a, b) => Number(a.series_volume || 999) - Number(b.series_volume || 999));

  const author = ownedBooks[0] ? ownedBooks[0].author : "";
  const baseGenres = (ownedBooks[0] && ownedBooks[0].genres) || [];
  const baseSubg = (ownedBooks[0] && ownedBooks[0].fantasy_subgenres) || [];

  // Fusionne mes tomes + les tomes parus détectés en ligne
  const rows = [];
  const ownedVols = new Set();
  const ownedTitles = new Set();

  for (const b of ownedBooks) {
    if (b.series_volume) ownedVols.add(String(Number(b.series_volume)));
    ownedTitles.add((b.title || "").toLowerCase().trim());
    rows.push({ kind: "owned", vol: Number(b.series_volume || 999), book: b });
  }

  currentSagaExternalVolumes = [];
  for (const ev of externalVolumes || []) {
    const vKey = ev.series_volume ? String(Number(ev.series_volume)) : "";
    const tKey = (ev.title || "").toLowerCase().trim();
    if ((vKey && ownedVols.has(vKey)) || (tKey && ownedTitles.has(tKey))) continue;
    const extIdx = currentSagaExternalVolumes.length;
    currentSagaExternalVolumes.push({
      ...ev,
      series_name: seriesName,
      author: ev.author || author,
      genres: baseGenres,
      fantasy_subgenres: baseSubg
    });
    rows.push({ kind: "missing", vol: Number(ev.series_volume || 999), ext: ev, extIdx });
  }

  rows.sort((a, b) => a.vol - b.vol);

  const cardsHtml = rows
    .map((r) => {
      if (r.kind === "owned") {
        const b = r.book;
        const col = STATUS_COLORS[b.status] || "#64748B";
        return `
          <div onclick="window.openBookDetailModal(${b.id}, 'info', true)" style="cursor:pointer;display:flex;gap:10px;align-items:center;background:rgba(30,41,59,0.75);padding:9px 10px;border-radius:10px;border:1px solid ${col}55;">
            ${b.cover_url
              ? `<img src="${escapeHtml(b.cover_url)}" style="width:42px;height:62px;object-fit:cover;border-radius:5px;flex-shrink:0;" />`
              : `<div style="width:42px;height:62px;background:#334155;border-radius:5px;display:flex;align-items:center;justify-content:center;">📖</div>`
            }
            <div style="flex:1;min-width:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:2px;">
                <span style="font-size:0.73rem;font-weight:700;color:var(--primary-light);">${b.series_volume ? `Tome ${b.series_volume}` : "Hors-série"}</span>
                <span class="status-badge" style="background:${col}22;color:${col};border:1px solid ${col}55;">${escapeHtml(b.status)}</span>
              </div>
              <div style="font-weight:700;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.title)}</div>
              <div style="font-size:0.74rem;color:var(--muted);margin-top:2px;">
                ${b.page_count} p.${b.rating_global ? ` • ⭐ ${Number(b.rating_global).toFixed(2).replace(/\.?0+$/, "")}/5` : ""}
              </div>
            </div>
          </div>
        `;
      } else {
        const ev = r.ext;
        return `
          <div style="display:flex;gap:10px;align-items:center;background:rgba(15,23,42,0.5);padding:9px 10px;border-radius:10px;border:1px dashed rgba(148,163,184,0.45);">
            ${ev.cover_url
              ? `<img src="${escapeHtml(ev.cover_url)}" style="width:42px;height:62px;object-fit:cover;border-radius:5px;flex-shrink:0;opacity:0.85;" />`
              : `<div style="width:42px;height:62px;background:#1e293b;border-radius:5px;display:flex;align-items:center;justify-content:center;opacity:0.7;">📘</div>`
            }
            <div style="flex:1;min-width:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:2px;">
                <span style="font-size:0.73rem;font-weight:700;color:#94A3B8;">Tome ${ev.series_volume}</span>
                <span class="status-badge" style="background:rgba(148,163,184,0.16);color:#CBD5E1;border:1px solid rgba(148,163,184,0.35);">🆕 Pas dans ma liste</span>
              </div>
              <div style="font-weight:700;font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#E2E8F0;">${escapeHtml(ev.title)}</div>
              <div style="font-size:0.72rem;color:var(--muted);margin-top:2px;">
                ${ev.page_count ? `${ev.page_count} p.` : ""}${ev.popularity_score ? `${ev.page_count ? " • " : ""}⭐ ${ev.popularity_score}/5` : ""}${ev.publication_year ? ` • ${ev.publication_year}` : ""}
              </div>
              <div style="display:flex;gap:6px;margin-top:6px;">
                <button class="btn" style="padding:3px 8px;font-size:0.72rem;color:#E879F9;border-color:rgba(232,121,249,0.4);" onclick="window.quickAddSagaVolume(${r.extIdx}, 'Wishlist')">💫 + Wishlist</button>
                <button class="btn" style="padding:3px 8px;font-size:0.72rem;color:#38BDF8;border-color:rgba(56,189,248,0.4);" onclick="window.quickAddSagaVolume(${r.extIdx}, 'Bibliothèque')">📚 + À lire</button>
              </div>
            </div>
          </div>
        `;
      }
    })
    .join("");

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <div>
        <h3 style="margin:0;">🐉 ${escapeHtml(seriesName)}</h3>
        <div style="font-size:0.78rem;color:var(--muted);">${escapeHtml(author)} • ${ownedBooks.length} dans ma biblio${externalVolumes.length > 0 ? ` • ${rows.length} tome(s) au total` : ""}</div>
      </div>
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
    </div>
    ${loadingExternal ? `<div style="font-size:0.76rem;color:var(--primary-light);margin-bottom:8px;">⏳ Recherche des autres tomes parus (BnF / Goodreads)...</div>` : ""}
    <div style="display:grid;gap:8px;margin-top:8px;">
      ${cardsHtml}
    </div>
  `;
}

window.openSagaDetailModal = async function (seriesName) {
  currentSagaModalName = seriesName;
  const target = String(seriesName || "").toLowerCase();
  const firstBook = state.books.find((b) => b.series_name && b.series_name.toLowerCase() === target);
  const author = firstBook ? firstBook.author : "";

  openModal(renderSagaDetailTimeline(seriesName, [], true));

  try {
    const res = await apiCall("saga_volumes", { series_name: seriesName, author });
    if (currentSagaModalName === seriesName) {
      const box = document.getElementById("modal-content");
      if (box) box.innerHTML = renderSagaDetailTimeline(seriesName, (res && res.volumes) || [], false);
    }
  } catch {
    if (currentSagaModalName === seriesName) {
      const box = document.getElementById("modal-content");
      if (box) box.innerHTML = renderSagaDetailTimeline(seriesName, [], false);
    }
  }
};

window.quickAddSagaVolume = async function (extIdx, targetStatus = "Wishlist") {
  const ev = currentSagaExternalVolumes[extIdx];
  if (!ev) return;
  setSyncStatus(true, "Ajout...");
  try {
    await apiCall("add_book", {
      isbn: ev.isbn || null,
      title: ev.title,
      author: ev.author || "Auteur inconnu",
      series_name: ev.series_name,
      series_volume: ev.series_volume || null,
      publication_year: ev.publication_year || null,
      page_count: ev.page_count || 320,
      popularity_score: ev.popularity_score || null,
      cover_url: ev.cover_url || null,
      genres: ev.genres || [],
      fantasy_subgenres: ev.fantasy_subgenres || [],
      status: targetStatus
    });
    await window.syncFromServer();
    await window.openSagaDetailModal(ev.series_name);
  } catch (e) {
    setSyncStatus(false, "Erreur");
    alert("Erreur lors de l'ajout : " + e.message);
  }
};

window.openSagaNotesModal = function (seriesName, maxVolume = 9999) {
  const target = String(seriesName || "").toLowerCase();
  const sagaBooks = state.books
    .filter(
      (b) =>
        b.series_name &&
        b.series_name.toLowerCase() === target &&
        (maxVolume >= 9999 || (Number(b.series_volume || 0) > 0 && Number(b.series_volume) < maxVolume))
    )
    .sort((a, b) => Number(a.series_volume || 0) - Number(b.series_volume || 0));

  const sections = sagaBooks
    .map((b) => {
      const bNotes = state.notes.filter((n) => Number(n.book_id) === b.id);
      if (bNotes.length === 0) return "";
      return `
        <div style="margin-bottom:12px;">
          <div style="font-weight:700;font-size:0.84rem;color:var(--primary-light);margin-bottom:4px;">
            📖 ${b.series_volume ? `Tome ${b.series_volume} — ` : ""}${escapeHtml(b.title)}
          </div>
          ${bNotes.map((n) => `
            <div style="background:rgba(15,23,42,0.6);padding:7px 9px;border-radius:8px;border:1px solid var(--border);margin-bottom:5px;font-size:0.8rem;">
              <b style="color:#E879F9;">${escapeHtml(n.note_type)}</b> ${n.page_number ? `<span style="color:var(--muted);">(p. ${n.page_number})</span>` : ""}<br/>
              <span>${escapeHtml(n.content)}</span>
            </div>
          `).join("")}
        </div>
      `;
    })
    .filter(Boolean)
    .join("");

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <h3 style="margin:0;">🧠 Notes — ${escapeHtml(seriesName)}</h3>
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
    </div>
    ${sections || `<div style="color:var(--muted);font-size:0.84rem;">Aucune note enregistrée sur les tomes précédents.</div>`}
  `);
};

let palPickerState = { duration: "all", genre: "all", sagaOnly: false, highRated: false, picks: [] };

function computePalPickerPool() {
  const { refFocusSpeed } = computeSpeeds();
  const speed = refFocusSpeed > 0 ? refFocusSpeed : 45;
  const startedSagas = new Set(
    state.books
      .filter((b) => b.series_name && (b.status === "Terminé" || b.status === "En cours"))
      .map((b) => b.series_name.toLowerCase())
  );

  let pool = state.books.filter((b) => normalizeBookStatus(b.status) === "Bibliothèque" && b.format !== "Magazine / Revue");
  if (palPickerState.duration !== "all") {
    pool = pool.filter((b) => {
      const isAudio = /audio/i.test(b.format || "") && Number(b.audio_duration_minutes || 0) > 0;
      if (isAudio) {
        const hrs = Number(b.audio_duration_minutes) / 60;
        if (palPickerState.duration === "short") return hrs < 7;
        if (palPickerState.duration === "medium") return hrs >= 7 && hrs < 12;
        if (palPickerState.duration === "long") return hrs >= 12 && hrs < 18;
        if (palPickerState.duration === "pave") return hrs >= 18;
        return true;
      }
      const p = Number(b.page_count || 300);
      if (palPickerState.duration === "short") return p < 300;
      if (palPickerState.duration === "medium") return p >= 300 && p < 500;
      if (palPickerState.duration === "long") return p >= 500 && p < 800;
      if (palPickerState.duration === "pave") return p >= 800;
      return true;
    });
  }
  if (palPickerState.genre !== "all") {
    pool = pool.filter((b) => (b.genres || []).some((g) => g.toLowerCase() === palPickerState.genre.toLowerCase()));
  }
  if (palPickerState.sagaOnly) {
    pool = pool.filter((b) => b.series_name && startedSagas.has(b.series_name.toLowerCase()));
  }
  if (palPickerState.highRated) {
    pool = pool.filter((b) => Number(b.popularity_score || 0) >= 4.0);
  }
  return { pool, speed, startedSagas };
}

function runPalPickerDraw(redraw = true) {
  const { pool, speed, startedSagas } = computePalPickerPool();
  if (redraw || palPickerState.picks.length === 0) {
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    palPickerState.picks = shuffled.slice(0, 3);
  } else {
    palPickerState.picks = palPickerState.picks
      .map((old) => state.books.find((b) => b.id === old.id))
      .filter(Boolean);
  }
  return { totalMatches: pool.length, speed, startedSagas };
}

window.openPalPickerModal = function (redraw = true) {
  const { totalMatches, speed, startedSagas } = runPalPickerDraw(redraw);
  const palGenres = Array.from(
    new Set(
      state.books
        .filter((b) => normalizeBookStatus(b.status) === "Bibliothèque")
        .flatMap((b) => b.genres || [])
        .filter(Boolean)
    )
  ).sort();

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h3 style="margin:0;">🎲 Piocheur de PAL</h3>
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
    </div>
    <div style="font-size:0.8rem;color:var(--muted);margin:6px 0 10px;">
      Choisissez votre humeur : StaTome pioche 3 candidats dans votre bibliothèque « À lire ».
    </div>

    <div class="grid-2" style="gap:8px;margin-bottom:8px;">
      <div>
        <label style="margin-top:0;">📏 Taille du livre</label>
        <select onchange="window.updatePalPickerFilter('duration', this.value)">
          <option value="all" ${palPickerState.duration === "all" ? "selected" : ""}>Peu importe</option>
          <option value="short" ${palPickerState.duration === "short" ? "selected" : ""}>⚡ Court (&lt; 300 p.)</option>
          <option value="medium" ${palPickerState.duration === "medium" ? "selected" : ""}>📖 Moyen (300–499 p.)</option>
          <option value="long" ${palPickerState.duration === "long" ? "selected" : ""}>📚 Long (500–799 p.)</option>
          <option value="pave" ${palPickerState.duration === "pave" ? "selected" : ""}>🧱 Pavé (800+ p.)</option>
        </select>
      </div>
      <div>
        <label style="margin-top:0;">📚 Genre</label>
        <select onchange="window.updatePalPickerFilter('genre', this.value)">
          <option value="all" ${palPickerState.genre === "all" ? "selected" : ""}>Tous les genres</option>
          ${palGenres.map((g) => `<option value="${escapeHtml(g)}" ${palPickerState.genre === g ? "selected" : ""}>${escapeHtml(g)}</option>`).join("")}
        </select>
      </div>
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px;font-size:0.8rem;">
      <label style="display:flex;align-items:center;gap:5px;margin:0;cursor:pointer;color:var(--text);">
        <input type="checkbox" ${palPickerState.sagaOnly ? "checked" : ""} onchange="window.updatePalPickerFilter('sagaOnly', this.checked)" />
        🐉 Suite de saga commencée
      </label>
      <label style="display:flex;align-items:center;gap:5px;margin:0;cursor:pointer;color:var(--text);">
        <input type="checkbox" ${palPickerState.highRated ? "checked" : ""} onchange="window.updatePalPickerFilter('highRated', this.checked)" />
        ⭐ Pépite (≥ 4.0/5)
      </label>
    </div>

    <div style="font-size:0.76rem;color:var(--muted);margin-bottom:8px;">
      <b>${totalMatches}</b> livre(s) éligible(s) dans votre PAL :
    </div>

    <div style="display:grid;gap:10px;margin-bottom:12px;">
      ${palPickerState.picks.length > 0
        ? palPickerState.picks.map((b) => {
            const est = formatHoursMinutes(Number(b.page_count || 300) / speed);
            const isSagaCont = b.series_name && startedSagas.has(b.series_name.toLowerCase());
            const vibeBadges = [
              ...(b.genres || []).slice(0, 1).map((g) => `<span class="meta-tag meta-tag-genre">${escapeHtml(g)}</span>`),
              ...(b.fantasy_subgenres || []).slice(0, 1).map((s) => `<span class="meta-tag meta-tag-sub">${escapeHtml(s)}</span>`),
              ...(b.tags || []).slice(0, 2).map((t) => `<span class="meta-tag">${escapeHtml(t)}</span>`)
            ].join("");
            const sumHtml = renderSummarySlotContent(b, `pal-${b.id}`, "clamped-3", true);
            return `
              <div style="background:rgba(15,23,42,0.68);padding:10px;border-radius:12px;border:1px solid var(--border);">
                <div style="display:flex;gap:10px;align-items:center;">
                  <div onclick="window.openBookDetailModal(${b.id}, 'info', true)" style="cursor:pointer;display:flex;gap:10px;align-items:center;flex:1;min-width:0;">
                    ${b.cover_url
                      ? `<img src="${escapeHtml(b.cover_url)}" style="width:46px;height:69px;object-fit:cover;border-radius:6px;flex-shrink:0;" />`
                      : `<div style="width:46px;height:69px;background:#334155;border-radius:6px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">📖</div>`
                    }
                    <div style="flex:1;min-width:0;">
                      <div style="font-weight:700;font-size:0.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.title)}</div>
                      <div style="font-size:0.76rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                        ${escapeHtml(b.author)}${b.series_name ? ` • ${escapeHtml(b.series_name)}${b.series_volume ? ` #${b.series_volume}` : ""}` : ""}
                      </div>
                      <div style="font-size:0.72rem;color:#38BDF8;margin-top:3px;">
                        📏 ${b.page_count} p. (~${est})${b.popularity_score ? ` • ⭐ ${b.popularity_score}` : ""}${isSagaCont ? " • 🐉 Suite" : ""}
                      </div>
                    </div>
                  </div>
                  <button class="btn btn-success" style="padding:6px 10px;font-size:0.76rem;flex-shrink:0;" onclick="window.startPickedBook(${b.id})">▶️ Lire</button>
                </div>
                ${vibeBadges ? `<div class="book-sheet-badges" style="margin:7px 0 0;">${vibeBadges}</div>` : ""}
                <div id="pal-summary-slot-${b.id}" style="margin-top:${sumHtml ? "7px" : "0"};">${sumHtml}</div>
              </div>
            `;
          }).join("")
        : `<div style="text-align:center;color:var(--muted);padding:18px;font-size:0.83rem;">Aucun livre « À lire » ne correspond à ces critères. Essayez d'élargir un filtre !</div>`
      }
    </div>

    <button class="btn btn-primary" style="width:100%;padding:11px;" onclick="window.openPalPickerModal(true)">
      🔀 Repiocher 3 autres livres
    </button>
  `);

  for (const b of palPickerState.picks) {
    if (!b.summary) ensureBookSummary(b.id);
  }
};

window.updatePalPickerFilter = function (key, val) {
  palPickerState[key] = val;
  window.openPalPickerModal(true);
};

window.startPickedBook = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  book.status = "En cours";
  if (!book.started_at) book.started_at = localDateKey(new Date());
  state.selectedBookId = book.id;
  saveLocalCache();
  window.closeModal();
  window.switchTab("reading");
  try {
    await apiCall("update_book", { book_id: book.id, data: { status: "En cours", started_at: book.started_at } });
  } catch (e) {
    console.warn("startPickedBook sync warning:", e);
  }
};

function renderLibraryResultsOnly() {
  const resultsEl = document.getElementById("lib-results-box");
  if (!resultsEl) return;
  if (state.libViewMode === "sagas") {
    renderSagasResultsHtml(resultsEl);
    return;
  }
  const curMonth = localMonthKey(new Date());

  let filtered = state.books.filter((b) => {
    const st = normalizeBookStatus(b.status);
    if (state.libFilter === "En cours") return st === "En cours";
    if (state.libFilter === "À lire") return st === "Bibliothèque";
    if (state.libFilter === "PAL du mois") return b.pal_month === curMonth;
    if (state.libFilter === "Terminé") return st === "Terminé";
    if (state.libFilter === "Wishlist") return st === "Wishlist";
    if (state.libFilter === "DNF") return st === "DNF";
    if (state.libFilter === "🤝 Prêtés") return Boolean((b.loaned_to || "").trim());
    return true;
  });

  if (state.libGenre && state.libGenre !== "Tous") {
    const gTarget = state.libGenre.toLowerCase();
    filtered = filtered.filter((b) => (b.genres || []).some((g) => g.toLowerCase() === gTarget));
  }

  if (state.libSubgenre && state.libSubgenre !== "Tous") {
    const target = state.libSubgenre.toLowerCase();
    filtered = filtered.filter((b) =>
      (b.fantasy_subgenres || []).some((s) => s.toLowerCase() === target)
    );
  }

  if (state.libTrope && state.libTrope !== "Tous") {
    const tTarget = state.libTrope.toLowerCase();
    filtered = filtered.filter((b) =>
      (b.tags || []).some((t) => t.toLowerCase() === tTarget)
    );
  }

  if (state.libSearch.trim()) {
    const q = state.libSearch.toLowerCase().trim();
    filtered = filtered.filter(
      (b) =>
        (b.title || "").toLowerCase().includes(q) ||
        (b.author || "").toLowerCase().includes(q) ||
        (b.series_name || "").toLowerCase().includes(q) ||
        (b.fantasy_subgenre || "").toLowerCase().includes(q) ||
        (b.genres || []).some((g) => g.toLowerCase().includes(q)) ||
        (b.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }

  // Tri de la bibliothèque
  filtered = [...filtered].sort((a, b) => {
    if (state.libSort === "finished") {
      return String(b.finished_at || "").localeCompare(String(a.finished_at || "")) || (Number(b.id) - Number(a.id));
    }
    if (state.libSort === "rating") {
      return (Number(b.rating_global || 0) - Number(a.rating_global || 0)) || (Number(b.id) - Number(a.id));
    }
    if (state.libSort === "pages_desc") {
      return (Number(b.page_count || 0) - Number(a.page_count || 0));
    }
    if (state.libSort === "pages_asc") {
      return (Number(a.page_count || 0) - Number(b.page_count || 0));
    }
    if (state.libSort === "title") {
      return String(a.title || "").localeCompare(String(b.title || ""), "fr");
    }
    if (state.libSort === "author") {
      return String(a.author || "").localeCompare(String(b.author || ""), "fr");
    }
    return Number(b.id) - Number(a.id);
  });

  const cardsHtml = filtered
    .map((b) => {
      const st = normalizeBookStatus(b.status);
      const col = STATUS_COLORS[st] || "#64748B";
      const curP = Number(b.current_page || 0);
      const totP = Math.max(Number(b.page_count || 1), 1);
      const pct = Math.min(100, Math.round((curP / totP) * 100));
      const cover = b.cover_url
        ? `<img src="${escapeHtml(b.cover_url)}" style="width:64px;height:96px;object-fit:cover;border-radius:8px;flex-shrink:0;" />`
        : `<div style="width:64px;height:96px;background:#334155;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:1.4rem;flex-shrink:0;">📖</div>`;
      const rating = b.rating_global ? `<span style="color:#FBBF24;font-size:0.78rem;font-weight:700;flex-shrink:0;">⭐ ${Number(b.rating_global).toFixed(2).replace(/\.?0+$/, "")}/5</span>` : "";
      const series = b.series_name
        ? `<div style="font-size:0.75rem;color:var(--primary-light);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.series_name)}${b.series_volume ? ` • T.${b.series_volume}` : ""}</div>`
        : "";
      const subgLine = (b.fantasy_subgenres && b.fantasy_subgenres.length > 0)
        ? `<div style="font-size:0.71rem;color:#E879F9;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">✨ ${escapeHtml(b.fantasy_subgenres.join(" • "))}</div>`
        : "";
      const rereadTag = Array.isArray(b.read_history) && b.read_history.length > 0
        ? `<span style="margin-left:5px;font-size:0.68rem;font-weight:700;color:#38BDF8;">🔁 ×${b.read_history.length + (st === "Terminé" ? 1 : 0)}</span>`
        : "";
      const loanLine = (b.loaned_to || "").trim()
        ? `<div style="font-size:0.71rem;color:#FBBF24;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">🤝 Prêté à ${escapeHtml(b.loaned_to)}${b.loaned_at ? ` (${b.loaned_at.split("-").reverse().slice(0, 2).join("/")})` : ""}</div>`
        : "";
      const isMag = b.format === "Magazine / Revue";
      const magIssues = Array.isArray(b.magazine_issues) ? b.magazine_issues : [];
      const magDone = magIssues.filter((i) => i.status === "Terminé").length;
      const magInProg = magIssues.filter((i) => i.status === "En cours").length;
      const magHs = magIssues.filter((i) => i.is_hs).length;
      const magRel = isMag ? computeMagazineReleaseStatus(b) : { active: false };
      const magRelBadge = magRel.status === "suspect"
        ? `<span class="status-badge" style="background:rgba(244,63,94,0.18);color:#FB7185;border:1px solid rgba(244,63,94,0.5);margin-left:4px;">⚠️ N° ${magRel.suspectNumber} ? (actuel ~${magRel.currentEstNum})</span>`
        : (magRel.status === "due"
          ? `<span class="status-badge" style="background:rgba(245,158,11,0.2);color:#FBBF24;border:1px solid rgba(245,158,11,0.55);margin-left:4px;">🔔 ${magRel.nextNumber ? `N° ${magRel.nextNumber} ?` : "Nouveau n° ?"}</span>`
          : (magRel.status === "up_to_date"
            ? `<span class="status-badge" style="background:rgba(52,211,153,0.16);color:#34D399;border:1px solid rgba(52,211,153,0.45);margin-left:4px;">✅ À jour</span>`
            : ""));
      const footer = isMag
        ? `<div style="font-size:0.72rem;color:#FBBF24;margin-top:4px;">📰 ${magIssues.length} numéro(s)${magIssues.length > 0 ? ` • ${magDone} lu(s)${magInProg ? ` • ${magInProg} en cours` : ""}${magHs ? ` • ${magHs} HS` : ""}` : " — cliquez pour gérer"}</div>`
        : (st === "En cours"
          ? `<div class="progress-track" style="height:5px;margin-top:7px;"><div class="progress-fill" style="width:${pct}%"></div></div>
             <div style="font-size:0.72rem;color:var(--muted);margin-top:3px;">${curP} / ${totP} p. (${pct}%)</div>`
          : `<div style="font-size:0.72rem;color:var(--muted);margin-top:4px;">${totP} p.${b.pal_month ? ` • 🎯 PAL ${formatMonthYearFrench(b.pal_month)}` : ""}</div>`);

      return `
        <div class="lib-card" onclick="window.openBookDetailModal(${b.id}, '${isMag ? "issues" : "info"}')">
          ${cover}
          <div style="flex:1;min-width:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;gap:4px;">
              <div style="display:flex;flex-wrap:wrap;gap:3px;align-items:center;min-width:0;">
                <span class="status-badge" style="background:${col}22;color:${col};border:1px solid ${col}55;">${escapeHtml(st)}</span>
                ${rereadTag}${magRelBadge}
              </div>
              ${rating}
            </div>
            <div style="font-weight:700;font-size:0.95rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.title)}</div>
            <div style="font-size:0.8rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.author)}</div>
            ${series}
            ${subgLine}
            ${loanLine}
            ${footer}
          </div>
        </div>
      `;
    })
    .join("");

  const showPickerHint = ["Tous", "À lire", "PAL du mois"].includes(state.libFilter);
  resultsEl.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <span style="font-size:0.78rem;color:var(--muted);"><b>${filtered.length}</b> livre(s)</span>
      ${showPickerHint ? `<button class="btn" style="padding:5px 10px;font-size:0.75rem;color:var(--primary-light);border-color:rgba(129,140,248,0.4);" onclick="window.openPalPickerModal(true)">🎲 Que lire maintenant ?</button>` : ""}
    </div>
    <div class="lib-grid">
      ${cardsHtml || `<div style="text-align:center;color:var(--muted);padding:30px;">Aucun livre ne correspond à vos filtres.</div>`}
    </div>
  `;
  autoProbeMissingMagazineAnchors(filtered);
}

function renderLibraryView() {
  const el = document.getElementById("view-library");
  const isSagas = state.libViewMode === "sagas";
  const hasLoaned = state.books.some((b) => Boolean((b.loaned_to || "").trim()));
  const pills = ["Tous", "En cours", "À lire", "PAL du mois", ...(hasLoaned ? ["🤝 Prêtés"] : []), "Terminé", "Wishlist", "DNF"];
  const sagaCount = new Set(state.books.map((b) => (b.series_name || "").trim().toLowerCase()).filter(Boolean)).size;
  const activeAdvCount =
    (state.libSort !== "recent" ? 1 : 0) +
    (state.libGenre !== "Tous" ? 1 : 0) +
    (state.libSubgenre !== "Tous" ? 1 : 0) +
    (state.libTrope !== "Tous" ? 1 : 0);

  // Tropes réellement présents dans la bibliothèque (+ liste officielle)
  const usedTropes = Array.from(
    new Set(
      state.books.flatMap((b) => Array.isArray(b.tags) ? b.tags.map((t) => t.trim()).filter(Boolean) : [])
    )
  ).sort((a, b) => a.localeCompare(b, "fr"));
  const tropeOptions = usedTropes.length > 0 ? usedTropes : VALID_BOOK_TROPES;

  if (!document.getElementById("lib-search-input")) {
    el.innerHTML = `
      <div id="lib-mode-switch"></div>
      <div id="lib-toolbar-row" style="display:flex;gap:6px;margin-bottom:10px;">
        <input type="search" id="lib-search-input" placeholder="🔍 Titre, auteur, saga, trope..." value="${escapeHtml(state.libSearch)}" oninput="window.setLibSearch(this.value)" />
        <button id="lib-adv-btn" class="btn" style="padding:10px 12px;flex-shrink:0;font-size:0.8rem;" onclick="window.toggleLibAdv()">⚙️ Filtres</button>
      </div>
      <div id="lib-adv-box"></div>
      <div id="lib-pills-box" class="pills-row"></div>
      <div id="lib-results-box"></div>
    `;
  } else {
    const searchInput = document.getElementById("lib-search-input");
    if (searchInput && document.activeElement !== searchInput && searchInput.value !== state.libSearch) {
      searchInput.value = state.libSearch;
    }
  }

  const modeSwitchEl = document.getElementById("lib-mode-switch");
  if (modeSwitchEl) {
    modeSwitchEl.innerHTML = `
      <div class="mode-toggle" style="margin-bottom:10px;">
        <button class="mode-btn ${!isSagas ? "active-focus" : ""}" onclick="window.setLibViewMode('books')">
          📚 Mes Livres (${state.books.length})
        </button>
        <button class="mode-btn ${isSagas ? "active-focus" : ""}" onclick="window.setLibViewMode('sagas')">
          🐉 Mes Sagas (${sagaCount})
        </button>
      </div>
    `;
  }

  const toolbarRow = document.getElementById("lib-toolbar-row");
  if (toolbarRow) toolbarRow.style.display = isSagas ? "none" : "flex";

  const advBtn = document.getElementById("lib-adv-btn");
  if (advBtn) {
    advBtn.innerHTML = activeAdvCount > 0 ? `⚙️ Filtres (${activeAdvCount})` : `⚙️ Tri & Filtres`;
    advBtn.style.borderColor = activeAdvCount > 0 ? "var(--primary-light)" : "";
    advBtn.style.color = activeAdvCount > 0 ? "var(--primary-light)" : "";
  }

  const advEl = document.getElementById("lib-adv-box");
  if (advEl) {
    advEl.innerHTML = (!isSagas && state.libAdvOpen) ? `
      <div class="card" style="padding:12px;margin-bottom:10px;">
        <div class="grid-2">
          <div>
            <label style="margin-top:0;">↕️ Trier par</label>
            <select onchange="window.setLibSort(this.value)">
              <option value="recent" ${state.libSort === "recent" ? "selected" : ""}>Ajout récent</option>
              <option value="finished" ${state.libSort === "finished" ? "selected" : ""}>Date de fin de lecture</option>
              <option value="rating" ${state.libSort === "rating" ? "selected" : ""}>Meilleure note (★)</option>
              <option value="pages_desc" ${state.libSort === "pages_desc" ? "selected" : ""}>Pages (décroissant)</option>
              <option value="pages_asc" ${state.libSort === "pages_asc" ? "selected" : ""}>Pages (croissant)</option>
              <option value="title" ${state.libSort === "title" ? "selected" : ""}>Titre (A → Z)</option>
              <option value="author" ${state.libSort === "author" ? "selected" : ""}>Auteur (A → Z)</option>
            </select>
          </div>
          <div>
            <label style="margin-top:0;">📚 Genre principal</label>
            <select onchange="window.setLibGenre(this.value)">
              <option value="Tous" ${state.libGenre === "Tous" ? "selected" : ""}>Tous les genres</option>
              ${MAIN_GENRES.map((g) => `<option value="${escapeHtml(g)}" ${state.libGenre === g ? "selected" : ""}>${escapeHtml(g)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="grid-2" style="margin-top:8px;">
          <div>
            <label style="margin-top:0;">✨ Sous-genre</label>
            <select onchange="window.setLibSubgenre(this.value)">
              <option value="Tous" ${state.libSubgenre === "Tous" ? "selected" : ""}>Tous les sous-genres</option>
              ${(state.libGenre !== "Tous" ? getSubgenresForGenres(state.libGenre) : ALL_SUBGENRES).map((s) => `<option value="${escapeHtml(s)}" ${state.libSubgenre === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
            </select>
          </div>
          <div>
            <label style="margin-top:0;">🏷️ Trope / Tag</label>
            <select onchange="window.setLibTrope(this.value)">
              <option value="Tous" ${state.libTrope === "Tous" ? "selected" : ""}>Tous les tropes</option>
              ${tropeOptions.map((t) => `<option value="${escapeHtml(t)}" ${state.libTrope === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
            </select>
          </div>
        </div>
        ${activeAdvCount > 0 ? `
          <button class="btn" style="width:100%;margin-top:10px;padding:7px;font-size:0.76rem;" onclick="window.resetLibFilters()">
            ↺ Réinitialiser le tri et les filtres
          </button>
        ` : ""}
      </div>
    ` : "";
  }

  const pillsEl = document.getElementById("lib-pills-box");
  if (pillsEl) {
    pillsEl.style.display = isSagas ? "none" : "flex";
    pillsEl.innerHTML = pills
      .map(
        (p) =>
          `<button class="pill ${state.libFilter === p ? "active" : ""}" onclick="window.setLibFilter('${escapeJsAttr(p)}')">${escapeHtml(p)}</button>`
      )
      .join("");
  }

  renderLibraryResultsOnly();
}

window.setLibViewMode = function (mode) {
  state.libViewMode = mode === "sagas" ? "sagas" : "books";
  renderLibraryView();
};

window.setLibFilter = function (f) {
  state.libFilter = f;
  renderLibraryView();
};

window.setLibSearch = function (q) {
  state.libSearch = q;
  renderLibraryResultsOnly();
};

window.toggleLibAdv = function () {
  state.libAdvOpen = !state.libAdvOpen;
  renderLibraryView();
};

window.setLibSort = function (s) {
  state.libSort = s;
  renderLibraryView();
};

window.setLibGenre = function (g) {
  state.libGenre = g;
  state.libSubgenre = "Tous";
  renderLibraryView();
};

window.setLibSubgenre = function (s) {
  state.libSubgenre = s;
  renderLibraryView();
};

window.setLibTrope = function (t) {
  state.libTrope = t;
  renderLibraryView();
};

window.resetLibFilters = function () {
  state.libSort = "recent";
  state.libGenre = "Tous";
  state.libSubgenre = "Tous";
  state.libTrope = "Tous";
  renderLibraryView();
};

// ==========================================
// 3. VUE AJOUTER UN LIVRE (SCAN CODE-BARRES VIDÉO PAR DÉFAUT !)
// ==========================================
function renderAddView() {
  const el = document.getElementById("view-add");
  const d = state.addDraft;
  const isCam = state.addMode === "camera";
  const curY = new Date().getFullYear();
  const years = ["Aucune"];
  for (let y = curY - 1; y <= curY + 5; y++) years.push(String(y));

  const resultsHtml = state.searchResults
    .map(
      (r, idx) => `
      <div class="lib-card" onclick="window.applyEnrichedBook(${idx})">
        ${r.cover_url ? `<img src="${escapeHtml(r.cover_url)}" style="width:48px;height:72px;object-fit:cover;border-radius:6px;flex-shrink:0;" />` : `<div style="width:48px;height:72px;background:#334155;border-radius:6px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">📖</div>`}
        <div style="flex:1;min-width:0;">
          <div style="font-weight:700;font-size:0.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(r.title)}</div>
          <div style="font-size:0.78rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(r.author)} • ${r.page_count} p.</div>
        </div>
        <span style="color:var(--primary-light);font-weight:700;font-size:0.8rem;flex-shrink:0;">Choisir</span>
      </div>
    `
    )
    .join("");

  const hasDraftBook = Boolean((d.title || "").trim() || state.addFormManualOpen);
  const currentGenreList = String(d.genres || "").split(",").map((x) => x.trim()).filter(Boolean);
  const isAudioDraft = /audio/i.test(d.format || "");

  const formCardHtml = !hasDraftBook ? `
    <div style="display:flex;justify-content:center;align-items:center;gap:14px;flex-wrap:wrap;margin-top:6px;padding:8px 4px;font-size:0.8rem;color:var(--muted);">
      <a href="#" onclick="event.preventDefault();window.openManualBookDraft();" style="color:var(--primary-light);font-weight:700;text-decoration:none;">✍️ Saisir un livre manuellement</a>
      <span>•</span>
      <a href="#" onclick="event.preventDefault();window.openCsvImportModal();" style="color:var(--primary-light);font-weight:700;text-decoration:none;">📥 Importer un CSV</a>
    </div>
  ` : `
    <div class="card">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:10px;">
        <div style="display:flex;gap:12px;align-items:center;min-width:0;">
          ${d.cover_url
            ? `<img src="${escapeHtml(d.cover_url)}" style="width:56px;height:84px;object-fit:cover;border-radius:8px;box-shadow:0 4px 10px rgba(0,0,0,0.4);flex-shrink:0;" />`
            : `<div style="width:56px;height:84px;background:#334155;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:1.4rem;flex-shrink:0;">📖</div>`
          }
          <div style="min-width:0;">
            <div style="font-weight:800;font-size:1rem;">📝 Fiche du livre</div>
            <div style="font-size:0.78rem;color:var(--muted);">Vérifiez l'essentiel avant d'ajouter.</div>
          </div>
        </div>
        <button type="button" class="btn" style="padding:5px 10px;font-size:0.75rem;flex-shrink:0;" onclick="window.resetAddDraft()">↺ Vider</button>
      </div>

      <div class="grid-2">
        <div>
          <label>Titre *</label>
          <input id="add-title" value="${escapeHtml(d.title)}" oninput="window.syncAddDraft()" placeholder="Titre de l'ouvrage" />
        </div>
        <div>
          <label>Auteur *</label>
          <input id="add-author" value="${escapeHtml(d.author)}" oninput="window.syncAddDraft()" placeholder="Nom de l'auteur" />
        </div>
      </div>

      <div class="grid-3">
        <div>
          <label>Pages *</label>
          <input type="number" id="add-pages" value="${escapeHtml(d.page_count)}" oninput="window.syncAddDraft()" />
        </div>
        <div>
          <label>Format</label>
          <select id="add-format" onchange="window.onAddFormatChange()">
            ${BOOK_FORMATS.map((f) => `<option value="${escapeHtml(f)}" ${d.format === f ? "selected" : ""}>${escapeHtml(f)}</option>`).join("")}
          </select>
        </div>
        <div>
          <label>Statut initial</label>
          <select id="add-status" onchange="window.syncAddDraft()">
            ${BOOK_STATUSES.map((s) => `<option value="${escapeHtml(s)}" ${normalizeBookStatus(d.status) === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="grid-2">
        <div>
          <label>Série / Saga (opt.)</label>
          <input id="add-series" value="${escapeHtml(d.series_name)}" oninput="window.syncAddDraft()" placeholder="Nom de la saga" />
        </div>
        <div>
          <label>Tome (opt.)</label>
          <input type="number" step="0.5" id="add-vol" value="${escapeHtml(d.series_volume)}" oninput="window.syncAddDraft()" placeholder="Ex: 1" />
        </div>
      </div>

      <div id="add-audio-dur-row" style="display:${isAudioDraft ? "block" : "none"};margin-top:8px;padding:10px;border-radius:10px;background:rgba(99,102,241,0.1);border:1px solid rgba(99,102,241,0.35);">
        <div style="font-size:0.8rem;font-weight:700;color:var(--primary-light);margin-bottom:6px;">🎧 Durée totale du livre audio (optionnel)</div>
        <div class="grid-2">
          <div>
            <label style="font-size:0.74rem;">Heures</label>
            <input type="number" min="0" id="add-audio-h" value="${escapeHtml(d.audio_duration_hours)}" oninput="window.syncAddDraft()" placeholder="Ex: 14" />
          </div>
          <div>
            <label style="font-size:0.74rem;">Minutes</label>
            <input type="number" min="0" max="59" id="add-audio-m" value="${escapeHtml(d.audio_duration_mins)}" oninput="window.syncAddDraft()" placeholder="Ex: 30" />
          </div>
        </div>
      </div>

      <div id="add-mag-issues-row" style="display:${d.format === "Magazine / Revue" ? "block" : "none"};margin-top:8px;padding:10px;border-radius:10px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.35);">
        <div style="font-size:0.8rem;font-weight:700;color:#FBBF24;margin-bottom:4px;">📰 Numéros & Hors-Séries à suivre (optionnel)</div>
        <div class="grid-2">
          <div>
            <label style="font-size:0.74rem;margin-top:2px;">Numéros / plages / HS</label>
            <input id="add-mag-issues-raw" value="${escapeHtml(d.magazine_issues_raw || "")}" oninput="window.syncAddDraft()" placeholder="Ex: 570-584, HS 12" />
          </div>
          <div>
            <label style="font-size:0.74rem;margin-top:2px;">Statut de ces numéros</label>
            <select id="add-mag-issues-status" onchange="window.syncAddDraft()">
              ${["À lire", "Terminé", "En cours", "Wishlist"].map((st) => `<option value="${st}" ${(d.magazine_issues_status || "À lire") === st ? "selected" : ""}>${st}</option>`).join("")}
            </select>
          </div>
        </div>
        <div style="margin-top:6px;">
          <label style="font-size:0.74rem;margin-top:2px;">📅 Périodicité (alerte nouveau numéro)</label>
          <select id="add-mag-frequency" onchange="window.syncAddDraft()">
            ${MAGAZINE_FREQUENCIES.map((f) => `<option value="${f.value}" ${(d.magazine_frequency || "") === f.value ? "selected" : ""}>${f.label}</option>`).join("")}
          </select>
        </div>
        ${d.magazine_est_current_num ? `
          <div style="margin-top:8px;padding:7px 9px;border-radius:8px;background:rgba(15,23,42,0.55);border:1px solid rgba(245,158,11,0.35);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <div style="font-size:0.75rem;color:var(--text);">
              💡 Dernier n° actuel estimé : <b style="color:#FBBF24;">n° ${d.magazine_est_current_num}</b>${d.magazine_est_current_label ? ` <span style="color:var(--muted);">(${escapeHtml(d.magazine_est_current_label)})</span>` : ""}
            </div>
            <button type="button" class="btn" style="padding:4px 9px;font-size:0.73rem;flex-shrink:0;" onclick="window.useEstimatedLatestMagIssue(${d.magazine_est_current_num})">
              Utiliser n° ${d.magazine_est_current_num}
            </button>
          </div>
        ` : ""}
      </div>

      <label>📚 Genre principal</label>
      <div class="chips-wrap" style="margin-bottom:6px;">
        ${MAIN_GENRES.map((mg) => {
          const sel = currentGenreList.some((x) => x.toLowerCase() === mg.toLowerCase());
          return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleDraftMainGenre('${escapeJsAttr(mg)}')">${escapeHtml(mg)}</span>`;
        }).join("")}
      </div>

      <label>✨ Sous-genres</label>
      <div class="chips-wrap" style="margin-bottom:6px;">
        ${getSubgenresForGenres(d.genres, d.fantasy_subgenres).map((sg) => {
          const sel = (d.fantasy_subgenres || []).includes(sg);
          return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleDraftSubgenre('${escapeJsAttr(sg)}')">${escapeHtml(sg)}</span>`;
        }).join("")}
      </div>

      <div>
        <label>🏷️ Tropes & Tags (séparés par virgules)</label>
        <input id="add-tags" value="${escapeHtml(d.tags)}" oninput="window.syncAddDraft()" placeholder="Ex: Enemies to Lovers, Huis clos, Magie" />
        ${(typeof location !== "undefined" && /staging/i.test(location.hostname) && d.ai_debug) ? `<div style="font-size:0.7rem;margin-top:3px;color:${d.ai_debug.startsWith("🤖") ? "#34D399" : "var(--muted)"};">${escapeHtml(d.ai_debug)}</div>` : ""}
      </div>

      ${(d.summary || "").trim() ? `
        <div class="summary-card" style="margin:10px 0 0;">
          <div style="font-size:0.74rem;font-weight:700;color:var(--primary-light);margin-bottom:3px;">📖 Résumé extrait</div>
          <div id="sum-txt-add-draft" class="summary-text clamped-2">${escapeHtml(d.summary)}</div>
          ${d.summary.length > 150 ? `<button type="button" class="summary-toggle-btn" onclick="window.toggleSummaryClamp('add-draft', 'clamped-2', this)">Lire la suite ▾</button>` : ""}
        </div>
      ` : ""}

      <details style="margin-top:12px;background:rgba(15,23,42,0.5);border:1px solid var(--border);border-radius:10px;padding:9px 11px;">
        <summary style="cursor:pointer;font-size:0.8rem;font-weight:700;color:var(--primary-light);">⚙️ Détails & PAL (Résumé, Prix, Éditeur, ISBN, Mois PAL...)</summary>
        <div style="margin-top:8px;">
          <label style="margin-top:2px;">📖 Résumé (en français)</label>
          <textarea id="add-summary" rows="3" oninput="window.syncAddDraft()" placeholder="4e de couverture...">${escapeHtml(d.summary || "")}</textarea>
          <div class="grid-2">
            <div>
              <label style="margin-top:2px;">Mois de la PAL</label>
              <select id="add-pal-m" onchange="window.syncAddDraft()">
                ${["Aucun", ...FRENCH_MONTHS].map((m) => `<option value="${m}" ${d.pal_month_name === m ? "selected" : ""}>${m}</option>`).join("")}
              </select>
            </div>
            <div>
              <label style="margin-top:2px;">Année de la PAL</label>
              <select id="add-pal-y" onchange="window.syncAddDraft()">
                ${years.map((y) => `<option value="${y}" ${String(d.pal_year_val) === y ? "selected" : ""}>${y}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="grid-3">
            <div>
              <label>Prix (€)</label>
              <input type="number" step="0.1" id="add-price" value="${escapeHtml(d.price)}" oninput="window.syncAddDraft()" placeholder="Ex: 22.90" />
            </div>
            <div>
              <label>Chapitres</label>
              <input type="number" id="add-chaps" value="${escapeHtml(d.chapter_count)}" oninput="window.syncAddDraft()" placeholder="0" />
            </div>
            <div>
              <label>Note comm. (/5)</label>
              <input type="number" step="0.05" id="add-pop" value="${escapeHtml(d.popularity_score)}" oninput="window.syncAddDraft()" placeholder="Ex: 4.15" />
            </div>
          </div>
          <div class="grid-3">
            <div>
              <label>Éditeur</label>
              <input id="add-publisher" value="${escapeHtml(d.publisher)}" oninput="window.syncAddDraft()" />
            </div>
            <div>
              <label>Pays auteur</label>
              <input id="add-country" value="${escapeHtml(d.author_country)}" oninput="window.syncAddDraft()" />
            </div>
            <div>
              <label>Année</label>
              <input type="number" id="add-year" value="${escapeHtml(d.publication_year)}" oninput="window.syncAddDraft()" />
            </div>
          </div>
          <div class="grid-2">
            <div>
              <label>ISBN-13</label>
              <input id="add-isbn" value="${escapeHtml(d.isbn)}" oninput="window.syncAddDraft()" />
            </div>
            <div>
              <label>URL Couverture</label>
              <input id="add-cover" value="${escapeHtml(d.cover_url)}" oninput="window.syncAddDraft()" placeholder="https://..." />
            </div>
          </div>
        </div>
      </details>

      <button class="btn btn-primary" style="width:100%;margin-top:14px;padding:14px;" onclick="window.submitNewBook()">
        💾 Enregistrer dans ma bibliothèque
      </button>
    </div>
  `;

  el.innerHTML = `
    <div class="mode-toggle" style="margin-bottom:12px;">
      <button class="mode-btn ${isCam ? "active-focus" : ""}" onclick="window.setAddMode('camera')">
        📷 Scanner le code-barres
      </button>
      <button class="mode-btn ${!isCam ? "active-focus" : ""}" onclick="window.setAddMode('search')">
        🔍 Recherche ISBN / Titre
      </button>
    </div>

    ${isCam ? `
      <div class="card" style="text-align:center;">
        ${!state.cameraActive ? `
          <button class="btn btn-primary" style="width:100%;padding:14px;font-size:1rem;" onclick="window.startBarcodeCamera()">
            📸 Allumer la caméra pour scanner
          </button>
          <div style="font-size:0.82rem;color:var(--muted);margin-top:8px;">
            Pointez la caméra vers le code-barres ISBN au dos du livre : la fiche se remplit toute seule !
          </div>
        ` : `
          <button class="btn btn-danger" style="width:100%;margin-bottom:8px;" onclick="window.stopBarcodeCamera()">
            🛑 Éteindre la caméra
          </button>
          <div style="font-size:0.8rem;color:var(--primary-light);margin-bottom:6px;">
            📹 Visée en direct : placez le code-barres du livre face à l'objectif...
          </div>
        `}
        <div class="scanner-viewport" style="display:${state.cameraActive ? "block" : "none"};">
          <video id="live-barcode-video" autoplay muted playsinline webkit-playsinline></video>
          <div id="barcode-scanner-box"></div>
          ${state.cameraActive ? `
            <div class="scanner-overlay" aria-hidden="true">
              <div class="scanner-reticle">
                <div class="scanner-laser"></div>
              </div>
            </div>
          ` : ""}
        </div>
        ${state.cameraActive ? `
          <div id="scanner-live-status" style="font-size:0.74rem;color:#34D399;margin-top:6px;">
            ⏳ Initialisation du flux vidéo...
          </div>
          <div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:6px;margin-top:8px;">
            <span style="font-size:0.76rem;color:var(--muted);">🔍 Zoom :</span>
            ${[1, 1.5, 2].map((z) => `
              <button class="btn cam-zoom-btn ${state.cameraZoom === z ? "btn-primary" : ""}" data-zoom="${z}" style="padding:4px 10px;font-size:0.78rem;" onclick="window.setCameraZoom(${z})">${z}x</button>
            `).join("")}
            <button id="cam-lens-btn" class="btn" style="display:${state.rearCameras.length > 1 ? "inline-flex" : "none"};padding:4px 10px;font-size:0.78rem;" onclick="window.cycleRearCamera()">
              🔄 Objectif (${state.rearCameraIdx + 1}/${Math.max(1, state.rearCameras.length)})
            </button>
            <button id="cam-torch-btn" class="btn ${state.cameraTorch ? "btn-warning" : ""}" style="display:${state.cameraHasTorch ? "inline-flex" : "none"};padding:4px 10px;font-size:0.78rem;" onclick="window.toggleCameraTorch()">
              🔦 Flash
            </button>
          </div>
        ` : ""}
        <div id="scanner-slow-hint" style="display:${state.cameraActive && state.cameraSlowHint ? "block" : "none"};margin-top:8px;padding:8px 10px;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.35);border-radius:8px;font-size:0.8rem;color:#fde68a;text-align:left;">
          💡 <b>Astuce :</b> passez en zoom <b>2x</b> en tenant le livre à 20 cm (pour une mise au point nette), ou utilisez le bouton <b>Photo</b> ci-dessous.
        </div>
        <div style="margin-top:10px;">
          <input type="file" id="barcode-photo-input" accept="image/*" capture="environment" style="display:none;" onchange="window.handleBarcodePhoto(event)" />
          <button class="btn" style="width:100%;padding:10px;font-size:0.85rem;border:1px dashed var(--primary-light);color:var(--primary-light);" onclick="document.getElementById('barcode-photo-input').click()">
            📷 Ou prendre une photo nette du code-barres
          </button>
        </div>
        ${state.cameraError ? `
          <div style="margin-top:10px;padding:10px 12px;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.4);border-radius:10px;font-size:0.83rem;color:#fecaca;text-align:left;">
            <div style="font-weight:700;margin-bottom:4px;">⚠️ ${escapeHtml(state.cameraError.title)}</div>
            <div style="color:#fee2e2;line-height:1.4;">${escapeHtml(state.cameraError.hint)}</div>
            ${state.cameraError.tech ? `<div style="margin-top:6px;font-size:0.72rem;color:#fca5a5;opacity:0.85;">Détail technique : ${escapeHtml(state.cameraError.tech)}</div>` : ""}
            <button class="btn" style="margin-top:8px;padding:6px 10px;font-size:0.78rem;" onclick="window.setAddMode('search')">
              🔍 Passer à la recherche manuelle
            </button>
          </div>
        ` : ""}
        ${state.lastScannedCode ? `
          <div style="margin-top:10px;padding:8px 12px;background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.4);border-radius:8px;font-size:0.84rem;color:#6ee7b7;">
            ✅ Dernier ISBN scanné : <b>${escapeHtml(state.lastScannedCode)}</b> — <i>${escapeHtml(d.title)}</i>
          </div>
        ` : ""}
      </div>
    ` : `
      <div class="card">
        <div style="font-weight:700;margin-bottom:8px;">🔍 Recherche rapide ou Lien (Kindle, Audible, Kobo, Fnac)</div>
        <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;">
          ${[
            { fmt: "Broché", label: "📖 Papier" },
            { fmt: "Numérique (E-book)", label: "📱 Liseuse" },
            { fmt: "Livre Audio", label: "🎧 Audio" },
            { fmt: "Magazine / Revue", label: "📰 Revue" }
          ].map((opt) => {
            const isSel = (opt.fmt === "Broché" && ["Broché", "Poche", "Relié / Collector", "Relié"].includes(d.format)) ||
              (opt.fmt === "Numérique (E-book)" && /num[ée]rique/i.test(d.format || "")) ||
              (opt.fmt === "Livre Audio" && /audio/i.test(d.format || "")) ||
              d.format === opt.fmt;
            return `<button type="button" class="pill quick-fmt-pill ${isSel ? "active" : ""}" data-fmt="${opt.fmt}" style="padding:5px 10px;font-size:0.76rem;" onclick="window.setQuickAddFormat('${opt.fmt}')">${opt.label}</button>`;
          }).join("")}
        </div>
        <div style="display:flex;gap:8px;">
          <input type="search" id="ext-search-q" value="${escapeHtml(state.extSearchQuery || "")}" placeholder="Titre, auteur, ISBN ou collez un lien..." oninput="window.onExtSearchInput(this.value)" onpaste="window.onExtSearchPaste(event)" onkeydown="if(event.key==='Enter')window.runExternalSearch()" />
          <button class="btn btn-primary" onclick="window.runExternalSearch()">Chercher</button>
        </div>
        <div id="ext-autocomplete-box" style="margin-top:8px;"></div>
        <div id="add-enrich-banner" style="display:${state.enrichLoadingText ? "flex" : "none"};align-items:center;gap:8px;margin-top:8px;padding:9px 11px;border-radius:10px;background:rgba(99,102,241,0.14);border:1px solid rgba(99,102,241,0.4);font-size:0.8rem;color:var(--primary-light);font-weight:600;">
          <span class="mini-spinner"></span>
          <span id="add-enrich-banner-text">${escapeHtml(state.enrichLoadingText || "")}</span>
        </div>
        ${resultsHtml ? `<div style="display:grid;gap:8px;margin-top:12px;">${resultsHtml}</div>` : ""}
      </div>
    `}

    ${formCardHtml}
  `;
}

window.openManualBookDraft = function () {
  state.addFormManualOpen = true;
  renderAddView();
};

window.resetAddDraft = function () {
  state.addFormManualOpen = false;
  state.lastScannedCode = "";
  state.searchResults = [];
  state.addDraft = {
    ...state.addDraft,
    isbn: "",
    title: "",
    author: "",
    series_name: "",
    series_volume: "",
    publisher: "",
    price: "",
    chapter_count: "",
    tags: "",
    ai_debug: "",
    fantasy_subgenres: [],
    popularity_score: "",
    cover_url: "",
    summary: "",
    magazine_issues_raw: "",
    magazine_est_current_num: null,
    magazine_est_current_label: ""
  };
  renderAddView();
};

window.setAddMode = async function (mode) {
  if (state.cameraActive && mode !== "camera") {
    await window.stopBarcodeCamera();
  }
  state.addMode = mode;
  renderAddView();
};

window.syncAddDraft = function () {
  if (!document.getElementById("add-title")) return;
  const g = (id, fallback = "") => {
    const el = document.getElementById(id);
    return el ? el.value : fallback;
  };
  state.addDraft.title = g("add-title", state.addDraft.title);
  state.addDraft.author = g("add-author", state.addDraft.author);
  state.addDraft.series_name = g("add-series", state.addDraft.series_name);
  state.addDraft.series_volume = g("add-vol", state.addDraft.series_volume);
  state.addDraft.page_count = g("add-pages", state.addDraft.page_count);
  state.addDraft.chapter_count = g("add-chaps", state.addDraft.chapter_count);
  state.addDraft.price = g("add-price", state.addDraft.price);
  state.addDraft.format = g("add-format", state.addDraft.format);
  state.addDraft.audio_duration_hours = g("add-audio-h", state.addDraft.audio_duration_hours);
  state.addDraft.audio_duration_mins = g("add-audio-m", state.addDraft.audio_duration_mins);
  state.addDraft.magazine_issues_raw = g("add-mag-issues-raw", state.addDraft.magazine_issues_raw);
  state.addDraft.magazine_issues_status = g("add-mag-issues-status", state.addDraft.magazine_issues_status || "À lire");
  state.addDraft.magazine_frequency = g("add-mag-frequency", state.addDraft.magazine_frequency || "");
  state.addDraft.publisher = g("add-publisher", state.addDraft.publisher);
  state.addDraft.author_country = g("add-country", state.addDraft.author_country);
  state.addDraft.isbn = g("add-isbn", state.addDraft.isbn);
  state.addDraft.publication_year = g("add-year", state.addDraft.publication_year);
  state.addDraft.popularity_score = g("add-pop", state.addDraft.popularity_score);
  state.addDraft.tags = g("add-tags", state.addDraft.tags);
  state.addDraft.cover_url = g("add-cover", state.addDraft.cover_url);
  state.addDraft.summary = g("add-summary", state.addDraft.summary);
  state.addDraft.status = g("add-status", state.addDraft.status);
  state.addDraft.pal_month_name = g("add-pal-m", state.addDraft.pal_month_name);
  state.addDraft.pal_year_val = g("add-pal-y", state.addDraft.pal_year_val);
};

window.toggleDraftMainGenre = function (mg) {
  window.syncAddDraft();
  const list = String(state.addDraft.genres || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const idx = list.findIndex((x) => x.toLowerCase() === mg.toLowerCase());
  if (idx >= 0) list.splice(idx, 1);
  else list.push(mg);
  state.addDraft.genres = list.join(", ");
  renderAddView();
};

window.toggleDraftSubgenre = function (sg) {
  window.syncAddDraft();
  const arr = state.addDraft.fantasy_subgenres || [];
  const idx = arr.indexOf(sg);
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(sg);
  state.addDraft.fantasy_subgenres = arr;
  renderAddView();
};

let isProcessingScan = false;

function populateDraftFromMeta(meta) {
  if (!meta) return;
  const resolvedFormat = meta.detected_format || state.quickFormatChoice || meta.format || state.addDraft.format || "Broché";
  state.addDraft = {
    ...state.addDraft,
    isbn: meta.isbn || state.addDraft.isbn || "",
    title: meta.title || "",
    author: meta.author || "",
    author_country: meta.author_country || "France",
    series_name: meta.series_name || "",
    series_volume: meta.series_volume !== null && meta.series_volume !== undefined ? meta.series_volume : "",
    publisher: meta.publisher || "",
    publication_year: meta.publication_year || new Date().getFullYear(),
    page_count: meta.page_count || 320,
    price: meta.price !== null && meta.price !== undefined ? meta.price : "",
    format: resolvedFormat,
    magazine_issues_raw: meta.detected_issue_number ? String(meta.detected_issue_number) : state.addDraft.magazine_issues_raw,
    magazine_frequency: meta.magazine_frequency || state.addDraft.magazine_frequency || "",
    genres: Array.isArray(meta.genres) ? meta.genres.join(", ") : (meta.genres || "Fantasy"),
    tags: Array.isArray(meta.tags) ? meta.tags.join(", ") : (meta.tags || ""),
    ai_debug: meta.ai_debug || "",
    fantasy_subgenres: Array.isArray(meta.fantasy_subgenres) ? meta.fantasy_subgenres : [],
    popularity_score: meta.popularity_score !== null && meta.popularity_score !== undefined ? meta.popularity_score : "",
    cover_url: meta.cover_url || "",
    summary: meta.summary || ""
  };
}

function forceSyncDraftToDom() {
  const d = state.addDraft;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val !== null && val !== undefined ? val : "";
  };
  setVal("add-title", d.title);
  setVal("add-author", d.author);
  setVal("add-series", d.series_name);
  setVal("add-vol", d.series_volume);
  setVal("add-pages", d.page_count);
  setVal("add-chaps", d.chapter_count);
  setVal("add-price", d.price);
  setVal("add-format", d.format);
  setVal("add-mag-issues-raw", d.magazine_issues_raw);
  setVal("add-mag-frequency", d.magazine_frequency || "");
  const magRow = document.getElementById("add-mag-issues-row");
  if (magRow) magRow.style.display = d.format === "Magazine / Revue" ? "block" : "none";
  setVal("add-publisher", d.publisher);
  setVal("add-country", d.author_country);
  setVal("add-isbn", d.isbn);
  setVal("add-year", d.publication_year);
  setVal("add-pop", d.popularity_score);
  setVal("add-genres", d.genres);
  setVal("add-tags", d.tags);
  setVal("add-cover", d.cover_url);
  setVal("add-summary", d.summary);
}

window.handleDetectedIsbn = async function (clean) {
  if (isProcessingScan) return;
  isProcessingScan = true;
  if (navigator.vibrate) navigator.vibrate(100);
  state.lastScannedCode = clean;
  state.addDraft.isbn = clean;
  state.addDraft.title = "⏳ Récupération des infos (BnF / Goodreads)...";
  await window.stopBarcodeCamera();
  renderAddView();
  setSyncStatus(true, `ISBN ${clean}...`);
  try {
    const data = await apiCall("enrich_book", { q: clean });
    if (data && data.best) {
      // Si c'est un magazine déjà présent dans la bibliothèque, ouvrir directement son gestionnaire de numéros !
      if (data.best.format === "Magazine / Revue" && data.best.title) {
        const normT = data.best.title.toLowerCase().trim();
        const existingMag = state.books.find(
          (b) => b.format === "Magazine / Revue" && ((b.title || "").toLowerCase().trim() === normT || (b.isbn && b.isbn === clean))
        );
        if (existingMag) {
          setSyncStatus(false, "Synchronisé");
          window.openBookDetailModal(existingMag.id, "issues");
          return;
        }
      }
      populateDraftFromMeta(data.best);
      state.addDraft.isbn = clean;
    }
    setSyncStatus(false, "Synchronisé");
    renderAddView();
    forceSyncDraftToDom();
  } catch (e) {
    setSyncStatus(false, "Erreur");
    state.cameraError = {
      title: `Impossible de récupérer les infos de l'ISBN ${clean}`,
      hint: "Vérifiez votre connexion internet ou utilisez l'onglet « Recherche ISBN / Titre ».",
      tech: e && e.message ? e.message : ""
    };
    renderAddView();
  } finally {
    isProcessingScan = false;
  }
};

let cameraSlowTimer = null;
let zbarLiveInterval = null;
let activeMediaStream = null;
let cachedZbarScanner = null;
let cachedNativeDetector = null;
let liveHwZoomActive = false;

async function getConfiguredZbarScanner() {
  if (cachedZbarScanner) return cachedZbarScanner;
  if (typeof zbarWasm === "undefined") {
    await loadScriptOnce("/zbar-wasm.js?v=56");
  }
  if (typeof zbarWasm === "undefined" || !zbarWasm.ZBarScanner) return null;
  try {
    const sc = await zbarWasm.ZBarScanner.create();
    const ST = zbarWasm.ZBarSymbolType;
    const CT = zbarWasm.ZBarConfigType;
    sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_ENABLE, 0);
    sc.setConfig(ST.ZBAR_EAN13, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_ISBN13, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_ISBN10, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_EAN8, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_UPCA, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_UPCE, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_X_DENSITY, 2);
    sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_Y_DENSITY, 2);
    if (CT.ZBAR_CFG_TEST_INVERTED !== undefined) {
      sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_TEST_INVERTED, 1);
    }
    sc.enableCache(false);
    cachedZbarScanner = sc;
    return sc;
  } catch (e) {
    console.warn("ZBar init error:", e);
    return null;
  }
}

function getNativeBarcodeDetector() {
  if (cachedNativeDetector) return cachedNativeDetector;
  try {
    if (typeof window.BarcodeDetector !== "undefined") {
      cachedNativeDetector = new window.BarcodeDetector({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e"]
      });
      return cachedNativeDetector;
    }
  } catch {}
  return null;
}

function extractValidIsbn(raw) {
  const digits = String(raw || "").replace(/[^0-9Xx]/g, "").toUpperCase();
  if (digits.length === 13 && (digits.startsWith("978") || digits.startsWith("979") || digits.startsWith("977") || digits.startsWith("378"))) return digits;
  if (digits.length === 10) return digits;
  const m13 = digits.match(/((?:97[789]|378)\d{10})/);
  if (m13) return m13[1];
  return null;
}

function rgbaToGrayBuffer(rgba, stretchContrast = false) {
  const len = rgba.length >> 2;
  const gray = new Uint8Array(len);
  let minL = 255;
  let maxL = 0;
  for (let i = 0, p = 0; i < len; i++, p += 4) {
    const l = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    gray[i] = l;
    if (stretchContrast) {
      if (l < minL) minL = l;
      if (l > maxL) maxL = l;
    }
  }
  if (stretchContrast && maxL - minL > 20) {
    const low = minL + ((maxL - minL) * 0.08);
    const high = maxL - ((maxL - minL) * 0.08);
    const span = Math.max(1, high - low);
    for (let i = 0; i < len; i++) {
      const v = ((gray[i] - low) * 255) / span;
      gray[i] = v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
    }
  }
  return gray;
}

async function decodeCanvasForIsbn(canvas, zbarScanner, nativeDetector) {
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return { isbn: null, raw: "" };
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, w, h);
  let lastRaw = "";

  if (zbarScanner && typeof zbarWasm !== "undefined") {
    // 1. Luminance brute
    const gray1 = rgbaToGrayBuffer(imgData.data, false);
    const syms1 = await zbarWasm.scanGrayBuffer(gray1.buffer, w, h, zbarScanner).catch(() => []);
    for (const s of syms1 || []) {
      const val = s.decode();
      if (val) lastRaw = val;
      const isbn = extractValidIsbn(val);
      if (isbn) return { isbn, raw: val };
    }
    // 2. Luminance à contraste normalisé (très efficace sur couvertures brillantes / faible lumière)
    const gray2 = rgbaToGrayBuffer(imgData.data, true);
    const syms2 = await zbarWasm.scanGrayBuffer(gray2.buffer, w, h, zbarScanner).catch(() => []);
    for (const s of syms2 || []) {
      const val = s.decode();
      if (val) lastRaw = val;
      const isbn = extractValidIsbn(val);
      if (isbn) return { isbn, raw: val };
    }
  }

  if (nativeDetector) {
    const hits = await nativeDetector.detect(canvas).catch(() => []);
    for (const hit of hits || []) {
      if (hit && hit.rawValue) {
        lastRaw = hit.rawValue;
        const isbn = extractValidIsbn(hit.rawValue);
        if (isbn) return { isbn, raw: hit.rawValue };
      }
    }
  }

  return { isbn: null, raw: lastRaw };
}

window.setCameraZoom = async function (z) {
  state.cameraZoom = Number(z) || 1;
  document.querySelectorAll(".cam-zoom-btn").forEach((btn) => {
    const bz = Number(btn.getAttribute("data-zoom"));
    btn.classList.toggle("btn-primary", bz === state.cameraZoom);
  });
  const video = document.getElementById("live-barcode-video");
  if (!video) return;
  liveHwZoomActive = false;
  try {
    const track = activeMediaStream && activeMediaStream.getVideoTracks && activeMediaStream.getVideoTracks()[0];
    if (track && track.getCapabilities) {
      const caps = track.getCapabilities();
      if (caps && caps.zoom) {
        const targetZoom = Math.min(caps.zoom.max || state.cameraZoom, Math.max(caps.zoom.min || 1, state.cameraZoom));
        await track.applyConstraints({ advanced: [{ zoom: targetZoom }] });
        liveHwZoomActive = true;
      }
    }
  } catch {}
  video.style.transition = "transform 0.2s ease";
  video.style.transformOrigin = "center center";
  video.style.transform = liveHwZoomActive ? "scale(1)" : `scale(${state.cameraZoom})`;
};

window.toggleCameraTorch = async function () {
  const track = activeMediaStream && activeMediaStream.getVideoTracks && activeMediaStream.getVideoTracks()[0];
  if (!track) return;
  const next = !state.cameraTorch;
  try {
    await track.applyConstraints({ advanced: [{ torch: next }] });
    state.cameraTorch = next;
    const btn = document.getElementById("cam-torch-btn");
    if (btn) btn.classList.toggle("btn-warning", next);
  } catch {}
};

window.cycleRearCamera = async function () {
  if (!state.rearCameras || state.rearCameras.length < 2) return;
  state.rearCameraIdx = (state.rearCameraIdx + 1) % state.rearCameras.length;
  const targetDev = state.rearCameras[state.rearCameraIdx];
  await openCameraStreamWithDevice(targetDev ? targetDev.deviceId : null);
  const btn = document.getElementById("cam-lens-btn");
  if (btn) btn.textContent = `🔄 Objectif (${state.rearCameraIdx + 1}/${state.rearCameras.length})`;
};

function stopActiveMediaStreamOnly() {
  if (activeMediaStream) {
    try {
      activeMediaStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
    } catch {}
    activeMediaStream = null;
  }
}

async function openCameraStreamWithDevice(explicitDeviceId = null) {
  stopActiveMediaStreamOnly();
  state.cameraTorch = false;
  state.cameraHasTorch = false;
  liveHwZoomActive = false;

  const attempts = [];
  if (explicitDeviceId) {
    attempts.push({
      audio: false,
      video: { deviceId: { exact: explicitDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    attempts.push({
      audio: false,
      video: { deviceId: { exact: explicitDeviceId } }
    });
  } else {
    attempts.push({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    attempts.push({
      audio: false,
      video: { facingMode: "environment" }
    });
    attempts.push({ audio: false, video: true });
  }

  let lastErr = null;
  for (const c of attempts) {
    try {
      activeMediaStream = await navigator.mediaDevices.getUserMedia(c);
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!activeMediaStream) throw lastErr || new Error("Impossible d'ouvrir le flux vidéo");

  const video = document.getElementById("live-barcode-video");
  if (!video) throw new Error("Élément vidéo introuvable");
  video.srcObject = activeMediaStream;
  video.setAttribute("playsinline", "true");
  video.muted = true;
  await video.play();

  const track = activeMediaStream.getVideoTracks()[0];
  if (track) {
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
        await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
      }
      state.cameraHasTorch = Boolean(caps && caps.torch);
      const torchBtn = document.getElementById("cam-torch-btn");
      if (torchBtn) torchBtn.style.display = state.cameraHasTorch ? "inline-flex" : "none";
    } catch {}

    // Liste les objectifs arrière pour permettre le changement d'objectif en 1 clic si nécessaire
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const vids = devices.filter((d) => d.kind === "videoinput");
      const rears = vids.filter((d) => !/\b(front|user|selfie|facetime|avant)\b/i.test(d.label || ""));
      state.rearCameras = rears.length > 0 ? rears : vids;
      const curSettings = track.getSettings ? track.getSettings() : {};
      if (curSettings.deviceId) {
        const idx = state.rearCameras.findIndex((d) => d.deviceId === curSettings.deviceId);
        if (idx >= 0) state.rearCameraIdx = idx;
      }
      const lensBtn = document.getElementById("cam-lens-btn");
      if (lensBtn) {
        lensBtn.style.display = state.rearCameras.length > 1 ? "inline-flex" : "none";
        lensBtn.textContent = `🔄 Objectif (${state.rearCameraIdx + 1}/${state.rearCameras.length})`;
      }
    } catch {}
  }

  if (state.cameraZoom !== 1) {
    await window.setCameraZoom(state.cameraZoom);
  }
}

function formatCameraError(err) {
  const ua = navigator.userAgent || "";
  const isInApp = /FBAN|FBAV|Instagram|WhatsApp|Snapchat|Line|MicroMessenger|TikTok/i.test(ua);
  const name = (err && err.name) || "";
  const msg = (err && err.message) || String(err || "");

  if (isInApp) {
    return {
      title: "Navigateur intégré détecté (WhatsApp / Instagram...)",
      hint: "Les navigateurs intégrés aux messageries bloquent souvent l'appareil photo. Ouvrez ce lien directement dans Safari (iPhone) ou Chrome (Android).",
      tech: name || msg
    };
  }
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return {
      title: "Connexion non sécurisée",
      hint: "L'accès à la caméra nécessite une adresse en HTTPS.",
      tech: name || msg
    };
  }
  if (/NotAllowedError|PermissionDenied/i.test(name + " " + msg)) {
    return {
      title: "Accès à la caméra refusé",
      hint: "Autorisez la caméra dans les réglages de Safari / Chrome (icône cadenas ou « Aa » dans la barre d'adresse), puis réessayez.",
      tech: name || msg
    };
  }
  if (/NotFoundError|DevicesNotFound/i.test(name + " " + msg)) {
    return {
      title: "Aucune caméra détectée",
      hint: "Votre appareil ne semble pas exposer de caméra compatible au navigateur.",
      tech: name || msg
    };
  }
  if (/NotReadableError|TrackStartError|AbortError/i.test(name + " " + msg)) {
    return {
      title: "Caméra déjà utilisée",
      hint: "Une autre application utilise peut-être déjà la caméra. Fermez-la et réessayez.",
      tech: name || msg
    };
  }
  return {
    title: "Impossible de démarrer la caméra",
    hint: "Essayez de recharger la page, d'ouvrir l'app dans Safari/Chrome, ou utilisez la recherche par titre.",
    tech: name ? `${name}: ${msg}` : msg
  };
}

window.startBarcodeCamera = async function () {
  isProcessingScan = false;
  state.cameraActive = true;
  state.cameraZoom = 1;
  state.cameraTorch = false;
  state.cameraError = null;
  state.cameraSlowHint = false;
  if (cameraSlowTimer) clearTimeout(cameraSlowTimer);
  if (zbarLiveInterval) clearInterval(zbarLiveInterval);
  renderAddView();

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("getUserMedia non supporté par ce navigateur");
    }

    const [zbarScanner, nativeDetector] = await Promise.all([
      getConfiguredZbarScanner(),
      Promise.resolve(getNativeBarcodeDetector())
    ]);

    await openCameraStreamWithDevice(null);

    const cropCanvas = document.createElement("canvas");
    const cropCtx = cropCanvas.getContext("2d", { willReadFrequently: true });
    const fullCanvas = document.createElement("canvas");
    const fullCtx = fullCanvas.getContext("2d", { willReadFrequently: true });

    let frameBusy = false;
    let frameCount = 0;

    zbarLiveInterval = setInterval(async () => {
      if (!state.cameraActive || isProcessingScan || frameBusy) return;
      const video = document.getElementById("live-barcode-video");
      if (!video || !video.videoWidth || !video.videoHeight || video.readyState < 2) return;

      frameBusy = true;
      frameCount++;
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;

        const statusEl = document.getElementById("scanner-live-status");
        if (statusEl && frameCount % 4 === 1) {
          const engineLbl = zbarScanner ? "ZBar C++" : (nativeDetector ? "Natif" : "ZXing");
          statusEl.textContent = `🟢 Analyse active (${vw}×${vh} • ${engineLbl})`;
        }

        // Passe 1 : Recadrage central en résolution 1:1 native du capteur (zéro perte de netteté sur les barres fines)
        const zoomDiv = (!liveHwZoomActive && state.cameraZoom > 1) ? state.cameraZoom : 1;
        const cw = Math.max(160, Math.round((vw * 0.80) / zoomDiv));
        const ch = Math.max(100, Math.round((vh * 0.48) / zoomDiv));
        const sx = Math.round((vw - cw) / 2);
        const sy = Math.round((vh - ch) / 2);
        cropCanvas.width = cw;
        cropCanvas.height = ch;
        cropCtx.drawImage(video, sx, sy, cw, ch, 0, 0, cw, ch);

        const res1 = await decodeCanvasForIsbn(cropCanvas, zbarScanner, nativeDetector);
        if (res1.isbn) {
          await window.handleDetectedIsbn(res1.isbn);
          return;
        }

        // Passe 2 : Image complète redimensionnée proprement à 960 px (si le code-barres est décentré)
        const scale = Math.min(1, 960 / Math.max(vw, vh));
        const fw = Math.max(240, Math.round(vw * scale));
        const fh = Math.max(180, Math.round(vh * scale));
        fullCanvas.width = fw;
        fullCanvas.height = fh;
        fullCtx.drawImage(video, 0, 0, vw, vh, 0, 0, fw, fh);

        const res2 = await decodeCanvasForIsbn(fullCanvas, zbarScanner, nativeDetector);
        if (res2.isbn) {
          await window.handleDetectedIsbn(res2.isbn);
          return;
        }
      } catch {} finally {
        frameBusy = false;
      }
    }, 140);

    cameraSlowTimer = setTimeout(() => {
      if (state.cameraActive && !isProcessingScan) {
        state.cameraSlowHint = true;
        const hintEl = document.getElementById("scanner-slow-hint");
        if (hintEl) hintEl.style.display = "block";
      }
    }, 7000);
  } catch (err) {
    stopActiveMediaStreamOnly();
    state.cameraActive = false;
    state.cameraSlowHint = false;
    if (cameraSlowTimer) clearTimeout(cameraSlowTimer);
    if (zbarLiveInterval) clearInterval(zbarLiveInterval);
    state.cameraError = formatCameraError(err);
    renderAddView();
  }
};

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

function buildPhotoCandidateCanvases(img) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const specs = [
    { crop: 1.0, maxDim: 1600, rot: 0 },
    { crop: 0.68, maxDim: 1400, rot: 0 },
    { crop: 0.45, maxDim: 1100, rot: 0 },
    { crop: 1.0, maxDim: 1400, rot: 90 },
    { crop: 0.68, maxDim: 1200, rot: 90 },
    { crop: 1.0, maxDim: 960, rot: 0 }
  ];
  const canvases = [];
  for (const sp of specs) {
    const sw = Math.round(iw * sp.crop);
    const sh = Math.round(ih * sp.crop);
    const sx = Math.round((iw - sw) / 2);
    const sy = Math.round((ih - sh) / 2);
    const scale = Math.min(1, sp.maxDim / Math.max(sw, sh));
    const dw = Math.max(120, Math.round(sw * scale));
    const dh = Math.max(120, Math.round(sh * scale));

    const c = document.createElement("canvas");
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (sp.rot === 90) {
      c.width = dh;
      c.height = dw;
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
    } else {
      c.width = dw;
      c.height = dh;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
    }
    canvases.push(c);
  }
  return canvases;
}

function canvasToFile(canvas, name = "crop.jpg") {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return resolve(null);
      resolve(new File([blob], name, { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  });
}

window.handleBarcodePhoto = async function (event) {
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;
  state.cameraError = null;
  if (state.cameraActive) {
    await window.stopBarcodeCamera();
  }
  setSyncStatus(true, "Lecture photo...");
  try {
    const [img, zbarScanner, nativeDetector] = await Promise.all([
      loadImageElement(file),
      getConfiguredZbarScanner(),
      Promise.resolve(getNativeBarcodeDetector())
    ]);
    const candidates = buildPhotoCandidateCanvases(img);
    let foundIsbn = null;
    let lastRawCode = "";

    for (const c of candidates) {
      const res = await decodeCanvasForIsbn(c, zbarScanner, nativeDetector);
      if (res.raw) lastRawCode = res.raw;
      if (res.isbn) {
        foundIsbn = res.isbn;
        break;
      }
    }

    if (foundIsbn) {
      await window.handleDetectedIsbn(foundIsbn);
    } else if (lastRawCode) {
      setSyncStatus(false, "Prêt");
      state.cameraError = {
        title: "Code détecté mais ce n'est pas un ISBN de livre",
        hint: `Code lu : ${lastRawCode}. Photographiez bien le code-barres commençant par 978 ou 979.`,
        tech: ""
      };
      renderAddView();
    } else {
      throw new Error("Aucun code ISBN-13 lisible trouvé sur la photo.");
    }
  } catch (err) {
    setSyncStatus(false, "Prêt");
    state.cameraError = {
      title: "Code-barres non détecté sur la photo",
      hint: "Prenez la photo à environ 15–20 cm pour qu'elle soit bien nette et sans reflet sur les barres, ou utilisez la recherche par titre.",
      tech: (err && err.message) || String(err || "")
    };
    renderAddView();
  } finally {
    if (event && event.target) event.target.value = "";
  }
};

window.stopBarcodeCamera = async function () {
  state.cameraActive = false;
  state.cameraTorch = false;
  state.cameraSlowHint = false;
  if (cameraSlowTimer) {
    clearTimeout(cameraSlowTimer);
    cameraSlowTimer = null;
  }
  if (zbarLiveInterval) {
    clearInterval(zbarLiveInterval);
    zbarLiveInterval = null;
  }
  stopActiveMediaStreamOnly();
  const video = document.getElementById("live-barcode-video");
  if (video) {
    try { video.srcObject = null; } catch {}
  }
  if (state.activeTab === "add") renderAddView();
};

let extAutocompleteTimer = null;
let extAutocompleteSeq = 0;

window.setQuickAddFormat = function (fmt) {
  state.quickFormatChoice = fmt;
  state.addDraft.format = fmt;
  if (fmt === "Magazine / Revue" && (!state.addDraft.genres || state.addDraft.genres === "Fantasy")) {
    state.addDraft.genres = "Presse & Magazines";
    const gEl = document.getElementById("add-genres");
    if (gEl) gEl.value = "Presse & Magazines";
  }
  const sel = document.getElementById("add-format");
  if (sel) sel.value = fmt;
  const audioRow = document.getElementById("add-audio-dur-row");
  if (audioRow) audioRow.style.display = fmt === "Audio" ? "block" : "none";
  const magRow = document.getElementById("add-mag-issues-row");
  if (magRow) magRow.style.display = fmt === "Magazine / Revue" ? "block" : "none";
  document.querySelectorAll(".quick-fmt-pill").forEach((btn) => {
    const bFmt = btn.getAttribute("data-fmt");
    btn.classList.toggle("active", bFmt === fmt);
  });
};

window.onAddFormatChange = function () {
  window.syncAddDraft();
  const fmt = state.addDraft.format;
  state.quickFormatChoice = ["Numérique", "Audio", "Magazine / Revue"].includes(fmt) ? fmt : null;
  const audioRow = document.getElementById("add-audio-dur-row");
  if (audioRow) audioRow.style.display = fmt === "Audio" ? "block" : "none";
  const magRow = document.getElementById("add-mag-issues-row");
  if (magRow) magRow.style.display = fmt === "Magazine / Revue" ? "block" : "none";
  document.querySelectorAll(".quick-fmt-pill").forEach((btn) => {
    const bFmt = btn.getAttribute("data-fmt");
    const isSel = (bFmt === "Broché" && ["Broché", "Poche", "Relié"].includes(fmt)) || bFmt === fmt;
    btn.classList.toggle("active", isSel);
  });
};

function setAddEnrichBanner(text) {
  state.enrichLoadingText = text || "";
  const banner = document.getElementById("add-enrich-banner");
  const txtEl = document.getElementById("add-enrich-banner-text");
  if (banner) banner.style.display = state.enrichLoadingText ? "flex" : "none";
  if (txtEl) txtEl.textContent = state.enrichLoadingText;
}

window.useEstimatedLatestMagIssue = function (num) {
  state.addDraft.magazine_issues_raw = String(num);
  const inp = document.getElementById("add-mag-issues-raw");
  if (inp) inp.value = String(num);
};

async function resolveAddDraftMagazineLatest() {
  const d = state.addDraft;
  if (d.format !== "Magazine / Revue" || !String(d.title || "").trim()) {
    d.magazine_est_current_num = null;
    d.magazine_est_current_label = "";
    d.magazine_ref_number = null;
    d.magazine_ref_date = "";
    return;
  }
  const anchor = await fetchLatestMagazineAnchorClient(d.title.trim());
  if (!anchor) {
    d.magazine_est_current_num = null;
    d.magazine_est_current_label = "";
    d.magazine_ref_number = null;
    d.magazine_ref_date = "";
    return;
  }
  if (!String(d.cover_url || "").trim() && anchor.coverUrl) {
    d.cover_url = anchor.coverUrl;
  }
  if (!anchor.refNumber) {
    d.magazine_est_current_num = null;
    d.magazine_est_current_label = "";
    d.magazine_ref_number = null;
    d.magazine_ref_date = "";
    return;
  }
  const freq = d.magazine_frequency || "monthly";
  const refVal = isMonthlyGranularityFreq(freq) ? anchor.refMonth : anchor.refDateIso;
  d.magazine_ref_number = anchor.refNumber;
  d.magazine_ref_date = refVal;
  const est = computeMagazineReleaseStatus({
    format: "Magazine / Revue",
    magazine_frequency: freq,
    magazine_ref_number: anchor.refNumber,
    magazine_last_release_date: refVal,
    magazine_issues: []
  });
  d.magazine_est_current_num = est.currentEstNum || anchor.refNumber;
  d.magazine_est_current_label = est.currentEstLabel || formatFrenchMonthYear(anchor.refMonth);
}

function renderAutocompleteBox() {
  const box = document.getElementById("ext-autocomplete-box");
  if (!box) return;
  if (state.autocompleteLoading) {
    box.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;padding:9px 11px;border-radius:10px;background:rgba(99,102,241,0.12);border:1px solid rgba(99,102,241,0.35);font-size:0.8rem;color:var(--primary-light);">
        <span class="mini-spinner"></span>
        <span>Recherche de suggestions en cours...</span>
      </div>
    `;
    return;
  }
  const items = state.autocompleteResults || [];
  if (items.length === 0) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = `
    <div style="display:grid;gap:6px;padding-top:4px;">
      ${items.map((r, idx) => `
        <div onclick="window.pickAutocompleteSuggestion(${idx})" style="cursor:pointer;display:flex;gap:10px;align-items:center;padding:7px 9px;border-radius:10px;background:rgba(15,23,42,0.72);border:1px solid var(--border);">
          ${r.cover_url
            ? `<img src="${escapeHtml(r.cover_url)}" style="width:36px;height:54px;object-fit:cover;border-radius:5px;flex-shrink:0;" />`
            : `<div style="width:36px;height:54px;background:#334155;border-radius:5px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">📖</div>`
          }
          <div style="flex:1;min-width:0;">
            <div style="font-weight:700;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(r.title)}</div>
            <div style="font-size:0.75rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${escapeHtml(r.author || "Auteur inconnu")}${r.series_name ? ` • ${escapeHtml(r.series_name)}${r.series_volume ? ` #${r.series_volume}` : ""}` : ""}${r.popularity_score ? ` • ⭐ ${r.popularity_score}` : ""}
            </div>
          </div>
          <span style="color:var(--primary-light);font-weight:700;font-size:0.76rem;flex-shrink:0;">Choisir</span>
        </div>
      `).join("")}
    </div>
  `;
}

function looksFrenchText(text = "") {
  const s = String(text || "");
  if (/[éèêëàâäîïôöùûüçœæ]/i.test(s)) return true;
  if (/\b(?:le|la|les|des|du|un|une|tome|livre|l'|d'|aux|dans|pour|sur|avec|sans|roman|édition|français)\b/i.test(s)) {
    return true;
  }
  return false;
}

async function fetchAppleBooksFrClient(q) {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=fr&media=ebook&limit=10`;
    const resp = await fetch(url);
    if (!resp.ok) return [];
    const json = await resp.json();
    const items = (json && json.results) || [];
    return items
      .map((it, idx) => {
        const rawTitle = String(it.trackName || "").trim();
        if (!rawTitle) return null;
        if (/^(?:résumé|resume|fiche de lecture|analyse complète|summary of|study guide)\b/i.test(rawTitle)) return null;
        const cleanedRaw = rawTitle
          .replace(/\s*\((?:Enhanced Edition|Édition enrichie|Edition enrichie|French Edition|Édition française)\)\s*/gi, " ")
          .replace(/\s+/g, " ")
          .trim();
        let author = String(it.artistName || "").trim();
        if (author.includes(" & ") && Array.isArray(it.artistIds) && it.artistIds.length > 1) {
          author = author.split(" & ")[0].trim();
        }
        const rawArt = String(it.artworkUrl100 || "");
        const cover = rawArt ? rawArt.replace(/100x100bb/i, "400x400bb") : "";
        const rating = Number(it.averageUserRating || 0) > 0 ? Math.round(Number(it.averageUserRating) * 100) / 100 : null;
        const ratingCnt = Number(it.userRatingCount || 0);
        const descSample = String(it.description || "").slice(0, 260);
        const isFrTitle = looksFrenchText(cleanedRaw);
        const isFrEdition = isFrTitle || looksFrenchText(descSample);
        const score =
          (isFrEdition ? 6 : 0) +
          (isFrTitle ? 2 : 0) +
          (ratingCnt > 0 ? Math.min(8, Math.log10(ratingCnt + 1) * 2.5) : 0) +
          (rating ? 2 : 0) +
          (cover ? 1 : 0) +
          Math.max(0, (10 - idx) * 0.45);
        return {
          title: cleanedRaw,
          author,
          cover_url: cover,
          isbn: "",
          popularity_score: rating,
          page_count: null,
          series_name: "",
          series_volume: null,
          is_fr: isFrEdition,
          _score: score
        };
      })
      .filter(Boolean)
      .sort((a, b) => b._score - a._score);
  } catch {
    return [];
  }
}

window.onExtSearchInput = function (val) {
  state.extSearchQuery = val;
  const q = String(val || "").trim();
  if (extAutocompleteTimer) clearTimeout(extAutocompleteTimer);
  const looksLikeUrl = /^https?:\/\//i.test(q) || /\b(?:amazon|audible|kobo|fnac|goodreads)\.[a-z]{2,}\//i.test(q);
  const looksLikeIsbn = /^\d[\d\s-]{8,16}[\dXx]$/.test(q);
  if (q.length < 3 || looksLikeUrl || looksLikeIsbn) {
    state.autocompleteLoading = false;
    state.autocompleteResults = [];
    renderAutocompleteBox();
    return;
  }
  const seq = ++extAutocompleteSeq;
  state.autocompleteLoading = true;
  renderAutocompleteBox();
  extAutocompleteTimer = setTimeout(async () => {
    try {
      // Mode Magazine / Revue : on interroge uniquement la BnF périodiques pour afficher LA fiche-revue unique (pas 150 numéros)
      if (state.addDraft.format === "Magazine / Revue") {
        const apiRes = await apiCall("quick_autocomplete", { q, format: "Magazine / Revue" }).catch(() => ({ suggestions: [] }));
        if (seq !== extAutocompleteSeq) return;
        state.autocompleteLoading = false;
        state.autocompleteResults = (apiRes && apiRes.suggestions) || [];
        renderAutocompleteBox();
        return;
      }

      const appleItems = await fetchAppleBooksFrClient(q);
      if (seq !== extAutocompleteSeq) return;
      const appleFr = appleItems.filter((x) => x.is_fr);

      let serverItems = [];
      // Optimisation scalabilité : on n'appelle le Worker (Goodreads) qu'en renfort si Apple Books FR renvoie < 3 résultats
      if (appleFr.length < 3) {
        const apiRes = await apiCall("quick_autocomplete", { q }).catch(() => ({ suggestions: [] }));
        if (seq !== extAutocompleteSeq) return;
        serverItems = (apiRes && apiRes.suggestions) || [];
      }

      const merged = [];
      const seen = new Set();
      const normKey = (it) =>
        `${String(it.title || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "").slice(0, 28)}|${String(it.author || "").toLowerCase().split(/\s+/).pop() || ""}`;
      const pushUnique = (item) => {
        const k = normKey(item);
        if (seen.has(k)) return;
        seen.add(k);
        merged.push(item);
      };
      // 1. Éditions françaises populaires (Apple Books FR en direct du navigateur)
      for (const a of appleFr) pushUnique(a);
      // 2. Renfort serveur (Goodreads FR puis international) uniquement si besoin
      for (const s of serverItems.filter((x) => x.is_fr || looksFrenchText(x.title))) pushUnique(s);
      for (const s of serverItems) pushUnique(s);
      for (const a of appleItems) pushUnique(a);

      state.autocompleteLoading = false;
      state.autocompleteResults = merged.slice(0, 6);
      renderAutocompleteBox();
    } catch {
      if (seq === extAutocompleteSeq) {
        state.autocompleteLoading = false;
        renderAutocompleteBox();
      }
    }
  }, 300);
};

window.onExtSearchPaste = function (event) {
  const pasted = (event.clipboardData || window.clipboardData)?.getData("text") || "";
  if (/^https?:\/\//i.test(pasted.trim()) || /\b(?:amazon|audible|kobo|fnac|goodreads)\.[a-z]{2,}\//i.test(pasted)) {
    setTimeout(() => window.runExternalSearch(), 60);
  }
};

function normalizeDupTitle(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^(?:magazine|revue|mensuel|trimestriel|hebdomadaire)\s+/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function extractCoreDupTitle(str) {
  const s = normalizeDupTitle(str)
    .replace(/\b(?:tome|livre|vol|volume|partie|part|episode|n)\s*\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

function findExistingLibraryDuplicate(title, isbn, seriesName = "", seriesVolume = null) {
  const normT = normalizeDupTitle(title);
  const coreT = extractCoreDupTitle(title);
  const normS = normalizeDupTitle(seriesName);
  const volNum = seriesVolume !== null && seriesVolume !== undefined && seriesVolume !== "" ? Number(seriesVolume) : null;
  const cleanIsbn = String(isbn || "").replace(/[^0-9xX]/g, "").toUpperCase();
  return (state.books || []).find((b) => {
    if (cleanIsbn.length >= 8) {
      const bIsbn = String(b.isbn || "").replace(/[^0-9xX]/g, "").toUpperCase();
      if (bIsbn && bIsbn === cleanIsbn) return true;
    }
    const bNormT = normalizeDupTitle(b.title);
    if (normT.length >= 2 && bNormT === normT) return true;

    const bVol = b.series_volume !== null && b.series_volume !== undefined && b.series_volume !== "" ? Number(b.series_volume) : null;
    const sameVolOrUnknown = volNum === null || bVol === null || volNum === bVol;

    // Même saga + même numéro de tome (ex: "Harry Potter" tome 1)
    if (normS.length >= 3 && volNum !== null && bVol === volNum) {
      const bNormS = normalizeDupTitle(b.series_name);
      if (bNormS && (bNormS === normS || bNormS.includes(normS) || normS.includes(bNormS))) return true;
    }

    // Correspondance par inclusion du titre principal (ex: "La Voie des rois" vs "Les Archives de Roshar, Tome 1 : La Voie des rois")
    const bCoreT = extractCoreDupTitle(b.title);
    const minLen = Math.min(coreT.length, bCoreT.length);
    if (sameVolOrUnknown && minLen >= 8 && (coreT.includes(bCoreT) || bCoreT.includes(coreT))) {
      return true;
    }
    return false;
  }) || null;
}

window.openDuplicateExistingBook = function (bookId, detectedIssue) {
  window.closeModal();
  const b = state.books.find((x) => x.id === Number(bookId));
  if (!b) return;
  const isMag = b.format === "Magazine / Revue";
  window.openBookDetailModal(b.id, isMag ? "issues" : "info");
  if (isMag && detectedIssue) {
    const numInp = document.getElementById("mag-add-num");
    const hsChk = document.getElementById("mag-add-hs");
    const rawN = String(detectedIssue);
    if (/^hs\b/i.test(rawN)) {
      if (hsChk) hsChk.checked = true;
      if (numInp) numInp.value = rawN.replace(/^hs\s*/i, "").trim();
    } else if (numInp) {
      numInp.value = rawN;
    }
  }
};

window.allowDuplicateAddOnce = function (normTitle) {
  state.confirmedDupTitle = normTitle || "";
  window.closeModal();
};

function showDuplicateBookPopup(existing, detectedIssueNumber = "") {
  if (!existing) return;
  const isMag = existing.format === "Magazine / Revue";
  const issueCount = Array.isArray(existing.magazine_issues) ? existing.magazine_issues.length : 0;
  const safeIssue = escapeHtml(String(detectedIssueNumber || "")).replace(/'/g, "\\'");
  const safeNorm = escapeHtml(normalizeDupTitle(existing.title)).replace(/'/g, "\\'");
  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;">
      <h3 style="margin:0;color:#FBBF24;">⚠️ Déjà dans votre bibliothèque</h3>
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
    </div>
    <div style="background:rgba(15,23,42,0.6);border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:12px;">
      <div style="font-weight:700;font-size:0.95rem;">${escapeHtml(existing.title)}</div>
      <div style="font-size:0.8rem;color:var(--muted);margin-top:2px;">
        ${escapeHtml(existing.author || "")} • ${escapeHtml(existing.format || "")} • <b>${escapeHtml(existing.status || "")}</b>
        ${isMag ? ` • 📰 ${issueCount} numéro(s)` : ""}
      </div>
    </div>
    <div style="font-size:0.82rem;color:var(--muted);margin-bottom:12px;">
      ${isMag
        ? (detectedIssueNumber
          ? `Voulez-vous ouvrir la fiche existante pour y ajouter le numéro <b>${escapeHtml(detectedIssueNumber)}</b>, ou créer quand même une nouvelle fiche ?`
          : "Cette revue existe déjà. Voulez-vous ouvrir sa fiche pour gérer ses numéros, ou créer quand même un doublon ?")
        : "Ce livre est déjà enregistré. Voulez-vous ouvrir sa fiche existante ou continuer l'ajout malgré tout ?"}
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button type="button" class="btn btn-primary" onclick="window.openDuplicateExistingBook(${existing.id}, '${safeIssue}')">
        ${isMag ? "📰 Ouvrir la fiche de la revue" : "📖 Ouvrir la fiche existante"}
      </button>
      <button type="button" class="btn" onclick="window.allowDuplicateAddOnce('${safeNorm}')">
        ➕ Ajouter quand même (créer une nouvelle entrée)
      </button>
    </div>
  `);
}

window.pickAutocompleteSuggestion = async function (idx) {
  const item = (state.autocompleteResults || [])[idx];
  if (!item) return;
  state.autocompleteLoading = false;
  state.autocompleteResults = [];
  state.confirmedDupTitle = "";
  state.addDraft.magazine_est_current_num = null;
  state.addDraft.magazine_est_current_label = "";
  state.addDraft.magazine_ref_number = null;
  state.addDraft.magazine_ref_date = "";
  renderAutocompleteBox();
  populateDraftFromMeta(item);
  renderAddView();
  forceSyncDraftToDom();
  // Si c'est une fiche-revue BnF déjà propre, ne pas l'écraser avec Goodreads !
  if (item.format === "Magazine / Revue") {
    state.extSearchQuery = item.title || "";
    setAddEnrichBanner("Recherche du dernier numéro paru...");
    await resolveAddDraftMagazineLatest();
    setAddEnrichBanner("");
    renderAddView();
    forceSyncDraftToDom();
    const existingMag = findExistingLibraryDuplicate(item.title, item.isbn);
    if (existingMag) showDuplicateBookPopup(existingMag, "");
    return;
  }
  const fullQ = `${item.title} ${item.author || ""}`.trim();
  const enrichQ = item.isbn ? item.isbn : fullQ;
  const preferredCover = item.cover_url && /mzstatic\.com/i.test(item.cover_url) ? item.cover_url : "";
  state.extSearchQuery = fullQ;
  setSyncStatus(true, "Enrichissement...");
  setAddEnrichBanner("Auto-complétion des informations en cours...");
  try {
    const data = await apiCall("enrich_book", { q: enrichQ });
    if (data && data.best) {
      populateDraftFromMeta(data.best);
      if (preferredCover) {
        state.addDraft.cover_url = preferredCover;
      } else if (!state.addDraft.cover_url && item.cover_url) {
        state.addDraft.cover_url = item.cover_url;
      }
    }
    if (state.addDraft.format === "Magazine / Revue") {
      setAddEnrichBanner("Détection du dernier numéro actuel de la revue...");
      await resolveAddDraftMagazineLatest();
    }
    setAddEnrichBanner("");
    setSyncStatus(false, "Synchronisé");
    renderAddView();
    forceSyncDraftToDom();
    const resolvedTitle = (data && data.best && data.best.title) || state.addDraft.title;
    const resolvedIsbn = (data && data.best && data.best.isbn) || state.addDraft.isbn;
    const existingDup = findExistingLibraryDuplicate(
      resolvedTitle,
      resolvedIsbn,
      state.addDraft.series_name,
      state.addDraft.series_volume
    );
    if (existingDup) {
      showDuplicateBookPopup(existingDup, (data && data.best && data.best.detected_issue_number) || "");
    }
  } catch {
    setAddEnrichBanner("");
    setSyncStatus(false, "Synchronisé");
  }
};

window.runExternalSearch = async function () {
  const qEl = document.getElementById("ext-search-q");
  const q = qEl ? qEl.value.trim() : "";
  if (!q) return;
  state.extSearchQuery = q;
  state.autocompleteLoading = false;
  state.autocompleteResults = [];
  state.confirmedDupTitle = "";
  renderAutocompleteBox();
  setSyncStatus(true, "Recherche...");
  setAddEnrichBanner("Recherche et auto-complétion en cours...");
  try {
    const isUrl = /^https?:\/\//i.test(q) || /\b(?:amazon|audible|kobo|fnac|goodreads)\.[a-z]{2,}\//i.test(q);
    const isCode = /^\d[\d\s-]{8,16}[\dXx]$/.test(q) || /^\d{4}-?\d{3}[\dX]$/i.test(q);

    if (state.addDraft.format === "Magazine / Revue" && !isCode && !isUrl) {
      const magRes = await apiCall("quick_autocomplete", { q, format: "Magazine / Revue" });
      const list = (magRes && magRes.suggestions) || [];
      state.searchResults = list;
      if (list[0]) {
        populateDraftFromMeta(list[0]);
        await resolveAddDraftMagazineLatest();
      }
      setAddEnrichBanner("");
      setSyncStatus(false, "Synchronisé");
      renderAddView();
      forceSyncDraftToDom();
      if (list[0]) {
        const existingMag = findExistingLibraryDuplicate(state.addDraft.title, state.addDraft.isbn);
        if (existingMag) showDuplicateBookPopup(existingMag, "");
      }
      return;
    }

    // Pour une recherche par titre (ex: "Harry Potter 1", "Dune 2"), résoudre d'abord via Apple Books FR
    let queryForEnrich = q;
    let appleBest = null;
    if (!isUrl && !isCode) {
      const appleItems = await fetchAppleBooksFrClient(q);
      const appleFr = appleItems.filter((x) => x.is_fr);
      appleBest = appleFr[0] || appleItems[0] || null;
      if (appleBest && appleBest.title) {
        queryForEnrich = `${appleBest.title} ${appleBest.author || ""}`.trim();
      }
    }

    const data = await apiCall("enrich_book", { q: queryForEnrich });
    state.searchResults = data.results || [];
    if (data.best) {
      populateDraftFromMeta(data.best);
      if (appleBest && appleBest.cover_url && /mzstatic\.com/i.test(appleBest.cover_url)) {
        state.addDraft.cover_url = appleBest.cover_url;
      } else if (!state.addDraft.cover_url && appleBest && appleBest.cover_url) {
        state.addDraft.cover_url = appleBest.cover_url;
      }
      if (state.addDraft.format === "Magazine / Revue") {
        await resolveAddDraftMagazineLatest();
      }
    } else if (appleBest) {
      populateDraftFromMeta(appleBest);
    }
    setAddEnrichBanner("");
    setSyncStatus(false, "Synchronisé");
    renderAddView();
    forceSyncDraftToDom();
    const existingDup = findExistingLibraryDuplicate(
      state.addDraft.title,
      state.addDraft.isbn,
      state.addDraft.series_name,
      state.addDraft.series_volume
    );
    if (existingDup) {
      showDuplicateBookPopup(existingDup, (data && data.best && data.best.detected_issue_number) || "");
    }
  } catch (e) {
    setAddEnrichBanner("");
    setSyncStatus(false, "Erreur");
  }
};

window.applyEnrichedBook = function (idx) {
  const r = state.searchResults[idx];
  if (!r) return;
  populateDraftFromMeta(r);
  renderAddView();
};

window.submitNewBook = async function () {
  window.syncAddDraft();
  const d = state.addDraft;
  if (!d.title.trim()) return alert("Le titre du livre est obligatoire.");
  const dupBook = findExistingLibraryDuplicate(d.title, d.isbn, d.series_name, d.series_volume);
  if (dupBook && state.confirmedDupTitle !== normalizeDupTitle(dupBook.title) && state.confirmedDupTitle !== normalizeDupTitle(d.title)) {
    if (!confirm(`« ${dupBook.title} » existe déjà dans votre bibliothèque (${dupBook.status}). Voulez-vous quand même créer une nouvelle entrée ?`)) {
      return;
    }
  }

  let pal_year = d.pal_year_val && d.pal_year_val !== "Aucune" ? Number(d.pal_year_val) : null;
  let pal_month = null;
  if (d.pal_month_name && d.pal_month_name !== "Aucun") {
    const mIdx = FRENCH_MONTHS.indexOf(d.pal_month_name);
    if (mIdx >= 0) {
      const y = pal_year || new Date().getFullYear();
      pal_year = y;
      pal_month = `${y}-${String(mIdx + 1).padStart(2, "0")}`;
    }
  }

  const audioH = Math.max(0, Number(d.audio_duration_hours || 0));
  const audioM = Math.max(0, Number(d.audio_duration_mins || 0));
  const audioTotalMin = (d.format === "Audio" && (audioH > 0 || audioM > 0)) ? Math.round(audioH * 60 + audioM) : null;

  // Parser les numéros / plages / HS saisis à l'ajout d'une revue (ex: "570-584, 590, HS 12")
  let initialMagIssues = null;
  if (d.format === "Magazine / Revue" && String(d.magazine_issues_raw || "").trim()) {
    const rawParts = String(d.magazine_issues_raw).split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
    const issStatus = d.magazine_issues_status || "À lire";
    const parsedList = [];
    const seenIss = new Set();
    const todayIso = localDateKey(new Date());
    const pushIss = (numStr, isHs) => {
      const k = `${isHs ? "HS" : "N"}:${numStr}`;
      if (seenIss.has(k)) return;
      seenIss.add(k);
      parsedList.push({
        id: `${Date.now()}-${parsedList.length}-${Math.random().toString(36).slice(2, 5)}`,
        number: numStr,
        is_hs: isHs,
        title: "",
        status: issStatus,
        rating: null,
        finished_at: issStatus === "Terminé" ? todayIso : null
      });
    };
    for (const part of rawParts) {
      const rangeM = part.match(/^(\d+)\s*[-àa]\s*(\d+)$/i);
      if (rangeM) {
        const a = parseInt(rangeM[1], 10);
        const b = parseInt(rangeM[2], 10);
        if (b >= a && b - a <= 200) {
          for (let n = a; n <= b; n++) pushIss(String(n), false);
        }
      } else if (/^hs\b/i.test(part)) {
        const num = part.replace(/^hs\s*/i, "").trim() || part;
        pushIss(num, true);
      } else {
        pushIss(part.replace(/^n°\s*/i, "").trim(), false);
      }
    }
    if (parsedList.length > 0) initialMagIssues = parsedList;
  }

  let magRefNum = d.format === "Magazine / Revue" && d.magazine_ref_number ? Number(d.magazine_ref_number) : null;
  let magRefDate = d.format === "Magazine / Revue" && d.magazine_ref_date ? String(d.magazine_ref_date) : null;
  if (d.format === "Magazine / Revue" && d.magazine_frequency && !magRefNum) {
    setSyncStatus(true, "Recherche du dernier numéro...");
    const anchor = await fetchLatestMagazineAnchorClient(d.title.trim());
    if (anchor) {
      magRefNum = anchor.refNumber;
      magRefDate = isMonthlyGranularityFreq(d.magazine_frequency) ? anchor.refMonth : anchor.refDateIso;
    }
  }

  const payload = {
    isbn: d.isbn.trim() || null,
    title: d.title.trim(),
    author: d.author.trim() || "Auteur inconnu",
    author_country: d.author_country.trim() || "France",
    series_name: d.series_name.trim() || null,
    series_volume: d.series_volume !== "" && Number(d.series_volume) > 0 ? Number(d.series_volume) : null,
    publisher: d.publisher.trim() || null,
    publication_year: d.publication_year ? Number(d.publication_year) : null,
    page_count: Math.max(1, Number(d.page_count || 300)),
    chapter_count: d.chapter_count && Number(d.chapter_count) > 0 ? Number(d.chapter_count) : null,
    price: d.price !== "" && Number(d.price) > 0 ? Number(d.price) : null,
    format: d.format || "Broché",
    audio_duration_minutes: audioTotalMin,
    magazine_issues: initialMagIssues,
    magazine_frequency: d.format === "Magazine / Revue" ? (d.magazine_frequency || null) : null,
    magazine_last_release_date: magRefDate,
    magazine_ref_number: magRefNum,
    genres: d.genres.split(",").map((s) => s.trim()).filter(Boolean),
    tags: d.tags.split(",").map((s) => s.trim()).filter(Boolean),
    fantasy_subgenres: d.fantasy_subgenres || [],
    popularity_score: d.popularity_score !== "" && Number(d.popularity_score) > 0 ? Number(d.popularity_score) : null,
    cover_url: d.cover_url.trim() || null,
    summary: (d.summary || "").trim() || null,
    status: (initialMagIssues && initialMagIssues.some((i) => i.status === "En cours")) ? "En cours" : (d.status || "Bibliothèque"),
    pal_month,
    pal_year
  };

  setSyncStatus(true, "Ajout...");
  try {
    await apiCall("add_book", payload);
    state.searchResults = [];
    state.autocompleteResults = [];
    state.extSearchQuery = "";
    state.quickFormatChoice = null;
    state.lastScannedCode = "";
    state.addFormManualOpen = false;
    state.addDraft.title = "";
    state.addDraft.isbn = "";
    state.addDraft.cover_url = "";
    state.addDraft.audio_duration_hours = "";
    state.addDraft.audio_duration_mins = "";
    state.addDraft.magazine_issues_raw = "";
    state.addDraft.magazine_frequency = "";
    state.addDraft.magazine_est_current_num = null;
    state.addDraft.magazine_est_current_label = "";
    state.addDraft.magazine_ref_number = null;
    state.addDraft.magazine_ref_date = "";
    await window.syncFromServer();
    window.switchTab(payload.status === "En cours" ? "reading" : "library");
  } catch (e) {
    alert("Erreur : " + e.message);
  }
};

// ==========================================
// 4. VUE STATISTIQUES (5 SOUS-ONGLETS + CHARGEMENT À LA DEMANDE PLOTLY)
// ==========================================
const PLOTLY_CDN_URL = "https://cdn.plot.ly/plotly-2.32.0.min.js";

async function ensurePlotlyAndRender(expectedTab, renderFn) {
  if (typeof Plotly !== "undefined") return true;
  const ok = await loadScriptOnce(PLOTLY_CDN_URL);
  if (!ok || typeof Plotly === "undefined") {
    document.querySelectorAll(".chart-box").forEach((el) => {
      if (!el.innerHTML.trim()) {
        el.innerHTML = `<div style="text-align:center;color:var(--muted);padding:32px;font-size:0.82rem;">📡 Graphiques interactifs indisponibles hors-ligne.</div>`;
      }
    });
    return false;
  }
  if (state.activeTab === "stats" && state.statsSubTab === expectedTab) {
    renderFn();
  }
  return false;
}

function getFilteredBooksForStats() {
  const now = new Date();
  const curMonth = localMonthKey(now);
  const curYear = now.getFullYear();
  const nonMagBooks = state.books.filter((b) => b.format !== "Magazine / Revue");

  if (state.statsScope === "read") {
    const readBooks = nonMagBooks.filter((b) => normalizeBookStatus(b.status) === "Terminé");
    if (state.statsTimeFilter === "month") {
      return readBooks.filter((b) => String(b.finished_at || "").startsWith(curMonth));
    }
    if (state.statsTimeFilter === "year") {
      return readBooks.filter((b) => String(b.finished_at || "").startsWith(String(curYear)));
    }
    return readBooks;
  }
  if (state.statsScope === "pal_month") {
    return nonMagBooks.filter((b) => b.pal_month === curMonth);
  }
  if (state.statsScope === "pal_year") {
    return nonMagBooks.filter((b) => Number(b.pal_year) === curYear || String(b.pal_month || "").startsWith(String(curYear)));
  }
  if (state.statsScope === "biblio") {
    return nonMagBooks.filter((b) => normalizeBookStatus(b.status) === "Bibliothèque");
  }
  if (state.statsScope === "wishlist") {
    return nonMagBooks.filter((b) => normalizeBookStatus(b.status) === "Wishlist");
  }
  return nonMagBooks;
}

function renderStatsView() {
  const el = document.getElementById("view-stats");
  const now = new Date();
  const curMonthCode = localMonthKey(now);
  const curMonthFr = formatMonthYearFrench(curMonthCode);
  const curYear = now.getFullYear();

  const filteredBooks = getFilteredBooksForStats();
  const usesScopeFilter = state.statsSubTab === "catalog" || state.statsSubTab === "ratings";
  const showWrapUpButtons = state.statsSubTab === "calendar";

  el.innerHTML = `
    <div class="pills-row" style="margin-bottom:10px;">
      <button class="pill ${state.statsSubTab === "calendar" ? "active" : ""}" onclick="window.setStatsSubTab('calendar')">🗓️ Calendrier</button>
      <button class="pill ${state.statsSubTab === "dna" ? "active" : ""}" onclick="window.setStatsSubTab('dna')">🧬 Mon ADN</button>
      <button class="pill ${state.statsSubTab === "rhythm" ? "active" : ""}" onclick="window.setStatsSubTab('rhythm')">⚡ Rythme & PAL</button>
      <button class="pill ${state.statsSubTab === "catalog" ? "active" : ""}" onclick="window.setStatsSubTab('catalog')">📚 Catalogue & Genres</button>
      <button class="pill ${state.statsSubTab === "ratings" ? "active" : ""}" onclick="window.setStatsSubTab('ratings')">⭐ Notes & Radar</button>
    </div>

    ${showWrapUpButtons ? `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
        <button class="btn" style="padding:6px 11px;font-size:0.76rem;color:var(--primary-light);border-color:rgba(129,140,248,0.4);" onclick="window.exportWrapUpStory('month')">📸 Story Bilan du mois</button>
        <button class="btn" style="padding:6px 11px;font-size:0.76rem;color:#38BDF8;border-color:rgba(56,189,248,0.4);" onclick="window.exportWrapUpStory('year')">📸 Story Bilan ${curYear}</button>
      </div>
    ` : ""}

    ${usesScopeFilter ? `
      <div class="card" style="padding:12px;margin-bottom:10px;">
        <div class="grid-2">
          <div>
            <label style="margin-top:0;">🎯 Périmètre d'analyse</label>
            <select onchange="window.setStatsScope(this.value)">
              <option value="read" ${state.statsScope === "read" ? "selected" : ""}>📖 Livres lus (Historique)</option>
              <option value="pal_month" ${state.statsScope === "pal_month" ? "selected" : ""}>🎯 Ma PAL du mois (${curMonthFr})</option>
              <option value="pal_year" ${state.statsScope === "pal_year" ? "selected" : ""}>📅 Ma PAL de l'année (${curYear})</option>
              <option value="biblio" ${state.statsScope === "biblio" ? "selected" : ""}>📚 Ma Bibliothèque (Non lus)</option>
              <option value="wishlist" ${state.statsScope === "wishlist" ? "selected" : ""}>💫 Ma Wishlist</option>
            </select>
          </div>
          <div>
            <label style="margin-top:0;">📅 Période</label>
            ${state.statsScope === "read" ? `
              <select onchange="window.setStatsTimeFilter(this.value)">
                <option value="all" ${state.statsTimeFilter === "all" ? "selected" : ""}>Tout l'historique</option>
                <option value="month" ${state.statsTimeFilter === "month" ? "selected" : ""}>Mois en cours (${curMonthFr})</option>
                <option value="year" ${state.statsTimeFilter === "year" ? "selected" : ""}>Année en cours (${curYear})</option>
              </select>
            ` : `<div style="padding:10px 4px;font-size:0.83rem;color:var(--muted);"><b>${filteredBooks.length}</b> livre(s) dans ce périmètre</div>`}
          </div>
        </div>
      </div>
    ` : ""}

    <div id="stats-subview-container"></div>
  `;

  if (state.statsSubTab === "calendar") renderStatsCalendarTab();
  else if (state.statsSubTab === "dna") renderStatsDnaTab();
  else if (state.statsSubTab === "rhythm") renderStatsRhythmTab();
  else if (state.statsSubTab === "catalog") renderStatsCatalogTab(filteredBooks);
  else if (state.statsSubTab === "ratings") renderStatsRatingsTab(filteredBooks);
}

window.setStatsScope = function (s) {
  state.statsScope = s;
  renderStatsView();
};

window.setStatsTimeFilter = function (tf) {
  state.statsTimeFilter = tf;
  renderStatsView();
};

window.setStatsSubTab = function (st) {
  state.statsSubTab = st;
  renderStatsView();
};

// ------------------------------------------
// 4.1 SOUS-ONGLET CALENDRIER (SEMAINIER / MENSUEL / ANNUEL)
// ------------------------------------------
const toDateKey = localDateKey;

function renderStatsCalendarTab() {
  const box = document.getElementById("stats-subview-container");
  const mode = state.calMode;

  let bodyHtml = "";
  const todayKey = toDateKey(new Date());

  if (mode === "week") {
    const ref = new Date();
    ref.setDate(ref.getDate() + state.weekOffset * 7);
    const dayOfWeek = (ref.getDay() + 6) % 7; // 0 = Monday
    const monday = new Date(ref);
    monday.setDate(ref.getDate() - dayOfWeek);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    const dayNames = ["Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam.", "Dim."];
    let totPages = 0;
    let totMin = 0;
    const colsHtml = [];

    for (let i = 0; i < 7; i++) {
      const curD = new Date(monday);
      curD.setDate(monday.getDate() + i);
      const dKey = toDateKey(curD);
      const dStr = `${String(curD.getDate()).padStart(2, "0")}/${String(curD.getMonth() + 1).padStart(2, "0")}`;
      const daySessions = state.sessions.filter((s) => toDateKey(s.start_time) === dKey);
      const dPages = daySessions.reduce((a, s) => a + Number(s.pages_read || 0), 0);
      const dMin = daySessions.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);
      totPages += dPages;
      totMin += dMin;

      const booksMap = {};
      daySessions.forEach((s) => {
        if (!booksMap[s.book_id]) {
          booksMap[s.book_id] = { title: s.book_title, cover: s.book_cover, pages: 0 };
        }
        booksMap[s.book_id].pages += Number(s.pages_read || 0);
      });
      const booksList = Object.values(booksMap);
      const isToday = dKey === todayKey;
      const isActive = dMin > 0 || dPages > 0;
      const borderCol = isToday ? "#6366F1" : (isActive ? "#38BDF8" : "#334155");
      const bgCol = isActive ? "rgba(30,41,59,0.9)" : "rgba(15,23,42,0.4)";

      const coversHtml = booksList.length > 0
        ? booksList.map((b) => b.cover
            ? `<img src="${escapeHtml(b.cover)}" title="${escapeHtml(b.title)} (+${b.pages}p)" style="width:42px;height:62px;object-fit:cover;border-radius:4px;margin:2px auto;display:block;box-shadow:0 2px 5px rgba(0,0,0,0.5);" />`
            : `<div style="font-size:0.68rem;background:#334155;padding:2px 4px;border-radius:4px;margin:2px 0;">📖 ${escapeHtml((b.title || "").slice(0, 8))}</div>`
          ).join("")
        : `<div style="color:#475569;font-size:0.75rem;">—</div>`;

      colsHtml.push(`
        <div style="background:${bgCol};border:1.5px solid ${borderCol};border-radius:10px;padding:8px 5px;text-align:center;display:flex;flex-direction:column;justify-content:space-between;min-height:175px;">
          <div>
            <div style="font-weight:700;font-size:0.84rem;">${dayNames[i]} ${isToday ? '<span style="background:#6366F1;color:white;padding:1px 4px;border-radius:5px;font-size:0.62rem;">Auj.</span>' : ""}</div>
            <div style="font-size:0.74rem;color:var(--muted);margin-bottom:5px;">${dStr}</div>
            <div style="min-height:66px;display:flex;flex-direction:column;justify-content:center;align-items:center;">${coversHtml}</div>
          </div>
          <div style="margin-top:5px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.08);">
            <div style="font-weight:700;font-size:0.82rem;color:${isActive ? "#34D399" : "#64748B"};">${isActive ? `+${dPages} p.` : "0 p."}</div>
            <div style="font-size:0.72rem;color:var(--muted);">${isActive ? `${Math.round(dMin)} min` : "—"}</div>
          </div>
        </div>
      `);
    }

    bodyHtml = `
      <div class="grid-3" style="margin-bottom:10px;">
        <button class="btn" onclick="window.shiftCalOffset('week', -1)">◀️ Sem. préc.</button>
        <button class="btn" onclick="window.shiftCalOffset('week', 0)">Cette semaine</button>
        <button class="btn" onclick="window.shiftCalOffset('week', 1)">Sem. suiv. ▶️</button>
      </div>
      <div style="text-align:center;color:var(--primary-light);font-weight:700;margin-bottom:3px;">
        Semaine du ${monday.toLocaleDateString("fr-FR")} au ${sunday.toLocaleDateString("fr-FR")}
      </div>
      <div style="text-align:center;font-size:0.83rem;color:var(--muted);margin-bottom:12px;">
        Total semaine : <b style="color:#34D399;">+${totPages} pages</b> • <b style="color:#38BDF8;">${Math.round(totMin)} min</b>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7, minmax(88px, 1fr));gap:7px;overflow-x:auto;padding-bottom:8px;">
        ${colsHtml.join("")}
      </div>
    `;
  } else if (mode === "month") {
    const now = new Date();
    const totalM = now.getFullYear() * 12 + now.getMonth() + state.monthOffset;
    const tYear = Math.floor(totalM / 12);
    const tMonth = ((totalM % 12) + 12) % 12; // 0..11
    const numDays = new Date(tYear, tMonth + 1, 0).getDate();
    const firstWeekday = (new Date(tYear, tMonth, 1).getDay() + 6) % 7; // 0=Mon

    let totPages = 0;
    let totMin = 0;
    let activeDays = 0;
    const distinctBooks = new Set();
    const cells = [];

    for (let i = 0; i < firstWeekday; i++) {
      cells.push(`<div style="background:rgba(15,23,42,0.2);border:1px dashed rgba(51,65,85,0.3);border-radius:8px;min-height:76px;"></div>`);
    }

    for (let d = 1; d <= numDays; d++) {
      const dKey = `${tYear}-${String(tMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const daySessions = state.sessions.filter((s) => toDateKey(s.start_time) === dKey);
      const dPages = daySessions.reduce((a, s) => a + Number(s.pages_read || 0), 0);
      const dMin = daySessions.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);
      const isActive = dPages > 0 || dMin > 0;
      if (isActive) activeDays++;
      totPages += dPages;
      totMin += dMin;

      const coversMap = {};
      daySessions.forEach((s) => {
        distinctBooks.add(s.book_id);
        if (s.book_cover) coversMap[s.book_id] = s.book_cover;
      });
      const coversHtml = Object.values(coversMap)
        .slice(0, 2)
        .map((c) => `<img src="${escapeHtml(c)}" style="width:24px;height:35px;object-fit:cover;border-radius:3px;margin:1px;" />`)
        .join("");

      const isToday = dKey === todayKey;
      const borderCol = isToday ? "#6366F1" : (isActive ? "#38BDF8" : "rgba(51,65,85,0.5)");
      const bgCol = isActive ? "rgba(30,41,59,0.95)" : "rgba(15,23,42,0.4)";

      cells.push(`
        <div style="background:${bgCol};border:1px solid ${borderCol};border-radius:8px;padding:4px;min-height:76px;display:flex;flex-direction:column;justify-content:space-between;text-align:center;">
          <div style="font-weight:700;font-size:0.76rem;text-align:left;">${d}${isToday ? ' <span style="color:#6366F1;">●</span>' : ""}</div>
          <div style="display:flex;justify-content:center;align-items:center;min-height:35px;">${coversHtml}</div>
          <div style="font-size:0.64rem;font-weight:700;color:#34D399;">${isActive ? `+${dPages}p` : ""}</div>
        </div>
      `);
    }

    bodyHtml = `
      <div class="grid-3" style="margin-bottom:10px;">
        <button class="btn" onclick="window.shiftCalOffset('month', -1)">◀️ Mois préc.</button>
        <button class="btn" onclick="window.shiftCalOffset('month', 0)">Mois en cours</button>
        <button class="btn" onclick="window.shiftCalOffset('month', 1)">Mois suiv. ▶️</button>
      </div>
      <div style="text-align:center;color:var(--primary-light);font-weight:700;font-size:1.05rem;margin-bottom:3px;">
        ${FRENCH_MONTHS[tMonth]} ${tYear}
      </div>
      <div style="text-align:center;font-size:0.82rem;color:var(--muted);margin-bottom:10px;">
        <b style="color:#34D399;">+${totPages} pages</b> • <b style="color:#38BDF8;">${Math.round(totMin)} min</b> •
        <b>${activeDays}/${numDays} j. actifs</b> • <b style="color:#A78BFA;">${distinctBooks.size} livre(s)</b>
      </div>
      <div style="text-align:center;margin-bottom:12px;">
        <button class="btn" style="padding:5px 12px;font-size:0.78rem;color:var(--primary-light);border-color:rgba(129,140,248,0.45);" onclick="window.exportMonthlyCalendarStory(${tYear}, ${tMonth})">
          📸 Exporter ce calendrier en Story
        </button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center;font-weight:700;font-size:0.78rem;color:var(--primary-light);margin-bottom:5px;">
        <div>Lun</div><div>Mar</div><div>Mer</div><div>Jeu</div><div>Ven</div><div>Sam</div><div>Dim</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;">
        ${cells.join("")}
      </div>
    `;
  } else {
    const tYear = new Date().getFullYear() + state.yearOffset;
    let yearPages = 0;
    let yearMin = 0;
    const yearDays = new Set();
    const yearBooks = new Set();
    const monthCards = [];

    for (let m = 0; m < 12; m++) {
      const prefix = `${tYear}-${String(m + 1).padStart(2, "0")}`;
      const mSessions = state.sessions.filter((s) => toDateKey(s.start_time).startsWith(prefix));
      const mPages = mSessions.reduce((a, s) => a + Number(s.pages_read || 0), 0);
      const mMin = mSessions.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);
      yearPages += mPages;
      yearMin += mMin;

      const mDays = new Set();
      const coversMap = {};
      mSessions.forEach((s) => {
        const dk = toDateKey(s.start_time);
        mDays.add(dk);
        yearDays.add(dk);
        yearBooks.add(s.book_id);
        if (s.book_cover) coversMap[s.book_id] = s.book_cover;
      });

      const isActive = mPages > 0 || mMin > 0;
      const coversHtml = Object.values(coversMap)
        .slice(0, 4)
        .map((c) => `<img src="${escapeHtml(c)}" style="width:30px;height:44px;object-fit:cover;border-radius:4px;margin-right:4px;" />`)
        .join("");

      monthCards.push(`
        <div style="background:${isActive ? "rgba(30,41,59,0.9)" : "rgba(15,23,42,0.4)"};border:1.5px solid ${isActive ? "#38BDF8" : "#334155"};border-radius:10px;padding:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <span style="font-weight:700;font-size:0.92rem;">${FRENCH_MONTHS[m]}</span>
            <span style="font-size:0.73rem;color:var(--muted);">${mDays.size} j. actifs</span>
          </div>
          <div style="display:flex;align-items:center;min-height:46px;">
            ${coversHtml || `<span style="font-size:0.75rem;color:#475569;">Aucune lecture</span>`}
          </div>
          <div style="display:flex;justify-content:space-between;margin-top:6px;padding-top:5px;border-top:1px solid rgba(255,255,255,0.08);font-size:0.78rem;">
            <b style="color:${isActive ? "#34D399" : "#64748B"};">+${mPages} p.</b>
            <span style="color:var(--muted);">${isActive ? `${Math.round(mMin)} min` : "—"}</span>
          </div>
        </div>
      `);
    }

    bodyHtml = `
      <div class="grid-3" style="margin-bottom:10px;">
        <button class="btn" onclick="window.shiftCalOffset('year', -1)">◀️ ${tYear - 1}</button>
        <button class="btn" onclick="window.shiftCalOffset('year', 0)">Année actuelle</button>
        <button class="btn" onclick="window.shiftCalOffset('year', 1)">${tYear + 1} ▶️</button>
      </div>
      <div style="text-align:center;color:var(--primary-light);font-weight:700;font-size:1.1rem;margin-bottom:3px;">
        Bilan Annuel ${tYear}
      </div>
      <div style="text-align:center;font-size:0.82rem;color:var(--muted);margin-bottom:12px;">
        <b style="color:#34D399;">+${yearPages} pages</b> • <b style="color:#38BDF8;">${Math.round(yearMin)} min</b> •
        <b>${yearDays.size} jours de lecture</b> • <b style="color:#A78BFA;">${yearBooks.size} livre(s)</b>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;">
        ${monthCards.join("")}
      </div>
    `;
  }

  box.innerHTML = `
    <div class="card">
      <div class="grid-3" style="margin-bottom:12px;">
        <button class="btn ${mode === "week" ? "btn-primary" : ""}" onclick="window.setCalMode('week')">📅 Semainier</button>
        <button class="btn ${mode === "month" ? "btn-primary" : ""}" onclick="window.setCalMode('month')">🗓️ Mensuel</button>
        <button class="btn ${mode === "year" ? "btn-primary" : ""}" onclick="window.setCalMode('year')">📊 Annuel</button>
      </div>
      ${bodyHtml}
    </div>
  `;
}

window.setCalMode = function (m) {
  state.calMode = m;
  renderStatsCalendarTab();
};

window.shiftCalOffset = function (type, delta) {
  if (type === "week") state.weekOffset = delta === 0 ? 0 : state.weekOffset + delta;
  if (type === "month") state.monthOffset = delta === 0 ? 0 : state.monthOffset + delta;
  if (type === "year") state.yearOffset = delta === 0 ? 0 : state.yearOffset + delta;
  renderStatsCalendarTab();
};

// ------------------------------------------
// 4.2 SOUS-ONGLET RYTHME & PAL (FOCUS vs DÉTENTE + PLOTS + PROJECTION PAL)
// ------------------------------------------
function getBasePlotlyLayout(extra = {}) {
  return {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { color: "#F8FAFC", family: "-apple-system, BlinkMacSystemFont, sans-serif", size: 11 },
    margin: { l: 42, r: 22, t: 16, b: 64 },
    xaxis: { gridcolor: "#334155", zerolinecolor: "#334155", automargin: true },
    yaxis: { gridcolor: "#334155", zerolinecolor: "#334155", automargin: true },
    legend: {
      orientation: "h",
      yanchor: "top",
      y: -0.22,
      xanchor: "center",
      x: 0.5,
      font: { size: 11 }
    },
    ...extra
  };
}

function renderStatsRhythmTab() {
  const box = document.getElementById("stats-subview-container");
  const { globalFocusSpeed, globalChillSpeed, focusCount, chillCount, refFocusSpeed } = computeSpeeds();

  const now = Date.now();
  const s7 = state.sessions.filter((s) => now - new Date(s.start_time).getTime() <= 7 * 86400 * 1000);
  const s30 = state.sessions.filter((s) => now - new Date(s.start_time).getTime() <= 30 * 86400 * 1000);

  const wPages = s7.reduce((a, s) => a + Number(s.pages_read || 0), 0);
  const wMin = s7.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);
  const mPages = s30.reduce((a, s) => a + Number(s.pages_read || 0), 0);
  const mMin = s30.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);

  const curDate = new Date();
  const curMonthCode = localMonthKey(curDate);
  const curMonthFr = formatMonthYearFrench(curMonthCode);
  const palBooks = state.books.filter((b) => b.pal_month === curMonthCode && normalizeBookStatus(b.status) !== "Terminé");
  const pagesRemainingPal = palBooks.reduce((a, b) => a + Math.max(0, Number(b.page_count || 0) - Number(b.current_page || 0)), 0);
  const hoursNeeded = refFocusSpeed > 0 ? pagesRemainingPal / refFocusSpeed : 0;
  const lastDayOfMonth = new Date(curDate.getFullYear(), curDate.getMonth() + 1, 0).getDate();
  const daysLeft = Math.max(1, lastDayOfMonth - curDate.getDate());
  const dailyPagesNeeded = pagesRemainingPal / daysLeft;

  box.innerHTML = `
    ${renderStreakGoalsBannerHtml(true)}
    <div class="kpi-grid kpi-grid-4">
      <div class="kpi-card" style="border-color:rgba(99,102,241,0.5);">
        <div class="kpi-label">🎯 Vitesse Focus</div>
        <div class="kpi-value" style="color:#818CF8;">${globalFocusSpeed > 0 ? globalFocusSpeed.toFixed(1) + " p/h" : "—"}</div>
        <div class="kpi-sub">${focusCount} session(s) focus</div>
      </div>
      <div class="kpi-card" style="border-color:rgba(245,158,11,0.5);">
        <div class="kpi-label">🛋️ Vitesse Détente</div>
        <div class="kpi-value" style="color:#F59E0B;">${globalChillSpeed > 0 ? globalChillSpeed.toFixed(1) + " p/h" : "—"}</div>
        <div class="kpi-sub">${chillCount} session(s) détente</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">📄 Pages lues (7j)</div>
        <div class="kpi-value" style="color:#34D399;">${wPages} p.</div>
        <div class="kpi-sub">${(wMin / 60).toFixed(1)} h cette semaine</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">⏱️ Temps lu (30j)</div>
        <div class="kpi-value" style="color:#38BDF8;">${(mMin / 60).toFixed(1)} h</div>
        <div class="kpi-sub">${mPages} pages (30j)</div>
      </div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Activité Journalière (Pages & Minutes)</div>
      <div class="chart-sub">14 derniers jours actifs — Survolez ou touchez une barre pour voir les livres lus</div>
      <div id="plot-daily-activity" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Comparatif Semaine (Lun-Ven) vs Week-end (Sam-Dim)</div>
      <div class="chart-sub">Durée moyenne (min) et Vitesse moyenne (p/h) par séance</div>
      <div id="plot-weekday-weekend" class="chart-box"></div>
    </div>

    <div class="card" style="border-color:#6366F1;">
      <div style="font-size:1.05rem;font-weight:700;color:#818CF8;">
        🎯 Projection de fin de PAL (${curMonthFr}) : ${palBooks.length} livre(s) restant(s)
      </div>
      ${palBooks.length > 0 ? `
        <div style="margin-top:8px;font-size:0.9rem;line-height:1.6;">
          📄 <b>${pagesRemainingPal} pages</b> à lire pour terminer votre sélection mensuelle.<br/>
          ⏱️ Temps estimé nécessaire : <b style="color:#38BDF8;">~${hoursNeeded.toFixed(1)} heures</b> (sur base de votre vitesse Focus de ${refFocusSpeed.toFixed(1)} p/h).<br/>
          📅 Objectif quotidien restant : <b style="color:#34D399;">${dailyPagesNeeded.toFixed(1)} pages / jour</b> pendant les ${daysLeft} jours restants ce mois-ci.
        </div>
      ` : `<div style="margin-top:6px;font-size:0.86rem;color:var(--muted);">Aucun livre non terminé dans la PAL de ce mois.</div>`}
    </div>
  `;

  if (typeof Plotly === "undefined") {
    ensurePlotlyAndRender("rhythm", renderStatsRhythmTab);
    return;
  }

  // Plot 1: Daily Reading Activity
  const byDate = {};
  state.sessions.forEach((s) => {
    const dk = toDateKey(s.start_time);
    if (!dk) return;
    if (!byDate[dk]) byDate[dk] = { pages: 0, min: 0, books: new Set() };
    byDate[dk].pages += Number(s.pages_read || 0);
    byDate[dk].min += Number(s.duration_minutes || 0);
    if (s.book_title) byDate[dk].books.add(s.book_title);
  });
  const sortedDates = Object.keys(byDate).sort().slice(-14);
  const xLabels = sortedDates.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`);
  const yPages = sortedDates.map((d) => byDate[d].pages);
  const yMin = sortedDates.map((d) => Math.round(byDate[d].min * 10) / 10);
  const hoverBooks = sortedDates.map((d) => Array.from(byDate[d].books).map((b) => `<br>• ${escapeHtml(b)}`).join(""));

  Plotly.newPlot(
    "plot-daily-activity",
    [
      {
        x: xLabels,
        y: yPages,
        name: "Pages lues",
        type: "bar",
        marker: { color: "#6366F1" },
        customdata: hoverBooks,
        hovertemplate: "<b>%{x}</b><br>Pages : <b>%{y} p.</b><br><b>Livres :</b>%{customdata}<extra></extra>"
      },
      {
        x: xLabels,
        y: yMin,
        name: "Minutes lues",
        type: "scatter",
        mode: "lines+markers",
        yaxis: "y2",
        marker: { size: 7, color: "#38BDF8" },
        line: { width: 3, color: "#38BDF8" },
        hovertemplate: "<b>%{x}</b><br>Temps : <b>%{y} min</b><extra></extra>"
      }
    ],
    getBasePlotlyLayout({
      yaxis: { title: "Pages", gridcolor: "#334155" },
      yaxis2: { title: "Min", overlaying: "y", side: "right", showgrid: false },
      margin: { l: 42, r: 42, t: 16, b: 68 }
    }),
    { displayModeBar: false, responsive: true }
  );

  // Plot 2: Weekday vs Weekend
  const wkSessions = state.sessions.filter((s) => !s.is_weekend);
  const weSessions = state.sessions.filter((s) => s.is_weekend);
  const avg = (arr, field) => (arr.length > 0 ? Math.round((arr.reduce((a, s) => a + Number(s[field] || 0), 0) / arr.length) * 10) / 10 : 0);

  const cats = ["Semaine (Lun-Ven)", "Week-end (Sam-Dim)"];
  const durMeans = [avg(wkSessions, "duration_minutes"), avg(weSessions, "duration_minutes")];
  const spdMeans = [avg(wkSessions, "pages_per_hour"), avg(weSessions, "pages_per_hour")];

  Plotly.newPlot(
    "plot-weekday-weekend",
    [
      {
        x: cats,
        y: durMeans,
        name: "Durée moy. (min)",
        type: "bar",
        marker: { color: "#818CF8" },
        text: durMeans.map((v) => `${v} min`),
        textposition: "auto"
      },
      {
        x: cats,
        y: spdMeans,
        name: "Vitesse moy. (p/h)",
        type: "bar",
        marker: { color: "#34D399" },
        text: spdMeans.map((v) => `${v} p/h`),
        textposition: "auto"
      }
    ],
    getBasePlotlyLayout({ barmode: "group" }),
    { displayModeBar: false, responsive: true }
  );
}

// ------------------------------------------
// 4.3 SOUS-ONGLET CATALOGUE & GENRES (6 PLOTS PLOTLY)
// ------------------------------------------
function renderStatsCatalogTab(books) {
  const box = document.getElementById("stats-subview-container");
  const prices = books.map((b) => Number(b.price || 0)).filter((p) => p > 0);
  const totalVal = prices.reduce((a, b) => a + b, 0);
  const avgPrice = prices.length > 0 ? totalVal / prices.length : 0;
  const totalPages = books.reduce((a, b) => a + Number(b.page_count || 0), 0);
  const cph = computeCostPerHour(books, state.sessions);

  box.innerHTML = `
    <div class="kpi-grid kpi-grid-4">
      <div class="kpi-card">
        <div class="kpi-label">💶 Valeur financière</div>
        <div class="kpi-value" style="color:#34D399;">${totalVal.toFixed(2)} €</div>
        <div class="kpi-sub">${prices.length} livre(s) avec prix</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">🏷️ Prix moyen</div>
        <div class="kpi-value" style="color:#38BDF8;">${avgPrice.toFixed(2)} €</div>
        <div class="kpi-sub">par ouvrage</div>
      </div>
      <div class="kpi-card" style="border-color:rgba(245,158,11,0.45);">
        <div class="kpi-label">🎬 Coût / heure de plaisir</div>
        <div class="kpi-value" style="color:#FBBF24;">${cph.avgCostPerHour !== null ? cph.avgCostPerHour.toFixed(2) + " €/h" : "—"}</div>
        <div class="kpi-sub">${cph.bestDeal ? `Record : ${escapeHtml(cph.bestDeal.title.slice(0, 18))} (${cph.bestDeal.costPerHour.toFixed(2)} €/h)` : "Prix + sessions requis"}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">📄 Pagination totale</div>
        <div class="kpi-value" style="color:#818CF8;">${totalPages.toLocaleString("fr-FR")} p.</div>
        <div class="kpi-sub">${books.length} livre(s) dans le périmètre</div>
      </div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Top 10 des Genres</div>
      <div class="chart-sub">Survolez une barre pour voir les ouvrages associés</div>
      <div id="plot-genres" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">✨ Répartition des Sous-genres</div>
      <div class="chart-sub">Sous-genres représentés dans ce périmètre</div>
      <div id="plot-subgenres" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Top 15 des Tags & Tropes</div>
      <div class="chart-sub">Treemap proportionnelle aux occurrences dans vos livres</div>
      <div id="plot-tags" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Nationalité des Auteurs</div>
      <div class="chart-sub">Répartition géographique des auteurs</div>
      <div id="plot-countries" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Répartition par Format d'Édition</div>
      <div class="chart-sub">Broché, Poche, Relié, Numérique, Audio</div>
      <div id="plot-formats" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Morphologie des Livres (Pagination)</div>
      <div class="chart-sub">Distribution par tranche de nombre de pages</div>
      <div id="plot-book-sizes" class="chart-box"></div>
    </div>
  `;

  if (typeof Plotly === "undefined") {
    ensurePlotlyAndRender("catalog", () => renderStatsCatalogTab(getFilteredBooksForStats()));
    return;
  }

  const buildPreview = (titles) => {
    const sample = titles.slice(0, 4).map((t) => `<br>• ${escapeHtml(t)}`).join("");
    return titles.length > 4 ? `${sample}<br><i>... et ${titles.length - 4} autre(s)</i>` : sample;
  };

  // 1. Genres
  const genreMap = {};
  books.forEach((b) => {
    (b.genres || []).forEach((g) => {
      const k = g.trim();
      if (!k) return;
      if (!genreMap[k]) genreMap[k] = [];
      if (!genreMap[k].includes(b.title)) genreMap[k].push(b.title);
    });
  });
  const sortedGenres = Object.entries(genreMap).sort((a, b) => a[1].length - b[1].length).slice(-10);
  Plotly.newPlot(
    "plot-genres",
    [
      {
        type: "bar",
        orientation: "h",
        y: sortedGenres.map((x) => x[0]),
        x: sortedGenres.map((x) => x[1].length),
        text: sortedGenres.map((x) => x[1].length),
        textposition: "auto",
        customdata: sortedGenres.map((x) => buildPreview(x[1])),
        marker: { color: "#6366F1" },
        hovertemplate: "<b>%{y}</b> : %{x} livre(s)<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({ showlegend: false, margin: { l: 110, r: 20, t: 12, b: 36 } }),
    { displayModeBar: false, responsive: true }
  );

  // 2. Fantasy Subgenres
  const subgMap = {};
  books.forEach((b) => {
    (b.fantasy_subgenres || []).forEach((s) => {
      const k = s.trim();
      if (!k || k === "Aucun") return;
      if (!subgMap[k]) subgMap[k] = [];
      if (!subgMap[k].includes(b.title)) subgMap[k].push(b.title);
    });
  });
  const sortedSubg = Object.entries(subgMap).sort((a, b) => a[1].length - b[1].length);
  Plotly.newPlot(
    "plot-subgenres",
    [
      {
        type: "bar",
        orientation: "h",
        y: sortedSubg.length ? sortedSubg.map((x) => x[0]) : ["Aucun sous-genre"],
        x: sortedSubg.length ? sortedSubg.map((x) => x[1].length) : [0],
        text: sortedSubg.map((x) => x[1].length),
        textposition: "auto",
        customdata: sortedSubg.map((x) => buildPreview(x[1])),
        marker: { color: "#D946EF" },
        hovertemplate: "<b>%{y}</b> : %{x} livre(s)<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({ showlegend: false, margin: { l: 130, r: 20, t: 12, b: 36 } }),
    { displayModeBar: false, responsive: true }
  );

  // 3. Tags Treemap
  const tagMap = {};
  books.forEach((b) => {
    (b.tags || []).forEach((t) => {
      const k = t.trim();
      if (!k) return;
      if (!tagMap[k]) tagMap[k] = [];
      if (!tagMap[k].includes(b.title)) tagMap[k].push(b.title);
    });
  });
  const sortedTags = Object.entries(tagMap).sort((a, b) => b[1].length - a[1].length).slice(0, 15);
  if (sortedTags.length > 0) {
    Plotly.newPlot(
      "plot-tags",
      [
        {
          type: "treemap",
          labels: sortedTags.map((x) => x[0]),
          parents: sortedTags.map(() => ""),
          values: sortedTags.map((x) => x[1].length),
          customdata: sortedTags.map((x) => buildPreview(x[1])),
          textinfo: "label+value",
          hovertemplate: "<b>%{label}</b> : %{value} livre(s)<br>%{customdata}<extra></extra>"
        }
      ],
      getBasePlotlyLayout({ margin: { l: 10, r: 10, t: 10, b: 10 } }),
      { displayModeBar: false, responsive: true }
    );
  } else {
    document.getElementById("plot-tags").innerHTML = `<div style="text-align:center;color:var(--muted);padding:40px;">Aucun tag/trope renseigné sur ce périmètre.</div>`;
  }

  // 4. Author Countries Donut
  const countryMap = {};
  books.forEach((b) => {
    const c = b.author_country || "Inconnu";
    if (!countryMap[c]) countryMap[c] = [];
    countryMap[c].push(`${b.title} (${b.author})`);
  });
  const sortedCountries = Object.entries(countryMap).sort((a, b) => b[1].length - a[1].length);
  Plotly.newPlot(
    "plot-countries",
    [
      {
        type: "pie",
        hole: 0.45,
        labels: sortedCountries.map((x) => x[0]),
        values: sortedCountries.map((x) => x[1].length),
        customdata: sortedCountries.map((x) => buildPreview(x[1])),
        textinfo: "percent",
        hovertemplate: "<b>%{label}</b> : %{value} livre(s) (%{percent})<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({
      margin: { l: 20, r: 20, t: 15, b: 75 },
      legend: { orientation: "h", yanchor: "top", y: -0.15, xanchor: "center", x: 0.5 }
    }),
    { displayModeBar: false, responsive: true }
  );

  // 5. Formats Pie
  const fmtMap = {};
  books.forEach((b) => {
    const f = b.format || "Broché";
    if (!fmtMap[f]) fmtMap[f] = [];
    fmtMap[f].push(b.title);
  });
  const sortedFmts = Object.entries(fmtMap).sort((a, b) => b[1].length - a[1].length);
  Plotly.newPlot(
    "plot-formats",
    [
      {
        type: "pie",
        hole: 0.35,
        labels: sortedFmts.map((x) => x[0]),
        values: sortedFmts.map((x) => x[1].length),
        customdata: sortedFmts.map((x) => buildPreview(x[1])),
        textinfo: "percent",
        hovertemplate: "<b>%{label}</b> : %{value} livre(s) (%{percent})<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({
      margin: { l: 20, r: 20, t: 15, b: 75 },
      legend: { orientation: "h", yanchor: "top", y: -0.15, xanchor: "center", x: 0.5 }
    }),
    { displayModeBar: false, responsive: true }
  );

  // 6. Book Sizes
  const sizeCats = ["< 300 p.", "300–499 p.", "500–799 p.", "800+ p."];
  const sizeMap = { "< 300 p.": [], "300–499 p.": [], "500–799 p.": [], "800+ p.": [] };
  books.forEach((b) => {
    const p = Number(b.page_count || 0);
    const label = `${b.title} (${p} p.)`;
    if (p < 300) sizeMap["< 300 p."].push(label);
    else if (p < 500) sizeMap["300–499 p."].push(label);
    else if (p < 800) sizeMap["500–799 p."].push(label);
    else sizeMap["800+ p."].push(label);
  });

  Plotly.newPlot(
    "plot-book-sizes",
    [
      {
        type: "bar",
        x: sizeCats,
        y: sizeCats.map((c) => sizeMap[c].length),
        text: sizeCats.map((c) => sizeMap[c].length),
        textposition: "auto",
        marker: { color: ["#38BDF8", "#818CF8", "#A855F7", "#EC4899"] },
        customdata: sizeCats.map((c) => buildPreview(sizeMap[c])),
        hovertemplate: "<b>%{x}</b> : %{y} livre(s)<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({ showlegend: false, margin: { l: 38, r: 20, t: 15, b: 40 } }),
    { displayModeBar: false, responsive: true }
  );
}

// ------------------------------------------
// 4.4 SOUS-ONGLET NOTES & RADAR (RADAR 5 CRITÈRES + CORRÉLATION)
// ------------------------------------------
function renderStatsRatingsTab(books) {
  const box = document.getElementById("stats-subview-container");
  const rated = books.filter((b) => b.rating_global !== null && b.rating_global !== undefined && Number(b.rating_global) > 0);
  const avgGlobal = rated.length > 0 ? rated.reduce((a, b) => a + Number(b.rating_global), 0) / rated.length : 0;
  const favs = rated.filter((b) => Number(b.rating_global) >= 4.5);

  box.innerHTML = `
    <div class="kpi-grid kpi-grid-3">
      <div class="kpi-card">
        <div class="kpi-label">⭐ Note moyenne</div>
        <div class="kpi-value" style="color:#FBBF24;">${rated.length > 0 ? avgGlobal.toFixed(2) + " / 5" : "—"}</div>
        <div class="kpi-sub">sur ${rated.length} livre(s) noté(s)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">💛 Coups de cœur</div>
        <div class="kpi-value" style="color:#F472B6;">${favs.length}</div>
        <div class="kpi-sub">note ≥ 4.5 / 5</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">📊 Taux d'évaluation</div>
        <div class="kpi-value" style="color:#38BDF8;">${books.length > 0 ? Math.round((rated.length / books.length) * 100) : 0}%</div>
        <div class="kpi-sub">du périmètre sélectionné</div>
      </div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Profil d'Évaluation (Moyenne des 5 Sous-Critères)</div>
      <div class="chart-sub">Rythme • Personnages • Worldbuilding • Plume • Intrigue (/5)</div>
      <div id="plot-radar" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Note Communauté vs Votre Note Personnelle</div>
      <div class="chart-sub">Comparaison avec la ligne d'accord parfait (y = x)</div>
      <div id="plot-correlation" class="chart-box"></div>
    </div>
  `;

  if (typeof Plotly === "undefined") {
    ensurePlotlyAndRender("ratings", () => renderStatsRatingsTab(getFilteredBooksForStats()));
    return;
  }

  if (rated.length === 0) {
    document.getElementById("plot-radar").innerHTML = `<div style="text-align:center;color:var(--muted);padding:40px;">Aucun livre évalué dans ce périmètre.</div>`;
    document.getElementById("plot-correlation").innerHTML = `<div style="text-align:center;color:var(--muted);padding:40px;">Aucun livre évalué dans ce périmètre.</div>`;
    return;
  }

  const meanCrit = (field) => {
    const vals = rated.map((b) => b[field]).filter((v) => v !== null && v !== undefined && Number(v) > 0);
    return vals.length > 0 ? Math.round((vals.reduce((a, b) => a + Number(b), 0) / vals.length) * 100) / 100 : 0;
  };

  const rVals = [
    meanCrit("rating_pacing"),
    meanCrit("rating_chars"),
    meanCrit("rating_world"),
    meanCrit("rating_writing"),
    meanCrit("rating_plot")
  ];
  rVals.push(rVals[0]);
  const rCats = ["Rythme", "Personnages", "Worldbuilding", "Plume", "Intrigue", "Rythme"];

  Plotly.newPlot(
    "plot-radar",
    [
      {
        type: "scatterpolar",
        r: rVals,
        theta: rCats,
        fill: "toself",
        fillcolor: "rgba(99, 102, 241, 0.3)",
        line: { color: "#818CF8", width: 2 },
        hovertemplate: "<b>%{theta}</b> : %{r:.2f} / 5<extra></extra>"
      }
    ],
    {
      paper_bgcolor: "rgba(0,0,0,0)",
      font: { color: "#F8FAFC", size: 11 },
      polar: {
        bgcolor: "rgba(0,0,0,0)",
        radialaxis: { visible: true, range: [0, 5], gridcolor: "#334155", linecolor: "#334155" },
        angularaxis: { gridcolor: "#334155" }
      },
      margin: { l: 45, r: 45, t: 25, b: 25 },
      showlegend: false
    },
    { displayModeBar: false, responsive: true }
  );

  const bothRated = rated.filter((b) => b.popularity_score !== null && b.popularity_score !== undefined && Number(b.popularity_score) > 0);
  if (bothRated.length > 0) {
    Plotly.newPlot(
      "plot-correlation",
      [
        {
          type: "scatter",
          mode: "markers",
          name: "Livres notés",
          x: bothRated.map((b) => b.popularity_score),
          y: bothRated.map((b) => b.rating_global),
          text: bothRated.map((b) => `${b.title} (${b.author})`),
          marker: { size: 10, color: "#38BDF8" },
          hovertemplate: "<b>%{text}</b><br>Communauté : %{x}/5<br>Votre note : %{y}/5<extra></extra>"
        },
        {
          type: "scatter",
          mode: "lines",
          name: "Accord parfait (y=x)",
          x: [2, 5],
          y: [2, 5],
          line: { color: "#64748B", dash: "dash" }
        }
      ],
      getBasePlotlyLayout({
        xaxis: { title: "Note Communauté (/5)", range: [2.2, 5.1], gridcolor: "#334155" },
        yaxis: { title: "Votre Note (/5)", range: [1.0, 5.2], gridcolor: "#334155" },
        margin: { l: 48, r: 20, t: 15, b: 70 }
      }),
      { displayModeBar: false, responsive: true }
    );
  } else {
    document.getElementById("plot-correlation").innerHTML = `<div style="text-align:center;color:var(--muted);padding:40px;">Ajoutez une note communauté sur vos livres notés pour voir la corrélation.</div>`;
  }
}

// ------------------------------------------
// 4.5 SOUS-ONGLET 🧬 MON ADN LECTEUR (ANALYSEUR HOLISTIQUE)
// ------------------------------------------
function renderStatsDnaTab() {
  const box = document.getElementById("stats-subview-container");
  if (!box || typeof window.computeReaderDna !== "function") return;
  const dna = window.computeReaderDna();

  const maxSpeed = Math.max(1, ...dna.speedCurve.map((c) => c.pph));
  const maxSlotPct = Math.max(1, ...dna.slots.map((s) => s.pct));

  box.innerHTML = `
    <div class="card" style="background:linear-gradient(135deg, rgba(99,102,241,0.18), rgba(56,189,248,0.1));border-color:rgba(129,140,248,0.45);">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
        <div>
          <div style="font-size:0.72rem;font-weight:700;letter-spacing:0.06em;color:var(--primary-light);text-transform:uppercase;">🧬 Ton Archétype Lecteur</div>
          <div style="font-size:1.35rem;font-weight:800;margin-top:4px;">${dna.archetype.emoji} ${escapeHtml(dna.archetype.title)}</div>
          <div style="font-size:0.83rem;color:var(--muted);margin-top:4px;line-height:1.4;">${escapeHtml(dna.archetype.desc)}</div>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;font-size:0.78rem;color:#CBD5E1;">
        <span>📚 <b>${dna.finishedCount}</b> terminés</span>
        <span>•</span>
        <span>⏱️ <b>${dna.totalHours} h</b> lues</span>
        ${dna.avgRating ? `<span>•</span><span>⭐ <b>${dna.avgRating}/5</b> moy.</span>` : ""}
      </div>
      <button class="btn btn-primary" style="width:100%;margin-top:12px;padding:9px;font-size:0.84rem;" onclick="window.exportReaderDnaStory()">
        📸 Partager ma carte ADN (Story)
      </button>
    </div>

    <div class="card">
      <div style="font-weight:800;font-size:0.95rem;margin-bottom:6px;">🎯 Moteurs de tes coups de cœur</div>
      ${dna.topDriver ? `
        <div style="font-size:0.82rem;color:#CBD5E1;margin-bottom:10px;line-height:1.45;">
          Ton critère le plus décisif est <b>${dna.topDriver.emoji} ${dna.topDriver.label}</b> (moyenne <b>${dna.topDriver.avgTop}/5</b> sur tes meilleures lectures)${dna.forgivenCriterion && dna.forgivenCriterion.key !== dna.topDriver.key ? `, tandis que tu pardonnes plus facilement <b>${dna.forgivenCriterion.emoji} ${dna.forgivenCriterion.label}</b>.` : "."}
        </div>
        <div style="display:grid;gap:8px;">
          ${dna.rankedCriteria.map((c) => {
            const barW = Math.max(8, Math.round((c.avgTop / 5) * 100));
            return `
              <div>
                <div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-bottom:3px;">
                  <span>${c.emoji} <b>${c.label}</b></span>
                  <span style="color:var(--primary-light);">Tops : <b>${c.avgTop}/5</b> <span style="color:var(--muted);">(moy. ${c.avgAll})</span></span>
                </div>
                <div class="progress-track" style="height:7px;">
                  <div class="progress-fill" style="width:${barW}%;"></div>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      ` : `
        <div style="font-size:0.82rem;color:var(--muted);">
          Note au moins 2 livres avec les critères détaillés (Intrigue, Personnages, Worldbuilding, Plume, Rythme) pour révéler ce qui déclenche tes coups de cœur.
        </div>
      `}
    </div>

    <div class="card">
      <div style="font-weight:800;font-size:0.95rem;margin-bottom:6px;">📈 Dynamique de vitesse au fil d'un livre</div>
      <div style="font-size:0.82rem;color:#CBD5E1;margin-bottom:10px;">${escapeHtml(dna.curveInsight)}</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
        ${dna.speedCurve.map((c) => {
          const pctH = c.pph > 0 ? Math.max(18, Math.round((c.pph / maxSpeed) * 100)) : 8;
          return `
            <div style="background:rgba(15,23,42,0.55);border:1px solid var(--border);border-radius:10px;padding:10px 6px;text-align:center;">
              <div style="height:56px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:6px;">
                <div style="width:32px;height:${pctH}%;background:linear-gradient(180deg,#38BDF8,#6366F1);border-radius:6px 6px 2px 2px;"></div>
              </div>
              <div style="font-weight:800;font-size:0.92rem;color:${c.pph > 0 ? "#F8FAFC" : "var(--muted)"};">${c.pph > 0 ? `${c.pph} p/h` : "—"}</div>
              <div style="font-size:0.7rem;color:var(--muted);margin-top:2px;">${c.label}</div>
            </div>
          `;
        }).join("")}
      </div>
    </div>

    <div class="card">
      <div style="font-weight:800;font-size:0.95rem;margin-bottom:8px;">🕒 Habitudes horaires & Style</div>
      <div style="display:grid;gap:7px;margin-bottom:10px;">
        ${dna.slots.map((sl) => {
          const w = Math.max(4, Math.round((sl.pct / maxSlotPct) * 100));
          const isPeak = sl.id === dna.peakTimeSlot.id && sl.pct > 0;
          return `
            <div>
              <div style="display:flex;justify-content:space-between;font-size:0.77rem;margin-bottom:2px;">
                <span>${sl.emoji} ${sl.label} ${isPeak ? '<b style="color:#38BDF8;">★ Pic</b>' : ""}</span>
                <span><b>${sl.pct}%</b>${sl.pph > 0 ? ` <span style="color:var(--muted);">(${sl.pph} p/h)</span>` : ""}</span>
              </div>
              <div class="progress-track" style="height:6px;">
                <div class="progress-fill" style="width:${w}%;background:${isPeak ? "linear-gradient(90deg,#38BDF8,#818CF8)" : "rgba(129,140,248,0.55)"};"></div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;font-size:0.77rem;color:#CBD5E1;padding-top:8px;border-top:1px solid var(--border);">
        <span>🎯 Focus : <b>${dna.focusPct}%</b> vs 🛋️ Détente : <b>${100 - dna.focusPct}%</b></span>
        <span>•</span>
        <span>📅 Week-end : <b>${dna.weekendPct}%</b></span>
        ${dna.peakSpeedSlot ? `<span>•</span><span>⚡ Plus rapide : <b>${dna.peakSpeedSlot.emoji} ${dna.peakSpeedSlot.pph} p/h</b></span>` : ""}
      </div>
    </div>

    <div class="card">
      <div style="font-weight:800;font-size:0.95rem;margin-bottom:8px;">📚 Empreinte Genres, DNF & Thèmes de tes notes</div>
      ${dna.genreStats.length > 0 ? `
        <div style="display:grid;gap:6px;margin-bottom:12px;">
          ${dna.genreStats.map((g) => `
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.8rem;padding:6px 9px;background:rgba(15,23,42,0.5);border-radius:8px;">
              <b>${escapeHtml(g.genre)}</b>
              <span style="color:var(--muted);">
                <b style="color:var(--text);">${g.read}</b> lus
                ${g.avgRating ? ` • <b style="color:#FBBF24;">★ ${g.avgRating}</b>` : ""}
                ${g.dnf > 0 ? ` • <span style="color:#F87171;">${g.dnfRate}% DNF</span>` : ""}
              </span>
            </div>
          `).join("")}
        </div>
      ` : `<div style="font-size:0.8rem;color:var(--muted);margin-bottom:10px;">Termine quelques livres pour voir ton empreinte par genre.</div>`}

      ${dna.topKeywords.length > 0 ? `
        <div style="font-size:0.76rem;color:var(--muted);margin-bottom:6px;">💬 Mots & motifs récurrents dans tes notes et critiques :</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${dna.topKeywords.map((k) => `<span style="padding:4px 10px;border-radius:999px;background:rgba(56,189,248,0.14);border:1px solid rgba(56,189,248,0.35);font-size:0.76rem;color:#7DD3FC;">#${escapeHtml(k.word)} <span style="opacity:0.7;">(${k.count})</span></span>`).join("")}
        </div>
      ` : `<div style="font-size:0.78rem;color:var(--muted);">Ajoute des notes et critiques finales pour extraire tes thèmes récurrents.</div>`}
    </div>
  `;
}

// ==========================================
// 5. MODALES (NOTATION MULTI-CRITÈRES + FICHE 3 ONGLETS)
// ==========================================
window.state = state;
window.apiCall = apiCall;

let modalHistoryStack = [];

function buildBackBarHtml() {
  if (modalHistoryStack.length === 0) return "";
  return `
    <div id="modal-back-bar" style="margin-bottom:8px;">
      <button type="button" class="btn" style="padding:4px 10px;font-size:0.76rem;color:var(--primary-light);" onclick="window.popModal()">← Retour</button>
    </div>
  `;
}

function openModal(html, opts = {}) {
  const dlg = document.getElementById("app-modal");
  const contentEl = document.getElementById("modal-content");
  if (!dlg || !contentEl) return;

  if (opts && opts.push && dlg.open && contentEl.innerHTML.trim()) {
    const prevRaw = contentEl.innerHTML.replace(/^[\s\S]*?<div id="modal-back-bar"[\s\S]*?<\/div>\s*/i, "");
    modalHistoryStack.push(prevRaw);
  } else if (!opts || (!opts.push && !opts.replaceTop)) {
    modalHistoryStack = [];
  }

  contentEl.innerHTML = buildBackBarHtml() + html;
  if (!dlg.open) dlg.showModal();
}
window.openModal = openModal;

window.popModal = function () {
  const dlg = document.getElementById("app-modal");
  const contentEl = document.getElementById("modal-content");
  if (modalHistoryStack.length > 0 && contentEl) {
    const prev = modalHistoryStack.pop();
    contentEl.innerHTML = buildBackBarHtml() + prev;
    return;
  }
  if (dlg && dlg.open) dlg.close();
};

window.closeModal = function () {
  modalHistoryStack = [];
  state.bookModalId = null;
  const dlg = document.getElementById("app-modal");
  if (dlg && dlg.open) dlg.close();
};

function renderRatingSlidersHtml(book, prefix) {
  const criteria = [
    { key: "rating_global", label: "🌟 Note Globale (/5)", desc: "0.0 = Non noté" },
    { key: "rating_pacing", label: "⚡ Rythme (/5)", desc: "" },
    { key: "rating_chars", label: "👥 Personnages (/5)", desc: "" },
    { key: "rating_world", label: "🌍 Worldbuilding / Univers (/5)", desc: "" },
    { key: "rating_writing", label: "🪶 Plume / Style (/5)", desc: "" },
    { key: "rating_plot", label: "🧩 Intrigue (/5)", desc: "" }
  ];

  return criteria
    .map((c) => {
      const val = Number(book[c.key] || 0);
      return `
        <div class="rating-slider-row">
          <div class="rating-slider-header">
            <span>${c.label}</span>
            <span class="rating-val-badge" id="${prefix}-val-${c.key}">${val > 0 ? val.toFixed(2) + " / 5" : "0.0 (Non noté)"}</span>
          </div>
          <input type="range" min="0" max="5" step="0.25" id="${prefix}-${c.key}" value="${val}"
            oninput="document.getElementById('${prefix}-val-${c.key}').textContent = Number(this.value) > 0 ? Number(this.value).toFixed(2) + ' / 5' : '0.0 (Non noté)'" />
        </div>
      `;
    })
    .join("");
}

function readRatingSliders(prefix) {
  const getVal = (k) => {
    const el = document.getElementById(`${prefix}-${k}`);
    if (!el) return null;
    const v = Number(el.value);
    return v > 0 ? v : null;
  };
  const pacing = getVal("rating_pacing");
  const chars = getVal("rating_chars");
  const world = getVal("rating_world");
  const writing = getVal("rating_writing");
  const plot = getVal("rating_plot");
  let g = getVal("rating_global");

  // Si l'utilisateur a noté des sous-critères sans bouger la Note Globale restée à 0, calculer automatiquement la moyenne
  if (!g) {
    const subs = [pacing, chars, world, writing, plot].filter((v) => v !== null && v > 0);
    if (subs.length > 0) {
      const avg = subs.reduce((a, v) => a + v, 0) / subs.length;
      g = Math.round(avg * 4) / 4;
    } else {
      return {
        rating_global: null,
        rating_pacing: null,
        rating_chars: null,
        rating_world: null,
        rating_writing: null,
        rating_plot: null
      };
    }
  }

  return {
    rating_global: g,
    rating_pacing: pacing,
    rating_chars: chars,
    rating_world: world,
    rating_writing: writing,
    rating_plot: plot
  };
}

window.openFinishBookModal = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const todayIso = localDateKey(new Date());

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <h3 style="margin:0;">🌟 Clôture de « ${escapeHtml(book.title)} »</h3>
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
    </div>
    <div style="font-size:0.8rem;color:var(--muted);margin-bottom:10px;">
      💡 Laissez tous les curseurs à 0.0 pour clôturer sans attribuer de note.
    </div>

    <label>Date de fin de lecture</label>
    <input type="date" id="fin-date" value="${book.finished_at || todayIso}" style="margin-bottom:10px;" />

    ${renderRatingSlidersHtml(book, "fin")}

    <label>Votre avis & critique finale</label>
    <textarea id="fin-review" rows="3" placeholder="Ce que vous avez pensé de cette œuvre...">${escapeHtml(book.final_review || "")}</textarea>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;">
      <button class="btn btn-success" onclick="window.confirmFinishBook(${book.id}, ${book.page_count})">✅ Clôturer la lecture</button>
      <button class="btn" onclick="window.closeModal()">Annuler</button>
    </div>
  `);
};

window.confirmFinishBook = async function (bookId, pageCount) {
  const finished_at = document.getElementById("fin-date").value || localDateKey(new Date());
  const final_review = document.getElementById("fin-review").value.trim() || null;
  const ratings = readRatingSliders("fin");
  window.closeModal();
  await apiCall("update_book", {
    book_id: bookId,
    data: {
      status: "Terminé",
      current_page: pageCount,
      finished_at,
      final_review,
      ...ratings
    }
  });
  await window.syncFromServer();
};

window.openQuickNoteModal = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  openModal(`
    <h3 style="margin-top:0;">✍️ Note / Citation</h3>
    <div style="font-size:0.83rem;color:var(--muted);margin-bottom:10px;">${escapeHtml(book.title)}</div>
    <div class="grid-3">
      <div>
        <label>Type</label>
        <select id="m-note-type">
          <option>Citation</option>
          <option>Commentaire</option>
          <option>Théorie</option>
          <option>Personnage</option>
        </select>
      </div>
      <div>
        <label>Page</label>
        <input type="number" id="m-note-page" value="${book.current_page || 0}" />
      </div>
      <div>
        <label>Chapitre</label>
        <input type="number" id="m-note-chap" value="0" />
      </div>
    </div>
    <label>Contenu *</label>
    <textarea id="m-note-content" rows="4" placeholder="Votre citation ou réflexion..."></textarea>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;">
      <button class="btn btn-primary" onclick="window.saveQuickNote(${book.id})">💾 Enregistrer</button>
      <button class="btn" onclick="window.closeModal()">Fermer</button>
    </div>
  `);
};

window.saveQuickNote = async function (bookId) {
  const content = document.getElementById("m-note-content").value.trim();
  if (!content) return alert("Le contenu est vide.");
  const note_type = document.getElementById("m-note-type").value;
  const page_number = Number(document.getElementById("m-note-page").value || 0);
  const chapter_number = Number(document.getElementById("m-note-chap").value || 0);
  window.closeModal();
  await apiCall("add_note", {
    book_id: bookId,
    note_type,
    page_number: page_number > 0 ? page_number : null,
    chapter_number: chapter_number > 0 ? chapter_number : null,
    content
  });
  await window.syncFromServer();
};

window.openManualSessionModal = function (bookId, inputMode = "default") {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const curP = Number(book.current_page || 0);
  const totP = Math.max(1, Number(book.page_count || 1));
  const isAudio = /audio/i.test(book.format || "");
  const isEbook = /num[ée]rique|ebook/i.test(book.format || "");
  const audioTotal = Number(book.audio_duration_minutes || 0);
  const audioCur = Number(book.audio_current_minutes || 0);
  const useAudioTracking = isAudio && audioTotal > 0;
  const showPctToggle = useAudioTracking || isEbook || isAudio;
  const isPctMode = showPctToggle && inputMode === "pct";

  let inputsHtml = "";
  if (isPctMode) {
    const startPct = useAudioTracking
      ? Math.round((audioCur / audioTotal) * 100)
      : Math.round((curP / totP) * 100);
    const endPct = Math.min(100, startPct + 10);
    inputsHtml = `
      <div class="grid-2">
        <div>
          <label>Départ (%)</label>
          <input type="number" id="m-sess-start-pct" min="0" max="100" value="${startPct}" />
        </div>
        <div>
          <label>Fin (%)</label>
          <input type="number" id="m-sess-end-pct" min="0" max="100" value="${endPct}" />
        </div>
      </div>
    `;
  } else if (useAudioTracking) {
    const sugEnd = Math.min(audioTotal, audioCur + 30);
    inputsHtml = `
      <div class="grid-2">
        <div>
          <label>Position fin (Heures)</label>
          <input type="number" id="m-sess-audio-h" min="0" value="${Math.floor(sugEnd / 60)}" />
        </div>
        <div>
          <label>Position fin (Minutes)</label>
          <input type="number" id="m-sess-audio-m" min="0" max="59" value="${sugEnd % 60}" />
        </div>
      </div>
      <div style="font-size:0.76rem;color:var(--muted);margin-top:4px;">Position actuelle : ${formatAudioHM(audioCur)} / ${formatAudioHM(audioTotal)}</div>
    `;
  } else {
    inputsHtml = `
      <div class="grid-2">
        <div>
          <label>Page départ</label>
          <input type="number" id="m-sess-start" value="${curP}" />
        </div>
        <div>
          <label>Page fin</label>
          <input type="number" id="m-sess-end" value="${Math.min(totP, curP + 25)}" />
        </div>
      </div>
    `;
  }

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
      <h3 style="margin:0;">➕ Session manuelle</h3>
      ${showPctToggle ? `
        <div style="display:flex;gap:4px;">
          <button class="pill ${!isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.openManualSessionModal(${book.id}, 'default')">${useAudioTracking ? "🎧 h / min" : "📖 Pages"}</button>
          <button class="pill ${isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.openManualSessionModal(${book.id}, 'pct')">📊 %</button>
        </div>
      ` : ""}
    </div>
    ${!isAudio ? `
      <label>Mode de lecture</label>
      <select id="m-sess-mode">
        <option value="focus">🎯 Lecture Focus (Concentrée)</option>
        <option value="chill">🛋️ Lecture Détente (Transports, TV, interruptions)</option>
      </select>
    ` : `<div style="font-size:0.78rem;color:var(--muted);margin-bottom:8px;">🎧 Session audio (exclue de la vitesse Focus pages/h).</div>`}
    ${inputsHtml}
    <div style="margin-top:8px;">
      <button type="button" class="btn" style="padding:5px 10px;font-size:0.76rem;color:#34D399;border-color:rgba(52,211,153,0.45);" onclick="window.fillEndOfBookInput('manual', ${book.id})">
        ${isPctMode ? "🏁 Fin du livre (100%)" : (useAudioTracking ? `🏁 Fin du livre (${formatAudioHM(audioTotal)})` : `🏁 Fin du livre (p. ${totP})`)}
      </button>
    </div>
    <label>Durée réelle de la session (minutes)</label>
    <input type="number" id="m-sess-dur" value="30" />
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;">
      <button class="btn btn-primary" onclick="window.saveManualSession(${book.id}, '${isPctMode ? "pct" : "default"}')">💾 Ajouter</button>
      <button class="btn" onclick="window.closeModal()">Annuler</button>
    </div>
  `);
};

window.saveManualSession = async function (bookId, inputMode = "default") {
  const book = state.books.find((b) => b.id === Number(bookId));
  const totP = Math.max(1, Number((book && book.page_count) || 1));
  const curP = Number((book && book.current_page) || 0);
  const isAudio = Boolean(book && /audio/i.test(book.format || ""));
  const audioTotal = Number((book && book.audio_duration_minutes) || 0);
  const useAudioTracking = isAudio && audioTotal > 0;

  const modeEl = document.getElementById("m-sess-mode");
  const is_focused = isAudio ? false : (modeEl ? modeEl.value === "focus" : true);
  const duration_minutes = Math.max(0.5, Number(document.getElementById("m-sess-dur").value || 30));

  let start_page = curP;
  let end_page = curP;
  let audio_end_minutes = null;

  if (inputMode === "pct") {
    const sPct = Math.max(0, Math.min(100, Number(document.getElementById("m-sess-start-pct").value || 0)));
    const ePct = Math.max(sPct, Math.min(100, Number(document.getElementById("m-sess-end-pct").value || sPct)));
    start_page = Math.round((sPct / 100) * totP);
    end_page = Math.round((ePct / 100) * totP);
    if (useAudioTracking) {
      audio_end_minutes = Math.min(audioTotal, Math.round((ePct / 100) * audioTotal));
    }
  } else if (useAudioTracking) {
    const h = Math.max(0, Number(document.getElementById("m-sess-audio-h").value || 0));
    const m = Math.max(0, Number(document.getElementById("m-sess-audio-m").value || 0));
    audio_end_minutes = Math.min(audioTotal, Math.round(h * 60 + m));
    start_page = curP;
    end_page = Math.min(totP, Math.max(curP, Math.round((audio_end_minutes / audioTotal) * totP)));
  } else {
    start_page = Number(document.getElementById("m-sess-start").value || 0);
    end_page = Number(document.getElementById("m-sess-end").value || start_page);
  }

  window.closeModal();
  await apiCall("add_session", { book_id: bookId, start_page, end_page, duration_minutes, is_focused, audio_end_minutes });
  await window.syncFromServer();
  const reachedEnd = useAudioTracking ? (audio_end_minutes !== null && audio_end_minutes >= audioTotal) : (end_page >= totP);
  if (reachedEnd && book && book.status === "En cours") {
    window.openFinishBookModal(bookId);
  }
};

// ------------------------------------------
// FICHE LIVRE COMPLÈTE (3 OU 4 SOUS-ONGLETS UNIFIÉS)
// ------------------------------------------
window.openBookDetailModal = function (bookId, subTab = "info", pushModal = false) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const isSameModalBook = state.bookModalId === book.id;
  state.bookModalId = book.id;
  if (!isSameModalBook || pushModal) {
    state.editModalGenres = Array.isArray(book.genres) ? [...book.genres] : [];
    state.editModalSubgenres = Array.isArray(book.fantasy_subgenres) ? [...book.fantasy_subgenres] : [];
  }
  const isMagBook = book.format === "Magazine / Revue";
  if (subTab === "issues" && !isMagBook) subTab = "info";
  state.bookModalTab = subTab;
  const magIssues = Array.isArray(book.magazine_issues) ? book.magazine_issues : [];

  const bookNotes = state.notes.filter((n) => Number(n.book_id) === book.id);
  const bookSessions = state.sessions.filter((s) => Number(s.book_id) === book.id);
  const statuses = BOOK_STATUSES;
  const formats = BOOK_FORMATS.includes(book.format) ? BOOK_FORMATS : [book.format, ...BOOK_FORMATS];

  let tabBody = "";

  if (subTab === "issues" && isMagBook) {
    const fVal = state.magIssueFilter || "Tous";
    const statusEmoji = { "Terminé": "✅", "En cours": "📖", "À lire": "📚", "Wishlist": "💫" };
    const statusCol = { "Terminé": "#34D399", "En cours": "#38BDF8", "À lire": "#818CF8", "Wishlist": "#F472B6" };
    const sortByNum = (a, b) => {
      const na = parseFloat(String(a.number || "").replace(",", "."));
      const nb = parseFloat(String(b.number || "").replace(",", "."));
      if (!isNaN(na) && !isNaN(nb)) return nb - na;
      return String(b.number || "").localeCompare(String(a.number || ""));
    };
    const filteredIssues = magIssues.filter((i) => {
      if (fVal === "⭐ HS") return Boolean(i.is_hs);
      if (fVal === "Tous") return true;
      return i.status === fVal;
    });
    const regIssues = filteredIssues.filter((i) => !i.is_hs).sort(sortByNum);
    const hsIssues = filteredIssues.filter((i) => i.is_hs).sort(sortByNum);

    const renderPill = (iss) => {
      const col = statusCol[iss.status] || "#818CF8";
      const em = statusEmoji[iss.status] || "📰";
      const lbl = iss.is_hs ? `HS ${iss.number}` : `#${iss.number}`;
      return `
        <button type="button" onclick="window.openMagIssueEditor(${book.id}, '${escapeHtml(String(iss.id)).replace(/'/g, "\\'")}')" style="cursor:pointer;padding:6px 10px;border-radius:10px;border:1px solid ${col}66;background:${col}1A;color:var(--text);font-size:0.78rem;font-weight:700;display:inline-flex;align-items:center;gap:5px;max-width:100%;">
          <span>${em} ${escapeHtml(lbl)}</span>
          ${iss.title ? `<span style="font-weight:500;color:var(--muted);font-size:0.72rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:110px;">${escapeHtml(iss.title)}</span>` : ""}
          ${iss.rating ? `<span style="color:#FBBF24;font-size:0.72rem;">★${iss.rating}</span>` : ""}
        </button>
      `;
    };

    if (book.magazine_frequency && !book.magazine_ref_number && !magAnchorProbedIds[book.id]) {
      magAnchorProbedIds[book.id] = true;
      fetchLatestMagazineAnchorClient(book.title).then(async (anchor) => {
        if (!anchor) return;
        const target = state.books.find((x) => x.id === book.id);
        if (!target || target.magazine_ref_number) return;
        const refVal = isMonthlyGranularityFreq(target.magazine_frequency || "") ? anchor.refMonth : anchor.refDateIso;
        target.magazine_ref_number = anchor.refNumber;
        target.magazine_last_release_date = refVal;
        await apiCall("update_book", {
          book_id: target.id,
          data: { magazine_ref_number: anchor.refNumber, magazine_last_release_date: refVal }
        }).catch(() => {});
        if (state.bookModalId === target.id && state.bookModalTab === "issues") {
          window.openBookDetailModal(target.id, "issues");
        }
      });
    }

    const magRel = computeMagazineReleaseStatus(book);
    const isMonthMode = isMonthlyGranularityFreq(book.magazine_frequency || "");
    let releaseBannerHtml = "";
    if (magRel.status === "suspect") {
      const nextLbl = `n° ${magRel.currentEstNum}`;
      releaseBannerHtml = `
        <div style="background:rgba(244,63,94,0.14);border:1px solid rgba(244,63,94,0.5);border-radius:10px;padding:10px;margin-bottom:8px;">
          <div style="font-weight:700;font-size:0.84rem;color:#FB7185;">⚠️ Numéro incohérent détecté (n° ${magRel.suspectNumber})</div>
          <div style="font-size:0.74rem;color:var(--muted);margin-top:2px;">
            Le numéro actuel estimé est <b>n° ${magRel.currentEstNum}</b> (${escapeHtml(magRel.currentEstLabel)}). Le <b>n° ${magRel.suspectNumber}</b> ne semble pas encore paru (cliquez sur sa pastille ci-dessous pour le modifier ou le supprimer).
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
            <button type="button" class="btn btn-primary" style="padding:6px 11px;font-size:0.76rem;" onclick="window.quickAddExpectedMagazineIssue(${book.id}, 'À lire')">➕ Ajouter ${escapeHtml(nextLbl)}</button>
            <button type="button" class="btn" style="padding:6px 11px;font-size:0.76rem;" onclick="window.quickAddExpectedMagazineIssue(${book.id}, 'Wishlist')">💫 Wishlist</button>
          </div>
        </div>
      `;
    } else if (magRel.status === "due") {
      const nextLbl = magRel.nextNumber ? `n° ${magRel.nextNumber}` : "nouveau numéro";
      let dueWhen = "";
      if (magRel.hasAnchor) {
        dueWhen = `Actuel estimé : <b>n° ${magRel.currentEstNum}</b> (${escapeHtml(magRel.currentEstLabel)}) • Votre dernier en liste : ${magRel.lastNumber !== null ? `<b>n° ${magRel.lastNumber}</b>` : "<i>aucun</i>"}.`;
      } else {
        dueWhen = magRel.mode === "month"
          ? `Attendu : <b>${escapeHtml(magRel.nextLabel)}</b> (dernier : ${magRel.lastNumber ? `n° ${magRel.lastNumber}, ` : ""}${escapeHtml(magRel.lastLabel)}).`
          : `Attendu depuis le <b>${escapeHtml(magRel.nextLabel)}</b> (dernier : ${magRel.lastNumber ? `n° ${magRel.lastNumber}, ` : ""}${escapeHtml(magRel.lastLabel)}).`;
      }
      releaseBannerHtml = `
        <div style="background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.5);border-radius:10px;padding:10px;margin-bottom:8px;">
          <div style="font-weight:700;font-size:0.84rem;color:#FBBF24;">🔔 ${magRel.hasAnchor ? `Pas à jour (${escapeHtml(nextLbl)} probablement sorti)` : `Nouveau numéro probablement sorti (${escapeHtml(nextLbl)})`}</div>
          <div style="font-size:0.74rem;color:var(--muted);margin-top:2px;">${dueWhen}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
            <button type="button" class="btn btn-primary" style="padding:6px 11px;font-size:0.76rem;" onclick="window.quickAddExpectedMagazineIssue(${book.id}, 'À lire')">➕ Ajouter ${escapeHtml(nextLbl)}</button>
            <button type="button" class="btn" style="padding:6px 11px;font-size:0.76rem;" onclick="window.quickAddExpectedMagazineIssue(${book.id}, 'Wishlist')">💫 Wishlist</button>
          </div>
        </div>
      `;
    } else if (magRel.status === "up_to_date") {
      const nextLbl = magRel.nextNumber ? `n° ${magRel.nextNumber}` : "prochain numéro";
      const nextWhen = magRel.mode === "month"
        ? `Prochain (${escapeHtml(nextLbl)}) attendu : <b>${escapeHtml(magRel.nextLabel)}</b>`
        : `Prochain (${escapeHtml(nextLbl)}) estimé le <b>${escapeHtml(magRel.nextLabel)}</b>`;
      releaseBannerHtml = `
        <div style="background:rgba(52,211,153,0.12);border:1px solid rgba(52,211,153,0.42);border-radius:10px;padding:9px 10px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="font-weight:700;font-size:0.82rem;color:#34D399;">✅ À jour${magRel.lastNumber ? ` (n° ${magRel.lastNumber})` : ""}</div>
          <div style="font-size:0.74rem;color:var(--muted);">${nextWhen}</div>
        </div>
      `;
    } else if (magRel.status === "needs_date") {
      releaseBannerHtml = `
        <div style="background:rgba(129,140,248,0.12);border:1px solid rgba(129,140,248,0.35);border-radius:10px;padding:8px 10px;margin-bottom:8px;font-size:0.75rem;color:var(--muted);">
          <div>📅 Indiquez un numéro repère et ${isMonthMode ? "son mois" : "sa date"} de parution ci-dessous pour activer l'alerte.</div>
          ${magRel.lastNumber !== null ? `<button type="button" class="btn" style="margin-top:6px;padding:5px 10px;font-size:0.74rem;" onclick="window.markLatestIssueAsCurrent(${book.id})">✅ Le n° ${magRel.lastNumber} est celui de ${isMonthMode ? "ce mois-ci" : "cette semaine"}</button>` : ""}
        </div>
      `;
    }

    const curYmMatch = String(book.magazine_last_release_date || "").match(/^(\d{4})-(\d{2})/);
    const selYear = curYmMatch ? parseInt(curYmMatch[1], 10) : new Date().getFullYear();
    const selMonth = curYmMatch ? parseInt(curYmMatch[2], 10) : 0;
    const nowYear = new Date().getFullYear();
    const yearOpts = [];
    for (let y = nowYear + 1; y >= Math.min(2015, selYear); y--) yearOpts.push(y);

    const lastReleaseControlHtml = !book.magazine_frequency ? "" : (isMonthMode ? `
      <div style="margin-top:8px;">
        <label style="margin-top:0;font-size:0.72rem;">Repère connu (N° + Mois de parution)</label>
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="number" id="mag-ref-num" value="${book.magazine_ref_number || ""}" placeholder="N°" style="width:72px;flex-shrink:0;" onchange="window.updateMagazineSchedule(${book.id})" />
          <select id="mag-last-month" style="flex:1;min-width:0;" onchange="window.updateMagazineSchedule(${book.id})">
            <option value="">-- Mois --</option>
            ${FRENCH_MONTHS.map((mName, i) => `<option value="${String(i + 1).padStart(2, "0")}" ${selMonth === i + 1 ? "selected" : ""}>${mName}</option>`).join("")}
          </select>
          <select id="mag-last-year" style="width:78px;flex-shrink:0;" onchange="window.updateMagazineSchedule(${book.id})">
            ${yearOpts.map((y) => `<option value="${y}" ${selYear === y ? "selected" : ""}>${y}</option>`).join("")}
          </select>
        </div>
      </div>
    ` : `
      <div style="margin-top:8px;">
        <label style="margin-top:0;font-size:0.72rem;">Repère connu (N° + Date de sortie)</label>
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="number" id="mag-ref-num" value="${book.magazine_ref_number || ""}" placeholder="N°" style="width:76px;flex-shrink:0;" onchange="window.updateMagazineSchedule(${book.id})" />
          <input type="date" id="mag-last-date" style="flex:1;min-width:0;" value="${escapeHtml(/^\d{4}-\d{2}-\d{2}$/.test(book.magazine_last_release_date || "") ? book.magazine_last_release_date : "")}" onchange="window.updateMagazineSchedule(${book.id})" />
        </div>
      </div>
    `);

    tabBody = `
      <div style="background:rgba(15,23,42,0.55);border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:10px;">
        <div style="font-weight:700;font-size:0.82rem;color:var(--primary-light);margin-bottom:6px;">📅 Suivi des parutions</div>
        ${releaseBannerHtml}
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Périodicité</label>
          <select id="mag-freq-select" onchange="window.updateMagazineSchedule(${book.id})">
            ${MAGAZINE_FREQUENCIES.map((f) => `<option value="${f.value}" ${(book.magazine_frequency || "") === f.value ? "selected" : ""}>${f.label}</option>`).join("")}
          </select>
        </div>
        ${lastReleaseControlHtml}
      </div>

      <div style="background:rgba(15,23,42,0.6);border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:10px;">
        <div style="font-weight:700;font-size:0.84rem;color:var(--primary-light);margin-bottom:6px;">➕ Ajouter un numéro</div>
        <div class="grid-3">
          <div>
            <label style="margin-top:0;font-size:0.72rem;">N° *</label>
            <input id="mag-add-num" placeholder="Ex: 584" />
          </div>
          <div>
            <label style="margin-top:0;font-size:0.72rem;">Statut</label>
            <select id="mag-add-status">
              <option value="À lire">📚 À lire</option>
              <option value="En cours">📖 En cours</option>
              <option value="Terminé">✅ Terminé</option>
              <option value="Wishlist">💫 Wishlist</option>
            </select>
          </div>
          <div style="display:flex;align-items:flex-end;">
            <label style="display:flex;align-items:center;gap:6px;margin:0 0 8px;font-size:0.76rem;cursor:pointer;">
              <input type="checkbox" id="mag-add-hs" style="width:auto;margin:0;" />
              <span>⭐ Hors-Série</span>
            </label>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <input id="mag-add-title" placeholder="Titre / Mois (optionnel, ex: Nov. 2026)" style="flex:1;" />
          <button class="btn btn-primary" style="padding:8px 14px;font-size:0.82rem;flex-shrink:0;" onclick="window.addMagazineIssue(${book.id})">+ Ajouter</button>
        </div>

        <details style="margin-top:8px;font-size:0.76rem;color:var(--muted);">
          <summary style="cursor:pointer;color:var(--primary-light);font-weight:600;">⚡ Ajouter plusieurs numéros d'un coup (plage)</summary>
          <div class="grid-3" style="margin-top:6px;">
            <div>
              <label style="margin-top:0;font-size:0.7rem;">Du n°</label>
              <input type="number" id="mag-range-from" placeholder="570" />
            </div>
            <div>
              <label style="margin-top:0;font-size:0.7rem;">Au n°</label>
              <input type="number" id="mag-range-to" placeholder="584" />
            </div>
            <div>
              <label style="margin-top:0;font-size:0.7rem;">Statut</label>
              <select id="mag-range-status">
                <option value="Terminé">✅ Terminé</option>
                <option value="À lire">📚 À lire</option>
                <option value="Wishlist">💫 Wishlist</option>
              </select>
            </div>
          </div>
          <button class="btn" style="width:100%;margin-top:8px;padding:7px;font-size:0.78rem;" onclick="window.addMagazineIssueRange(${book.id})">➕ Ajouter la plage</button>
        </details>
      </div>

      <div class="pills-row" style="padding:2px 0 8px;">
        ${["Tous", "En cours", "À lire", "Terminé", "Wishlist", "⭐ HS"].map((pf) => `
          <button class="pill ${fVal === pf ? "active" : ""}" style="padding:5px 10px;font-size:0.74rem;" onclick="window.setMagIssueFilter(${book.id}, '${pf}')">${pf}</button>
        `).join("")}
      </div>

      <div id="mag-issue-editor-slot"></div>

      ${regIssues.length > 0 ? `
        <div style="font-size:0.75rem;color:var(--muted);font-weight:700;margin:4px 0 6px;">📰 Numéros (${regIssues.length})</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
          ${regIssues.map(renderPill).join("")}
        </div>
      ` : ""}

      ${hsIssues.length > 0 ? `
        <div style="font-size:0.75rem;color:#FBBF24;font-weight:700;margin:4px 0 6px;">⭐ Hors-Séries (${hsIssues.length})</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
          ${hsIssues.map(renderPill).join("")}
        </div>
      ` : ""}

      ${regIssues.length === 0 && hsIssues.length === 0 ? `
        <div style="text-align:center;color:var(--muted);font-size:0.82rem;padding:18px 8px;">
          Aucun numéro dans ce filtre. Ajoutez votre premier numéro ci-dessus !
        </div>
      ` : ""}
    `;
  } else if (subTab === "info") {
    const sagaBooks = book.series_name
      ? state.books
          .filter((b) => (b.series_name || "").toLowerCase().trim() === book.series_name.toLowerCase().trim())
          .sort((a, b) => Number(a.series_volume || 0) - Number(b.series_volume || 0))
      : [];

    const curY = new Date().getFullYear();
    const palYmMatch = String(book.pal_month || "").match(/^(\d{4})-(\d{2})/);
    const initPalM = palYmMatch ? (FRENCH_MONTHS[parseInt(palYmMatch[2], 10) - 1] || "Aucun") : "Aucun";
    const initPalY = palYmMatch ? palYmMatch[1] : (book.pal_year ? String(book.pal_year) : "Aucune");
    const palYears = ["Aucune"];
    for (let y = curY - 1; y <= curY + 5; y++) palYears.push(String(y));
    if (initPalY !== "Aucune" && !palYears.includes(initPalY)) palYears.push(initPalY);
    const isAudioBook = /audio/i.test(book.format || "");
    const normStatus = normalizeBookStatus(book.status);
    const showQuickProgress = normStatus === "En cours" || normStatus === "Abandonné";
    const palBadgeLabel = book.pal_month ? formatFrenchMonthYear(book.pal_month) : (book.pal_year ? String(book.pal_year) : "");

    const sheetBadges = [
      ...(book.genres || []).map((g) => `<span class="meta-tag meta-tag-genre">${escapeHtml(g)}</span>`),
      ...(book.fantasy_subgenres || []).map((s) => `<span class="meta-tag meta-tag-sub">${escapeHtml(s)}</span>`),
      ...(book.tags || []).map((t) => `<span class="meta-tag">${escapeHtml(t)}</span>`),
      ...(palBadgeLabel ? [`<span class="meta-tag meta-tag-pal">🗓️ PAL ${escapeHtml(palBadgeLabel)}</span>`] : [])
    ].join("");

    const summarySlotHtml = !isMagBook ? renderSummarySlotContent(book, `modal-${book.id}`, "clamped-4", false) : "";
    const statusEmojiMap = { "Terminé": "✅", "En cours": "📖", "Bibliothèque": "📚", "Wishlist": "💫", "Abandonné": "🛑" };

    tabBody = `
      ${sheetBadges ? `<div class="book-sheet-badges">${sheetBadges}</div>` : ""}

      ${(book.loaned_to || "").trim() ? `
        <div style="margin-bottom:10px;padding:9px 11px;background:rgba(245,158,11,0.12);border-radius:10px;border:1px solid rgba(245,158,11,0.35);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:0.8rem;color:#FDE68A;">
            🤝 Prêté à <b>${escapeHtml(book.loaned_to)}</b>${book.loaned_at ? ` depuis le ${book.loaned_at.split("-").reverse().join("/")}` : ""}
          </span>
          <button class="btn btn-success" style="padding:4px 10px;font-size:0.74rem;" onclick="window.returnLoanedBook(${book.id})">✅ Marquer rendu</button>
        </div>
      ` : ""}

      ${!isMagBook ? `<div id="modal-summary-slot-${book.id}">${summarySlotHtml}</div>` : ""}

      <div style="background:rgba(15,23,42,0.58);border:1px solid var(--border);border-radius:11px;padding:10px 12px;margin-bottom:10px;">
        <div class="${showQuickProgress ? "grid-2" : ""}" style="align-items:end;">
          <div>
            <label style="margin-top:0;font-size:0.75rem;">📌 Statut</label>
            <select id="m-quick-status" onchange="window.quickUpdateBookStatus(${book.id}, this.value)">
              ${statuses.map((s) => `<option value="${escapeHtml(s)}" ${normStatus === s ? "selected" : ""}>${statusEmojiMap[s] || "📖"} ${escapeHtml(s === "Bibliothèque" ? "À lire (Bibliothèque)" : s)}</option>`).join("")}
            </select>
          </div>
          ${showQuickProgress ? (isAudioBook && Number(book.audio_duration_minutes || 0) > 0 ? `
            <div>
              <label style="margin-top:0;font-size:0.75rem;">🎧 Écouté (sur ${formatAudioHM(book.audio_duration_minutes)})</label>
              <div style="display:flex;gap:6px;">
                <input type="number" min="0" id="m-quick-audio-h" value="${Math.floor(Number(book.audio_current_minutes || 0) / 60)}" placeholder="h" onchange="window.quickUpdateBookProgress(${book.id})" />
                <input type="number" min="0" max="59" id="m-quick-audio-m" value="${Number(book.audio_current_minutes || 0) % 60}" placeholder="min" onchange="window.quickUpdateBookProgress(${book.id})" />
              </div>
            </div>
          ` : `
            <div>
              <label style="margin-top:0;font-size:0.75rem;">📖 Page actuelle (sur ${book.page_count || 1})</label>
              <input type="number" min="0" max="${book.page_count || 1}" id="m-quick-page" value="${book.current_page || 0}" onchange="window.quickUpdateBookProgress(${book.id})" />
            </div>
          `) : ""}
        </div>

        ${normStatus === "Bibliothèque" && !isMagBook ? `
          <button class="btn btn-success" style="width:100%;margin-top:9px;padding:9px;font-size:0.83rem;" onclick="window.startPickedBook(${book.id})">
            ▶️ Commencer cette lecture maintenant
          </button>
        ` : ""}

        ${normStatus === "Terminé" && !isMagBook ? `
          <button class="btn" style="width:100%;margin-top:9px;padding:8px;font-size:0.8rem;color:#38BDF8;border-color:rgba(56,189,248,0.45);" onclick="window.startBookReread(${book.id})">
            🔁 Relire ce livre (archiver la lecture actuelle)
          </button>
        ` : ""}
      </div>

      ${Array.isArray(book.read_history) && book.read_history.length > 0 ? `
        <div style="margin-bottom:10px;padding:9px 11px;background:rgba(56,189,248,0.09);border-radius:10px;border:1px solid rgba(56,189,248,0.3);">
          <div style="font-weight:700;font-size:0.8rem;color:#38BDF8;margin-bottom:4px;">
            🔁 Lectures précédentes (${book.read_history.length})
          </div>
          ${book.read_history.map((h, idx) => `
            <div style="font-size:0.76rem;padding:2px 0;color:#CBD5E1;">
              • Lecture #${h.read_num || (idx + 1)}${h.finished_at ? ` — fini le <b>${String(h.finished_at).split("-").reverse().join("/")}</b>` : ""}${h.rating_global ? ` • <b style="color:#FBBF24;">★ ${h.rating_global}/5</b>` : ""}
            </div>
          `).join("")}
        </div>
      ` : ""}

      ${sagaBooks.length > 0 ? `
        <div style="margin-bottom:10px;padding:10px 12px;background:rgba(15,23,42,0.58);border-radius:11px;border:1px solid var(--border);">
          <div style="font-weight:700;font-size:0.8rem;color:var(--primary-light);margin-bottom:6px;">
            🐉 Saga « ${escapeHtml(book.series_name)} » (${sagaBooks.length} dans votre biblio)
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${sagaBooks.map((sb) => {
              const isCur = sb.id === book.id;
              const em = statusEmojiMap[normalizeBookStatus(sb.status)] || "📖";
              return `<button type="button" class="btn" style="padding:4px 9px;font-size:0.74rem;${isCur ? "border-color:var(--primary-light);background:rgba(99,102,241,0.22);" : ""}" onclick="window.openBookDetailModal(${sb.id}, 'info')">${em} ${sb.series_volume ? `T.${sb.series_volume}` : escapeHtml(sb.title)}</button>`;
            }).join("")}
          </div>
        </div>
      ` : ""}

      <details id="book-edit-details" style="margin-top:8px;background:rgba(15,23,42,0.52);border:1px solid var(--border);border-radius:11px;padding:10px 12px;">
        <summary style="cursor:pointer;font-size:0.83rem;font-weight:700;color:var(--primary-light);">
          ✏️ Modifier la fiche (infos, genres, résumé, PAL, prêt…)
        </summary>
        <div style="margin-top:10px;">
          <div class="grid-2">
            <div>
              <label style="margin-top:2px;">Titre</label>
              <input id="m-ed-title" value="${escapeHtml(book.title)}" />
            </div>
            <div>
              <label style="margin-top:2px;">Auteur</label>
              <input id="m-ed-author" value="${escapeHtml(book.author)}" />
            </div>
          </div>

          <div class="grid-2">
            <div>
              <label>Saga / Série</label>
              <input id="m-ed-series" value="${escapeHtml(book.series_name || "")}" />
            </div>
            <div>
              <label>Tome</label>
              <input type="number" step="0.5" id="m-ed-vol" value="${book.series_volume ?? ""}" />
            </div>
          </div>

          <div class="grid-3">
            <div>
              <label>Pages totales</label>
              <input type="number" id="m-ed-totpages" value="${book.page_count || 1}" />
            </div>
            <div>
              <label>Format</label>
              <select id="m-ed-format" onchange="const r=document.getElementById('m-ed-audio-row');if(r)r.style.display=/audio/i.test(this.value)?'block':'none';">
                ${formats.map((f) => `<option value="${escapeHtml(f)}" ${book.format === f ? "selected" : ""}>${escapeHtml(f)}</option>`).join("")}
              </select>
            </div>
            <div>
              <label>Statut</label>
              <select id="m-ed-status">
                ${statuses.map((s) => `<option value="${escapeHtml(s)}" ${normStatus === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
              </select>
            </div>
          </div>

          <div id="m-ed-audio-row" style="display:${isAudioBook ? "block" : "none"};margin-top:8px;padding:10px;border-radius:10px;background:rgba(99,102,241,0.1);border:1px solid rgba(99,102,241,0.35);">
            <div style="font-size:0.8rem;font-weight:700;color:var(--primary-light);margin-bottom:6px;">🎧 Suivi Livre Audio (optionnel)</div>
            <div class="grid-2">
              <div>
                <label style="font-size:0.74rem;">Durée totale (h)</label>
                <input type="number" min="0" id="m-ed-audio-th" value="${book.audio_duration_minutes ? Math.floor(book.audio_duration_minutes / 60) : ""}" placeholder="Ex: 14" />
              </div>
              <div>
                <label style="font-size:0.74rem;">Durée totale (min)</label>
                <input type="number" min="0" max="59" id="m-ed-audio-tm" value="${book.audio_duration_minutes ? (book.audio_duration_minutes % 60) : ""}" placeholder="Ex: 30" />
              </div>
            </div>
            <div class="grid-2" style="margin-top:6px;">
              <div>
                <label style="font-size:0.74rem;">Écouté (h)</label>
                <input type="number" min="0" id="m-ed-audio-ch" value="${Math.floor(Number(book.audio_current_minutes || 0) / 60)}" />
              </div>
              <div>
                <label style="font-size:0.74rem;">Écouté (min)</label>
                <input type="number" min="0" max="59" id="m-ed-audio-cm" value="${Number(book.audio_current_minutes || 0) % 60}" />
              </div>
            </div>
          </div>

          <label>📚 Genre principal</label>
          <div id="m-ed-genres-chips" class="chips-wrap" style="margin-bottom:6px;">
            ${MAIN_GENRES.map((mg) => {
              const sel = (state.editModalGenres || []).some((x) => x.toLowerCase() === mg.toLowerCase());
              return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleModalMainGenre('${escapeJsAttr(mg)}')">${escapeHtml(mg)}</span>`;
            }).join("")}
          </div>

          <label>✨ Sous-genres</label>
          <div id="m-ed-subg-chips" class="chips-wrap" style="margin-bottom:6px;">
            ${getSubgenresForGenres(state.editModalGenres, state.editModalSubgenres).map((sg) => {
              const sel = (state.editModalSubgenres || []).includes(sg);
              return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleModalSubgenre('${escapeJsAttr(sg)}')">${escapeHtml(sg)}</span>`;
            }).join("")}
          </div>

          <label>🏷️ Tropes & Tags (séparés par virgules)</label>
          <input id="m-ed-tags" value="${escapeHtml((book.tags || []).join(", "))}" placeholder="Ex: Enemies to Lovers, Huis clos, Magie" />

          ${!isMagBook ? `
            <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:10px;">
              <label style="margin:0;">📖 Résumé (en français)</label>
              <button type="button" class="summary-toggle-btn" style="padding:0;" onclick="window.refreshBookSummary(${book.id})">🔄 Extraire auto</button>
            </div>
            <textarea id="m-ed-summary" rows="3" style="margin-top:4px;" placeholder="4e de couverture en français...">${escapeHtml(book.summary || "")}</textarea>
          ` : ""}

          <div class="grid-2" style="margin-top:4px;">
            <div>
              <label>PAL — Mois</label>
              <select id="m-ed-pal-m">
                ${["Aucun", ...FRENCH_MONTHS].map((m) => `<option value="${m}" ${initPalM === m ? "selected" : ""}>${m}</option>`).join("")}
              </select>
            </div>
            <div>
              <label>PAL — Année</label>
              <select id="m-ed-pal-y">
                ${palYears.map((y) => `<option value="${y}" ${initPalY === y ? "selected" : ""}>${y}</option>`).join("")}
              </select>
            </div>
          </div>

          <div class="grid-2">
            <div>
              <label>Début de lecture</label>
              <input type="date" id="m-ed-started" value="${escapeHtml(book.started_at || "")}" />
            </div>
            <div>
              <label>Fin de lecture</label>
              <input type="date" id="m-ed-finished" value="${escapeHtml(book.finished_at || "")}" />
            </div>
          </div>

          <div class="grid-2">
            <div>
              <label>🤝 Prêté à (prénom)</label>
              <input id="m-ed-loaned-to" value="${escapeHtml(book.loaned_to || "")}" placeholder="Ex: Julie" />
            </div>
            <div>
              <label>Date du prêt</label>
              <input type="date" id="m-ed-loaned-at" value="${escapeHtml(book.loaned_at || "")}" />
            </div>
          </div>

          <div class="grid-3">
            <div>
              <label>Prix (€)</label>
              <input type="number" step="0.1" id="m-ed-price" value="${book.price ?? ""}" />
            </div>
            <div>
              <label>Pays auteur</label>
              <input id="m-ed-country" value="${escapeHtml(book.author_country || "France")}" />
            </div>
            <div>
              <label>Note comm. (/5)</label>
              <input type="number" step="0.05" id="m-ed-pop" value="${book.popularity_score ?? ""}" />
            </div>
          </div>

          <div class="grid-2">
            <div>
              <label>Page actuelle</label>
              <input type="number" id="m-ed-page" value="${book.current_page || 0}" max="${book.page_count || 1}" />
            </div>
            <div>
              <label>URL Couverture</label>
              <input id="m-ed-cover" value="${escapeHtml(book.cover_url || "")}" placeholder="https://..." />
            </div>
          </div>

          <button class="btn btn-primary" style="width:100%;margin-top:12px;" onclick="window.saveBookEdits(${book.id})">
            💾 Enregistrer les modifications
          </button>
        </div>
      </details>

      <div style="margin-top:12px;text-align:center;">
        <button class="btn btn-danger" style="width:100%;padding:9px;font-size:0.8rem;" onclick="window.removeBook(${book.id})">
          🗑️ Supprimer ce livre de ma bibliothèque
        </button>
      </div>
    `;
  } else if (subTab === "eval") {
    tabBody = `
      <div style="font-size:0.8rem;color:var(--muted);margin-bottom:10px;">
        Ajustez vos notes par pas de 0.25 (si la Note Globale reste à 0.0 mais que vous notez les critères, leur moyenne est calculée automatiquement).
      </div>
      ${renderRatingSlidersHtml(book, "ed")}
      <label>Votre critique / avis final</label>
      <textarea id="ed-final-review" rows="4" placeholder="Votre critique complète...">${escapeHtml(book.final_review || "")}</textarea>
      <button class="btn btn-primary" style="width:100%;margin-top:14px;" onclick="window.saveBookRatings(${book.id})">
        💾 Enregistrer l'évaluation détaillée
      </button>
      <button class="btn" style="width:100%;margin-top:8px;color:var(--primary-light);border-color:rgba(129,140,248,0.45);" onclick="window.exportBookReviewStory(${book.id})">
        📸 Exporter Fiche Avis + Radar (Story)
      </button>
    `;
  } else {
    tabBody = `
      <div style="font-weight:700;font-size:0.88rem;margin-bottom:6px;">➕ Ajouter une note ou citation</div>
      <div class="grid-3">
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Type</label>
          <select id="md-note-type">
            <option>Citation</option>
            <option>Commentaire</option>
            <option>Théorie</option>
            <option>Personnage</option>
          </select>
        </div>
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Page</label>
          <input type="number" id="md-note-page" value="${book.current_page || 0}" placeholder="Page" />
        </div>
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Chapitre</label>
          <input type="number" id="md-note-chap" value="" placeholder="Opt." />
        </div>
      </div>
      <textarea id="md-note-content" rows="2" style="margin-top:8px;" placeholder="Votre citation ou réflexion..."></textarea>
      <button class="btn btn-primary" style="width:100%;margin-top:8px;padding:9px;" onclick="window.addNoteFromDetail(${book.id})">
        Enregistrer la note
      </button>

      <div style="margin-top:14px;font-weight:700;font-size:0.86rem;">📜 Notes & Citations (${bookNotes.length})</div>
      ${bookNotes.length > 0
        ? bookNotes.map((n) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:8px 0;border-bottom:1px solid var(--border);font-size:0.82rem;">
              <div style="flex:1;min-width:0;overflow-wrap:anywhere;">
                <b style="color:var(--primary-light);">${escapeHtml(n.note_type)}</b> ${n.page_number ? `(p. ${n.page_number}${n.chapter_number ? ` • ch. ${n.chapter_number}` : ""})` : (n.chapter_number ? `(ch. ${n.chapter_number})` : "")}<br/>
                <span>${escapeHtml(n.content)}</span>
              </div>
              <button class="btn" style="padding:4px 8px;font-size:0.75rem;flex-shrink:0;" title="Exporter en Carte Citation" onclick="window.exportQuoteStory(${n.id})">📸</button>
              <button class="btn btn-danger" style="padding:4px 8px;font-size:0.75rem;flex-shrink:0;" onclick="window.deleteNoteFromDetail(${n.id}, ${book.id})">🗑️</button>
            </div>
          `).join("")
        : `<div style="font-size:0.8rem;color:var(--muted);padding:6px 0;">Aucune note enregistrée.</div>`
      }

      <div style="margin-top:14px;font-weight:700;font-size:0.86rem;">⏱️ Historique des sessions (${bookSessions.length})</div>
      ${bookSessions.length > 0
        ? bookSessions.map((s) => {
            const dStr = s.start_time ? new Date(s.start_time).toLocaleDateString("fr-FR") : "";
            const mTag = s.is_focused !== false ? "🎯 Focus" : "🛋️ Détente";
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:7px 0;border-bottom:1px solid var(--border);font-size:0.8rem;">
                <div style="flex:1;min-width:0;overflow-wrap:anywhere;">
                  <b>${dStr}</b> (${mTag}) : +${s.pages_read} p. (p.${s.start_page}→${s.end_page}) • ${s.duration_minutes} min • ⚡ ${s.pages_per_hour} p/h
                </div>
                <button class="btn btn-danger" style="padding:4px 8px;font-size:0.75rem;flex-shrink:0;" onclick="window.deleteSessionFromDetail(${s.id}, ${book.id})">✕</button>
              </div>
            `;
          }).join("")
        : `<div style="font-size:0.8rem;color:var(--muted);padding:6px 0;">Aucune session enregistrée.</div>`
      }
    `;
  }

  const headerAudio = /audio/i.test(book.format || "") && Number(book.audio_duration_minutes || 0) > 0;
  const headerMetaParts = [
    isMagBook ? "📰 Revue" : (headerAudio ? `🎧 ${formatAudioHM(book.audio_duration_minutes)}` : `📏 ${book.page_count || 1} p.`),
    !isMagBook ? escapeHtml(book.format || "Broché") : "",
    book.publisher ? escapeHtml(book.publisher) : "",
    book.popularity_score ? `⭐ ${book.popularity_score}` : "",
    book.rating_global ? `<b style="color:#FBBF24;">★ ${book.rating_global}/5</b>` : ""
  ].filter(Boolean).join(" • ");

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:start;gap:12px;">
      <div style="display:flex;gap:12px;align-items:center;flex:1;min-width:0;">
        ${book.cover_url
          ? `<img src="${escapeHtml(book.cover_url)}" style="width:52px;height:78px;object-fit:cover;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,0.45);flex-shrink:0;" />`
          : `<div style="width:52px;height:78px;background:#334155;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:1.35rem;flex-shrink:0;">${isMagBook ? "📰" : "📖"}</div>`
        }
        <div style="flex:1;min-width:0;">
          <h3 style="margin:0;overflow-wrap:anywhere;">${escapeHtml(book.title)}</h3>
          <div style="font-size:0.82rem;color:var(--muted);overflow-wrap:anywhere;margin-top:2px;">
            ${escapeHtml(book.author)}${!isMagBook && book.series_name ? ` • <span style="color:var(--primary-light);font-weight:600;">${escapeHtml(book.series_name)}${book.series_volume ? ` #${book.series_volume}` : ""}</span>` : ""}
          </div>
          <div style="font-size:0.74rem;color:#94A3B8;margin-top:3px;">${headerMetaParts}</div>
        </div>
      </div>
      <button class="btn" style="padding:4px 10px;flex-shrink:0;" onclick="window.closeModal()">✕</button>
    </div>

    <div class="pills-row" style="margin:10px 0 8px;">
      ${isMagBook ? `<button class="pill ${subTab === "issues" ? "active" : ""}" onclick="window.openBookDetailModal(${book.id}, 'issues')">📰 Numéros (${magIssues.length})</button>` : ""}
      <button class="pill ${subTab === "info" ? "active" : ""}" onclick="window.openBookDetailModal(${book.id}, 'info')">📋 Fiche</button>
      <button class="pill ${subTab === "eval" ? "active" : ""}" onclick="window.openBookDetailModal(${book.id}, 'eval')">⭐ Évaluation</button>
      <button class="pill ${subTab === "notes" ? "active" : ""}" onclick="window.openBookDetailModal(${book.id}, 'notes')">📜 Notes (${bookNotes.length + bookSessions.length})</button>
    </div>

    ${tabBody}
  `, pushModal ? { push: true } : { replaceTop: modalHistoryStack.length > 0 });

  if (subTab === "info" && !isMagBook && !book.summary) {
    ensureBookSummary(book.id);
  }
};

const summaryAttemptedIds = new Set();
const summaryInFlightMap = new Map();

function renderSummarySlotContent(book, key, clampClass = "clamped-4", compact = false) {
  const txt = String((book && book.summary) || "").trim();
  if (txt) {
    const threshold = compact ? 180 : 240;
    if (compact) {
      return `
        <div id="sum-txt-${escapeHtml(key)}" class="summary-text ${escapeHtml(clampClass)}" style="font-size:0.78rem;color:#94A3B8;">${escapeHtml(txt)}</div>
        ${txt.length > threshold ? `<button type="button" class="summary-toggle-btn" onclick="event.stopPropagation();window.toggleSummaryClamp('${escapeJsAttr(key)}', '${escapeJsAttr(clampClass)}', this)">Lire la suite ▾</button>` : ""}
      `;
    }
    return `
      <div class="summary-card">
        <div style="font-size:0.76rem;font-weight:700;color:var(--primary-light);margin-bottom:4px;">📖 Résumé</div>
        <div id="sum-txt-${escapeHtml(key)}" class="summary-text ${escapeHtml(clampClass)}">${escapeHtml(txt)}</div>
        ${txt.length > threshold ? `<button type="button" class="summary-toggle-btn" onclick="window.toggleSummaryClamp('${escapeJsAttr(key)}', '${escapeJsAttr(clampClass)}', this)">Lire la suite ▾</button>` : ""}
      </div>
    `;
  }
  if (book && book.format !== "Magazine / Revue" && !summaryAttemptedIds.has(Number(book.id))) {
    return `
      <div style="display:flex;align-items:center;gap:6px;font-size:0.75rem;color:var(--muted);padding:${compact ? "2px 0" : "6px 2px 10px"};">
        <span class="mini-spinner"></span>
        <span>Récupération du résumé en français…</span>
      </div>
    `;
  }
  return "";
}

window.toggleSummaryClamp = function (key, clampClass, btnEl) {
  const el = document.getElementById(`sum-txt-${key}`);
  if (!el) return;
  const isClamped = el.classList.toggle(clampClass);
  if (btnEl) btnEl.textContent = isClamped ? "Lire la suite ▾" : "Réduire ▴";
};

async function ensureBookSummary(bookId, force = false) {
  const id = Number(bookId);
  const book = state.books.find((b) => b.id === id);
  if (!book || book.format === "Magazine / Revue") return "";
  if (!force && (book.summary || summaryAttemptedIds.has(id))) return book.summary || "";
  if (summaryInFlightMap.has(id)) return summaryInFlightMap.get(id);

  summaryAttemptedIds.add(id);
  const p = apiCall("fetch_book_summary", { book_id: id, force: Boolean(force) })
    .then((res) => {
      const sum = (res && res.summary) ? String(res.summary).trim() : "";
      const target = state.books.find((b) => b.id === id);
      if (target) {
        target.summary = sum;
        saveLocalCache();
        const modalSlot = document.getElementById(`modal-summary-slot-${id}`);
        if (modalSlot) modalSlot.innerHTML = renderSummarySlotContent(target, `modal-${id}`, "clamped-4", false);
        const palSlot = document.getElementById(`pal-summary-slot-${id}`);
        if (palSlot) {
          const h = renderSummarySlotContent(target, `pal-${id}`, "clamped-3", true);
          palSlot.innerHTML = h;
          palSlot.style.marginTop = h ? "7px" : "0";
        }
        const edTa = document.getElementById("m-ed-summary");
        if (edTa && state.bookModalId === id && (force || !edTa.value.trim())) {
          edTa.value = sum;
        }
      }
      return sum;
    })
    .catch(() => {
      const modalSlot = document.getElementById(`modal-summary-slot-${id}`);
      if (modalSlot) modalSlot.innerHTML = "";
      const palSlot = document.getElementById(`pal-summary-slot-${id}`);
      if (palSlot) {
        palSlot.innerHTML = "";
        palSlot.style.marginTop = "0";
      }
      return "";
    })
    .finally(() => {
      summaryInFlightMap.delete(id);
    });

  summaryInFlightMap.set(id, p);
  return p;
}

window.refreshBookSummary = async function (bookId) {
  setSyncStatus(true, "Extraction résumé...");
  const sum = await ensureBookSummary(bookId, true);
  setSyncStatus(false, sum ? "Résumé extrait ✓" : "Aucun résumé trouvé");
};

window.quickUpdateBookStatus = async function (bookId, rawStatus) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const newStatus = normalizeBookStatus(rawStatus);
  const today = localDateKey(new Date());
  const patch = { status: newStatus };
  book.status = newStatus;
  if (newStatus === "En cours" && !book.started_at) {
    book.started_at = today;
    patch.started_at = today;
  } else if (newStatus === "Terminé") {
    if (!book.finished_at) {
      book.finished_at = today;
      patch.finished_at = today;
    }
    if (Number(book.page_count || 0) > 0) {
      book.current_page = Number(book.page_count);
      patch.current_page = book.current_page;
    }
  }
  saveLocalCache();
  renderActiveView();
  window.openBookDetailModal(book.id, "info");
  await apiCall("update_book", { book_id: book.id, data: patch }).catch(() => {});
};

window.quickUpdateBookProgress = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const ahEl = document.getElementById("m-quick-audio-h");
  const amEl = document.getElementById("m-quick-audio-m");
  const pEl = document.getElementById("m-quick-page");
  const patch = {};
  if (ahEl && amEl) {
    const curMin = Math.max(0, Math.round(Number(ahEl.value || 0) * 60 + Number(amEl.value || 0)));
    book.audio_current_minutes = curMin;
    patch.audio_current_minutes = curMin;
    if (Number(book.audio_duration_minutes || 0) > 0 && Number(book.page_count || 0) > 0) {
      book.current_page = Math.min(Number(book.page_count), Math.round((curMin / Number(book.audio_duration_minutes)) * Number(book.page_count)));
      patch.current_page = book.current_page;
    }
  } else if (pEl) {
    const cp = Math.max(0, Math.min(Number(book.page_count || 99999), Number(pEl.value || 0)));
    book.current_page = cp;
    patch.current_page = cp;
  }
  const edPage = document.getElementById("m-ed-page");
  if (edPage && patch.current_page !== undefined) edPage.value = patch.current_page;
  saveLocalCache();
  renderActiveView();
  await apiCall("update_book", { book_id: book.id, data: patch }).catch(() => {});
};

function rerenderModalGenreChips() {
  const gBox = document.getElementById("m-ed-genres-chips");
  const sBox = document.getElementById("m-ed-subg-chips");
  if (gBox) {
    gBox.innerHTML = MAIN_GENRES.map((mg) => {
      const sel = (state.editModalGenres || []).some((x) => x.toLowerCase() === mg.toLowerCase());
      return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleModalMainGenre('${escapeJsAttr(mg)}')">${escapeHtml(mg)}</span>`;
    }).join("");
  }
  if (sBox) {
    sBox.innerHTML = getSubgenresForGenres(state.editModalGenres, state.editModalSubgenres).map((sg) => {
      const sel = (state.editModalSubgenres || []).includes(sg);
      return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleModalSubgenre('${escapeJsAttr(sg)}')">${escapeHtml(sg)}</span>`;
    }).join("");
  }
}

window.toggleModalMainGenre = function (mg) {
  const arr = state.editModalGenres || [];
  const idx = arr.findIndex((x) => x.toLowerCase() === mg.toLowerCase());
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(mg);
  state.editModalGenres = arr;
  rerenderModalGenreChips();
};

window.toggleModalSubgenre = function (sg) {
  const arr = state.editModalSubgenres || [];
  const idx = arr.indexOf(sg);
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(sg);
  state.editModalSubgenres = arr;
  rerenderModalGenreChips();
};

window.setMagIssueFilter = function (bookId, f) {
  state.magIssueFilter = f;
  window.openBookDetailModal(bookId, "issues");
};

async function persistMagIssues(bookId, issues, extraPatch = {}) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  book.magazine_issues = issues;
  const hasReading = issues.some((i) => i.status === "En cours");
  const patch = { magazine_issues: issues, ...extraPatch };
  if (hasReading && book.status !== "En cours") {
    patch.status = "En cours";
    book.status = "En cours";
  }
  if ("magazine_last_release_date" in extraPatch) {
    book.magazine_last_release_date = extraPatch.magazine_last_release_date || "";
  }
  if ("magazine_ref_number" in extraPatch) {
    book.magazine_ref_number = extraPatch.magazine_ref_number || null;
  }
  await apiCall("update_book", { book_id: bookId, data: patch });
  await window.syncFromServer();
  window.openBookDetailModal(bookId, "issues");
}

window.updateMagazineSchedule = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const freq = document.getElementById("mag-freq-select")?.value || "";
  const refNumEl = document.getElementById("mag-ref-num");
  let refNum = refNumEl ? (parseInt(refNumEl.value, 10) || null) : (book.magazine_ref_number || null);
  let lastDate = "";
  if (isMonthlyGranularityFreq(freq)) {
    const moEl = document.getElementById("mag-last-month");
    const yrEl = document.getElementById("mag-last-year");
    if (moEl && yrEl) {
      lastDate = moEl.value ? `${yrEl.value}-${moEl.value}` : "";
    } else if (book.magazine_last_release_date && /^\d{4}-\d{2}/.test(book.magazine_last_release_date)) {
      lastDate = book.magazine_last_release_date.slice(0, 7);
    }
  } else if (freq) {
    const dateEl = document.getElementById("mag-last-date");
    if (dateEl) {
      lastDate = dateEl.value || "";
    } else if (book.magazine_last_release_date && /^\d{4}-\d{2}-\d{2}$/.test(book.magazine_last_release_date)) {
      lastDate = book.magazine_last_release_date;
    }
  }
  if (freq && !refNum && !lastDate) {
    const anchor = await fetchLatestMagazineAnchorClient(book.title);
    if (anchor) {
      refNum = anchor.refNumber;
      lastDate = isMonthlyGranularityFreq(freq) ? anchor.refMonth : anchor.refDateIso;
    }
  }
  book.magazine_frequency = freq;
  book.magazine_ref_number = refNum;
  book.magazine_last_release_date = lastDate;
  await apiCall("update_book", {
    book_id: bookId,
    data: {
      magazine_frequency: freq || null,
      magazine_ref_number: refNum || null,
      magazine_last_release_date: lastDate || null
    }
  });
  await window.syncFromServer();
  window.openBookDetailModal(bookId, "issues");
};

window.markLatestIssueAsCurrent = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book || !book.magazine_frequency) return;
  const maxNum = getHighestRegularIssueNumber(book);
  const refVal = isMonthlyGranularityFreq(book.magazine_frequency) ? localMonthKey(new Date()) : localDateKey(new Date());
  book.magazine_ref_number = maxNum;
  book.magazine_last_release_date = refVal;
  await apiCall("update_book", {
    book_id: bookId,
    data: { magazine_ref_number: maxNum || null, magazine_last_release_date: refVal }
  });
  await window.syncFromServer();
  window.openBookDetailModal(bookId, "issues");
};

window.quickAddExpectedMagazineIssue = async function (bookId, status) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const rel = computeMagazineReleaseStatus(book);
  let numStr = rel.nextNumber ? String(rel.nextNumber) : "";
  if (!numStr) {
    const asked = prompt("Numéro du nouveau magazine :");
    if (!asked || !asked.trim()) return;
    numStr = asked.trim();
  }
  const issues = Array.isArray(book.magazine_issues) ? [...book.magazine_issues] : [];
  const todayIso = localDateKey(new Date());
  const refVal = isMonthlyGranularityFreq(book.magazine_frequency || "") ? localMonthKey(new Date()) : todayIso;
  issues.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    number: numStr,
    is_hs: false,
    title: "",
    status: status || "À lire",
    rating: null,
    finished_at: status === "Terminé" ? todayIso : null
  });
  const extraPatch = {};
  if (!book.magazine_ref_number) {
    const parsedN = parseInt(numStr, 10);
    if (!isNaN(parsedN)) extraPatch.magazine_ref_number = parsedN;
    extraPatch.magazine_last_release_date = refVal;
  }
  await persistMagIssues(bookId, issues, extraPatch);
};

window.addMagazineIssue = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const num = (document.getElementById("mag-add-num")?.value || "").trim();
  if (!num) return alert("Veuillez saisir un numéro (ex: 584).");
  const is_hs = Boolean(document.getElementById("mag-add-hs")?.checked);
  const status = document.getElementById("mag-add-status")?.value || "À lire";
  const title = (document.getElementById("mag-add-title")?.value || "").trim();
  const parsedNum = parseInt(num, 10);
  const prevRel = computeMagazineReleaseStatus(book);
  if (!is_hs && !isNaN(parsedNum) && prevRel.hasAnchor && parsedNum > prevRel.currentEstNum + 5) {
    if (!confirm(`Le numéro ${parsedNum} semble bien supérieur au numéro actuel estimé (n° ${prevRel.currentEstNum}). Voulez-vous quand même l'ajouter ?`)) {
      return;
    }
  }
  const issues = Array.isArray(book.magazine_issues) ? [...book.magazine_issues] : [];
  const todayIso = localDateKey(new Date());
  issues.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    number: num,
    is_hs,
    title,
    status,
    rating: null,
    finished_at: status === "Terminé" ? todayIso : null
  });
  const extraPatch = {};
  if (!is_hs && book.magazine_frequency && !isNaN(parsedNum) && prevRel.hasAnchor && parsedNum > prevRel.currentEstNum && parsedNum <= prevRel.currentEstNum + 2) {
    extraPatch.magazine_ref_number = parsedNum;
    extraPatch.magazine_last_release_date = isMonthlyGranularityFreq(book.magazine_frequency) ? localMonthKey(new Date()) : todayIso;
  }
  await persistMagIssues(bookId, issues, extraPatch);
};

window.addMagazineIssueRange = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const from = parseInt(document.getElementById("mag-range-from")?.value || "", 10);
  const to = parseInt(document.getElementById("mag-range-to")?.value || "", 10);
  const status = document.getElementById("mag-range-status")?.value || "Terminé";
  if (isNaN(from) || isNaN(to) || to < from || to - from > 200) {
    return alert("Saisissez une plage valide (max 200 numéros à la fois).");
  }
  const issues = Array.isArray(book.magazine_issues) ? [...book.magazine_issues] : [];
  const existingNums = new Set(issues.filter((i) => !i.is_hs).map((i) => String(i.number)));
  for (let n = from; n <= to; n++) {
    if (existingNums.has(String(n))) continue;
    issues.push({
      id: `${Date.now()}-${n}-${Math.random().toString(36).slice(2, 5)}`,
      number: String(n),
      is_hs: false,
      title: "",
      status,
      rating: null,
      finished_at: status === "Terminé" ? localDateKey(new Date()) : null
    });
  }
  await persistMagIssues(bookId, issues);
};

window.openMagIssueEditor = function (bookId, issueId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const slot = document.getElementById("mag-issue-editor-slot");
  if (!book || !slot) return;
  const iss = (book.magazine_issues || []).find((i) => String(i.id) === String(issueId));
  if (!iss) return;
  const safeId = escapeHtml(String(iss.id)).replace(/'/g, "\\'");
  slot.innerHTML = `
    <div style="background:rgba(99,102,241,0.14);border:1px solid rgba(129,140,248,0.45);border-radius:10px;padding:10px;margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <b style="font-size:0.86rem;">${iss.is_hs ? `⭐ Hors-Série ${escapeHtml(iss.number)}` : `📰 Numéro #${escapeHtml(iss.number)}`}</b>
        <button class="btn" style="padding:2px 8px;font-size:0.74rem;" onclick="document.getElementById('mag-issue-editor-slot').innerHTML=''">✕</button>
      </div>
      <div class="grid-2">
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Statut</label>
          <select id="mag-ed-status">
            ${["À lire", "En cours", "Terminé", "Wishlist"].map((s) => `<option value="${s}" ${iss.status === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Note (/5, opt.)</label>
          <input type="number" step="0.25" min="0" max="5" id="mag-ed-rating" value="${iss.rating ?? ""}" placeholder="Ex: 4.5" />
        </div>
      </div>
      <label style="font-size:0.72rem;">Titre / Mois</label>
      <input id="mag-ed-title" value="${escapeHtml(iss.title || "")}" placeholder="Optionnel" />
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
        <button class="btn btn-primary" style="padding:7px;font-size:0.8rem;" onclick="window.saveMagIssueEdit(${book.id}, '${safeId}')">💾 Enregistrer</button>
        <button class="btn btn-danger" style="padding:7px;font-size:0.8rem;" onclick="window.deleteMagIssue(${book.id}, '${safeId}')">🗑️ Supprimer</button>
      </div>
    </div>
  `;
};

window.saveMagIssueEdit = async function (bookId, issueId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const issues = (book.magazine_issues || []).map((i) => {
    if (String(i.id) !== String(issueId)) return i;
    const status = document.getElementById("mag-ed-status")?.value || i.status;
    const rRaw = document.getElementById("mag-ed-rating")?.value;
    const rating = rRaw !== "" && Number(rRaw) > 0 ? Math.min(5, Number(rRaw)) : null;
    const title = (document.getElementById("mag-ed-title")?.value || "").trim();
    return {
      ...i,
      status,
      rating,
      title,
      finished_at: status === "Terminé" ? (i.finished_at || localDateKey(new Date())) : null
    };
  });
  await persistMagIssues(bookId, issues);
};

window.deleteMagIssue = async function (bookId, issueId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const issues = (book.magazine_issues || []).filter((i) => String(i.id) !== String(issueId));
  await persistMagIssues(bookId, issues);
};

window.saveBookEdits = async function (bookId) {
  const g = (id) => document.getElementById(id)?.value || "";
  const palMName = g("m-ed-pal-m");
  const palYVal = g("m-ed-pal-y");
  let pal_month = null;
  let pal_year = null;
  if (palYVal && palYVal !== "Aucune") {
    pal_year = Number(palYVal);
    if (palMName && palMName !== "Aucun") {
      const mIdx = FRENCH_MONTHS.indexOf(palMName) + 1;
      if (mIdx > 0) pal_month = `${pal_year}-${String(mIdx).padStart(2, "0")}`;
    }
  } else if (palMName && palMName !== "Aucun") {
    const mIdx = FRENCH_MONTHS.indexOf(palMName) + 1;
    const yNow = new Date().getFullYear();
    if (mIdx > 0) {
      pal_year = yNow;
      pal_month = `${yNow}-${String(mIdx).padStart(2, "0")}`;
    }
  }

  const fmt = g("m-ed-format") || "Broché";
  const isAudioFmt = /audio/i.test(fmt);
  const aTH = Math.max(0, Number(g("m-ed-audio-th") || 0));
  const aTM = Math.max(0, Number(g("m-ed-audio-tm") || 0));
  const aCH = Math.max(0, Number(g("m-ed-audio-ch") || 0));
  const aCM = Math.max(0, Number(g("m-ed-audio-cm") || 0));
  const audioTotalMin = (isAudioFmt && (aTH > 0 || aTM > 0)) ? Math.round(aTH * 60 + aTM) : null;
  const audioCurMin = isAudioFmt ? Math.round(aCH * 60 + aCM) : 0;

  const existingBook = state.books.find((b) => b.id === Number(bookId));
  const newStatus = normalizeBookStatus(g("m-ed-status"));
  const startedVal = g("m-ed-started").trim() || null;
  let finishedVal = g("m-ed-finished").trim() || null;
  if (newStatus === "Terminé" && !finishedVal && (!existingBook || !existingBook.finished_at)) {
    finishedVal = localDateKey(new Date());
  }

  const data = {
    title: g("m-ed-title").trim(),
    author: g("m-ed-author").trim(),
    series_name: g("m-ed-series").trim() || null,
    series_volume: g("m-ed-vol") !== "" ? Number(g("m-ed-vol")) : null,
    status: newStatus,
    current_page: Number(g("m-ed-page") || 0),
    page_count: Math.max(1, Number(g("m-ed-totpages") || 1)),
    format: fmt,
    audio_duration_minutes: audioTotalMin,
    audio_current_minutes: audioCurMin,
    price: g("m-ed-price") !== "" ? Number(g("m-ed-price")) : null,
    pal_month,
    pal_year,
    started_at: startedVal,
    finished_at: finishedVal,
    author_country: g("m-ed-country").trim() || "France",
    popularity_score: g("m-ed-pop") !== "" ? Number(g("m-ed-pop")) : null,
    genres: Array.isArray(state.editModalGenres) ? state.editModalGenres : [],
    tags: g("m-ed-tags").split(",").map((s) => s.trim()).filter(Boolean),
    fantasy_subgenre: Array.isArray(state.editModalSubgenres) ? state.editModalSubgenres : [],
    cover_url: g("m-ed-cover").trim() || null,
    summary: document.getElementById("m-ed-summary")
      ? (g("m-ed-summary").trim() || null)
      : (existingBook && existingBook.summary ? existingBook.summary : null),
    loaned_to: (document.getElementById("m-ed-loaned-to")?.value || "").trim() || null,
    loaned_at: (() => {
      const who = (document.getElementById("m-ed-loaned-to")?.value || "").trim();
      const dt = (document.getElementById("m-ed-loaned-at")?.value || "").trim();
      if (!who) return null;
      return dt || localDateKey(new Date());
    })()
  };

  setSyncStatus(true, "Enregistrement...");
  await apiCall("update_book", { book_id: bookId, data });
  await window.syncFromServer();
  if (state.bookModalId === Number(bookId)) {
    window.openBookDetailModal(bookId, "info");
  }
};

window.returnLoanedBook = async function (bookId) {
  window.closeModal();
  await apiCall("update_book", { book_id: bookId, data: { loaned_to: null, loaned_at: null } });
  await window.syncFromServer();
};

window.startBookReread = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  if (!confirm(`Démarrer une relecture de « ${book.title} » ?\n\nVotre lecture précédente (date et note) sera archivée sans être écrasée.`)) {
    return;
  }
  const hist = Array.isArray(book.read_history) ? [...book.read_history] : [];
  hist.push({
    read_num: hist.length + 1,
    started_at: book.started_at || null,
    finished_at: book.finished_at || null,
    rating_global: book.rating_global || null,
    review: book.final_review || null
  });
  const today = localDateKey(new Date());
  window.closeModal();
  await apiCall("update_book", {
    book_id: bookId,
    data: {
      read_history: hist,
      status: "En cours",
      current_page: 0,
      audio_current_minutes: 0,
      started_at: today,
      finished_at: null
    }
  });
  state.selectedBookId = Number(bookId);
  await window.syncFromServer();
  window.switchTab("reading");
};

window.saveBookRatings = async function (bookId) {
  const ratings = readRatingSliders("ed");
  const final_review = document.getElementById("ed-final-review").value.trim() || null;
  window.closeModal();
  await apiCall("update_book", {
    book_id: bookId,
    data: {
      ...ratings,
      final_review
    }
  });
  await window.syncFromServer();
};

window.addNoteFromDetail = async function (bookId) {
  const content = document.getElementById("md-note-content").value.trim();
  if (!content) return;
  const note_type = document.getElementById("md-note-type").value;
  const page_number = Number(document.getElementById("md-note-page").value || 0);
  const chapter_number = Number(document.getElementById("md-note-chap")?.value || 0);
  await apiCall("add_note", {
    book_id: bookId,
    note_type,
    page_number: page_number > 0 ? page_number : null,
    chapter_number: chapter_number > 0 ? chapter_number : null,
    content
  });
  await window.syncFromServer();
  window.openBookDetailModal(bookId, "notes");
};

window.deleteNoteFromDetail = async function (noteId, bookId) {
  await apiCall("delete_note", { note_id: noteId });
  await window.syncFromServer();
  window.openBookDetailModal(bookId, "notes");
};

window.deleteSessionFromDetail = async function (sessionId, bookId) {
  await apiCall("delete_session", { session_id: sessionId });
  await window.syncFromServer();
  window.openBookDetailModal(bookId, "notes");
};

window.removeBook = async function (bookId) {
  const b = state.books.find((x) => x.id === Number(bookId));
  const label = b && b.title ? `« ${b.title} »` : "cette entrée";
  if (!confirm(`Supprimer définitivement ${label} et toutes ses sessions/notes ?`)) return;
  window.closeModal();
  await apiCall("delete_book", { book_id: bookId });
  await window.syncFromServer();
};

// ==========================================
// 6. AUTHENTIFICATION & ESPACES UTILISATEURS ISOLÉS
// ==========================================
function showAppShell(authenticated) {
  const authEl = document.getElementById("view-auth");
  const viewsEl = document.getElementById("app-views");
  const navEl = document.getElementById("bottom-nav");
  const accBtn = document.getElementById("account-btn");
  if (authEl) authEl.style.display = authenticated ? "none" : "block";
  if (viewsEl) viewsEl.style.display = authenticated ? "block" : "none";
  if (navEl) navEl.style.display = authenticated ? "grid" : "none";
  if (accBtn) accBtn.style.display = authenticated ? "inline-flex" : "none";
}

let authScreenMode = "login"; // "login" | "register"
let lastAuthStatus = { needs_setup: false, beta_open: true, max_users: 10, user_count: 1, spots_left: 9, allow_signups: true };

function renderAuthView(statusObj = null) {
  if (statusObj) lastAuthStatus = statusObj;
  const st = lastAuthStatus;
  showAppShell(false);
  setSyncStatus(false, "Verrouillé");
  const el = document.getElementById("view-auth");
  if (!el) return;

  if (st.needs_setup) {
    el.innerHTML = `
      <div class="card" style="max-width:440px;margin:24px auto;padding:24px;">
        <div style="text-align:center;margin-bottom:16px;">
          <div style="font-size:2.6rem;">🔐</div>
          <h2 style="margin:8px 0 4px;">Configuration Propriétaire</h2>
          <div style="font-size:0.83rem;color:var(--muted);">
            Créez votre compte personnel pour rattacher votre bibliothèque actuelle.
          </div>
        </div>
        <label>Votre prénom</label>
        <input id="auth-name" value="" placeholder="Votre prénom" />
        <label>Votre email *</label>
        <input type="email" id="auth-email" placeholder="votre@email.com" />
        <label>Choisissez un mot de passe *</label>
        <input type="password" id="auth-pass" placeholder="••••••••" onkeydown="if(event.key==='Enter')window.submitOwnerSetup()" />
        <button class="btn btn-primary" style="width:100%;margin-top:18px;padding:14px;" onclick="window.submitOwnerSetup()">
          🔒 Créer mon compte Propriétaire
        </button>
      </div>
    `;
    return;
  }

  const canSignup = Boolean(st.allow_signups);
  const spotsLeft = Number(st.spots_left ?? 9);
  const maxUsers = Number(st.max_users ?? 10);
  const userCount = Number(st.user_count ?? 1);

  if (!canSignup && authScreenMode === "register") {
    authScreenMode = "login";
  }

  el.innerHTML = `
    <div class="card" style="max-width:440px;margin:24px auto;padding:22px;">
      <div style="text-align:center;margin-bottom:14px;">
        <div style="font-size:2.5rem;">📖</div>
        <h2 style="margin:6px 0 4px;">StaTome <span style="font-size:0.8rem;color:var(--primary-light);font-weight:600;">by TomeFab</span></h2>
        ${canSignup ? `
          <div style="font-size:0.78rem;color:#34D399;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);padding:5px 10px;border-radius:8px;margin-top:6px;">
            ✨ Bêta Privée ouverte sur invitation (${spotsLeft} place(s) disponible(s) sur ${maxUsers})
          </div>
        ` : `
          <div style="font-size:0.78rem;color:#F59E0B;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);padding:5px 10px;border-radius:8px;margin-top:6px;">
            🔒 Bêta Privée complète ou fermée (${userCount}/${maxUsers} places utilisées)
          </div>
        `}
      </div>

      ${canSignup ? `
        <div class="mode-toggle" style="margin-bottom:14px;">
          <button class="mode-btn ${authScreenMode === "login" ? "active-focus" : ""}" onclick="window.setAuthScreenMode('login')">
            🔓 Connexion
          </button>
          <button class="mode-btn ${authScreenMode === "register" ? "active-focus" : ""}" onclick="window.setAuthScreenMode('register')">
            ✨ Rejoindre la Bêta
          </button>
        </div>
      ` : ""}

      ${authScreenMode === "login" ? `
        <label>Email</label>
        <input type="email" id="login-email" placeholder="votre@email.com" />
        <label>Mot de passe</label>
        <input type="password" id="login-pass" placeholder="••••••••" onkeydown="if(event.key==='Enter')window.submitLogin()" />
        <button class="btn btn-primary" style="width:100%;margin-top:18px;padding:14px;" onclick="window.submitLogin()">
          🔓 Se connecter (Session permanente 1 an)
        </button>
        <div style="text-align:center;margin-top:12px;">
          <a href="#" onclick="event.preventDefault();window.setAuthScreenMode('forgot');" style="font-size:0.8rem;color:var(--primary-light);text-decoration:none;font-weight:600;">
            🔑 Mot de passe oublié ?
          </a>
        </div>
      ` : authScreenMode === "forgot" ? `
        <div style="font-weight:700;font-size:0.95rem;margin-bottom:6px;color:var(--primary-light);">🔑 Réinitialiser mon mot de passe</div>
        <div style="font-size:0.8rem;color:var(--muted);margin-bottom:10px;line-height:1.4;">
          Recevez un code à 6 chiffres par email (valable 15 min) pour choisir un nouveau mot de passe.
        </div>
        <label>Votre email</label>
        <input type="email" id="forgot-email" value="${escapeHtml(window._forgotEmail || "")}" placeholder="votre@email.com" />
        <button class="btn btn-primary" style="width:100%;margin-top:12px;padding:11px;" onclick="window.submitForgotRequest()">
          📧 Envoyer le code par email
        </button>
        <div id="forgot-msg-box" style="margin-top:10px;font-size:0.8rem;"></div>
        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);">
          <div style="font-size:0.8rem;font-weight:700;margin-bottom:4px;">Déjà reçu votre code ?</div>
          <label>Code à 6 chiffres</label>
          <input type="text" inputmode="numeric" maxlength="6" id="forgot-code" placeholder="Ex: 482910" style="letter-spacing:4px;font-weight:700;" />
          <label>Nouveau mot de passe</label>
          <input type="password" id="forgot-new-pass" placeholder="6 caractères minimum" onkeydown="if(event.key==='Enter')window.submitForgotConfirm()" />
          <button class="btn btn-success" style="width:100%;margin-top:12px;padding:12px;" onclick="window.submitForgotConfirm()">
            ✅ Valider et me connecter
          </button>
        </div>
        <div style="text-align:center;margin-top:12px;">
          <a href="#" onclick="event.preventDefault();window.setAuthScreenMode('login');" style="font-size:0.8rem;color:var(--muted);text-decoration:none;">
            ← Retour à la connexion
          </a>
        </div>
      ` : `
        <label>Code d'invitation Bêta *</label>
        <input id="reg-code" placeholder="Entrez votre code d'invitation" style="border-color:var(--primary-light);font-weight:700;" />
        <label>Votre prénom *</label>
        <input id="reg-name" placeholder="Ex: Camille" />
        <label>Votre email *</label>
        <input type="email" id="reg-email" placeholder="votre@email.com" />
        <label>Choisissez un mot de passe *</label>
        <input type="password" id="reg-pass" placeholder="6 caractères minimum" onkeydown="if(event.key==='Enter')window.submitBetaRegister()" />
        <button class="btn btn-success" style="width:100%;margin-top:18px;padding:14px;" onclick="window.submitBetaRegister()">
          ✨ Créer mon espace Bêta-Testeur
        </button>
      `}
    </div>
  `;
}

window.setAuthScreenMode = function (m) {
  authScreenMode = m;
  renderAuthView();
};

window.submitOwnerSetup = async function () {
  const display_name = document.getElementById("auth-name").value.trim() || "Propriétaire";
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-pass").value;
  if (!email || password.length < 6) {
    return alert("Veuillez renseigner votre email et un mot de passe d'au moins 6 caractères.");
  }
  setSyncStatus(true, "Création...");
  try {
    const res = await apiCall("auth_setup", { display_name, email, password });
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Erreur");
    alert(e.message);
  }
};

window.submitLogin = async function () {
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-pass").value;
  if (!email || !password) return alert("Veuillez saisir votre email et votre mot de passe.");
  setSyncStatus(true, "Connexion...");
  try {
    const res = await apiCall("auth_login", { email, password });
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Verrouillé");
    alert(e.message);
  }
};

window.submitForgotRequest = async function () {
  const email = (document.getElementById("forgot-email")?.value || "").trim();
  const box = document.getElementById("forgot-msg-box");
  if (!email || !email.includes("@")) {
    if (box) box.innerHTML = `<span style="color:#FCA5A5;">⚠️ Veuillez saisir une adresse email valide.</span>`;
    return;
  }
  window._forgotEmail = email;
  if (box) box.innerHTML = `<span style="color:var(--muted);">⏳ Envoi en cours...</span>`;
  try {
    const res = await apiCall("auth_forgot_request", { email });
    if (box) box.innerHTML = `<span style="color:#34D399;">✅ ${escapeHtml(res.message || "Code envoyé !")}</span>`;
  } catch (e) {
    if (box) box.innerHTML = `<span style="color:#FCA5A5;">⚠️ ${escapeHtml(e.message)}</span>`;
  }
};

window.submitForgotConfirm = async function () {
  const email = (document.getElementById("forgot-email")?.value || window._forgotEmail || "").trim();
  const code = (document.getElementById("forgot-code")?.value || "").trim();
  const new_password = document.getElementById("forgot-new-pass")?.value || "";
  if (!email || !code || new_password.length < 6) {
    return alert("Veuillez saisir votre email, le code à 6 chiffres et un nouveau mot de passe (6 caractères min).");
  }
  setSyncStatus(true, "Réinitialisation...");
  try {
    const res = await apiCall("auth_forgot_confirm", { email, code, new_password });
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Erreur");
    alert(e.message);
  }
};

window.submitChangeMyPassword = async function () {
  const current_password = document.getElementById("chg-cur-pass")?.value || "";
  const new_password = document.getElementById("chg-new-pass")?.value || "";
  const confirm_password = document.getElementById("chg-conf-pass")?.value || "";
  const msgEl = document.getElementById("chg-pass-msg");
  if (!current_password || new_password.length < 6) {
    if (msgEl) msgEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ Saisissez votre mot de passe actuel et un nouveau (6 caractères min).</span>`;
    return;
  }
  if (new_password !== confirm_password) {
    if (msgEl) msgEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ Les deux nouveaux mots de passe ne correspondent pas.</span>`;
    return;
  }
  if (msgEl) msgEl.innerHTML = `<span style="color:var(--muted);">⏳ Mise à jour...</span>`;
  try {
    await apiCall("auth_change_password", { current_password, new_password });
    document.getElementById("chg-cur-pass").value = "";
    document.getElementById("chg-new-pass").value = "";
    document.getElementById("chg-conf-pass").value = "";
    if (msgEl) msgEl.innerHTML = `<span style="color:#34D399;">✅ Mot de passe modifié avec succès !</span>`;
  } catch (e) {
    if (msgEl) msgEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ ${escapeHtml(e.message)}</span>`;
  }
};

window.submitBetaRegister = async function () {
  const invite_code = document.getElementById("reg-code").value.trim();
  const display_name = document.getElementById("reg-name").value.trim();
  const email = document.getElementById("reg-email").value.trim();
  const password = document.getElementById("reg-pass").value;
  if (!invite_code) return alert("Le code d'invitation Bêta est requis.");
  if (!email || password.length < 6) return alert("Veuillez saisir un email valide et un mot de passe (6 caractères min).");
  setSyncStatus(true, "Inscription...");
  try {
    const res = await apiCall("auth_register", { invite_code, display_name, email, password });
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    localStorage.removeItem(TIMER_KEY);
    state.books = [];
    state.sessions = [];
    state.notes = [];
    state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, isFocused: true };
    saveLocalCache();
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Verrouillé");
    alert(e.message);
  }
};

window.exportLibraryCsv = function () {
  if (!state.books.length) return alert("Votre bibliothèque est vide.");
  const cols = ["title", "author", "series_name", "series_volume", "status", "page_count", "current_page", "rating_global", "format", "price", "publisher", "publication_year", "isbn", "started_at", "finished_at"];
  const csvRows = [cols.join(";")];
  for (const b of state.books) {
    const row = cols.map((k) => `"${String(b[k] ?? "").replace(/"/g, '""')}"`);
    csvRows.push(row.join(";"));
  }
  const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `statome_bibliotheque_${localDateKey(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

window.openAccountModal = async function () {
  const u = getAuthUser() || { name: "Lecteur", email: "", admin: false };
  const isAdmin = Boolean(u.admin) || Number(u.uid) === 1;

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h3 style="margin:0;">👤 Mon Compte StaTome</h3>
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
    </div>
    <div class="card" style="margin-top:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-weight:700;font-size:1.02rem;">${escapeHtml(u.name || "Utilisateur")}</div>
          <div style="font-size:0.82rem;color:var(--muted);">${escapeHtml(u.email || "")}</div>
        </div>
        <span class="status-badge" style="background:rgba(99,102,241,0.2);color:#818CF8;border:1px solid #6366F1;">
          ${isAdmin ? "👑 Propriétaire" : "✨ Bêta-Testeur"}
        </span>
      </div>
      <div style="margin-top:10px;font-size:0.78rem;color:#34D399;">
        🛡️ Bibliothèque personnelle isolée (${state.books.length} livres • ${state.sessions.length} sessions)
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;">
        <button class="btn btn-primary" style="font-size:0.8rem;padding:9px;" onclick="window.openCsvImportModal()">📥 Importer CSV</button>
        <button class="btn" style="font-size:0.8rem;padding:9px;" onclick="window.exportLibraryCsv()">📤 Exporter CSV</button>
      </div>

      <details style="margin-top:10px;background:rgba(15,23,42,0.55);border:1px solid var(--border);border-radius:10px;padding:9px 11px;">
        <summary style="cursor:pointer;font-size:0.8rem;font-weight:700;color:var(--primary-light);">🔑 Changer mon mot de passe</summary>
        <div style="margin-top:8px;">
          <label style="margin-top:4px;">Mot de passe actuel</label>
          <input type="password" id="chg-cur-pass" placeholder="••••••••" />
          <label>Nouveau mot de passe</label>
          <input type="password" id="chg-new-pass" placeholder="6 caractères minimum" />
          <label>Confirmer le nouveau mot de passe</label>
          <input type="password" id="chg-conf-pass" placeholder="••••••••" />
          <button class="btn btn-primary" style="width:100%;margin-top:10px;padding:9px;font-size:0.82rem;" onclick="window.submitChangeMyPassword()">
            💾 Mettre à jour le mot de passe
          </button>
          <div id="chg-pass-msg" style="margin-top:7px;font-size:0.78rem;"></div>
        </div>
      </details>

      <button class="btn btn-danger" style="width:100%;margin-top:8px;font-size:0.8rem;padding:9px;" onclick="window.logoutUser()">🚪 Déconnexion</button>
      ${!isAdmin ? `
        <button class="btn btn-danger" style="width:100%;margin-top:8px;font-size:0.76rem;padding:8px;" onclick="window.deleteMyBetaAccount()">
          🗑️ Supprimer définitivement mon compte et mes données
        </button>
      ` : ""}
    </div>
    ${isAdmin ? `<div id="admin-beta-box"><div style="text-align:center;color:var(--muted);font-size:0.82rem;padding:12px;">Chargement du panneau Bêta...</div></div>` : ""}
  `);

  if (isAdmin) {
    try {
      const adm = await apiCall("admin_get_dashboard");
      const s = adm.settings || { beta_open: true, invite_code: "TOMEFAB", max_users: 10 };
      const users = adm.users || [];
      const box = document.getElementById("admin-beta-box");
      if (!box) return;

      const usersHtml = users
        .map((usr) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);font-size:0.8rem;">
            <div style="min-width:0;flex:1;">
              <div><b>${escapeHtml(usr.display_name)}</b> ${usr.is_admin ? '<span style="color:#818CF8;">(Vous)</span>' : ""}</div>
              <div style="color:var(--muted);font-size:0.74rem;">${escapeHtml(usr.email)} • ${usr.books_count} livres • ${usr.sessions_count} sessions</div>
            </div>
            <div style="display:flex;gap:5px;margin-left:8px;">
              <button class="btn" style="padding:4px 8px;font-size:0.72rem;" onclick="window.adminResetUserPass(${usr.id}, '${escapeJsAttr(usr.display_name)}')" title="Réinitialiser son mot de passe">🔑 MDP</button>
              ${!usr.is_admin ? `<button class="btn btn-danger" style="padding:4px 8px;font-size:0.72rem;" onclick="window.adminDeleteUser(${usr.id}, '${escapeJsAttr(usr.display_name)}')" title="Supprimer ce testeur">🗑️</button>` : ""}
            </div>
          </div>
        `)
        .join("");

      box.innerHTML = `
        <div class="card" style="border-color:#6366F1;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span style="font-weight:800;font-size:0.95rem;color:var(--primary-light);">🛠️ Gestion Bêta-Testeurs</span>
            <span style="font-weight:700;font-size:0.82rem;color:#34D399;">${users.length} / ${s.max_users} places</span>
          </div>

          <div class="grid-3">
            <div>
              <label>Inscriptions Bêta</label>
              <select id="adm-beta-open">
                <option value="true" ${s.beta_open ? "selected" : ""}>🟢 Ouvertes</option>
                <option value="false" ${!s.beta_open ? "selected" : ""}>🔴 Fermées</option>
              </select>
            </div>
            <div>
              <label>Code d'invitation</label>
              <input id="adm-invite-code" value="${escapeHtml(s.invite_code)}" />
            </div>
            <div>
              <label>Max utilisateurs</label>
              <input type="number" id="adm-max-users" value="${s.max_users}" min="1" max="500" />
            </div>
          </div>

          <button class="btn btn-primary" style="width:100%;margin-top:10px;padding:9px;font-size:0.84rem;" onclick="window.saveAdminBetaSettings()">
            💾 Enregistrer les réglages Bêta
          </button>

          <div style="margin-top:14px;font-weight:700;font-size:0.83rem;margin-bottom:4px;">
            👥 Comptes inscrits (${users.length}/${s.max_users})
          </div>
          ${usersHtml}
        </div>
      `;
    } catch (e) {
      const box = document.getElementById("admin-beta-box");
      if (box) box.innerHTML = `<div style="color:var(--danger);font-size:0.8rem;">Erreur chargement admin: ${escapeHtml(e.message)}</div>`;
    }
  }
};

window.saveAdminBetaSettings = async function () {
  const beta_open = document.getElementById("adm-beta-open").value === "true";
  const invite_code = document.getElementById("adm-invite-code").value.trim() || "TOMEFAB";
  const max_users = Number(document.getElementById("adm-max-users").value || 10);
  await apiCall("admin_update_settings", { beta_open, invite_code, max_users });
  alert("Réglages Bêta mis à jour !");
  window.openAccountModal();
};

window.adminResetUserPass = async function (targetId, name) {
  const newPass = prompt(`Saisissez un nouveau mot de passe temporaire pour ${name} (6 caractères min) :`);
  if (!newPass || newPass.trim().length < 6) return;
  await apiCall("admin_reset_password", { target_user_id: targetId, new_password: newPass.trim() });
  alert(`Mot de passe de ${name} réinitialisé avec succès !`);
};

window.adminDeleteUser = async function (targetId, name) {
  if (!confirm(`Supprimer le compte bêta-testeur de ${name} et libérer sa place ?`)) return;
  await apiCall("admin_delete_user", { target_user_id: targetId });
  window.openAccountModal();
};

window.deleteMyBetaAccount = async function () {
  if (!confirm("Voulez-vous vraiment supprimer définitivement votre compte Bêta et toutes vos données ?")) return;
  await apiCall("delete_my_account", {});
  await window.logoutUser();
};

window.logoutUser = async function () {
  window.closeModal();
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  localStorage.removeItem(CACHE_KEY);
  localStorage.removeItem(TIMER_KEY);
  state.books = [];
  state.sessions = [];
  state.notes = [];
  state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, isFocused: true };
  await window.checkAuthAndBoot();
};

window.checkAuthAndBoot = async function () {
  const token = getAuthToken();
  if (token) {
    loadLocalCache();
    showAppShell(true);
    renderCurrentTab();
    window.syncFromServer(false);
    return;
  }
  state.books = [];
  state.sessions = [];
  state.notes = [];
  showAppShell(false);
  try {
    const status = await apiCall("auth_status");
    renderAuthView(status);
  } catch {
    renderAuthView();
  }
};

// Boot PWA
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
window.checkAuthAndBoot();
