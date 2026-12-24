-- StaTome — schéma PostgreSQL complet (version 15)
-- Fichier GÉNÉRÉ par `npm run schema` à partir de api/migrations.js : ne pas modifier à la main.
-- Les migrations s'appliquent automatiquement au démarrage du Worker (api/db.js → ensureSchema).

CREATE TABLE active_timer (
  id integer NOT NULL,
  user_id integer,
  book_id integer,
  is_running boolean DEFAULT false,
  start_time double precision,
  accumulated_seconds real DEFAULT 0,
  is_focused boolean DEFAULT true,
  updated_at timestamp with time zone DEFAULT now(),
  session_started_ms double precision,
  last_end_ms double precision,
  CONSTRAINT fk_timer_book FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE SET NULL,
  CONSTRAINT fk_timer_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT active_timer_pkey PRIMARY KEY (id)
);

CREATE TABLE app_settings (
  id integer NOT NULL,
  beta_open boolean DEFAULT true,
  invite_code text,
  max_users integer DEFAULT 10,
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT app_settings_pkey PRIMARY KEY (id)
);

CREATE TABLE auth_rate_limits (
  key text NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  window_start timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT auth_rate_limits_pkey PRIMARY KEY (key)
);

CREATE TABLE beta_feedback (
  id integer NOT NULL DEFAULT nextval('beta_feedback_id_seq'::regclass),
  user_id integer,
  user_email text,
  user_name text,
  category text,
  message text NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT beta_feedback_pkey PRIMARY KEY (id)
);

CREATE TABLE book_notes (
  id integer NOT NULL DEFAULT nextval('book_notes_id_seq'::regclass),
  user_id integer,
  book_id integer,
  created_at timestamp with time zone DEFAULT now(),
  page_number integer,
  chapter_number integer,
  note_type text,
  content text,
  client_uuid text,
  CONSTRAINT fk_notes_book FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  CONSTRAINT fk_notes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT book_notes_pkey PRIMARY KEY (id)
);
CREATE INDEX idx_notes_book ON public.book_notes USING btree (book_id);
CREATE UNIQUE INDEX uq_notes_client_uuid ON public.book_notes USING btree (user_id, client_uuid) WHERE (client_uuid IS NOT NULL);

CREATE TABLE book_volumes (
  id integer NOT NULL DEFAULT nextval('book_volumes_id_seq'::regclass),
  user_id integer NOT NULL,
  book_id integer NOT NULL,
  client_key text NOT NULL,
  number text NOT NULL DEFAULT ''::text,
  is_special boolean NOT NULL DEFAULT false,
  title text,
  status text NOT NULL DEFAULT 'À lire'::text,
  page_count integer,
  current_page integer NOT NULL DEFAULT 0,
  rating real,
  finished_at date,
  cover_url text,
  extra text,
  position integer NOT NULL DEFAULT 0,
  CONSTRAINT book_volumes_book_id_fkey FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  CONSTRAINT book_volumes_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT book_volumes_pkey PRIMARY KEY (id),
  CONSTRAINT book_volumes_book_id_client_key_key UNIQUE (book_id, client_key)
);
CREATE INDEX idx_volumes_user ON public.book_volumes USING btree (user_id);

CREATE TABLE books (
  id integer NOT NULL DEFAULT nextval('books_id_seq'::regclass),
  user_id integer,
  isbn text,
  title text NOT NULL DEFAULT 'Sans titre'::text,
  series_name text,
  series_volume real,
  author text,
  author_country text,
  publisher text,
  publication_year integer,
  page_count integer,
  chapter_count integer,
  price real,
  format text,
  genres text,
  tags text,
  fantasy_subgenre text,
  popularity_score real,
  cover_url text,
  status text,
  pal_month text,
  pal_year integer,
  current_page integer DEFAULT 0,
  started_at date,
  finished_at date,
  rating_global real,
  rating_pacing real,
  rating_chars real,
  rating_world real,
  rating_writing real,
  rating_plot real,
  final_review text,
  target_finish_date text,
  audio_duration_minutes integer,
  audio_current_minutes integer DEFAULT 0,
  read_history text,
  loaned_to text,
  loaned_at text,
  magazine_issues text,
  magazine_frequency text,
  magazine_last_release_date text,
  magazine_ref_number integer,
  summary text,
  popularity_count integer,
  popularity_source text,
  client_uuid text,
  volumes_published integer,
  volumes_published_manual integer,
  volumes_checked_at date,
  wish_priority smallint,
  CONSTRAINT fk_books_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT books_pkey PRIMARY KEY (id)
);
CREATE INDEX idx_books_user ON public.books USING btree (user_id);
CREATE UNIQUE INDEX idx_books_user_client_uuid ON public.books USING btree (user_id, client_uuid) WHERE (client_uuid IS NOT NULL);

CREATE TABLE catalog_cache (
  query_key text NOT NULL,
  payload text,
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT catalog_cache_pkey PRIMARY KEY (query_key)
);
CREATE INDEX idx_catalog_cache_updated ON public.catalog_cache USING btree (updated_at);

CREATE TABLE reading_sessions (
  id integer NOT NULL DEFAULT nextval('reading_sessions_id_seq'::regclass),
  user_id integer,
  book_id integer,
  start_time timestamp with time zone,
  end_time timestamp with time zone,
  duration_minutes real,
  start_page integer,
  end_page integer,
  pages_read integer,
  pages_per_hour real,
  is_weekend boolean,
  is_focused boolean DEFAULT true,
  client_uuid text,
  volume_key text,
  time_unknown boolean NOT NULL DEFAULT false,
  CONSTRAINT fk_sessions_book FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT reading_sessions_pkey PRIMARY KEY (id)
);
CREATE INDEX idx_sessions_book ON public.reading_sessions USING btree (book_id);
CREATE INDEX idx_sessions_user_time ON public.reading_sessions USING btree (user_id, start_time DESC);
CREATE UNIQUE INDEX uq_sessions_client_uuid ON public.reading_sessions USING btree (user_id, client_uuid) WHERE (client_uuid IS NOT NULL);

CREATE TABLE schema_migrations (
  version integer NOT NULL,
  name text,
  applied_at timestamp with time zone DEFAULT now(),
  CONSTRAINT schema_migrations_pkey PRIMARY KEY (version)
);

CREATE TABLE user_activity_days (
  user_id integer NOT NULL,
  day date NOT NULL,
  CONSTRAINT user_activity_days_pkey PRIMARY KEY (user_id, day)
);

CREATE TABLE users (
  id integer NOT NULL DEFAULT nextval('users_id_seq'::regclass),
  email text NOT NULL,
  password_hash text NOT NULL,
  display_name text,
  is_admin boolean NOT NULL DEFAULT false,
  plan text NOT NULL DEFAULT 'beta'::text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  annual_books_goal integer DEFAULT 24,
  daily_minutes_goal integer DEFAULT 30,
  goals_config text,
  reset_code_hash text,
  reset_code_expires_at timestamp with time zone,
  reset_attempts integer DEFAULT 0,
  radar_prefs text,
  token_version integer NOT NULL DEFAULT 0,
  signup_source text,
  email_opt_in boolean NOT NULL DEFAULT false,
  email_opt_in_at timestamp with time zone,
  installed_at timestamp with time zone,
  gentle_defaults boolean NOT NULL DEFAULT true,
  CONSTRAINT users_pkey PRIMARY KEY (id),
  CONSTRAINT users_email_key UNIQUE (email)
);
