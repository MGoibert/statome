import fs from "node:fs";
import { stampVersion } from "./scripts/stamp-version.js";

const branch = process.env.WORKERS_CI_BRANCH || "";
const isPreviewBranch = Boolean(branch && branch !== "main");

// En Preview (toute branche autre que main), on utilise PREVIEW_DATABASE_URL
// (ou DATABASE_URL de l'onglet Previews Base) pour ne jamais toucher à la Prod.
const dbUrl = isPreviewBranch
  ? (process.env.PREVIEW_DATABASE_URL || process.env.DATABASE_URL || "")
  : (process.env.DATABASE_URL || "");
const googleBooksApiKey = process.env.GOOGLE_BOOKS_API_KEY || "";
const resendApiKey = process.env.RESEND_API_KEY || "";
const resendFrom = process.env.RESEND_FROM || "";

fs.writeFileSync(
  "build-env.js",
  `export const BUILD_DATABASE_URL = ${JSON.stringify(dbUrl)};\nexport const BUILD_GOOGLE_BOOKS_API_KEY = ${JSON.stringify(googleBooksApiKey)};\nexport const BUILD_RESEND_API_KEY = ${JSON.stringify(resendApiKey)};\nexport const BUILD_RESEND_FROM = ${JSON.stringify(resendFrom)};\n`,
  "utf8"
);

// Injecte aussi dans wrangler.toml (sans doublon si appelé 2x) et inclut [previews.vars] pour `wrangler preview`.
if (dbUrl && fs.existsSync("wrangler.toml")) {
  const currentToml = fs.readFileSync("wrangler.toml", "utf8");
  if (!currentToml.includes("[vars]")) {
    let extra = `\n[vars]\nDATABASE_URL = ${JSON.stringify(dbUrl)}\n`;
    if (googleBooksApiKey) extra += `GOOGLE_BOOKS_API_KEY = ${JSON.stringify(googleBooksApiKey)}\n`;
    if (resendApiKey) extra += `RESEND_API_KEY = ${JSON.stringify(resendApiKey)}\n`;
    if (resendFrom) extra += `RESEND_FROM = ${JSON.stringify(resendFrom)}\n`;
    if (isPreviewBranch && !currentToml.includes("[previews.vars]")) {
      extra += `\n[previews.vars]\nDATABASE_URL = ${JSON.stringify(dbUrl)}\n`;
      if (googleBooksApiKey) extra += `GOOGLE_BOOKS_API_KEY = ${JSON.stringify(googleBooksApiKey)}\n`;
      if (resendApiKey) extra += `RESEND_API_KEY = ${JSON.stringify(resendApiKey)}\n`;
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
