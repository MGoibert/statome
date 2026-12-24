/**
 * StaTome — Partager une liste de livres (wishlist, à lire, coups de cœur…) : fenêtre avec les livres cochés,
 * aperçu du texte, puis Copier / Partager / Mail. Le texte est fabriqué par shared/share-list.js.
 */
const SHARE_PREFS_KEY = "statome_share_prefs_v1";
const SHARE_HEADINGS = {
  Tous: "Ma bibliothèque", "En cours": "Mes lectures en cours", "À lire": "Mes livres à lire", Terminé: "Mes lectures terminées",
  Wishlist: "Ma wishlist", DNF: "Mes livres abandonnés", "🤝 Prêtés": "Mes livres prêtés"
};

let share = null; // état de la fenêtre ouverte

function loadSharePrefs() {
  try { return JSON.parse(localStorage.getItem(SHARE_PREFS_KEY) || "null") || {}; } catch { return {}; }
}
function saveSharePrefs() {
  try { localStorage.setItem(SHARE_PREFS_KEY, JSON.stringify({ style: share.style, details: share.details, footer: share.footer })); } catch {}
}

/** Titre de la liste : celui du filtre en cours, ou « Ma sélection » quand une recherche ou un filtre la restreint. */
function shareHeading() {
  const narrowed = String(state.libSearch || "").trim() || ["libGenre", "libSubgenre", "libTrope"].some((k) => state[k] && state[k] !== "Tous");
  return narrowed ? "Ma sélection" : (SHARE_HEADINGS[state.libFilter] || "Ma liste");
}

const shareBooks = () => share.ids.map((id) => state.books.find((b) => b.id === id)).filter(Boolean);
const shareChosen = () => shareBooks().filter((b) => share.selected.has(b.id));

function shareText() {
  return window.STATOME_SHARE.buildListText(shareChosen(), {
    heading: share.heading, sort: share.sort, style: share.style, details: share.details, intro: share.intro, footer: share.footer
  });
}

function priorityChipHtml(b) {
  if (b.status !== "Wishlist") return "";
  const level = window.STATOME_SHARE.priorityOf(b);
  const name = window.STATOME_SHARE.PRIORITY_NAMES[level];
  return `<button type="button" class="share-prio share-prio-${level}" data-prio="${b.id}" onclick="window.shareCyclePriority(${b.id})" aria-label="Priorité de ${escapeHtml(b.title)} : ${name.toLowerCase()}. Changer">${name}</button>`;
}

function shareRowsHtml() {
  const sorted = window.STATOME_SHARE.sortBooks(shareBooks(), share.sort);
  return sorted.map((b) => `
    <label class="share-row">
      <input type="checkbox" ${share.selected.has(b.id) ? "checked" : ""} onchange="window.shareToggle(${b.id}, this.checked)" aria-label="${escapeHtml(b.title)}" />
      <span class="share-row-text"><b>${escapeHtml(b.title)}</b><span>${escapeHtml(b.author || "")}</span></span>
      ${priorityChipHtml(b)}
    </label>`).join("");
}

/** Met à jour l'aperçu, le compteur et l'état des boutons, sans reconstruire la fenêtre (le clavier ne se ferme pas). */
function refreshShare() {
  const { text, count } = shareText();
  const preview = document.getElementById("share-preview");
  if (preview) preview.value = text;
  const counter = document.getElementById("share-count");
  if (counter) counter.textContent = `${count} sur ${share.ids.length} livre${share.ids.length > 1 ? "s" : ""}`;
  document.querySelectorAll("#share-actions button").forEach((b) => { b.disabled = count === 0; });
}

function renderShareRows() {
  const box = document.getElementById("share-rows");
  if (!box) return;
  const top = box.scrollTop;
  box.innerHTML = shareRowsHtml();
  box.scrollTop = top;
}

/** Ouvre la fenêtre de partage avec les livres actuellement affichés dans la bibliothèque. */
window.openLibraryShare = function () {
  const ids = Array.isArray(state.libShareIds) ? state.libShareIds : [];
  if (ids.length === 0) return toast("Aucun livre à partager avec ces filtres.", "info");
  const prefs = loadSharePrefs();
  const books = ids.map((id) => state.books.find((b) => b.id === id)).filter(Boolean);
  share = {
    ids: books.map((b) => b.id),
    selected: new Set(books.map((b) => b.id)),
    heading: shareHeading(),
    // Priorité d'abord quand la liste contient des envies ; sinon par nom d'auteur
    sort: books.some((b) => b.status === "Wishlist") ? "priority" : "author",
    style: ["dash", "numbered", "checkbox"].includes(prefs.style) ? prefs.style : "dash",
    details: { publisher: false, isbn: false, format: false, pages: false, ...(prefs.details || {}) },
    footer: prefs.footer !== false,
    intro: ""
  };
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const hasWish = books.some((b) => b.status === "Wishlist");
  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Partager ${escapeHtml(share.heading.toLowerCase())}</h3>
      <button class="btn btn-icon" onclick="window.closeModal()" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div class="share-count-row">
      <span id="share-count" role="status"></span>
      <span><button type="button" class="link-btn" onclick="window.shareAll(true)">Tout cocher</button> · <button type="button" class="link-btn" onclick="window.shareAll(false)">Tout décocher</button></span>
    </div>
    <div id="share-rows" class="share-rows">${shareRowsHtml()}</div>

    <div class="grid-2 share-options">
      <div>
        <label for="share-sort">Ordre</label>
        <select id="share-sort" onchange="window.shareSet('sort', this.value)">
          ${hasWish ? `<option value="priority" ${share.sort === "priority" ? "selected" : ""}>Par priorité</option>` : ""}
          <option value="author" ${share.sort === "author" ? "selected" : ""}>Par auteur</option>
          <option value="title" ${share.sort === "title" ? "selected" : ""}>Par titre</option>
          <option value="series" ${share.sort === "series" ? "selected" : ""}>Par saga</option>
          <option value="recent" ${share.sort === "recent" ? "selected" : ""}>Ajoutés récemment</option>
        </select>
      </div>
      <div>
        <label for="share-style">Style</label>
        <select id="share-style" onchange="window.shareSet('style', this.value)">
          <option value="dash" ${share.style === "dash" ? "selected" : ""}>Liste simple</option>
          <option value="numbered" ${share.style === "numbered" ? "selected" : ""}>Numérotée</option>
          <option value="checkbox" ${share.style === "checkbox" ? "selected" : ""}>Cases à cocher</option>
        </select>
      </div>
    </div>

    <div id="share-actions" class="share-actions">
      <button type="button" class="btn btn-primary" onclick="window.shareCopy()">${icon("check", { size: 16 })} Copier</button>
      ${canShare ? `<button type="button" class="btn" onclick="window.shareSend()">${icon("share", { size: 16 })} Partager</button>` : ""}
      <button type="button" class="btn" onclick="window.shareMail()">${icon("mail", { size: 16 })} Mail</button>
    </div>

    <label for="share-preview">Aperçu du texte</label>
    <textarea id="share-preview" class="share-preview" rows="8" readonly></textarea>

    <details class="share-more">
      <summary>Plus d'options</summary>
      <label for="share-intro">Un mot d'introduction</label>
      <input id="share-intro" type="text" maxlength="200" placeholder="Ex. : Pour Noël, voici mes envies !" oninput="window.shareSet('intro', this.value)" />
      <div class="share-details-title">Détails à ajouter à chaque livre</div>
      <div class="share-checks">
        ${[["publisher", "Éditeur"], ["format", "Format"], ["isbn", "ISBN"], ["pages", "Pages"]].map(([k, l]) => `
          <label class="bm-check"><input type="checkbox" ${share.details[k] ? "checked" : ""} onchange="window.shareDetail('${k}', this.checked)" /> <span>${l}</span></label>`).join("")}
      </div>
      <label class="bm-check"><input type="checkbox" ${share.footer ? "checked" : ""} onchange="window.shareSet('footer', this.checked)" /> <span>Ajouter « Liste faite avec StaTome » à la fin</span></label>
      <p class="share-note">Seuls le titre, l'auteur, la saga et le tome sont envoyés (plus les détails cochés). Tes notes, avis, prêts et prix restent chez toi.</p>
    </details>
  `);
  refreshShare();
};

window.shareToggle = function (id, checked) {
  if (!share) return;
  if (checked) share.selected.add(id);
  else share.selected.delete(id);
  refreshShare();
};

window.shareAll = function (on) {
  if (!share) return;
  share.selected = new Set(on ? share.ids : []);
  document.querySelectorAll("#share-rows input[type=checkbox]").forEach((c) => { c.checked = on; });
  refreshShare();
};

window.shareSet = function (key, value) {
  if (!share) return;
  share[key] = value;
  if (key === "sort") renderShareRows();
  if (key === "style" || key === "footer") saveSharePrefs();
  refreshShare();
};

window.shareDetail = function (key, checked) {
  if (!share) return;
  share.details[key] = Boolean(checked);
  saveSharePrefs();
  refreshShare();
};

/** Priorité d'un livre de la wishlist : enregistrée tout de suite, utilisable aussi hors de la fenêtre de partage. */
window.setWishPriority = async function (bookId, level) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const value = Number(level) === 1 || Number(level) === 3 ? Number(level) : null; // vide = normale
  book.wish_priority = value;
  saveLocalCache();
  await apiCall("update_book", { book_id: book.id, data: { wish_priority: value } });
};
if (typeof window.guardAction === "function") window.setWishPriority = window.guardAction(window.setWishPriority, "Priorité non enregistrée");

/** Normale → haute → basse → normale. L'ordre de la liste ne bouge pas sous le doigt : il se met à jour au prochain choix d'ordre. */
window.shareCyclePriority = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book || !share) return;
  const next = { 2: 1, 1: 3, 3: 2 }[window.STATOME_SHARE.priorityOf(book)];
  window.setWishPriority(bookId, next);
  const chip = document.querySelector(`[data-prio="${Number(bookId)}"]`);
  if (chip) {
    const name = window.STATOME_SHARE.PRIORITY_NAMES[next];
    chip.textContent = name;
    chip.className = `share-prio share-prio-${next}`;
    chip.setAttribute("aria-label", `Priorité de ${book.title} : ${name.toLowerCase()}. Changer`);
  }
  refreshShare();
};

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Ancien navigateur ou clipboard refusé : sélection de l'aperçu puis copie
    const area = document.getElementById("share-preview");
    if (!area) return false;
    area.removeAttribute("readonly");
    area.select();
    area.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    area.setAttribute("readonly", "");
    return ok;
  }
}

window.shareCopy = async function () {
  if (!share) return;
  const { text, count } = shareText();
  if (count === 0) return;
  if (await copyToClipboard(text)) toast("Liste copiée : tu peux la coller dans un message.", "success");
  else toast("Copie impossible ici : sélectionne le texte de l'aperçu et copie-le.", "error", 6000);
};

window.shareSend = async function () {
  if (!share || typeof navigator.share !== "function") return;
  const { text, count } = shareText();
  if (count === 0) return;
  try {
    await navigator.share({ title: share.heading, text });
  } catch (e) {
    if (e && e.name === "AbortError") return; // feuille de partage fermée : rien à signaler
    if (await copyToClipboard(text)) toast("Partage indisponible : la liste est copiée, colle-la où tu veux.", "info", 5000);
    else toast("Partage impossible. Essaie « Copier ».", "error");
  }
};

window.shareMail = function () {
  if (!share) return;
  const { text, count } = shareText();
  if (count === 0) return;
  // Certains logiciels de mail coupent les très longs liens : on prévient, la copie reste là
  if (text.length > 1800) toast("Liste longue : si le mail est coupé, utilise « Copier ».", "info", 6000);
  window.location.href = `mailto:?subject=${encodeURIComponent(share.heading)}&body=${encodeURIComponent(text)}`;
};
