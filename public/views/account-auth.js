/**
 * StaTome — Vue 6 : Authentification, Mon Compte, Retours Bêta, Exports CSV/JSON complets, Admin & Démarrage PWA
 */

// ==========================================
// 6. AUTHENTIFICATION & ESPACES UTILISATEURS ISOLÉS
// ==========================================
function showAppShell(authenticated) {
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

function renderAuthView(statusObj = null) {
  if (statusObj) lastAuthStatus = statusObj;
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
            Créez votre compte personnel pour rattacher votre bibliothèque actuelle.
          </div>
        </div>
        <label>Jeton d'installation *</label>
        <input id="auth-setup-token" placeholder="Valeur de SETUP_TOKEN (configuration du Worker)" autocomplete="off" />
        <label>Votre prénom</label>
        <input id="auth-name" value="" placeholder="Votre prénom" />
        <label>Votre email *</label>
        <input type="email" id="auth-email" placeholder="votre@email.com" />
        <label>Choisissez un mot de passe *</label>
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

  if (!canSignup && authScreenMode === "register") {
    authScreenMode = "login";
  }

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

      ${authScreenMode === "login" ? `
        <label>Email</label>
        <input type="email" id="login-email" placeholder="votre@email.com" />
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
          Recevez un code à 6 chiffres par email (valable 15 min) pour choisir un nouveau mot de passe.
        </div>
        <label>Votre email</label>
        <input type="email" id="forgot-email" value="${escapeHtml(window._forgotEmail || "")}" placeholder="votre@email.com" />
        <button class="btn btn-primary" style="width:100%;margin-top:12px;padding:11px;" onclick="window.submitForgotRequest()">
          📧 Envoyer le code par email
        </button>
        <div id="forgot-msg-box" style="margin-top:10px;font-size:0.8rem;"></div>
        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);">
          <div style="font-size:0.8rem;font-weight:700;margin-bottom:4px;">Déjà reçu votre code ?</div>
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
        <input id="reg-code" placeholder="Entrez votre code d'invitation" style="border-color:var(--primary-light);font-weight:700;" />
        <label>Votre prénom *</label>
        <input id="reg-name" placeholder="Ex: Camille" />
        <label>Votre email *</label>
        <input type="email" id="reg-email" placeholder="votre@email.com" />
        <label>Choisissez un mot de passe *</label>
        <input type="password" id="reg-pass" placeholder="${minPass} caractères minimum" onkeydown="if(event.key==='Enter')window.submitBetaRegister()" />
        <button class="btn btn-success" style="width:100%;margin-top:18px;padding:14px;" onclick="window.submitBetaRegister()">
          ✨ Créer mon espace Bêta-Testeur
        </button>
      `}
    </div>
  `;
}

window.setAuthScreenMode = function (m) {
  authScreenMode = m;
  renderAuthView();
};

window.submitOwnerSetup = async function () {
  const setup_token = document.getElementById("auth-setup-token").value.trim();
  const display_name = document.getElementById("auth-name").value.trim() || "Propriétaire";
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-pass").value;
  if (!setup_token || !email || password.length < 8) {
    return alert("Veuillez renseigner le jeton d'installation, votre email et un mot de passe d'au moins 8 caractères.");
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
    alert(e.message);
  }
};

window.submitLogin = async function () {
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-pass").value;
  if (!email || !password) return alert("Veuillez saisir votre email et votre mot de passe.");
  setSyncStatus(true, "Connexion...");
  try {
    const res = await apiCall("auth_login", { email, password });
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Verrouillé");
    alert(e.message);
  }
};

window.submitForgotRequest = async function () {
  const email = (document.getElementById("forgot-email")?.value || "").trim();
  const box = document.getElementById("forgot-msg-box");
  if (!email || !email.includes("@")) {
    if (box) box.innerHTML = `<span style="color:#FCA5A5;">⚠️ Veuillez saisir une adresse email valide.</span>`;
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
    return alert("Veuillez saisir votre email, le code à 6 chiffres et un nouveau mot de passe (8 caractères min).");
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
    alert(e.message);
  }
};

window.submitChangeMyPassword = async function () {
  const current_password = document.getElementById("chg-cur-pass")?.value || "";
  const new_password = document.getElementById("chg-new-pass")?.value || "";
  const confirm_password = document.getElementById("chg-conf-pass")?.value || "";
  const msgEl = document.getElementById("chg-pass-msg");
  if (!current_password || new_password.length < 8) {
    if (msgEl) msgEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ Saisissez votre mot de passe actuel et un nouveau (8 caractères min).</span>`;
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
    if (msgEl) msgEl.innerHTML = `<span style="color:#34D399;">✅ Mot de passe modifié. Vos autres appareils ont été déconnectés.</span>`;
  } catch (e) {
    if (msgEl) msgEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ ${escapeHtml(e.message)}</span>`;
  }
};

window.submitBetaRegister = async function () {
  const invite_code = document.getElementById("reg-code").value.trim();
  const display_name = document.getElementById("reg-name").value.trim();
  const email = document.getElementById("reg-email").value.trim();
  const password = document.getElementById("reg-pass").value;
  if (!invite_code) return alert("Le code d'invitation Bêta est requis.");
  if (!email || password.length < 8) return alert("Veuillez saisir un email valide et un mot de passe (8 caractères min).");
  setSyncStatus(true, "Inscription...");
  try {
    const res = await apiCall("auth_register", { invite_code, display_name, email, password });
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
    localStorage.removeItem(TIMER_KEY);
    state.books = [];
    state.sessions = [];
    state.notes = [];
    state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, isFocused: true };
    saveLocalCache();
    showAppShell(true);
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Verrouillé");
    alert(e.message);
  }
};

window.exportLibraryCsv = function () {
  if (!state.books.length) return alert("Votre bibliothèque est vide.");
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
  URL.revokeObjectURL(url);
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
  URL.revokeObjectURL(url);
};

window.submitBetaFeedback = async function () {
  const cat = document.getElementById("fb-category")?.value || "Idée";
  const msgEl = document.getElementById("fb-message");
  const statusEl = document.getElementById("fb-status-msg");
  const message = (msgEl?.value || "").trim();
  if (message.length < 3) {
    if (statusEl) statusEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ Écrivez au moins quelques mots.</span>`;
    return;
  }
  try {
    await apiCall("submit_feedback", { category: cat, message });
    if (msgEl) msgEl.value = "";
    if (statusEl) statusEl.innerHTML = `<span style="color:#34D399;">✅ Merci ! Votre retour a bien été transmis.</span>`;
  } catch (e) {
    if (statusEl) statusEl.innerHTML = `<span style="color:#FCA5A5;">⚠️ ${escapeHtml(e.message)}</span>`;
  }
};

window.adminDeleteFeedback = async function (feedbackId) {
  await apiCall("admin_delete_feedback", { feedback_id: feedbackId });
  window.openAccountModal();
};

window.openAccountModal = async function () {
  const u = getAuthUser() || { name: "Lecteur", email: "", admin: false };
  const isAdmin = Boolean(u.admin);

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h3 style="margin:0;">👤 Mon Compte StaTome</h3>
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
    </div>
    <div class="card" style="margin-top:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-weight:700;font-size:1.02rem;">${escapeHtml(u.name || "Utilisateur")}</div>
          <div style="font-size:0.82rem;color:var(--muted);">${escapeHtml(u.email || "")}</div>
        </div>
        <span class="status-badge" style="background:rgba(99,102,241,0.2);color:#818CF8;border:1px solid #6366F1;">
          ${isAdmin ? "👑 Propriétaire" : "✨ Bêta-Testeur"}
        </span>
      </div>
      <div style="margin-top:10px;font-size:0.78rem;color:#34D399;">
        🛡️ Bibliothèque personnelle isolée (${state.books.length} livres • ${state.sessions.length} sessions • ${state.notes.length} notes)
      </div>
      <div class="grid-3" style="margin-top:12px;">
        <button class="btn btn-primary" style="font-size:0.76rem;padding:9px 6px;" onclick="window.openCsvImportModal()">📥 Import CSV</button>
        <button class="btn" style="font-size:0.76rem;padding:9px 6px;" onclick="window.exportLibraryCsv()">📤 Export CSV</button>
        <button class="btn" style="font-size:0.76rem;padding:9px 6px;" onclick="window.exportFullBackupJson()" title="Livres + Sessions + Notes + Objectifs">💾 Backup JSON</button>
      </div>

      <details style="margin-top:10px;background:rgba(15,23,42,0.55);border:1px solid var(--border);border-radius:10px;padding:9px 11px;">
        <summary style="cursor:pointer;font-size:0.8rem;font-weight:700;color:var(--primary-light);">💬 Envoyer un retour ou signaler un bug</summary>
        <div style="margin-top:8px;">
          <label style="margin-top:2px;">Type de retour</label>
          <select id="fb-category">
            <option value="Idée">💡 Idée / Suggestion</option>
            <option value="Bug">🐛 Bug / Problème</option>
            <option value="Coup de cœur">❤️ Coup de cœur</option>
          </select>
          <label>Votre message</label>
          <textarea id="fb-message" rows="3" placeholder="Décrivez votre idée ou le bug rencontré..."></textarea>
          <button class="btn btn-primary" style="width:100%;margin-top:8px;padding:9px;font-size:0.82rem;" onclick="window.submitBetaFeedback()">
            📨 Envoyer mon retour
          </button>
          <div id="fb-status-msg" style="margin-top:6px;font-size:0.78rem;"></div>
        </div>
      </details>

      <details style="margin-top:8px;background:rgba(15,23,42,0.55);border:1px solid var(--border);border-radius:10px;padding:9px 11px;">
        <summary style="cursor:pointer;font-size:0.8rem;font-weight:700;color:var(--primary-light);">🔑 Changer mon mot de passe</summary>
        <div style="margin-top:8px;">
          <label style="margin-top:4px;">Mot de passe actuel</label>
          <input type="password" id="chg-cur-pass" placeholder="••••••••" />
          <label>Nouveau mot de passe</label>
          <input type="password" id="chg-new-pass" placeholder="8 caractères minimum" />
          <label>Confirmer le nouveau mot de passe</label>
          <input type="password" id="chg-conf-pass" placeholder="••••••••" />
          <button class="btn btn-primary" style="width:100%;margin-top:10px;padding:9px;font-size:0.82rem;" onclick="window.submitChangeMyPassword()">
            💾 Mettre à jour le mot de passe
          </button>
          <div id="chg-pass-msg" style="margin-top:7px;font-size:0.78rem;"></div>
        </div>
      </details>

      <button class="btn btn-danger" style="width:100%;margin-top:8px;font-size:0.8rem;padding:9px;" onclick="window.logoutUser()">🚪 Déconnexion</button>
      <button class="btn" style="width:100%;margin-top:8px;font-size:0.76rem;padding:8px;" onclick="window.logoutEverywhere()">Déconnecter tous mes appareils</button>
      ${!isAdmin ? `
        <button class="btn btn-danger" style="width:100%;margin-top:8px;font-size:0.76rem;padding:8px;" onclick="window.deleteMyBetaAccount()">
          🗑️ Supprimer définitivement mon compte et mes données
        </button>
      ` : ""}
    </div>
    ${isAdmin ? `<div id="admin-beta-box"><div style="text-align:center;color:var(--muted);font-size:0.82rem;padding:12px;">Chargement du panneau Bêta...</div></div>` : ""}
  `);

  if (isAdmin) {
    try {
      const adm = await apiCall("admin_get_dashboard");
      const s = adm.settings || { beta_open: false, invite_code: "", max_users: 10 };
      const users = adm.users || [];
      const feedbacks = adm.feedbacks || [];
      const box = document.getElementById("admin-beta-box");
      if (!box) return;

      const feedbacksHtml = feedbacks.length > 0
        ? feedbacks.map((f) => {
            const dStr = f.created_at ? new Date(f.created_at).toLocaleDateString("fr-FR") : "";
            const catIcon = f.category === "Bug" ? "🐛" : (f.category === "Coup de cœur" ? "❤️" : "💡");
            return `
              <div style="display:flex;justify-content:space-between;align-items:start;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);font-size:0.78rem;">
                <div style="flex:1;min-width:0;overflow-wrap:anywhere;">
                  <div><b>${catIcon} ${escapeHtml(f.category)}</b> — <span style="color:var(--primary-light);">${escapeHtml(f.user_name)}</span> <span style="color:var(--muted);font-size:0.72rem;">(${dStr})</span></div>
                  <div style="margin-top:2px;color:#E2E8F0;white-space:pre-line;">${escapeHtml(f.message)}</div>
                </div>
                <button class="btn btn-danger" style="padding:3px 7px;font-size:0.72rem;flex-shrink:0;" title="Archiver / Supprimer" onclick="window.adminDeleteFeedback(${f.id})">✕</button>
              </div>
            `;
          }).join("")
        : `<div style="font-size:0.78rem;color:var(--muted);padding:4px 0;">Aucun retour reçu pour l'instant.</div>`;

      const usersHtml = users
        .map((usr) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);font-size:0.8rem;">
            <div style="min-width:0;flex:1;">
              <div><b>${escapeHtml(usr.display_name)}</b> ${usr.is_admin ? '<span style="color:#818CF8;">(Vous)</span>' : ""}</div>
              <div style="color:var(--muted);font-size:0.74rem;">${escapeHtml(usr.email)} • ${usr.books_count} livres • ${usr.sessions_count} sessions</div>
            </div>
            <div style="display:flex;gap:5px;margin-left:8px;">
              <button class="btn" style="padding:4px 8px;font-size:0.72rem;" onclick="window.adminResetUserPass(${usr.id}, '${escapeJsAttr(usr.display_name)}')" title="Réinitialiser son mot de passe">🔑 MDP</button>
              ${!usr.is_admin ? `<button class="btn btn-danger" style="padding:4px 8px;font-size:0.72rem;" onclick="window.adminDeleteUser(${usr.id}, '${escapeJsAttr(usr.display_name)}')" title="Supprimer ce testeur">🗑️</button>` : ""}
            </div>
          </div>
        `)
        .join("");

      box.innerHTML = `
        <div class="card" style="border-color:#6366F1;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span style="font-weight:800;font-size:0.95rem;color:var(--primary-light);">🛠️ Gestion Bêta-Testeurs</span>
            <span style="font-weight:700;font-size:0.82rem;color:#34D399;">${users.length} / ${s.max_users} places</span>
          </div>

          <div class="grid-3">
            <div>
              <label>Inscriptions Bêta</label>
              <select id="adm-beta-open">
                <option value="true" ${s.beta_open ? "selected" : ""}>🟢 Ouvertes</option>
                <option value="false" ${!s.beta_open ? "selected" : ""}>🔴 Fermées</option>
              </select>
            </div>
            <div>
              <label>Code d'invitation</label>
              <input id="adm-invite-code" value="${escapeHtml(s.invite_code)}" />
            </div>
            <div>
              <label>Max utilisateurs</label>
              <input type="number" id="adm-max-users" value="${s.max_users}" min="1" max="500" />
            </div>
          </div>

          <button class="btn btn-primary" style="width:100%;margin-top:10px;padding:9px;font-size:0.84rem;" onclick="window.saveAdminBetaSettings()">
            💾 Enregistrer les réglages Bêta
          </button>

          <div style="margin-top:14px;font-weight:700;font-size:0.83rem;margin-bottom:4px;">
            💬 Retours Bêta-Testeurs (${feedbacks.length})
          </div>
          ${feedbacksHtml}

          <div style="margin-top:14px;font-weight:700;font-size:0.83rem;margin-bottom:4px;">
            👥 Comptes inscrits (${users.length}/${s.max_users})
          </div>
          ${usersHtml}
        </div>
      `;
    } catch (e) {
      const box = document.getElementById("admin-beta-box");
      if (box) box.innerHTML = `<div style="color:var(--danger);font-size:0.8rem;">Erreur chargement admin: ${escapeHtml(e.message)}</div>`;
    }
  }
};

window.saveAdminBetaSettings = async function () {
  const beta_open = document.getElementById("adm-beta-open").value === "true";
  const invite_code = document.getElementById("adm-invite-code").value.trim();
  const max_users = Number(document.getElementById("adm-max-users").value || 10);
  await apiCall("admin_update_settings", { beta_open, invite_code, max_users });
  alert("Réglages Bêta mis à jour !");
  window.openAccountModal();
};

window.adminResetUserPass = async function (targetId, name) {
  const newPass = prompt(`Saisissez un nouveau mot de passe temporaire pour ${name} (8 caractères min) :`);
  if (!newPass || newPass.trim().length < 8) return;
  try {
    await apiCall("admin_reset_password", { target_user_id: targetId, new_password: newPass.trim() });
    alert(`Mot de passe de ${name} réinitialisé. Ses sessions ont été déconnectées.`);
  } catch (e) {
    alert(e.message);
  }
};

window.adminDeleteUser = async function (targetId, name) {
  if (!confirm(`Supprimer le compte bêta-testeur de ${name} et libérer sa place ?`)) return;
  await apiCall("admin_delete_user", { target_user_id: targetId });
  window.openAccountModal();
};

window.deleteMyBetaAccount = async function () {
  const password = prompt("Suppression définitive de votre compte et de toutes vos données.\n\nSaisissez votre mot de passe pour confirmer :");
  if (!password) return;
  try {
    await apiCall("delete_my_account", { password });
    await window.logoutUser(true);
  } catch (e) {
    alert(e.message);
  }
};

window.logoutEverywhere = async function () {
  if (!confirm("Déconnecter StaTome sur tous vos appareils (y compris celui-ci) ?")) return;
  try {
    await apiCall("auth_logout_everywhere", {});
  } catch {}
  await window.logoutUser(true);
};

window.logoutUser = async function (force = false) {
  const waiting = window.pendingCount ? window.pendingCount() : 0;
  if (!force && waiting > 0 && !confirm(`${waiting} enregistrement(s) n'ont pas encore été envoyés (hors ligne). Ils seront perdus si vous vous déconnectez maintenant. Continuer ?`)) {
    return;
  }
  window.closeModal();
  localStorage.removeItem(OUTBOX_KEY);
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  localStorage.removeItem(CACHE_KEY);
  localStorage.removeItem(TIMER_KEY);
  state.books = [];
  state.sessions = [];
  state.notes = [];
  state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, isFocused: true };
  await window.checkAuthAndBoot();
};

window.checkAuthAndBoot = async function () {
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
  try {
    const status = await apiCall("auth_status");
    renderAuthView(status);
  } catch {
    renderAuthView();
  }
};

// Boot PWA
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
window.checkAuthAndBoot();
