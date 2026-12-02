/**
 * Alerte par e-mail quand une erreur serveur inattendue survient (réponse 500).
 *
 * Inactive tant que le secret `ALERT_EMAIL` (adresse de réception) n'est pas défini dans Cloudflare.
 * Envoi via Resend (même clé et même expéditeur que « mot de passe oublié »).
 *
 * Garde-fous :
 *  - un seul e-mail par type d'erreur et par heure, et 10 e-mails par heure au maximum, tous types confondus
 *    (compteurs en base ; si la base est justement en panne, repli sur une mémoire locale) ;
 *  - aucune donnée d'utilisateur dans le message : ni corps de requête, ni jeton, ni valeur SQL.
 *    Pour une erreur de programmation JavaScript on joint le message technique ; pour le reste, seulement le nom et le code.
 */
import { isRateLimitedDb } from "./auth.js";

const PER_KIND_PER_HOUR = 1;
const GLOBAL_PER_HOUR = 10;
const HOUR = 3600;

// Repli si la base est indisponible : { clé -> nombre d'envois } remis à zéro toutes les heures (par instance du Worker)
let localWindowStart = 0;
const localCounts = new Map();
function localLimited(key, max) {
  const now = Date.now();
  if (now - localWindowStart > HOUR * 1000) { localWindowStart = now; localCounts.clear(); }
  const n = (localCounts.get(key) || 0) + 1;
  localCounts.set(key, n);
  return n > max;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function shortHash(s) {
  let h = 5381;
  for (const ch of String(s)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/** Description sans donnée personnelle. */
export function describeError(err) {
  const name = String((err && err.name) || "Error");
  const jsBug = err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError;
  const message = jsBug || name === "ConfigError" ? String((err && err.message) || "").replace(/\s+/g, " ").slice(0, 300) : "";
  const code = err && err.code ? String(err.code).slice(0, 20) : "";
  const stack = jsBug && err.stack
    ? String(err.stack).split("\n").slice(1, 4).map((l) => l.trim().replace(/\(.*[\\/]/, "(")).join("\n")
    : "";
  return { name, message, code, stack };
}

/**
 * Envoie l'alerte si elle est activée et pas déjà envoyée récemment. Ne lève jamais d'erreur.
 * @returns {Promise<boolean>} true si un e-mail a été (ou va être) envoyé
 */
export async function sendErrorAlert({ env, connStr, action, err, ctx = null }) {
  try {
    const to = String((env && env.ALERT_EMAIL) || "").trim();
    const resendKey = String((env && env.RESEND_API_KEY) || "");
    if (!to || !resendKey) return false;

    const d = describeError(err);
    const kind = `${String(action || "?").slice(0, 40)}|${d.name}|${d.message.slice(0, 80)}`;
    const key = `alert:${shortHash(kind)}`;

    let limited;
    try {
      limited = (await isRateLimitedDb(connStr, key, PER_KIND_PER_HOUR, HOUR)) || (await isRateLimitedDb(connStr, "alert:global", GLOBAL_PER_HOUR, HOUR));
    } catch {
      limited = localLimited(key, PER_KIND_PER_HOUR) || localLimited("alert:global", GLOBAL_PER_HOUR);
    }
    if (limited) return false;

    const from = String((env && env.RESEND_FROM) || "").trim() || "StaTome <onboarding@resend.dev>";
    const lines = [
      ["Action", String(action || "inconnue")],
      ["Erreur", d.name + (d.code ? ` (${d.code})` : "")],
      d.message ? ["Message", d.message] : null,
      d.stack ? ["Trace", d.stack] : null,
      ["Heure (UTC)", new Date().toISOString()]
    ].filter(Boolean);
    const html = `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:20px;">
      <h3 style="margin:0 0 12px;">Erreur serveur StaTome</h3>
      ${lines.map(([k, v]) => `<p style="margin:6px 0;"><b>${esc(k)}</b> : <span style="white-space:pre-wrap;font-family:monospace;">${esc(v)}</span></p>`).join("")}
      <p style="font-size:12px;color:#64748b;margin-top:16px;">Un seul e-mail par type d'erreur et par heure. Détails : Cloudflare → Workers → statome → Observability.</p>
    </div>`;
    const sending = fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: `[StaTome] Erreur serveur : ${String(action || "inconnue").slice(0, 40)}`, html })
    }).catch(() => null);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(sending);
    else await sending;
    return true;
  } catch {
    return false;
  }
}
