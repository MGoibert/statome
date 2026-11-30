/**
 * StaTome API — Migrations SQL numérotées.
 *
 * Chaque migration est une liste d'instructions SQL idempotentes (IF NOT EXISTS, gardes pg_constraint…),
 * appliquée dans une transaction protégée par un verrou consultatif. La table `schema_migrations`
 * mémorise la dernière version appliquée. Ne jamais modifier une migration déjà publiée : en ajouter une nouvelle.
 *
 * `schema.sql` à la racine décrit le schéma complet obtenu après toutes les migrations.
 */

const addFk = (name, table, column, refTable) => `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${name}') THEN
    ALTER TABLE ${table} ADD CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${refTable}(id) ON DELETE CASCADE;
  END IF;
END $$`;

export const MIGRATIONS = [
  {
    version: 1,
    name: "baseline",
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        display_name TEXT,
        is_admin BOOLEAN NOT NULL DEFAULT FALSE,
        plan TEXT NOT NULL DEFAULT 'beta',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS books (
        id SERIAL PRIMARY KEY,
        user_id INTEGER,
        isbn TEXT,
        title TEXT NOT NULL DEFAULT 'Sans titre',
        series_name TEXT,
        series_volume REAL,
        author TEXT,
        author_country TEXT,
        publisher TEXT,
        publication_year INTEGER,
        page_count INTEGER,
        chapter_count INTEGER,
        price REAL,
        format TEXT,
        genres TEXT,
        tags TEXT,
        fantasy_subgenre TEXT,
        popularity_score REAL,
        cover_url TEXT,
        status TEXT,
        pal_month TEXT,
        pal_year INTEGER,
        current_page INTEGER DEFAULT 0,
        started_at DATE,
        finished_at DATE,
        rating_global REAL,
        rating_pacing REAL,
        rating_chars REAL,
        rating_world REAL,
        rating_writing REAL,
        rating_plot REAL,
        final_review TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS reading_sessions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER,
        book_id INTEGER,
        start_time TIMESTAMPTZ,
        end_time TIMESTAMPTZ,
        duration_minutes REAL,
        start_page INTEGER,
        end_page INTEGER,
        pages_read INTEGER,
        pages_per_hour REAL,
        is_weekend BOOLEAN,
        is_focused BOOLEAN DEFAULT TRUE
      )`,
      `CREATE TABLE IF NOT EXISTS book_notes (
        id SERIAL PRIMARY KEY,
        user_id INTEGER,
        book_id INTEGER,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        page_number INTEGER,
        chapter_number INTEGER,
        note_type TEXT,
        content TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS active_timer (
        id INTEGER PRIMARY KEY,
        user_id INTEGER,
        book_id INTEGER,
        is_running BOOLEAN DEFAULT FALSE,
        start_time DOUBLE PRECISION,
        accumulated_seconds REAL DEFAULT 0,
        is_focused BOOLEAN DEFAULT TRUE,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS app_settings (
        id INTEGER PRIMARY KEY,
        beta_open BOOLEAN DEFAULT TRUE,
        invite_code TEXT,
        max_users INTEGER DEFAULT 10,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS catalog_cache (
        query_key TEXT PRIMARY KEY,
        payload TEXT,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS beta_feedback (
        id SERIAL PRIMARY KEY,
        user_id INTEGER,
        user_email TEXT,
        user_name TEXT,
        category TEXT,
        message TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`,
      // Colonnes ajoutées au fil des versions (ex-`ensureSchema`)
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS annual_books_goal INTEGER DEFAULT 24",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_minutes_goal INTEGER DEFAULT 30",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS goals_config TEXT",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_code_hash TEXT",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_code_expires_at TIMESTAMPTZ",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_attempts INTEGER DEFAULT 0",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS radar_prefs TEXT",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS target_finish_date TEXT",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS audio_duration_minutes INTEGER",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS audio_current_minutes INTEGER DEFAULT 0",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS read_history TEXT",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS loaned_to TEXT",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS loaned_at TEXT",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS magazine_issues TEXT",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS magazine_frequency TEXT",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS magazine_last_release_date TEXT",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS magazine_ref_number INTEGER",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS summary TEXT",
      // Fusion définitive de l'ancien statut "À acheter" dans "Wishlist"
      "UPDATE books SET status = 'Wishlist' WHERE status = 'À acheter'"
    ]
  },
  {
    version: 2,
    name: "security_sessions_rate_limits",
    statements: [
      // Version de session : l'incrémenter révoque tous les tokens existants de l'utilisateur
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0",
      // Le compte n°1 était admin « en dur » dans le code : on l'inscrit en base une fois pour toutes
      "UPDATE users SET is_admin = TRUE WHERE id = 1",
      `CREATE TABLE IF NOT EXISTS auth_rate_limits (
        key TEXT PRIMARY KEY,
        hits INTEGER NOT NULL DEFAULT 0,
        window_start TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`
    ]
  },
  {
    version: 3,
    name: "integrity_indexes_cascades",
    statements: [
      // Nettoyage des lignes orphelines (inaccessibles depuis l'app) avant d'ajouter les clés étrangères
      "DELETE FROM reading_sessions WHERE book_id IS NULL OR book_id NOT IN (SELECT id FROM books)",
      "DELETE FROM book_notes WHERE book_id IS NULL OR book_id NOT IN (SELECT id FROM books)",
      "DELETE FROM books WHERE user_id IS NULL OR user_id NOT IN (SELECT id FROM users)",
      "DELETE FROM reading_sessions WHERE user_id IS NULL OR user_id NOT IN (SELECT id FROM users)",
      "DELETE FROM book_notes WHERE user_id IS NULL OR user_id NOT IN (SELECT id FROM users)",
      "DELETE FROM active_timer WHERE user_id IS NULL OR user_id NOT IN (SELECT id FROM users)",
      "UPDATE active_timer SET book_id = NULL WHERE book_id IS NOT NULL AND book_id NOT IN (SELECT id FROM books)",
      addFk("fk_books_user", "books", "user_id", "users"),
      addFk("fk_sessions_user", "reading_sessions", "user_id", "users"),
      addFk("fk_sessions_book", "reading_sessions", "book_id", "books"),
      addFk("fk_notes_user", "book_notes", "user_id", "users"),
      addFk("fk_notes_book", "book_notes", "book_id", "books"),
      addFk("fk_timer_user", "active_timer", "user_id", "users"),
      `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_timer_book') THEN
          ALTER TABLE active_timer ADD CONSTRAINT fk_timer_book FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE SET NULL;
        END IF;
      END $$`,
      "CREATE INDEX IF NOT EXISTS idx_books_user ON books(user_id)",
      "CREATE INDEX IF NOT EXISTS idx_sessions_user_time ON reading_sessions(user_id, start_time DESC)",
      "CREATE INDEX IF NOT EXISTS idx_sessions_book ON reading_sessions(book_id)",
      "CREATE INDEX IF NOT EXISTS idx_notes_book ON book_notes(book_id)",
      "CREATE INDEX IF NOT EXISTS idx_catalog_cache_updated ON catalog_cache(updated_at)"
    ]
  },
  {
    version: 4,
    name: "offline_idempotency",
    statements: [
      // Identifiant généré par l'appareil : rejouer une écriture hors-ligne ne crée pas de doublon
      "ALTER TABLE reading_sessions ADD COLUMN IF NOT EXISTS client_uuid TEXT",
      "ALTER TABLE book_notes ADD COLUMN IF NOT EXISTS client_uuid TEXT",
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_sessions_client_uuid ON reading_sessions(user_id, client_uuid) WHERE client_uuid IS NOT NULL",
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_notes_client_uuid ON book_notes(user_id, client_uuid) WHERE client_uuid IS NOT NULL"
    ]
  },
  {
    version: 5,
    name: "summaries_on_demand",
    statements: [
      // Les résumés éditeur ne sont plus stockés : ils sont récupérés à la demande, avec leur source.
      // La colonne `summary` ne contient désormais que le résumé personnel écrit par l'utilisateur.
      "UPDATE books SET summary = NULL WHERE summary IS NOT NULL",
      // Le cache contenait des résumés et des données Goodreads : on repart de zéro.
      "DELETE FROM catalog_cache"
    ]
  }
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
