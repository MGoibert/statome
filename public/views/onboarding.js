/**
 * StaTome — Premiers pas : la carte « Pour bien démarrer » et l'installation sur l'écran d'accueil.
 * Les étapes sont déduites des données existantes ; rien n'est bloquant, tout se referme.
 */
const ONBOARDING_MAX_SESSIONS = 5; // au-delà, la personne a pris ses marques
let deferredInstallPrompt = null;

function deviceKey(name) {
  const u = getAuthUser() || {};
  return `statome_${name}_${u.uid || u.id || u.email || "moi"}`;
}
function isDismissed(name) {
  try { return localStorage.getItem(deviceKey(name)) === "1"; } catch { return false; }
}
window.dismissOnboarding = function (name) {
  try { localStorage.setItem(deviceKey(name), "1"); } catch {}
  renderCurrentTab();
};

function isInstalledApp() {
  return Boolean((window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone);
}

/** « ios », « android », « prompt » (ordinateur qui sait installer) ou "" : rien à proposer. */
function installPlatform() {
  const ua = navigator.userAgent || "";
  if (isInstalledApp() || IN_APP_BROWSER_RE.test(ua)) return ""; // navigateur intégré : le bandeau dédié s'en charge
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return deferredInstallPrompt ? "prompt" : "";
}

function installStepsHtml(platform) {
  if (deferredInstallPrompt) {
    return `<button type="button" class="btn btn-primary" style="width:100%;" onclick="window.promptInstall()">${icon("download", { size: 16 })} Installer StaTome</button>`;
  }
  const steps = platform === "ios"
    ? [`Touche le bouton <b>Partager</b> ${icon("share", { size: 15 })} de ton navigateur`, "Choisis <b>Sur l'écran d'accueil</b>, puis <b>Ajouter</b>"]
    : ["Ouvre le menu <b>⋮</b> de ton navigateur", "Choisis <b>Ajouter à l'écran d'accueil</b> ou <b>Installer l'application</b>"];
  return `<ol class="install-steps">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
}

window.promptInstall = async function () {
  const p = deferredInstallPrompt;
  if (!p) return;
  deferredInstallPrompt = null; // utilisable une seule fois
  await p.prompt();
  const choice = await p.userChoice.catch(() => null);
  if (choice && choice.outcome !== "accepted") window.dismissOnboarding("install_hidden");
  else renderCurrentTab();
};

window.openInstallModal = function () {
  const platform = installPlatform();
  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Installer StaTome</h3>
      <button class="btn btn-icon" onclick="window.closeModal()" aria-label="Fermer">${icon("x")}</button>
    </div>
    <p style="font-size:0.86rem;color:var(--muted);line-height:1.5;">Comme une application : une icône sur ton téléphone, en plein écran, sans magasin d'applications.</p>
    ${isInstalledApp()
      ? `<p><b>C'est déjà fait</b> : tu utilises l'application installée.</p>`
      : (platform ? installStepsHtml(platform) : `<p style="font-size:0.86rem;">Ouvre <b>statome.com</b> sur ton téléphone, dans Safari ou Chrome, puis reviens ici.</p>`)}
  `);
};

function onboardingSteps() {
  return [
    {
      done: state.books.length > 0, title: "Ajoute un livre", hint: "Scan, recherche, ou import de ta bibliothèque",
      actions: [["Ajouter", "window.switchTab('add')"], ["Importer", "window.openCsvImportModal()"]]
    },
    {
      done: state.sessions.length > 0, title: "Enregistre ta première lecture", hint: "Avec Marque-page ou le chrono",
      actions: state.books.length > 0 ? [["Lire", "window.startFirstSession()"]] : []
    },
    {
      done: state.goalsChosen === true, title: "Choisis un objectif", hint: "Combien de livres cette année ? Modifiable à tout moment",
      actions: [["Choisir", "window.chooseFirstGoal()"]]
    }
  ];
}

function onboardingCardHtml() {
  // `goalsChosen` n'est connu qu'après la première synchronisation : pas de carte qui clignote au démarrage
  if (typeof state.goalsChosen !== "boolean" || state.sessions.length >= ONBOARDING_MAX_SESSIONS || isDismissed("onboarding_hidden")) return "";
  const steps = onboardingSteps();
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return "";
  return `
    <div class="card onboarding-card">
      <div class="onboarding-head">
        <b>Pour bien démarrer</b><span>${done} / ${steps.length}</span>
        <button type="button" class="btn btn-icon" aria-label="Masquer « Pour bien démarrer »" onclick="window.dismissOnboarding('onboarding_hidden')">${icon("x", { size: 15 })}</button>
      </div>
      ${steps.map((s) => `
        <div class="onboarding-step ${s.done ? "done" : ""}">
          <span class="onboarding-check" aria-hidden="true">${s.done ? icon("check", { size: 14 }) : ""}</span>
          <div class="onboarding-text"><b>${s.title}</b>${s.done ? `<span class="sr-only"> (fait)</span>` : `<span>${s.hint}</span>`}</div>
          ${s.done ? "" : `<div class="onboarding-actions">${s.actions.map(([label, js]) => `<button type="button" class="btn" onclick="${js}">${label}</button>`).join("")}</div>`}
        </div>`).join("")}
    </div>`;
}

function installCardHtml() {
  const platform = installPlatform();
  if (!platform || state.sessions.length === 0 || isDismissed("install_hidden")) return "";
  return `
    <div class="card install-card">
      <div class="onboarding-head">
        <b>Garde StaTome sous la main</b>
        <button type="button" class="btn btn-icon" aria-label="Ne plus proposer l'installation" onclick="window.dismissOnboarding('install_hidden')">${icon("x", { size: 15 })}</button>
      </div>
      <p>Installe l'app sur ton écran d'accueil : elle s'ouvre en plein écran, comme les autres.</p>
      ${installStepsHtml(platform)}
    </div>`;
}

/** Ajoute les cartes à l'écran Lecture, sans toucher à son contenu. */
window.decorateReadingView = function (el) {
  const top = onboardingCardHtml();
  // Bibliothèque vide : le mot de bienvenue d'abord, les étapes ensuite
  if (top) el.insertAdjacentHTML(state.books.length === 0 ? "beforeend" : "afterbegin", top);
  const bottom = installCardHtml();
  if (bottom) el.insertAdjacentHTML("beforeend", bottom);
};

window.startFirstSession = function () {
  const current = state.books.find((b) => b.status === "En cours");
  if (current) {
    state.selectedBookId = current.id;
    window.switchTab("reading");
    document.querySelector("#view-reading .log-choices, #view-reading .book-hero")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const next = state.books.find((b) => normalizeBookStatus(b.status) === "Bibliothèque") || null;
  if (next) window.startPickedBook(next.id);
  else window.switchTab("library");
};

window.chooseFirstGoal = async function () {
  const asked = await promptDialog("Un repère, pas une obligation. Tu pourras le changer dans « Objectifs ».", {
    title: "Combien de livres aimerais-tu lire cette année ?", label: "Livres cette année", type: "number", value: "12"
  });
  if (asked === null) return;
  const books = parseInt(asked, 10);
  if (!(books >= 1 && books <= 500)) return toast("Choisis entre 1 et 500 livres.", "error");
  const cfg = getGoalsConfig();
  const yearly = cfg.items.find((x) => x.metric === "books" && x.period === "year");
  if (yearly) Object.assign(yearly, { target: books, enabled: true, pinned: true });
  await window.saveGoalsConfigToServer(false);
  toast(`Objectif : ${books} livre${books > 1 ? "s" : ""} cette année.`, "success");
};

/** Note côté serveur que ce compte utilise l'app installée (une seule fois par appareil). */
window.reportInstalled = async function (force = false) {
  if (!(force || isInstalledApp()) || !getAuthToken() || isDismissed("install_reported")) return;
  try {
    await apiCall("mark_installed", {});
    localStorage.setItem(deviceKey("install_reported"), "1");
  } catch {}
};

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (state.activeTab === "reading" && getAuthToken() && !document.querySelector("dialog[open]")) renderCurrentTab();
});
window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  window.reportInstalled(true);
});
