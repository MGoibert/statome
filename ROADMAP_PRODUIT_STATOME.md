# 📖 StaTome — Roadmap & Idées Produit

> **Positionnement actuel** : Un véritable « Strava / tableau de bord analytique de la lecture » — rapide sur mobile, sans pub, privé, avec scan code-barres ZBar, suivi Focus vs Détente, évaluation sur 6 critères, sous-genres précis, PAL mensuelle et statistiques avancées.

---

## 🎯 P1 — Indispensables avant le lancement payant (Adoption & Support)

- [x] **Import CSV en 1 clic (Goodreads / StoryGraph / Babelio / générique)** *(livré — auto-détection encodage & séparateur, dédoublonnage, guide export intégré, enrichissement progressif couvertures/genres dans `👤 Mon Compte`)*
- [x] **Mot de passe oublié & gestion du mot de passe** *(livré — changement dans `👤 Mon Compte` + réinitialisation par code 6 chiffres via Resend sur l'écran de connexion)*

---

## 🔥 P2 — Rétention quotidienne (Donner envie d'ouvrir l'app chaque soir)

- [x] **Objectifs de lecture personnalisables** *(livré — Livres/Pages/Temps × Jour/Semaine/Mois/An + Pace Tracker)*
- [x] **Séries de lecture (Streaks 🔥 / 🌿 Hebdo bienveillant) & Défis thématiques** *(livré)*

---

## 🚀 P3 — Croissance organique & Viralité (Bookstagram / BookTok)

- [x] **Exports visuels « Story-Ready » en 1 clic** *(livré — Carrousel Bilan 4 slides swipable, Calendrier mensuel en couvertures, Fiche Avis + Radar 6 critères, Cartes Citations & Carte ADN, 1080×1920 PNG + partage natif)*

---

## 🌟 P3 bis — Facteurs différenciants exclusifs (Introuvables chez les concurrents)

- [x] **🧬 Analyseur de Profil Lecteur complet (« ADN StaTome »)** *(livré — onglet `Stats → 🧬 Mon ADN` : archétype, moteurs de coups de cœur, dynamique Début/Milieu/Fin, habitudes horaires, empreinte genres/DNF et thèmes récurrents des notes)*
- [x] **⏱️ Temps restant personnalisé (Focus / Détente) & Planificateur Date Cible** *(livré)*
- [x] **💶 Coût par heure de plaisir (€/heure)** *(livré)*
- [x] **🎲 Piocheur de PAL (Mood Picker intelligent)** *(livré)*
- [x] **🐉 Tableau de bord « Mes Sagas » & Anti-trou de mémoire** *(livré)*

---

## ✨ P4 — Confort & Usages avancés de lecteurs passionnés

- [x] **Mode Relecture (Rereads)** *(livré — bouton `🔁 Relire ce livre` sur les livres terminés, archivage auto des lectures précédentes sans écraser date ni note, badge `🔁 Relecture #2`)*
- [x] **Suivi des prêts de livres** *(livré — `🤝 Prêté à ... depuis le ...` + bouton `✅ Marquer rendu` dans Fiche Livre, badge en Bibliothèque + filtre dynamique `🤝 Prêtés`)*
- [x] **Meilleure gestion des Livres Audio (Audiobooks)** *(livré — durée totale en `h/min`, suivi en heures/minutes ou `%`, exclu de la vitesse Focus `pages/h`)*
- [x] **Ajout ultra-rapide pour Liseuses (Kindle / Kobo / Vivlio) & Audiobooks (sans code-barres)** *(livré — 3 pastilles format, autocomplétion visuelle FR instantanée avec couvertures, collage de lien Amazon/Kindle/Audible/Kobo/Fnac/Goodreads ; suivi `%` sur liseuse)*
- [x] **Support des Magazines & Revues (ex. *Fluide Glacial*, *Bifrost*, *Métal Hurlant*, *Science & Vie*)** *(livré — 1 fiche-revue unique avec gestionnaire de numéros & Hors-Séries, ajout par plage, genre `Presse & Magazines`, recherche BnF périodiques, scan `977...` ISSN + `378...` kiosque FR, détection auto de la périodicité & du dernier numéro paru + alertes nouveau numéro)*

---

## 🔮 P4 bis — Veille Sorties & Découverte

- [x] **Radar « Prochaines sorties de mes Sagas & Auteurs suivis »** *(livré — vue `📚 Biblio → 📅 Sorties` : détection auto des précommandes VF et suites de sagas / nouveautés des 18 derniers mois sur Apple Books FR, suivi manuel d'auteurs `🔔`, résumés FR intégrés et ajout 1 clic en Wishlist / À lire)*
- [ ] **Alertes proactives de sorties**
  - Email récapitulatif opt-in (hebdo ou mensuel) via **Resend** + **Cron Trigger Cloudflare Workers** (gratuit, plus fiable sur iOS que les push PWA).
- [ ] **Découverte : « Sorties les plus attendues » & « Recommandées pour toi »**
  - Croisement des sorties à venir avec l'**ADN StaTome** du lecteur (genres, sous-genres, tropes et auteurs coups de cœur).
  - Sources propres envisagées (sans scraping Goodreads/Babelio) : **API GraphQL Hardcover.app** (livres à paraître triés par nombre de « Want to Read »), **Apple Marketing Tools RSS FR** + **Apple Books FR**, et à terme signal communautaire anonyme des **Wishlists StaTome**.

---

## 💳 P5 — Monétisation & Professionnalisation (TomeFab)

- [ ] **Nom de domaine dédié** (ex. `statome.app` ou `app.tomefab.io`) relié au Worker Cloudflare.
- [ ] **Offre Freemium / Premium + paiement Stripe**
  - *Gratuit* : bibliothèque illimitée + scan + suivi de lecture + stats de base (recommandation de l'audit : ne pas plafonner le nombre de livres).
  - *Premium* : livres illimités, statistiques avancées complètes, export CSV, cartes bilan partageables, relectures & prêts.

---

## 🛠️ Fait suite à l'audit du 30/11/2026 (branche `staging`)

- [x] Sécurité : sessions révocables, rôle admin lu en base, proxy de couvertures restreint, rate limiting, en-têtes de sécurité.
- [x] Fiabilité : file d'attente hors-ligne, migrations SQL versionnées (`schema.sql`), tests automatisés (API, migrations, navigateur).
- [x] Sources : fin du scraping Goodreads, résumés affichés à la demande avec leur source.
- [x] Mangas / BD / magazines : table `book_volumes` (un tome ou numéro par ligne).
- [x] Interface : icônes SVG, Stats « Résumé », fiche et compte simplifiés, restauration de sauvegarde JSON.
- [x] Qualité : lint des identifiants non définis et du code mort, CI GitHub, validation serveur, plafonds par compte, erreurs visibles, bannière de nouvelle version.
- [x] Hors-ligne complet : sessions, notes et ajout de livre ; corrections de session / note ; carnet de citations ; graphiques sans bibliothèque externe.
- [x] Mangas / BD : le tome pour la quantité, la série pour les goûts (réglage de l'objectif).
- [ ] Paiement (Lemon Squeezy + webhook) et offre Gratuit / Premium appliquée côté serveur.
- [ ] Inscription libre avec vérification d'email + Cloudflare Turnstile.
- [x] Sauvegarde nocturne chiffrée de Neon avec test de restauration (GitHub Actions ; à activer avec les secrets, voir README).
- [ ] Suivi des erreurs et alerte de disponibilité (Workers Logs activés ; alertes à configurer).
- [x] Page de confidentialité et mentions légales dans l'app (à compléter : adresse, contact, SIRET).
- [ ] CGU et CGV.
- [ ] Rappels (email hebdomadaire), dimension sociale légère, thème clair, anglais.

---

## 💬 Questions à poser aux bêta-testeurs (après 1 semaine d'usage)

1. *« Qu'est-ce qui t'a le plus plu ou donné envie de rouvrir l'app ? »*
2. *« Qu'est-ce qui t'a agacé(e) ou manqué le plus cette semaine ? »*
3. *« Si l'app devenait payante demain, quelle fonctionnalité te ferait dire oui sans hésiter ? »*
