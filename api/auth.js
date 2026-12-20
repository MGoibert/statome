/**
 * StaTome API — Authentification, sessions révocables, limitation de débit & administration Bêta.
 *
 * Token = `base64url(payload).signature` (HMAC-SHA256). Le payload ne contient que l'identifiant,
 * la version de session (`tv`) et les dates : le rôle admin et le plan sont toujours relus en base.
 * Incrémenter `users.token_version` révoque toutes les sessions de l'utilisateur.
 */
import crypto from "node:crypto";
import { Buffer } from "node:buffer";
import { neonQuery, neonTransaction, ensureSchema, pgBool, pgTimestampIso } from "./db.js";

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 256;
const TOKEN_TTL_MS = 180 * 86400 * 1000;
const TOKEN_REFRESH_AFTER_MS = 7 * 86400 * 1000;

function escapeEmailHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function httpError(status, message) {
  return { status, data: { ok: false, error: message } };
}

// ------------------------------------------
// Mots de passe
// ------------------------------------------
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

// Empreinte factice : un email inconnu coûte le même calcul qu'un vrai, pour ne pas révéler son existence par le temps de réponse
const DUMMY_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;

export function verifyPassword(password, storedHash) {
  if (String(password || "").length > MAX_PASSWORD_LENGTH) return false;
  if (!storedHash || !storedHash.includes(":")) storedHash = DUMMY_HASH;
  const [salt, key] = storedHash.split(":");
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function passwordProblem(password) {
  const p = String(password || "");
  if (p.length < MIN_PASSWORD_LENGTH) return `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`;
  if (p.length > MAX_PASSWORD_LENGTH) return `Le mot de passe ne doit pas dépasser ${MAX_PASSWORD_LENGTH} caractères.`;
  if (/^(.)\1+$/.test(p) || /^(12345678|123456789|azertyui|azertyuiop|password1?|motdepasse1?|statome1?)$/i.test(p)) return "Ce mot de passe est trop simple.";
  return "";
}

// ------------------------------------------
// Tokens de session
// ------------------------------------------
export class ConfigError extends Error {}

/**
 * Clé de signature : dérivée de `JWT_SECRET` ET de l'hôte de la base,
 * pour qu'un token de la preview ne soit jamais valable en production (et inversement).
 */
/** Empreinte du code à 6 chiffres : HMAC avec la clé du serveur (inutilisable sans elle, même si la base fuitait). */
function resetCodeHash(code, connStr, env) {
  return crypto.createHmac("sha256", getSigningKey(connStr, env)).update(`reset:${code}`).digest("hex");
}

function getSigningKey(connStr, env = {}) {
  const secret = (env && env.JWT_SECRET) || "";
  if (secret.length < 32) {
    throw new ConfigError("JWT_SECRET manquant ou trop court (32 caractères minimum) dans la configuration du Worker.");
  }
  let dbHost = "";
  try { dbHost = new URL(connStr).hostname; } catch {}
  return crypto.createHash("sha256").update(`statome-session:${secret}:${dbHost}`).digest();
}

export function createAuthToken(user, connStr, env = {}) {
  const now = Date.now();
  const payload = { uid: Number(user.id), tv: Number(user.token_version || 0), iat: now, exp: now + TOKEN_TTL_MS };
  const b64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningKey(connStr, env)).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

/** Vérifie la signature et l'expiration (sans accès base). Renvoie le payload ou null. */
export function decodeAuthToken(token, connStr, env = {}) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [b64, sig] = token.split(".");
  if (!b64 || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", getSigningKey(connStr, env)).update(b64).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
    if (!payload.uid || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function publicUser(row) {
  return {
    uid: Number(row.id),
    email: row.email,
    name: row.display_name || String(row.email || "").split("@")[0],
    admin: pgBool(row.is_admin),
    plan: row.plan || "beta"
  };
}

/**
 * Authentifie une requête : signature + expiration + version de session + utilisateur toujours existant.
 * Renvoie `{ user, payload }` ou null.
 */
export async function authenticateRequest(token, connStr, env = {}) {
  const payload = decodeAuthToken(token, connStr, env);
  if (!payload) return null;
  const rows = await neonQuery(
    connStr,
    "SELECT id, email, display_name, is_admin, plan, token_version FROM users WHERE id = $1 LIMIT 1",
    [Number(payload.uid)]
  );
  const row = rows[0];
  if (!row || Number(row.token_version || 0) !== Number(payload.tv || 0)) return null;
  return { user: publicUser(row), row, payload };
}

/** Renvoie un nouveau token si l'actuel a plus de 7 jours (session glissante), sinon null. */
export function maybeRefreshToken(auth, connStr, env) {
  if (!auth || !auth.payload || Date.now() - Number(auth.payload.iat || 0) < TOKEN_REFRESH_AFTER_MS) return null;
  return createAuthToken(auth.row, connStr, env);
}

export function extractToken(headers) {
  const authHeader = (headers && (headers["authorization"] || headers["x-auth-token"])) || "";
  if (authHeader.startsWith("Bearer ")) return authHeader.slice(7).trim();
  return authHeader.trim();
}

function sessionResponse(row, connStr, env) {
  return { status: 200, data: { ok: true, token: createAuthToken(row, connStr, env), user: publicUser(row) } };
}

// ------------------------------------------
// Limitation de débit (fenêtre fixe, stockée en base)
// ------------------------------------------
/**
 * Incrémente le compteur `key` et renvoie true si la limite `max` est dépassée sur la fenêtre `windowSec`.
 */
export async function isRateLimitedDb(connStr, key, max, windowSec) {
  const rows = await neonQuery(
    connStr,
    `INSERT INTO auth_rate_limits (key, hits, window_start) VALUES ($1, 1, NOW())
     ON CONFLICT (key) DO UPDATE SET
       hits = CASE WHEN auth_rate_limits.window_start < NOW() - make_interval(secs => $2) THEN 1 ELSE auth_rate_limits.hits + 1 END,
       window_start = CASE WHEN auth_rate_limits.window_start < NOW() - make_interval(secs => $2) THEN NOW() ELSE auth_rate_limits.window_start END
     RETURNING hits`,
    [String(key).slice(0, 200), windowSec]
  );
  return Number((rows[0] && rows[0].hits) || 0) > max;
}

function clientIp(headers) {
  return (headers && (headers["cf-connecting-ip"] || headers["x-real-ip"])) || "unknown";
}

export const isRateLimited = isRateLimitedDb;

const TOO_MANY = httpError(429, "Trop de tentatives. Patiente quelques minutes avant de réessayer.");

// ------------------------------------------
// Réglages Bêta
// ------------------------------------------
export async function getBetaSettings(connStr) {
  const rows = await neonQuery(connStr, "SELECT * FROM app_settings WHERE id = 1").catch(() => []);
  const s = rows[0];
  return {
    beta_open: s ? pgBool(s.beta_open) : false,
    invite_code: String((s && s.invite_code) || "").trim(),
    max_users: Number((s && s.max_users) || 10)
  };
}

/** Provenance déclarée par le lien d'arrivée (« ?src=insta ») : mot court, sinon rien. */
export function cleanSignupSource(raw) {
  const s = String(raw || "").trim().toLowerCase();
  return /^[a-z0-9_-]{1,24}$/.test(s) ? s : null;
}

/**
 * Parcours des comptes inscrits depuis le début de la mesure : premier livre, première session, retour le lendemain
 * (J+1) et retour après une semaine (au moins une ouverture à partir du 7e jour). Les comptes administrateur sont exclus.
 * « eligible » : comptes assez anciens pour que la question ait un sens.
 */
async function entryCohorts(connStr) {
  const rows = await neonQuery(
    connStr,
    `WITH start AS (SELECT MIN(day) AS first_day FROM user_activity_days)
     SELECT COALESCE(u.signup_source, 'direct') AS source,
            COUNT(*) AS accounts,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM books b WHERE b.user_id = u.id)) AS with_book,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM reading_sessions s WHERE s.user_id = u.id)) AS with_session,
            COUNT(*) FILTER (WHERE u.installed_at IS NOT NULL) AS installed,
            COUNT(*) FILTER (WHERE (u.created_at AT TIME ZONE 'UTC')::date + 1 < (NOW() AT TIME ZONE 'UTC')::date) AS d1_eligible,
            COUNT(*) FILTER (WHERE (u.created_at AT TIME ZONE 'UTC')::date + 1 < (NOW() AT TIME ZONE 'UTC')::date
              AND EXISTS (SELECT 1 FROM user_activity_days a WHERE a.user_id = u.id AND a.day = (u.created_at AT TIME ZONE 'UTC')::date + 1)) AS d1,
            COUNT(*) FILTER (WHERE (u.created_at AT TIME ZONE 'UTC')::date + 7 <= (NOW() AT TIME ZONE 'UTC')::date) AS d7_eligible,
            COUNT(*) FILTER (WHERE (u.created_at AT TIME ZONE 'UTC')::date + 7 <= (NOW() AT TIME ZONE 'UTC')::date
              AND EXISTS (SELECT 1 FROM user_activity_days a WHERE a.user_id = u.id AND a.day >= (u.created_at AT TIME ZONE 'UTC')::date + 7)) AS d7
     FROM users u, start
     WHERE u.is_admin IS NOT TRUE AND start.first_day IS NOT NULL AND (u.created_at AT TIME ZONE 'UTC')::date >= start.first_day
     GROUP BY 1
     ORDER BY 2 DESC`
  );
  return rows.map((r) => ({
    source: r.source,
    accounts: Number(r.accounts), with_book: Number(r.with_book), with_session: Number(r.with_session), installed: Number(r.installed),
    d1: Number(r.d1), d1_eligible: Number(r.d1_eligible), d7: Number(r.d7), d7_eligible: Number(r.d7_eligible)
  }));
}

/**
 * Actions publiques (hors session). Retourne `null` si l'action ne relève pas du pré-auth.
 */
export async function handlePublicAuthAction({ action, connStr, headers, body, env }) {
  if (!["auth_status", "auth_setup", "auth_login", "auth_forgot_request", "auth_forgot_confirm", "auth_register"].includes(action)) {
    return null;
  }
  await ensureSchema(connStr);
  const ip = clientIp(headers);
  // Désactivable uniquement pour le serveur de développement local (scripts/dev-server.js)
  const isRateLimited = env && env.RATE_LIMIT_DISABLED === "1" ? async () => false : isRateLimitedDb;

  if (action === "auth_status") {
    const [countRows, settings] = await Promise.all([
      neonQuery(connStr, "SELECT COUNT(*) AS cnt FROM users"),
      getBetaSettings(connStr)
    ]);
    const userCount = Number((countRows[0] && countRows[0].cnt) || 0);
    const spotsLeft = Math.max(0, settings.max_users - userCount);
    return {
      status: 200,
      data: {
        ok: true,
        needs_setup: userCount === 0,
        allow_signups: settings.beta_open && Boolean(settings.invite_code) && spotsLeft > 0,
        spots_left: spotsLeft,
        min_password_length: MIN_PASSWORD_LENGTH
      }
    };
  }

  if (action === "auth_setup") {
    // Création du compte propriétaire : uniquement sur base vide ET avec le jeton SETUP_TOKEN du Worker.
    const setupToken = String((env && env.SETUP_TOKEN) || "");
    const provided = String(body.setup_token || "");
    if (!setupToken || provided.length !== setupToken.length ||
        !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(setupToken))) {
      return httpError(403, "Jeton d'installation invalide (variable SETUP_TOKEN du Worker).");
    }
    const countRows = await neonQuery(connStr, "SELECT COUNT(*) AS cnt FROM users");
    if (Number((countRows[0] && countRows[0].cnt) || 0) > 0) {
      return httpError(403, "Le compte propriétaire a déjà été configuré.");
    }
    const email = String(body.email || "").trim().toLowerCase();
    const pwIssue = passwordProblem(body.password);
    if (!email.includes("@")) return httpError(400, "Saisis un email valide.");
    if (pwIssue) return httpError(400, pwIssue);
    const rows = await neonQuery(
      connStr,
      `INSERT INTO users (email, password_hash, display_name, is_admin, plan)
       VALUES ($1, $2, $3, TRUE, 'premium')
       RETURNING id, email, display_name, is_admin, plan, token_version`,
      [email, hashPassword(body.password), String(body.display_name || "Propriétaire").trim()]
    );
    return sessionResponse(rows[0], connStr, env);
  }

  if (action === "auth_login") {
    const email = String(body.email || "").trim().toLowerCase();
    if (await isRateLimited(connStr, `login:ip:${ip}`, 20, 900) ||
        await isRateLimited(connStr, `login:email:${email}`, 8, 900)) {
      return TOO_MANY;
    }
    const rows = await neonQuery(
      connStr,
      "SELECT id, email, display_name, is_admin, plan, token_version, password_hash FROM users WHERE LOWER(email) = $1 LIMIT 1",
      [email]
    );
    const passwordOk = verifyPassword(String(body.password || ""), rows.length ? rows[0].password_hash : "");
    if (!rows.length || !passwordOk) {
      return httpError(401, "Email ou mot de passe incorrect.");
    }
    return sessionResponse(rows[0], connStr, env);
  }

  if (action === "auth_forgot_request") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!email.includes("@")) return httpError(400, "Saisis une adresse email valide.");
    if (await isRateLimited(connStr, `forgot:ip:${ip}`, 5, 3600)) return TOO_MANY;
    const resendKey = (env && env.RESEND_API_KEY) || "";
    if (!resendKey) {
      return httpError(503, "L'envoi d'email n'est pas encore activé. Contacte le support pour réinitialiser ton mot de passe.");
    }
    const rows = await neonQuery(
      connStr,
      "SELECT id, email, display_name, reset_code_expires_at FROM users WHERE LOWER(email) = $1 LIMIT 1",
      [email]
    );
    if (rows.length > 0) {
      const u = rows[0];
      // Anti-spam : pas de nouvel email si un code a été émis il y a moins de 60 secondes
      const prevExp = u.reset_code_expires_at ? new Date(u.reset_code_expires_at).getTime() : 0;
      const issuedAgoMs = prevExp ? (15 * 60 * 1000 - (prevExp - Date.now())) : Infinity;
      if (issuedAgoMs >= 60 * 1000) {
        const code = String(crypto.randomInt(100000, 1000000));
        const codeHash = resetCodeHash(code, connStr, env);
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        await neonQuery(
          connStr,
          "UPDATE users SET reset_code_hash = $1, reset_code_expires_at = $2, reset_attempts = 0 WHERE id = $3",
          [codeHash, expiresAt, Number(u.id)]
        );
        const fromAddr = ((env && env.RESEND_FROM) || "").trim() || "StaTome <onboarding@resend.dev>";
        const emailResp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: fromAddr,
            to: [u.email],
            subject: "StaTome — Ton code de réinitialisation",
            html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:14px;">
              <h2 style="margin:0 0 12px;color:#818cf8;">StaTome</h2>
              <p>Bonjour ${escapeEmailHtml(u.display_name || "")},</p>
              <p>Voici ton code à 6 chiffres pour réinitialiser ton mot de passe (valable <b>15 minutes</b>) :</p>
              <div style="font-size:32px;font-weight:800;letter-spacing:8px;text-align:center;padding:16px;margin:18px 0;background:#1e293b;border-radius:10px;color:#38bdf8;">${code}</div>
              <p style="font-size:12px;color:#94a3b8;">Si tu n'es pas à l'origine de cette demande, ignore simplement cet email.</p>
            </div>`
          })
        });
        if (!emailResp.ok) {
          return httpError(502, "Impossible d'envoyer l'email pour le moment. Réessaie plus tard.");
        }
      }
    }
    return {
      status: 200,
      data: { ok: true, message: "Si un compte existe avec cet email, un code à 6 chiffres vient d'être envoyé (valable 15 min)." }
    };
  }

  if (action === "auth_forgot_confirm") {
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").replace(/\D/g, "");
    if (!email || code.length !== 6) return httpError(400, "Saisis ton email et le code à 6 chiffres reçu.");
    const pwIssue = passwordProblem(body.new_password);
    if (pwIssue) return httpError(400, pwIssue);
    if (await isRateLimited(connStr, `forgot_confirm:ip:${ip}`, 15, 3600)) return TOO_MANY;
    const rows = await neonQuery(connStr, "SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1", [email]);
    const u = rows[0];
    if (!u || !u.reset_code_hash || !u.reset_code_expires_at) {
      return httpError(400, "Code invalide ou expiré. Demande un nouveau code.");
    }
    const expMs = new Date(u.reset_code_expires_at).getTime();
    if (isNaN(expMs) || Date.now() > expMs || Number(u.reset_attempts || 0) >= 5) {
      await neonQuery(connStr, "UPDATE users SET reset_code_hash = NULL, reset_code_expires_at = NULL, reset_attempts = 0 WHERE id = $1", [Number(u.id)]);
      return httpError(400, "Code expiré ou trop de tentatives. Demande un nouveau code.");
    }
    const providedBuf = Buffer.from(resetCodeHash(code, connStr, env), "hex");
    const storedBuf = Buffer.from(String(u.reset_code_hash), "hex");
    if (providedBuf.length !== storedBuf.length || !crypto.timingSafeEqual(providedBuf, storedBuf)) {
      await neonQuery(connStr, "UPDATE users SET reset_attempts = COALESCE(reset_attempts, 0) + 1 WHERE id = $1", [Number(u.id)]);
      return httpError(400, "Code invalide ou expiré.");
    }
    // Nouveau mot de passe + révocation de toutes les sessions existantes
    const updated = await neonQuery(
      connStr,
      `UPDATE users SET password_hash = $1, reset_code_hash = NULL, reset_code_expires_at = NULL, reset_attempts = 0,
         token_version = token_version + 1
       WHERE id = $2 RETURNING id, email, display_name, is_admin, plan, token_version`,
      [hashPassword(body.new_password), Number(u.id)]
    );
    return sessionResponse(updated[0], connStr, env);
  }

  if (action === "auth_register") {
    if (await isRateLimited(connStr, `register:ip:${ip}`, 5, 3600)) return TOO_MANY;
    const [countRows, settings] = await Promise.all([
      neonQuery(connStr, "SELECT COUNT(*) AS cnt FROM users"),
      getBetaSettings(connStr)
    ]);
    const userCount = Number((countRows[0] && countRows[0].cnt) || 0);
    if (!settings.beta_open || !settings.invite_code) {
      return httpError(403, "Les inscriptions sont actuellement fermées.");
    }
    if (userCount >= settings.max_users) {
      return httpError(403, "La bêta est complète pour le moment.");
    }
    const providedCode = String(body.invite_code || "").trim().toUpperCase();
    if (providedCode !== settings.invite_code.toUpperCase()) {
      return httpError(403, "Code d'invitation invalide.");
    }
    const email = String(body.email || "").trim().toLowerCase();
    if (!email.includes("@")) return httpError(400, "Saisis un email valide.");
    const pwIssue = passwordProblem(body.password);
    if (pwIssue) return httpError(400, pwIssue);
    const optIn = body.email_opt_in === true;
    const rows = await neonQuery(
      connStr,
      `INSERT INTO users (email, password_hash, display_name, is_admin, plan, signup_source, email_opt_in, email_opt_in_at)
       VALUES ($1, $2, $3, FALSE, 'beta', $4, $5, CASE WHEN $5 THEN NOW() ELSE NULL END)
       ON CONFLICT (email) DO NOTHING
       RETURNING id, email, display_name, is_admin, plan, token_version`,
      [email, hashPassword(body.password), String(body.display_name || email.split("@")[0]).trim(), cleanSignupSource(body.source), optIn]
    );
    if (!rows.length) return httpError(400, "Impossible de créer un compte avec cet email. Essaie de te connecter.");
    return sessionResponse(rows[0], connStr, env);
  }

  return null;
}

/** Supprime toutes les données d'un utilisateur dans une seule transaction. */
async function deleteUserEverywhere(connStr, targetId) {
  await neonTransaction(connStr, [
    { query: "DELETE FROM reading_sessions WHERE user_id = $1", params: [targetId] },
    { query: "DELETE FROM book_notes WHERE user_id = $1", params: [targetId] },
    { query: "DELETE FROM active_timer WHERE id = $1 OR user_id = $1", params: [targetId] },
    { query: "DELETE FROM user_activity_days WHERE user_id = $1", params: [targetId] },
    { query: "DELETE FROM beta_feedback WHERE user_id = $1", params: [targetId] },
    { query: "DELETE FROM catalog_cache WHERE query_key LIKE $1", params: [`%:u${targetId}:%`] },
    { query: "DELETE FROM books WHERE user_id = $1", params: [targetId] },
    { query: "DELETE FROM users WHERE id = $1", params: [targetId] }
  ]);
}

/**
 * Actions authentifiées de compte et d'administration. Retourne `null` si l'action n'en relève pas.
 */
export async function handleAccountOrAdminAction({ action, connStr, body, user, env }) {
  const userId = user.uid;
  const isAdmin = user.admin;
  const forbidden = httpError(403, "Accès réservé à l'administrateur.");

  if (action === "set_email_opt_in") {
    const optIn = body.email_opt_in === true;
    await neonQuery(
      connStr,
      "UPDATE users SET email_opt_in = $1, email_opt_in_at = CASE WHEN $1 THEN NOW() ELSE NULL END WHERE id = $2",
      [optIn, userId]
    );
    return { status: 200, data: { ok: true, email_opt_in: optIn } };
  }

  if (action === "submit_feedback") {
    const rawCat = String(body.category || "Idée").trim();
    const category = ["Idée", "Bug", "Coup de cœur"].includes(rawCat) ? rawCat : "Idée";
    const message = String(body.message || "").trim().slice(0, 2000);
    if (message.length < 3) return httpError(400, "Écris un message (3 caractères minimum).");
    await neonQuery(
      connStr,
      "INSERT INTO beta_feedback (user_id, user_email, user_name, category, message) VALUES ($1, $2, $3, $4, $5)",
      [userId, user.email || "", user.name || user.email || `Utilisateur #${userId}`, category, message]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "auth_change_password") {
    const pwIssue = passwordProblem(body.new_password);
    if (!body.current_password) return httpError(400, "Saisis ton mot de passe actuel.");
    if (pwIssue) return httpError(400, pwIssue);
    const rows = await neonQuery(connStr, "SELECT password_hash FROM users WHERE id = $1 LIMIT 1", [userId]);
    if (!rows.length || !verifyPassword(String(body.current_password), rows[0].password_hash)) {
      return httpError(401, "Le mot de passe actuel est incorrect.");
    }
    // Les autres appareils sont déconnectés ; l'appareil courant reçoit un nouveau token.
    const updated = await neonQuery(
      connStr,
      `UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2
       RETURNING id, email, display_name, is_admin, plan, token_version`,
      [hashPassword(body.new_password), userId]
    );
    return sessionResponse(updated[0], connStr, env);
  }

  if (action === "auth_logout_everywhere") {
    await neonQuery(connStr, "UPDATE users SET token_version = token_version + 1 WHERE id = $1", [userId]);
    return { status: 200, data: { ok: true } };
  }

  if (action === "delete_my_account") {
    if (isAdmin) return httpError(400, "Un compte administrateur ne peut pas se supprimer lui-même. Retire d'abord ses droits.");
    const rows = await neonQuery(connStr, "SELECT password_hash FROM users WHERE id = $1 LIMIT 1", [userId]);
    if (!rows.length || !verifyPassword(String(body.password || ""), rows[0].password_hash)) {
      return httpError(401, "Mot de passe incorrect.");
    }
    await deleteUserEverywhere(connStr, userId);
    return { status: 200, data: { ok: true } };
  }

  if (!action.startsWith("admin_")) return null;
  if (!isAdmin) return forbidden;

  if (action === "admin_delete_feedback") {
    const fid = Number(body.feedback_id);
    if (fid) await neonQuery(connStr, "DELETE FROM beta_feedback WHERE id = $1", [fid]);
    return { status: 200, data: { ok: true } };
  }

  if (action === "admin_get_dashboard") {
    const [settings, usersRows, feedbackRows] = await Promise.all([
      getBetaSettings(connStr),
      neonQuery(
        connStr,
        `SELECT u.id, u.email, u.display_name, u.is_admin, u.plan, u.created_at, u.signup_source, u.email_opt_in, u.installed_at,
                (SELECT COUNT(*) FROM books b WHERE b.user_id = u.id) AS books_count,
                (SELECT COUNT(*) FROM reading_sessions s WHERE s.user_id = u.id) AS sessions_count,
                (SELECT MAX(a.day)::text FROM user_activity_days a WHERE a.user_id = u.id) AS last_seen,
                (SELECT COUNT(*) FROM user_activity_days a WHERE a.user_id = u.id AND a.day > (NOW() AT TIME ZONE 'UTC')::date - 14) AS active_days_14
         FROM users u
         ORDER BY u.id ASC`
      ),
      neonQuery(
        connStr,
        "SELECT id, user_id, user_email, user_name, category, message, created_at FROM beta_feedback ORDER BY created_at DESC LIMIT 50"
      )
    ]);
    return {
      status: 200,
      data: {
        ok: true,
        settings,
        cohorts: await entryCohorts(connStr),
        feedbacks: feedbackRows.map((f) => ({
          id: Number(f.id),
          user_id: Number(f.user_id || 0),
          user_email: f.user_email || "",
          user_name: f.user_name || "Lecteur",
          category: f.category || "Idée",
          message: f.message || "",
          created_at: pgTimestampIso(f.created_at)
        })),
        users: usersRows.map((u) => ({
          id: Number(u.id),
          email: u.email,
          display_name: u.display_name || u.email,
          is_admin: pgBool(u.is_admin),
          plan: u.plan || "beta",
          source: u.signup_source || "",
          email_opt_in: pgBool(u.email_opt_in),
          created_at: pgTimestampIso(u.created_at),
          books_count: Number(u.books_count || 0),
          sessions_count: Number(u.sessions_count || 0),
          installed: Boolean(u.installed_at),
          last_seen: u.last_seen ? String(u.last_seen).slice(0, 10) : null,
          active_days_14: Number(u.active_days_14 || 0)
        }))
      }
    };
  }

  if (action === "admin_update_settings") {
    const inviteCode = String(body.invite_code || "").trim().toUpperCase();
    if (inviteCode && inviteCode.length < 6) return httpError(400, "Le code d'invitation doit faire au moins 6 caractères.");
    const maxUsers = Math.max(1, Math.min(5000, Number(body.max_users || 10)));
    await neonQuery(
      connStr,
      `INSERT INTO app_settings (id, beta_open, invite_code, max_users, updated_at)
       VALUES (1, $1, $2, $3, NOW())
       ON CONFLICT (id) DO UPDATE SET
         beta_open = EXCLUDED.beta_open, invite_code = EXCLUDED.invite_code,
         max_users = EXCLUDED.max_users, updated_at = NOW()`,
      [Boolean(body.beta_open), inviteCode || null, maxUsers]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "admin_reset_password") {
    const targetId = Number(body.target_user_id);
    const pwIssue = passwordProblem(body.new_password);
    if (!targetId) return httpError(400, "Utilisateur manquant.");
    if (pwIssue) return httpError(400, pwIssue);
    await neonQuery(
      connStr,
      "UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2",
      [hashPassword(body.new_password), targetId]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "admin_set_plan") {
    const targetId = Number(body.target_user_id);
    const plan = ["free", "beta", "premium"].includes(body.plan) ? body.plan : null;
    if (!targetId || !plan) return httpError(400, "Plan invalide.");
    await neonQuery(connStr, "UPDATE users SET plan = $1 WHERE id = $2", [plan, targetId]);
    return { status: 200, data: { ok: true } };
  }

  if (action === "admin_delete_user") {
    const targetId = Number(body.target_user_id);
    if (!targetId || targetId === userId) return httpError(400, "Impossible de supprimer ton propre compte d'ici.");
    const target = await neonQuery(connStr, "SELECT is_admin FROM users WHERE id = $1", [targetId]);
    if (target[0] && pgBool(target[0].is_admin)) return httpError(400, "Impossible de supprimer un compte administrateur.");
    await deleteUserEverywhere(connStr, targetId);
    return { status: 200, data: { ok: true } };
  }

  return httpError(400, "Action d'administration inconnue.");
}
