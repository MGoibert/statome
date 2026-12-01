/**
 * StaTome — Vue 5 : Modales Livre (Fiche épurée, Résumé FR, Évaluation 6 critères, Notes & Numéros de revues)
 */

// ==========================================
// 5. MODALES (NOTATION MULTI-CRITÈRES + FICHE 3 ONGLETS)
// ==========================================
window.state = state;
window.apiCall = apiCall;

let modalHistoryStack = [];

function buildBackBarHtml() {
  if (modalHistoryStack.length === 0) return "";
  return `
    <div id="modal-back-bar" style="margin-bottom:8px;">
      <button type="button" class="btn" style="padding:4px 10px;font-size:0.76rem;color:var(--primary-light);" onclick="window.popModal()">← Retour</button>
    </div>
  `;
}

function openModal(html, opts = {}) {
  const dlg = document.getElementById("app-modal");
  const contentEl = document.getElementById("modal-content");
  if (!dlg || !contentEl) return;

  if (opts && opts.push && dlg.open && contentEl.innerHTML.trim()) {
    const prevRaw = contentEl.innerHTML.replace(/^[\s\S]*?<div id="modal-back-bar"[\s\S]*?<\/div>\s*/i, "");
    modalHistoryStack.push(prevRaw);
  } else if (!opts || (!opts.push && !opts.replaceTop)) {
    modalHistoryStack = [];
  }

  contentEl.innerHTML = buildBackBarHtml() + html;
  if (!dlg.open) dlg.showModal();
  // Focus sur la fenêtre elle-même (et non sur le premier bouton) pour les lecteurs d'écran
  dlg.setAttribute("tabindex", "-1");
  dlg.focus({ preventScroll: true });
}
window.openModal = openModal;

window.popModal = function () {
  const dlg = document.getElementById("app-modal");
  const contentEl = document.getElementById("modal-content");
  if (modalHistoryStack.length > 0 && contentEl) {
    const prev = modalHistoryStack.pop();
    contentEl.innerHTML = buildBackBarHtml() + prev;
    return;
  }
  if (dlg && dlg.open) dlg.close();
};

window.closeModal = function () {
  modalHistoryStack = [];
  state.bookModalId = null;
  const dlg = document.getElementById("app-modal");
  if (dlg && dlg.open) dlg.close();
};

/** Curseurs de notation au pas de 0,25 : note globale puis les cinq critères détaillés, tous visibles. */
function renderRatingSlidersHtml(book, prefix) {
  const criteria = [
    { key: "rating_global", label: "Note globale", main: true },
    { key: "rating_plot", label: "Intrigue" },
    { key: "rating_chars", label: "Personnages" },
    { key: "rating_writing", label: "Plume / style" },
    { key: "rating_world", label: "Univers" },
    { key: "rating_pacing", label: "Rythme" }
  ];
  const fmt = (v) => (v > 0 ? `${v.toFixed(2)} / 5` : "Non noté");
  return criteria
    .map((c) => {
      const val = Number(book[c.key] || 0);
      return `
        <div class="rating-slider-row ${c.main ? "rating-slider-main" : ""}">
          <div class="rating-slider-header">
            <label for="${prefix}-${c.key}" style="margin:0;color:var(--text);">${c.label}</label>
            <span class="rating-val-badge" id="${prefix}-val-${c.key}">${fmt(val)}</span>
          </div>
          <input type="range" min="0" max="5" step="0.25" id="${prefix}-${c.key}" value="${val}"
            oninput="document.getElementById('${prefix}-val-${c.key}').textContent = Number(this.value) > 0 ? Number(this.value).toFixed(2) + ' / 5' : 'Non noté'" />
        </div>
      `;
    })
    .join("") + `<div class="rating-help">Si la note globale reste à 0, elle est calculée à partir de la moyenne des critères.</div>`;
}

function readRatingSliders(prefix) {
  const getVal = (k) => {
    const el = document.getElementById(`${prefix}-${k}`);
    if (!el) return null;
    const v = Number(el.value);
    return v > 0 ? v : null;
  };
  const pacing = getVal("rating_pacing");
  const chars = getVal("rating_chars");
  const world = getVal("rating_world");
  const writing = getVal("rating_writing");
  const plot = getVal("rating_plot");
  let g = getVal("rating_global");

  // Si l'utilisateur a noté des sous-critères sans bouger la Note Globale restée à 0, calculer automatiquement la moyenne
  if (!g) {
    const subs = [pacing, chars, world, writing, plot].filter((v) => v !== null && v > 0);
    if (subs.length > 0) {
      const avg = subs.reduce((a, v) => a + v, 0) / subs.length;
      g = Math.round(avg * 4) / 4;
    } else {
      return {
        rating_global: null,
        rating_pacing: null,
        rating_chars: null,
        rating_world: null,
        rating_writing: null,
        rating_plot: null
      };
    }
  }

  return {
    rating_global: g,
    rating_pacing: pacing,
    rating_chars: chars,
    rating_world: world,
    rating_writing: writing,
    rating_plot: plot
  };
}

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
    await apiCall("update_book", { book_id: book.id, data: { magazine_issues: book.magazine_issues } }).catch(() => {});
  }
  renderCurrentTab();
  await window.syncFromServer();
  const reachedEnd = useAudioTracking ? (audio_end_minutes !== null && audio_end_minutes >= audioTotal) : (end_page >= totP);
  if (reachedEnd && book && book.status === "En cours") {
    window.openFinishBookModal(bookId);
  }
};

// ------------------------------------------
// FICHE LIVRE COMPLÈTE (3 OU 4 SOUS-ONGLETS UNIFIÉS)
// ------------------------------------------
window.openBookDetailModal = function (bookId, subTab = "info", pushModal = false) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const isSameModalBook = state.bookModalId === book.id;
  state.bookModalId = book.id;
  if (!isSameModalBook || pushModal) {
    state.editModalGenres = Array.isArray(book.genres) ? [...book.genres] : [];
    state.editModalSubgenres = Array.isArray(book.fantasy_subgenres) ? [...book.fantasy_subgenres] : [];
  }
  const isMagBook = isMagazineFormat(book.format);
  const isGraphicBook = isGraphicSeriesFormat(book.format);
  const hasIssuesTab = isMagBook || isGraphicBook;
  if (subTab === "issues" && !hasIssuesTab) subTab = "info";
  state.bookModalTab = subTab;
  const magIssues = Array.isArray(book.magazine_issues) ? book.magazine_issues : [];

  const bookNotes = state.notes.filter((n) => Number(n.book_id) === book.id);
  const bookSessions = state.sessions.filter((s) => Number(s.book_id) === book.id);
  const statuses = BOOK_STATUSES;
  const formats = BOOK_FORMATS.includes(book.format) ? BOOK_FORMATS : [book.format, ...BOOK_FORMATS];

  let tabBody = "";

  if (subTab === "issues" && hasIssuesTab) {
    const fVal = state.magIssueFilter || "Tous";
    const statusEmoji = { "Terminé": "✅", "En cours": "📖", "À lire": "📚", "Wishlist": "💫" };
    const statusCol = { "Terminé": "#34D399", "En cours": "#38BDF8", "À lire": "#818CF8", "Wishlist": "#F472B6" };
    const sortByNum = (a, b) => {
      const na = parseFloat(String(a.number || "").replace(",", "."));
      const nb = parseFloat(String(b.number || "").replace(",", "."));
      if (!isNaN(na) && !isNaN(nb)) return nb - na;
      return String(b.number || "").localeCompare(String(a.number || ""));
    };
    const filteredIssues = magIssues.filter((i) => {
      if (fVal === "⭐ HS") return Boolean(i.is_hs);
      if (fVal === "Tous") return true;
      return i.status === fVal;
    });
    const regIssues = filteredIssues.filter((i) => !i.is_hs).sort(sortByNum);
    const hsIssues = filteredIssues.filter((i) => i.is_hs).sort(sortByNum);

    const renderPill = (iss) => {
      const col = statusCol[iss.status] || "#818CF8";
      const em = statusEmoji[iss.status] || (isGraphicBook ? "🗯️" : "📰");
      const lbl = iss.is_hs ? `HS ${iss.number}` : (isGraphicBook ? `T.${iss.number}` : `#${iss.number}`);
      const pTag = isGraphicBook && Number(iss.page_count || 0) > 0
        ? `<span style="font-weight:500;color:var(--muted);font-size:0.7rem;">${Number(iss.page_count)}p</span>`
        : "";
      return `
        <button type="button" onclick="window.openMagIssueEditor(${book.id}, '${escapeJsAttr(String(iss.id))}')" style="cursor:pointer;padding:6px 10px;border-radius:10px;border:1px solid ${col}66;background:${col}1A;color:var(--text);font-size:0.78rem;font-weight:700;display:inline-flex;align-items:center;gap:5px;max-width:100%;">
          <span>${em} ${escapeHtml(lbl)}</span>
          ${pTag}
          ${iss.title ? `<span style="font-weight:500;color:var(--muted);font-size:0.72rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:110px;">${escapeHtml(iss.title)}</span>` : ""}
          ${iss.rating ? `<span style="color:#FBBF24;font-size:0.72rem;">★${iss.rating}</span>` : ""}
        </button>
      `;
    };

    let topSectionHtml = "";
    if (isGraphicBook) {
      const doneIssues = magIssues.filter((i) => i.status === "Terminé");
      const totalReadPages = doneIssues.reduce((acc, i) => acc + Number(i.page_count || book.page_count || 192), 0);
      topSectionHtml = `
        <div style="background:rgba(232,121,249,0.1);border:1px solid rgba(232,121,249,0.35);border-radius:10px;padding:10px;margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <div style="font-weight:700;font-size:0.84rem;color:#E879F9;">🗯️ Suivi de la série</div>
              <div style="font-size:0.75rem;color:var(--muted);margin-top:2px;">
                <b>${doneIssues.length}/${magIssues.length}</b> tome(s) lu(s)${totalReadPages > 0 ? ` • <b>${totalReadPages.toLocaleString("fr-FR")} p.</b> lues` : ""}
              </div>
            </div>
            <button type="button" id="graphic-enrich-btn" class="btn" style="padding:6px 10px;font-size:0.74rem;color:#E879F9;border-color:rgba(232,121,249,0.45);" onclick="window.enrichGraphicSeriesVolumes(${book.id})">
              🔎 Pages & tomes parus
            </button>
          </div>
          <div id="graphic-discovered-vols-slot" style="margin-top:6px;"></div>
        </div>
      `;
    } else {
      if (book.magazine_frequency && !book.magazine_ref_number && !magAnchorProbedIds[book.id]) {
        magAnchorProbedIds[book.id] = true;
        fetchLatestMagazineAnchorClient(book.title).then(async (anchor) => {
          if (!anchor) return;
          const target = state.books.find((x) => x.id === book.id);
          if (!target || target.magazine_ref_number) return;
          const refVal = isMonthlyGranularityFreq(target.magazine_frequency || "") ? anchor.refMonth : anchor.refDateIso;
          target.magazine_ref_number = anchor.refNumber;
          target.magazine_last_release_date = refVal;
          await apiCall("update_book", {
            book_id: target.id,
            data: { magazine_ref_number: anchor.refNumber, magazine_last_release_date: refVal }
          }).catch(() => {});
          if (state.bookModalId === target.id && state.bookModalTab === "issues") {
            window.openBookDetailModal(target.id, "issues");
          }
        });
      }

      const magRel = computeMagazineReleaseStatus(book);
      const isMonthMode = isMonthlyGranularityFreq(book.magazine_frequency || "");
      let releaseBannerHtml = "";
      if (magRel.status === "suspect") {
        const nextLbl = `n° ${magRel.currentEstNum}`;
        releaseBannerHtml = `
          <div style="background:rgba(244,63,94,0.14);border:1px solid rgba(244,63,94,0.5);border-radius:10px;padding:10px;margin-bottom:8px;">
            <div style="font-weight:700;font-size:0.84rem;color:#FB7185;">⚠️ Numéro incohérent détecté (n° ${magRel.suspectNumber})</div>
            <div style="font-size:0.74rem;color:var(--muted);margin-top:2px;">
              Le numéro actuel estimé est <b>n° ${magRel.currentEstNum}</b> (${escapeHtml(magRel.currentEstLabel)}). Le <b>n° ${magRel.suspectNumber}</b> ne semble pas encore paru (touche sa pastille ci-dessous pour le modifier ou le supprimer).
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
              <button type="button" class="btn btn-primary" style="padding:6px 11px;font-size:0.76rem;" onclick="window.quickAddExpectedMagazineIssue(${book.id}, 'À lire')">➕ Ajouter ${escapeHtml(nextLbl)}</button>
              <button type="button" class="btn" style="padding:6px 11px;font-size:0.76rem;" onclick="window.quickAddExpectedMagazineIssue(${book.id}, 'Wishlist')">💫 Wishlist</button>
            </div>
          </div>
        `;
      } else if (magRel.status === "due") {
        const nextLbl = magRel.nextNumber ? `n° ${magRel.nextNumber}` : "nouveau numéro";
        let dueWhen = "";
        if (magRel.hasAnchor) {
          dueWhen = `Actuel estimé : <b>n° ${magRel.currentEstNum}</b> (${escapeHtml(magRel.currentEstLabel)}) • Ton dernier en liste : ${magRel.lastNumber !== null ? `<b>n° ${magRel.lastNumber}</b>` : "<i>aucun</i>"}.`;
        } else {
          dueWhen = magRel.mode === "month"
            ? `Attendu : <b>${escapeHtml(magRel.nextLabel)}</b> (dernier : ${magRel.lastNumber ? `n° ${magRel.lastNumber}, ` : ""}${escapeHtml(magRel.lastLabel)}).`
            : `Attendu depuis le <b>${escapeHtml(magRel.nextLabel)}</b> (dernier : ${magRel.lastNumber ? `n° ${magRel.lastNumber}, ` : ""}${escapeHtml(magRel.lastLabel)}).`;
        }
        releaseBannerHtml = `
          <div style="background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.5);border-radius:10px;padding:10px;margin-bottom:8px;">
            <div style="font-weight:700;font-size:0.84rem;color:#FBBF24;">🔔 ${magRel.hasAnchor ? `Pas à jour (${escapeHtml(nextLbl)} probablement sorti)` : `Nouveau numéro probablement sorti (${escapeHtml(nextLbl)})`}</div>
            <div style="font-size:0.74rem;color:var(--muted);margin-top:2px;">${dueWhen}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
              <button type="button" class="btn btn-primary" style="padding:6px 11px;font-size:0.76rem;" onclick="window.quickAddExpectedMagazineIssue(${book.id}, 'À lire')">➕ Ajouter ${escapeHtml(nextLbl)}</button>
              <button type="button" class="btn" style="padding:6px 11px;font-size:0.76rem;" onclick="window.quickAddExpectedMagazineIssue(${book.id}, 'Wishlist')">💫 Wishlist</button>
            </div>
          </div>
        `;
      } else if (magRel.status === "up_to_date") {
        const nextLbl = magRel.nextNumber ? `n° ${magRel.nextNumber}` : "prochain numéro";
        const nextWhen = magRel.mode === "month"
          ? `Prochain (${escapeHtml(nextLbl)}) attendu : <b>${escapeHtml(magRel.nextLabel)}</b>`
          : `Prochain (${escapeHtml(nextLbl)}) estimé le <b>${escapeHtml(magRel.nextLabel)}</b>`;
        releaseBannerHtml = `
          <div style="background:rgba(52,211,153,0.12);border:1px solid rgba(52,211,153,0.42);border-radius:10px;padding:9px 10px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div style="font-weight:700;font-size:0.82rem;color:#34D399;">✅ À jour${magRel.lastNumber ? ` (n° ${magRel.lastNumber})` : ""}</div>
            <div style="font-size:0.74rem;color:var(--muted);">${nextWhen}</div>
          </div>
        `;
      } else if (magRel.status === "needs_date") {
        releaseBannerHtml = `
          <div style="background:rgba(129,140,248,0.12);border:1px solid rgba(129,140,248,0.35);border-radius:10px;padding:8px 10px;margin-bottom:8px;font-size:0.75rem;color:var(--muted);">
            <div>📅 Indique un numéro repère et ${isMonthMode ? "son mois" : "sa date"} de parution ci-dessous pour activer l'alerte.</div>
            ${magRel.lastNumber !== null ? `<button type="button" class="btn" style="margin-top:6px;padding:5px 10px;font-size:0.74rem;" onclick="window.markLatestIssueAsCurrent(${book.id})">✅ Le n° ${magRel.lastNumber} est celui de ${isMonthMode ? "ce mois-ci" : "cette semaine"}</button>` : ""}
          </div>
        `;
      }

      const curYmMatch = String(book.magazine_last_release_date || "").match(/^(\d{4})-(\d{2})/);
      const selYear = curYmMatch ? parseInt(curYmMatch[1], 10) : new Date().getFullYear();
      const selMonth = curYmMatch ? parseInt(curYmMatch[2], 10) : 0;
      const nowYear = new Date().getFullYear();
      const yearOpts = [];
      for (let y = nowYear + 1; y >= Math.min(2015, selYear); y--) yearOpts.push(y);

      const lastReleaseControlHtml = !book.magazine_frequency ? "" : (isMonthMode ? `
        <div style="margin-top:8px;">
          <label style="margin-top:0;font-size:0.72rem;">Repère connu (N° + Mois de parution)</label>
          <div style="display:flex;gap:6px;align-items:center;">
            <input type="number" id="mag-ref-num" value="${book.magazine_ref_number || ""}" placeholder="N°" style="width:72px;flex-shrink:0;" onchange="window.updateMagazineSchedule(${book.id})" />
            <select id="mag-last-month" style="flex:1;min-width:0;" onchange="window.updateMagazineSchedule(${book.id})">
              <option value="">-- Mois --</option>
              ${FRENCH_MONTHS.map((mName, i) => `<option value="${String(i + 1).padStart(2, "0")}" ${selMonth === i + 1 ? "selected" : ""}>${mName}</option>`).join("")}
            </select>
            <select id="mag-last-year" style="width:78px;flex-shrink:0;" onchange="window.updateMagazineSchedule(${book.id})">
              ${yearOpts.map((y) => `<option value="${y}" ${selYear === y ? "selected" : ""}>${y}</option>`).join("")}
            </select>
          </div>
        </div>
      ` : `
        <div style="margin-top:8px;">
          <label style="margin-top:0;font-size:0.72rem;">Repère connu (N° + Date de sortie)</label>
          <div style="display:flex;gap:6px;align-items:center;">
            <input type="number" id="mag-ref-num" value="${book.magazine_ref_number || ""}" placeholder="N°" style="width:76px;flex-shrink:0;" onchange="window.updateMagazineSchedule(${book.id})" />
            <input type="date" id="mag-last-date" style="flex:1;min-width:0;" value="${escapeHtml(/^\d{4}-\d{2}-\d{2}$/.test(book.magazine_last_release_date || "") ? book.magazine_last_release_date : "")}" onchange="window.updateMagazineSchedule(${book.id})" />
          </div>
        </div>
      `);

      topSectionHtml = `
        <div style="background:rgba(15,23,42,0.55);border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:10px;">
          <div style="font-weight:700;font-size:0.82rem;color:var(--primary-light);margin-bottom:6px;">📅 Suivi des parutions</div>
          ${releaseBannerHtml}
          <div>
            <label style="margin-top:0;font-size:0.72rem;">Périodicité</label>
            <select id="mag-freq-select" onchange="window.updateMagazineSchedule(${book.id})">
              ${MAGAZINE_FREQUENCIES.map((f) => `<option value="${f.value}" ${(book.magazine_frequency || "") === f.value ? "selected" : ""}>${f.label}</option>`).join("")}
            </select>
          </div>
          ${lastReleaseControlHtml}
        </div>
      `;
    }

    tabBody = `
      ${topSectionHtml}

      ${isGraphicBook ? `
        <div class="grid-2" style="margin-bottom:10px;">
          <button class="btn btn-primary" onclick="window.addNextGraphicTomeWithStatus(${book.id}, 'En cours')">${icon("play", { size: 15 })} Commencer le T.${window.nextGraphicTomeNumber(book)}</button>
          <button class="btn" onclick="window.addNextGraphicTomeWithStatus(${book.id}, 'À lire')">${icon("plus", { size: 15 })} Ajouter le T.${window.nextGraphicTomeNumber(book)}</button>
        </div>
      ` : ""}
      <details class="add-volume-box">
        <summary>${isGraphicBook ? "Ajouter un autre tome, un hors-série ou une plage" : "Ajouter un numéro ou une plage"}</summary>
        <div class="grid-3" style="margin-top:8px;">
          <div>
            <label style="margin-top:0;font-size:0.72rem;">${isGraphicBook ? "Tome N° *" : "N° *"}</label>
            <input id="mag-add-num" placeholder="${isGraphicBook ? "Ex: 12" : "Ex: 584"}" />
          </div>
          ${isGraphicBook ? `
            <div>
              <label style="margin-top:0;font-size:0.72rem;">Pages</label>
              <input type="number" id="mag-add-pages" min="1" value="${book.page_count || 192}" />
            </div>
          ` : ""}
          <div>
            <label style="margin-top:0;font-size:0.72rem;">Statut</label>
            <select id="mag-add-status">
              <option value="À lire">📚 À lire</option>
              <option value="En cours">📖 En cours</option>
              <option value="Terminé">✅ Terminé</option>
              <option value="Wishlist">💫 Wishlist</option>
            </select>
          </div>
          ${!isGraphicBook ? `
            <div style="display:flex;align-items:flex-end;">
              <label style="display:flex;align-items:center;gap:6px;margin:0 0 8px;font-size:0.76rem;cursor:pointer;">
                <input type="checkbox" id="mag-add-hs" style="width:auto;margin:0;" />
                <span>⭐ Hors-Série</span>
              </label>
            </div>
          ` : ""}
        </div>
        ${isGraphicBook ? `
          <label style="display:flex;align-items:center;gap:6px;margin:6px 0 0;font-size:0.75rem;cursor:pointer;">
            <input type="checkbox" id="mag-add-hs" style="width:auto;margin:0;" />
            <span>⭐ Hors-Série / Tome 0 / Spin-off</span>
          </label>
        ` : ""}
        <div style="display:flex;gap:8px;margin-top:8px;">
          <input id="mag-add-title" placeholder="${isGraphicBook ? "Sous-titre du tome (optionnel)" : "Titre / Mois (optionnel, ex: Nov. 2026)"}" style="flex:1;" />
          <button class="btn btn-primary" style="padding:8px 14px;font-size:0.82rem;flex-shrink:0;" onclick="window.addMagazineIssue(${book.id})">Ajouter</button>
        </div>

        <details style="margin-top:8px;font-size:0.76rem;color:var(--muted);">
          <summary style="cursor:pointer;color:var(--primary-light);font-weight:600;">⚡ ${isGraphicBook ? "Ajouter plusieurs tomes d'un coup (plage)" : "Ajouter plusieurs numéros d'un coup (plage)"}</summary>
          <div class="grid-3" style="margin-top:6px;">
            <div>
              <label style="margin-top:0;font-size:0.7rem;">${isGraphicBook ? "Du tome" : "Du n°"}</label>
              <input type="number" id="mag-range-from" placeholder="${isGraphicBook ? "1" : "570"}" />
            </div>
            <div>
              <label style="margin-top:0;font-size:0.7rem;">${isGraphicBook ? "Au tome" : "Au n°"}</label>
              <input type="number" id="mag-range-to" placeholder="${isGraphicBook ? "30" : "584"}" />
            </div>
            <div>
              <label style="margin-top:0;font-size:0.7rem;">Statut</label>
              <select id="mag-range-status">
                <option value="Terminé">✅ Terminé</option>
                <option value="À lire">📚 À lire</option>
                <option value="Wishlist">💫 Wishlist</option>
              </select>
            </div>
          </div>
          ${isGraphicBook ? `
            <label style="display:flex;align-items:center;gap:6px;margin-top:7px;cursor:pointer;color:var(--text);font-size:0.75rem;">
              <input type="checkbox" id="mag-range-past" checked style="width:auto;margin:0;" />
              <span>📅 Lecture antérieure (ne pas dater d'aujourd'hui si « Terminé »)</span>
            </label>
          ` : ""}
          <button class="btn" style="width:100%;margin-top:8px;padding:7px;font-size:0.78rem;" onclick="window.addMagazineIssueRange(${book.id})">➕ Ajouter la plage</button>
        </details>
      </details>

      <div class="pills-row" style="padding:2px 0 8px;">
        ${["Tous", "En cours", "À lire", "Terminé", "Wishlist", "⭐ HS"].map((pf) => `
          <button class="pill ${fVal === pf ? "active" : ""}" style="padding:5px 10px;font-size:0.74rem;" onclick="window.setMagIssueFilter(${book.id}, '${pf}')">${pf}</button>
        `).join("")}
      </div>

      <div id="mag-issue-editor-slot"></div>

      ${regIssues.length > 0 ? `
        <div style="font-size:0.75rem;color:var(--muted);font-weight:700;margin:4px 0 6px;">${isGraphicBook ? `📚 Tomes (${regIssues.length})` : `📰 Numéros (${regIssues.length})`}</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
          ${regIssues.map(renderPill).join("")}
        </div>
      ` : ""}

      ${hsIssues.length > 0 ? `
        <div style="font-size:0.75rem;color:#FBBF24;font-weight:700;margin:4px 0 6px;">⭐ Hors-Séries (${hsIssues.length})</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
          ${hsIssues.map(renderPill).join("")}
        </div>
      ` : ""}

      ${regIssues.length === 0 && hsIssues.length === 0 ? `
        <div style="text-align:center;color:var(--muted);font-size:0.82rem;padding:18px 8px;">
          ${isGraphicBook ? "Aucun tome dans ce filtre. Ajoute ton premier tome ou une plage ci-dessus !" : "Aucun numéro dans ce filtre. Ajoute ton premier numéro ci-dessus !"}
        </div>
      ` : ""}
    `;
  } else if (subTab === "info") {
    const sagaBooks = book.series_name
      ? state.books
          .filter((b) => (b.series_name || "").toLowerCase().trim() === book.series_name.toLowerCase().trim())
          .sort((a, b) => Number(a.series_volume || 0) - Number(b.series_volume || 0))
      : [];

    const curY = new Date().getFullYear();
    const palYmMatch = String(book.pal_month || "").match(/^(\d{4})-(\d{2})/);
    const initPalM = palYmMatch ? (FRENCH_MONTHS[parseInt(palYmMatch[2], 10) - 1] || "Aucun") : "Aucun";
    const initPalY = palYmMatch ? palYmMatch[1] : (book.pal_year ? String(book.pal_year) : "Aucune");
    const palYears = ["Aucune"];
    for (let y = curY - 1; y <= curY + 5; y++) palYears.push(String(y));
    if (initPalY !== "Aucune" && !palYears.includes(initPalY)) palYears.push(initPalY);
    const isAudioBook = /audio/i.test(book.format || "");
    const normStatus = normalizeBookStatus(book.status);
    const showQuickProgress = normStatus === "En cours" || normStatus === "DNF";
    const palBadgeLabel = book.pal_month ? formatFrenchMonthYear(book.pal_month) : (book.pal_year ? String(book.pal_year) : "");

    const sheetBadges = [
      ...(book.genres || []).map((g) => `<span class="meta-tag meta-tag-genre">${escapeHtml(g)}</span>`),
      ...(book.fantasy_subgenres || []).map((s) => `<span class="meta-tag meta-tag-sub">${escapeHtml(s)}</span>`),
      ...(book.tags || []).map((t) => `<span class="meta-tag">${escapeHtml(t)}</span>`),
      ...(palBadgeLabel ? [`<span class="meta-tag meta-tag-pal">🗓️ PAL ${escapeHtml(palBadgeLabel)}</span>`] : [])
    ].join("");

    const summarySlotHtml = !isMagBook ? renderSummarySlotContent(book, `modal-${book.id}`, "clamped-4", false) : "";
    const statusEmojiMap = { "Terminé": "✅", "En cours": "📖", "Bibliothèque": "📚", "Wishlist": "💫", "DNF": "🛑" };

    tabBody = `
      ${sheetBadges ? `<div class="book-sheet-badges">${sheetBadges}</div>` : ""}

      ${(book.loaned_to || "").trim() ? `
        <div style="margin-bottom:10px;padding:9px 11px;background:rgba(245,158,11,0.12);border-radius:10px;border:1px solid rgba(245,158,11,0.35);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:0.8rem;color:#FDE68A;">
            🤝 Prêté à <b>${escapeHtml(book.loaned_to)}</b>${book.loaned_at ? ` depuis le ${book.loaned_at.split("-").reverse().join("/")}` : ""}
          </span>
          <button class="btn btn-success" style="padding:4px 10px;font-size:0.74rem;" onclick="window.returnLoanedBook(${book.id})">✅ Marquer rendu</button>
        </div>
      ` : ""}

      ${!isMagBook ? `<div id="modal-summary-slot-${book.id}">${summarySlotHtml}</div>` : ""}

      <div style="background:rgba(15,23,42,0.58);border:1px solid var(--border);border-radius:11px;padding:10px 12px;margin-bottom:10px;">
        <div class="${showQuickProgress ? "grid-2" : ""}" style="align-items:end;">
          <div>
            <label style="margin-top:0;font-size:0.75rem;">📌 Statut</label>
            <select id="m-quick-status" onchange="window.quickUpdateBookStatus(${book.id}, this.value)">
              ${statuses.map((s) => `<option value="${escapeHtml(s)}" ${normStatus === s ? "selected" : ""}>${statusEmojiMap[s] || "📖"} ${escapeHtml(s === "Bibliothèque" ? "À lire (Bibliothèque)" : s)}</option>`).join("")}
            </select>
          </div>
          ${showQuickProgress ? (isAudioBook && Number(book.audio_duration_minutes || 0) > 0 ? `
            <div>
              <label style="margin-top:0;font-size:0.75rem;">🎧 Écouté (sur ${formatAudioHM(book.audio_duration_minutes)})</label>
              <div style="display:flex;gap:6px;">
                <input type="number" min="0" id="m-quick-audio-h" value="${Math.floor(Number(book.audio_current_minutes || 0) / 60)}" placeholder="h" onchange="window.quickUpdateBookProgress(${book.id})" />
                <input type="number" min="0" max="59" id="m-quick-audio-m" value="${Number(book.audio_current_minutes || 0) % 60}" placeholder="min" onchange="window.quickUpdateBookProgress(${book.id})" />
              </div>
            </div>
          ` : `
            <div>
              <label style="margin-top:0;font-size:0.75rem;">📖 Page actuelle (sur ${book.page_count || 1})</label>
              <input type="number" min="0" max="${book.page_count || 1}" id="m-quick-page" value="${book.current_page || 0}" onchange="window.quickUpdateBookProgress(${book.id})" />
            </div>
          `) : ""}
        </div>

        ${normStatus === "Bibliothèque" && !isMagBook ? `
          <button class="btn btn-success" style="width:100%;margin-top:9px;padding:9px;font-size:0.83rem;" onclick="window.startPickedBook(${book.id})">
            ▶️ Commencer cette lecture maintenant
          </button>
        ` : ""}

        ${normStatus === "Terminé" && !hasIssuesTab ? `
          <button class="btn" style="width:100%;margin-top:9px;padding:8px;font-size:0.8rem;color:#38BDF8;border-color:rgba(56,189,248,0.45);" onclick="window.startBookReread(${book.id})">
            🔁 Relire ce livre (archiver la lecture actuelle)
          </button>
        ` : ""}

        ${!hasIssuesTab && isGraphicOrMangaBook(book) ? `
          <button class="btn" style="width:100%;margin-top:9px;padding:8px;font-size:0.8rem;color:#E879F9;border-color:rgba(232,121,249,0.45);" onclick="window.convertBookToGraphicSeries(${book.id})">
            🗯️ Passer en fiche Série Manga / BD (multi-tomes)
          </button>
        ` : ""}
      </div>

      ${Array.isArray(book.read_history) && book.read_history.length > 0 ? `
        <div style="margin-bottom:10px;padding:9px 11px;background:rgba(56,189,248,0.09);border-radius:10px;border:1px solid rgba(56,189,248,0.3);">
          <div style="font-weight:700;font-size:0.8rem;color:#38BDF8;margin-bottom:4px;">
            🔁 Lectures précédentes (${book.read_history.length})
          </div>
          ${book.read_history.map((h, idx) => `
            <div style="font-size:0.76rem;padding:2px 0;color:#CBD5E1;">
              • Lecture #${h.read_num || (idx + 1)}${h.finished_at ? ` — fini le <b>${String(h.finished_at).split("-").reverse().join("/")}</b>` : ""}${h.rating_global ? ` • <b style="color:#FBBF24;">★ ${h.rating_global}/5</b>` : ""}
            </div>
          `).join("")}
        </div>
      ` : ""}

      ${sagaBooks.length > 0 ? `
        <div style="margin-bottom:10px;padding:10px 12px;background:rgba(15,23,42,0.58);border-radius:11px;border:1px solid var(--border);">
          <div style="font-weight:700;font-size:0.8rem;color:var(--primary-light);margin-bottom:6px;">
            🐉 Saga « ${escapeHtml(book.series_name)} » (${sagaBooks.length} dans ta biblio)
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${sagaBooks.map((sb) => {
              const isCur = sb.id === book.id;
              const em = statusEmojiMap[normalizeBookStatus(sb.status)] || "📖";
              return `<button type="button" class="btn" style="padding:4px 9px;font-size:0.74rem;${isCur ? "border-color:var(--primary-light);background:rgba(99,102,241,0.22);" : ""}" onclick="window.openBookDetailModal(${sb.id}, 'info')">${em} ${sb.series_volume ? `T.${sb.series_volume}` : escapeHtml(sb.title)}</button>`;
            }).join("")}
          </div>
        </div>
      ` : ""}

      <details id="book-edit-details" style="margin-top:8px;background:rgba(15,23,42,0.52);border:1px solid var(--border);border-radius:11px;padding:10px 12px;">
        <summary style="cursor:pointer;font-size:0.83rem;font-weight:700;color:var(--primary-light);">
          ✏️ Modifier la fiche (infos, genres, résumé, PAL, prêt…)
        </summary>
        <div style="margin-top:10px;">
          <div class="grid-2">
            <div>
              <label style="margin-top:2px;">Titre</label>
              <input id="m-ed-title" value="${escapeHtml(book.title)}" />
            </div>
            <div>
              <label style="margin-top:2px;">Auteur</label>
              <input id="m-ed-author" value="${escapeHtml(book.author)}" />
            </div>
          </div>

          <div class="grid-2">
            <div>
              <label>Saga / Série</label>
              <input id="m-ed-series" value="${escapeHtml(book.series_name || "")}" />
            </div>
            <div>
              <label>Tome</label>
              <input type="number" step="0.5" id="m-ed-vol" value="${book.series_volume ?? ""}" />
            </div>
          </div>

          <div class="grid-3">
            <div>
              <label>Pages totales</label>
              <input type="number" id="m-ed-totpages" value="${book.page_count || 1}" />
            </div>
            <div>
              <label>Format</label>
              <select id="m-ed-format" onchange="const r=document.getElementById('m-ed-audio-row');if(r)r.style.display=/audio/i.test(this.value)?'block':'none';">
                ${formats.map((f) => `<option value="${escapeHtml(f)}" ${book.format === f ? "selected" : ""}>${escapeHtml(f)}</option>`).join("")}
              </select>
            </div>
            <div>
              <label>Statut</label>
              <select id="m-ed-status">
                ${statuses.map((s) => `<option value="${escapeHtml(s)}" ${normStatus === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
              </select>
            </div>
          </div>

          <div id="m-ed-audio-row" style="display:${isAudioBook ? "block" : "none"};margin-top:8px;padding:10px;border-radius:10px;background:rgba(99,102,241,0.1);border:1px solid rgba(99,102,241,0.35);">
            <div style="font-size:0.8rem;font-weight:700;color:var(--primary-light);margin-bottom:6px;">🎧 Suivi Livre Audio (optionnel)</div>
            <div class="grid-2">
              <div>
                <label style="font-size:0.74rem;">Durée totale (h)</label>
                <input type="number" min="0" id="m-ed-audio-th" value="${book.audio_duration_minutes ? Math.floor(book.audio_duration_minutes / 60) : ""}" placeholder="Ex: 14" />
              </div>
              <div>
                <label style="font-size:0.74rem;">Durée totale (min)</label>
                <input type="number" min="0" max="59" id="m-ed-audio-tm" value="${book.audio_duration_minutes ? (book.audio_duration_minutes % 60) : ""}" placeholder="Ex: 30" />
              </div>
            </div>
            <div class="grid-2" style="margin-top:6px;">
              <div>
                <label style="font-size:0.74rem;">Écouté (h)</label>
                <input type="number" min="0" id="m-ed-audio-ch" value="${Math.floor(Number(book.audio_current_minutes || 0) / 60)}" />
              </div>
              <div>
                <label style="font-size:0.74rem;">Écouté (min)</label>
                <input type="number" min="0" max="59" id="m-ed-audio-cm" value="${Number(book.audio_current_minutes || 0) % 60}" />
              </div>
            </div>
          </div>

          <label>📚 Genre principal</label>
          <div id="m-ed-genres-chips" class="chips-wrap" style="margin-bottom:6px;">
            ${MAIN_GENRES.map((mg) => {
              const sel = (state.editModalGenres || []).some((x) => x.toLowerCase() === mg.toLowerCase());
              return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleModalMainGenre('${escapeJsAttr(mg)}')">${escapeHtml(mg)}</span>`;
            }).join("")}
          </div>

          <label>✨ Sous-genres</label>
          <div id="m-ed-subg-chips" class="chips-wrap" style="margin-bottom:6px;">
            ${getSubgenresForGenres(state.editModalGenres, state.editModalSubgenres).map((sg) => {
              const sel = (state.editModalSubgenres || []).includes(sg);
              return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleModalSubgenre('${escapeJsAttr(sg)}')">${escapeHtml(sg)}</span>`;
            }).join("")}
          </div>

          <label>🏷️ Tropes & Tags (séparés par virgules)</label>
          <input id="m-ed-tags" value="${escapeHtml((book.tags || []).join(", "))}" placeholder="Ex: Enemies to Lovers, Huis clos, Magie" />

          ${!isMagBook ? `
            <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:10px;">
              <label style="margin:0;">Mon résumé (facultatif)</label>
              <button type="button" class="summary-toggle-btn" style="padding:0;" onclick="window.refreshBookSummary(${book.id})">Recharger le résumé éditeur</button>
            </div>
            <textarea id="m-ed-summary" rows="3" style="margin-top:4px;" placeholder="Laisse vide pour afficher le résumé de l'éditeur.">${escapeHtml(book.summary || "")}</textarea>
          ` : ""}

          <div class="grid-2" style="margin-top:4px;">
            <div>
              <label>PAL — Mois</label>
              <select id="m-ed-pal-m">
                ${["Aucun", ...FRENCH_MONTHS].map((m) => `<option value="${m}" ${initPalM === m ? "selected" : ""}>${m}</option>`).join("")}
              </select>
            </div>
            <div>
              <label>PAL — Année</label>
              <select id="m-ed-pal-y">
                ${palYears.map((y) => `<option value="${y}" ${initPalY === y ? "selected" : ""}>${y}</option>`).join("")}
              </select>
            </div>
          </div>

          <div class="grid-2">
            <div>
              <label>Début de lecture</label>
              <input type="date" id="m-ed-started" value="${escapeHtml(book.started_at || "")}" />
            </div>
            <div>
              <label>Fin de lecture</label>
              <input type="date" id="m-ed-finished" value="${escapeHtml(book.finished_at || "")}" />
            </div>
          </div>

          <div class="grid-2">
            <div>
              <label>🤝 Prêté à (prénom)</label>
              <input id="m-ed-loaned-to" value="${escapeHtml(book.loaned_to || "")}" placeholder="Ex: Julie" />
            </div>
            <div>
              <label>Date du prêt</label>
              <input type="date" id="m-ed-loaned-at" value="${escapeHtml(book.loaned_at || "")}" />
            </div>
          </div>

          <div class="grid-3">
            <div>
              <label>Prix (€)</label>
              <input type="number" step="0.1" id="m-ed-price" value="${book.price ?? ""}" />
            </div>
            <div>
              <label>Pays auteur</label>
              <input id="m-ed-country" value="${escapeHtml(book.author_country || "")}" />
            </div>
            <div>
              <label>Note communauté (/5)</label>
              <input type="number" step="0.05" id="m-ed-pop" value="${book.popularity_score ?? ""}" data-initial="${book.popularity_score ?? ""}" />
            </div>
          </div>

          <div class="grid-2">
            <div>
              <label>Page actuelle</label>
              <input type="number" id="m-ed-page" value="${book.current_page || 0}" max="${book.page_count || 1}" />
            </div>
            <div>
              <label>URL Couverture</label>
              <input id="m-ed-cover" value="${escapeHtml(book.cover_url || "")}" placeholder="https://..." />
            </div>
          </div>

          <button class="btn btn-primary" style="width:100%;margin-top:12px;" onclick="window.saveBookEdits(${book.id})">
            💾 Enregistrer les modifications
          </button>
        </div>
      </details>
    `;
  } else if (subTab === "eval") {
    tabBody = `
      
      ${renderRatingSlidersHtml(book, "ed")}
      <label>Ta critique / avis final</label>
      <textarea id="ed-final-review" rows="4" placeholder="Ta critique complète…">${escapeHtml(book.final_review || "")}</textarea>
      <button class="btn btn-primary" style="width:100%;margin-top:14px;" onclick="window.saveBookRatings(${book.id})">
        ${icon("check")} Enregistrer mon avis
      </button>
      <button class="btn" style="width:100%;margin-top:8px;color:var(--primary-light);border-color:rgba(129,140,248,0.45);" onclick="window.exportBookReviewStory(${book.id})">
        ${icon("share")} Partager mon avis en story
      </button>
    `;
  } else {
    tabBody = `
      <div style="font-weight:700;font-size:0.88rem;margin-bottom:6px;">➕ Ajouter une note ou citation</div>
      <div class="grid-3">
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Type</label>
          <select id="md-note-type">
            <option>Citation</option>
            <option>Commentaire</option>
            <option>Théorie</option>
            <option>Personnage</option>
          </select>
        </div>
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Page</label>
          <input type="number" id="md-note-page" value="${book.current_page || 0}" placeholder="Page" />
        </div>
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Chapitre</label>
          <input type="number" id="md-note-chap" value="" placeholder="Opt." />
        </div>
      </div>
      <textarea id="md-note-content" rows="2" style="margin-top:8px;" placeholder="Ta citation ou réflexion…"></textarea>
      <button class="btn btn-primary" style="width:100%;margin-top:8px;padding:9px;" onclick="window.addNoteFromDetail(${book.id})">
        Enregistrer la note
      </button>

      <div style="margin-top:14px;font-weight:700;font-size:0.86rem;">📜 Notes & Citations (${bookNotes.length})</div>
      ${bookNotes.length > 0
        ? bookNotes.map((n) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:8px 0;border-bottom:1px solid var(--border);font-size:0.82rem;">
              <div style="flex:1;min-width:0;overflow-wrap:anywhere;">
                <b style="color:var(--primary-light);">${escapeHtml(n.note_type)}</b> ${n.page_number ? `(p. ${n.page_number}${n.chapter_number ? ` • ch. ${n.chapter_number}` : ""})` : (n.chapter_number ? `(ch. ${n.chapter_number})` : "")}<br/>
                <span>${escapeHtml(n.content)}</span>
              </div>
              <button class="btn" style="padding:4px 8px;font-size:0.75rem;flex-shrink:0;" title="Exporter en Carte Citation" onclick="window.exportQuoteStory(${n.id})">📸</button>
              <button class="btn" style="padding:4px 8px;font-size:0.75rem;flex-shrink:0;" aria-label="Modifier la note" title="Modifier" onclick="window.openEditNoteModal('${escapeJsAttr(String(n.id))}', 'book')">${icon("edit", { size: 14 })}</button>
              <button class="btn btn-danger" style="padding:4px 8px;font-size:0.75rem;flex-shrink:0;" aria-label="Supprimer la note" onclick="window.deleteNoteFromDetail('${escapeJsAttr(String(n.id))}', ${book.id})">🗑️</button>
            </div>
          `).join("")
        : `<div style="font-size:0.8rem;color:var(--muted);padding:6px 0;">Aucune note enregistrée.</div>`
      }

      <div style="margin-top:14px;font-weight:700;font-size:0.86rem;">⏱️ Historique des sessions (${bookSessions.length})</div>
      ${bookSessions.length > 0
        ? bookSessions.map((s) => {
            const dStr = s.start_time ? new Date(s.start_time).toLocaleDateString("fr-FR") : "";
            const mTag = s.is_focused !== false ? "🎯 Focus" : "🛋️ Détente";
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:7px 0;border-bottom:1px solid var(--border);font-size:0.8rem;">
                <div style="flex:1;min-width:0;overflow-wrap:anywhere;">
                  <b>${dStr}</b> (${mTag}) : +${s.pages_read} p. (p.${s.start_page}→${s.end_page}) • ${s.duration_minutes} min • ⚡ ${s.pages_per_hour} p/h
                </div>
                <button class="btn" style="padding:4px 8px;font-size:0.75rem;flex-shrink:0;" aria-label="Corriger la session" title="Corriger" onclick="window.openEditSessionModal('${escapeJsAttr(String(s.id))}')">${icon("edit", { size: 14 })}</button>
                <button class="btn btn-danger" style="padding:4px 8px;font-size:0.75rem;flex-shrink:0;" aria-label="Supprimer la session" onclick="window.deleteSessionFromDetail('${escapeJsAttr(String(s.id))}', ${book.id})">✕</button>
              </div>
            `;
          }).join("")
        : `<div style="font-size:0.8rem;color:var(--muted);padding:6px 0;">Aucune session enregistrée.</div>`
      }
    `;
  }

  const headerAudio = isAudioFormat(book.format) && Number(book.audio_duration_minutes || 0) > 0;
  const headerMetaParts = [
    isMagBook
      ? "📰 Revue"
      : (isGraphicBook
        ? `🗯️ Série BD/Manga (${magIssues.length} tome${magIssues.length > 1 ? "s" : ""})`
        : (headerAudio ? `🎧 ${formatAudioHM(book.audio_duration_minutes)}` : `📏 ${book.page_count || 1} p.`)),
    !hasIssuesTab ? escapeHtml(book.format || "Broché") : "",
    book.publisher ? escapeHtml(book.publisher) : "",
    book.popularity_score
      ? `<span title="${escapeHtml(book.popularity_source ? `Note de communauté : ${book.popularity_source}${book.popularity_count ? `, ${Number(book.popularity_count).toLocaleString("fr-FR")} avis` : ""}` : "Note de communauté")}">⭐ ${String(book.popularity_score).replace(".", ",")} communauté${book.popularity_count ? ` (${Number(book.popularity_count).toLocaleString("fr-FR")} avis)` : ""}</span>`
      : "",
    book.rating_global ? `<b style="color:#FBBF24;">★ ${book.rating_global}/5</b>` : ""
  ].filter(Boolean).join(" • ");

  const canFollowHeader = !isMagBook && authorOrderAgnosticKeyClient(book.author || "").length >= 3 && !/\b(inconnu|collectif|redaction|anonyme)\b/.test(authorOrderAgnosticKeyClient(book.author || ""));
  const isAuthFollowed = canFollowHeader && window.isAuthorFollowed(book.author);

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:start;gap:12px;">
      <div style="display:flex;gap:12px;align-items:center;flex:1;min-width:0;">
        ${renderCover({ url: book.cover_url, title: book.title, w: 52, h: 78, radius: 8, shadow: true })}
        <div style="flex:1;min-width:0;">
          <h3 style="margin:0;overflow-wrap:anywhere;">${escapeHtml(book.title)}</h3>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:0.82rem;color:var(--muted);overflow-wrap:anywhere;margin-top:2px;">
            <span>${escapeHtml(book.author)}${!hasIssuesTab && book.series_name ? ` • <span style="color:var(--primary-light);font-weight:600;">${escapeHtml(book.series_name)}${book.series_volume ? ` #${book.series_volume}` : ""}</span>` : ""}</span>
            ${canFollowHeader ? `
              <button type="button" id="modal-follow-author-btn" class="meta-tag" style="cursor:pointer;padding:2px 8px;font-size:0.69rem;${isAuthFollowed ? "color:#34D399;border-color:rgba(52,211,153,0.5);background:rgba(16,185,129,0.16);" : "color:var(--primary-light);border-color:rgba(129,140,248,0.45);background:rgba(99,102,241,0.14);"}" onclick="window.toggleModalFollowAuthor(${book.id})">
                ${isAuthFollowed ? "🔔 Suivi ✓" : "🔔 Suivre l'auteur"}
              </button>
            ` : ""}
          </div>
          <div style="font-size:0.74rem;color:#94A3B8;margin-top:3px;">${headerMetaParts}</div>
        </div>
      </div>
      <button class="btn" style="padding:4px 10px;flex-shrink:0;" aria-label="Fermer" onclick="window.closeModal()">✕</button>
    </div>

    <div class="tabs-grid ${hasIssuesTab ? "tabs-4" : ""}" style="margin:12px 0 10px;" role="tablist">
      ${hasIssuesTab ? `<button class="pill ${subTab === "issues" ? "active" : ""}" onclick="window.openBookDetailModal(${book.id}, 'issues')">${isGraphicBook ? `Tomes (${magIssues.length})` : `Numéros (${magIssues.length})`}</button>` : ""}
      <button class="pill ${subTab === "info" ? "active" : ""}" onclick="window.openBookDetailModal(${book.id}, 'info')">Fiche</button>
      <button class="pill ${subTab === "eval" ? "active" : ""}" onclick="window.openBookDetailModal(${book.id}, 'eval')">Avis</button>
      <button class="pill ${subTab === "notes" ? "active" : ""}" onclick="window.openBookDetailModal(${book.id}, 'notes')">Notes (${bookNotes.length + bookSessions.length})</button>
    </div>

    ${tabBody}

    <details class="more-actions">
      <summary>${icon("more", { size: 16 })} Plus d'actions</summary>
      <button type="button" class="btn btn-danger" style="width:100%;margin-top:8px;" onclick="window.removeBook(${book.id})">
        ${icon("trash", { size: 16 })} ${isGraphicBook ? "Supprimer cette série" : (isMagBook ? "Supprimer cette revue" : "Supprimer ce livre")}
      </button>
    </details>
  `, pushModal ? { push: true } : { replaceTop: modalHistoryStack.length > 0 });

  if (subTab === "info" && !isMagBook) {
    ensureBookSummary(book.id);
  }
};

// ------------------------------------------
// RÉSUMÉS : personnels (stockés) ou éditeur (récupérés à la demande, cache local de l'appareil)
// ------------------------------------------
const SUMMARY_CACHE_KEY = "statome_summary_cache_v1";
const SUMMARY_CACHE_TTL_MS = 30 * 86400 * 1000;
const summaryAttemptedIds = new Set();
const summaryInFlightMap = new Map();

function readSummaryCache() {
  try {
    return JSON.parse(localStorage.getItem(SUMMARY_CACHE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function getCachedSummary(bookId) {
  const entry = readSummaryCache()[String(bookId)];
  if (!entry || Date.now() - Number(entry.at || 0) > SUMMARY_CACHE_TTL_MS) return null;
  return entry;
}

function setCachedSummary(bookId, text, source) {
  const cache = readSummaryCache();
  cache[String(bookId)] = { text, source, at: Date.now() };
  // Garde les 400 entrées les plus récentes
  const keys = Object.keys(cache).sort((x, y) => Number(cache[y].at) - Number(cache[x].at));
  for (const k of keys.slice(400)) delete cache[k];
  try {
    localStorage.setItem(SUMMARY_CACHE_KEY, JSON.stringify(cache));
  } catch {}
}
window.setCachedSummary = setCachedSummary;

/** Un livre ajouté hors-ligne reçoit son vrai numéro : son résumé mis de côté le suit. */
window.moveCachedSummary = function (fromId, toId) {
  const cache = readSummaryCache();
  if (!cache[String(fromId)]) return;
  cache[String(toId)] = cache[String(fromId)];
  delete cache[String(fromId)];
  try { localStorage.setItem(SUMMARY_CACHE_KEY, JSON.stringify(cache)); } catch {}
};

/** Résumé à afficher : personnel en priorité, sinon résumé éditeur en cache (avec sa source). */
function getDisplaySummary(book) {
  if (!book) return null;
  const personal = String(book.summary || "").trim();
  if (personal) return { text: personal, label: "Mon résumé" };
  const cached = getCachedSummary(book.id);
  if (cached && cached.text) return { text: cached.text, label: cached.source ? `Source : ${cached.source}` : "" };
  return null;
}
window.getDisplaySummary = getDisplaySummary;

function renderSummarySlotContent(book, key, clampClass = "clamped-4", compact = false) {
  const shown = getDisplaySummary(book);
  if (shown) {
    const txt = shown.text;
    const threshold = compact ? 180 : 240;
    const toggle = txt.length > threshold
      ? `<button type="button" class="summary-toggle-btn" onclick="${compact ? "event.stopPropagation();" : ""}window.toggleSummaryClamp('${escapeJsAttr(key)}', '${escapeJsAttr(clampClass)}', this)">Lire la suite ▾</button>`
      : "";
    if (compact) {
      return `
        <div id="sum-txt-${escapeHtml(key)}" class="summary-text ${escapeHtml(clampClass)}" style="font-size:0.78rem;color:#94A3B8;">${escapeHtml(txt)}</div>
        ${toggle}
      `;
    }
    return `
      <div class="summary-card">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:4px;">
          <span style="font-size:0.76rem;font-weight:700;color:var(--primary-light);">Résumé</span>
          <span style="font-size:0.68rem;color:var(--muted);">${escapeHtml(shown.label)}</span>
        </div>
        <div id="sum-txt-${escapeHtml(key)}" class="summary-text ${escapeHtml(clampClass)}">${escapeHtml(txt)}</div>
        ${toggle}
      </div>
    `;
  }
  if (book && book.format !== "Magazine / Revue" && !summaryAttemptedIds.has(Number(book.id))) {
    return `
      <div style="display:flex;align-items:center;gap:6px;font-size:0.75rem;color:var(--muted);padding:${compact ? "2px 0" : "6px 2px 10px"};">
        <span class="mini-spinner"></span>
        <span>Récupération du résumé…</span>
      </div>
    `;
  }
  return "";
}

window.toggleSummaryClamp = function (key, clampClass, btnEl) {
  const el = document.getElementById(`sum-txt-${key}`);
  if (!el) return;
  const isClamped = el.classList.toggle(clampClass);
  if (btnEl) btnEl.textContent = isClamped ? "Lire la suite ▾" : "Réduire ▴";
};

function refreshSummarySlots(book) {
  const id = book.id;
  const modalSlot = document.getElementById(`modal-summary-slot-${id}`);
  if (modalSlot) modalSlot.innerHTML = renderSummarySlotContent(book, `modal-${id}`, "clamped-4", false);
  const palSlot = document.getElementById(`pal-summary-slot-${id}`);
  if (palSlot) {
    const h = renderSummarySlotContent(book, `pal-${id}`, "clamped-3", true);
    palSlot.innerHTML = h;
    palSlot.style.marginTop = h ? "7px" : "0";
  }
}

/**
 * Récupère le résumé éditeur à la demande (Apple Books depuis le navigateur, sinon BnF/Google Books
 * via le serveur) et le garde uniquement dans le cache local de l'appareil.
 */
async function ensureBookSummary(bookId, force = false) {
  const id = Number(bookId);
  const book = state.books.find((b) => b.id === id);
  if (!book || book.format === "Magazine / Revue") return "";
  if (!force && (String(book.summary || "").trim() || getCachedSummary(id) || summaryAttemptedIds.has(id))) {
    const shown = getDisplaySummary(book);
    return shown ? shown.text : "";
  }
  if (summaryInFlightMap.has(id)) return summaryInFlightMap.get(id);

  summaryAttemptedIds.add(id);
  const p = (async () => {
    try {
      let text = await fetchAppleFrenchSummaryClient(book.title, book.author);
      let source = text ? "Apple Books" : "";
      if (!text) {
        const res = await apiCall("fetch_book_summary", { book_id: id });
        text = (res && res.summary) ? String(res.summary).trim() : "";
        source = (res && res.source) || "";
      }
      if (text) setCachedSummary(id, text, source);
      const target = state.books.find((b) => b.id === id);
      if (target) refreshSummarySlots(target);
      return text;
    } catch {
      const target = state.books.find((b) => b.id === id);
      if (target) refreshSummarySlots(target);
      return "";
    } finally {
      summaryInFlightMap.delete(id);
    }
  })();

  summaryInFlightMap.set(id, p);
  return p;
}

window.refreshBookSummary = async function (bookId) {
  setSyncStatus(true, "Extraction résumé...");
  const sum = await ensureBookSummary(bookId, true);
  setSyncStatus(false, sum ? "Résumé extrait ✓" : "Aucun résumé trouvé");
};

window.quickUpdateBookStatus = async function (bookId, rawStatus) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const newStatus = normalizeBookStatus(rawStatus);
  const today = localDateKey(new Date());
  const patch = { status: newStatus };
  book.status = newStatus;
  if (newStatus === "En cours" && !book.started_at) {
    book.started_at = today;
    patch.started_at = today;
  } else if (newStatus === "Terminé") {
    if (!book.finished_at) {
      const lastRead = window.defaultFinishDate(book.id);
      book.finished_at = lastRead;
      patch.finished_at = lastRead;
    }
    if (Number(book.page_count || 0) > 0) {
      book.current_page = Number(book.page_count);
      patch.current_page = book.current_page;
    }
  }
  saveLocalCache();
  renderCurrentTab();
  window.openBookDetailModal(book.id, "info");
  await apiCall("update_book", { book_id: book.id, data: patch }).catch(() => {});
};

window.quickUpdateBookProgress = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const ahEl = document.getElementById("m-quick-audio-h");
  const amEl = document.getElementById("m-quick-audio-m");
  const pEl = document.getElementById("m-quick-page");
  const patch = {};
  if (ahEl && amEl) {
    const curMin = Math.max(0, Math.round(Number(ahEl.value || 0) * 60 + Number(amEl.value || 0)));
    book.audio_current_minutes = curMin;
    patch.audio_current_minutes = curMin;
    if (Number(book.audio_duration_minutes || 0) > 0 && Number(book.page_count || 0) > 0) {
      book.current_page = Math.min(Number(book.page_count), Math.round((curMin / Number(book.audio_duration_minutes)) * Number(book.page_count)));
      patch.current_page = book.current_page;
    }
  } else if (pEl) {
    const cp = Math.max(0, Math.min(Number(book.page_count || 99999), Number(pEl.value || 0)));
    book.current_page = cp;
    patch.current_page = cp;
  }
  const edPage = document.getElementById("m-ed-page");
  if (edPage && patch.current_page !== undefined) edPage.value = patch.current_page;
  saveLocalCache();
  renderCurrentTab();
  await apiCall("update_book", { book_id: book.id, data: patch }).catch(() => {});
};

function rerenderModalGenreChips() {
  const gBox = document.getElementById("m-ed-genres-chips");
  const sBox = document.getElementById("m-ed-subg-chips");
  if (gBox) {
    gBox.innerHTML = MAIN_GENRES.map((mg) => {
      const sel = (state.editModalGenres || []).some((x) => x.toLowerCase() === mg.toLowerCase());
      return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleModalMainGenre('${escapeJsAttr(mg)}')">${escapeHtml(mg)}</span>`;
    }).join("");
  }
  if (sBox) {
    sBox.innerHTML = getSubgenresForGenres(state.editModalGenres, state.editModalSubgenres).map((sg) => {
      const sel = (state.editModalSubgenres || []).includes(sg);
      return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleModalSubgenre('${escapeJsAttr(sg)}')">${escapeHtml(sg)}</span>`;
    }).join("");
  }
}

window.toggleModalMainGenre = function (mg) {
  const arr = state.editModalGenres || [];
  const idx = arr.findIndex((x) => x.toLowerCase() === mg.toLowerCase());
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(mg);
  state.editModalGenres = arr;
  rerenderModalGenreChips();
};

window.toggleModalSubgenre = function (sg) {
  const arr = state.editModalSubgenres || [];
  const idx = arr.indexOf(sg);
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(sg);
  state.editModalSubgenres = arr;
  rerenderModalGenreChips();
};

window.setMagIssueFilter = function (bookId, f) {
  state.magIssueFilter = f;
  window.openBookDetailModal(bookId, "issues");
};

async function persistMagIssues(bookId, issues, extraPatch = {}, opts = {}) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  book.magazine_issues = issues;
  const hasReading = issues.some((i) => i.status === "En cours");
  const patch = { magazine_issues: issues, ...extraPatch };
  if (hasReading && book.status !== "En cours") {
    patch.status = "En cours";
    book.status = "En cours";
  }
  if ("magazine_last_release_date" in extraPatch) {
    book.magazine_last_release_date = extraPatch.magazine_last_release_date || "";
  }
  if ("magazine_ref_number" in extraPatch) {
    book.magazine_ref_number = extraPatch.magazine_ref_number || null;
  }
  saveLocalCache();
  await apiCall("update_book", { book_id: bookId, data: patch });
  await window.syncFromServer();
  if (opts.reopen !== false) window.openBookDetailModal(bookId, "issues");
}

window.updateMagazineSchedule = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const freq = document.getElementById("mag-freq-select")?.value || "";
  const refNumEl = document.getElementById("mag-ref-num");
  let refNum = refNumEl ? (parseInt(refNumEl.value, 10) || null) : (book.magazine_ref_number || null);
  let lastDate = "";
  if (isMonthlyGranularityFreq(freq)) {
    const moEl = document.getElementById("mag-last-month");
    const yrEl = document.getElementById("mag-last-year");
    if (moEl && yrEl) {
      lastDate = moEl.value ? `${yrEl.value}-${moEl.value}` : "";
    } else if (book.magazine_last_release_date && /^\d{4}-\d{2}/.test(book.magazine_last_release_date)) {
      lastDate = book.magazine_last_release_date.slice(0, 7);
    }
  } else if (freq) {
    const dateEl = document.getElementById("mag-last-date");
    if (dateEl) {
      lastDate = dateEl.value || "";
    } else if (book.magazine_last_release_date && /^\d{4}-\d{2}-\d{2}$/.test(book.magazine_last_release_date)) {
      lastDate = book.magazine_last_release_date;
    }
  }
  if (freq && !refNum && !lastDate) {
    const anchor = await fetchLatestMagazineAnchorClient(book.title);
    if (anchor) {
      refNum = anchor.refNumber;
      lastDate = isMonthlyGranularityFreq(freq) ? anchor.refMonth : anchor.refDateIso;
    }
  }
  book.magazine_frequency = freq;
  book.magazine_ref_number = refNum;
  book.magazine_last_release_date = lastDate;
  await apiCall("update_book", {
    book_id: bookId,
    data: {
      magazine_frequency: freq || null,
      magazine_ref_number: refNum || null,
      magazine_last_release_date: lastDate || null
    }
  });
  await window.syncFromServer();
  window.openBookDetailModal(bookId, "issues");
};

window.markLatestIssueAsCurrent = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book || !book.magazine_frequency) return;
  const maxNum = getHighestRegularIssueNumber(book);
  const refVal = isMonthlyGranularityFreq(book.magazine_frequency) ? localMonthKey(new Date()) : localDateKey(new Date());
  book.magazine_ref_number = maxNum;
  book.magazine_last_release_date = refVal;
  await apiCall("update_book", {
    book_id: bookId,
    data: { magazine_ref_number: maxNum || null, magazine_last_release_date: refVal }
  });
  await window.syncFromServer();
  window.openBookDetailModal(bookId, "issues");
};

window.quickAddExpectedMagazineIssue = async function (bookId, status) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const rel = computeMagazineReleaseStatus(book);
  let numStr = rel.nextNumber ? String(rel.nextNumber) : "";
  if (!numStr) {
    const asked = await promptDialog("", { title: "Nouveau numéro", label: "Numéro", placeholder: "Ex. 584" });
    if (!asked || !asked.trim()) return;
    numStr = asked.trim();
  }
  const issues = Array.isArray(book.magazine_issues) ? [...book.magazine_issues] : [];
  const todayIso = localDateKey(new Date());
  const refVal = isMonthlyGranularityFreq(book.magazine_frequency || "") ? localMonthKey(new Date()) : todayIso;
  issues.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    number: numStr,
    is_hs: false,
    title: "",
    status: status || "À lire",
    rating: null,
    finished_at: status === "Terminé" ? todayIso : null
  });
  const extraPatch = {};
  if (!book.magazine_ref_number) {
    const parsedN = parseInt(numStr, 10);
    if (!isNaN(parsedN)) extraPatch.magazine_ref_number = parsedN;
    extraPatch.magazine_last_release_date = refVal;
  }
  await persistMagIssues(bookId, issues, extraPatch);
};

window.addMagazineIssue = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const isGraphic = isGraphicSeriesFormat(book.format);
  const num = (document.getElementById("mag-add-num")?.value || "").trim();
  if (!num) return toast(isGraphic ? "Saisis un numéro de tome (ex : 12)." : "Saisis un numéro (ex : 584).", "error");
  const is_hs = Boolean(document.getElementById("mag-add-hs")?.checked);
  const status = document.getElementById("mag-add-status")?.value || "À lire";
  const title = (document.getElementById("mag-add-title")?.value || "").trim();
  const parsedNum = parseInt(num, 10);
  const prevRel = isGraphic ? { active: false } : computeMagazineReleaseStatus(book);
  if (!isGraphic && !is_hs && !isNaN(parsedNum) && prevRel.hasAnchor && parsedNum > prevRel.currentEstNum + 5) {
    if (!(await confirmDialog(`Le numéro ${parsedNum} semble bien supérieur au numéro actuel estimé (n° ${prevRel.currentEstNum}). L'ajouter quand même ?`, { confirmLabel: "Ajouter" }))) {
      return;
    }
  }
  const issues = Array.isArray(book.magazine_issues) ? [...book.magazine_issues] : [];
  const todayIso = localDateKey(new Date());
  const newItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    number: num,
    is_hs,
    title,
    status,
    rating: null,
    finished_at: status === "Terminé" ? todayIso : null
  };
  if (isGraphic) {
    const pagesVal = Math.max(1, Number(document.getElementById("mag-add-pages")?.value || book.page_count || 192));
    newItem.page_count = pagesVal;
    newItem.current_page = status === "Terminé" ? pagesVal : 0;
    newItem.cover_url = "";
  }
  issues.push(newItem);
  const extraPatch = {};
  if (!isGraphic && !is_hs && book.magazine_frequency && !isNaN(parsedNum) && prevRel.hasAnchor && parsedNum > prevRel.currentEstNum && parsedNum <= prevRel.currentEstNum + 2) {
    extraPatch.magazine_ref_number = parsedNum;
    extraPatch.magazine_last_release_date = isMonthlyGranularityFreq(book.magazine_frequency) ? localMonthKey(new Date()) : todayIso;
  }
  await persistMagIssues(bookId, issues, extraPatch);
};

window.addMagazineIssueRange = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const isGraphic = isGraphicSeriesFormat(book.format);
  const from = parseInt(document.getElementById("mag-range-from")?.value || "", 10);
  const to = parseInt(document.getElementById("mag-range-to")?.value || "", 10);
  const status = document.getElementById("mag-range-status")?.value || "Terminé";
  const omitFinishDate = isGraphic && Boolean(document.getElementById("mag-range-past")?.checked);
  if (isNaN(from) || isNaN(to) || to < from || to - from > 200) {
    return toast("Saisis une plage valide (max 200 tomes/numéros à la fois).", "error");
  }
  const issues = Array.isArray(book.magazine_issues) ? [...book.magazine_issues] : [];
  const existingNums = new Set(issues.filter((i) => !i.is_hs).map((i) => String(i.number)));
  const defaultPages = Math.max(1, Number(book.page_count || 192));
  const todayIso = localDateKey(new Date());
  const addedItems = [];
  for (let n = from; n <= to; n++) {
    if (existingNums.has(String(n))) continue;
    const it = {
      id: `${Date.now()}-${n}-${Math.random().toString(36).slice(2, 5)}`,
      number: String(n),
      is_hs: false,
      title: "",
      status,
      rating: null,
      finished_at: status === "Terminé" ? (omitFinishDate ? null : todayIso) : null
    };
    if (isGraphic) {
      it.page_count = defaultPages;
      it.current_page = status === "Terminé" ? defaultPages : 0;
      it.cover_url = "";
    }
    issues.push(it);
    addedItems.push(it);
  }
  if (isGraphic && addedItems.length > 0) {
    try {
      setSyncStatus(true, "Pages réelles des tomes...");
      const volLookup = await Promise.race([
        apiCall("saga_volumes", { series_name: book.series_name || book.title, author: book.author || "" }).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 2800))
      ]);
      const extVols = (volLookup && Array.isArray(volLookup.volumes)) ? volLookup.volumes : [];
      const byNum = new Map();
      for (const ev of extVols) {
        if (ev.series_volume !== null && ev.series_volume !== undefined) {
          byNum.set(String(Number(ev.series_volume)), ev);
        }
      }
      for (const it of addedItems) {
        const ev = byNum.get(String(Number(it.number)));
        if (!ev) continue;
        if (ev.page_count && Number(ev.page_count) > 10) {
          it.page_count = Number(ev.page_count);
          if (it.status === "Terminé") it.current_page = it.page_count;
        }
        if (ev.cover_url && !it.cover_url) it.cover_url = ev.cover_url;
        const cleanSub = String(ev.title || "").trim();
        if (cleanSub && normStr(cleanSub) !== normStr(book.title) && !it.title) {
          it.title = cleanSub;
        }
      }
    } catch {}
  }
  await persistMagIssues(bookId, issues);
};

let lastDiscoveredGraphicVols = [];

window.enrichGraphicSeriesVolumes = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const slot = document.getElementById("graphic-discovered-vols-slot");
  const btn = document.getElementById("graphic-enrich-btn");
  if (!book || !slot) return;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ Recherche BnF / Google Books…";
  }
  try {
    const res = await apiCall("saga_volumes", {
      series_name: book.series_name || book.title,
      author: book.author || ""
    });
    const extVols = (res && Array.isArray(res.volumes)) ? res.volumes : [];
    const issues = Array.isArray(book.magazine_issues) ? [...book.magazine_issues] : [];
    const byNum = new Map();
    for (const ev of extVols) {
      if (ev.series_volume !== null && ev.series_volume !== undefined) {
        byNum.set(String(Number(ev.series_volume)), ev);
      }
    }
    let updatedCount = 0;
    const ownedNums = new Set();
    for (const iss of issues) {
      if (iss.is_hs) continue;
      const nKey = String(Number(String(iss.number || "").replace(",", ".")));
      ownedNums.add(nKey);
      const ev = byNum.get(nKey);
      if (!ev) continue;
      let changed = false;
      if (ev.page_count && Number(ev.page_count) > 10 && Number(iss.page_count || 0) !== Number(ev.page_count)) {
        iss.page_count = Number(ev.page_count);
        if (iss.status === "Terminé") iss.current_page = iss.page_count;
        changed = true;
      }
      if (ev.cover_url && !iss.cover_url) {
        iss.cover_url = ev.cover_url;
        changed = true;
      }
      const cleanSub = String(ev.title || "").trim();
      if (cleanSub && normStr(cleanSub) !== normStr(book.title) && !iss.title) {
        iss.title = cleanSub;
        changed = true;
      }
      if (changed) updatedCount++;
    }
    if (updatedCount > 0) {
      book.magazine_issues = issues;
      saveLocalCache();
      await apiCall("update_book", { book_id: book.id, data: { magazine_issues: issues } }).catch(() => {});
    }
    const missing = extVols
      .filter((ev) => ev.series_volume !== null && ev.series_volume !== undefined && !ownedNums.has(String(Number(ev.series_volume))))
      .sort((a, b) => Number(a.series_volume) - Number(b.series_volume));
    lastDiscoveredGraphicVols = missing;
    if (btn) {
      btn.disabled = false;
      btn.textContent = "🔎 Pages & tomes parus";
    }
    if (updatedCount === 0 && missing.length === 0) {
      slot.innerHTML = `<div style="font-size:0.74rem;color:var(--muted);">Aucun nouveau tome ou pagination supplémentaire trouvé pour cette série.</div>`;
      return;
    }
    slot.innerHTML = `
      ${updatedCount > 0 ? `<div style="font-size:0.74rem;color:#34D399;margin-bottom:6px;">✅ ${updatedCount} tome(s) enrichi(s) avec leur nombre de pages réel !</div>` : ""}
      ${missing.length > 0 ? `
        <div style="font-size:0.74rem;color:var(--muted);margin-bottom:5px;">🆕 <b>${missing.length}</b> tome(s) paru(s) non encore dans ta liste :</div>
        <div style="display:grid;gap:5px;max-height:190px;overflow-y:auto;">
          ${missing.slice(0, 12).map((ev, i) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border-radius:8px;background:rgba(15,23,42,0.7);border:1px solid var(--border);font-size:0.75rem;">
              <div style="min-width:0;overflow:hidden;">
                <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">T.${ev.series_volume}${ev.title && normStr(ev.title) !== normStr(book.title) ? ` — ${escapeHtml(ev.title)}` : ""}</div>
                <div style="font-size:0.69rem;color:var(--muted);">${ev.page_count ? `${ev.page_count} p.` : `${book.page_count || 192} p. (est.)`}${ev.publication_year ? ` • ${ev.publication_year}` : ""}</div>
              </div>
              <div style="display:flex;gap:4px;flex-shrink:0;">
                <button type="button" class="btn" style="padding:3px 7px;font-size:0.7rem;" onclick="window.quickAddDiscoveredGraphicTome(${book.id}, ${i}, 'À lire')">+ À lire</button>
                <button type="button" class="btn" style="padding:3px 7px;font-size:0.7rem;color:#E879F9;" onclick="window.quickAddDiscoveredGraphicTome(${book.id}, ${i}, 'Wishlist')">💫</button>
              </div>
            </div>
          `).join("")}
        </div>
      ` : ""}
    `;
  } catch {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "🔎 Pages & tomes parus";
    }
    slot.innerHTML = `<div style="font-size:0.74rem;color:#FCA5A5;">Impossible de joindre BnF / Google Books pour le moment.</div>`;
  }
};

window.quickAddDiscoveredGraphicTome = async function (bookId, idx, status = "À lire") {
  const book = state.books.find((b) => b.id === Number(bookId));
  const ev = lastDiscoveredGraphicVols[idx];
  if (!book || !ev) return;
  const issues = Array.isArray(book.magazine_issues) ? [...book.magazine_issues] : [];
  const pCount = ev.page_count && Number(ev.page_count) > 10 ? Number(ev.page_count) : Math.max(1, Number(book.page_count || 192));
  const cleanSub = String(ev.title || "").trim();
  issues.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    number: String(ev.series_volume),
    is_hs: false,
    title: cleanSub && normStr(cleanSub) !== normStr(book.title) ? cleanSub : "",
    page_count: pCount,
    current_page: 0,
    cover_url: ev.cover_url || "",
    status,
    rating: null,
    finished_at: null
  });
  await persistMagIssues(bookId, issues);
};

/** Numéro du tome suivant d'une série (plus grand numéro régulier + 1). */
window.nextGraphicTomeNumber = function (book) {
  const nums = (book.magazine_issues || [])
    .filter((i) => !i.is_hs)
    .map((i) => parseFloat(String(i.number || "").replace(",", ".")))
    .filter((n) => !isNaN(n));
  return nums.length > 0 ? Math.floor(Math.max(...nums)) + 1 : 1;
};

window.addNextGraphicTomeWithStatus = async function (bookId, status) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const num = window.nextGraphicTomeNumber(book);
  const issues = [...(book.magazine_issues || []), {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    number: String(num),
    is_hs: false,
    title: "",
    status,
    page_count: Math.max(1, Number(book.page_count || 192)),
    current_page: 0,
    cover_url: "",
    rating: null,
    finished_at: null
  }];
  await persistMagIssues(bookId, issues);
  toast(`Tome ${num} ajouté.`, "success");
};

/** Ajoute le tome suivant d'une série et le passe « En cours ». */
window.addNextGraphicTome = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const num = window.nextGraphicTomeNumber(book);
  const pages = Math.max(1, Number(book.page_count || 192));
  const issues = [...(book.magazine_issues || []), {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    number: String(num),
    is_hs: false,
    title: "",
    status: "En cours",
    page_count: pages,
    current_page: 0,
    cover_url: "",
    rating: null,
    finished_at: null
  }];
  await persistMagIssues(bookId, issues, book.status !== "En cours" ? { status: "En cours" } : {}, { reopen: false });
  toast(`Tome ${num} ajouté.`, "success");
  renderCurrentTab();
};

window.openMagIssueEditor = function (bookId, issueId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const slot = document.getElementById("mag-issue-editor-slot");
  if (!book || !slot) return;
  const iss = (book.magazine_issues || []).find((i) => String(i.id) === String(issueId));
  if (!iss) return;
  const isGraphic = isGraphicSeriesFormat(book.format);
  const safeId = escapeJsAttr(String(iss.id));
  slot.innerHTML = `
    <div style="background:rgba(99,102,241,0.14);border:1px solid rgba(129,140,248,0.45);border-radius:10px;padding:10px;margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <b style="font-size:0.86rem;">${iss.is_hs ? `⭐ Hors-Série ${escapeHtml(iss.number)}` : (isGraphic ? `🗯️ Tome ${escapeHtml(iss.number)}` : `📰 Numéro #${escapeHtml(iss.number)}`)}</b>
        <button class="btn" style="padding:2px 8px;font-size:0.74rem;" aria-label="Fermer l'éditeur" onclick="document.getElementById('mag-issue-editor-slot').innerHTML=''">✕</button>
      </div>
      <div class="grid-2">
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Statut</label>
          <select id="mag-ed-status">
            ${["À lire", "En cours", "Terminé", "Wishlist"].map((s) => `<option value="${s}" ${iss.status === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div>
          <label style="margin-top:0;font-size:0.72rem;">Note (/5, opt.)</label>
          <input type="number" step="0.25" min="0" max="5" id="mag-ed-rating" value="${iss.rating ?? ""}" placeholder="Ex: 4.5" />
        </div>
      </div>
      ${isGraphic ? `
        <div class="grid-2" style="margin-top:6px;">
          <div>
            <label style="margin-top:0;font-size:0.72rem;">Pages du tome</label>
            <input type="number" min="1" id="mag-ed-pages" value="${Number(iss.page_count || book.page_count || 192)}" />
          </div>
          <div>
            <label style="margin-top:0;font-size:0.72rem;">Date de fin (vide = antérieure)</label>
            <input type="date" id="mag-ed-finished" value="${escapeHtml(iss.finished_at || "")}" />
          </div>
        </div>
      ` : ""}
      <label style="font-size:0.72rem;">${isGraphic ? "Sous-titre du tome" : "Titre / Mois"}</label>
      <input id="mag-ed-title" value="${escapeHtml(iss.title || "")}" placeholder="Optionnel" />
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
        <button class="btn btn-primary" style="padding:7px;font-size:0.8rem;" onclick="window.saveMagIssueEdit(${book.id}, '${safeId}')">💾 Enregistrer</button>
        <button class="btn btn-danger" style="padding:7px;font-size:0.8rem;" onclick="window.deleteMagIssue(${book.id}, '${safeId}')">🗑️ Supprimer</button>
      </div>
    </div>
  `;
};

window.saveMagIssueEdit = async function (bookId, issueId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const isGraphic = isGraphicSeriesFormat(book.format);
  const issues = (book.magazine_issues || []).map((i) => {
    if (String(i.id) !== String(issueId)) return i;
    const status = document.getElementById("mag-ed-status")?.value || i.status;
    const rRaw = document.getElementById("mag-ed-rating")?.value;
    const rating = rRaw !== "" && Number(rRaw) > 0 ? Math.min(5, Number(rRaw)) : null;
    const title = (document.getElementById("mag-ed-title")?.value || "").trim();
    const updated = {
      ...i,
      status,
      rating,
      title
    };
    if (isGraphic) {
      const pEl = document.getElementById("mag-ed-pages");
      const finEl = document.getElementById("mag-ed-finished");
      const pVal = pEl ? Math.max(1, Number(pEl.value || book.page_count || 192)) : Number(i.page_count || book.page_count || 192);
      updated.page_count = pVal;
      if (status === "Terminé") {
        updated.current_page = pVal;
        const explicitFin = finEl ? finEl.value.trim() : "";
        updated.finished_at = explicitFin || (i.status === "Terminé" ? (i.finished_at || null) : localDateKey(new Date()));
      } else {
        updated.finished_at = null;
      }
    } else {
      updated.finished_at = status === "Terminé" ? (i.finished_at || localDateKey(new Date())) : null;
    }
    return updated;
  });
  await persistMagIssues(bookId, issues);
};

window.convertBookToGraphicSeries = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const baseName = (book.series_name || book.title || "").trim();
  const initialNum = book.series_volume ? String(book.series_volume) : "1";
  const normSt = normalizeBookStatus(book.status);
  const tomeStatus = normSt === "Bibliothèque" ? "À lire" : (["Terminé", "En cours", "Wishlist"].includes(normSt) ? normSt : "À lire");
  const pages = Math.max(1, Number(book.page_count || 192));
  const initialIssues = Array.isArray(book.magazine_issues) && book.magazine_issues.length > 0
    ? book.magazine_issues
    : [{
        id: `${Date.now()}-1`,
        number: initialNum,
        is_hs: false,
        title: "",
        page_count: pages,
        current_page: tomeStatus === "Terminé" ? pages : Number(book.current_page || 0),
        cover_url: "",
        status: tomeStatus,
        rating: book.rating_global || null,
        finished_at: tomeStatus === "Terminé" ? (book.finished_at || null) : null
      }];
  const patch = {
    title: baseName,
    series_name: baseName,
    series_volume: null,
    format: "Série Manga / BD / Comics",
    magazine_issues: initialIssues
  };
  Object.assign(book, patch);
  saveLocalCache();
  setSyncStatus(true, "Conversion en série...");
  await apiCall("update_book", { book_id: book.id, data: patch }).catch(() => {});
  await window.syncFromServer();
  window.openBookDetailModal(book.id, "issues");
};

window.deleteMagIssue = async function (bookId, issueId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const issues = (book.magazine_issues || []).filter((i) => String(i.id) !== String(issueId));
  await persistMagIssues(bookId, issues);
};

window.saveBookEdits = async function (bookId) {
  const g = (id) => document.getElementById(id)?.value || "";
  const palMName = g("m-ed-pal-m");
  const palYVal = g("m-ed-pal-y");
  let pal_month = null;
  let pal_year = null;
  if (palYVal && palYVal !== "Aucune") {
    pal_year = Number(palYVal);
    if (palMName && palMName !== "Aucun") {
      const mIdx = FRENCH_MONTHS.indexOf(palMName) + 1;
      if (mIdx > 0) pal_month = `${pal_year}-${String(mIdx).padStart(2, "0")}`;
    }
  } else if (palMName && palMName !== "Aucun") {
    const mIdx = FRENCH_MONTHS.indexOf(palMName) + 1;
    const yNow = new Date().getFullYear();
    if (mIdx > 0) {
      pal_year = yNow;
      pal_month = `${yNow}-${String(mIdx).padStart(2, "0")}`;
    }
  }

  const fmt = g("m-ed-format") || "Broché";
  const isAudioFmt = /audio/i.test(fmt);
  const aTH = Math.max(0, Number(g("m-ed-audio-th") || 0));
  const aTM = Math.max(0, Number(g("m-ed-audio-tm") || 0));
  const aCH = Math.max(0, Number(g("m-ed-audio-ch") || 0));
  const aCM = Math.max(0, Number(g("m-ed-audio-cm") || 0));
  const audioTotalMin = (isAudioFmt && (aTH > 0 || aTM > 0)) ? Math.round(aTH * 60 + aTM) : null;
  const audioCurMin = isAudioFmt ? Math.round(aCH * 60 + aCM) : 0;

  const existingBook = state.books.find((b) => b.id === Number(bookId));
  const newStatus = normalizeBookStatus(g("m-ed-status"));
  const startedVal = g("m-ed-started").trim() || null;
  let finishedVal = g("m-ed-finished").trim() || null;
  // Une date de fin n'est proposée que lorsque le livre PASSE à « Terminé » : modifier la fiche d'un livre déjà terminé
  // (par exemple importé sans date) ne lui en invente pas une.
  if (newStatus === "Terminé" && !finishedVal && (!existingBook || normalizeBookStatus(existingBook.status) !== "Terminé")) {
    finishedVal = window.defaultFinishDate(bookId);
  }

  const data = {
    title: g("m-ed-title").trim(),
    author: g("m-ed-author").trim(),
    series_name: g("m-ed-series").trim() || null,
    series_volume: g("m-ed-vol") !== "" ? Number(g("m-ed-vol")) : null,
    status: newStatus,
    current_page: Number(g("m-ed-page") || 0),
    page_count: Math.max(1, Number(g("m-ed-totpages") || 1)),
    format: fmt,
    audio_duration_minutes: audioTotalMin,
    audio_current_minutes: audioCurMin,
    price: g("m-ed-price") !== "" ? Number(g("m-ed-price")) : null,
    pal_month,
    pal_year,
    started_at: startedVal,
    finished_at: finishedVal,
    author_country: g("m-ed-country").trim(),
    popularity_score: g("m-ed-pop") !== "" ? Number(g("m-ed-pop")) : null,
    // Une note saisie à la main n'a plus ni source ni nombre d'avis
    ...(g("m-ed-pop") !== (document.getElementById("m-ed-pop")?.dataset.initial ?? "") ? { popularity_count: null, popularity_source: null } : {}),
    genres: Array.isArray(state.editModalGenres) ? state.editModalGenres : [],
    tags: g("m-ed-tags").split(",").map((s) => s.trim()).filter(Boolean),
    fantasy_subgenre: Array.isArray(state.editModalSubgenres) ? state.editModalSubgenres : [],
    cover_url: g("m-ed-cover").trim() || null,
    summary: document.getElementById("m-ed-summary")
      ? (g("m-ed-summary").trim() || null)
      : (existingBook && existingBook.summary ? existingBook.summary : null),
    loaned_to: (document.getElementById("m-ed-loaned-to")?.value || "").trim() || null,
    loaned_at: (() => {
      const who = (document.getElementById("m-ed-loaned-to")?.value || "").trim();
      const dt = (document.getElementById("m-ed-loaned-at")?.value || "").trim();
      if (!who) return null;
      return dt || localDateKey(new Date());
    })()
  };

  setSyncStatus(true, "Enregistrement...");
  await apiCall("update_book", { book_id: bookId, data });
  await window.syncFromServer();
  if (state.bookModalId === Number(bookId)) {
    window.openBookDetailModal(bookId, "info");
  }
};

window.returnLoanedBook = async function (bookId) {
  window.closeModal();
  await apiCall("update_book", { book_id: bookId, data: { loaned_to: null, loaned_at: null } });
  await window.syncFromServer();
};

window.startBookReread = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  if (!(await confirmDialog("Ta lecture précédente (date et note) sera archivée sans être écrasée.", { title: `Relire « ${book.title} » ?`, confirmLabel: "Démarrer la relecture" }))) {
    return;
  }
  const hist = Array.isArray(book.read_history) ? [...book.read_history] : [];
  hist.push({
    read_num: hist.length + 1,
    started_at: book.started_at || null,
    finished_at: book.finished_at || null,
    rating_global: book.rating_global || null,
    review: book.final_review || null
  });
  const today = localDateKey(new Date());
  window.closeModal();
  await apiCall("update_book", {
    book_id: bookId,
    data: {
      read_history: hist,
      status: "En cours",
      current_page: 0,
      audio_current_minutes: 0,
      started_at: today,
      finished_at: null
    }
  });
  state.selectedBookId = Number(bookId);
  await window.syncFromServer();
  window.switchTab("reading");
};

window.toggleModalFollowAuthor = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book || !book.author) return;
  const next = !window.isAuthorFollowed(book.author);
  await window.setAuthorFollowed(book.author, next);
  const btn = document.getElementById("modal-follow-author-btn");
  if (btn) {
    btn.textContent = next ? "🔔 Suivi ✓" : "🔔 Suivre l'auteur";
    btn.style.color = next ? "#34D399" : "var(--primary-light)";
    btn.style.borderColor = next ? "rgba(52,211,153,0.5)" : "rgba(129,140,248,0.45)";
    btn.style.background = next ? "rgba(16,185,129,0.16)" : "rgba(99,102,241,0.14)";
  }
  if (state.activeTab === "library" && state.libViewMode === "releases") {
    renderLibraryResultsOnly();
  }
};

window.saveBookRatings = async function (bookId) {
  const ratings = readRatingSliders("ed");
  const final_review = document.getElementById("ed-final-review").value.trim() || null;
  window.closeModal();
  await apiCall("update_book", {
    book_id: bookId,
    data: {
      ...ratings,
      final_review
    }
  });
  await window.syncFromServer();
};

/** Rafraîchit l'onglet Notes seulement si la fiche de CE livre est encore ouverte (sinon on ne la rouvre pas). */
function refreshNotesTabIfOpen(bookId) {
  const dlg = document.getElementById("app-modal");
  if (dlg && dlg.open && state.bookModalId === Number(bookId)) window.openBookDetailModal(bookId, "notes");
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
  refreshNotesTabIfOpen(bookId);
  await window.syncFromServer();
  refreshNotesTabIfOpen(bookId);
};

window.removeBook = async function (bookId) {
  const b = state.books.find((x) => x.id === Number(bookId));
  const label = b && b.title ? `« ${b.title} »` : "cette entrée";
  if (!(await confirmDialog("Ses sessions de lecture et ses notes seront aussi supprimées. Cette action est définitive.", { title: `Supprimer ${label} ?`, confirmLabel: "Supprimer", danger: true }))) return;
  window.closeModal();
  await apiCall("delete_book", { book_id: bookId });
  await window.syncFromServer();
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
      <button class="btn btn-icon" onclick="window.closeEditAndReturn(${Number(s.book_id)}, 'book')" aria-label="Fermer">${icon("x")}</button>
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
  window.closeEditAndReturn(bookId, "book");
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
  window.openBookDetailModal(bookId, "notes");
};
