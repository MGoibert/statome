/**
 * StaTome — Fiche livre : sessions et notes (fin de lecture, note rapide, session manuelle, corrections, suppressions).
 */
window.openFinishBookModal = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const todayIso = localDateKey(new Date());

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

window.openManualSessionModal = function (bookId, inputMode = "default") {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  // Série manga / BD : la session porte sur le tome en cours (ses pages), pas sur la fiche de la série
  const activeTome = isGraphicSeriesFormat(book.format) ? getActiveGraphicTome(book) : null;
  const curP = Number((activeTome ? activeTome.current_page : book.current_page) || 0);
  const totP = Math.max(1, Number((activeTome ? (activeTome.page_count || book.page_count) : book.page_count) || 1));
  const isAudio = /audio/i.test(book.format || "");
  const isEbook = /num[ée]rique|ebook/i.test(book.format || "");
  const audioTotal = Number(book.audio_duration_minutes || 0);
  const audioCur = Number(book.audio_current_minutes || 0);
  const useAudioTracking = isAudio && audioTotal > 0;
  const showPctToggle = useAudioTracking || isEbook || isAudio;
  const isPctMode = showPctToggle && inputMode === "pct";

  let inputsHtml = "";
  if (isPctMode) {
    const startPct = useAudioTracking
      ? Math.round((audioCur / audioTotal) * 100)
      : Math.round((curP / totP) * 100);
    const endPct = Math.min(100, startPct + 10);
    inputsHtml = `
      <div class="grid-2">
        <div>
          <label>Départ (%)</label>
          <input type="number" id="m-sess-start-pct" min="0" max="100" value="${startPct}" />
        </div>
        <div>
          <label>Fin (%)</label>
          <input type="number" id="m-sess-end-pct" min="0" max="100" value="${endPct}" />
        </div>
      </div>
    `;
  } else if (useAudioTracking) {
    const sugEnd = Math.min(audioTotal, audioCur + 30);
    inputsHtml = `
      <div class="grid-2">
        <div>
          <label>Position fin (Heures)</label>
          <input type="number" id="m-sess-audio-h" min="0" value="${Math.floor(sugEnd / 60)}" />
        </div>
        <div>
          <label>Position fin (Minutes)</label>
          <input type="number" id="m-sess-audio-m" min="0" max="59" value="${sugEnd % 60}" />
        </div>
      </div>
      <div style="font-size:0.76rem;color:var(--muted);margin-top:4px;">Position actuelle : ${formatAudioHM(audioCur)} / ${formatAudioHM(audioTotal)}</div>
    `;
  } else {
    inputsHtml = `
      <div class="grid-2">
        <div>
          <label>Page départ</label>
          <input type="number" id="m-sess-start" value="${curP}" />
        </div>
        <div>
          <label>Page fin</label>
          <input type="number" id="m-sess-end" value="${Math.min(totP, curP + 25)}" />
        </div>
      </div>
    `;
  }

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
      <h3 style="margin:0;">➕ Session manuelle</h3>
      ${showPctToggle ? `
        <div style="display:flex;gap:4px;">
          <button class="pill ${!isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.openManualSessionModal(${book.id}, 'default')">${useAudioTracking ? "🎧 h / min" : "📖 Pages"}</button>
          <button class="pill ${isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.openManualSessionModal(${book.id}, 'pct')">📊 %</button>
        </div>
      ` : ""}
    </div>
    ${!isAudio ? `
      <label>Mode de lecture</label>
      <select id="m-sess-mode">
        <option value="focus">🎯 Lecture Focus (Concentrée)</option>
        <option value="chill">🛋️ Lecture Détente (Transports, TV, interruptions)</option>
      </select>
    ` : `<div style="font-size:0.78rem;color:var(--muted);margin-bottom:8px;">🎧 Session audio (exclue de la vitesse Focus pages/h).</div>`}
    ${inputsHtml}
    <div style="margin-top:8px;">
      <button type="button" class="btn" style="padding:5px 10px;font-size:0.76rem;color:#34D399;border-color:rgba(52,211,153,0.45);" onclick="window.fillEndOfBookInput('manual', ${book.id})">
        ${isPctMode ? "🏁 Fin du livre (100%)" : (useAudioTracking ? `🏁 Fin du livre (${formatAudioHM(audioTotal)})` : `🏁 Fin du livre (p. ${totP})`)}
      </button>
    </div>
    <label>Durée réelle de la session (minutes)</label>
    <input type="number" id="m-sess-dur" value="30" min="1" />
    <div class="grid-2">
      <div>
        <label>Jour</label>
        <input type="date" id="m-sess-date" value="${localDateKey(new Date())}" max="${localDateKey(new Date())}" />
      </div>
      <div>
        <label>Heure de début</label>
        <input type="time" id="m-sess-time" value="${String(new Date().getHours()).padStart(2, "0")}:00" />
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;">
      <button class="btn btn-primary" onclick="window.saveManualSession(${book.id}, '${isPctMode ? "pct" : "default"}')">💾 Ajouter</button>
      <button class="btn" onclick="window.closeModal()">Annuler</button>
    </div>
  `);
};

window.saveManualSession = async function (bookId, inputMode = "default") {
  const book = state.books.find((b) => b.id === Number(bookId));
  const activeTome = book && isGraphicSeriesFormat(book.format) ? getActiveGraphicTome(book) : null;
  const totP = Math.max(1, Number((activeTome ? (activeTome.page_count || book.page_count) : (book && book.page_count)) || 1));
  const curP = Number((activeTome ? activeTome.current_page : (book && book.current_page)) || 0);
  const isAudio = Boolean(book && /audio/i.test(book.format || ""));
  const audioTotal = Number((book && book.audio_duration_minutes) || 0);
  const useAudioTracking = isAudio && audioTotal > 0;

  const modeEl = document.getElementById("m-sess-mode");
  const is_focused = isAudio ? false : (modeEl ? modeEl.value === "focus" : true);
  const duration_minutes = Math.max(0.5, Number(document.getElementById("m-sess-dur").value || 30));

  let start_page = curP;
  let end_page = curP;
  let audio_end_minutes = null;

  if (inputMode === "pct") {
    const sPct = Math.max(0, Math.min(100, Number(document.getElementById("m-sess-start-pct").value || 0)));
    const ePct = Math.max(sPct, Math.min(100, Number(document.getElementById("m-sess-end-pct").value || sPct)));
    start_page = Math.round((sPct / 100) * totP);
    end_page = Math.round((ePct / 100) * totP);
    if (useAudioTracking) {
      audio_end_minutes = Math.min(audioTotal, Math.round((ePct / 100) * audioTotal));
    }
  } else if (useAudioTracking) {
    const h = Math.max(0, Number(document.getElementById("m-sess-audio-h").value || 0));
    const m = Math.max(0, Number(document.getElementById("m-sess-audio-m").value || 0));
    audio_end_minutes = Math.min(audioTotal, Math.round(h * 60 + m));
    start_page = curP;
    end_page = Math.min(totP, Math.max(curP, Math.round((audio_end_minutes / audioTotal) * totP)));
  } else {
    start_page = Number(document.getElementById("m-sess-start").value || 0);
    end_page = Number(document.getElementById("m-sess-end").value || start_page);
  }

  const dateVal = document.getElementById("m-sess-date")?.value || "";
  const timeVal = document.getElementById("m-sess-time")?.value || "";
  let startedAtMs = null;
  if (dateVal) {
    const parsed = new Date(`${dateVal}T${timeVal || "12:00"}`).getTime();
    if (!isNaN(parsed)) startedAtMs = Math.min(parsed, Date.now() - duration_minutes * 60000);
  }

  window.closeModal();
  try {
    await window.recordSession({
      bookId,
      startPage: start_page,
      endPage: end_page,
      durationMin: duration_minutes,
      isFocused: is_focused,
      audioEndMinutes: audio_end_minutes,
      startedAtMs,
      volumeKey: activeTome ? String(activeTome.id) : null
    });
  } catch (e) {
    renderCurrentTab();
    if (!e.network && !e.authRequired) { try { await window.syncFromServer(false); } catch {} }
    toast(`Session non enregistrée : ${e.message}`, "error", 7000);
    return;
  }
  // Tome en cours : progression du tome, puis tome suivant s'il est fini (comme avec le chrono)
  if (activeTome && book) {
    activeTome.current_page = Math.max(Number(activeTome.current_page || 0), end_page);
    if (end_page >= totP) {
      await window.finishActiveGraphicTome(bookId);
      return;
    }
    await apiCall("update_book", { book_id: book.id, data: { magazine_issues: book.magazine_issues } });
  }
  renderCurrentTab();
  await window.syncFromServer();
  const reachedEnd = useAudioTracking ? (audio_end_minutes !== null && audio_end_minutes >= audioTotal) : (end_page >= totP);
  if (reachedEnd && book && book.status === "En cours") {
    window.openFinishBookModal(bookId);
  }
};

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
      <div><label for="es-dur">Durée (min)</label><input type="number" min="1" step="1" id="es-dur" value="${Math.round(Number(s.duration_minutes || 0))}" /></div>
      <div><label for="es-mode">Mode</label>
        <select id="es-mode"><option value="focus" ${s.is_focused !== false ? "selected" : ""}>Focus</option><option value="chill" ${s.is_focused === false ? "selected" : ""}>Détente</option></select>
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
      startPage, endPage, durationMin: Number(g("es-dur") || s.duration_minutes),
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
