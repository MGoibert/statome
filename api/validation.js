/**
 * StaTome — Validation des champs d'un livre envoyés par l'appareil (`add_book`, `update_book`).
 *
 * Objectif : refuser proprement (400, message clair) une valeur impossible au lieu de laisser Postgres
 * échouer (500), et borner ce qui peut l'être (notes 0–5, textes de longueur raisonnable, URL http(s)).
 * Seuls les champs PRÉSENTS sont contrôlés : une mise à jour partielle reste partielle.
 */

/** Plafonds par compte : protègent la base (et les coûts) d'un compte qui s'emballerait ou d'un abus. */
export const LIMITS = {
  books: 5000,
  reading_sessions: 100000,
  book_notes: 20000
};
export const LIMIT_LABELS = { books: "livres", reading_sessions: "sessions de lecture", book_notes: "notes" };

const LIST_FIELDS = ["genres", "tags", "fantasy_subgenres", "fantasy_subgenre"];
const INT = (min, max) => ({ kind: "int", min, max });
const NUM = (min, max) => ({ kind: "num", min, max });
const TEXT = (max) => ({ kind: "text", max });
const DATE = { kind: "date" };
// Date de parution d'une revue : « AAAA-MM-JJ » (hebdo, quotidien) ou « AAAA-MM » (mensuel, trimestriel, annuel)
const DATE_OR_MONTH = { kind: "date_or_month" };
const URL_FIELD = { kind: "url", max: 1000 };

export const BOOK_FIELD_RULES = {
  isbn: TEXT(40),
  title: TEXT(500),
  author: TEXT(300),
  author_country: TEXT(80),
  publisher: TEXT(200),
  publication_year: INT(0, 3000),
  series_name: TEXT(300),
  series_volume: NUM(0, 100000),
  page_count: INT(1, 100000),
  chapter_count: INT(0, 10000),
  current_page: INT(0, 100000),
  audio_duration_minutes: INT(0, 100000),
  audio_current_minutes: INT(0, 100000),
  status: TEXT(40),
  pal_month: TEXT(20),
  pal_year: INT(1900, 3000),
  format: TEXT(60),
  price: NUM(0, 100000),
  popularity_score: NUM(0, 5),
  popularity_count: INT(0, 1e9),
  popularity_source: TEXT(60),
  cover_url: URL_FIELD,
  summary: TEXT(2200),
  started_at: DATE,
  finished_at: DATE,
  target_finish_date: DATE,
  loaned_at: DATE,
  rating_global: NUM(0, 5),
  rating_pacing: NUM(0, 5),
  rating_chars: NUM(0, 5),
  rating_world: NUM(0, 5),
  rating_writing: NUM(0, 5),
  rating_plot: NUM(0, 5),
  final_review: TEXT(20000),
  loaned_to: TEXT(200),
  magazine_frequency: TEXT(30),
  magazine_last_release_date: DATE_OR_MONTH,
  magazine_ref_number: INT(0, 1e7),
  volumes_published: INT(1, 2000),
  volumes_published_manual: INT(1, 2000),
  volumes_checked_at: DATE,
  wish_priority: INT(1, 3)
};

/** Jour réel du calendrier ? (« 2026-02-31 » est refusé) */
function isRealDay(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
const DATE_TAIL = /^(?:[T ].*)?$/; // « 2026-11-15T10:00:00Z » accepté, « 2026-11-15x » refusé

const LABELS = {
  page_count: "le nombre de pages", current_page: "la page actuelle", publication_year: "l'année de publication",
  series_volume: "le numéro de tome", price: "le prix", chapter_count: "le nombre de chapitres"
};

/**
 * @param {object} data champs envoyés
 * @returns {{ ok: true, data: object } | { ok: false, error: string }}
 *   `data` : copie nettoyée (nombres convertis, textes coupés, vides → null, notes bornées).
 */
export function sanitizeBookFields(data) {
  const out = { ...(data || {}) };
  for (const [key, rule] of Object.entries(BOOK_FIELD_RULES)) {
    if (!(key in out)) continue;
    let v = out[key];
    if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) {
      out[key] = null;
      continue;
    }
    const label = LABELS[key] || key;
    if (rule.kind === "int" || rule.kind === "num") {
      const n = typeof v === "number" ? v : Number(String(v).replace(",", ".").trim());
      if (!Number.isFinite(n)) return { ok: false, error: `Valeur invalide pour ${label}.` };
      let x = rule.kind === "int" ? Math.round(n) : n;
      x = Math.min(rule.max, Math.max(rule.min, x));
      out[key] = x;
    } else if (rule.kind === "text") {
      if (typeof v === "object") return { ok: false, error: `Valeur invalide pour ${label}.` };
      out[key] = String(v).slice(0, rule.max);
    } else if (rule.kind === "date") {
      const s = String(v);
      const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/s);
      if (!m || !DATE_TAIL.test(m[4]) || !isRealDay(Number(m[1]), Number(m[2]), Number(m[3]))) {
        return { ok: false, error: `Date invalide pour ${label}.` };
      }
      out[key] = s.slice(0, 10);
    } else if (rule.kind === "date_or_month") {
      const s = String(v);
      const m = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?(.*)$/s);
      const y = m && Number(m[1]), mo = m && Number(m[2]);
      if (!m || mo < 1 || mo > 12 || !DATE_TAIL.test(m[4]) || (m[3] && !isRealDay(y, mo, Number(m[3])))) {
        return { ok: false, error: `Date invalide pour ${label}.` };
      }
      out[key] = s.slice(0, m[3] ? 10 : 7);
    } else if (rule.kind === "url") {
      const s = String(v).trim().slice(0, rule.max);
      out[key] = /^https?:\/\//i.test(s) ? s : null; // jamais de javascript:, data:…
    }
  }
  if ("read_history" in out) out.read_history = sanitizeReadHistory(out.read_history);
  // Listes (genres, tags, sous-genres) : au plus 30 éléments de 100 caractères ; texte brut : 1 000 caractères
  for (const key of LIST_FIELDS) {
    if (!(key in out) || out[key] === null || out[key] === undefined) continue;
    if (Array.isArray(out[key])) out[key] = out[key].slice(0, 30).map((s) => String(s).slice(0, 100));
    else if (typeof out[key] === "string") out[key] = out[key].slice(0, 1000);
    else return { ok: false, error: `Valeur invalide pour ${key}.` };
  }
  return { ok: true, data: out };
}

/** Identifiant PostgreSQL (entier 32 bits positif) ou null : évite une erreur SQL 500 sur un identifiant démesuré. */
export function pgId(v) {
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isInteger(n) && n >= 1 && n <= 2147483647 ? n : null;
}

/** Entier borné (pages, minutes…) : jamais NaN, jamais hors des bornes de la colonne. */
export function clampInt(v, min, max, fallback = min) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Objet JSON libre (réglages) : objet simple d'au plus `maxChars` caractères une fois sérialisé, sinon null. */
export function sanitizeJsonObject(value, maxChars = 20000) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  try {
    return JSON.stringify(value).length <= maxChars ? value : null;
  } catch {
    return null;
  }
}

/** Longueur maximale d'une chaîne de l'historique de relectures : 200 par défaut, mais la critique archivée garde toute sa longueur. */
const READ_HISTORY_STRING_MAX = { review: 20000 };

/**
 * Historique de relectures : au plus 50 entrées, objets simples à valeurs simples.
 * La critique archivée (`review`) garde jusqu'à 20 000 caractères (comme `final_review`), les autres textes 200.
 * Si l'ensemble dépasse 120 000 caractères, on garde les relectures les plus RÉCENTES (jamais d'effacement de tout l'historique).
 */
export function sanitizeReadHistory(value) {
  let list = value;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { return null; }
  }
  if (!Array.isArray(list)) return null;
  const clean = list.slice(-50) // les 50 plus récentes (la plus récente est ajoutée en dernier)
    .filter((h) => h && typeof h === "object" && !Array.isArray(h))
    .map((h) => Object.fromEntries(
      Object.entries(h).slice(0, 12)
        .filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v))
        .map(([k, v]) => [String(k).slice(0, 40), typeof v === "string" ? v.slice(0, READ_HISTORY_STRING_MAX[k] || 200) : v])
    ));
  while (clean.length > 1 && JSON.stringify(clean).length > 120000) clean.shift(); // on retire la plus ancienne
  return JSON.stringify(clean).length <= 120000 ? clean : [{ ...clean[0], review: null }];
}
