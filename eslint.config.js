/**
 * ESLint — un seul objectif : attraper les identifiants non définis (`no-undef`) avant la mise en ligne,
 * par exemple un appel à une fonction renommée ou un import oublié (deux pannes réelles de décembre 2026).
 *
 * Le front (`public/`) charge des scripts classiques qui partagent la même portée globale : leurs déclarations
 * de premier niveau (`function x`, `const x`, `const { a, b } = …`) et les `window.x = …` sont donc collectées
 * ici et déclarées comme globales, pour que seul ce qui n'existe vraiment nulle part soit signalé.
 */
import fs from "node:fs";
import path from "node:path";
import globals from "globals";

// Variables locales inutilisées = code mort. Les fonctions de premier niveau des scripts du front sont partagées entre
// fichiers (portée globale) : seules les variables locales sont contrôlées (vars: "local").
const UNUSED = { vars: "local", args: "none", caughtErrors: "none", ignoreRestSiblings: true };

const FRONT_SCRIPTS = [
  "public/shared/taxonomy.js", "public/shared/text.js", "public/shared/utils.js", "public/shared/ui.js",
  "public/shared/series.js", "public/shared/share-list.js", "public/shared/dna.js", "public/shared/gaming.js", "public/shared/wrapup.js", "public/shared/charts.js", "public/shared/a11y.js",
  "public/app.js", "public/views/reading.js", "public/views/library.js", "public/views/library-share.js", "public/views/add-book.js", "public/views/scanner.js", "public/views/add-search.js",
  "public/views/stats.js", "public/views/book-modal.js", "public/views/book-sessions.js", "public/views/book-summary.js", "public/views/book-volumes.js", "public/views/account-auth.js", "public/views/onboarding.js",
  "public/export-cards.js", "public/story-wrapup.js", "public/csv-import.js"
];

function sharedFrontGlobals() {
  const names = new Set();
  for (const file of FRONT_SCRIPTS) {
    const src = fs.readFileSync(path.resolve(file), "utf8");
    for (const m of src.matchAll(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of src.matchAll(/^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of src.matchAll(/^(?:const|let|var)\s+\{([^}]+)\}\s*=/gm)) {
      for (const part of m[1].split(",")) {
        const name = part.split(":").pop().split("=")[0].trim();
        if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
      }
    }
    for (const m of src.matchAll(/\bwindow\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) names.add(m[1]);
  }
  return Object.fromEntries([...names].map((n) => [n, "writable"]));
}

export default [
  { ignores: ["node_modules/**", ".wrangler/**", "venv/**", ".streamlit/**", "public/zbar-wasm.js"] },
  {
    // Worker, API, scripts et tests : modules ES (Node + runtime Cloudflare)
    files: ["api/**/*.js", "worker.js", "inject-env.js", "scripts/**/*.js", "tests/**/*.js", "tests-e2e/**/*.js", "eslint.config.js"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node, ...globals.serviceworker, ...globals.browser }
    },
    rules: { "no-undef": "error", "no-unused-vars": ["error", UNUSED] }
  },
  {
    // Front : scripts classiques à portée globale partagée
    files: FRONT_SCRIPTS,
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "script",
      // Bibliothèque chargée à la demande : ZBar (public/zbar-wasm.js)
      globals: { ...globals.browser, ...sharedFrontGlobals(), zbarWasm: "readonly" }
    },
    rules: { "no-undef": "error", "no-unused-vars": ["error", UNUSED] }
  },
  {
    files: ["public/sw.js"],
    languageOptions: { ecmaVersion: 2023, sourceType: "script", globals: { ...globals.serviceworker } },
    rules: { "no-undef": "error", "no-unused-vars": ["error", UNUSED] }
  }
];
