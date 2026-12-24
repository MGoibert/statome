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
  },
  {
    version: 6,
    name: "book_volumes",
    statements: [
      // Tomes (mangas, BD, comics) et numéros (magazines, revues) : une ligne par volume,
      // au lieu d'un tableau JSON dans books.magazine_issues (conservé tel quel comme sauvegarde).
      `CREATE TABLE IF NOT EXISTS book_volumes (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        client_key TEXT NOT NULL,
        number TEXT NOT NULL DEFAULT '',
        is_special BOOLEAN NOT NULL DEFAULT FALSE,
        title TEXT,
        status TEXT NOT NULL DEFAULT 'À lire',
        page_count INTEGER,
        current_page INTEGER NOT NULL DEFAULT 0,
        rating REAL,
        finished_at DATE,
        cover_url TEXT,
        extra TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        UNIQUE (book_id, client_key)
      )`,
      "CREATE INDEX IF NOT EXISTS idx_volumes_user ON book_volumes(user_id)",
      // Reprise des données JSON existantes ; une ligne illisible est ignorée sans bloquer les autres livres.
      `DO $$
      DECLARE b RECORD;
      BEGIN
        FOR b IN SELECT id, user_id, magazine_issues FROM books
                 WHERE magazine_issues IS NOT NULL AND magazine_issues ~ '^[[:space:]]*[[]' LOOP
          BEGIN
            INSERT INTO book_volumes (user_id, book_id, client_key, number, is_special, title, status, page_count,
                                      current_page, rating, finished_at, cover_url, extra, position)
            SELECT b.user_id, b.id,
                   COALESCE(NULLIF(e.value->>'id', ''), 'k' || e.ordinality),
                   COALESCE(e.value->>'number', ''),
                   COALESCE(e.value->>'is_hs', 'false') IN ('true', 't', '1'),
                   NULLIF(e.value->>'title', ''),
                   COALESCE(NULLIF(e.value->>'status', ''), 'À lire'),
                   CASE WHEN e.value->>'page_count' ~ '^[0-9]+([.][0-9]+)?$' THEN ROUND((e.value->>'page_count')::numeric)::int END,
                   CASE WHEN e.value->>'current_page' ~ '^[0-9]+([.][0-9]+)?$' THEN ROUND((e.value->>'current_page')::numeric)::int ELSE 0 END,
                   CASE WHEN e.value->>'rating' ~ '^[0-9]+([.][0-9]+)?$' THEN (e.value->>'rating')::real END,
                   CASE WHEN e.value->>'finished_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN SUBSTRING(e.value->>'finished_at', 1, 10)::date END,
                   NULLIF(e.value->>'cover_url', ''),
                   NULLIF((e.value - 'id' - 'number' - 'is_hs' - 'title' - 'status' - 'page_count' - 'current_page'
                           - 'rating' - 'finished_at' - 'cover_url')::text, '{}'),
                   e.ordinality::int
            FROM jsonb_array_elements(b.magazine_issues::jsonb) WITH ORDINALITY AS e(value, ordinality)
            WHERE b.user_id IS NOT NULL AND jsonb_typeof(e.value) = 'object'
            ON CONFLICT (book_id, client_key) DO NOTHING;
          EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'book_volumes: livre % ignoré (%)', b.id, SQLERRM;
          END;
        END LOOP;
      END $$`,
      // Session de lecture rattachée à un tome précis (séries manga/BD)
      "ALTER TABLE reading_sessions ADD COLUMN IF NOT EXISTS volume_key TEXT"
    ]
  },
  {
    version: 7,
    name: "community_rating_provenance",
    statements: [
      // Note de communauté : nombre d'avis et source (Apple Books, Open Library…), pour l'afficher honnêtement
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS popularity_count INTEGER",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS popularity_source TEXT"
    ]
  },
  {
    version: 8,
    name: "timer_real_session_dates",
    statements: [
      // Chrono : début réel de la session (1er démarrage) et fin réelle (dernière pause), en millisecondes
      "ALTER TABLE active_timer ADD COLUMN IF NOT EXISTS session_started_ms DOUBLE PRECISION",
      "ALTER TABLE active_timer ADD COLUMN IF NOT EXISTS last_end_ms DOUBLE PRECISION"
    ]
  },
  {
    version: 9,
    name: "books_client_uuid",
    statements: [
      // Ajout de livre hors-ligne : identifiant fourni par l'appareil, pour qu'un renvoi ne crée jamais de doublon
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS client_uuid TEXT",
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_books_user_client_uuid ON books(user_id, client_uuid) WHERE client_uuid IS NOT NULL"
    ]
  },
  {
    version: 10,
    name: "entry_measurement",
    statements: [
      // Provenance de l'inscription (lien « ?src=insta ») et accord facultatif pour recevoir des e-mails
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_source TEXT",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_opt_in BOOLEAN NOT NULL DEFAULT FALSE",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_opt_in_at TIMESTAMPTZ",
      // Un point par jour et par compte où l'application a été ouverte : sert à mesurer le retour (J+1, J+7)
      "CREATE TABLE IF NOT EXISTS user_activity_days (user_id INTEGER NOT NULL, day DATE NOT NULL, PRIMARY KEY (user_id, day))"
    ]
  },
  {
    version: 11,
    name: "series_published_volumes",
    statements: [
      // Série manga / BD : nombre de tomes parus (relevé au catalogue), correction manuelle prioritaire, date du dernier relevé
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS volumes_published INTEGER",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS volumes_published_manual INTEGER",
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS volumes_checked_at DATE"
    ]
  },
  {
    version: 12,
    name: "app_installed",
    statements: [
      // Première fois où le compte a été vu utiliser l'app installée sur un écran d'accueil
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS installed_at TIMESTAMPTZ"
    ]
  },
  {
    version: 13,
    name: "gentle_goal_defaults",
    statements: [
      // Réglages par défaut apaisés (série Cosy, 3 jours / semaine) : uniquement pour les comptes créés après cette version.
      // Les comptes existants gardent FALSE, puis la valeur par défaut passe à TRUE pour les nouveaux.
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS gentle_defaults BOOLEAN NOT NULL DEFAULT FALSE",
      "ALTER TABLE users ALTER COLUMN gentle_defaults SET DEFAULT TRUE"
    ]
  },
  {
    version: 14,
    name: "session_time_unknown",
    statements: [
      // Lecture notée pour un autre jour sans heure : rangée à midi, mais exclue des statistiques d'horaires
      "ALTER TABLE reading_sessions ADD COLUMN IF NOT EXISTS time_unknown BOOLEAN NOT NULL DEFAULT FALSE",
      // Les lectures sans durée de la version précédente étaient toutes à une heure fictive (midi)
      "UPDATE reading_sessions SET time_unknown = TRUE WHERE duration_minutes = 0"
    ]
  },
  {
    version: 15,
    name: "wishlist_priority",
    statements: [
      // Priorité d'un livre de la wishlist : 1 = haute, 3 = basse, vide = normale
      "ALTER TABLE books ADD COLUMN IF NOT EXISTS wish_priority SMALLINT"
    ]
  }
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
