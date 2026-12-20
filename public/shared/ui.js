/**
 * StaTome — Composants d'interface communs : icônes SVG, toasts, confirmations et saisies.
 *
 * Remplace les `alert` / `confirm` / `prompt` natifs (bloquants et mal rendus en PWA iOS).
 * Icônes : tracés inspirés de Lucide (licence ISC), 24×24, trait `currentColor`.
 */
(function initStaTomeUi(root) {
  const ICONS = {
    "book-open": '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    library: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    chart: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M8 7v10"/><path d="M12 7v10"/><path d="M16 7v10"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    quote: '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
    stop: '<rect width="14" height="14" x="5" y="5" rx="2"/>',
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
    note: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
    timer: '<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" x2="12" y1="2" y2="15"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    pin: '<line x1="12" x2="12" y1="17" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/>',
    "chevron-down": '<path d="m6 9 6 6 6-6"/>',
    "chevron-left": '<path d="m15 18-6-6 6-6"/>',
    "chevron-right": '<path d="m9 18 6-6-6-6"/>',
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    dice: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="8.5" cy="8.5" r="1"/><circle cx="15.5" cy="15.5" r="1"/><circle cx="12" cy="12" r="1"/>',
    calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    offline: '<path d="M12 20h.01"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/><path d="M5 12.86a10 10 0 0 1 5.17-2.69"/><path d="M19 12.86a10 10 0 0 0-2-1.52"/><path d="M2 8.82a15 15 0 0 1 4.18-2.64"/><path d="M22 8.82a15 15 0 0 0-11.29-3.76"/><path d="m2 2 20 20"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    headphones: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
    tablet: '<rect width="16" height="20" x="4" y="2" rx="2"/><line x1="12" x2="12.01" y1="18" y2="18"/>',
    newspaper: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'
  };

  /** Icône SVG en ligne. `label` = texte alternatif (sinon icône décorative). */
  function icon(name, opts = {}) {
    const size = opts.size || 18;
    const body = ICONS[name] || ICONS.more;
    const a11y = opts.label ? `role="img" aria-label="${String(opts.label).replace(/"/g, "&quot;")}"` : 'aria-hidden="true"';
    const fill = name === "play" || (name === "star" && opts.filled) ? "currentColor" : "none";
    return `<svg class="icon ${opts.className || ""}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${a11y}>${body}</svg>`;
  }

  // ------------------------------------------
  // Toasts
  // ------------------------------------------
  function toastHost() {
    let host = document.getElementById("toast-host");
    if (!host) {
      host = document.createElement("div");
      host.id = "toast-host";
      host.setAttribute("role", "status");
      host.setAttribute("aria-live", "polite");
      document.body.appendChild(host);
    }
    return host;
  }

  /** Message éphémère non bloquant. type : "info" | "success" | "error". */
  function toast(message, type = "info", durationMs = 3200) {
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.textContent = String(message || "");
    toastHost().appendChild(el);
    requestAnimationFrame(() => el.classList.add("visible"));
    setTimeout(() => {
      el.classList.remove("visible");
      setTimeout(() => el.remove(), 250);
    }, durationMs);
  }

  // ------------------------------------------
  // Boîtes de dialogue (au-dessus de la modale principale)
  // ------------------------------------------
  function uiDialog() {
    let dlg = document.getElementById("ui-dialog");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "ui-dialog";
      dlg.className = "ui-dialog";
      document.body.appendChild(dlg);
    }
    return dlg;
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function openUiDialog({ title, message, input = null, confirmLabel = "Valider", cancelLabel = "Annuler", danger = false, showCancel = true }) {
    return new Promise((resolve) => {
      const dlg = uiDialog();
      dlg.innerHTML = `
        <form method="dialog" class="ui-dialog-body">
          ${title ? `<h3 class="ui-dialog-title">${esc(title)}</h3>` : ""}
          ${message ? `<p class="ui-dialog-message">${esc(message)}</p>` : ""}
          ${input ? `
            <label for="ui-dialog-input">${esc(input.label || "")}</label>
            <input id="ui-dialog-input" type="${esc(input.type || "text")}" value="${esc(input.value || "")}" placeholder="${esc(input.placeholder || "")}" autocomplete="${input.type === "password" ? "current-password" : "off"}" />
          ` : ""}
          <div class="ui-dialog-actions">
            ${showCancel ? `<button type="button" class="btn" data-ui="cancel">${esc(cancelLabel)}</button>` : ""}
            <button type="submit" class="btn ${danger ? "btn-danger-solid" : "btn-primary"}" data-ui="ok">${esc(confirmLabel)}</button>
          </div>
        </form>
      `;
      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        if (dlg.open) dlg.close();
        resolve(val);
      };
      dlg.querySelector('[data-ui="cancel"]')?.addEventListener("click", () => finish(input ? null : false));
      dlg.querySelector("form").addEventListener("submit", (e) => {
        e.preventDefault();
        finish(input ? dlg.querySelector("#ui-dialog-input").value : true);
      });
      dlg.addEventListener("cancel", (e) => {
        e.preventDefault();
        finish(input ? null : false);
      }, { once: true });
      dlg.showModal();
      const focusEl = dlg.querySelector("#ui-dialog-input") || dlg.querySelector('[data-ui="ok"]');
      if (focusEl) focusEl.focus();
    });
  }

  /** Confirmation : renvoie une promesse de booléen. */
  function confirmDialog(message, opts = {}) {
    return openUiDialog({ title: opts.title || "", message, confirmLabel: opts.confirmLabel || "Confirmer", danger: Boolean(opts.danger) });
  }

  /** Saisie : renvoie une promesse de chaîne, ou null si annulé. */
  function promptDialog(message, opts = {}) {
    return openUiDialog({
      title: opts.title || "",
      message,
      input: { label: opts.label || "", type: opts.type || "text", value: opts.value || "", placeholder: opts.placeholder || "" },
      confirmLabel: opts.confirmLabel || "Valider"
    });
  }

  /** Information importante qui demande une lecture (remplace `alert`). */
  function infoDialog(message, opts = {}) {
    return openUiDialog({ title: opts.title || "", message, confirmLabel: "OK", showCancel: false });
  }

  // ------------------------------------------
  // Couvertures : image, ou tuile colorée portant le titre quand elle manque ou ne charge pas
  // ------------------------------------------
  function coverHue(title) {
    let h = 7;
    for (const ch of String(title || "")) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  }

  function coverPlaceholder({ title = "", w, h, radius = 6, shadow = false }) {
    const hue = coverHue(title);
    const fs = Math.max(8, Math.round(w / 5.2));
    const label = String(title || "").trim();
    // Trop petite pour un titre lisible : initiales des mots significatifs
    const shown = w < 48
      ? label.split(/\s+/).filter((x) => x.length > 2 || /^\d+$/.test(x)).map((x) => x[0]).join("").slice(0, 3).toUpperCase() || label.slice(0, 2).toUpperCase()
      : label;
    return `<div class="cover-ph" role="img" aria-label="Couverture de ${esc(label)}" style="width:${w}px;height:${h}px;border-radius:${radius}px;font-size:${w < 48 ? Math.max(11, Math.round(w / 3)) : fs}px;background:linear-gradient(150deg,hsl(${hue} 42% 34%),hsl(${(hue + 45) % 360} 48% 18%));${shadow ? "box-shadow:0 4px 12px rgba(0,0,0,0.45);" : ""}"><span>${esc(shown)}</span></div>`;
  }

  /** Couverture d'un livre. `kind` : "book" | "author" (les auteurs affichent leurs initiales). */
  function cover({ url = "", title = "", w = 42, h = 62, radius = 6, shadow = false, kind = "book" }) {
    const safeTitle = kind === "author"
      ? String(title || "").split(/\s+/).map((p) => p[0] || "").join("").slice(0, 2).toUpperCase()
      : title;
    const ph = coverPlaceholder({ title: safeTitle, w, h, radius, shadow });
    if (!url) return ph;
    return `<img class="cover-img" src="${esc(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="${w}" height="${h}" data-ph="${esc(ph)}" style="width:${w}px;height:${h}px;object-fit:cover;border-radius:${radius}px;flex-shrink:0;${shadow ? "box-shadow:0 4px 12px rgba(0,0,0,0.45);" : ""}" onerror="window.STATOME_UI.coverError(this)" />`;
  }

  /** Image introuvable : on la remplace par la tuile colorée. */
  function coverError(img) {
    const html = img.getAttribute("data-ph");
    if (!html) return;
    const failedUrl = img.getAttribute("src");
    img.removeAttribute("onerror");
    img.outerHTML = html;
    // L'application cherche alors une autre couverture pour ce livre
    if (typeof window.onCoverBroken === "function") window.onCoverBroken(failedUrl);
  }

  root.STATOME_UI = { icon, toast, confirmDialog, promptDialog, infoDialog, cover, coverError, ICON_NAMES: Object.keys(ICONS) };
})(window);
