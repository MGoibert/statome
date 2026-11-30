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
    author_country: row.author_country || "France",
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
    magazine_issues: parseObjArray(row.magazine_issues),
    magazine_frequency: row.magazine_frequency || "",
    magazine_last_release_date: row.magazine_last_release_date ? String(row.magazine_last_release_date).slice(0, 10) : "",
    magazine_ref_number: row.magazine_ref_number ? Number(row.magazine_ref_number) : null
  };
}

export function normalizeSession(row, booksById) {
  const b = booksById[Number(row.book_id)] || {};
  return {
    id: Number(row.id),
    book_id: Number(row.book_id),
    book_title: b.title || row.book_title || "",
    book_cover: b.cover_url || row.book_cover || "",
    start_time: row.start_time,
    end_time: row.end_time,
    duration_minutes: Math.round(Number(row.duration_minutes || 0) * 100) / 100,
    start_page: Number(row.start_page || 0),
    end_page: Number(row.end_page || 0),
    pages_read: Number(row.pages_read || 0),
    pages_per_hour: Math.round(Number(row.pages_per_hour || 0) * 100) / 100,
    is_weekend: pgBool(row.is_weekend),
    is_focused: pgBool(row.is_focused, true)
  };
}

export function normalizeNote(row, booksById) {
  const b = booksById[Number(row.book_id)] || {};
  return {
    id: Number(row.id),
    book_id: Number(row.book_id),
    book_title: b.title || "",
    created_at: row.created_at,
    page_number: row.page_number !== null && row.page_number !== undefined ? Number(row.page_number) : null,
    chapter_number: row.chapter_number !== null && row.chapter_number !== undefined ? Number(row.chapter_number) : null,
    note_type: row.note_type || "Commentaire",
    content: row.content || ""
  };
}
