/**
 * StaTome API — Routeur principal Cloudflare Workers
 * Orchestre l'authentification (`auth.js`), l'enrichissement (`enrichment.js`) et le CRUD bibliothèque (`db.js`).
 */
import "../public/shared/taxonomy.js";
import { neonQuery, neonTransaction, parseJsonArray, pgBool, ensureSchema, normalizeBook, normalizeSession, normalizeNote } from "./db.js";
import {
  ConfigError,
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
  fetchFrenchSummaryForBook,
  fetchReleasesRadar,
  searchRadarAuthors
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
  if (!bookId) return false;
  const rows = await neonQuery(connStr, "SELECT 1 AS ok FROM books WHERE id = $1 AND user_id = $2 LIMIT 1", [bookId, userId]);
  return rows.length > 0;
}

const BOOK_NOT_FOUND = { status: 404, data: { ok: false, error: "Livre introuvable." } };

/**
 * Point d'entrée de l'API : toutes les erreurs inattendues sont journalisées côté serveur
 * et renvoyées au client sous forme d'un message générique (jamais de détail SQL).
 */
export async function handleApiRequest(req) {
  try {
    return await routeApiRequest(req);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[config]", err.message);
      return { status: 500, data: { ok: false, error: "Le serveur est mal configuré. Réessayez plus tard." } };
    }
    console.error("[api]", (req && req.query && req.query.action) || (req && req.body && req.body.action), err);
    return { status: 500, data: { ok: false, error: "Erreur serveur inattendue. Réessayez dans un instant." } };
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
    return { status: 401, data: { ok: false, auth_required: true, error: "Session expirée, veuillez vous reconnecter." } };
  }
  const user = auth.user;
  const userId = user.uid;

  // 3. Gestion du compte & administration
  const accountResp = await handleAccountOrAdminAction({ action, connStr, body, user, env });
  if (accountResp) return accountResp;

  // 4. Autocomplétion & Enrichissement externe (avec cache partagé Neon)
  if (action === "quick_autocomplete") {
    const q = String(query.q || body.q || "").trim();
    const fmtHint = String(query.format || body.format || "").trim();
    const suggestions = await fetchQuickAutocomplete(q, fmtHint);
    return { status: 200, data: { ok: true, suggestions } };
  }

  if (action === "search_external" || action === "enrich_book") {
    const q = String(query.q || body.q || "").trim();
    const cacheKey = q.toLowerCase().replace(/\s+/g, " ").slice(0, 110);
    if (cacheKey) {
      const cached = await neonQuery(connStr, "SELECT payload FROM catalog_cache WHERE query_key = $1", [cacheKey]).catch(() => []);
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
    const skipAi = Boolean(body.skip_ai || query.skip_ai === "1" || query.skip_ai === "true");
    const aiBinding = skipAi ? null : ((env && env.AI) || null);
    const appleHint = (body && body.apple_hint && typeof body.apple_hint === "object") ? body.apple_hint : null;
    const { best, results } = await enrichBookMetadata(q, googleBooksApiKey, aiBinding, appleHint);
    if (cacheKey && best && best.title && !skipAi) {
      const writePromise = neonQuery(
        connStr,
        `INSERT INTO catalog_cache (query_key, payload, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (query_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        [cacheKey, JSON.stringify({ best, results })]
      ).catch(() => {});
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(writePromise);
      } else {
        await writePromise;
      }
    }
    return { status: 200, data: { ok: true, best, results } };
  }

  if (action === "saga_volumes") {
    const sName = String(query.series_name || body.series_name || "").trim();
    const sAuth = String(query.author || body.author || "").trim();
    if (!sName) return { status: 200, data: { ok: true, volumes: [] } };
    const cacheKey = `saga2:${normStr(sName)}:${authorLastNameToken(sAuth)}`.slice(0, 110);
    const cached = await neonQuery(connStr, "SELECT payload FROM catalog_cache WHERE query_key = $1", [cacheKey]).catch(() => []);
    if (cached && cached.length > 0 && cached[0].payload) {
      try {
        const parsed = JSON.parse(cached[0].payload);
        if (Array.isArray(parsed.volumes) && parsed.volumes.length > 0) {
          return { status: 200, data: { ok: true, volumes: parsed.volumes, cached: true } };
        }
      } catch {}
    }
    const volumes = await fetchSagaVolumes(sName, sAuth);
    if (volumes.length > 0) {
      await neonQuery(
        connStr,
        `INSERT INTO catalog_cache (query_key, payload, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (query_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        [cacheKey, JSON.stringify({ volumes })]
      ).catch(() => {});
    }
    return { status: 200, data: { ok: true, volumes } };
  }

  // 5. Synchronisation initiale & Objectifs
  if (action === "bootstrap") {
    const [rawBooks, rawSessions, rawNotes, rawTimer, rawUser] = await Promise.all([
      neonQuery(connStr, "SELECT * FROM books WHERE user_id = $1 ORDER BY id DESC", [userId]),
      neonQuery(connStr, "SELECT * FROM reading_sessions WHERE user_id = $1 ORDER BY start_time DESC", [userId]),
      neonQuery(connStr, "SELECT * FROM book_notes WHERE user_id = $1 ORDER BY page_number ASC NULLS LAST, created_at DESC", [userId]),
      neonQuery(connStr, "SELECT * FROM active_timer WHERE id = $1 OR user_id = $1 ORDER BY updated_at DESC LIMIT 1", [userId]).catch(() => []),
      neonQuery(connStr, "SELECT annual_books_goal, daily_minutes_goal, goals_config, radar_prefs FROM users WHERE id = $1 LIMIT 1", [userId]).catch(() => [])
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
      config: goalsConfig
    };

    const books = rawBooks.map(normalizeBook);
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
          is_focused: pgBool(t.is_focused, true)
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
    const configJson = body.config ? JSON.stringify(body.config) : null;
    await neonQuery(
      connStr,
      "UPDATE users SET annual_books_goal = $1, daily_minutes_goal = $2, goals_config = COALESCE($3, goals_config) WHERE id = $4",
      [annualBooks, dailyMinutes, configJson, userId]
    );
    return { status: 200, data: { ok: true, goals: { annual_books: annualBooks, daily_minutes: dailyMinutes, config: body.config || null } } };
  }

  if (action === "search_radar_authors") {
    const q = String(query.q || body.q || "").trim();
    const authors = await searchRadarAuthors(q);
    return { status: 200, data: { ok: true, authors } };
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

  if (action === "fetch_releases_radar") {
    const [rawBooks, rawUser] = await Promise.all([
      neonQuery(connStr, "SELECT title, author, series_name, series_volume, status, rating_global, format FROM books WHERE user_id = $1", [userId]),
      neonQuery(connStr, "SELECT radar_prefs FROM users WHERE id = $1 LIMIT 1", [userId]).catch(() => [])
    ]);
    let prefs = { followed_authors: [], muted_authors: [], hidden_keys: [] };
    const uRow = (rawUser && rawUser[0]) || {};
    if (uRow.radar_prefs) {
      try { prefs = { ...prefs, ...JSON.parse(uRow.radar_prefs) }; } catch {}
    }
    const { localDateStr } = computeLocalDayInfo(new Date().toISOString(), body.tz_offset_min);

    // Empreinte des livres notés/sagas/auteurs suivis : invalide immédiatement le cache dès qu'une note ou la biblio change !
    const fpRaw = JSON.stringify({
      f: prefs.followed_authors || [],
      m: prefs.muted_authors || [],
      b: rawBooks.map((b) => `${b.author || ""}|${b.series_name || ""}|${b.series_volume || ""}|${b.status || ""}|${b.rating_global || 0}`)
    });
    let fpHash = 5381;
    for (let i = 0; i < fpRaw.length; i++) {
      fpHash = ((fpHash << 5) + fpHash + fpRaw.charCodeAt(i)) >>> 0;
    }
    const cacheKey = `radar3:u${userId}:${localDateStr}:${fpHash.toString(36)}`;

    if (!body.force) {
      const cached = await neonQuery(
        connStr,
        "SELECT payload FROM catalog_cache WHERE query_key = $1 AND updated_at > NOW() - INTERVAL '6 hours' LIMIT 1",
        [cacheKey]
      ).catch(() => []);
      if (cached && cached[0] && cached[0].payload) {
        try {
          const parsed = JSON.parse(cached[0].payload);
          const hiddenSet = new Set(Array.isArray(prefs.hidden_keys) ? prefs.hidden_keys : []);
          parsed.upcoming = (parsed.upcoming || []).filter((x) => !hiddenSet.has(x.key));
          parsed.recent = (parsed.recent || []).filter((x) => !hiddenSet.has(x.key));
          if ((parsed.upcoming.length + parsed.recent.length) > 0) {
            return { status: 200, data: { ok: true, ...parsed, cached: true } };
          }
        } catch {}
      }
    }
    const radar = await fetchReleasesRadar(rawBooks, prefs, localDateStr);
    if ((radar.upcoming.length + radar.recent.length) > 0) {
      const writePromise = neonQuery(
        connStr,
        `INSERT INTO catalog_cache (query_key, payload, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (query_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        [cacheKey, JSON.stringify(radar)]
      ).catch(() => {});
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(writePromise);
      else await writePromise;
    }
    return { status: 200, data: { ok: true, ...radar } };
  }

  // 6. Chronomètre persistant & Sessions de lecture
  if (action === "save_timer") {
    const { book_id, is_running, start_time, accumulated_seconds, is_focused } = body;
    if (book_id && !(await userOwnsBook(connStr, Number(book_id), userId))) return BOOK_NOT_FOUND;
    await neonQuery(
      connStr,
      `INSERT INTO active_timer (id, user_id, book_id, is_running, start_time, accumulated_seconds, is_focused, updated_at)
       VALUES ($1, $1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (id) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         book_id = EXCLUDED.book_id,
         is_running = EXCLUDED.is_running,
         start_time = EXCLUDED.start_time,
         accumulated_seconds = EXCLUDED.accumulated_seconds,
         is_focused = EXCLUDED.is_focused,
         updated_at = NOW()`,
      [userId, book_id || null, Boolean(is_running), start_time || null, Number(accumulated_seconds || 0), is_focused !== false]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "clear_timer") {
    await neonQuery(
      connStr,
      `UPDATE active_timer SET is_running = FALSE, start_time = NULL, accumulated_seconds = 0, book_id = NULL, updated_at = NOW() WHERE id = $1 OR user_id = $1`,
      [userId]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "add_session") {
    const bookId = Number(body.book_id);
    if (!(await userOwnsBook(connStr, bookId, userId))) return BOOK_NOT_FOUND;
    const startPage = Number(body.start_page || 0);
    const endPage = Number(body.end_page || startPage);
    const durationMin = Math.max(Number(body.duration_minutes || 1), 0.5);
    const pagesRead = Math.max(endPage - startPage, 0);
    const pagesPerHour = durationMin > 0 ? (pagesRead / durationMin) * 60.0 : 0.0;
    // Heure réelle de DÉBUT de la session (envoyée par l'appareil), bornée à l'année écoulée
    const nowMs = Date.now();
    const requestedStart = new Date(body.started_at || body.date || nowMs - durationMin * 60000).getTime();
    const startMs = isNaN(requestedStart)
      ? nowMs - durationMin * 60000
      : Math.min(nowMs, Math.max(nowMs - 366 * 86400000, requestedStart));
    const startIso = new Date(startMs).toISOString();
    const endIso = new Date(startMs + durationMin * 60000).toISOString();
    const clientUuid = body.client_uuid ? String(body.client_uuid).slice(0, 64) : null;
    const { isWeekend, localDateStr } = computeLocalDayInfo(startIso, body.tz_offset_min);
    const isFocused = body.is_focused !== false;
    const audioEndMin = body.audio_end_minutes !== undefined && body.audio_end_minutes !== null
      ? Math.max(0, Math.round(Number(body.audio_end_minutes)))
      : null;

    await neonQuery(
      connStr,
      `INSERT INTO reading_sessions
       (user_id, book_id, start_time, end_time, duration_minutes, start_page, end_page, pages_read, pages_per_hour, is_weekend, is_focused, client_uuid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (user_id, client_uuid) WHERE client_uuid IS NOT NULL DO NOTHING`,
      [userId, bookId, startIso, endIso, durationMin, startPage, endPage, pagesRead, pagesPerHour, isWeekend, isFocused, clientUuid]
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
        `UPDATE active_timer SET is_running = FALSE, start_time = NULL, accumulated_seconds = 0, book_id = NULL, updated_at = NOW() WHERE id = $1 OR user_id = $1`,
        [userId]
      );
    }

    return { status: 200, data: { ok: true } };
  }

  if (action === "delete_session") {
    if (body.client_uuid) {
      await neonQuery(connStr, "DELETE FROM reading_sessions WHERE client_uuid = $1 AND user_id = $2", [String(body.client_uuid), userId]);
    } else {
      await neonQuery(connStr, "DELETE FROM reading_sessions WHERE id = $1 AND user_id = $2", [Number(body.session_id), userId]);
    }
    return { status: 200, data: { ok: true } };
  }

  // 7. Notes & Citations
  if (action === "add_note") {
    if (!(await userOwnsBook(connStr, Number(body.book_id), userId))) return BOOK_NOT_FOUND;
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
      await neonQuery(connStr, "DELETE FROM book_notes WHERE id = $1 AND user_id = $2", [Number(body.note_id), userId]);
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

    for (const b of rawList) {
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
        imported_ids: importedIds
      }
    };
  }

  if (action === "add_book") {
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
        magazine_issues, magazine_frequency, magazine_last_release_date, magazine_ref_number)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30)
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
        Array.isArray(body.magazine_issues) ? JSON.stringify(body.magazine_issues) : null,
        body.magazine_frequency || null,
        body.magazine_last_release_date || null,
        body.magazine_ref_number ? Number(body.magazine_ref_number) : null
      ]
    );
    return { status: 200, data: { ok: true, id: rows[0] ? Number(rows[0].id) : null } };
  }

  if (action === "update_book") {
    const bookId = Number(body.book_id);
    const data = body.data || {};
    const sets = [];
    const vals = [];
    let idx = 1;

    const allowed = [
      "isbn", "title", "author", "author_country", "publisher", "publication_year",
      "series_name", "series_volume", "page_count", "chapter_count", "current_page",
      "audio_duration_minutes", "audio_current_minutes",
      "status", "pal_month", "pal_year", "format", "price", "popularity_score", "cover_url", "summary",
      "started_at", "finished_at", "target_finish_date", "rating_global", "rating_pacing", "rating_chars",
      "rating_world", "rating_writing", "rating_plot", "final_review",
      "read_history", "loaned_to", "loaned_at",
      "magazine_issues", "magazine_frequency", "magazine_last_release_date", "magazine_ref_number",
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
        } else if (key === "read_history" || key === "magazine_issues") {
          v = Array.isArray(v) ? JSON.stringify(v) : (v || null);
        }
        if (v === "") v = null;
        vals.push(v);
      }
    }

    if (sets.length > 0) {
      vals.push(bookId);
      vals.push(userId);
      await neonQuery(connStr, `UPDATE books SET ${sets.join(", ")} WHERE id = $${idx} AND user_id = $${idx + 1}`, vals);
    }
    return { status: 200, data: { ok: true } };
  }

  if (action === "fetch_book_summary") {
    const bookId = Number(body.book_id);
    if (!bookId) return { status: 400, data: { ok: false, error: "Identifiant du livre manquant." } };
    const rows = await neonQuery(
      connStr,
      "SELECT id, isbn, title, author, format, summary FROM books WHERE id = $1 AND user_id = $2 LIMIT 1",
      [bookId, userId]
    );
    if (!rows[0]) return { status: 404, data: { ok: false, error: "Livre introuvable." } };
    const row = rows[0];
    if (row.format === "Magazine / Revue") {
      return { status: 200, data: { ok: true, summary: "" } };
    }
    if (row.summary && String(row.summary).trim().length > 0 && !body.force) {
      return { status: 200, data: { ok: true, summary: String(row.summary).trim() } };
    }
    const gbKey = (env && env.GOOGLE_BOOKS_API_KEY) || "";
    const summary = await fetchFrenchSummaryForBook(
      { isbn: row.isbn || "", title: row.title || "", author: row.author || "" },
      gbKey
    );
    if (summary) {
      await neonQuery(
        connStr,
        "UPDATE books SET summary = $1 WHERE id = $2 AND user_id = $3",
        [summary, bookId, userId]
      );
    }
    return { status: 200, data: { ok: true, summary: summary || "" } };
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
        query: "UPDATE active_timer SET is_running = FALSE, start_time = NULL, accumulated_seconds = 0, book_id = NULL, updated_at = NOW() WHERE book_id = $1 AND user_id = $2",
        params: [bookId, userId]
      },
      { query: "DELETE FROM books WHERE id = $1 AND user_id = $2", params: [bookId, userId] }
    ]);
    return { status: 200, data: { ok: true } };
  }

  return { status: 400, data: { ok: false, error: "Action inconnue." } };
}

export default { handleApiRequest };
