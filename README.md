# 📖 StaTome — Application Mobile-First de Suivi & Analyse de Lecture

**StaTome** (*by TomeFab*) est une Progressive Web App (PWA) rapide, privée et sans publicité conçue comme un véritable « Strava de la lecture ».

---

## 🏗️ Architecture Technique

Stack 100 % serverless, légère et sans framework lourd :

- **Hébergement & API** : **Cloudflare Workers** (`worker.js` sert à la fois les assets statiques PWA et l'API `/api`).
- **Base de données** : **Neon PostgreSQL** interrogée directement en HTTP SQL sans dépendance externe (`api/db.js`).
- **Classification littéraire IA** : **Cloudflare Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) avec taxonomie unifiée (10 genres, 93 sous-genres, 71 tropes) et cache partagé inter-utilisateurs (`catalog_cache`).
- **Scanner code-barres vidéo** : **ZBar C++ WebAssembly** (`zbar.wasm`, chargé à la demande) + `BarcodeDetector` natif (EAN-13 livres, ISSN `977...` et codes kiosque FR `378...`).
- **Front-end Local-First** : Vanilla JS + CSS moderne + Service Worker Cache-First (`public/sw.js`).

```plaintext
app_suivi_lecture/
├── worker.js                   # Point d'entrée Cloudflare Worker (/api, /api/cover-proxy & static assets)
├── wrangler.toml               # Configuration Cloudflare Workers + binding Workers AI (prod & previews)
├── inject-env.js               # Injection des variables d'environnement au build CI (prod vs staging)
├── build-env.js                # Constantes d'environnement générées au build (vides par défaut dans Git)
├── api/
│   ├── index.js                # Routeur principal API (CRUD livres, sessions, notes, sagas & cache)
│   ├── db.js                   # Client Neon HTTP SQL, migrations douces & normalisation des lignes
│   ├── auth.js                 # Auth Scrypt + HMAC timing-safe, reset email Resend & admin Bêta
│   ├── enrichment.js           # Cascade métadonnées : BnF SRU UNIMARC, Goodreads, OpenLibrary, Google Books
│   └── ai-classifier.js        # Classification Llama 3.3 70B + Plan B local aligné sur shared/taxonomy.js
└── public/
    ├── index.html              # Shell HTML PWA mobile-first
    ├── styles.css              # Design system sombre (Midnight Slate & Indigo)
    ├── sw.js                   # Service Worker (Cache-First sur assets versionnés, Network-First sur HTML)
    ├── shared/
    │   ├── taxonomy.js         # Source unique de vérité (Genres, Sous-genres, Tropes, Statuts, Formats)
    │   └── utils.js            # Échappement XSS, dates locales, formats, normalisation & chargement dynamique
    ├── app.js                  # Noyau central (État global, Cache Local-First, Sync Neon, Vitesses & Objectifs)
    ├── views/
    │   ├── reading.js          # Vue 1 : Mode Lecture Zen & Chronomètre Focus / Détente
    │   ├── library.js          # Vue 2 : Bibliothèque, Sagas, Piocheur PAL & Radar des Sorties VF
    │   ├── add-book.js         # Vue 3 : Scanner ZBar WASM, Recherche rapide & Ajout compact
    │   ├── stats.js            # Vue 4 : Statistiques analytiques & Graphiques Plotly lazy
    │   ├── book-modal.js       # Vue 5 : Fiche Livre épurée, Résumé FR, Évaluation 6 critères & Revues
    │   └── account-auth.js     # Vue 6 : Authentification, Mon Compte, Retours Bêta, Exports CSV/JSON & Admin
    ├── export-cards.js         # Analyseur ADN Lecteur & générateur de Stories HD 1080×1920
    ├── csv-import.js           # Import CSV 1-clic (Goodreads, StoryGraph, Babelio & générique)
    ├── zbar-wasm.js / zbar.wasm # Décodeur code-barres C++ compilé en WebAssembly (chargé à la demande)
    └── manifest.json / logo.png # Manifeste et icône d'installation PWA (iOS & Android)
```

---

## 🔄 Workflow de Déploiement (`staging` → `main`)

1. **Développement & recette** sur la branche **`staging`** → déployée automatiquement par Cloudflare Workers Builds sur l'environnement de prévisualisation (`staging-statome`, isolé sur sa base `PREVIEW_DATABASE_URL`).
2. **Mise en production** uniquement après validation sur `staging` : fusion fast-forward de `staging` vers **`main`** puis retour immédiat sur `staging`.
3. **Cache PWA** : à chaque modification d'un fichier dans `public/`, incrémenter le numéro `?v=XX` dans `public/index.html` et `CACHE_NAME` / `STATIC_ASSETS` dans `public/sw.js` (et l'appel lazy `zbar-wasm.js?v=XX` dans `public/app.js`).

---

## ✨ Fonctionnalités Principales

- **Mode Lecture Zen** : chronomètre persistant *Focus* vs *Détente*, suivi pages / `%` liseuse / `h:min` livre audio, vitesse réelle (`p/h`), temps restant estimé et planificateur de date cible.
- **Ajout ultra-rapide** : scan vidéo ISBN/ISSN, recherche par titre ou lien (Amazon, Audible, Kobo, Fnac, Goodreads), classification automatique genre/sous-genres/tropes par Llama 3.3 70B, détection des doublons.
- **Bibliothèque & Sagas** : switch `Mes Livres` / `Mes Sagas` (tomes manquants + rappel des notes des tomes précédents), tri multi-critères, filtres Genre / Sous-genre / Trope, suivi des prêts, mode relecture, Piocheur de PAL et gestionnaire dédié de **Magazines & Revues** (numéros, Hors-Séries, alertes de parution).
- **Statistiques & Exports Story** : calendriers en couvertures (Semainier, Mensuel, Annuel), **ADN Lecteur**, graphiques Plotly chargés à la demande, évaluation sur 6 critères (Radar) et exports PNG 1080×1920 prêts à partager.
