import { stampVersion } from "./scripts/stamp-version.js";

// Cache-busting : version des assets = hash court du commit déployé (ou horodatage hors CI)
// Les secrets (DATABASE_URL, JWT_SECRET, GOOGLE_BOOKS_API_KEY, RESEND_API_KEY) sont lus directement
// depuis les Secrets chiffrés Cloudflare à l'exécution (`env`), jamais écrits au build.
const buildVersion = stampVersion(".", (process.env.WORKERS_CI_COMMIT_SHA || "").slice(0, 8) || Date.now().toString(36));
console.log(`assets stamped with version ${buildVersion}`);
