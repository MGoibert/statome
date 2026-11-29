/**
 * StaTome API — Authentification, Cryptographie (Scrypt + HMAC timing-safe) & Administration Bêta
 */
import crypto from "node:crypto";
import { Buffer } from "node:buffer";
import { neonQuery, ensureSchema } from "./db.js";

function escapeEmailHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, key] = storedHash.split(":");
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function getAuthSecret(connStr, env = {}) {
  const dedicated = (env && env.JWT_SECRET) || "";
  const seed = dedicated ? `statome-jwt:${dedicated}` : `statome-jwt-secret:${connStr}`;
  return crypto.createHash("sha256").update(seed).digest("hex");
}

export function createAuthToken(user, connStr, env = {}) {
  const payload = {
    uid: Number(user.id),
    email: user.email,
    name: user.display_name || user.email.split("@")[0],
    admin: Boolean(user.is_admin),
    exp: Date.now() + 365 * 86400 * 1000
  };
  const b64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", getAuthSecret(connStr, env)).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

export function verifyAuthToken(token, connStr, env = {}) {
  if (!token || !token.includes(".")) return null;
  const [b64, sig] = token.split(".");
  if (!b64 || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", getAuthSecret(connStr, env)).update(b64).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
    if (payload.exp && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function extractToken(headers, query, body) {
  const authHeader = (headers && (headers["authorization"] || headers["Authorization"] || headers["x-auth-token"])) || "";
  if (authHeader.startsWith("Bearer ")) return authHeader.slice(7).trim();
  if (authHeader) return authHeader.trim();
  return (body && body.token) || (query && query.token) || "";
}

export async function getBetaSettings(connStr) {
  try {
    const rows = await neonQuery(connStr, "SELECT * FROM app_settings WHERE id = 1");
    if (rows && rows.length > 0) {
      const s = rows[0];
      return {
        beta_open: s.beta_open === true || s.beta_open === "t" || s.beta_open === "true",
        invite_code: String(s.invite_code || "TOMEFAB").trim(),
        max_users: Number(s.max_users || 10)
      };
    }
  } catch {}
  return { beta_open: true, invite_code: "TOMEFAB", max_users: 10 };
}

/**
 * Traite les actions publiques d'authentification (`auth_*` hors session).
 * Retourne `null` si l'action ne relève pas du pré-auth.
 */
export async function handlePublicAuthAction({ action, connStr, headers, query, body, env }) {
  if (action === "auth_status") {
    const [countRows, settings] = await Promise.all([
      neonQuery(connStr, "SELECT COUNT(*) AS cnt FROM users"),
      getBetaSettings(connStr)
    ]);
    const userCount = Number((countRows[0] && countRows[0].cnt) || 0);
    const spotsLeft = Math.max(0, settings.max_users - userCount);
    const allowSignups = Boolean(settings.beta_open) && spotsLeft > 0;
    const token = extractToken(headers, query, body);
    const decoded = verifyAuthToken(token, connStr, env);
    return {
      status: 200,
      data: {
        ok: true,
        needs_setup: userCount === 0,
        beta_open: settings.beta_open,
        max_users: settings.max_users,
        user_count: userCount,
        spots_left: spotsLeft,
        allow_signups: allowSignups,
        authenticated: Boolean(decoded),
        user: decoded || null
      }
    };
  }

  if (action === "auth_setup") {
    const countRows = await neonQuery(connStr, "SELECT COUNT(*) AS cnt FROM users");
    const userCount = Number((countRows[0] && countRows[0].cnt) || 0);
    if (userCount > 0) {
      return { status: 403, data: { ok: false, error: "Le compte propriétaire a déjà été configuré." } };
    }
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const displayName = String(body.display_name || "Propriétaire").trim();
    if (!email || password.length < 6) {
      return { status: 400, data: { ok: false, error: "Veuillez saisir un email et un mot de passe (6 caractères min)." } };
    }
    const pwHash = hashPassword(password);
    const rows = await neonQuery(
      connStr,
      `INSERT INTO users (email, password_hash, display_name, is_admin, plan)
       VALUES ($1, $2, $3, TRUE, 'premium')
       RETURNING id, email, display_name, is_admin, plan`,
      [email, pwHash, displayName]
    );
    const owner = rows[0];
    const ownerId = Number(owner.id);

    await Promise.all([
      neonQuery(connStr, "UPDATE books SET user_id = $1 WHERE user_id IS NULL OR user_id = 1", [ownerId]),
      neonQuery(connStr, "UPDATE reading_sessions SET user_id = $1 WHERE user_id IS NULL OR user_id = 1", [ownerId]),
      neonQuery(connStr, "UPDATE book_notes SET user_id = $1 WHERE user_id IS NULL OR user_id = 1", [ownerId]),
      neonQuery(connStr, "UPDATE active_timer SET user_id = $1 WHERE user_id IS NULL OR user_id = 1", [ownerId])
    ]);

    const token = createAuthToken(owner, connStr, env);
    return {
      status: 200,
      data: {
        ok: true,
        token,
        user: { uid: ownerId, email: owner.email, name: owner.display_name, admin: true }
      }
    };
  }

  if (action === "auth_login") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const rows = await neonQuery(connStr, "SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1", [email]);
    if (!rows.length || !verifyPassword(password, rows[0].password_hash)) {
      return { status: 401, data: { ok: false, error: "Email ou mot de passe incorrect." } };
    }
    const u = rows[0];
    const isAdmin = u.is_admin === true || u.is_admin === "t" || u.is_admin === "true" || Number(u.id) === 1;
    const token = createAuthToken({ ...u, is_admin: isAdmin }, connStr, env);
    return {
      status: 200,
      data: {
        ok: true,
        token,
        user: { uid: Number(u.id), email: u.email, name: u.display_name || u.email, admin: isAdmin }
      }
    };
  }

  if (action === "auth_forgot_request") {
    await ensureSchema(connStr);
    const email = String(body.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return { status: 400, data: { ok: false, error: "Veuillez saisir une adresse email valide." } };
    }
    const resendKey = (env && env.RESEND_API_KEY) || "";
    if (!resendKey) {
      return {
        status: 503,
        data: {
          ok: false,
          error: "L'envoi d'email automatique n'est pas encore activé sur cette instance. Demandez une réinitialisation à l'administrateur."
        }
      };
    }
    const rows = await neonQuery(
      connStr,
      "SELECT id, email, display_name, reset_code_expires_at FROM users WHERE LOWER(email) = $1 LIMIT 1",
      [email]
    );
    if (rows.length > 0) {
      const u = rows[0];
      // Anti-spam : si un code a déjà été émis il y a moins de 60 secondes, ne pas renvoyer un nouvel email
      const prevExp = u.reset_code_expires_at ? new Date(u.reset_code_expires_at).getTime() : 0;
      const issuedAgoMs = prevExp ? (15 * 60 * 1000 - (prevExp - Date.now())) : Infinity;
      if (issuedAgoMs >= 60 * 1000) {
        const code = String(crypto.randomInt(100000, 1000000));
        const codeHash = crypto.createHash("sha256").update(code).digest("hex");
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        await neonQuery(
          connStr,
          "UPDATE users SET reset_code_hash = $1, reset_code_expires_at = $2, reset_attempts = 0 WHERE id = $3",
          [codeHash, expiresAt, Number(u.id)]
        );
        const fromAddr = ((env && env.RESEND_FROM) || "").trim() || "StaTome <onboarding@resend.dev>";
        const safeName = escapeEmailHtml(u.display_name || "");
        const emailResp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${resendKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            from: fromAddr,
            to: [u.email],
            subject: "StaTome — Votre code de réinitialisation",
            html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:14px;">
              <h2 style="margin:0 0 12px;color:#818cf8;">📖 StaTome</h2>
              <p>Bonjour ${safeName},</p>
              <p>Voici votre code à 6 chiffres pour réinitialiser votre mot de passe (valable <b>15 minutes</b>) :</p>
              <div style="font-size:32px;font-weight:800;letter-spacing:8px;text-align:center;padding:16px;margin:18px 0;background:#1e293b;border-radius:10px;color:#38bdf8;">${code}</div>
              <p style="font-size:12px;color:#94a3b8;">Si vous n'êtes pas à l'origine de cette demande, ignorez simplement cet email.</p>
            </div>`
          })
        });
        if (!emailResp.ok) {
          return { status: 502, data: { ok: false, error: "Impossible d'envoyer l'email pour le moment. Réessayez ou contactez l'administrateur." } };
        }
      }
    }
    return {
      status: 200,
      data: {
        ok: true,
        message: "Si un compte existe avec cet email, un code à 6 chiffres vient d'être envoyé (valable 15 min)."
      }
    };
  }

  if (action === "auth_forgot_confirm") {
    await ensureSchema(connStr);
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").replace(/\D/g, "");
    const newPassword = String(body.new_password || "");
    if (!email || code.length !== 6) {
      return { status: 400, data: { ok: false, error: "Veuillez saisir votre email et le code à 6 chiffres reçu." } };
    }
    if (newPassword.length < 6) {
      return { status: 400, data: { ok: false, error: "Le nouveau mot de passe doit contenir au moins 6 caractères." } };
    }
    const rows = await neonQuery(connStr, "SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1", [email]);
    if (!rows.length || !rows[0].reset_code_hash || !rows[0].reset_code_expires_at) {
      return { status: 400, data: { ok: false, error: "Code invalide ou expiré. Demandez un nouveau code." } };
    }
    const u = rows[0];
    const attempts = Number(u.reset_attempts || 0);
    const expMs = new Date(u.reset_code_expires_at).getTime();
    if (isNaN(expMs) || Date.now() > expMs || attempts >= 5) {
      await neonQuery(connStr, "UPDATE users SET reset_code_hash = NULL, reset_code_expires_at = NULL, reset_attempts = 0 WHERE id = $1", [Number(u.id)]);
      return { status: 400, data: { ok: false, error: "Code expiré ou trop de tentatives. Demandez un nouveau code." } };
    }
    const providedBuf = crypto.createHash("sha256").update(code).digest();
    const storedBuf = Buffer.from(String(u.reset_code_hash), "hex");
    if (providedBuf.length !== storedBuf.length || !crypto.timingSafeEqual(providedBuf, storedBuf)) {
      await neonQuery(connStr, "UPDATE users SET reset_attempts = COALESCE(reset_attempts, 0) + 1 WHERE id = $1", [Number(u.id)]);
      return { status: 400, data: { ok: false, error: "Code invalide ou expiré." } };
    }
    const pwHash = hashPassword(newPassword);
    await neonQuery(
      connStr,
      "UPDATE users SET password_hash = $1, reset_code_hash = NULL, reset_code_expires_at = NULL, reset_attempts = 0 WHERE id = $2",
      [pwHash, Number(u.id)]
    );
    const isAdmin = u.is_admin === true || u.is_admin === "t" || u.is_admin === "true" || Number(u.id) === 1;
    const token = createAuthToken({ ...u, is_admin: isAdmin }, connStr, env);
    return {
      status: 200,
      data: {
        ok: true,
        token,
        user: { uid: Number(u.id), email: u.email, name: u.display_name || u.email, admin: isAdmin }
      }
    };
  }

  if (action === "auth_register") {
    const [countRows, settings] = await Promise.all([
      neonQuery(connStr, "SELECT COUNT(*) AS cnt FROM users"),
      getBetaSettings(connStr)
    ]);
    const userCount = Number((countRows[0] && countRows[0].cnt) || 0);
    if (!settings.beta_open) {
      return { status: 403, data: { ok: false, error: "Les inscriptions à la Bêta sont actuellement fermées par l'administrateur." } };
    }
    if (userCount >= settings.max_users) {
      return { status: 403, data: { ok: false, error: `La Bêta est complète (${settings.max_users}/${settings.max_users} places utilisées).` } };
    }
    const providedCode = String(body.invite_code || "").trim().toUpperCase();
    if (!providedCode || providedCode !== settings.invite_code.toUpperCase()) {
      return { status: 403, data: { ok: false, error: "Code d'invitation Bêta invalide." } };
    }
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const displayName = String(body.display_name || email.split("@")[0]).trim();
    if (!email || !email.includes("@") || password.length < 6) {
      return { status: 400, data: { ok: false, error: "Email valide et mot de passe d'au moins 6 caractères requis." } };
    }
    const existing = await neonQuery(connStr, "SELECT id FROM users WHERE LOWER(email) = $1", [email]);
    if (existing.length > 0) {
      return { status: 400, data: { ok: false, error: "Un compte existe déjà avec cet email." } };
    }
    const pwHash = hashPassword(password);
    const rows = await neonQuery(
      connStr,
      `INSERT INTO users (email, password_hash, display_name, is_admin, plan)
       VALUES ($1, $2, $3, FALSE, 'beta')
       RETURNING id, email, display_name, is_admin, plan`,
      [email, pwHash, displayName]
    );
    const u = rows[0];
    const token = createAuthToken({ ...u, is_admin: false }, connStr, env);
    return {
      status: 200,
      data: {
        ok: true,
        token,
        user: { uid: Number(u.id), email: u.email, name: u.display_name, admin: false }
      }
    };
  }

  return null;
}

/**
 * Traite les actions authentifiées de compte et d'administration (`admin_*`, `auth_change_password`, `delete_my_account`).
 */
export async function handleAccountOrAdminAction({ action, connStr, body, userId, isAdmin, authUser }) {
  if (action === "submit_feedback") {
    const rawCat = String(body.category || "Idée").trim();
    const category = ["Idée", "Bug", "Coup de cœur"].includes(rawCat) ? rawCat : "Idée";
    const message = String(body.message || "").trim().slice(0, 2000);
    if (message.length < 3) {
      return { status: 400, data: { ok: false, error: "Veuillez écrire un message (3 caractères minimum)." } };
    }
    const uEmail = (authUser && authUser.email) || "";
    const uName = (authUser && (authUser.name || authUser.display_name)) || uEmail || `Utilisateur #${userId}`;
    await neonQuery(
      connStr,
      "INSERT INTO beta_feedback (user_id, user_email, user_name, category, message) VALUES ($1, $2, $3, $4, $5)",
      [userId, uEmail, uName, category, message]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "admin_delete_feedback") {
    if (!isAdmin) return { status: 403, data: { ok: false, error: "Accès réservé au propriétaire." } };
    const fid = Number(body.feedback_id);
    if (fid) {
      await neonQuery(connStr, "DELETE FROM beta_feedback WHERE id = $1", [fid]);
    }
    return { status: 200, data: { ok: true } };
  }

  if (action === "admin_get_dashboard") {
    if (!isAdmin) return { status: 403, data: { ok: false, error: "Accès réservé au propriétaire." } };
    const [settings, usersRows, feedbackRows] = await Promise.all([
      getBetaSettings(connStr),
      neonQuery(
        connStr,
        `SELECT u.id, u.email, u.display_name, u.is_admin, u.plan, u.created_at,
                (SELECT COUNT(*) FROM books b WHERE b.user_id = u.id) AS books_count,
                (SELECT COUNT(*) FROM reading_sessions s WHERE s.user_id = u.id) AS sessions_count
         FROM users u
         ORDER BY u.id ASC`
      ),
      neonQuery(
        connStr,
        "SELECT id, user_id, user_email, user_name, category, message, created_at FROM beta_feedback ORDER BY created_at DESC LIMIT 50"
      ).catch(() => [])
    ]);
    return {
      status: 200,
      data: {
        ok: true,
        settings,
        feedbacks: feedbackRows.map((f) => ({
          id: Number(f.id),
          user_id: Number(f.user_id || 0),
          user_email: f.user_email || "",
          user_name: f.user_name || "Lecteur",
          category: f.category || "Idée",
          message: f.message || "",
          created_at: f.created_at
        })),
        users: usersRows.map((u) => ({
          id: Number(u.id),
          email: u.email,
          display_name: u.display_name || u.email,
          is_admin: u.is_admin === true || u.is_admin === "t" || Number(u.id) === 1,
          plan: u.plan || "beta",
          created_at: u.created_at,
          books_count: Number(u.books_count || 0),
          sessions_count: Number(u.sessions_count || 0)
        }))
      }
    };
  }

  if (action === "admin_update_settings") {
    if (!isAdmin) return { status: 403, data: { ok: false, error: "Accès réservé au propriétaire." } };
    const betaOpen = Boolean(body.beta_open);
    const inviteCode = String(body.invite_code || "TOMEFAB").trim().toUpperCase();
    const maxUsers = Math.max(1, Math.min(500, Number(body.max_users || 10)));
    await neonQuery(
      connStr,
      `INSERT INTO app_settings (id, beta_open, invite_code, max_users, updated_at)
       VALUES (1, $1, $2, $3, NOW())
       ON CONFLICT (id) DO UPDATE SET
         beta_open = EXCLUDED.beta_open,
         invite_code = EXCLUDED.invite_code,
         max_users = EXCLUDED.max_users,
         updated_at = NOW()`,
      [betaOpen, inviteCode, maxUsers]
    );
    return { status: 200, data: { ok: true } };
  }

  if (action === "admin_reset_password") {
    if (!isAdmin) return { status: 403, data: { ok: false, error: "Accès réservé au propriétaire." } };
    const targetId = Number(body.target_user_id);
    const newPass = String(body.new_password || "").trim();
    if (!targetId || newPass.length < 6) {
      return { status: 400, data: { ok: false, error: "Nouveau mot de passe de 6 caractères min requis." } };
    }
    const pwHash = hashPassword(newPass);
    await neonQuery(connStr, "UPDATE users SET password_hash = $1 WHERE id = $2", [pwHash, targetId]);
    return { status: 200, data: { ok: true } };
  }

  if (action === "admin_delete_user") {
    if (!isAdmin) return { status: 403, data: { ok: false, error: "Accès réservé au propriétaire." } };
    const targetId = Number(body.target_user_id);
    if (!targetId || targetId === 1 || targetId === userId) {
      return { status: 400, data: { ok: false, error: "Impossible de supprimer le compte propriétaire." } };
    }
    await Promise.all([
      neonQuery(connStr, "DELETE FROM reading_sessions WHERE user_id = $1", [targetId]),
      neonQuery(connStr, "DELETE FROM book_notes WHERE user_id = $1", [targetId]),
      neonQuery(connStr, "DELETE FROM active_timer WHERE id = $1 OR user_id = $1", [targetId]),
      neonQuery(connStr, "DELETE FROM books WHERE user_id = $1", [targetId]),
      neonQuery(connStr, "DELETE FROM users WHERE id = $1", [targetId])
    ]);
    return { status: 200, data: { ok: true } };
  }

  if (action === "auth_change_password") {
    const currentPass = String(body.current_password || "");
    const newPass = String(body.new_password || "");
    if (!currentPass || newPass.length < 6) {
      return { status: 400, data: { ok: false, error: "Saisissez votre mot de passe actuel et un nouveau mot de passe (6 caractères min)." } };
    }
    const rows = await neonQuery(connStr, "SELECT password_hash FROM users WHERE id = $1 LIMIT 1", [userId]);
    if (!rows.length || !verifyPassword(currentPass, rows[0].password_hash)) {
      return { status: 401, data: { ok: false, error: "Le mot de passe actuel est incorrect." } };
    }
    const pwHash = hashPassword(newPass);
    await neonQuery(connStr, "UPDATE users SET password_hash = $1 WHERE id = $2", [pwHash, userId]);
    return { status: 200, data: { ok: true } };
  }

  if (action === "delete_my_account") {
    if (userId === 1 || isAdmin) {
      return { status: 400, data: { ok: false, error: "Le compte propriétaire ne peut pas être supprimé d'ici." } };
    }
    await Promise.all([
      neonQuery(connStr, "DELETE FROM reading_sessions WHERE user_id = $1", [userId]),
      neonQuery(connStr, "DELETE FROM book_notes WHERE user_id = $1", [userId]),
      neonQuery(connStr, "DELETE FROM active_timer WHERE id = $1 OR user_id = $1", [userId]),
      neonQuery(connStr, "DELETE FROM books WHERE user_id = $1", [userId]),
      neonQuery(connStr, "DELETE FROM users WHERE id = $1", [userId])
    ]);
    return { status: 200, data: { ok: true } };
  }

  return null;
}
