# 📖 StaTome — Suivi & analyse de lecture

**StaTome** (*by TomeFab*) est une Progressive Web App mobile-first, privée et sans publicité : le « Strava de la lecture ».

---

## 🏗️ Architecture

Stack serverless, sans framework ni dépendance d'exécution :

- **Hébergement & API** : un **Cloudflare Worker** (`worker.js`) sert les fichiers de `public/` et l'API `/api`.
- **Base de données** : **Neon PostgreSQL** via son API HTTP (`api/db.js`), schéma versionné par migrations (`api/migrations.js`, documenté dans `schema.sql`).
- **Classification IA** : **Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) sur la taxonomie partagée (`public/shared/taxonomy.js`), avec repli local et quota par utilisateur.
- **Métadonnées** : BnF (SRU UNIMARC), Google Books, OpenLibrary et Apple Books FR. Pas de scraping.
- **Résumés éditeur** : récupérés à la demande, affichés avec leur source, gardés uniquement dans un cache local de l'appareil (jamais stockés côté serveur).
- **Scanner** : ZBar WebAssembly (`zbar.wasm`, chargé à la demande) + `BarcodeDetector` natif.
- **Front** : JavaScript sans build, Service Worker (cache des assets versionnés, réseau d'abord pour le HTML) et **file d'attente hors-ligne** des écritures de suivi.

```plaintext
app_suivi_lecture/
├── worker.js               # Point d'entrée : /api, proxy de couvertures, cron de maintenance
├── wrangler.toml           # Config Cloudflare (assets, Workers AI, cron)
├── inject-env.js           # Build CI : tampon de version des assets (cache PWA)
├── schema.sql              # Schéma complet GÉNÉRÉ (npm run schema)
├── api/
│   ├── index.js            # Routeur (bibliothèque, sessions, notes, tomes, sauvegardes…)
│   ├── auth.js             # Sessions révocables, rate limiting, mots de passe, administration
│   ├── db.js               # Client Neon HTTP, transactions, migrations, tomes (book_volumes)
│   ├── migrations.js       # Migrations SQL numérotées (ne jamais modifier une migration publiée)
│   ├── validation.js       # Validation des champs d'un livre, plafonds par compte, identifiants sûrs
│   ├── enrichment.js       # Cascade de métadonnées & résumés à la demande
│   └── ai-classifier.js    # Classification Llama + repli local
├── public/
│   ├── index.html, styles.css, sw.js, manifest.json, _headers (en-têtes de sécurité)
│   ├── app.js              # Noyau : état, synchro, file hors-ligne, vitesses, objectifs
│   ├── shared/
│   │   ├── taxonomy.js     # Genres, sous-genres, tropes, statuts (navigateur + Worker)
│   │   ├── text.js         # Outils texte communs (séries, résumés, normalisation) (navigateur + Worker)
│   │   ├── utils.js        # Utilitaires navigateur (XSS, dates, Apple Books FR)
│   │   ├── ui.js           # Icônes SVG, toasts, boîtes de dialogue, couvertures
│   │   ├── a11y.js         # Accessibilité appliquée à chaque écran (clavier, libellés, onglets)
│   │   ├── charts.js       # Graphiques légers HTML/SVG des Stats (hors-ligne)
│   │   ├── series.js       # Tomes vs séries : quand compter chaque tome, quand compter la série une fois
│   │   ├── dna.js, gaming.js, wrapup.js  # ADN lecteur, niveaux/séries/succès/quêtes, bilans des stories
│   ├── views/
│   │   ├── reading.js, library.js, stats.js, account-auth.js
│   │   ├── add-book.js     # Ajouter : vue et formulaire  (+ scanner.js, add-search.js)
│   │   └── book-modal.js   # Fiche livre  (+ book-sessions.js, book-summary.js, book-volumes.js)
│   ├── story-wrapup.js     # Stories du mois / de l'année
│   ├── export-cards.js     # ADN lecteur & stories 1080×1920
│   └── csv-import.js       # Import Goodreads / StoryGraph / Babelio / générique
├── scripts/                # dev-server, screenshots, stamp-version, dump-schema, check-syntax
├── tests/                  # Tests API & logique (PGlite derrière un faux endpoint Neon)
├── tests-e2e/              # Tests navigateur (Chrome installé, puppeteer-core)
└── branding/               # Logos sources (non déployés)
```

---

## ⚙️ Configuration du Worker

| Variable | Obligatoire | Rôle |
| --- | --- | --- |
| `DATABASE_URL` | **oui** | Base Neon (en **secret** Cloudflare : URL production sur Prod, URL preview sur Preview/Staging) |
| `JWT_SECRET` | **oui** | Secret de signature des sessions (32 caractères min.). À créer en **secret** Cloudflare. Le changer déconnecte tout le monde. |
| `SETUP_TOKEN` | non | Uniquement pour créer le compte propriétaire sur une base vide. |
| `GOOGLE_BOOKS_API_KEY` | recommandé | Métadonnées, tomes de séries et résumés Google Books. |
| `RESEND_API_KEY`, `RESEND_FROM` | non | Emails « mot de passe oublié » (expéditeur sur votre domaine). |
| `ALERT_EMAIL` | non | Adresse qui reçoit un e-mail à chaque erreur serveur inattendue (1 par type d'erreur et par heure, 10 par heure au maximum). Utilise `RESEND_API_KEY` / `RESEND_FROM`. Inactif si absent. À créer comme secret Cloudflare. |

Générer un secret : `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.

---

## 🧪 Développement local

```bash
npm install          # dépendances de dev uniquement (PGlite, puppeteer-core)
npm run dev          # http://localhost:8787 — vrai code API + base Postgres en mémoire
                     # compte démo : demo@statome.test / demo-statome-1
                     # clé Google Books locale (facultative) : GOOGLE_BOOKS_API_KEY=xxxx npm run dev
                     # ou ligne GOOGLE_BOOKS_API_KEY=xxxx dans un fichier .dev.vars (ignoré par git)
npm test             # tests API, migrations, logique (aucune donnée réelle touchée)
npm run e2e          # tests navigateur (avec `npm run dev` lancé à côté)
npm run check        # contrôle de syntaxe de tous les fichiers JS
npm run lint         # identifiants non définis (fonction renommée, import oublié…)
npm run schema       # régénère schema.sql après une nouvelle migration
node scripts/screenshots.js out/   # captures mobiles des écrans principaux
```

---

## 🔄 Déploiement (`staging` → `main`)

1. **Développement & recette** sur `staging`, déployée automatiquement par Cloudflare Workers Builds sur la preview (secret `DATABASE_URL` Preview).
2. **Mise en production** après validation : fusion fast-forward de `staging` vers `main`.
3. **Migrations** : appliquées automatiquement au premier appel API après déploiement (transaction + verrou ; idempotentes).
4. **Cache PWA** : automatique. Le build remplace `?v=dev` et le nom du cache du Service Worker par le hash du commit. Plus rien à incrémenter à la main.

---

## ✨ Fonctionnalités

- **Lecture** : chrono persistant Focus / Détente, pages / % liseuse / h:min audio, vitesse réelle, temps restant, date cible, sessions manuelles datées. Fonctionne hors-ligne : les sessions sont envoyées au retour du réseau.
- **Ajout rapide** : scan ISBN/ISSN, recherche par titre ou lien (Amazon, Audible, Kobo, Fnac…), classification automatique, détection des doublons, import CSV.
- **Bibliothèque** : livres, sagas (tomes manquants), radar des sorties, piocheur de PAL, prêts, relectures ; **séries manga/BD et magazines** suivis tome par tome / numéro par numéro.
- **Stats** : résumé, calendriers en couvertures, ADN lecteur, rythme, genres, notes (radar des 5 critères détaillés), stories partageables.
- **Compte** : export CSV/JSON, restauration de sauvegarde, sessions révocables, suppression complète du compte.

La CI GitHub (`.github/workflows/ci.yml`) lance `check`, `lint` et `test` à chaque push sur `main` / `staging` et sur chaque pull request.

**Avant une ouverture publique ou payante** : compléter `LEGAL_INFO` (éditeur, adresse, SIRET, contact) en haut de la section « Confidentialité & mentions légales » de `public/views/account-auth.js`. Tant qu'un champ est vide, la page affiche « à compléter ».

---

## 💾 Sauvegardes de la base (optionnel, recommandé avant d'ouvrir au public)

`.github/workflows/backup.yml` copie la base Neon **chaque nuit**, la **chiffre**, vérifie qu'elle se **restaure** dans une base jetable,
puis la garde 14 jours (onglet *Actions* → dernière exécution → *Artifacts*). Si la copie ou la restauration échoue, GitHub envoie un email.
Tant que les deux secrets n'existent pas, la tâche ne fait rien (elle apparaît en vert avec un message).

**Mise en route (une fois, 5 minutes) :**
1. Neon → ton projet → *Connection details* → décoche *Pooled connection* → copie l'adresse `postgresql://…`.
2. GitHub → ton dépôt → *Settings* → *Secrets and variables* → *Actions* → *New repository secret* :
   - `BACKUP_DATABASE_URL` : l'adresse copiée ;
   - `BACKUP_PASSPHRASE` : un mot de passe long (par exemple le résultat de `openssl rand -base64 32`). **Garde-le dans un gestionnaire de mots de passe** : sans lui, les sauvegardes sont illisibles.
3. Onglet *Actions* → *Sauvegarde nocturne* → *Run workflow* pour l'essayer tout de suite.

**Restaurer** (dans une base Neon vide) : télécharge le fichier `.dump.gpg`, puis
`gpg --decrypt statome-AAAA-MM-JJ.dump.gpg > statome.dump` et `pg_restore --no-owner --dbname "<adresse de la nouvelle base>" statome.dump`.

