/**
 * StaTome — Fiche livre : sessions et notes (fin de lecture, note rapide, session manuelle, corrections, suppressions).
 */
window.openFinishBookModal = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <h3 style="margin:0;">🌟 Clôture de « ${escapeHtml(book.title)} »</h3>
      <button class="btn" style="padding:4px 10px;" aria-label="Fermer" onclick="window.closeModal()">✕</button>
    </div>
    <div style="font-size:0.8rem;color:var(--muted);margin-bottom:10px;">
      💡 Laisse tous les curseurs à 0.0 pour clôturer sans attribuer de note.
    </div>

    <label>Date de fin de lecture</label>
    <input type="date" id="fin-date" value="${book.finished_at || window.defaultFinishDate(book.id)}" style="margin-bottom:10px;" />

    ${renderRatingSlidersHtml(book, "fin")}

    <label>Ton avis & critique finale</label>
    <textarea id="fin-review" rows="3" placeholder="Ce que tu as pensé de cette œuvre…">${escapeHtml(book.final_review || "")}</textarea>

    ${(!isMagazineFormat(book.format) && authorOrderAgnosticKeyClient(book.author || "").length >= 3 && !/\b(inconnu|collectif|redaction|anonyme)\b/.test(authorOrderAgnosticKeyClient(book.author || ""))) ? `
      <label style="display:flex;align-items:center;gap:8px;margin-top:10px;padding:9px 11px;border-radius:10px;background:rgba(99,102,241,0.12);border:1px solid rgba(129,140,248,0.35);cursor:pointer;color:var(--text);font-size:0.81rem;">
        <input type="checkbox" id="fin-follow-author" ${window.isAuthorFollowed(book.author) ? "checked" : ""} style="width:auto;margin:0;" />
        <span>🔔 Suivre les prochaines sorties de <b>${escapeHtml(normalizePrimaryAuthorClient(book.author))}</b></span>
      </label>
    ` : ""}

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;">
      <button class="btn btn-success" onclick="window.confirmFinishBook(${book.id}, ${book.page_count})">✅ Clôturer la lecture</button>
      <button class="btn" onclick="window.closeModal()">Annuler</button>
    </div>
  `);
};

window.confirmFinishBook = async function (bookId, pageCount) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const finished_at = document.getElementById("fin-date").value || localDateKey(new Date());
  const final_review = document.getElementById("fin-review").value.trim() || null;
  const followChk = document.getElementById("fin-follow-author");
  const ratings = readRatingSliders("fin");
  if (book && followChk && Boolean(followChk.checked) !== window.isAuthorFollowed(book.author)) {
    await window.setAuthorFollowed(book.author, Boolean(followChk.checked));
  }
  window.closeModal();
  await apiCall("update_book", {
    book_id: bookId,
    data: {
      status: "Terminé",
      current_page: pageCount,
      finished_at,
      final_review,
      ...ratings
    }
  });
  await window.syncFromServer();
};

window.openQuickNoteModal = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  openModal(`
    <h3 style="margin-top:0;">✍️ Note / Citation</h3>
    <div style="font-size:0.83rem;color:var(--muted);margin-bottom:10px;">${escapeHtml(book.title)}</div>
    <div class="grid-3">
      <div>
        <label>Type</label>
        <select id="m-note-type">
          <option>Citation</option>
          <option>Commentaire</option>
          <option>Théorie</option>
          <option>Personnage</option>
        </select>
      </div>
      <div>
        <label>Page</label>
        <input type="number" id="m-note-page" value="${book.current_page || 0}" />
      </div>
      <div>
        <label>Chapitre</label>
        <input type="number" id="m-note-chap" value="0" />
      </div>
    </div>
    <label>Contenu *</label>
    <textarea id="m-note-content" rows="4" placeholder="Ta citation ou réflexion…"></textarea>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;">
      <button class="btn btn-primary" onclick="window.saveQuickNote(${book.id})">💾 Enregistrer</button>
      <button class="btn" onclick="window.closeModal()">Fermer</button>
    </div>
  `);
};

window.saveQuickNote = async function (bookId) {
  const content = document.getElementById("m-note-content").value.trim();
  if (!content) return toast("Le contenu est vide.", "error");
  const note_type = document.getElementById("m-note-type").value;
  const page_number = Number(document.getElementById("m-note-page").value || 0);
  const chapter_number = Number(document.getElementById("m-note-chap").value || 0);
  window.closeModal();
  await window.recordNote({
    bookId,
    noteType: note_type,
    pageNumber: page_number > 0 ? page_number : null,
    chapterNumber: chapter_number > 0 ? chapter_number : null,
    content
  });
  await window.syncFromServer();
};

// ------------------------------------------
// MARQUE-PAGE : déclarer une lecture, sans chrono
// ------------------------------------------
/** Jour choisi dans la feuille (« today », « yesterday » ou une date AAAA-MM-JJ). */
let bookmarkDay = "today";

/** Début enregistré pour une lecture déclarée : midi (heure neutre), jamais dans le futur. */
function bookmarkStartMs(dayKey, durationMin, hhmm) {
  const now = Date.now();
  const today = localDateKey(new Date());
  if (!hhmm && durationMin > 0 && dayKey === today) return now - durationMin * 60000; // « je viens de lire 30 min »
  const at = new Date(`${dayKey}T${hhmm || "12:00"}`).getTime();
  if (isNaN(at)) return now - durationMin * 60000;
  return Math.min(at, now - durationMin * 60000);
}

function bookmarkDayKey() {
  if (bookmarkDay === "today") return localDateKey(new Date());
  if (bookmarkDay === "yesterday") {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return localDateKey(d);
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(bookmarkDay) ? bookmarkDay : localDateKey(new Date());
}

window.setBookmarkDay = function (value) {
  bookmarkDay = value;
  document.querySelectorAll("[data-bm-day]").forEach((b) => {
    const on = b.dataset.bmDay === value || (b.dataset.bmDay === "other" && !["today", "yesterday"].includes(value));
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  const other = document.getElementById("bm-other-date");
  if (other) other.hidden = ["today", "yesterday"].includes(value);
};

/**
 * Feuille « Marque-page » : « Tu as lu ? ». Tout est facultatif sauf le geste d'enregistrer :
 * Où en es-tu (page, % ou position audio), Quand (aujourd'hui / hier / autre jour), et une durée repliée.
 * `inputMode` : "default" (pages ou h/min pour l'audio) ou "pct".
 */
window.openBookmarkSheet = function (bookId, inputMode = "default") {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  bookmarkDay = "today";
  // Série manga / BD : la lecture porte sur le tome en cours (ses pages), pas sur la fiche de la série
  const activeTome = isGraphicSeriesFormat(book.format) ? getActiveGraphicTome(book) : null;
  const curP = Number((activeTome ? activeTome.current_page : book.current_page) || 0);
  const totP = Math.max(1, Number((activeTome ? (activeTome.page_count || book.page_count) : book.page_count) || 1));
  const isAudio = isAudioFormat(book.format);
  const isEbook = /num[ée]rique|ebook/i.test(book.format || "");
  const audioTotal = Number(book.audio_duration_minutes || 0);
  const audioCur = Number(book.audio_current_minutes || 0);
  const useAudioTracking = isAudio && audioTotal > 0;
  const showPctToggle = useAudioTracking || isEbook || isAudio;
  const isPctMode = showPctToggle && inputMode === "pct";

  let whereHtml;
  if (isPctMode) {
    const curPct = useAudioTracking ? Math.round((audioCur / audioTotal) * 100) : Math.round((curP / totP) * 100);
    whereHtml = `<input type="number" id="bm-pct" min="0" max="100" value="${curPct}" aria-label="Progression en pourcentage" /> <span class="bm-unit">%</span>`;
  } else if (useAudioTracking) {
    whereHtml = `
      <input type="number" id="bm-audio-h" min="0" value="${Math.floor(audioCur / 60)}" aria-label="Heures écoutées" /> <span class="bm-unit">h</span>
      <input type="number" id="bm-audio-m" min="0" max="59" value="${audioCur % 60}" aria-label="Minutes écoutées" /> <span class="bm-unit">min</span>`;
  } else {
    whereHtml = `<span class="bm-unit">p.</span> <input type="number" id="bm-page" min="0" max="${totP}" value="${curP}" aria-label="Page atteinte" /> <span class="bm-unit">/ ${totP}</span>`;
  }
  const finishLabel = isPctMode ? "J'ai fini (100 %)" : (useAudioTracking ? "J'ai fini le livre" : (activeTome ? `J'ai fini le tome ${escapeHtml(String(activeTome.number))}` : "J'ai fini le livre"));
  const showWhere = !isAudio || useAudioTracking || isPctMode;

  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Tu as lu ?</h3>
      <button class="btn btn-icon" onclick="window.closeModal()" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div class="bm-book">${escapeHtml(book.title)}${activeTome ? ` · tome ${escapeHtml(String(activeTome.number))}` : ""}</div>

    <div class="bm-label">Quand ?</div>
    <div class="bm-days" role="group" aria-label="Jour de lecture">
      <button type="button" class="pill active" data-bm-day="today" aria-pressed="true" onclick="window.setBookmarkDay('today')">Aujourd'hui</button>
      <button type="button" class="pill" data-bm-day="yesterday" aria-pressed="false" onclick="window.setBookmarkDay('yesterday')">Hier</button>
      <button type="button" class="pill" data-bm-day="other" aria-pressed="false" onclick="window.setBookmarkDay(document.getElementById('bm-other-date').value || '${localDateKey(new Date())}')">Autre jour</button>
    </div>
    <input type="date" id="bm-other-date" hidden max="${localDateKey(new Date())}" value="${localDateKey(new Date())}" onchange="window.setBookmarkDay(this.value || 'today')" aria-label="Jour de lecture" />

    ${showWhere ? `
      <div class="bm-label">Où en es-tu ? <span class="bm-optional">facultatif</span>
        ${showPctToggle ? `<span class="bm-switch"><button type="button" class="pill ${!isPctMode ? "active" : ""}" onclick="window.openBookmarkSheet(${book.id}, 'default')">${useAudioTracking ? "h / min" : "Pages"}</button><button type="button" class="pill ${isPctMode ? "active" : ""}" onclick="window.openBookmarkSheet(${book.id}, 'pct')">%</button></span>` : ""}
      </div>
      <div class="bm-where">${whereHtml}</div>
      <button type="button" class="btn link-btn" style="margin-top:4px;" onclick="window.fillEndOfBookInput('manual', ${book.id})">${icon("flag", { size: 14 })} ${finishLabel}</button>
    ` : ""}

    <details class="bm-more">
      <summary>Ajouter une durée <span class="bm-optional">facultatif</span></summary>
      <div class="grid-2" style="margin-top:6px;">
        <div><label for="bm-dur">Minutes</label><input type="number" id="bm-dur" min="0" step="1" placeholder="Ex. 30" /></div>
        <div><label for="bm-time">Heure de début</label><input type="time" id="bm-time" /></div>
      </div>
      ${!isAudio && !isGraphicSeriesFormat(book.format) ? `
        <label class="bm-check"><input type="checkbox" id="bm-fragmented" /> <span>Lecture fragmentée <small>(ne compte pas dans ta vitesse)</small></span></label>
      ` : ""}
    </details>

    <button class="btn btn-primary" style="width:100%;margin-top:16px;padding:13px;" onclick="window.saveBookmark(${book.id}, '${isPctMode ? "pct" : "default"}')">${icon("check")} Enregistrer</button>
  `);
};

window.saveBookmark = async function (bookId, inputMode = "default") {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const activeTome = isGraphicSeriesFormat(book.format) ? getActiveGraphicTome(book) : null;
  const totP = Math.max(1, Number((activeTome ? (activeTome.page_count || book.page_count) : book.page_count) || 1));
  const curP = Number((activeTome ? activeTome.current_page : book.current_page) || 0);
  const isAudio = isAudioFormat(book.format);
  const audioTotal = Number(book.audio_duration_minutes || 0);
  const useAudioTracking = isAudio && audioTotal > 0;
  const val = (id) => { const el = document.getElementById(id); return el ? String(el.value).trim() : ""; };

  let endPage = curP;
  let audioEnd = null;
  if (inputMode === "pct" && val("bm-pct") !== "") {
    const pct = Math.max(0, Math.min(100, Number(val("bm-pct"))));
    endPage = Math.round((pct / 100) * totP);
    if (useAudioTracking) audioEnd = Math.min(audioTotal, Math.round((pct / 100) * audioTotal));
  } else if (useAudioTracking && (val("bm-audio-h") !== "" || val("bm-audio-m") !== "")) {
    audioEnd = Math.min(audioTotal, Math.max(0, Math.round(Number(val("bm-audio-h") || 0) * 60 + Number(val("bm-audio-m") || 0))));
    endPage = Math.min(totP, Math.max(curP, Math.round((audioEnd / audioTotal) * totP)));
  } else if (val("bm-page") !== "") {
    endPage = Math.min(totP, Math.max(0, Math.round(Number(val("bm-page")))));
  }
  if (!Number.isFinite(endPage)) endPage = curP;
  // Page plus basse que l'actuelle : rien n'avance (une relecture ou une faute de frappe ne fait pas reculer le livre)
  endPage = Math.max(curP, endPage);
  if (audioEnd !== null && audioEnd < Number(book.audio_current_minutes || 0)) audioEnd = null;

  const durRaw = Number(val("bm-dur"));
  const durationMin = Number.isFinite(durRaw) && durRaw > 0 ? Math.min(24 * 60, durRaw) : 0;
  const fragmented = Boolean(document.getElementById("bm-fragmented")?.checked);
  const startedAtMs = bookmarkStartMs(bookmarkDayKey(), durationMin, durationMin > 0 ? val("bm-time") : "");

  window.closeModal();
  try {
    await window.recordSession({
      bookId,
      startPage: curP,
      endPage,
      durationMin,
      isFocused: isAudio ? false : !fragmented,
      audioEndMinutes: audioEnd,
      startedAtMs,
      volumeKey: activeTome ? String(activeTome.id) : null
    });
  } catch (e) {
    renderCurrentTab();
    if (!e.network && !e.authRequired) { try { await window.syncFromServer(false); } catch {} }
    toast(`Lecture non enregistrée : ${e.message}`, "error", 7000);
    return;
  }
  toast(endPage > curP ? `Lecture notée : +${endPage - curP} p.` : "Lecture notée.", "success");
  // Tome en cours : progression du tome, puis tome suivant s'il est fini (comme avec le chrono)
  if (activeTome) {
    activeTome.current_page = Math.max(Number(activeTome.current_page || 0), endPage);
    if (endPage >= totP) {
      await window.finishActiveGraphicTome(bookId);
      return;
    }
    await apiCall("update_book", { book_id: book.id, data: { magazine_issues: book.magazine_issues } });
  }
  renderCurrentTab();
  await window.syncFromServer();
  const reachedEnd = useAudioTracking ? (audioEnd !== null && audioEnd >= audioTotal) : (endPage >= totP && endPage > curP);
  if (reachedEnd && book.status === "En cours") window.openFinishBookModal(bookId);
};

// Anciens points d'entrée : la saisie manuelle d'une session passe désormais par le marque-page
window.openManualSessionModal = window.openBookmarkSheet;

// ------------------------------------------
// NOTES & SESSIONS DEPUIS LA FICHE
// ------------------------------------------
/** Rafraîchit un onglet de la fiche seulement si la fiche de CE livre est encore ouverte (sinon on ne la rouvre pas). */
function refreshNotesTabIfOpen(bookId, tab = "notes") {
  const dlg = document.getElementById("app-modal");
  if (dlg && dlg.open && state.bookModalId === Number(bookId)) window.openBookDetailModal(bookId, tab);
}

window.addNoteFromDetail = async function (bookId) {
  const content = document.getElementById("md-note-content").value.trim();
  if (!content) return;
  const note_type = document.getElementById("md-note-type").value;
  const page_number = Number(document.getElementById("md-note-page").value || 0);
  const chapter_number = Number(document.getElementById("md-note-chap")?.value || 0);
  await window.recordNote({
    bookId,
    noteType: note_type,
    pageNumber: page_number > 0 ? page_number : null,
    chapterNumber: chapter_number > 0 ? chapter_number : null,
    content
  });
  refreshNotesTabIfOpen(bookId);
  await window.syncFromServer();
  refreshNotesTabIfOpen(bookId);
};

window.deleteNoteFromDetail = async function (noteId, bookId) {
  if (!(await confirmDialog("Cette note ou citation sera définitivement supprimée.", { title: "Supprimer la note ?", confirmLabel: "Supprimer", danger: true }))) return;
  await window.removeNote(noteId);
  refreshNotesTabIfOpen(bookId);
  await window.syncFromServer();
  refreshNotesTabIfOpen(bookId);
};

window.deleteSessionFromDetail = async function (sessionId, bookId) {
  if (!(await confirmDialog("Cette session de lecture sera supprimée de tes statistiques.", { title: "Supprimer la session ?", confirmLabel: "Supprimer", danger: true }))) return;
  await window.removeSession(sessionId);
  refreshNotesTabIfOpen(bookId, "sessions");
  await window.syncFromServer();
  refreshNotesTabIfOpen(bookId, "sessions");
};

// ==========================================
// CORRIGER UNE SESSION / UNE NOTE
// ==========================================
const two2 = (n) => String(n).padStart(2, "0");

/** Fenêtre « Corriger la session » : date, heure, durée, pages, mode. */
window.openEditSessionModal = function (sessionId) {
  const s = state.sessions.find((x) => String(x.id) === String(sessionId));
  if (!s) return;
  const book = state.books.find((b) => b.id === Number(s.book_id));
  const d = new Date(s.start_time);
  const dateVal = `${d.getFullYear()}-${two2(d.getMonth() + 1)}-${two2(d.getDate())}`;
  const timeVal = `${two2(d.getHours())}:${two2(d.getMinutes())}`;
  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Corriger la session</h3>
      <button class="btn btn-icon" onclick="window.closeEditAndReturn(${Number(s.book_id)}, 'sessions')" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div style="font-size:0.85rem;color:var(--muted);margin:4px 0 10px;">${escapeHtml(book ? book.title : s.book_title || "")}</div>
    <div class="grid-2">
      <div><label for="es-date">Date</label><input type="date" id="es-date" value="${dateVal}" /></div>
      <div><label for="es-time">Heure de début</label><input type="time" id="es-time" value="${timeVal}" /></div>
      <div><label for="es-start">Page de départ</label><input type="number" min="0" id="es-start" value="${Number(s.start_page || 0)}" /></div>
      <div><label for="es-end">Page d'arrivée</label><input type="number" min="0" id="es-end" value="${Number(s.end_page || 0)}" /></div>
      <div><label for="es-dur">Durée (min)</label><input type="number" min="0" step="1" id="es-dur" value="${Math.round(Number(s.duration_minutes || 0))}" aria-describedby="es-dur-help" /><small id="es-dur-help" class="muted-help">0 = sans chrono</small></div>
      <div><label for="es-mode">Lecture</label>
        <select id="es-mode"><option value="focus" ${s.is_focused !== false ? "selected" : ""}>Continue</option><option value="chill" ${s.is_focused === false ? "selected" : ""}>Fragmentée</option></select>
      </div>
    </div>
    <button class="btn btn-primary" style="width:100%;margin-top:14px;padding:12px;" onclick="window.saveEditedSession('${escapeJsAttr(String(s.id))}')">Enregistrer la correction</button>
  `);
};

window.saveEditedSession = async function (sessionId) {
  const s = state.sessions.find((x) => String(x.id) === String(sessionId));
  if (!s) return;
  const g = (id) => document.getElementById(id).value;
  const startPage = Number(g("es-start") || 0);
  const endPage = Number(g("es-end") || 0);
  if (endPage < startPage) return toast("La page d'arrivée doit être après la page de départ.", "error");
  const original = new Date(s.start_time);
  const picked = new Date(`${g("es-date")}T${g("es-time") || "12:00"}`);
  const dateChanged = !isNaN(picked.getTime()) && Math.abs(picked.getTime() - original.getTime()) >= 60000;
  if (dateChanged && picked.getTime() > Date.now()) return toast("La session ne peut pas être dans le futur.", "error");
  const bookId = Number(s.book_id);
  try {
    await window.editSession(sessionId, {
      // Champ vidé : la durée d'origine est gardée ; « 0 » : lecture sans chrono
      startPage, endPage, durationMin: g("es-dur").trim() === "" ? s.duration_minutes : Math.max(0, Number(g("es-dur")) || 0),
      startedAtMs: dateChanged ? picked.getTime() : null, isFocused: g("es-mode") !== "chill"
    });
    toast("Session corrigée.", "success");
  } catch (e) {
    toast(`Correction non enregistrée : ${e.message}`, "error", 6000);
  }
  await window.syncFromServer();
  window.closeEditAndReturn(bookId, "sessions");
};

/** Fenêtre « Modifier la note ». `back` : retour à la fiche du livre ("book") ou au carnet ("carnet"). */
window.openEditNoteModal = function (noteId, back = "book") {
  const n = state.notes.find((x) => String(x.id) === String(noteId));
  if (!n) return;
  const types = ["Citation", "Commentaire", "Personnage", "Théorie"];
  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Modifier la note</h3>
      <button class="btn btn-icon" onclick="window.closeEditAndReturn(${Number(n.book_id)}, '${back === "carnet" ? "carnet" : "book"}')" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div style="font-size:0.85rem;color:var(--muted);margin:4px 0 10px;">${escapeHtml(n.book_title || "")}</div>
    <div class="grid-3">
      <div><label for="en-type">Type</label><select id="en-type">${types.map((t) => `<option ${t === n.note_type ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      <div><label for="en-page">Page</label><input type="number" min="0" id="en-page" value="${n.page_number || ""}" /></div>
      <div><label for="en-chap">Chapitre</label><input type="number" min="0" id="en-chap" value="${n.chapter_number || ""}" /></div>
    </div>
    <label for="en-content">Texte</label>
    <textarea id="en-content" rows="5">${escapeHtml(n.content || "")}</textarea>
    <button class="btn btn-primary" style="width:100%;margin-top:14px;padding:12px;" onclick="window.saveEditedNote('${escapeJsAttr(String(n.id))}', '${back === "carnet" ? "carnet" : "book"}')">Enregistrer</button>
  `);
};

window.saveEditedNote = async function (noteId, back = "book") {
  const n = state.notes.find((x) => String(x.id) === String(noteId));
  if (!n) return;
  const content = document.getElementById("en-content").value.trim();
  if (!content) return toast("La note ne peut pas être vide.", "error");
  const bookId = Number(n.book_id);
  try {
    await window.editNote(noteId, {
      content, noteType: document.getElementById("en-type").value,
      pageNumber: document.getElementById("en-page").value, chapterNumber: document.getElementById("en-chap").value
    });
    toast("Note modifiée.", "success");
  } catch (e) {
    toast(`Modification non enregistrée : ${e.message}`, "error", 6000);
  }
  await window.syncFromServer();
  window.closeEditAndReturn(bookId, back);
};

window.closeEditAndReturn = function (bookId, back) {
  if (back === "carnet") {
    window.closeModal();
    renderCurrentTab();
    return;
  }
  window.closeModal();
  window.openBookDetailModal(bookId, back === "sessions" ? "sessions" : "notes");
};

// Messages d'erreur clairs sur les actions de notes et de sessions (voir guardAction dans app.js)
for (const [name, label] of [
  ["confirmFinishBook", "Fin de lecture non enregistrée"], ["saveManualSession", "Session non enregistrée"], ["addNoteFromDetail", "Note non enregistrée"],
  ["saveQuickNote", "Note non enregistrée"], ["deleteNoteFromDetail", "Note non supprimée"],
  ["deleteSessionFromDetail", "Session non supprimée"]
]) {
  if (typeof window[name] === "function") window[name] = window.guardAction(window[name], label);
}
