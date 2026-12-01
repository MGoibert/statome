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
├── inject-env.js           # Build CI : variables par branche + tampon de version des assets
├── schema.sql              # Schéma complet GÉNÉRÉ (npm run schema)
├── api/
│   ├── index.js            # Routeur (bibliothèque, sessions, notes, tomes, sauvegardes…)
│   ├── auth.js             # Sessions révocables, rate limiting, mots de passe, administration
│   ├── db.js               # Client Neon HTTP, transactions, migrations, tomes (book_volumes)
│   ├── migrations.js       # Migrations SQL numérotées (ne jamais modifier une migration publiée)
│   ├── enrichment.js       # Cascade de métadonnées & résumés à la demande
│   └── ai-classifier.js    # Classification Llama + repli local
├── public/
│   ├── index.html, styles.css, sw.js, manifest.json, _headers (en-têtes de sécurité)
│   ├── app.js              # Noyau : état, synchro, file hors-ligne, vitesses, objectifs
│   ├── shared/
│   │   ├── taxonomy.js     # Genres, sous-genres, tropes, statuts (navigateur + Worker)
│   │   ├── text.js         # Outils texte communs (séries, résumés, normalisation) (navigateur + Worker)
│   │   ├── utils.js        # Utilitaires navigateur (XSS, dates, Apple Books FR)
│   │   └── ui.js           # Icônes SVG, toasts, boîtes de dialogue
│   ├── views/              # reading, library, add-book, stats, book-modal, account-auth
│   ├── export-cards.js     # ADN lecteur & stories 1080×1920
│   └── csv-import.js       # Import Goodreads / StoryGraph / Babelio / générique
├── scripts/                # dev-server, screenshots, stamp-version, dump-schema, check-syntax
├── tests/                  # Tests API & logique (PGlite derrière un faux endpoint Neon)
├── tests-e2e/              # Tests navigateur (Chrome installé, puppeteer-core)
└── branding/               # Logos sources (non déployés)
```

---

## ⚙️ Configuration du Worker

| Variable | Où la définir | Obligatoire | Rôle |
| --- | --- | --- | --- |
| `DATABASE_URL` / `PREVIEW_DATABASE_URL` | Variables **de build** | oui | Bases Neon production / preview, choisie au build selon la branche. Les previews partagent les secrets d'exécution de la production : c'est cette injection qui isole la base de staging. |
| `JWT_SECRET` | **Runtime**, type Secret | **oui** | Signature des sessions (32 caractères min.). Le changer déconnecte tout le monde. |
| `GOOGLE_BOOKS_API_KEY` | **Runtime**, type Secret | recommandé | Métadonnées, tomes de séries et résumés Google Books. |
| `RESEND_API_KEY` | **Runtime**, type Secret | non | Emails « mot de passe oublié ». |
| `RESEND_FROM` | Variables de build | non | Adresse d'expédition (pas un secret). |
| `SETUP_TOKEN` | Runtime, type Secret | non | Uniquement pour créer le compte propriétaire sur une base vide. |

Les secrets d'exécution ne sont jamais écrits dans le code construit ni dans `wrangler.toml` (`inject-env.js` n'injecte que la base et l'adresse d'expédition). Les journaux d'erreurs sont visibles dans Cloudflare → Workers → statome → **Observability**.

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

1. **Développement & recette** sur `staging`, déployée automatiquement par Cloudflare Workers Builds sur la preview (base `PREVIEW_DATABASE_URL`).
2. **Mise en production** après validation : fusion fast-forward de `staging` vers `main`.
3. **Migrations** : appliquées automatiquement au premier appel API après déploiement (transaction + verrou ; idempotentes).
4. **Cache PWA** : automatique. Le build remplace `?v=dev` et le nom du cache du Service Worker par le hash du commit. Plus rien à incrémenter à la main.

---

## ✨ Fonctionnalités

- **Lecture** : chrono persistant Focus / Détente, pages / % liseuse / h:min audio, vitesse réelle, temps restant, date cible, sessions manuelles datées. Fonctionne hors-ligne : les sessions sont envoyées au retour du réseau.
- **Ajout rapide** : scan ISBN/ISSN, recherche par titre ou lien (Amazon, Audible, Kobo, Fnac…), classification automatique, détection des doublons, import CSV.
- **Bibliothèque** : livres, sagas (tomes manquants), radar des sorties, piocheur de PAL, prêts, relectures ; **séries manga/BD et magazines** suivis tome par tome / numéro par numéro.
- **Stats** : résumé, calendriers en couvertures, ADN lecteur, rythme, genres, notes (radar 6 critères), stories partageables.
- **Compte** : export CSV/JSON, restauration de sauvegarde, sessions révocables, suppression complète du compte.

La CI GitHub (`.github/workflows/ci.yml`) lance `check`, `lint` et `test` à chaque push sur `main` / `staging` et sur chaque pull request.
