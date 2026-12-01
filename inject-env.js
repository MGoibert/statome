import fs from "node:fs";
import { stampVersion } from "./scripts/stamp-version.js";

const branch = process.env.WORKERS_CI_BRANCH || "";
const isPreviewBranch = Boolean(branch && branch !== "main");

/*
 * Seule la BASE est choisie au build, et c'est voulu : les previews Cloudflare (branche `staging`) partagent les
 * secrets d'exécution du Worker de production. Injecter ici PREVIEW_DATABASE_URL est ce qui garantit que la preview
 * ne touche JAMAIS la base de production.
 *
 * Les clés d'API (GOOGLE_BOOKS_API_KEY, RESEND_API_KEY) et JWT_SECRET ne passent PLUS par ici : ce sont des secrets
 * d'exécution (Cloudflare → Worker → Settings → Variables and Secrets → type « Secret »), chiffrés et jamais écrits
 * dans le code construit ni dans wrangler.toml.
 */
const dbUrl = isPreviewBranch
  ? (process.env.PREVIEW_DATABASE_URL || process.env.DATABASE_URL || "")
  : (process.env.DATABASE_URL || "");
const resendFrom = process.env.RESEND_FROM || ""; // adresse d'expédition : pas un secret

fs.writeFileSync(
  "build-env.js",
  `export const BUILD_DATABASE_URL = ${JSON.stringify(dbUrl)};\nexport const BUILD_RESEND_FROM = ${JSON.stringify(resendFrom)};\n`,
  "utf8"
);

// Injecte aussi la base dans wrangler.toml (sans doublon si appelé 2x), y compris [previews.vars] pour la preview.
if (dbUrl && fs.existsSync("wrangler.toml")) {
  const currentToml = fs.readFileSync("wrangler.toml", "utf8");
  if (!currentToml.includes("[vars]")) {
    let extra = `\n[vars]\nDATABASE_URL = ${JSON.stringify(dbUrl)}\n`;
    if (resendFrom) extra += `RESEND_FROM = ${JSON.stringify(resendFrom)}\n`;
    if (isPreviewBranch && !currentToml.includes("[previews.vars]")) {
      extra += `\n[previews.vars]\nDATABASE_URL = ${JSON.stringify(dbUrl)}\n`;
      if (resendFrom) extra += `RESEND_FROM = ${JSON.stringify(resendFrom)}\n`;
    }
    fs.appendFileSync("wrangler.toml", extra, "utf8");
  }
}

console.log(
  `build-env.js generated (branch=${branch || "local"}, mode=${isPreviewBranch ? "PREVIEW" : "PROD"}, db_present=${Boolean(dbUrl)})`
);

// Cache-busting : version des assets = hash court du commit déployé (ou horodatage hors CI)
const buildVersion = stampVersion(".", (process.env.WORKERS_CI_COMMIT_SHA || "").slice(0, 8) || Date.now().toString(36));
console.log(`assets stamped with version ${buildVersion}`);
