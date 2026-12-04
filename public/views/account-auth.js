/**
 * StaTome — Vue 6 : Authentification, Mon Compte, Retours Bêta, Exports CSV/JSON complets, Admin & Démarrage PWA
 */

// ==========================================
// 6. AUTHENTIFICATION & ESPACES UTILISATEURS ISOLÉS
// ==========================================
function showAppShell(authenticated) {
  // Une personne connectée n'a plus besoin de la page de présentation à sa prochaine visite
  if (authenticated) { try { localStorage.setItem("statome_returning", "1"); } catch {} }
  const authEl = document.getElementById("view-auth");
  const viewsEl = document.getElementById("app-views");
  const navEl = document.getElementById("bottom-nav");
  const accBtn = document.getElementById("account-btn");
  if (authEl) authEl.style.display = authenticated ? "none" : "block";
  if (viewsEl) viewsEl.style.display = authenticated ? "block" : "none";
  if (navEl) navEl.style.display = authenticated ? "grid" : "none";
  if (accBtn) accBtn.style.display = authenticated ? "inline-flex" : "none";
}

let authScreenMode = "login"; // "login" | "register"
let lastAuthStatus = { needs_setup: false, allow_signups: false, spots_left: 0, min_password_length: 8 };
let authStatusKnown = false;
let authStatusPromise = null;
let signupClosedNotice = false;

/** État des inscriptions, demandé une seule fois (et redemandé seulement si l'appel a échoué). */
function loadAuthStatus() {
  if (!authStatusPromise) {
    authStatusPromise = apiCall("auth_status")
      .then((st) => { lastAuthStatus = st; authStatusKnown = true; return st; })
      .catch(() => { authStatusPromise = null; return null; });
  }
  return authStatusPromise;
}

// ------------------------------------------ arrivée par un lien : « ?invite=CODE » et « ?src=insta »
// Gardés le temps de la visite (même après un passage par la présentation ou un rechargement)
(function readArrivalParams() {
  try {
    const p = new URLSearchParams(location.search);
    const invite = String(p.get("invite") || "").trim().slice(0, 40);
    const src = String(p.get("src") || "").trim().toLowerCase();
    if (invite) sessionStorage.setItem("statome_invite", invite);
    if (/^[a-z0-9_-]{1,24}$/.test(src)) sessionStorage.setItem("statome_src", src);
  } catch {}
})();

function arrivalValue(key) {
  try { return sessionStorage.getItem(key) || ""; } catch { return ""; }
}

/** Avec un lien d'invitation, la page de présentation propose directement de créer son compte. */
function applyInviteToLanding() {
  if (!arrivalValue("statome_invite")) return;
  const btn = document.getElementById("landing-invite-btn");
  if (btn) btn.textContent = "Créer mon compte (invitation appliquée)";
}

// ------------------------------------------ navigateur intégré (Instagram, Threads, TikTok, Facebook)
const IN_APP_BROWSER_RE = /Instagram|FBAN|FBAV|FB_IAB|Barcelona|musical_ly|BytedanceWebview|TikTok/i;

function arrivalLink() {
  const params = new URLSearchParams();
  if (arrivalValue("statome_invite")) params.set("invite", arrivalValue("statome_invite"));
  if (arrivalValue("statome_src")) params.set("src", arrivalValue("statome_src"));
  const q = params.toString();
  return `${location.origin}/${q ? `?${q}` : ""}`;
}

function showInAppBrowserBanner() {
  if (!IN_APP_BROWSER_RE.test(navigator.userAgent || "")) return;
  if (arrivalValue("statome_inapp_hidden") || document.getElementById("inapp-banner")) return;
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const el = document.createElement("div");
  el.id = "inapp-banner";
  el.className = "inapp-banner";
  el.setAttribute("role", "status");
  el.innerHTML = `
    <div><b>Ouvre StaTome dans ${ios ? "Safari" : "Chrome"}</b>
      <span>Ici, tu ne peux pas installer l'app, et le scanner peut ne pas marcher. Touche le menu « ⋯ » puis « Ouvrir dans le navigateur ».</span>
      <span id="inapp-link" class="inapp-link" hidden></span>
    </div>
    <div class="inapp-actions">
      <button type="button" class="btn" id="inapp-copy">Copier le lien</button>
      <button type="button" class="btn btn-icon" id="inapp-close" aria-label="Fermer ce message">✕</button>
    </div>`;
  document.body.prepend(el);
  el.querySelector("#inapp-close").addEventListener("click", () => {
    try { sessionStorage.setItem("statome_inapp_hidden", "1"); } catch {}
    el.remove();
  });
  el.querySelector("#inapp-copy").addEventListener("click", async () => {
    const link = arrivalLink();
    try {
      await navigator.clipboard.writeText(link);
      el.querySelector("#inapp-copy").textContent = "Lien copié ✓";
    } catch {
      const box = el.querySelector("#inapp-link");
      box.textContent = link;
      box.hidden = false;
    }
  });
}

function renderAuthView(statusObj = null) {
  if (statusObj) { lastAuthStatus = statusObj; authStatusKnown = true; }
  const st = lastAuthStatus;
  showAppShell(false);
  setSyncStatus(false, "Verrouillé");
  const el = document.getElementById("view-auth");
  if (!el) return;

  if (st.needs_setup) {
    el.innerHTML = `
      <div class="card" style="max-width:440px;margin:24px auto;padding:24px;">
        <div style="text-align:center;margin-bottom:16px;">
          <div style="font-size:2.6rem;">🔐</div>
          <h2 style="margin:8px 0 4px;">Configuration Propriétaire</h2>
          <div style="font-size:0.83rem;color:var(--muted);">
            Crée ton compte personnel pour rattacher ta bibliothèque actuelle.
          </div>
        </div>
        <label>Jeton d'installation *</label>
        <input id="auth-setup-token" placeholder="Valeur de SETUP_TOKEN (configuration du Worker)" autocomplete="off" />
        <label>Ton prénom</label>
        <input id="auth-name" value="" placeholder="Ton prénom" />
        <label>Ton email *</label>
        <input type="email" id="auth-email" placeholder="ton@email.com" />
        <label>Choisis un mot de passe *</label>
        <input type="password" id="auth-pass" placeholder="••••••••" onkeydown="if(event.key==='Enter')window.submitOwnerSetup()" />
        <button class="btn btn-primary" style="width:100%;margin-top:18px;padding:14px;" onclick="window.submitOwnerSetup()">
          🔒 Créer mon compte Propriétaire
        </button>
      </div>
    `;
    return;
  }

  const canSignup = Boolean(st.allow_signups);
  const minPass = Number(st.min_password_length || 8);

  // On ne referme le formulaire d'inscription que quand on sait vraiment que les inscriptions sont fermées
  if (authStatusKnown && !canSignup && authScreenMode === "register") {
    authScreenMode = "login";
    signupClosedNotice = true;
  }
  const invite = arrivalValue("statome_invite");

  el.innerHTML = `
    <div class="card" style="max-width:440px;margin:24px auto;padding:22px;">
      <div style="text-align:center;margin-bottom:14px;">
        <div style="font-size:2.5rem;">📖</div>
        <h2 style="margin:6px 0 4px;">StaTome <span style="font-size:0.8rem;color:var(--primary-light);font-weight:600;">by TomeFab</span></h2>
        ${canSignup ? `
          <div style="font-size:0.78rem;color:#34D399;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);padding:5px 10px;border-radius:8px;margin-top:6px;">
            Bêta privée ouverte sur invitation
          </div>
        ` : ""}
      </div>

      ${canSignup ? `
        <div class="mode-toggle" style="margin-bottom:14px;">
          <button class="mode-btn ${authScreenMode === "login" ? "active-focus" : ""}" onclick="window.setAuthScreenMode('login')">
            🔓 Connexion
          </button>
          <button class="mode-btn ${authScreenMode === "register" ? "active-focus" : ""}" onclick="window.setAuthScreenMode('register')">
            ✨ Rejoindre la Bêta
          </button>
        </div>
      ` : ""}

      ${signupClosedNotice && authScreenMode === "login" ? `
        <div role="status" style="font-size:0.82rem;color:#FCD34D;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);padding:8px 10px;border-radius:8px;margin-bottom:12px;">
          Les inscriptions sont fermées pour le moment. Si tu as déjà un compte, connecte-toi.
        </div>
      ` : ""}

      ${authScreenMode === "login" ? `
        <label>Email</label>
        <input type="email" id="login-email" placeholder="ton@email.com" />
        <label>Mot de passe</label>
        <input type="password" id="login-pass" placeholder="••••••••" onkeydown="if(event.key==='Enter')window.submitLogin()" />
        <button class="btn btn-primary" style="width:100%;margin-top:18px;padding:14px;" onclick="window.submitLogin()">
          Se connecter
        </button>
        <div style="text-align:center;margin-top:12px;">
          <a href="#" onclick="event.preventDefault();window.setAuthScreenMode('forgot');" style="font-size:0.8rem;color:var(--primary-light);text-decoration:none;font-weight:600;">
            🔑 Mot de passe oublié ?
          </a>
        </div>
      ` : authScreenMode === "forgot" ? `
        <div style="font-weight:700;font-size:0.95rem;margin-bottom:6px;color:var(--primary-light);">🔑 Réinitialiser mon mot de passe</div>
        <div style="font-size:0.8rem;color:var(--muted);margin-bottom:10px;line-height:1.4;">
          Reçois un code à 6 chiffres par email (valable 15 min) pour choisir un nouveau mot de passe.
        </div>
        <label>Ton email</label>
        <input type="email" id="forgot-email" value="${escapeHtml(window._forgotEmail || "")}" placeholder="ton@email.com" />
        <button class="btn btn-primary" style="width:100%;margin-top:12px;padding:11px;" onclick="window.submitForgotRequest()">
          📧 Envoyer le code par email
        </button>
        <div id="forgot-msg-box" style="margin-top:10px;font-size:0.8rem;"></div>
        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);">
          <div style="font-size:0.8rem;font-weight:700;margin-bottom:4px;">Déjà reçu ton code ?</div>
          <label>Code à 6 chiffres</label>
          <input type="text" inputmode="numeric" maxlength="6" id="forgot-code" placeholder="Ex: 482910" style="letter-spacing:4px;font-weight:700;" />
          <label>Nouveau mot de passe</label>
          <input type="password" id="forgot-new-pass" placeholder="${minPass} caractères minimum" onkeydown="if(event.key==='Enter')window.submitForgotConfirm()" />
          <button class="btn btn-success" style="width:100%;margin-top:12px;padding:12px;" onclick="window.submitForgotConfirm()">
            ✅ Valider et me connecter
          </button>
        </div>
        <div style="text-align:center;margin-top:12px;">
          <a href="#" onclick="event.preventDefault();window.setAuthScreenMode('login');" style="font-size:0.8rem;color:var(--muted);text-decoration:none;">
            ← Retour à la connexion
          </a>
        </div>
      ` : `
        <label>Code d'invitation Bêta *</label>
        <input id="reg-code" value="${escapeHtml(invite)}" ${invite ? "readonly" : ""} placeholder="Entre ton code d'invitation" style="border-color:var(--primary-light);font-weight:700;" />
        ${invite ? `<div id="reg-invite-ok" style="font-size:0.78rem;color:#34D399;margin-top:4px;">✓ Invitation appliquée · <a href="#" onclick="event.preventDefault();window.unlockInviteCode();" style="color:var(--primary-light);">modifier</a></div>` : ""}
        <label>Ton prénom *</label>
        <input id="reg-name" placeholder="Ex: Camille" />
        <label>Ton email *</label>
        <input type="email" id="reg-email" placeholder="ton@email.com" autocomplete="email" />
        <label>Confirme ton email *</label>
        <input type="email" id="reg-email2" placeholder="ton@email.com" autocomplete="off" />
        <label>Choisis un mot de passe *</label>
        <input type="password" id="reg-pass" placeholder="${minPass} caractères minimum" onkeydown="if(event.key==='Enter')window.submitBetaRegister()" />
        <label style="display:flex;align-items:flex-start;gap:9px;margin-top:14px;font-size:0.8rem;line-height:1.45;cursor:pointer;">
          <input type="checkbox" id="reg-optin" style="width:auto;margin:3px 0 0;" />
          <span>J'accepte de recevoir par e-mail mes bilans de lecture et les nouveautés de StaTome (facultatif, modifiable dans « Mon compte »).</span>
        </label>
        <button class="btn btn-success" style="width:100%;margin-top:18px;padding:14px;" onclick="window.submitBetaRegister()">
          ✨ Créer mon espace Bêta-Testeur
        </button>
      `}
      <div style="text-align:center;margin-top:16px;display:flex;flex-direction:column;gap:6px;">
        <a href="#" onclick="event.preventDefault();window.backToLanding();" style="font-size:0.78rem;color:var(--muted);">← Découvrir StaTome</a>
        <a href="#" onclick="event.preventDefault();window.openLegalModal();" style="font-size:0.78rem;color:var(--muted);">Confidentialité & mentions légales</a>
      </div>
    </div>
  `;
}

// Page de présentation → écran de connexion (ou d'inscription sur invitation) et retour
window.showLogin = function (mode = "login") {
  document.documentElement.classList.add("no-landing");
  try { history.replaceState(null, "", "#connexion"); } catch {}
  authScreenMode = mode === "register" ? "register" : "login";
  signupClosedNotice = false;
  renderAuthView();
  window.scrollTo({ top: 0 });
  const focusField = () => {
    const id = authScreenMode === "register" ? (arrivalValue("statome_invite") ? "reg-name" : "reg-code") : "login-email";
    const field = document.getElementById(id);
    if (field) field.focus({ preventScroll: true });
  };
  focusField();
  // Le formulaire d'inscription s'affiche tout de suite ; il n'est refermé que si le serveur répond « fermé »
  if (authScreenMode === "register") {
    loadAuthStatus().then((st) => {
      if (st && authScreenMode === "register" && (st.needs_setup || !st.allow_signups)) {
        renderAuthView();
        focusField();
      }
    });
  }
};

window.unlockInviteCode = function () {
  const input = document.getElementById("reg-code");
  if (input) { input.removeAttribute("readonly"); input.focus(); input.select(); }
  const ok = document.getElementById("reg-invite-ok");
  if (ok) ok.remove();
};

window.backToLanding = function () {
  try { localStorage.removeItem("statome_returning"); } catch {}
  try { history.replaceState(null, "", location.pathname); } catch {}
  document.documentElement.classList.remove("no-landing");
  window.scrollTo({ top: 0 });
};

window.setAuthScreenMode = function (m) {
  signupClosedNotice = false;
  authScreenMode = m;
  renderAuthView();
};

window.submitOwnerSetup = async function () {
  const setup_token = document.getElementById("auth-setup-token").value.trim();
  const display_name = document.getElementById("auth-name").value.trim() || "Propriétaire";
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-pass").value;
  if (!setup_token || !email || password.length < 8) {
    return toast("Renseigne le jeton d'installation, ton email et un mot de passe d'au moins 8 caractères.", "error");
  }
  setSyncStatus(true, "Création...");
  try {
    const res = await apiCall("auth_setup", { setup_token, display_name, email, password });
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Erreur");
    toast(e.message, "error");
  }
};

window.submitLogin = async function () {
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-pass").value;
  if (!email || !password) return toast("Saisis ton email et ton mot de passe.", "error");
  setSyncStatus(true, "Connexion...");
  try {
    const res = await apiCall("auth_login", { email, password });
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Verrouillé");
    toast(e.message, "error");
  }
};

window.submitForgotRequest = async function () {
  const email = (document.getElementById("forgot-email")?.value || "").trim();
  const box = document.getElementById("forgot-msg-box");
  if (!email || !email.includes("@")) {
    if (box) box.innerHTML = `<span style="color:#FCA5A5;">⚠️ Saisis une adresse email valide.</span>`;
    return;
  }
  window._forgotEmail = email;
  if (box) box.innerHTML = `<span style="color:var(--muted);">⏳ Envoi en cours...</span>`;
  try {
    const res = await apiCall("auth_forgot_request", { email });
    if (box) box.innerHTML = `<span style="color:#34D399;">✅ ${escapeHtml(res.message || "Code envoyé !")}</span>`;
  } catch (e) {
    if (box) box.innerHTML = `<span style="color:#FCA5A5;">⚠️ ${escapeHtml(e.message)}</span>`;
  }
};

window.submitForgotConfirm = async function () {
  const email = (document.getElementById("forgot-email")?.value || window._forgotEmail || "").trim();
  const code = (document.getElementById("forgot-code")?.value || "").trim();
  const new_password = document.getElementById("forgot-new-pass")?.value || "";
  if (!email || !code || new_password.length < 8) {
    return toast("Saisis ton email, le code à 6 chiffres et un nouveau mot de passe (8 caractères min).", "error");
  }
  setSyncStatus(true, "Réinitialisation...");
  try {
    const res = await apiCall("auth_forgot_confirm", { email, code, new_password });
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Erreur");
    toast(e.message, "error");
  }
};

window.submitChangeMyPassword = async function () {
  const current_password = document.getElementById("chg-cur-pass")?.value || "";
  const new_password = document.getElementById("chg-new-pass")?.value || "";
  const confirm_password = document.getElementById("chg-conf-pass")?.value || "";
  const msgEl = document.getElementById("chg-pass-msg");
  if (!current_password || new_password.length < 8) {
    if (msgEl) msgEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ Saisis ton mot de passe actuel et un nouveau (8 caractères min).</span>`;
    return;
  }
  if (new_password !== confirm_password) {
    if (msgEl) msgEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ Les deux nouveaux mots de passe ne correspondent pas.</span>`;
    return;
  }
  if (msgEl) msgEl.innerHTML = `<span style="color:var(--muted);">⏳ Mise à jour...</span>`;
  try {
    const res = await apiCall("auth_change_password", { current_password, new_password });
    if (res.token) localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    document.getElementById("chg-cur-pass").value = "";
    document.getElementById("chg-new-pass").value = "";
    document.getElementById("chg-conf-pass").value = "";
    if (msgEl) msgEl.innerHTML = `<span style="color:#34D399;">✅ Mot de passe modifié. Tes autres appareils ont été déconnectés.</span>`;
  } catch (e) {
    if (msgEl) msgEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ ${escapeHtml(e.message)}</span>`;
  }
};

window.submitBetaRegister = async function () {
  const invite_code = document.getElementById("reg-code").value.trim();
  const display_name = document.getElementById("reg-name").value.trim();
  const email = document.getElementById("reg-email").value.trim();
  const email2 = (document.getElementById("reg-email2")?.value || "").trim();
  const password = document.getElementById("reg-pass").value;
  if (!invite_code) return toast("Le code d'invitation Bêta est requis.", "error");
  if (!email || password.length < 8) return toast("Saisis un email valide et un mot de passe (8 caractères min).", "error");
  if (email.toLowerCase() !== email2.toLowerCase()) return toast("Les deux adresses email sont différentes : vérifie-les, c'est par là que passe « mot de passe oublié ».", "error");
  const email_opt_in = Boolean(document.getElementById("reg-optin")?.checked);
  setSyncStatus(true, "Inscription...");
  try {
    const res = await apiCall("auth_register", { invite_code, display_name, email, password, email_opt_in, source: arrivalValue("statome_src") });
    state.emailOptIn = email_opt_in;
    try { sessionStorage.removeItem("statome_invite"); } catch {}
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    localStorage.removeItem(TIMER_KEY);
    state.books = [];
    state.sessions = [];
    state.notes = [];
    state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, sessionStartMs: null, lastEndMs: null, isFocused: true };
    saveLocalCache();
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Verrouillé");
    // Code refusé (périmé, mal recopié) : le champ redevient modifiable
    if (/invitation/i.test(String(e.message || ""))) window.unlockInviteCode();
    toast(e.message, "error");
  }
};

window.exportLibraryCsv = function () {
  if (!state.books.length) return toast("Ta bibliothèque est vide.", "error");
  const cols = [
    "title", "author", "series_name", "series_volume", "status", "page_count", "current_page",
    "audio_duration_minutes", "audio_current_minutes", "format", "genres", "fantasy_subgenres", "tags",
    "summary", "rating_global", "rating_pacing", "rating_chars", "rating_world", "rating_writing", "rating_plot",
    "final_review", "popularity_score", "price", "publisher", "publication_year", "author_country",
    "isbn", "pal_month", "pal_year", "started_at", "finished_at", "loaned_to", "loaned_at", "cover_url"
  ];
  const csvRows = [cols.join(";")];
  for (const b of state.books) {
    const row = cols.map((k) => {
      const val = Array.isArray(b[k]) ? b[k].join(" | ") : (b[k] ?? "");
      return `"${String(val).replace(/\r?\n/g, " ").replace(/"/g, '""')}"`;
    });
    csvRows.push(row.join(";"));
  }
  const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `statome_bibliotheque_${localDateKey(new Date())}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000); // pas tout de suite : Safari sur iPhone interrompt sinon le téléchargement
};

window.exportFullBackupJson = function () {
  const backup = {
    app: "StaTome",
    exported_at: new Date().toISOString(),
    books_count: state.books.length,
    sessions_count: state.sessions.length,
    notes_count: state.notes.length,
    goals: state.goals,
    radar_prefs: state.radarPrefs,
    books: state.books,
    sessions: state.sessions,
    notes: state.notes
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `statome_sauvegarde_complete_${localDateKey(new Date())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000); // pas tout de suite : Safari sur iPhone interrompt sinon le téléchargement
};

window.submitBetaFeedback = async function () {
  const cat = document.getElementById("fb-category")?.value || "Idée";
  const msgEl = document.getElementById("fb-message");
  const statusEl = document.getElementById("fb-status-msg");
  const message = (msgEl?.value || "").trim();
  if (message.length < 3) {
    if (statusEl) statusEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ Écris au moins quelques mots.</span>`;
    return;
  }
  try {
    await apiCall("submit_feedback", { category: cat, message });
    if (msgEl) msgEl.value = "";
    if (statusEl) statusEl.innerHTML = `<span style="color:#34D399;">✅ Merci ! Ton retour a bien été transmis.</span>`;
  } catch (e) {
    if (statusEl) statusEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ ${escapeHtml(e.message)}</span>`;
  }
};

window.adminDeleteFeedback = async function (feedbackId) {
  await apiCall("admin_delete_feedback", { feedback_id: feedbackId });
  window.openAdminModal();
};

// ==========================================
// CONFIDENTIALITÉ & MENTIONS LÉGALES
// ==========================================
/**
 * Informations légales. Tant que `professional` vaut false (bêta gratuite, aucune entreprise déclarée), la page applique
 * le régime de l'éditeur non professionnel : nom et adresse personnels non publiés, hébergeur indiqué.
 * À L'OUVERTURE D'UNE ENTREPRISE (et avant tout paiement) : passer `professional` à true et remplir tous les champs.
 */
const LEGAL_INFO = {
  professional: false,
  editor: "TomeFab",        // ex. « Prénom Nom, entrepreneur individuel » ou raison sociale
  address: "",       // adresse postale (ou adresse de domiciliation)
  siret: "",         // SIRET, si micro-entreprise / société
  contact: "contact@tomefab.com",       // email de contact
  publication: ""    // directeur·rice de la publication (en général l'éditeur)
};

window.openLegalModal = function () {
  const v = (s) => (s ? escapeHtml(s) : '<i style="color:#FBBF24;">à compléter</i>');
  const h = (t) => `<h4 style="margin:16px 0 6px;color:var(--primary-light);">${t}</h4>`;
  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Confidentialité & mentions légales</h3>
      <button class="btn btn-icon" onclick="window.closeModal()" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div class="legal-text">
      ${h("Éditeur")}
      ${LEGAL_INFO.professional
        ? `<p>${v(LEGAL_INFO.editor)}<br/>Adresse : ${v(LEGAL_INFO.address)}<br/>SIRET : ${v(LEGAL_INFO.siret)}<br/>Contact : ${v(LEGAL_INFO.contact)}<br/>Directeur·rice de la publication : ${v(LEGAL_INFO.publication || LEGAL_INFO.editor)}</p>`
        : `<p>StaTome, par ${v(LEGAL_INFO.editor)}, est édité <b>à titre non professionnel</b> pendant sa bêta gratuite. Comme la loi le permet dans ce cas, les coordonnées personnelles de la personne qui l'édite ne sont pas publiées ; elles sont connues de l'hébergeur.<br/>Contact : ${v(LEGAL_INFO.contact)}</p>`}

      ${h("Hébergement")}
      <p>Application et serveur : Cloudflare, Inc. (Cloudflare Workers), 101 Townsend Street, San Francisco, CA 94107, États-Unis — cloudflare.com.<br/>
      Base de données : Neon (PostgreSQL), hébergée dans l'Union européenne (Francfort).</p>

      ${h("Données que StaTome conserve")}
      <ul>
        <li><b>Ton compte</b> : prénom, email, mot de passe (jamais en clair : seule une empreinte chiffrée est gardée).</li>
        <li><b>Ta lecture</b> : livres, sessions, notes et citations, objectifs et préférences.</li>
        <li><b>Sur ton appareil</b> : une copie de ces données (stockage local du navigateur) pour que l'app fonctionne hors connexion.</li>
        <li><b>Ton utilisation, au minimum</b> : les jours où tu ouvres l'app, la provenance du lien d'inscription (par exemple Instagram) et si l'app est installée sur ton écran d'accueil. Cela sert seulement à savoir si l'app donne envie de revenir.</li>
        <li><b>Ton accord pour les e-mails</b>, s'il est donné : facultatif, et retirable à tout moment dans <b>Mon compte</b>.</li>
      </ul>
      <p>Elles servent uniquement à faire fonctionner l'app. Elles ne sont ni vendues, ni utilisées pour de la publicité.</p>

      ${h("Services tiers")}
      <ul>
        <li><b>Recherche de livres</b> : titre ou ISBN envoyés à la BnF, Google Books, Open Library et Apple Books (aucune donnée personnelle).</li>
        <li><b>Classement des genres</b> : titre et résumé d'un livre analysés par Cloudflare Workers AI.</li>
        <li><b>Mesure d'audience</b> : Cloudflare Web Analytics, sans cookie ni suivi individuel.</li>
        <li><b>Emails</b> (mot de passe oublié, et bilans ou nouveautés seulement si tu as donné ton accord) : envoyés via Resend.</li>
      </ul>

      ${h("Cookies")}
      <p>Aucun cookie publicitaire ni de suivi. Ta connexion est gardée dans le stockage local de ton appareil.</p>

      ${h("Durée de conservation")}
      <p>Tes données sont gardées tant que ton compte existe. Tu peux tout supprimer à tout moment depuis <b>Mon compte → Zone sensible</b> : l'effacement est immédiat et définitif.</p>

      ${h("Tes droits (RGPD)")}
      <p>La personne qui édite StaTome est responsable de ces données ; elle répond à l'adresse ci-dessous.<br/>
      Tu peux accéder à tes données, les corriger, les exporter (<b>Mon compte → Sauvegarde complète</b>) ou les supprimer.
      Pour toute question : ${v(LEGAL_INFO.contact)}. Tu peux aussi saisir la CNIL (cnil.fr).</p>
    </div>
  `);
};

window.setEmailOptIn = async function (box) {
  const wanted = Boolean(box.checked);
  try {
    await apiCall("set_email_opt_in", { email_opt_in: wanted });
    state.emailOptIn = wanted;
    toast(wanted ? "C'est noté : tu recevras les e-mails." : "C'est noté : plus d'e-mails de nouveautés.", "success");
  } catch (e) {
    box.checked = !wanted;
    toast(e.message, "error");
  }
};

window.openAccountModal = function () {
  const u = getAuthUser() || { name: "Lecteur", email: "", admin: false };
  const isAdmin = Boolean(u.admin);
  const planLabel = isAdmin ? "Administrateur" : (u.plan === "premium" ? "Premium" : "Bêta-testeur");

  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Mon compte</h3>
      <button class="btn btn-icon" onclick="window.closeModal()" aria-label="Fermer">${icon("x")}</button>
    </div>

    <div class="card" style="margin-top:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:1.02rem;">${escapeHtml(u.name || "Utilisateur")}</div>
          <div style="font-size:0.85rem;color:var(--muted);overflow-wrap:anywhere;">${escapeHtml(u.email || "")}</div>
        </div>
        <span class="status-badge" style="background:rgba(99,102,241,0.2);color:#818CF8;border:1px solid #6366F1;">${planLabel}</span>
      </div>
      <div style="margin-top:8px;font-size:0.85rem;color:var(--muted);">
        ${state.books.length} livres · ${state.sessions.length} sessions · ${state.notes.length} notes
      </div>
      <label style="display:flex;align-items:flex-start;gap:9px;margin:12px 0 0;font-size:0.82rem;line-height:1.45;cursor:pointer;">
        <input type="checkbox" id="acc-optin" style="width:auto;margin:3px 0 0;" ${state.emailOptIn ? "checked" : ""} onchange="window.setEmailOptIn(this)" />
        <span>Recevoir par e-mail mes bilans de lecture et les nouveautés de StaTome</span>
      </label>
    </div>

    <div class="settings-list">
      ${isInstalledApp() ? "" : `<button class="settings-row" onclick="window.openInstallModal()">${icon("download")}<span>Installer l'app sur mon téléphone</span>${icon("chevron-right")}</button>`}
      <div class="settings-title">Mes données</div>
      ${state.books.some((b) => isGraphicSeriesFormat(b.format)) ? `<button class="settings-row" onclick="window.completeMangaPages()">${icon("refresh")}<span>Compléter les pages de mes mangas</span>${icon("chevron-right")}</button>` : ""}
      <button class="settings-row" onclick="window.openCsvImportModal()">${icon("upload")}<span>Importer depuis Goodreads, StoryGraph, Babelio (CSV)</span>${icon("chevron-right")}</button>
      <button class="settings-row" onclick="window.exportLibraryCsv()">${icon("download")}<span>Exporter ma bibliothèque (CSV)</span>${icon("chevron-right")}</button>
      <button class="settings-row" onclick="window.exportFullBackupJson()">${icon("download")}<span>Sauvegarde complète (JSON)</span>${icon("chevron-right")}</button>
      <button class="settings-row" onclick="document.getElementById('restore-json-input').click()">${icon("refresh")}<span>Restaurer une sauvegarde JSON</span>${icon("chevron-right")}</button>
      <input type="file" id="restore-json-input" accept="application/json,.json" hidden onchange="window.restoreBackupFromFile(this.files[0])" />
    </div>

    <div class="settings-list">
      <div class="settings-title">Aide</div>
      <details class="settings-details">
        <summary class="settings-row">${icon("mail")}<span>Envoyer un retour ou signaler un bug</span>${icon("chevron-down")}</summary>
        <div style="padding:4px 2px 10px;">
          <label for="fb-category">Type de retour</label>
          <select id="fb-category">
            <option value="Idée">Idée / suggestion</option>
            <option value="Bug">Bug / problème</option>
            <option value="Coup de cœur">Coup de cœur</option>
          </select>
          <label for="fb-message">Ton message</label>
          <textarea id="fb-message" rows="3" placeholder="Décris ton idée ou le problème rencontré…"></textarea>
          <button class="btn btn-primary" style="width:100%;margin-top:8px;" onclick="window.submitBetaFeedback()">Envoyer</button>
          <div id="fb-status-msg" style="margin-top:6px;font-size:0.8rem;"></div>
        </div>
      </details>
    </div>

    <div class="settings-list">
      <div class="settings-title">Sécurité</div>
      <details class="settings-details">
        <summary class="settings-row">${icon("key")}<span>Changer mon mot de passe</span>${icon("chevron-down")}</summary>
        <div style="padding:4px 2px 10px;">
          <label for="chg-cur-pass">Mot de passe actuel</label>
          <input type="password" id="chg-cur-pass" autocomplete="current-password" />
          <label for="chg-new-pass">Nouveau mot de passe</label>
          <input type="password" id="chg-new-pass" autocomplete="new-password" placeholder="8 caractères minimum" />
          <label for="chg-conf-pass">Confirmer le nouveau mot de passe</label>
          <input type="password" id="chg-conf-pass" autocomplete="new-password" />
          <button class="btn btn-primary" style="width:100%;margin-top:10px;" onclick="window.submitChangeMyPassword()">Mettre à jour</button>
          <div id="chg-pass-msg" style="margin-top:7px;font-size:0.8rem;"></div>
        </div>
      </details>
      <button class="settings-row" onclick="window.logoutEverywhere()">${icon("shield")}<span>Déconnecter tous mes appareils</span>${icon("chevron-right")}</button>
      <button class="settings-row" onclick="window.openLegalModal()">${icon("shield")}<span>Confidentialité & mentions légales</span>${icon("chevron-right")}</button>
      ${isAdmin ? `<button class="settings-row" onclick="window.openAdminModal()">${icon("settings")}<span>Administration</span>${icon("chevron-right")}</button>` : ""}
    </div>

    <button class="btn" style="width:100%;margin-top:14px;" onclick="window.logoutUser()">${icon("logout")} Se déconnecter</button>
    ${!isAdmin ? `
      <details class="more-actions">
        <summary>${icon("more", { size: 16 })} Zone sensible</summary>
        <button class="btn btn-danger" style="width:100%;margin-top:8px;" onclick="window.deleteMyBetaAccount()">${icon("trash", { size: 16 })} Supprimer mon compte et mes données</button>
      </details>
    ` : ""}
  `);
};

window.restoreBackupFromFile = async function (file) {
  if (!file) return;
  if (state.books.length > 0) {
    await infoDialog("La restauration n'est possible que dans une bibliothèque vide (par exemple sur un nouveau compte).", { title: "Bibliothèque non vide" });
    return;
  }
  let backup;
  try {
    backup = JSON.parse(await file.text());
  } catch {
    toast("Ce fichier n'est pas une sauvegarde JSON lisible.", "error");
    return;
  }
  if (!backup || backup.app !== "StaTome" || !Array.isArray(backup.books)) {
    toast("Ce fichier n'est pas une sauvegarde StaTome.", "error");
    return;
  }
  const ok = await confirmDialog(
    `${backup.books.length} livres, ${(backup.sessions || []).length} sessions et ${(backup.notes || []).length} notes vont être importés.`,
    { title: "Restaurer cette sauvegarde ?", confirmLabel: "Restaurer" }
  );
  if (!ok) return;
  setSyncStatus(true, "Restauration…");
  try {
    const res = await apiCall("restore_backup", { backup });
    window.closeModal();
    await window.syncFromServer();
    toast(`Sauvegarde restaurée : ${res.books} livres, ${res.sessions} sessions, ${res.notes} notes.`, "success", 5000);
  } catch (e) {
    setSyncStatus(false, "Erreur");
    toast(e.message, "error");
  }
};

/** « Vu hier · actif 5 jours sur les 14 derniers » : jours où le compte a ouvert l'app (dates UTC). */
function adminActivityText(usr) {
  if (!usr.last_seen) return "Pas vu depuis le début de la mesure";
  const ago = Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(usr.last_seen)) / 86400000);
  const when = ago <= 0
    ? "aujourd'hui"
    : (ago === 1 ? "hier" : (ago < 7 ? `il y a ${ago} jours` : `le ${new Date(`${usr.last_seen}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}`));
  const n = usr.active_days_14;
  return `Vu ${when} · ${n > 0 ? `actif ${n} jour${n > 1 ? "s" : ""} sur les 14 derniers` : "aucune visite sur les 14 derniers jours"}`;
}

window.openAdminModal = async function () {
  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Administration</h3>
      <button class="btn btn-icon" onclick="window.closeModal()" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div id="admin-beta-box"><div style="text-align:center;color:var(--muted);font-size:0.85rem;padding:16px;">Chargement…</div></div>
  `, document.getElementById("admin-beta-box") ? { replaceTop: true } : { push: true });
  try {
    const adm = await apiCall("admin_get_dashboard");
    const s = adm.settings || { beta_open: false, invite_code: "", max_users: 10 };
    const users = adm.users || [];
    const feedbacks = adm.feedbacks || [];
    const box = document.getElementById("admin-beta-box");
    if (!box) return;

    const feedbacksHtml = feedbacks.length > 0
      ? feedbacks.map((f) => `
          <div class="admin-row">
            <div style="flex:1;min-width:0;overflow-wrap:anywhere;">
              <div><b>${escapeHtml(f.category)}</b> · <span style="color:var(--primary-light);">${escapeHtml(f.user_name)}</span>
                <span style="color:var(--muted);font-size:0.75rem;">${f.created_at ? new Date(f.created_at).toLocaleDateString("fr-FR") : ""}</span></div>
              <div style="margin-top:2px;color:#E2E8F0;white-space:pre-line;">${escapeHtml(f.message)}</div>
            </div>
            <button class="btn btn-icon" aria-label="Archiver ce retour" onclick="window.adminDeleteFeedback(${f.id})">${icon("trash", { size: 16 })}</button>
          </div>
        `).join("")
      : `<div style="font-size:0.85rem;color:var(--muted);padding:4px 0;">Aucun retour pour l'instant.</div>`;

    const usersHtml = users.map((usr) => `
      <div class="admin-row">
        <div style="min-width:0;flex:1;">
          <div><b>${escapeHtml(usr.display_name)}</b>${usr.is_admin ? ' <span style="color:#818CF8;">(admin)</span>' : ""}</div>
          <div style="color:var(--muted);font-size:0.78rem;overflow-wrap:anywhere;">${escapeHtml(usr.email)} · ${usr.books_count} livres · ${usr.sessions_count} sessions${usr.source ? ` · via ${escapeHtml(usr.source)}` : ""}${usr.email_opt_in ? " · e-mails acceptés" : ""}${usr.installed ? " · app installée" : ""}</div>
          <div class="admin-activity" style="font-size:0.78rem;margin-top:2px;">${escapeHtml(adminActivityText(usr))}</div>
          <select style="margin-top:6px;max-width:160px;padding:6px 8px;font-size:0.8rem;" aria-label="Offre de ${escapeHtml(usr.display_name)}" onchange="window.adminSetPlan(${usr.id}, this.value)">
            ${["free", "beta", "premium"].map((pl) => `<option value="${pl}" ${usr.plan === pl ? "selected" : ""}>${pl === "free" ? "Gratuit" : (pl === "beta" ? "Bêta" : "Premium")}</option>`).join("")}
          </select>
        </div>
        <div style="display:flex;gap:4px;">
          <button class="btn btn-icon" aria-label="Réinitialiser le mot de passe de ${escapeHtml(usr.display_name)}" onclick="window.adminResetUserPass(${usr.id}, '${escapeJsAttr(usr.display_name)}')">${icon("key", { size: 16 })}</button>
          ${!usr.is_admin ? `<button class="btn btn-icon btn-danger" aria-label="Supprimer ${escapeHtml(usr.display_name)}" onclick="window.adminDeleteUser(${usr.id}, '${escapeJsAttr(usr.display_name)}')">${icon("trash", { size: 16 })}</button>` : ""}
        </div>
      </div>
    `).join("");

    box.innerHTML = `
      <div class="card" style="margin-top:12px;">
        <div style="font-weight:700;margin-bottom:6px;">Inscriptions</div>
        <div class="grid-3">
          <div>
            <label for="adm-beta-open">État</label>
            <select id="adm-beta-open">
              <option value="true" ${s.beta_open ? "selected" : ""}>Ouvertes</option>
              <option value="false" ${!s.beta_open ? "selected" : ""}>Fermées</option>
            </select>
          </div>
          <div>
            <label for="adm-invite-code">Code d'invitation</label>
            <input id="adm-invite-code" value="${escapeHtml(s.invite_code || "")}" placeholder="6 car. min." />
          </div>
          <div>
            <label for="adm-max-users">Places</label>
            <input type="number" id="adm-max-users" value="${s.max_users}" min="1" max="5000" />
          </div>
        </div>
        <button class="btn btn-primary" style="width:100%;margin-top:10px;" onclick="window.saveAdminBetaSettings()">Enregistrer</button>
        ${s.beta_open && s.invite_code ? `
          <div style="margin-top:10px;font-size:0.78rem;color:var(--muted);">Liens à mettre en bio (l'inscription y est préremplie) :</div>
          ${["insta", "threads"].map((src) => `<div style="font-size:0.78rem;overflow-wrap:anywhere;user-select:all;margin-top:4px;">${escapeHtml(`${location.origin}/?invite=${encodeURIComponent(s.invite_code)}&src=${src}`)}</div>`).join("")}
        ` : `<div style="margin-top:8px;font-size:0.78rem;color:var(--muted);">Ouvre les inscriptions avec un code pour obtenir le lien à mettre en bio.</div>`}
      </div>
      <div class="card">
        <div style="font-weight:700;margin-bottom:4px;">Parcours d'entrée</div>
        ${(adm.cohorts || []).length > 0 ? adm.cohorts.map((c) => `
          <div class="admin-row"><div style="min-width:0;flex:1;font-size:0.82rem;">
            <b>${escapeHtml(c.source)}</b> · ${c.accounts} compte(s)<br/>
            <span style="color:var(--muted);">1er livre : ${c.with_book} · 1re session : ${c.with_session} · app installée : ${c.installed} · revenus le lendemain : ${c.d1}/${c.d1_eligible} · revenus après 7 jours : ${c.d7}/${c.d7_eligible}</span>
          </div></div>`).join("") : `<div style="font-size:0.82rem;color:var(--muted);">Les chiffres apparaîtront pour les comptes créés à partir de maintenant.</div>`}
      </div>
      <div class="card">
        <div style="font-weight:700;margin-bottom:4px;">Retours (${feedbacks.length})</div>
        ${feedbacksHtml}
      </div>
      <div class="card">
        <div style="font-weight:700;margin-bottom:4px;">Comptes (${users.length} / ${s.max_users})</div>
        ${usersHtml}
      </div>
    `;
  } catch (e) {
    const box = document.getElementById("admin-beta-box");
    if (box) box.innerHTML = `<div style="color:var(--danger);font-size:0.85rem;padding:12px;">${escapeHtml(e.message)}</div>`;
  }
};

window.adminSetPlan = async function (targetId, plan) {
  try {
    await apiCall("admin_set_plan", { target_user_id: targetId, plan });
    toast("Offre mise à jour.", "success");
  } catch (e) {
    toast(e.message, "error");
  }
};

window.saveAdminBetaSettings = async function () {
  const beta_open = document.getElementById("adm-beta-open").value === "true";
  const invite_code = document.getElementById("adm-invite-code").value.trim();
  const max_users = Number(document.getElementById("adm-max-users").value || 10);
  try {
    await apiCall("admin_update_settings", { beta_open, invite_code, max_users });
    toast("Réglages enregistrés.", "success");
    window.openAdminModal();
  } catch (e) {
    toast(e.message, "error");
  }
};

window.adminResetUserPass = async function (targetId, name) {
  const newPass = await promptDialog("Communique-le à la personne : elle pourra le changer ensuite.", { title: `Nouveau mot de passe pour ${name}`, label: "Mot de passe temporaire (8 caractères min.)", type: "text" });
  if (!newPass || newPass.trim().length < 8) return;
  try {
    await apiCall("admin_reset_password", { target_user_id: targetId, new_password: newPass.trim() });
    toast(`Mot de passe de ${name} réinitialisé. Ses sessions ont été déconnectées.`, "success");
  } catch (e) {
    toast(e.message, "error");
  }
};

window.adminDeleteUser = async function (targetId, name) {
  if (!(await confirmDialog("Son compte et toutes ses données seront supprimés.", { title: `Supprimer ${name} ?`, confirmLabel: "Supprimer", danger: true }))) return;
  await apiCall("admin_delete_user", { target_user_id: targetId });
  window.openAdminModal();
};

window.deleteMyBetaAccount = async function () {
  const password = await promptDialog("Ton compte, tes livres, sessions et notes seront définitivement effacés. Pense à exporter tes données avant.", { title: "Supprimer mon compte", label: "Mot de passe", type: "password", confirmLabel: "Supprimer définitivement" });
  if (!password) return;
  try {
    await apiCall("delete_my_account", { password });
    await window.logoutUser(true);
  } catch (e) {
    toast(e.message, "error");
  }
};

window.logoutEverywhere = async function () {
  if (!(await confirmDialog("Tu devras te reconnecter sur chaque appareil, y compris celui-ci.", { title: "Déconnecter tous tes appareils ?", confirmLabel: "Déconnecter" }))) return;
  try {
    await apiCall("auth_logout_everywhere", {});
  } catch {}
  await window.logoutUser(true);
};

window.logoutUser = async function (force = false) {
  const waiting = window.pendingCount ? window.pendingCount() : 0;
  if (!force && waiting > 0 && !(await confirmDialog(`${waiting} enregistrement(s) n'ont pas encore été envoyés (hors ligne). Ils seront perdus si tu te déconnectes maintenant.`, { title: "Se déconnecter quand même ?", confirmLabel: "Se déconnecter", danger: true }))) {
    return;
  }
  window.closeModal();
  window.clearLocalUserData();
  await window.checkAuthAndBoot();
};

window.checkAuthAndBoot = async function () {
  showInAppBrowserBanner();
  applyInviteToLanding();
  const token = getAuthToken();
  if (token) {
    loadLocalCache();
    showAppShell(true);
    renderCurrentTab();
    window.syncFromServer(false);
    return;
  }
  state.books = [];
  state.sessions = [];
  state.notes = [];
  showAppShell(false);
  // Arrivée avec un lien d'invitation sur un appareil déjà connu : directement le formulaire d'inscription
  if (arrivalValue("statome_invite") && document.documentElement.classList.contains("no-landing")) authScreenMode = "register";
  await loadAuthStatus();
  renderAuthView();
};

// Boot PWA
if ("serviceWorker" in navigator) {
  // Une version était-elle déjà active quand la page s'est ouverte ? Si une nouvelle prend le relais pendant qu'elle est
  // ouverte, la page tourne avec d'anciens fichiers : on propose de recharger (c'est ce qui rendait des boutons inertes).
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) window.showUpdateBanner();
  });
  navigator.serviceWorker.register("/sw.js").then((reg) => {
    // Cherche une mise à jour quand l'app revient au premier plan (une PWA peut rester ouverte des jours)
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}

/** Bandeau « Nouvelle version disponible » (une seule fois, jusqu'au rechargement). */
window.showUpdateBanner = function () {
  if (document.getElementById("update-banner")) return;
  const bar = document.createElement("div");
  bar.id = "update-banner";
  bar.setAttribute("role", "status");
  bar.innerHTML = `<span>Nouvelle version de StaTome disponible.</span><button type="button" class="btn btn-primary" onclick="location.reload()">Recharger</button><button type="button" class="update-banner-close" aria-label="Plus tard" onclick="this.parentNode.remove()">✕</button>`;
  document.body.appendChild(bar);
};
window.checkAuthAndBoot();
