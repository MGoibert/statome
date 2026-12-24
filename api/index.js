/**
 * StaTome API — Routeur principal Cloudflare Workers
 * Orchestre l'authentification (`auth.js`), l'enrichissement (`enrichment.js`) et le CRUD bibliothèque (`db.js`).
 */
import "../public/shared/taxonomy.js";
import { sendErrorAlert } from "./alerts.js";
import { sanitizeBookFields, sanitizeJsonObject, pgId, clampInt, LIMITS, LIMIT_LABELS } from "./validation.js";
import {
  neonQuery,
  neonTransaction,
  parseJsonArray,
  pgBool,
  pgTimestampIso,
  ensureSchema,
  normalizeBook,
  normalizeSession,
  normalizeNote,
  loadVolumesByBook,
  saveBookVolumes
} from "./db.js";
import {
  ConfigError,
  isRateLimited,
  extractToken,
  authenticateRequest,
  maybeRefreshToken,
  handlePublicAuthAction,
  handleAccountOrAdminAction
} from "./auth.js";
import {
  TAXONOMY_VERSION,
  normStr,
  authorLastNameToken,
  extractSeriesInfo,
  cleanTitleFromSeries,
  fetchQuickAutocomplete,
  enrichBookMetadata,
  fetchSagaVolumes,
  publishedVolumeCount,
  fetchFrenchSummaryForBook
} from "./enrichment.js";

const { normalizeBookStatus } = globalThis.STATOME_TAXONOMY;

/** Décalage au format `Date#getTimezoneOffset` (minutes, négatif à l'est) d'Europe/Paris à l'instant `utcMs`. */
function parisOffsetMinutes(utcMs) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Paris", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
  }).formatToParts(new Date(utcMs));
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((Math.floor(utcMs / 60000) * 60000 - asUtc) / 60000);
}

export function computeLocalDayInfo(isoStr, tzOffsetMin) {
  const utcMs = new Date(isoStr).getTime();
  // Par défaut (client muet) : décalage réel d'Europe/Paris à cet instant, heure d'été comprise
  const offset = tzOffsetMin !== undefined && tzOffsetMin !== null && tzOffsetMin !== "" && !isNaN(Number(tzOffsetMin))
    ? Number(tzOffsetMin)
    : parisOffsetMinutes(utcMs);
  const localDt = new Date(utcMs - offset * 60000);
  const dow = localDt.getUTCDay();
  const y = localDt.getUTCFullYear();
  const m = String(localDt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(localDt.getUTCDate()).padStart(2, "0");
  return {
    isWeekend: dow === 0 || dow === 6,
    localDateStr: `${y}-${m}-${d}`
  };
}

function getConnStr(env) {
  let connStr = String((env && env.DATABASE_URL) || "").trim();
  if (connStr.startsWith("postgres://")) connStr = connStr.replace("postgres://", "postgresql://");
  return connStr;
}

/** Vérifie que le livre appartient bien à l'utilisateur. */
async function userOwnsBook(connStr, bookId, userId) {
  const id = pgId(bookId); // un identifiant démesuré ou illisible = livre introuvable (jamais une erreur SQL)
  if (!id) return false;
  const rows = await neonQuery(connStr, "SELECT 1 AS ok FROM books WHERE id = $1 AND user_id = $2 LIMIT 1", [id, userId]);
  return rows.length > 0;
}

/** Le compte atteindrait son plafond (livres, sessions ou notes) ? */
async function overLimit(connStr, table, userId, adding = 1) {
  const rows = await neonQuery(connStr, `SELECT COUNT(*) AS n FROM ${table} WHERE user_id = $1`, [userId]);
  return Number(rows[0].n) + adding > LIMITS[table];
}
const limitReached = (table) => ({
  status: 403,
  data: { ok: false, error: `Limite atteinte : ${LIMITS[table].toLocaleString("fr-FR")} ${LIMIT_LABELS[table]} par compte. Écris-nous si tu as besoin de plus.` }
});
// Actions qui interrogent des services externes (Google Books, Apple, Open Library, BnF) : plafonnées par compte
/**
 * Durée d'une session en minutes : 0 exact (lecture déclarée sans chrono) est conservé ;
 * sinon entre 0,5 et 24 h. Une valeur absente ou illisible prend `fallback`.
 */
function sessionDuration(raw, fallback) {
  if (raw === 0 || raw === "0") return 0;
  const n = Number(raw);
  const v = Number.isFinite(n) && n > 0 ? n : Number(fallback);
  if (!(v > 0)) return 0;
  return Math.min(24 * 60, Math.max(0.5, v));
}

const EXTERNAL_ACTIONS = new Set(["quick_autocomplete", "enrich_book", "saga_volumes", "fetch_book_summary"]);
const EXTERNAL_PER_HOUR = 600;

const BOOK_NOT_FOUND = { status: 404, data: { ok: false, error: "Livre introuvable." } };

/**
 * Point d'entrée de l'API : toutes les erreurs inattendues sont journalisées côté serveur
 * et renvoyées au client sous forme d'un message générique (jamais de détail SQL).
 */
export async function handleApiRequest(req) {
  const alertAction = () => (req && req.query && req.query.action) || (req && req.body && req.body.action) || "";
  const alertConn = () => { try { return getConnStr((req && req.env) || {}); } catch { return ""; } };
  try {
    return await routeApiRequest(req);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[config]", err.message);
      await sendErrorAlert({ env: req && req.env, connStr: alertConn(), action: alertAction(), err, ctx: req && req.ctx });
      return { status: 500, data: { ok: false, error: "Le serveur est mal configuré. Réessaie plus tard." } };
    }
    console.error("[api]", (req && req.query && req.query.action) || (req && req.body && req.body.action), err);
    await sendErrorAlert({ env: req && req.env, connStr: alertConn(), action: alertAction(), err, ctx: req && req.ctx });
    // Indice de diagnostic : uniquement pour les erreurs de programmation JS (jamais pour les erreurs SQL ou réseau)
    const jsBug = err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError;
    const safe = jsBug ? `${err.name}: ${String(err.message).replace(/\s+/g, " ").slice(0, 120)}` : String((err && err.name) || "Error");
    return { status: 500, data: { ok: false, error: `Erreur serveur inattendue (${safe}). Réessaie dans un instant.` } };
  }
}

/** Tâche planifiée quotidienne : purge des caches de métadonnées et compteurs anti-abus expirés. */
export async function runScheduledMaintenance(env) {
  const connStr = getConnStr(env);
  if (!connStr) return;
  await ensureSchema(connStr);
  await neonQuery(connStr, "DELETE FROM catalog_cache WHERE updated_at < NOW() - INTERVAL '30 days'");
  await neonQuery(connStr, "DELETE FROM auth_rate_limits WHERE window_start < NOW() - INTERVAL '1 day'");
}

async function routeApiRequest({ query = {}, headers = {}, body = {}, env = {}, ctx = null }) {
  const action = String(query.action || body.action || "bootstrap");
  const connStr = getConnStr(env);

  // 1. Actions publiques (statut, setup propriétaire, login, mot de passe oublié, inscription)
  const publicResp = await handlePublicAuthAction({ action, connStr, headers, body, env });
  if (publicResp) return publicResp;

  // 2. Authentification obligatoire pour toutes les routes suivantes
  await ensureSchema(connStr);
  const auth = await authenticateRequest(extractToken(headers), connStr, env);
  if (!auth) {
    return { status: 401, data: { ok: false, auth_required: true, error: "Session expirée, reconnecte-toi." } };
  }
  const user = auth.user;
  const userId = user.uid;

  // 3. Gestion du compte & administration
  const accountResp = await handleAccountOrAdminAction({ action, connStr, body, user, env });
  if (accountResp) return accountResp;

  if (EXTERNAL_ACTIONS.has(action) && await isRateLimited(connStr, `ext:u${userId}`, EXTERNAL_PER_HOUR, 3600)) {
    return { status: 429, data: { ok: false, error: "Trop de recherches en peu de temps. Patiente quelques minutes avant de réessayer." } };
  }

  // 4. Autocomplétion & Enrichissement externe (avec cache partagé Neon)
  if (action === "quick_autocomplete") {
    const q = String(query.q || body.q || "").trim();
    const fmtHint = String(query.format || body.format || "").trim();
    const suggestions = await fetchQuickAutocomplete(q, fmtHint, (env && env.GOOGLE_BOOKS_API_KEY) || "");
    return { status: 200, data: { ok: true, suggestions } };
  }

  if (action === "enrich_book") {
    const q = String(query.q || body.q || "").trim();
    const cacheKey = q.toLowerCase().replace(/\s+/g, " ").slice(0, 110);
    const wantsNoAi = Boolean(body.skip_ai || query.skip_ai === "1" || query.skip_ai === "true");
    // Les résultats sans IA (import CSV) ont leur propre clé : ils ne remplacent jamais un classement fait par l'IA
    const noAiKey = cacheKey ? `noai:${cacheKey}` : "";
    for (const key of cacheKey ? (wantsNoAi ? [cacheKey, noAiKey] : [cacheKey]) : []) {
      const cached = await neonQuery(connStr, "SELECT payload FROM catalog_cache WHERE query_key = $1", [key]).catch(() => []);
      if (cached && cached.length > 0 && cached[0].payload) {
        try {
          const parsed = JSON.parse(cached[0].payload);
          if (parsed && parsed.best && parsed.best.title && parsed.best.taxonomy_v === TAXONOMY_VERSION && Array.isArray(parsed.best.genres) && parsed.best.genres.length > 0) {
            return { status: 200, data: { ok: true, best: parsed.best, results: parsed.results || [parsed.best], cached: true } };
          }
        } catch {}
      }
    }
    const googleBooksApiKey = (env && env.GOOGLE_BOOKS_API_KEY) || "";
    let skipAi = wantsNoAi;
    // Quota de classifications IA par utilisateur et par jour (coût Workers AI) : au-delà, classement local
    if (!skipAi && await isRateLimited(connStr, `ai:u${userId}`, 150, 86400)) skipAi = true;
    const aiBinding = skipAi ? null : ((env && env.AI) || null);
    const appleHint = (body && body.apple_hint && typeof body.apple_hint === "object") ? body.apple_hint : null;
    const { best, results, warnings = [] } = await enrichBookMetadata(q, googleBooksApiKey, aiBinding, appleHint);
    if (warnings.length > 0) console.warn("[enrich] sources dégradées :", warnings.join(", "), "| requête :", q.slice(0, 60));
    // Un résultat dégradé (Google en panne, quota…) ne doit pas être mis en cache : il resterait faux 30 jours.
    // Un résultat influencé par des données envoyées par l'appareil (apple_hint) non plus : la cache est partagée
    // entre tous les comptes, un client ne doit jamais pouvoir y écrire ce qu'il veut.
    if (cacheKey && best && best.title && warnings.length === 0 && !appleHint) {
      const writePromise = neonQuery(
        connStr,
        `INSERT INTO catalog_cache (query_key, payload, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (query_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        [skipAi ? noAiKey : cacheKey, JSON.stringify({ best, results })]
      ).catch(() => {});
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(writePromise);
      } else {
        await writePromise;
      }
    }
    return { status: 200, data: { ok: true, best, results, warnings } };
  }

  if (action === "saga_volumes") {
    const sName = String(query.series_name || body.series_name || "").trim();
    const sAuth = String(query.author || body.author || "").trim();
    // Manga / BD : recherche dédiée, qui donne aussi le nombre de tomes parus en français
    const graphic = Boolean(query.graphic || body.graphic);
    if (!sName) return { status: 200, data: { ok: true, volumes: [], published: null } };
    const reply = (volumes, extra = {}) => ({ status: 200, data: { ok: true, volumes, published: graphic ? publishedVolumeCount(volumes) : null, ...extra } });
    const cacheKey = `${graphic ? "manga1" : "saga3"}:${normStr(sName)}:${authorLastNameToken(sAuth)}`.slice(0, 110);
    const rows = await neonQuery(connStr, "SELECT payload, updated_at FROM catalog_cache WHERE query_key = $1", [cacheKey]).catch(() => []);
    let cached = null;
    if (rows && rows.length > 0 && rows[0].payload) {
      try {
        const parsed = JSON.parse(rows[0].payload);
        if (Array.isArray(parsed.volumes) && parsed.volumes.length > 0) cached = parsed.volumes;
      } catch {}
    }
    // Une série manga continue de paraître : son relevé est refait après 14 jours
    const stale = graphic && rows && rows[0] && Date.now() - new Date(rows[0].updated_at).getTime() > 14 * 86400000;
    if (cached && !stale) return reply(cached, { cached: true });
    const volumes = await fetchSagaVolumes(sName, sAuth, (env && env.GOOGLE_BOOKS_API_KEY) || "", { graphic });
    // Catalogue muet cette fois : l'ancien relevé vaut mieux que rien
    if (cached && (volumes.length === 0 || (publishedVolumeCount(volumes) || 0) < (publishedVolumeCount(cached) || 0))) return reply(cached, { cached: true });
    if (volumes.length > 0) {
      await neonQuery(
        connStr,
        `INSERT INTO catalog_cache (query_key, payload, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (query_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        [cacheKey, JSON.stringify({ volumes })]
      ).catch(() => {});
    }
    return reply(volumes);
  }

  if (action === "mark_installed") {
    await neonQuery(connStr, "UPDATE users SET installed_at = COALESCE(installed_at, NOW()) WHERE id = $1", [userId]);
    return { status: 200, data: { ok: true } };
  }

  // 5. Synchronisation initiale & Objectifs
  if (action === "bootstrap") {
    const [rawBooks, rawSessions, rawNotes, rawTimer, rawUser, volumesByBook] = await Promise.all([
      neonQuery(connStr, "SELECT * FROM books WHERE user_id = $1 ORDER BY id DESC", [userId]),
      neonQuery(connStr, "SELECT * FROM reading_sessions WHERE user_id = $1 ORDER BY start_time DESC", [userId]),
      neonQuery(connStr, "SELECT * FROM book_notes WHERE user_id = $1 ORDER BY page_number ASC NULLS LAST, created_at DESC", [userId]),
      neonQuery(connStr, "SELECT * FROM active_timer WHERE id = $1 OR user_id = $1 ORDER BY updated_at DESC LIMIT 1", [userId]).catch(() => []),
      // Sans la colonne gentle_defaults (migration 13 pas encore passée), on relit le compte sans elle :
      // les objectifs enregistrés ne doivent jamais être remplacés par ceux par défaut
      neonQuery(connStr, "SELECT annual_books_goal, daily_minutes_goal, goals_config, radar_prefs, email_opt_in, gentle_defaults FROM users WHERE id = $1 LIMIT 1", [userId])
        .catch(() => neonQuery(connStr, "SELECT annual_books_goal, daily_minutes_goal, goals_config, radar_prefs, email_opt_in FROM users WHERE id = $1 LIMIT 1", [userId]))
        .catch(() => []),
      loadVolumesByBook(connStr, userId),
      // Mesure du retour : un point par jour d'ouverture (jamais bloquant)
      neonQuery(connStr, "INSERT INTO user_activity_days (user_id, day) VALUES ($1, (NOW() AT TIME ZONE 'UTC')::date) ON CONFLICT DO NOTHING", [userId]).catch(() => [])
    ]);

    const uRow = (rawUser && rawUser[0]) || {};
    let goalsConfig = null;
    if (uRow.goals_config) {
      try { goalsConfig = JSON.parse(uRow.goals_config); } catch {}
    }
    let radarPrefs = { followed_authors: [], muted_authors: [], hidden_keys: [] };
    if (uRow.radar_prefs) {
      try {
        const parsedPrefs = JSON.parse(uRow.radar_prefs);
        if (parsedPrefs && typeof parsedPrefs === "object") {
          radarPrefs = {
            followed_authors: Array.isArray(parsedPrefs.followed_authors) ? parsedPrefs.followed_authors : [],
            muted_authors: Array.isArray(parsedPrefs.muted_authors) ? parsedPrefs.muted_authors : [],
            hidden_keys: Array.isArray(parsedPrefs.hidden_keys) ? parsedPrefs.hidden_keys : []
          };
        }
      } catch {}
    }
    const goals = {
      annual_books: Number(uRow.annual_books_goal || 24),
      daily_minutes: Number(uRow.daily_minutes_goal || 30),
      config: goalsConfig,
      // Compte créé après la migration 13 : réglages par défaut apaisés tant qu'il n'a rien enregistré
      gentle_defaults: pgBool(uRow.gentle_defaults)
    };

    const books = rawBooks.map((row) => ({ ...normalizeBook(row), magazine_issues: volumesByBook[Number(row.id)] || [] }));
    const booksById = {};
    for (const b of books) booksById[b.id] = b;

    // Ne conserver que les sessions et notes rattachées à un livre existant (nettoyage défensif d'anciens orphelins)
    const sessions = rawSessions.filter((s) => Boolean(booksById[Number(s.book_id)])).map((s) => normalizeSession(s, booksById));
    const notes = rawNotes.filter((n) => Boolean(booksById[Number(n.book_id)])).map((n) => normalizeNote(n, booksById));

    let activeTimer = null;
    if (rawTimer && rawTimer.length > 0) {
      const t = rawTimer[0];
      const isRunning = pgBool(t.is_running);
      const accum = Number(t.accumulated_seconds || 0);
      if (isRunning || accum > 0) {
        activeTimer = {
          book_id: t.book_id ? Number(t.book_id) : null,
          is_running: isRunning,
          start_time: t.start_time ? Number(t.start_time) : null,
          accumulated_seconds: accum,
          is_focused: pgBool(t.is_focused, true),
          session_started_ms: t.session_started_ms ? Number(t.session_started_ms) : null,
          last_end_ms: t.last_end_ms ? Number(t.last_end_ms) : null
        };
      }
    }

    return {
      status: 200,
      data: {
        ok: true,
        user,
        token: maybeRefreshToken(auth, connStr, env),
        goals,
        radar_prefs: radarPrefs,
        email_opt_in: pgBool(uRow.email_opt_in),
        books,
        sessions,
        notes,
        active_timer: activeTimer
      }
    };
  }

  if (action === "save_goals") {
    const annualBooks = Math.max(1, Math.min(500, Number(body.annual_books || 24)));
    const dailyMinutes = Math.max(5, Math.min(600, Number(body.daily_minutes || 30)));
    const config = sanitizeJsonObject(body.config);
    const configJson = config ? JSON.stringify(config) : null;
    await neonQuery(
      connStr,
      "UPDATE users SET annual_books_goal = $1, daily_minutes_goal = $2, goals_config = COALESCE($3, goals_config) WHERE id = $4",
      [annualBooks, dailyMinutes, configJson, userId]
    );
    return { status: 200, data: { ok: true, goals: { annual_books: annualBooks, daily_minutes: dailyMinutes, config } } };
  }

  if (action === "save_radar_prefs") {
    const normFollowed = Array.isArray(body.followed_authors)
      ? body.followed_authors
          .map((item) => {
            if (item && typeof item === "object") {
              const name = String(item.name || "").trim();
              const artist_id = item.artist_id ? Number(item.artist_id) : null;
              return name ? (artist_id ? { name, artist_id } : name) : null;
            }
            const s = String(item || "").trim();
            return s || null;
          })
          .filter(Boolean)
          .slice(0, 40)
      : [];
    const prefs = {
      followed_authors: normFollowed,
      muted_authors: Array.isArray(body.muted_authors) ? body.muted_authors.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 60) : [],
      hidden_keys: Array.isArray(body.hidden_keys) ? body.hidden_keys.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 200) : []
    };
    await neonQuery(connStr, "UPDATE users SET radar_prefs = $1 WHERE id = $2", [JSON.stringify(prefs), userId]);
    return { status: 200, data: { ok: true, radar_prefs: prefs } };
  }

  // 6. Chronomètre persistant & Sessions de lecture
  if (action === "save_timer") {
    const { book_id, is_running, start_time, accumulated_seconds, is_focused } = body;
    const msOrNull = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    if (book_id && !(await userOwnsBook(connStr, Number(book_id), userId))) return BOOK_NOT_FOUND;
    await neonQuery(
      connStr,
      `INSERT INTO active_timer (id, user_id, book_id, is_running, start_time, accumulated_seconds, is_focused, session_started_ms, last_end_ms, updated_at)
       VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, NOW())
       ON CONFLICT (id) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         book_id = EXCLUDED.book_id,
         is_running = EXCLUDED.is_running,
         start_time = EXCLUDED.start_time,
         accumulated_seconds = EXCLUDED.accumulated_seconds,
         is_focused = EXCLUDED.is_focused,
         session_started_ms = EXCLUDED.session_started_ms,
         last_end_ms = EXCLUDED.last_end_ms,
         updated_at = NOW()`,
      [userId, book_id || null, Boolean(is_running), start_time || null, Number(accumulated_seconds || 0), is_focused !== false,
        msOrNull(body.session_started_ms), msOrNull(body.last_end_ms)]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "clear_timer") {
    await neonQuery(
      connStr,
      `UPDATE active_timer SET is_running = FALSE, start_time = NULL, accumulated_seconds = 0, book_id = NULL, session_started_ms = NULL, last_end_ms = NULL, updated_at = NOW() WHERE id = $1 OR user_id = $1`,
      [userId]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "add_session") {
    const bookId = Number(body.book_id);
    if (!(await userOwnsBook(connStr, bookId, userId))) return BOOK_NOT_FOUND;
    if (await overLimit(connStr, "reading_sessions", userId)) return limitReached("reading_sessions");
    const startPage = clampInt(body.start_page, 0, 1000000, 0);
    const endPage = clampInt(body.end_page === undefined || body.end_page === null || body.end_page === "" ? startPage : body.end_page, 0, 1000000, startPage);
    // « Marque-page » : une lecture déclarée sans durée (0) compte comme jour lu, jamais dans les vitesses ni les durées
    const durationMin = sessionDuration(body.duration_minutes, 1);
    const pagesRead = Math.max(endPage - startPage, 0);
    const pagesPerHour = durationMin > 0 ? (pagesRead / durationMin) * 60.0 : 0.0;
    // Heure réelle de DÉBUT de la session (envoyée par l'appareil), bornée à l'année écoulée
    const nowMs = Date.now();
    const requestedStart = new Date(body.started_at || body.date || nowMs - durationMin * 60000).getTime();
    const startMs = isNaN(requestedStart)
      ? nowMs - durationMin * 60000
      : Math.min(nowMs, Math.max(nowMs - 366 * 86400000, requestedStart));
    const startIso = new Date(startMs).toISOString();
    // Fin réelle (dernière pause) si l'appareil l'envoie ; jamais avant « début + durée », jamais dans le futur
    const requestedEnd = new Date(body.ended_at || 0).getTime();
    const minEndMs = startMs + durationMin * 60000;
    const endMs = durationMin === 0 || isNaN(requestedEnd) || !body.ended_at ? minEndMs : Math.max(minEndMs, Math.min(nowMs, requestedEnd));
    const endIso = new Date(endMs).toISOString();
    const clientUuid = body.client_uuid ? String(body.client_uuid).slice(0, 64) : null;
    const { isWeekend, localDateStr } = computeLocalDayInfo(startIso, body.tz_offset_min);
    const isFocused = body.is_focused !== false;
    const audioEndMin = body.audio_end_minutes !== undefined && body.audio_end_minutes !== null
      ? Math.max(0, Math.round(Number(body.audio_end_minutes)))
      : null;

    await neonQuery(
      connStr,
      `INSERT INTO reading_sessions
       (user_id, book_id, start_time, end_time, duration_minutes, start_page, end_page, pages_read, pages_per_hour, is_weekend, is_focused, client_uuid, volume_key, time_unknown)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (user_id, client_uuid) WHERE client_uuid IS NOT NULL DO NOTHING`,
      [userId, bookId, startIso, endIso, durationMin, startPage, endPage, pagesRead, pagesPerHour, isWeekend, isFocused, clientUuid,
        body.volume_key ? String(body.volume_key).slice(0, 80) : null, body.time_unknown === true]
    );

    if (audioEndMin !== null) {
      await neonQuery(
        connStr,
        `UPDATE books
         SET current_page = GREATEST(COALESCE(current_page, 0), $2),
             audio_current_minutes = GREATEST(COALESCE(audio_current_minutes, 0), $4),
             started_at = COALESCE(started_at, $5::date),
             status = CASE WHEN status IN ('Bibliothèque', 'Wishlist', 'À acheter') THEN 'En cours' ELSE status END
         WHERE id = $1 AND user_id = $3`,
        [bookId, endPage, userId, audioEndMin, localDateStr]
      );
    } else {
      await neonQuery(
        connStr,
        `UPDATE books
         SET current_page = GREATEST(COALESCE(current_page, 0), $2),
             started_at = COALESCE(started_at, $4::date),
             status = CASE WHEN status IN ('Bibliothèque', 'Wishlist', 'À acheter') THEN 'En cours' ELSE status END
         WHERE id = $1 AND user_id = $3`,
        [bookId, endPage, userId, localDateStr]
      );
    }

    // Session issue du chrono : on remet le chrono serveur à zéro (pas pour une session manuelle ou rejouée)
    if (body.from_timer === true) {
      await neonQuery(
        connStr,
        `UPDATE active_timer SET is_running = FALSE, start_time = NULL, accumulated_seconds = 0, book_id = NULL, session_started_ms = NULL, last_end_ms = NULL, updated_at = NOW() WHERE id = $1 OR user_id = $1`,
        [userId]
      );
    }

    return { status: 200, data: { ok: true } };
  }

  if (action === "delete_session") {
    if (body.client_uuid) {
      await neonQuery(connStr, "DELETE FROM reading_sessions WHERE client_uuid = $1 AND user_id = $2", [String(body.client_uuid), userId]);
    } else {
      const sid = pgId(body.session_id);
      if (sid) await neonQuery(connStr, "DELETE FROM reading_sessions WHERE id = $1 AND user_id = $2", [sid, userId]);
    }
    return { status: 200, data: { ok: true } };
  }

  // Correction d'une session (mauvaise page de fin, durée, date…) : vitesse et horaires recalculés
  if (action === "update_session") {
    const where = body.client_uuid ? "client_uuid = $1" : "id = $1";
    const key = body.client_uuid ? String(body.client_uuid) : pgId(body.session_id);
    if (key === null) return { status: 404, data: { ok: false, error: "Session introuvable." } };
    const rows = await neonQuery(connStr, `SELECT * FROM reading_sessions WHERE ${where} AND user_id = $2 LIMIT 1`, [key, userId]);
    if (!rows.length) return { status: 404, data: { ok: false, error: "Session introuvable." } };
    const cur = rows[0];
    const num = (v, fallback) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? fallback : Number(v));
    const startPage = clampInt(num(body.start_page, Number(cur.start_page || 0)), 0, 1000000, 0);
    const endPage = Math.max(startPage, clampInt(num(body.end_page, Number(cur.end_page || 0)), 0, 1000000, startPage));
    const durationMin = body.duration_minutes === undefined || body.duration_minutes === null || body.duration_minutes === ""
      ? sessionDuration(cur.duration_minutes === null || cur.duration_minutes === undefined ? 1 : cur.duration_minutes, 1)
      : sessionDuration(body.duration_minutes, Number(cur.duration_minutes || 1));
    const nowMs = Date.now();
    const curStartMs = new Date(pgTimestampIso(cur.start_time)).getTime();
    const reqStart = body.started_at ? new Date(body.started_at).getTime() : curStartMs;
    const startMs = isNaN(reqStart) ? curStartMs : Math.min(nowMs, Math.max(nowMs - 366 * 86400000, reqStart));
    // Si seuls les pages ou le mode changent, l'amplitude réelle (début → dernière pause) est conservée
    const oldSpan = new Date(pgTimestampIso(cur.end_time)).getTime() - curStartMs;
    const keepSpan = !body.started_at && body.duration_minutes === undefined && Number.isFinite(oldSpan);
    const endMs = startMs + Math.max(durationMin * 60000, keepSpan ? oldSpan : 0);
    const pagesRead = endPage - startPage;
    const startIso = new Date(startMs).toISOString();
    const { isWeekend } = computeLocalDayInfo(startIso, body.tz_offset_min);
    const isFocused = body.is_focused === undefined ? pgBool(cur.is_focused, true) : body.is_focused !== false;
    // Heure inconnue : conservée, sauf si l'appareil précise désormais l'heure
    const timeUnknown = body.time_unknown === undefined ? pgBool(cur.time_unknown, false) : body.time_unknown === true;
    await neonQuery(
      connStr,
      `UPDATE reading_sessions SET start_time = $1, end_time = $2, duration_minutes = $3, start_page = $4, end_page = $5,
         pages_read = $6, pages_per_hour = $7, is_weekend = $8, is_focused = $9, time_unknown = $10
       WHERE id = $11 AND user_id = $12`,
      [startIso, new Date(endMs).toISOString(), durationMin, startPage, endPage,
        pagesRead, durationMin > 0 ? (pagesRead / durationMin) * 60 : 0, isWeekend, isFocused, timeUnknown, Number(cur.id), userId]
    );
    return { status: 200, data: { ok: true } };
  }

  // 7. Notes & Citations
  if (action === "update_note") {
    const where = body.client_uuid ? "client_uuid = $1" : "id = $1";
    const key = body.client_uuid ? String(body.client_uuid) : pgId(body.note_id);
    if (key === null) return { status: 404, data: { ok: false, error: "Note introuvable." } };
    const rows = await neonQuery(connStr, `SELECT * FROM book_notes WHERE ${where} AND user_id = $2 LIMIT 1`, [key, userId]);
    if (!rows.length) return { status: 404, data: { ok: false, error: "Note introuvable." } };
    const cur = rows[0];
    const content = body.content === undefined ? cur.content : String(body.content || "").trim().slice(0, 5000);
    if (!content) return { status: 400, data: { ok: false, error: "La note est vide." } };
    const intOrNull = (v, fallback) => (v === undefined ? fallback : (v === null || v === "" || !(Number(v) > 0) ? null : Math.round(Number(v))));
    const noteType = ["Citation", "Commentaire", "Personnage", "Théorie"].includes(body.note_type) ? body.note_type : cur.note_type;
    await neonQuery(
      connStr,
      "UPDATE book_notes SET content = $1, note_type = $2, page_number = $3, chapter_number = $4 WHERE id = $5 AND user_id = $6",
      [content, noteType, intOrNull(body.page_number, cur.page_number), intOrNull(body.chapter_number, cur.chapter_number), Number(cur.id), userId]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "add_note") {
    if (!(await userOwnsBook(connStr, Number(body.book_id), userId))) return BOOK_NOT_FOUND;
    if (await overLimit(connStr, "book_notes", userId)) return limitReached("book_notes");
    const content = String(body.content || "").trim().slice(0, 5000);
    if (!content) return { status: 400, data: { ok: false, error: "La note est vide." } };
    await neonQuery(
      connStr,
      `INSERT INTO book_notes (user_id, book_id, created_at, page_number, chapter_number, note_type, content, client_uuid)
       VALUES ($1, $2, NOW(), $3, $4, $5, $6, $7)
       ON CONFLICT (user_id, client_uuid) WHERE client_uuid IS NOT NULL DO NOTHING`,
      [
        userId,
        Number(body.book_id),
        body.page_number ? Number(body.page_number) : null,
        body.chapter_number ? Number(body.chapter_number) : null,
        ["Citation", "Commentaire", "Personnage", "Théorie"].includes(body.note_type) ? body.note_type : "Citation",
        content,
        body.client_uuid ? String(body.client_uuid).slice(0, 64) : null
      ]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "delete_note") {
    if (body.client_uuid) {
      await neonQuery(connStr, "DELETE FROM book_notes WHERE client_uuid = $1 AND user_id = $2", [String(body.client_uuid), userId]);
    } else {
      const nid = pgId(body.note_id);
      if (nid) await neonQuery(connStr, "DELETE FROM book_notes WHERE id = $1 AND user_id = $2", [nid, userId]);
    }
    return { status: 200, data: { ok: true } };
  }

  // 8. CRUD Livres & Import CSV par lots (multi-rows)
  if (action === "import_books_batch") {
    const rawList = Array.isArray(body.books) ? body.books.slice(0, 500) : [];
    if (rawList.length === 0) {
      return { status: 400, data: { ok: false, error: "Aucun livre à importer." } };
    }

    const existingRows = await neonQuery(connStr, "SELECT isbn, title, author FROM books WHERE user_id = $1", [userId]);
    const existingIsbns = new Set();
    const existingKeys = new Set();
    for (const ex of existingRows) {
      const cIsbn = String(ex.isbn || "").replace(/[^0-9Xx]/g, "").toUpperCase();
      if (cIsbn.length >= 10) existingIsbns.add(cIsbn);
      const k = `${normStr(ex.title || "")}|${authorLastNameToken(ex.author || "")}`;
      if (k.length > 2) existingKeys.add(k);
    }

    const { localDateStr } = computeLocalDayInfo(new Date().toISOString(), body.tz_offset_min);
    const validRows = [];
    let skippedCount = 0;

    for (const rawBook of rawList) {
      // Chaque livre importé est validé comme un ajout manuel (types, bornes, longueurs) ; un livre invalide est ignoré
      const checked = rawBook && typeof rawBook === "object" ? sanitizeBookFields(rawBook) : { ok: false };
      if (!checked.ok) {
        skippedCount++;
        continue;
      }
      const b = checked.data;
      const title = String(b.title || "").trim();
      if (!title) {
        skippedCount++;
        continue;
      }
      const author = String(b.author || "Auteur inconnu").trim() || "Auteur inconnu";
      const isbn = String(b.isbn || "").replace(/[^0-9Xx]/g, "").toUpperCase();
      const key = `${normStr(title)}|${authorLastNameToken(author)}`;

      if ((isbn.length >= 10 && existingIsbns.has(isbn)) || existingKeys.has(key)) {
        skippedCount++;
        continue;
      }

      const status = normalizeBookStatus(b.status);
      const pageCount = Math.max(1, Number(b.page_count || 300));
      const curPage = status === "Terminé" ? pageCount : Math.max(0, Number(b.current_page || 0));
      const finishedAt = b.finished_at && /^\d{4}-\d{2}-\d{2}$/.test(String(b.finished_at))
        ? String(b.finished_at)
        : null;
      const startedAt = status === "En cours" ? localDateStr : (finishedAt || null);
      const ratingGlobal = b.rating_global !== null && b.rating_global !== undefined && Number(b.rating_global) > 0
        ? Math.min(5, Math.max(0.25, Math.round(Number(b.rating_global) * 4) / 4))
        : null;
      const pubYear = b.publication_year && Number(b.publication_year) >= 1400 && Number(b.publication_year) <= 2100
        ? Number(b.publication_year)
        : null;
      const { seriesName, seriesVolume } = extractSeriesInfo(title);
      const cleanTitle = cleanTitleFromSeries(title) || title;

      validRows.push([
        userId,
        isbn.length >= 10 ? isbn : null,
        cleanTitle,
        b.series_name || seriesName || null,
        b.series_volume ? Number(b.series_volume) : seriesVolume,
        author,
        b.author_country || null,
        b.publisher ? String(b.publisher).trim() : null,
        pubYear,
        pageCount,
        b.format || "Broché",
        JSON.stringify(Array.isArray(b.genres) && b.genres.length > 0 ? b.genres : []),
        JSON.stringify(Array.isArray(b.tags) ? b.tags : []),
        JSON.stringify(Array.isArray(b.fantasy_subgenres) ? b.fantasy_subgenres : []),
        b.popularity_score && Number(b.popularity_score) > 0 ? Number(b.popularity_score) : null,
        b.cover_url || null,
        b.summary ? String(b.summary).trim().slice(0, 2200) : null,
        status,
        curPage,
        startedAt,
        finishedAt,
        ratingGlobal,
        b.final_review ? String(b.final_review).trim().slice(0, 4000) : null
      ]);

      if (isbn.length >= 10) existingIsbns.add(isbn);
      existingKeys.add(key);
    }

    // Plafond vérifié sur les livres réellement ajoutés (les doublons déjà présents ne comptent pas)
    if (await overLimit(connStr, "books", userId, validRows.length)) return limitReached("books");

    const importedIds = [];
    const chunkSize = 40;
    for (let i = 0; i < validRows.length; i += chunkSize) {
      const chunk = validRows.slice(i, i + chunkSize);
      const placeholders = [];
      const flatParams = [];
      let pIdx = 1;
      for (const rowVals of chunk) {
        const rowPh = rowVals.map(() => `$${pIdx++}`);
        placeholders.push(`(${rowPh.join(",")})`);
        flatParams.push(...rowVals);
      }
      const inserted = await neonQuery(
        connStr,
        `INSERT INTO books
         (user_id, isbn, title, series_name, series_volume, author, author_country, publisher, publication_year,
          page_count, format, genres, tags, fantasy_subgenre, popularity_score, cover_url, summary,
          status, current_page, started_at, finished_at, rating_global, final_review)
         VALUES ${placeholders.join(",")}
         RETURNING id`,
        flatParams
      );
      for (const r of inserted) {
        if (r && r.id) importedIds.push(Number(r.id));
      }
    }

    return {
      status: 200,
      data: {
        ok: true,
        imported_count: importedIds.length,
        skipped_count: skippedCount,
        // Livres « Terminé » sans date de fin : comptés dans la bibliothèque mais absents des bilans datés
        finished_without_date: validRows.filter((r) => r[17] === "Terminé" && !r[20]).length,
        imported_ids: importedIds
      }
    };
  }

  if (action === "add_book") {
    const checked = sanitizeBookFields(body);
    if (!checked.ok) return { status: 400, data: { ok: false, error: checked.error } };
    Object.assign(body, checked.data);
    if (await overLimit(connStr, "books", userId)) return limitReached("books");
    // Renvoi d'un ajout fait hors-ligne (même client_uuid) : on renvoie le livre déjà créé, sans doublon
    const clientUuid = body.client_uuid ? String(body.client_uuid).slice(0, 64) : null;
    if (clientUuid) {
      const existing = await neonQuery(connStr, "SELECT id FROM books WHERE user_id = $1 AND client_uuid = $2 LIMIT 1", [userId, clientUuid]);
      if (existing.length) return { status: 200, data: { ok: true, id: Number(existing[0].id), replayed: true } };
    }
    const status = normalizeBookStatus(body.status);
    const { localDateStr } = computeLocalDayInfo(new Date().toISOString(), body.tz_offset_min);
    const genresJson = JSON.stringify(Array.isArray(body.genres) ? body.genres : parseJsonArray(body.genres || ""));
    const tagsJson = JSON.stringify(Array.isArray(body.tags) ? body.tags : parseJsonArray(body.tags || ""));
    const subgJson = JSON.stringify(Array.isArray(body.fantasy_subgenres) ? body.fantasy_subgenres : parseJsonArray(body.fantasy_subgenre || ""));
    const rows = await neonQuery(
      connStr,
      `INSERT INTO books
       (user_id, isbn, title, series_name, series_volume, author, author_country, publisher, publication_year,
        page_count, chapter_count, price, format, genres, tags, fantasy_subgenre, popularity_score, cover_url, summary,
        status, pal_month, pal_year, current_page, started_at, audio_duration_minutes, audio_current_minutes,
        magazine_frequency, magazine_last_release_date, magazine_ref_number, popularity_count, popularity_source, client_uuid)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32)
       ON CONFLICT (user_id, client_uuid) WHERE client_uuid IS NOT NULL DO NOTHING
       RETURNING id`,
      [
        userId,
        body.isbn || null,
        body.title || "Sans titre",
        body.series_name || null,
        body.series_volume ? Number(body.series_volume) : null,
        body.author || "Auteur inconnu",
        body.author_country || null,
        body.publisher || null,
        body.publication_year ? Number(body.publication_year) : null,
        Math.max(Number(body.page_count || 1), 1),
        body.chapter_count ? Number(body.chapter_count) : null,
        body.price ? Number(body.price) : null,
        body.format || "Broché",
        genresJson,
        tagsJson,
        subgJson,
        body.popularity_score ? Number(body.popularity_score) : null,
        body.cover_url || null,
        body.summary ? String(body.summary).trim().slice(0, 2200) : null,
        status,
        body.pal_month || null,
        body.pal_year ? Number(body.pal_year) : null,
        Number(body.current_page || 0),
        status === "En cours" ? (body.started_at || localDateStr) : (body.started_at || null),
        body.audio_duration_minutes ? Math.max(1, Math.round(Number(body.audio_duration_minutes))) : null,
        Number(body.audio_current_minutes || 0),
        body.magazine_frequency || null,
        body.magazine_last_release_date || null,
        body.magazine_ref_number ? Number(body.magazine_ref_number) : null,
        body.popularity_count && Number(body.popularity_count) > 0 ? Math.round(Number(body.popularity_count)) : null,
        body.popularity_source ? String(body.popularity_source).slice(0, 60) : null,
        clientUuid
      ]
    );
    // Même rejeu arrivé en même temps (deux onglets) : la base n'a gardé qu'un livre, on renvoie celui-là
    if (!rows[0] && clientUuid) {
      const winner = await neonQuery(connStr, "SELECT id FROM books WHERE user_id = $1 AND client_uuid = $2 LIMIT 1", [userId, clientUuid]);
      if (winner.length) return { status: 200, data: { ok: true, id: Number(winner[0].id), replayed: true } };
    }
    const newId = rows[0] ? Number(rows[0].id) : null;
    if (newId && Array.isArray(body.magazine_issues) && body.magazine_issues.length > 0) {
      await saveBookVolumes(connStr, userId, newId, body.magazine_issues);
    }
    return { status: 200, data: { ok: true, id: newId } };
  }

  if (action === "update_book") {
    const bookId = Number(body.book_id);
    const checked = sanitizeBookFields(body.data || {});
    if (!checked.ok) return { status: 400, data: { ok: false, error: checked.error } };
    const data = checked.data;
    const sets = [];
    const vals = [];
    let idx = 1;

    const allowed = [
      "isbn", "title", "author", "author_country", "publisher", "publication_year",
      "series_name", "series_volume", "page_count", "chapter_count", "current_page",
      "audio_duration_minutes", "audio_current_minutes",
      "status", "pal_month", "pal_year", "format", "price", "popularity_score", "popularity_count", "popularity_source", "cover_url", "summary",
      "started_at", "finished_at", "target_finish_date", "rating_global", "rating_pacing", "rating_chars",
      "rating_world", "rating_writing", "rating_plot", "final_review",
      "read_history", "loaned_to", "loaned_at",
      "magazine_frequency", "magazine_last_release_date", "magazine_ref_number",
      "volumes_published", "volumes_published_manual", "volumes_checked_at", "wish_priority",
      "genres", "tags", "fantasy_subgenre"
    ];

    for (const key of allowed) {
      if (key in data) {
        sets.push(`${key} = $${idx++}`);
        let v = data[key];
        if (key === "status" && v) {
          v = normalizeBookStatus(v);
        } else if (["fantasy_subgenre", "genres", "tags"].includes(key)) {
          v = JSON.stringify(Array.isArray(v) ? v : parseJsonArray(v || ""));
        } else if (key === "read_history") {
          v = Array.isArray(v) ? JSON.stringify(v) : (v || null);
        }
        if (v === "") v = null;
        vals.push(v);
      }
    }

    if (!(await userOwnsBook(connStr, bookId, userId))) return BOOK_NOT_FOUND;
    if (sets.length > 0) {
      vals.push(bookId);
      vals.push(userId);
      await neonQuery(connStr, `UPDATE books SET ${sets.join(", ")} WHERE id = $${idx} AND user_id = $${idx + 1}`, vals);
    }
    // Tomes / numéros : stockés ligne à ligne dans book_volumes
    if (Array.isArray(data.magazine_issues)) {
      await saveBookVolumes(connStr, userId, bookId, data.magazine_issues);
    }
    return { status: 200, data: { ok: true } };
  }

  if (action === "fetch_book_summary") {
    const bookId = Number(body.book_id);
    if (!bookId) return { status: 400, data: { ok: false, error: "Identifiant du livre manquant." } };
    const rows = await neonQuery(
      connStr,
      "SELECT id, isbn, title, author, format FROM books WHERE id = $1 AND user_id = $2 LIMIT 1",
      [bookId, userId]
    );
    if (!rows[0]) return BOOK_NOT_FOUND;
    const row = rows[0];
    if (row.format === "Magazine / Revue") {
      return { status: 200, data: { ok: true, summary: "", source: "" } };
    }
    // Résumé éditeur récupéré à la demande et renvoyé avec sa source : jamais stocké côté serveur.
    const { summary, source } = await fetchFrenchSummaryForBook(
      { isbn: row.isbn || "", title: row.title || "", author: row.author || "" },
      (env && env.GOOGLE_BOOKS_API_KEY) || ""
    );
    return { status: 200, data: { ok: true, summary: summary || "", source: summary ? source : "" } };
  }

  // Restauration d'une sauvegarde JSON exportée depuis « Mon compte » (bibliothèque vide uniquement)
  if (action === "restore_backup") {
    const existing = await neonQuery(connStr, "SELECT COUNT(*) AS n FROM books WHERE user_id = $1", [userId]);
    if (Number(existing[0].n) > 0) {
      return { status: 409, data: { ok: false, error: "La restauration n'est possible que dans une bibliothèque vide." } };
    }
    const backup = body.backup && typeof body.backup === "object" ? body.backup : {};
    // Chaque livre de la sauvegarde passe par la même validation qu'un ajout (types, bornes, URL http(s), listes bornées)
    const books = [];
    let skippedBooks = 0;
    for (const raw of Array.isArray(backup.books) ? backup.books.slice(0, LIMITS.books) : []) {
      const checked = raw && typeof raw === "object" ? sanitizeBookFields(raw) : { ok: false };
      if (checked.ok) books.push({ ...raw, ...checked.data });
      else skippedBooks++;
    }
    const sessions = Array.isArray(backup.sessions) ? backup.sessions.slice(0, LIMITS.reading_sessions) : [];
    const notes = Array.isArray(backup.notes) ? backup.notes.slice(0, LIMITS.book_notes) : [];
    if (backup.app !== "StaTome" || books.length === 0) {
      return { status: 400, data: { ok: false, error: "Fichier de sauvegarde StaTome invalide ou vide." } };
    }

    const num = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));
    const date = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || "")) ? String(v).slice(0, 10) : null);
    const text = (v, max = 4000) => (v === null || v === undefined || v === "" ? null : String(v).slice(0, max));
    const cols = [
      "user_id", "isbn", "title", "series_name", "series_volume", "author", "author_country", "publisher", "publication_year",
      "page_count", "chapter_count", "price", "format", "genres", "tags", "fantasy_subgenre", "popularity_score", "cover_url",
      "summary", "status", "pal_month", "pal_year", "current_page", "started_at", "finished_at", "target_finish_date",
      "rating_global", "rating_pacing", "rating_chars", "rating_world", "rating_writing", "rating_plot", "final_review",
      "read_history", "loaned_to", "loaned_at", "audio_duration_minutes", "audio_current_minutes",
      "magazine_frequency", "magazine_last_release_date", "magazine_ref_number", "popularity_count", "popularity_source",
      "volumes_published", "volumes_published_manual", "volumes_checked_at", "wish_priority"
    ];
    const toRow = (b) => [
      userId, text(b.isbn, 20), text(b.title, 500) || "Sans titre", text(b.series_name, 300), num(b.series_volume),
      text(b.author, 300) || "Auteur inconnu", text(b.author_country, 80), text(b.publisher, 200), num(b.publication_year),
      Math.max(1, num(b.page_count) || 1), num(b.chapter_count), num(b.price), text(b.format, 60) || "Broché",
      JSON.stringify(Array.isArray(b.genres) ? b.genres : []), JSON.stringify(Array.isArray(b.tags) ? b.tags : []),
      JSON.stringify(Array.isArray(b.fantasy_subgenres) ? b.fantasy_subgenres : parseJsonArray(b.fantasy_subgenre || "")),
      num(b.popularity_score), text(b.cover_url, 1000), text(b.summary, 2200), normalizeBookStatus(b.status),
      text(b.pal_month, 20), num(b.pal_year), Math.max(0, num(b.current_page) || 0), date(b.started_at), date(b.finished_at),
      date(b.target_finish_date), num(b.rating_global), num(b.rating_pacing), num(b.rating_chars), num(b.rating_world),
      num(b.rating_writing), num(b.rating_plot), text(b.final_review),
      Array.isArray(b.read_history) && b.read_history.length ? JSON.stringify(b.read_history) : null,
      text(b.loaned_to, 200), date(b.loaned_at), num(b.audio_duration_minutes), num(b.audio_current_minutes) || 0,
      text(b.magazine_frequency, 30), text(b.magazine_last_release_date, 10), num(b.magazine_ref_number),
      num(b.popularity_count), text(b.popularity_source, 60),
      num(b.volumes_published), num(b.volumes_published_manual), date(b.volumes_checked_at),
      [1, 3].includes(num(b.wish_priority)) ? num(b.wish_priority) : null
    ];

    // 1. Livres (par lots), en mémorisant la correspondance ancien id → nouvel id
    const idMap = {};
    for (let i = 0; i < books.length; i += 25) {
      const chunk = books.slice(i, i + 25);
      const params = [];
      const values = chunk.map((b) => {
        const row = toRow(b);
        const ph = row.map((v) => { params.push(v); return `$${params.length}`; });
        return `(${ph.join(",")})`;
      });
      const inserted = await neonQuery(connStr, `INSERT INTO books (${cols.join(",")}) VALUES ${values.join(",")} RETURNING id`, params);
      chunk.forEach((b, k) => { if (inserted[k]) idMap[String(b.id)] = Number(inserted[k].id); });
    }
    // 2. Tomes / numéros
    for (const b of books) {
      const newId = idMap[String(b.id)];
      if (newId && Array.isArray(b.magazine_issues) && b.magazine_issues.length > 0) {
        await saveBookVolumes(connStr, userId, newId, b.magazine_issues);
      }
    }
    // 3. Sessions et notes (identifiants « restore-… » : un nouvel essai ne crée pas de doublon)
    let sessionCount = 0;
    for (let i = 0; i < sessions.length; i += 200) {
      const rows = sessions.slice(i, i + 200).filter((x) => idMap[String(x.book_id)] && !isNaN(new Date(x.start_time).getTime()));
      if (rows.length === 0) continue;
      const payload = rows.map((x) => {
        const start = new Date(x.start_time);
        const dur = sessionDuration(x.duration_minutes, 0.5);
        const day = computeLocalDayInfo(start.toISOString(), body.tz_offset_min);
        return {
          book_id: idMap[String(x.book_id)], start_time: start.toISOString(),
          end_time: new Date(start.getTime() + dur * 60000).toISOString(), duration_minutes: dur,
          start_page: num(x.start_page) || 0, end_page: num(x.end_page) || 0, pages_read: num(x.pages_read) || 0,
          pages_per_hour: dur > 0 ? num(x.pages_per_hour) || 0 : 0, is_weekend: day.isWeekend, is_focused: x.is_focused !== false,
          client_uuid: `restore-${x.client_uuid || x.id}`, volume_key: text(x.volume_key, 80), time_unknown: x.time_unknown === true
        };
      });
      const res = await neonQuery(
        connStr,
        `INSERT INTO reading_sessions (user_id, book_id, start_time, end_time, duration_minutes, start_page, end_page,
                                       pages_read, pages_per_hour, is_weekend, is_focused, client_uuid, volume_key, time_unknown)
         SELECT $1, x.book_id, x.start_time, x.end_time, x.duration_minutes, x.start_page, x.end_page, x.pages_read,
                x.pages_per_hour, x.is_weekend, x.is_focused, x.client_uuid, x.volume_key, COALESCE(x.time_unknown, FALSE)
         FROM jsonb_to_recordset($2::jsonb) AS x(book_id int, start_time timestamptz, end_time timestamptz,
              duration_minutes real, start_page int, end_page int, pages_read int, pages_per_hour real,
              is_weekend boolean, is_focused boolean, client_uuid text, volume_key text, time_unknown boolean)
         ON CONFLICT (user_id, client_uuid) WHERE client_uuid IS NOT NULL DO NOTHING
         RETURNING id`,
        [userId, JSON.stringify(payload)]
      );
      sessionCount += res.length;
    }
    let noteCount = 0;
    for (let i = 0; i < notes.length; i += 200) {
      const rows = notes.slice(i, i + 200).filter((n) => idMap[String(n.book_id)] && String(n.content || "").trim());
      if (rows.length === 0) continue;
      const payload = rows.map((n) => ({
        book_id: idMap[String(n.book_id)],
        created_at: isNaN(new Date(n.created_at).getTime()) ? new Date().toISOString() : new Date(n.created_at).toISOString(),
        page_number: num(n.page_number), chapter_number: num(n.chapter_number),
        note_type: text(n.note_type, 30) || "Citation", content: text(n.content, 5000),
        client_uuid: `restore-${n.client_uuid || n.id}`
      }));
      const res = await neonQuery(
        connStr,
        `INSERT INTO book_notes (user_id, book_id, created_at, page_number, chapter_number, note_type, content, client_uuid)
         SELECT $1, x.book_id, x.created_at, x.page_number, x.chapter_number, x.note_type, x.content, x.client_uuid
         FROM jsonb_to_recordset($2::jsonb) AS x(book_id int, created_at timestamptz, page_number int, chapter_number int,
              note_type text, content text, client_uuid text)
         ON CONFLICT (user_id, client_uuid) WHERE client_uuid IS NOT NULL DO NOTHING
         RETURNING id`,
        [userId, JSON.stringify(payload)]
      );
      noteCount += res.length;
    }
    // 4. Objectifs et préférences
    if (backup.goals && typeof backup.goals === "object") {
      await neonQuery(
        connStr,
        "UPDATE users SET annual_books_goal = $1, daily_minutes_goal = $2, goals_config = $3 WHERE id = $4",
        [Math.max(1, Math.min(500, num(backup.goals.annual_books) || 24)), Math.max(5, Math.min(600, num(backup.goals.daily_minutes) || 30)),
          sanitizeJsonObject(backup.goals.config) ? JSON.stringify(backup.goals.config) : null, userId]
      );
    }
    return {
      status: 200,
      data: { ok: true, books: Object.keys(idMap).length, sessions: sessionCount, notes: noteCount, skipped_books: skippedBooks }
    };
  }

  if (action === "delete_book") {
    const bookId = Number(body.book_id);
    if (!bookId) return { status: 400, data: { ok: false, error: "Identifiant du livre manquant." } };
    if (!(await userOwnsBook(connStr, bookId, userId))) return BOOK_NOT_FOUND;
    // Suppression atomique du livre et de tout ce qui s'y rattache
    await neonTransaction(connStr, [
      { query: "DELETE FROM reading_sessions WHERE book_id = $1 AND user_id = $2", params: [bookId, userId] },
      { query: "DELETE FROM book_notes WHERE book_id = $1 AND user_id = $2", params: [bookId, userId] },
      {
        query: "UPDATE active_timer SET is_running = FALSE, start_time = NULL, accumulated_seconds = 0, book_id = NULL, session_started_ms = NULL, last_end_ms = NULL, updated_at = NOW() WHERE book_id = $1 AND user_id = $2",
        params: [bookId, userId]
      },
      { query: "DELETE FROM books WHERE id = $1 AND user_id = $2", params: [bookId, userId] }
    ]);
    return { status: 200, data: { ok: true } };
  }

  return { status: 400, data: { ok: false, error: "Action inconnue." } };
}

export default { handleApiRequest };
