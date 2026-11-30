/**
 * StaTome — Vue 1 : Lecture active (Mode Zen, Chronomètre Focus/Détente, Suivi Pages / Audio / %)
 */

// ==========================================
// 1. VUE LECTURE (MODE ZEN + FOCUS/DÉTENTE)
// ==========================================
function getTimerSeconds() {
  let sec = Number(state.timer.accumulatedSec || 0);
  if (state.timer.isRunning && state.timer.startTimeMs) {
    sec += Math.max(0, (Date.now() - state.timer.startTimeMs) / 1000);
  }
  return Math.floor(sec);
}

function formatHMS(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function renderReadingView() {
  const el = document.getElementById("view-reading");
  const currentBooks = state.books.filter((b) => b.status === "En cours");

  if (currentBooks.length === 0) {
    el.innerHTML = `
      ${renderStreakGoalsBannerHtml()}
      <div class="card" style="text-align:center; padding:32px 18px;">
        <div style="font-size:2.8rem;">📖</div>
        <h3 style="margin:10px 0 6px;">Aucune lecture en cours</h3>
        <p style="color:var(--muted); font-size:0.9rem; margin-bottom:18px;">
          Choisissez un livre dans votre bibliothèque pour démarrer une session.
        </p>
        <button class="btn btn-primary" onclick="window.switchTab('library')">📚 Ouvrir ma bibliothèque</button>
      </div>
    `;
    return;
  }

  if (!state.selectedBookId || !currentBooks.some((b) => b.id === Number(state.selectedBookId))) {
    state.selectedBookId = state.timer.bookId && currentBooks.some((b) => b.id === Number(state.timer.bookId))
      ? Number(state.timer.bookId)
      : currentBooks[0].id;
  }

  const book = currentBooks.find((b) => b.id === Number(state.selectedBookId)) || currentBooks[0];
  const isGraphicSeries = isGraphicSeriesFormat(book.format);
  const activeGraphicTome = isGraphicSeries ? getActiveGraphicTome(book) : null;
  const curP = activeGraphicTome ? Number(activeGraphicTome.current_page || 0) : Number(book.current_page || 0);
  const totP = activeGraphicTome
    ? Math.max(Number(activeGraphicTome.page_count || book.page_count || 192), 1)
    : Math.max(Number(book.page_count || 1), 1);
  const isAudio = isAudioFormat(book.format);
  const isEbook = isEbookFormat(book.format);
  const isGraphicBook = isGraphicOrMangaBook(book);
  const audioTotal = Number(book.audio_duration_minutes || 0);
  const audioCur = Number(book.audio_current_minutes || 0);
  const useAudioTracking = isAudio && audioTotal > 0;

  const pct = useAudioTracking
    ? Math.min(100, Math.round((audioCur / audioTotal) * 1000) / 10)
    : Math.min(100, Math.round((curP / totP) * 1000) / 10);
  const pagesLeft = Math.max(0, totP - curP);
  const audioMinsLeft = Math.max(0, audioTotal - audioCur);

  const { refFocusSpeed, globalChillSpeed } = computeSpeeds(book.id);
  const hoursLeftFocus = refFocusSpeed > 0 ? pagesLeft / refFocusSpeed : 0;
  const estFocusStr = formatHoursMinutes(hoursLeftFocus);
  const chillEstPart = globalChillSpeed > 0
    ? ` • 🛋️ <b>${formatHoursMinutes(pagesLeft / globalChillSpeed)}</b> (${Math.round(globalChillSpeed)} p/h)`
    : "";

  let targetDateHtml = `
    <div style="margin-top:7px;">
      <button class="btn" style="padding:4px 9px;font-size:0.73rem;color:var(--primary-light);border-style:dashed;" onclick="window.openTargetDateModal(${book.id})">
        🎯 Fixer une date cible (club de lecture / défi)
      </button>
    </div>
  `;
  const hasRemaining = useAudioTracking ? audioMinsLeft > 0 : pagesLeft > 0;
  if (book.target_finish_date && hasRemaining) {
    const todayMid = new Date();
    todayMid.setHours(0, 0, 0, 0);
    const [ty, tm, td] = book.target_finish_date.split("-").map(Number);
    const targetDt = new Date(ty, tm - 1, td);
    const daysLeft = Math.max(1, Math.ceil((targetDt - todayMid) / 86400000) + 1);
    const dateFr = `${td} ${FRENCH_MONTHS[tm - 1].slice(0, 4)}.`;
    const isOverdue = targetDt < todayMid;
    const paceStr = useAudioTracking
      ? `<b>${Math.ceil(audioMinsLeft / daysLeft)} min/jour</b> d'écoute`
      : `<b>${Math.ceil(pagesLeft / daysLeft)} p./jour</b> (~${Math.max(1, Math.round((Math.ceil(pagesLeft / daysLeft) / refFocusSpeed) * 60))} min/j)`;
    targetDateHtml = `
      <div onclick="window.openTargetDateModal(${book.id})" style="cursor:pointer;margin-top:8px;padding:6px 9px;border-radius:8px;background:${isOverdue ? "rgba(239,68,68,0.14)" : "rgba(99,102,241,0.14)"};border:1px solid ${isOverdue ? "rgba(239,68,68,0.4)" : "rgba(99,102,241,0.38)"};font-size:0.75rem;color:${isOverdue ? "#fca5a5" : "#c7d2fe"};display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <span>${isOverdue ? "⚠️ Date cible dépassée" : `🎯 Finir avant le <b>${dateFr}</b> (${daysLeft} j.) : ${paceStr}`}</span>
        <span>✏️</span>
      </div>
    `;
  }

  const selectorHtml = currentBooks.length > 1
    ? `<select style="margin-bottom:12px;" onchange="window.selectActiveBook(this.value)">
        ${currentBooks.map((b) => `<option value="${b.id}" ${b.id === book.id ? "selected" : ""}>📖 ${escapeHtml(b.title)} — ${escapeHtml(b.author)}</option>`).join("")}
       </select>`
    : "";

  const coverHtml = book.cover_url
    ? `<img class="book-cover" src="${escapeHtml(book.cover_url)}" alt="Couverture" />`
    : `<div class="book-cover">📖</div>`;

  const seriesHtml = book.series_name
    ? `<div class="book-series">${escapeHtml(book.series_name)}${book.series_volume ? ` • Tome ${book.series_volume}` : ""}</div>`
    : "";
  const rereadBadgeHtml = Array.isArray(book.read_history) && book.read_history.length > 0
    ? `<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:0.7rem;font-weight:700;background:rgba(56,189,248,0.16);color:#38BDF8;border:1px solid rgba(56,189,248,0.4);">🔁 Relecture #${book.read_history.length + 1}</span></div>`
    : "";
  const activeMagIssues = isMagazineFormat(book.format)
    ? (book.magazine_issues || []).filter((iss) => iss.status === "En cours")
    : [];
  const magIssueBadgeHtml = activeMagIssues.length > 0
    ? `<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:0.7rem;font-weight:700;background:rgba(245,158,11,0.16);color:#FBBF24;border:1px solid rgba(245,158,11,0.4);">📰 En cours : ${activeMagIssues.map((i) => (i.is_hs ? `HS ${i.number}` : `n° ${i.number}`)).join(", ")}</span></div>`
    : "";

  let graphicTomeBannerHtml = "";
  if (isGraphicSeries && activeGraphicTome) {
    const tLbl = activeGraphicTome.is_hs ? `HS ${activeGraphicTome.number}` : `Tome ${activeGraphicTome.number}`;
    const otherTodo = (book.magazine_issues || [])
      .filter((i) => i.id !== activeGraphicTome.id && i.status === "À lire")
      .sort((a, b) => parseFloat(String(a.number || "9999")) - parseFloat(String(b.number || "9999")));
    const nextTome = otherTodo[0] || null;
    const nextLbl = nextTome ? ` → ${nextTome.is_hs ? `HS ${nextTome.number}` : `T.${nextTome.number}`}` : "";
    graphicTomeBannerHtml = `
      <div style="margin-top:5px;display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
        <span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:0.7rem;font-weight:700;background:rgba(232,121,249,0.16);color:#E879F9;border:1px solid rgba(232,121,249,0.45);">
          🗯️ ${escapeHtml(tLbl)}${activeGraphicTome.title ? ` : ${escapeHtml(activeGraphicTome.title)}` : ""} (${totP} p.)
        </span>
        <button type="button" class="btn btn-success" style="padding:3px 9px;font-size:0.71rem;" onclick="window.finishActiveGraphicTome(${book.id})">
          ✅ ${escapeHtml(tLbl)} terminé${escapeHtml(nextLbl)}
        </button>
      </div>
    `;
  }

  // Rappel discret des notes/personnages des tomes précédents (uniquement si tome > 1 et notes existantes)
  let prevSagaNotesHtml = "";
  if (book.series_name && Number(book.series_volume || 0) > 1) {
    const prevBookIds = new Set(
      state.books
        .filter(
          (b) =>
            b.series_name &&
            b.series_name.toLowerCase() === book.series_name.toLowerCase() &&
            Number(b.series_volume || 0) > 0 &&
            Number(b.series_volume) < Number(book.series_volume)
        )
        .map((b) => b.id)
    );
    const prevNotesCount = state.notes.filter((n) => prevBookIds.has(Number(n.book_id))).length;
    if (prevNotesCount > 0) {
      prevSagaNotesHtml = `
        <div style="margin-top:6px;">
          <button class="btn" style="padding:4px 9px;font-size:0.73rem;color:#E879F9;border-color:rgba(232,121,249,0.4);" onclick="window.openSagaNotesModal('${escapeHtml(book.series_name).replace(/'/g, "\\'")}', ${Number(book.series_volume)})">
            🧠 Relire mes notes des tomes précédents (${prevNotesCount})
          </button>
        </div>
      `;
    }
  }

  const isFoc = state.timer.isFocused !== false;
  const curSec = getTimerSeconds();
  const isRunning = state.timer.isRunning;
  const timerColor = isRunning ? "#34D399" : (curSec > 0 ? "#F59E0B" : "#F8FAFC");
  const statusText = isRunning
    ? (isFoc ? "🟢 En direct • 🎯 Mode Focus" : "🟢 En direct • 🛋️ Mode Détente")
    : (curSec > 0 ? "🟡 En pause — Prêt à reprendre ou enregistrer" : "⚪ Prêt à démarrer");

  let validationHtml = "";
  if (!isRunning && curSec > 0) {
    const showPctToggle = useAudioTracking || isEbook || isAudio;
    const isPctMode = showPctToggle && state.valInputMode === "pct";
    const sugAudioMin = useAudioTracking ? Math.min(audioTotal, Math.round(audioCur + curSec / 60)) : 0;
    const sugPage = Math.min(totP, curP + Math.max(1, Math.round((curSec / 3600) * refFocusSpeed)));
    const sugPct = useAudioTracking
      ? Math.min(100, Math.round((sugAudioMin / audioTotal) * 100))
      : Math.min(100, Math.round((sugPage / totP) * 100));

    let inputBlockHtml = "";
    if (isPctMode) {
      const previewTxt = useAudioTracking
        ? `= ${formatAudioHM(Math.round((sugPct / 100) * audioTotal))} / ${formatAudioHM(audioTotal)}`
        : `= p. ${Math.round((sugPct / 100) * totP)} / ${totP}`;
      inputBlockHtml = `
        <label>Progression atteinte (%) :</label>
        <div style="display:flex;align-items:center;gap:10px;">
          <input type="number" id="val-new-pct" min="0" max="100" value="${sugPct}" oninput="window.updateValPctPreview(${book.id})" style="max-width:120px;" />
          <span id="val-pct-preview" style="font-size:0.84rem;color:var(--primary-light);font-weight:700;">${previewTxt}</span>
        </div>
      `;
    } else if (useAudioTracking) {
      inputBlockHtml = `
        <label>Position atteinte dans le livre audio :</label>
        <div class="grid-2">
          <div>
            <label style="font-size:0.74rem;">Heures</label>
            <input type="number" id="val-audio-h" min="0" value="${Math.floor(sugAudioMin / 60)}" />
          </div>
          <div>
            <label style="font-size:0.74rem;">Minutes</label>
            <input type="number" id="val-audio-m" min="0" max="59" value="${sugAudioMin % 60}" />
          </div>
        </div>
      `;
    } else {
      inputBlockHtml = `
        <label>Nouvelle page atteinte :</label>
        <input type="number" id="val-new-page" min="${curP}" max="${totP}" value="${sugPage}" />
      `;
    }

    const startBadge = useAudioTracking
      ? `Départ : <b>${formatAudioHM(audioCur)}</b>`
      : `Départ : <b>p. ${curP}</b>`;

    const endBtnLabel = isPctMode
      ? "🏁 Fin du livre (100%)"
      : (useAudioTracking ? `🏁 Fin du livre (${formatAudioHM(audioTotal)})` : `🏁 Fin du livre (p. ${totP})`);

    validationHtml = `
      <div class="card" style="border-color: var(--primary);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <div style="font-weight:700; font-size:0.98rem;">📝 Enregistrer votre session</div>
          ${showPctToggle ? `
            <div style="display:flex;gap:4px;">
              <button class="pill ${!isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.setValInputMode('default')">${useAudioTracking ? "🎧 h / min" : "📖 Pages"}</button>
              <button class="pill ${isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.setValInputMode('pct')">📊 %</button>
            </div>
          ` : ""}
        </div>
        <div style="font-size:0.83rem; color:var(--muted); margin-bottom:10px;">
          Durée : <b style="color:var(--text);">${formatHMS(curSec)}</b> (${Math.max(0.1, Math.round((curSec / 60) * 10) / 10)} min) •
          ${isAudio ? "<b>🎧 Audio</b>" : `Mode : <b>${isFoc ? "🎯 Focus" : "🛋️ Détente"}</b>`} • ${startBadge}
        </div>
        ${inputBlockHtml}
        <div style="margin-top:8px;">
          <button type="button" class="btn" style="padding:5px 10px;font-size:0.76rem;color:#34D399;border-color:rgba(52,211,153,0.45);" onclick="window.fillEndOfBookInput('timer', ${book.id})">
            ${endBtnLabel}
          </button>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:12px;">
          <button class="btn btn-success" onclick="window.confirmTimerSession(${book.id}, ${curP})">✅ Enregistrer</button>
          <button class="btn btn-danger" onclick="window.resetTimer()">🗑️ Effacer (00:00)</button>
        </div>
      </div>
    `;
  }

  const bookSessions = state.sessions.filter((s) => Number(s.book_id) === book.id);
  const bookNotes = state.notes.filter((n) => Number(n.book_id) === book.id);

  const progressRowLeft = useAudioTracking
    ? `<span>🎧 <b>${formatAudioHM(audioCur)}</b> / ${formatAudioHM(audioTotal)}</span>`
    : `<span>${isEbook ? "📱 " : (isAudio ? "🎧 " : "")}<b>${curP}</b> / ${totP} p.</span>`;

  const timeEstHtml = useAudioTracking
    ? `⏳ <b>${formatAudioHM(audioMinsLeft)}</b> d'écoute restantes`
    : (isAudio
      ? `🎧 Livre audio • Ajoutez la durée totale dans <b>⚙️ Fiche</b> pour le suivi en heures`
      : `⏳ <b>${pagesLeft} p.</b> restantes • 🎯 <b>${estFocusStr}</b> (${Math.round(refFocusSpeed)} p/h)${chillEstPart}`);

  el.innerHTML = `
    ${renderStreakGoalsBannerHtml()}
    ${selectorHtml}
    <div class="card">
      <div class="book-hero">
        ${coverHtml}
        <div class="book-meta">
          <div class="book-title">${escapeHtml(book.title)}</div>
          <div class="book-author">${escapeHtml(book.author)}</div>
          ${seriesHtml}
          ${rereadBadgeHtml}
          ${magIssueBadgeHtml}
          ${graphicTomeBannerHtml}
          <div class="progress-row">
            ${progressRowLeft}
            <span style="color:var(--primary-light); font-weight:700;">${pct}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
          <div class="time-est">
            ${timeEstHtml}
          </div>
          ${targetDateHtml}
          ${prevSagaNotesHtml}
        </div>
      </div>
    </div>

    ${!isAudio ? `
      <div class="mode-toggle">
        <button class="mode-btn ${isFoc ? "active-focus" : ""}" onclick="window.setTimerMode(true)">
          🎯 Lecture Focus
        </button>
        <button class="mode-btn ${!isFoc ? "active-chill" : ""}" onclick="window.setTimerMode(false)">
          🛋️ Lecture Détente
        </button>
      </div>
      <div class="mode-hint">
        ${isGraphicBook
          ? "🗯️ Manga / BD / Comics : vos pages et votre temps comptent dans vos objectifs et stats sans fausser votre vitesse roman (p/h)."
          : (isFoc
            ? "🎯 Lecture concentrée : compte dans votre vitesse de référence (pages/h)"
            : "🛋️ Transports, TV, interruptions : compte vos pages sans fausser votre vitesse Focus")}
      </div>
    ` : `
      <div class="mode-hint" style="margin-bottom:10px;">
        🎧 Écoute audio : votre temps compte dans vos objectifs et votre calendrier sans fausser votre vitesse de lecture (pages/h).
      </div>
    `}

    <div class="card timer-card">
      <div class="timer-digits" id="live-timer-digits" style="color:${timerColor}">${formatHMS(curSec)}</div>
      <div class="timer-status">${statusText}</div>
      <div class="timer-controls">
        ${!isRunning
          ? `<button class="btn btn-primary" onclick="window.startTimer(${book.id})">▶️ ${curSec > 0 ? "Reprendre" : "Démarrer"}</button>`
          : `<button class="btn btn-warning" onclick="window.pauseTimer(${book.id})">⏸️ Pause</button>`
        }
        <button class="btn" onclick="window.stopTimer(${book.id})" ${(!isRunning && curSec <= 0) ? "disabled" : ""}>⏹️ Terminer</button>
      </div>
    </div>

    ${validationHtml}

    <div class="zen-actions">
      <button class="zen-btn" onclick="window.openQuickNoteModal(${book.id})">
        <span class="icon">✍️</span>
        <span>Note</span>
      </button>
      <button class="zen-btn" onclick="window.openManualSessionModal(${book.id})">
        <span class="icon">➕</span>
        <span>Manuel</span>
      </button>
      <button class="zen-btn" onclick="window.openFinishBookModal(${book.id})">
        <span class="icon">🏁</span>
        <span>Terminé</span>
      </button>
      <button class="zen-btn" onclick="window.openBookDetailModal(${book.id}, '${isGraphicSeries || isMagazineFormat(book.format) ? "issues" : "info"}')">
        <span class="icon">${isGraphicSeries ? "📚" : "⚙️"}</span>
        <span>${isGraphicSeries ? `Tomes (${(book.magazine_issues || []).length})` : `Fiche (${bookSessions.length + bookNotes.length})`}</span>
      </button>
    </div>
  `;
}

window.selectActiveBook = function (id) {
  state.selectedBookId = Number(id);
  renderReadingView();
};

window.setTimerMode = function (isFocused) {
  state.timer.isFocused = Boolean(isFocused);
  saveLocalTimer();
  renderReadingView();
  if (state.timer.isRunning || state.timer.accumulatedSec > 0) {
    apiCall("save_timer", {
      book_id: state.timer.bookId || state.selectedBookId,
      is_running: state.timer.isRunning,
      start_time: state.timer.startTimeMs ? state.timer.startTimeMs / 1000 : null,
      accumulated_seconds: state.timer.accumulatedSec,
      is_focused: state.timer.isFocused
    }).catch(() => {});
  }
};

window.startTimer = function (bookId) {
  state.timer.bookId = Number(bookId);
  state.timer.isRunning = true;
  state.timer.startTimeMs = Date.now();
  saveLocalTimer();
  renderReadingView();
  apiCall("save_timer", {
    book_id: bookId,
    is_running: true,
    start_time: state.timer.startTimeMs / 1000,
    accumulated_seconds: state.timer.accumulatedSec,
    is_focused: state.timer.isFocused
  }).catch(() => {});
};

window.pauseTimer = function (bookId) {
  if (state.timer.isRunning && state.timer.startTimeMs) {
    const elapsed = Math.max(1, (Date.now() - state.timer.startTimeMs) / 1000);
    state.timer.accumulatedSec = Number(state.timer.accumulatedSec || 0) + elapsed;
  }
  state.timer.isRunning = false;
  state.timer.startTimeMs = null;
  saveLocalTimer();
  renderReadingView();
  apiCall("save_timer", {
    book_id: bookId,
    is_running: false,
    start_time: null,
    accumulated_seconds: state.timer.accumulatedSec,
    is_focused: state.timer.isFocused
  }).catch(() => {});
};

window.stopTimer = function (bookId) {
  window.pauseTimer(bookId);
};

window.resetTimer = function () {
  state.timer = {
    bookId: null,
    isRunning: false,
    startTimeMs: null,
    accumulatedSec: 0,
    isFocused: state.timer.isFocused
  };
  saveLocalTimer();
  renderReadingView();
  apiCall("clear_timer", {}).catch(() => {});
};

window.fillEndOfBookInput = function (context, bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const activeTome = isGraphicSeriesFormat(book.format) ? getActiveGraphicTome(book) : null;
  const totP = activeTome
    ? Math.max(1, Number(activeTome.page_count || book.page_count || 192))
    : Math.max(1, Number(book.page_count || 1));
  const audioTotal = Number(book.audio_duration_minutes || 0);
  if (context === "timer") {
    const pctEl = document.getElementById("val-new-pct");
    const ahEl = document.getElementById("val-audio-h");
    const amEl = document.getElementById("val-audio-m");
    const pageEl = document.getElementById("val-new-page");
    if (pctEl) {
      pctEl.value = 100;
      window.updateValPctPreview(bookId);
    } else if (ahEl && amEl && audioTotal > 0) {
      ahEl.value = Math.floor(audioTotal / 60);
      amEl.value = audioTotal % 60;
    } else if (pageEl) {
      pageEl.value = totP;
    }
  } else {
    const pctEl = document.getElementById("m-sess-end-pct");
    const ahEl = document.getElementById("m-sess-audio-h");
    const amEl = document.getElementById("m-sess-audio-m");
    const pageEl = document.getElementById("m-sess-end");
    if (pctEl) {
      pctEl.value = 100;
    } else if (ahEl && amEl && audioTotal > 0) {
      ahEl.value = Math.floor(audioTotal / 60);
      amEl.value = audioTotal % 60;
    } else if (pageEl) {
      pageEl.value = totP;
    }
  }
};

window.setValInputMode = function (mode) {
  state.valInputMode = mode === "pct" ? "pct" : "default";
  renderReadingView();
};

window.updateValPctPreview = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const inp = document.getElementById("val-new-pct");
  const prev = document.getElementById("val-pct-preview");
  if (!book || !inp || !prev) return;
  const pct = Math.max(0, Math.min(100, Number(inp.value || 0)));
  const audioTotal = Number(book.audio_duration_minutes || 0);
  if (isAudioFormat(book.format) && audioTotal > 0) {
    prev.textContent = `= ${formatAudioHM(Math.round((pct / 100) * audioTotal))} / ${formatAudioHM(audioTotal)}`;
  } else {
    const totP = Math.max(1, Number(book.page_count || 1));
    prev.textContent = `= p. ${Math.round((pct / 100) * totP)} / ${totP}`;
  }
};

window.finishActiveGraphicTome = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book || !isGraphicSeriesFormat(book.format)) return;
  const active = getActiveGraphicTome(book);
  if (!active) {
    window.openBookDetailModal(book.id, "issues");
    return;
  }
  const todayIso = localDateKey(new Date());
  const issues = (book.magazine_issues || []).map((i) => ({ ...i }));
  const target = issues.find((i) => String(i.id) === String(active.id));
  if (target) {
    target.status = "Terminé";
    target.finished_at = todayIso;
    target.current_page = Number(target.page_count || book.page_count || 192);
  }
  const nextCandidates = issues
    .filter((i) => i.status === "À lire")
    .sort((a, b) => parseFloat(String(a.number || "9999")) - parseFloat(String(b.number || "9999")));
  const nextTome = nextCandidates[0] || null;
  const patch = { magazine_issues: issues };
  if (nextTome) {
    nextTome.status = "En cours";
    nextTome.current_page = 0;
    patch.status = "En cours";
    patch.current_page = 0;
    if (Number(nextTome.page_count || 0) > 0) patch.page_count = Number(nextTome.page_count);
    book.current_page = 0;
  } else {
    patch.current_page = Number(book.page_count || 192);
  }
  book.magazine_issues = issues;
  saveLocalCache();
  renderReadingView();
  setSyncStatus(true, "Mise à jour du tome...");
  try {
    await apiCall("update_book", { book_id: book.id, data: patch });
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Erreur");
    alert("Erreur lors de la sauvegarde : " + e.message);
  }
};

window.confirmTimerSession = async function (bookId, startPage) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const activeTome = book && isGraphicSeriesFormat(book.format) ? getActiveGraphicTome(book) : null;
  const totP = activeTome
    ? Math.max(1, Number(activeTome.page_count || book.page_count || 192))
    : Math.max(1, Number((book && book.page_count) || 1));
  const audioTotal = Number((book && book.audio_duration_minutes) || 0);
  const useAudioTracking = Boolean(book && isAudioFormat(book.format) && audioTotal > 0);

  let endPage = startPage;
  let audioEndMinutes = null;

  const pctInput = document.getElementById("val-new-pct");
  const audioHInput = document.getElementById("val-audio-h");
  const audioMInput = document.getElementById("val-audio-m");
  const pageInput = document.getElementById("val-new-page");

  if (pctInput) {
    const pctVal = Math.max(0, Math.min(100, Number(pctInput.value || 0)));
    if (useAudioTracking) {
      audioEndMinutes = Math.min(audioTotal, Math.round((pctVal / 100) * audioTotal));
      endPage = Math.min(totP, Math.max(startPage, Math.round((pctVal / 100) * totP)));
    } else {
      endPage = Math.min(totP, Math.max(startPage, Math.round((pctVal / 100) * totP)));
    }
  } else if (useAudioTracking && audioHInput && audioMInput) {
    const h = Math.max(0, Number(audioHInput.value || 0));
    const m = Math.max(0, Number(audioMInput.value || 0));
    audioEndMinutes = Math.min(audioTotal, Math.round(h * 60 + m));
    endPage = Math.min(totP, Math.max(startPage, Math.round((audioEndMinutes / audioTotal) * totP)));
  } else {
    endPage = Number(pageInput ? pageInput.value : startPage);
  }

  const totalSec = getTimerSeconds();
  const durationMin = Math.max(0.5, Math.round((totalSec / 60) * 100) / 100);
  const isFocused = book && isAudioFormat(book.format) ? false : (state.timer.isFocused !== false);

  if (book) {
    if (activeTome) {
      activeTome.current_page = endPage;
      book.current_page = endPage;
    } else if (endPage > book.current_page) {
      book.current_page = endPage;
    }
    if (audioEndMinutes !== null && audioEndMinutes > Number(book.audio_current_minutes || 0)) {
      book.audio_current_minutes = audioEndMinutes;
    }
  }
  const pagesRead = Math.max(0, endPage - startPage);
  state.sessions.unshift({
    id: Date.now(),
    book_id: bookId,
    book_title: book ? book.title : "",
    book_cover: book ? book.cover_url : "",
    start_time: new Date().toISOString(),
    duration_minutes: Math.round(durationMin * 10) / 10,
    start_page: startPage,
    end_page: endPage,
    pages_read: pagesRead,
    pages_per_hour: Math.round((pagesRead / durationMin) * 600) / 10,
    is_focused: isFocused
  });

  state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, isFocused: state.timer.isFocused };
  saveLocalTimer();
  saveLocalCache();
  renderReadingView();

  try {
    setSyncStatus(true, "Enregistrement...");
    await apiCall("add_session", {
      book_id: bookId,
      start_page: startPage,
      end_page: endPage,
      duration_minutes: durationMin,
      is_focused: isFocused,
      audio_end_minutes: audioEndMinutes
    });
    if (activeTome && book) {
      if (endPage >= totP) {
        await window.finishActiveGraphicTome(bookId);
        return;
      }
      await apiCall("update_book", { book_id: bookId, data: { magazine_issues: book.magazine_issues } }).catch(() => {});
    }
    await window.syncFromServer();
    const reachedEnd = useAudioTracking ? (audioEndMinutes !== null && audioEndMinutes >= audioTotal) : (endPage >= totP);
    if (reachedEnd && book && book.status === "En cours" && !isGraphicSeriesFormat(book.format)) {
      window.openFinishBookModal(bookId);
    }
  } catch (err) {
    setSyncStatus(false, "Erreur sync");
    alert("Erreur lors de la sauvegarde : " + err.message);
  }
};

setInterval(() => {
  if (state.timer.isRunning && state.activeTab === "reading") {
    const el = document.getElementById("live-timer-digits");
    if (el) el.textContent = formatHMS(getTimerSeconds());
  }
}, 1000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.activeTab === "reading") {
    const el = document.getElementById("live-timer-digits");
    if (el) el.textContent = formatHMS(getTimerSeconds());
  }
});

