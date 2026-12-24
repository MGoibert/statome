/**
 * StaTome API — Couche Base de Données Neon PostgreSQL (HTTP SQL sans dépendance)
 * Gère les requêtes paramétrées, les transactions, les migrations (`migrations.js`) et la normalisation des lignes.
 */
import "../public/shared/taxonomy.js";
import { formatCleanSummary } from "./enrichment.js";
import { MIGRATIONS } from "./migrations.js";

const { normalizeBookStatus } = globalThis.STATOME_TAXONOMY;

function neonEndpoint(connStr) {
  if (!connStr) {
    throw new Error("DATABASE_URL non configurée sur le Worker Cloudflare.");
  }
  return `https://${new URL(connStr).hostname}/sql`;
}

async function neonFetch(connStr, payload) {
  const resp = await fetch(neonEndpoint(connStr), {
    method: "POST",
    headers: {
      "Neon-Connection-String": connStr,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  if (!resp.ok) {
    // Le détail reste côté serveur (logs) : il contient SQL et noms de tables.
    const errText = await resp.text();
    const err = new Error(`Erreur Neon SQL (${resp.status}): ${errText}`);
    err.internal = true;
    throw err;
  }
  return resp.json();
}

/**
 * Horodatage Postgres (format texte) → ISO 8601 en UTC, lisible pareil par tous les navigateurs.
 * Une base créée avant les migrations peut avoir des colonnes « timestamp » SANS fuseau : Postgres renvoie alors
 * « 2026-12-21 12:47:00.123 », que le navigateur lisait comme une heure LOCALE (une heure de retard à Paris
 * l'hiver). Le serveur n'écrit que de l'UTC : une valeur sans fuseau est donc de l'UTC.
 */
export function pgTimestampIso(v) {
  if (v === null || v === undefined || v === "") return v;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString();
  const s = String(v).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i);
  if (!m) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? s : d.toISOString();
  }
  let tz = (m[5] || "Z").toUpperCase();
  if (/^[+-]\d{2}$/.test(tz)) tz += ":00";
  else if (/^[+-]\d{4}$/.test(tz)) tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
  const ms = m[4] ? `.${m[4].slice(0, 3).padEnd(3, "0")}` : "";
  const d = new Date(`${m[1]}T${m[2]}:${m[3] || "00"}${ms}${tz}`);
  return isNaN(d.getTime()) ? s : d.toISOString();
}

/** Exécute une requête paramétrée et renvoie ses lignes (valeurs au format texte Postgres). */
export async function neonQuery(connStr, query, params = []) {
  const data = await neonFetch(connStr, { query, params });
  return data.rows || [];
}

/**
 * Exécute plusieurs requêtes dans une seule transaction (tout ou rien).
 * @param {Array<{query: string, params?: any[]}>} queries
 * @returns {Promise<Array<Array<object>>>} les lignes de chaque requête
 */
export async function neonTransaction(connStr, queries) {
  const data = await neonFetch(connStr, {
    queries: queries.map((q) => ({ query: q.query, params: q.params || [] }))
  });
  return (data.results || []).map((r) => (r && r.rows) || []);
}

export function parseJsonArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed : [String(parsed)];
  } catch {
    return String(val)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
}

/** Interprète un booléen Postgres renvoyé en texte ("t"/"f") ou en natif. */
export function pgBool(v, defaultValue = false) {
  if (v === null || v === undefined) return defaultValue;
  return v === true || v === "t" || v === "true";
}

const MIGRATION_LOCK_ID = 7_314_159;
let schemaReadyFor = "";

/**
 * Applique les migrations manquantes (une seule vérification par instance Worker et par base).
 */
export async function ensureSchema(connStr) {
  if (schemaReadyFor === connStr) return;
  await neonQuery(
    connStr,
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at TIMESTAMPTZ DEFAULT NOW())"
  );
  const rows = await neonQuery(connStr, "SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations");
  const current = Number((rows[0] && rows[0].v) || 0);
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    await neonTransaction(connStr, [
      { query: `SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_ID})` },
      ...m.statements.map((query) => ({ query })),
      {
        query: "INSERT INTO schema_migrations (version, name) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING",
        params: [m.version, m.name]
      }
    ]);
  }
  schemaReadyFor = connStr;
}

// ------------------------------------------
// Tomes & numéros (table book_volumes)
// Le front manipule toujours un tableau `magazine_issues` ; la conversion se fait ici.
// ------------------------------------------
const VOLUME_STATUSES = ["À lire", "En cours", "Terminé", "Wishlist", "Abandonné"];
const MAX_VOLUMES_PER_BOOK = 1500;

function volumeRowToIssue(row) {
  let extra = {};
  if (row.extra) {
    try { extra = JSON.parse(row.extra) || {}; } catch {}
  }
  return {
    ...extra,
    id: row.client_key,
    number: row.number || "",
    is_hs: pgBool(row.is_special),
    title: row.title || "",
    status: row.status || "À lire",
    page_count: row.page_count !== null && row.page_count !== undefined ? Number(row.page_count) : null,
    current_page: Number(row.current_page || 0),
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    finished_at: row.finished_at ? String(row.finished_at).slice(0, 10) : null,
    cover_url: row.cover_url || ""
  };
}

/** Volumes de tous les livres d'un utilisateur, regroupés par livre : `{ [bookId]: issue[] }`. */
export async function loadVolumesByBook(connStr, userId) {
  const rows = await neonQuery(
    connStr,
    "SELECT * FROM book_volumes WHERE user_id = $1 ORDER BY book_id, position, id",
    [userId]
  );
  const map = {};
  for (const r of rows) {
    const k = Number(r.book_id);
    (map[k] = map[k] || []).push(volumeRowToIssue(r));
  }
  return map;
}

const KNOWN_ISSUE_KEYS = new Set(["id", "number", "is_hs", "title", "status", "page_count", "current_page", "rating", "finished_at", "cover_url"]);

function issueToRecord(issue, index) {
  const extra = {};
  for (const [k, v] of Object.entries(issue || {})) {
    if (!KNOWN_ISSUE_KEYS.has(k) && v !== undefined) extra[k] = v;
  }
  const num = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));
  const finished = String(issue.finished_at || "");
  return {
    client_key: String(issue.id || `k${index + 1}`).slice(0, 80),
    number: String(issue.number ?? "").slice(0, 40),
    is_special: Boolean(issue.is_hs),
    title: issue.title ? String(issue.title).slice(0, 300) : null,
    status: VOLUME_STATUSES.includes(issue.status) ? issue.status : "À lire",
    page_count: num(issue.page_count) !== null ? Math.max(1, Math.round(num(issue.page_count))) : null,
    current_page: Math.max(0, Math.round(num(issue.current_page) || 0)),
    rating: num(issue.rating) !== null ? Math.min(5, Math.max(0, num(issue.rating))) : null,
    finished_at: /^\d{4}-\d{2}-\d{2}/.test(finished) ? finished.slice(0, 10) : null,
    cover_url: issue.cover_url ? String(issue.cover_url).slice(0, 1000) : null,
    extra: Object.keys(extra).length > 0 ? JSON.stringify(extra) : null,
    position: index
  };
}

/**
 * Remplace la liste des volumes d'un livre (ajouts, modifications et suppressions) en une transaction.
 * L'appelant doit avoir vérifié que le livre appartient à l'utilisateur.
 */
export async function saveBookVolumes(connStr, userId, bookId, issues) {
  const list = (Array.isArray(issues) ? issues : []).slice(0, MAX_VOLUMES_PER_BOOK);
  const seen = new Set();
  const records = [];
  list.forEach((iss, i) => {
    const rec = issueToRecord(iss, i);
    if (seen.has(rec.client_key)) return;
    seen.add(rec.client_key);
    records.push(rec);
  });
  await neonTransaction(connStr, [
    {
      query: `DELETE FROM book_volumes WHERE book_id = $1 AND user_id = $2
              AND client_key NOT IN (SELECT jsonb_array_elements_text($3::jsonb))`,
      params: [bookId, userId, JSON.stringify(records.map((r) => r.client_key))]
    },
    {
      query: `INSERT INTO book_volumes (user_id, book_id, client_key, number, is_special, title, status, page_count,
                                        current_page, rating, finished_at, cover_url, extra, position)
              SELECT $1, $2, x.client_key, x.number, x.is_special, x.title, x.status, x.page_count,
                     x.current_page, x.rating, x.finished_at, x.cover_url, x.extra, x.position
              FROM jsonb_to_recordset($3::jsonb) AS x(client_key text, number text, is_special boolean, title text,
                   status text, page_count int, current_page int, rating real, finished_at date, cover_url text,
                   extra text, position int)
              ON CONFLICT (book_id, client_key) DO UPDATE SET
                number = EXCLUDED.number, is_special = EXCLUDED.is_special, title = EXCLUDED.title,
                status = EXCLUDED.status, page_count = EXCLUDED.page_count, current_page = EXCLUDED.current_page,
                rating = EXCLUDED.rating, finished_at = EXCLUDED.finished_at, cover_url = EXCLUDED.cover_url,
                extra = EXCLUDED.extra, position = EXCLUDED.position`,
      params: [userId, bookId, JSON.stringify(records)]
    }
  ]);
}

export function normalizeBook(row) {
  const subg = parseJsonArray(row.fantasy_subgenre);
  const parseObjArray = (raw) => {
    if (!raw) return [];
    try {
      const arr = typeof raw === "string" ? JSON.parse(raw) : raw;
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  };

  return {
    id: Number(row.id),
    isbn: row.isbn || "",
    title: row.title || "Sans titre",
    series_name: row.series_name || "",
    series_volume: row.series_volume !== null && row.series_volume !== undefined ? Number(row.series_volume) : null,
    author: row.author || "Auteur inconnu",
    author_country: row.author_country || "",
    publisher: row.publisher || "",
    publication_year: row.publication_year ? Number(row.publication_year) : null,
    page_count: Number(row.page_count || 1),
    chapter_count: row.chapter_count ? Number(row.chapter_count) : null,
    price: row.price !== null && row.price !== undefined ? Number(row.price) : null,
    format: row.format || "Broché",
    genres: parseJsonArray(row.genres),
    tags: parseJsonArray(row.tags),
    fantasy_subgenres: subg,
    fantasy_subgenre: subg.join(", "),
    popularity_score: row.popularity_score !== null && row.popularity_score !== undefined ? Number(row.popularity_score) : null,
    popularity_count: row.popularity_count !== null && row.popularity_count !== undefined ? Number(row.popularity_count) : null,
    popularity_source: row.popularity_source || "",
    cover_url: row.cover_url || "",
    summary: row.summary ? formatCleanSummary(row.summary) : "",
    status: normalizeBookStatus(row.status),
    pal_month: row.pal_month || "",
    pal_year: row.pal_year ? Number(row.pal_year) : null,
    current_page: Number(row.current_page || 0),
    audio_duration_minutes: row.audio_duration_minutes !== null && row.audio_duration_minutes !== undefined ? Number(row.audio_duration_minutes) : null,
    audio_current_minutes: Number(row.audio_current_minutes || 0),
    started_at: row.started_at ? String(row.started_at).slice(0, 10) : null,
    finished_at: row.finished_at ? String(row.finished_at).slice(0, 10) : null,
    target_finish_date: row.target_finish_date ? String(row.target_finish_date).slice(0, 10) : "",
    rating_global: row.rating_global !== null && row.rating_global !== undefined ? Number(row.rating_global) : null,
    rating_pacing: row.rating_pacing !== null && row.rating_pacing !== undefined ? Number(row.rating_pacing) : null,
    rating_chars: row.rating_chars !== null && row.rating_chars !== undefined ? Number(row.rating_chars) : null,
    rating_world: row.rating_world !== null && row.rating_world !== undefined ? Number(row.rating_world) : null,
    rating_writing: row.rating_writing !== null && row.rating_writing !== undefined ? Number(row.rating_writing) : null,
    rating_plot: row.rating_plot !== null && row.rating_plot !== undefined ? Number(row.rating_plot) : null,
    final_review: row.final_review || "",
    read_history: parseObjArray(row.read_history),
    loaned_to: row.loaned_to || "",
    loaned_at: row.loaned_at ? String(row.loaned_at).slice(0, 10) : "",
    // Rempli à partir de book_volumes par l'appelant (bootstrap)
    magazine_issues: [],
    magazine_frequency: row.magazine_frequency || "",
    magazine_last_release_date: row.magazine_last_release_date ? String(row.magazine_last_release_date).slice(0, 10) : "",
    magazine_ref_number: row.magazine_ref_number ? Number(row.magazine_ref_number) : null,
    volumes_published: row.volumes_published ? Number(row.volumes_published) : null,
    volumes_published_manual: row.volumes_published_manual ? Number(row.volumes_published_manual) : null,
    volumes_checked_at: row.volumes_checked_at ? String(row.volumes_checked_at).slice(0, 10) : null,
    wish_priority: row.wish_priority ? Number(row.wish_priority) : null
  };
}

export function normalizeSession(row, booksById) {
  const b = booksById[Number(row.book_id)] || {};
  return {
    id: Number(row.id),
    book_id: Number(row.book_id),
    book_title: b.title || row.book_title || "",
    book_cover: b.cover_url || row.book_cover || "",
    volume_key: row.volume_key || null,
    start_time: pgTimestampIso(row.start_time),
    end_time: pgTimestampIso(row.end_time),
    duration_minutes: Math.round(Number(row.duration_minutes || 0) * 100) / 100,
    start_page: Number(row.start_page || 0),
    end_page: Number(row.end_page || 0),
    pages_read: Number(row.pages_read || 0),
    pages_per_hour: Math.round(Number(row.pages_per_hour || 0) * 100) / 100,
    is_weekend: pgBool(row.is_weekend),
    is_focused: pgBool(row.is_focused, true),
    time_unknown: pgBool(row.time_unknown, false)
  };
}

export function normalizeNote(row, booksById) {
  const b = booksById[Number(row.book_id)] || {};
  return {
    id: Number(row.id),
    book_id: Number(row.book_id),
    book_title: b.title || "",
    created_at: pgTimestampIso(row.created_at),
    page_number: row.page_number !== null && row.page_number !== undefined ? Number(row.page_number) : null,
    chapter_number: row.chapter_number !== null && row.chapter_number !== undefined ? Number(row.chapter_number) : null,
    note_type: row.note_type || "Commentaire",
    content: row.content || ""
  };
}
