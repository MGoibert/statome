/**
 * StaTome — Vue 1 : Lecture active (Marque-page sans chrono ou Chrono, lecture fragmentée, Suivi Pages / Audio / %)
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
    const isNewReader = state.books.length === 0;
    const toRead = state.books.filter((b) => b.status === "Bibliothèque").slice(0, 3);
    el.innerHTML = `
      ${isNewReader ? "" : renderStreakGoalsBannerHtml()}
      <div class="card empty-state">
        <div class="empty-state-icon">${icon("book-open", { size: 30 })}</div>
        ${isNewReader ? `
          <h3>Bienvenue sur StaTome</h3>
          <p>Commence par ajouter tes livres : scanne un code-barres, cherche un titre, ou importe ta bibliothèque Goodreads, StoryGraph ou Babelio.</p>
          <div class="empty-state-actions">
            <button class="btn btn-primary" onclick="window.switchTab('add');window.setAddMode('camera')">${icon("scan")} Scanner un livre</button>
            <button class="btn" onclick="window.switchTab('add');window.setAddMode('search')">${icon("search")} Chercher un titre</button>
            <button class="btn" onclick="window.openCsvImportModal()">${icon("upload")} Importer un fichier CSV</button>
          </div>
        ` : `
          <h3>Aucune lecture en cours</h3>
          <p>Choisis ta prochaine lecture pour suivre ton avancée.</p>
          ${toRead.length > 0 ? `
            <div class="empty-state-actions">
              ${toRead.map((b) => `<button class="btn" onclick="window.startPickedBook(${b.id})">${icon("play")} ${escapeHtml(b.title)}</button>`).join("")}
              <button class="btn btn-primary" onclick="window.openPalPickerModal()">${icon("dice")} Laisser le hasard choisir</button>
            </div>
          ` : `
            <div class="empty-state-actions">
              <button class="btn btn-primary" onclick="window.switchTab('library')">${icon("library")} Ouvrir ma bibliothèque</button>
            </div>
          `}
        `}
      </div>
    `;
    window.decorateReadingView(el);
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

  const { refSpeed, refSource, globalChillSpeed } = computeSpeeds(book.id);
  const estStr = formatHoursMinutes(pagesLeft / refSpeed).replace(/^~/, ""); // « environ » est déjà écrit
  const speedHint = refSource === "default"
    ? "Estimation moyenne : tes sessions chronométrées donneront la tienne"
    : (refSource === "chill"
      ? "Calculé sur tes lectures fragmentées"
      : (globalChillSpeed > 0 ? `En lecture fragmentée : ${formatHoursMinutes(pagesLeft / globalChillSpeed)} (${Math.round(globalChillSpeed)} p/h)` : ""));
  const speedLabel = refSource === "default" ? "à un rythme moyen" : "à ton rythme";
  // Sans aucune session chronométrée, pas de temps estimé : seulement les pages restantes
  const timedHistory = hasTimedHistory();

  let targetDateHtml = `
    <div style="margin-top:7px;">
      <button class="btn link-btn" onclick="window.openTargetDateModal(${book.id})">
        ${icon("calendar", { size: 15 })} Fixer une date cible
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
      : `<b>${Math.ceil(pagesLeft / daysLeft)} p./jour</b>${timedHistory ? ` (~${Math.max(1, Math.round((Math.ceil(pagesLeft / daysLeft) / refSpeed) * 60))} min/j)` : ""}`;
    targetDateHtml = `
      <div onclick="window.openTargetDateModal(${book.id})" style="cursor:pointer;margin-top:8px;padding:6px 9px;border-radius:8px;background:${isOverdue ? "rgba(239,68,68,0.14)" : "rgba(99,102,241,0.14)"};border:1px solid ${isOverdue ? "rgba(239,68,68,0.4)" : "rgba(99,102,241,0.38)"};font-size:0.75rem;color:${isOverdue ? "#fca5a5" : "#c7d2fe"};display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <span>${isOverdue ? "Date cible dépassée" : `Finir avant le <b>${dateFr}</b> (${daysLeft} j.) : ${paceStr}`}</span>
        ${icon("pencil", { size: 14 })}
      </div>
    `;
  }

  const selectorHtml = currentBooks.length > 1
    ? `<select style="margin-bottom:12px;" onchange="window.selectActiveBook(this.value)">
        ${currentBooks.map((b) => `<option value="${b.id}" ${b.id === book.id ? "selected" : ""}>${escapeHtml(b.title)} — ${escapeHtml(b.author)}</option>`).join("")}
       </select>`
    : "";

  const coverHtml = renderCover({ url: book.cover_url, title: book.title, w: 82, h: 122, radius: 10, shadow: true });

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

  // Série dont tous les tomes enregistrés sont lus : proposer la suite plutôt qu'un « 0 p. restantes »
  const seriesAllRead = isGraphicSeries && !activeGraphicTome && (book.magazine_issues || []).length > 0;
  if (seriesAllRead) {
    const seriesPlan = window.STATOME_SERIES.tomePlan(book.magazine_issues);
    const nextNum = escapeHtml(seriesPlan.next.number);
    const published = window.STATOME_SERIES.publishedInfo(book).known;
    const question = seriesPlan.gaps.map(String).includes(seriesPlan.next.number)
      ? `Il te manque le tome ${nextNum}.`
      : (published && Number(seriesPlan.next.number) > published ? `Tu es à jour : pas de tome ${nextNum} référencé pour l'instant.` : `Le tome ${nextNum} est sorti ?`);
    graphicTomeBannerHtml = `
      <div class="series-uptodate">
        <div><b>Tous tes tomes sont lus.</b> ${question}</div>
        <div class="series-uptodate-actions">
          <button type="button" class="btn btn-primary" onclick="window.addNextGraphicTome(${book.id})">${icon("plus", { size: 16 })} Commencer le tome ${nextNum}</button>
          <button type="button" class="btn" onclick="window.quickUpdateBookStatus(${book.id}, 'Terminé')">${icon("check", { size: 16 })} Série finie</button>
        </div>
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
          <button class="btn" style="padding:4px 9px;font-size:0.73rem;color:#E879F9;border-color:rgba(232,121,249,0.4);" onclick="window.openSagaNotesModal('${escapeJsAttr(book.series_name)}', ${Number(book.series_volume)})">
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
    ? (isAudio ? "Écoute en cours" : (isFoc ? "Lecture en cours" : "Lecture en cours · fragmentée"))
    : (curSec > 0 ? "En pause : reprends ou enregistre" : "Prêt à démarrer");

  let validationHtml = "";
  if (!isRunning && curSec > 0) {
    const showPctToggle = useAudioTracking || isEbook || isAudio;
    const isPctMode = showPctToggle && state.valInputMode === "pct";
    const sugAudioMin = useAudioTracking ? Math.min(audioTotal, Math.round(audioCur + curSec / 60)) : 0;
    const sugPage = Math.min(totP, curP + Math.max(1, Math.round((curSec / 3600) * refSpeed)));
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
      ? "J'ai fini le livre (100 %)"
      : (useAudioTracking ? `J'ai fini le livre (${formatAudioHM(audioTotal)})` : `J'ai fini le livre (p. ${totP})`);

    validationHtml = `
      <div class="card" style="border-color: var(--primary);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <div style="font-weight:700; font-size:0.98rem;">Enregistrer la session</div>
          ${showPctToggle ? `
            <div style="display:flex;gap:4px;">
              <button class="pill ${!isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.setValInputMode('default')">${useAudioTracking ? "h / min" : "Pages"}</button>
              <button class="pill ${isPctMode ? "active" : ""}" style="padding:3px 9px;font-size:0.74rem;" onclick="window.setValInputMode('pct')">%</button>
            </div>
          ` : ""}
        </div>
        <div style="font-size:0.83rem; color:var(--muted); margin-bottom:10px;">
          Durée : <b style="color:var(--text);">${formatHMS(curSec)}</b> (${Math.max(0.1, Math.round((curSec / 60) * 10) / 10)} min) •
          ${isAudio ? "<b>Audio</b> • " : (isFoc ? "" : "<b>Lecture fragmentée</b> • ")}${startBadge}
        </div>
        ${inputBlockHtml}
        <div style="margin-top:8px;">
          <button type="button" class="btn" style="padding:5px 10px;font-size:0.76rem;color:#34D399;border-color:rgba(52,211,153,0.45);" onclick="window.fillEndOfBookInput('timer', ${book.id})">
            ${endBtnLabel}
          </button>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:12px;">
          <button class="btn btn-success" onclick="window.confirmTimerSession(${book.id}, ${curP})">${icon("check")} Enregistrer</button>
          <button class="btn btn-danger" onclick="window.cancelTimerSession()">${icon("trash")} Annuler la session</button>
        </div>
      </div>
    `;
  }


  const progressRowLeft = useAudioTracking
    ? `<span><b>${formatAudioHM(audioCur)}</b> / ${formatAudioHM(audioTotal)}</span>`
    : `<span><b>${curP}</b> / ${totP} p.</span>`;

  const timeEstHtml = seriesAllRead
    ? `${(book.magazine_issues || []).length} tome(s) lu(s)`
    : useAudioTracking
    ? `<b>${formatAudioHM(audioMinsLeft)}</b> d'écoute restantes`
    : (isAudio
      ? "Ajoute la durée totale dans la fiche pour suivre l'écoute en heures."
      : (timedHistory && pagesLeft > 0
        ? `<b>${pagesLeft} p.</b> restantes · environ <b>${estStr}</b> ${speedLabel} <span class="muted-help" title="${escapeHtml(speedHint)}">(${Math.round(refSpeed)} p/h)</span>`
        : `<b>${pagesLeft} p.</b> restantes`));

  // Au repos : deux façons de noter sa lecture. Le chrono démarre en un seul appui.
  const timerActive = isRunning || curSec > 0;
  const canFragment = !isAudio && !isGraphicBook; // audio et manga ne comptent jamais dans la vitesse
  // Lecture « Marque-page » du jour sans page d'arrivée : rappelée sur la carte (la feuille propose de la compléter)
  const openBookmark = window.openBookmarkOf(book);
  const logChoicesHtml = `
    <div class="log-choices">
      <button type="button" class="log-choice" onclick="window.openBookmarkSheet(${book.id})">
        <span class="log-choice-icon">${icon("bookmark", { size: 22 })}</span>
        <span class="log-choice-title">Marque-page</span>
        <span class="log-choice-sub">${openBookmark
          ? `Dernière lecture : ${openBookmark.time_unknown ? "aujourd'hui" : window.clockLabel(new Date(openBookmark.start_time))}, page à compléter`
          : (isAudio ? "Je note mon écoute du jour" : "Je note ma lecture du jour")}</span>
      </button>
      <button type="button" class="log-choice" onclick="window.startTimer(${book.id})">
        <span class="log-choice-icon">${icon("timer", { size: 22 })}</span>
        <span class="log-choice-title">Chrono</span>
        <span class="log-choice-sub">${isAudio ? "Je mesure mon écoute du début à la fin" : "Je mesure ma lecture du début à la fin"}</span>
      </button>
    </div>
  `;
  const timerCardHtml = `
    <div class="card timer-card">
      <div class="timer-digits" id="live-timer-digits" style="color:${timerColor}">${formatHMS(curSec)}</div>
      <div class="timer-status">${statusText}</div>
      ${canFragment ? `
        <button type="button" class="fragment-pill ${isFoc ? "" : "on"}" aria-pressed="${!isFoc}" onclick="window.setTimerMode(${!isFoc})"
          title="Transports, interruptions : tes pages comptent, ta vitesse n'est pas faussée.">
          ${isFoc ? "" : icon("check", { size: 14 })} Lecture fragmentée
        </button>
        ${isFoc ? "" : `<div class="fragment-hint">Tes pages comptent, ta vitesse n'est pas faussée.</div>`}
      ` : ""}
      <div class="timer-controls">
        ${!isRunning
          ? `<button class="btn btn-primary" onclick="window.startTimer(${book.id})">${icon("play")} Reprendre</button>`
          : `<button class="btn btn-warning" onclick="window.pauseTimer(${book.id})">${icon("pause")} Pause</button>`
        }
        <button class="btn" onclick="window.stopTimer(${book.id})">${icon("stop")} Terminer</button>
      </div>
    </div>
  `;

  // Toucher la couverture ou le titre ouvre la fiche du livre (même cible que le bouton « Fiche » / « Tomes »)
  const openDetailJs = `window.openBookDetailModal(${book.id}, '${isGraphicSeries || isMagazineFormat(book.format) ? "issues" : "info"}')`;

  el.innerHTML = `
    ${renderStreakGoalsBannerHtml()}
    ${selectorHtml}
    <div class="card">
      <div class="book-hero">
        <div class="hero-open hero-cover" onclick="${openDetailJs}" aria-label="Ouvrir la fiche de ${escapeHtml(book.title)}">${coverHtml}</div>
        <div class="book-meta">
          <div class="hero-open" onclick="${openDetailJs}" aria-label="Ouvrir la fiche de ${escapeHtml(book.title)}">
            <div class="book-title">${escapeHtml(book.title)}</div>
            <div class="book-author">${escapeHtml(book.author)}</div>
          </div>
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

    ${timerActive ? timerCardHtml : logChoicesHtml}

    ${validationHtml}

    <div class="zen-actions zen-actions-3">
      <button class="zen-btn" onclick="window.openQuickNoteModal(${book.id})">
        ${icon("note", { size: 20 })}
        <span>Note</span>
      </button>
      <button class="zen-btn" onclick="window.openFinishBookModal(${book.id})">
        ${icon("flag", { size: 20 })}
        <span>Terminé</span>
      </button>
      <button class="zen-btn" onclick="window.openBookDetailModal(${book.id}, '${isGraphicSeries || isMagazineFormat(book.format) ? "issues" : "info"}')">
        ${icon(isGraphicSeries ? "layers" : "book-open", { size: 20 })}
        <span>${isGraphicSeries ? `Tomes (${(book.magazine_issues || []).length})` : "Fiche"}</span>
      </button>
    </div>
    ${getGoalsConfig().show_on_reading === false ? `<button type="button" class="btn link-btn zen-goals-link" onclick="window.openGoalsModal('goals')">Objectifs &amp; série ›</button>` : ""}
  `;
  window.decorateReadingView(el);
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
  // Début RÉEL de la session : le tout premier démarrage (une reprise après pause ne le change pas)
  if (!state.timer.sessionStartMs || Number(state.timer.accumulatedSec || 0) <= 0) {
    state.timer.sessionStartMs = state.timer.startTimeMs;
    state.timer.isFocused = true; // « Lecture fragmentée » se coche pendant la session si besoin
  }
  state.timer.lastEndMs = null;
  saveLocalTimer();
  renderReadingView();
  apiCall("save_timer", {
    book_id: bookId,
    is_running: true,
    start_time: state.timer.startTimeMs / 1000,
    accumulated_seconds: state.timer.accumulatedSec,
    is_focused: state.timer.isFocused,
    session_started_ms: state.timer.sessionStartMs,
    last_end_ms: null
  }).catch(() => {});
};

window.pauseTimer = function (bookId) {
  if (state.timer.isRunning && state.timer.startTimeMs) {
    const elapsed = Math.max(1, (Date.now() - state.timer.startTimeMs) / 1000);
    state.timer.accumulatedSec = Number(state.timer.accumulatedSec || 0) + elapsed;
    // Fin RÉELLE de la lecture : l'instant de la pause, pas celui où l'on valide la session plus tard
    state.timer.lastEndMs = Date.now();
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
    is_focused: state.timer.isFocused,
    session_started_ms: state.timer.sessionStartMs || null,
    last_end_ms: state.timer.lastEndMs || null
  }).catch(() => {});
};

window.stopTimer = function (bookId) {
  window.pauseTimer(bookId);
};

/** Bouton « Annuler la session » : demande confirmation (il est juste à côté de « Enregistrer »). */
window.cancelTimerSession = async function () {
  const min = Math.round(getTimerSeconds() / 60);
  const ok = await confirmDialog(
    min > 0 ? `Les ${min} min de lecture chronométrées ne seront pas enregistrées.` : "Le chrono sera remis à zéro.",
    { title: "Annuler la session ?", confirmLabel: "Annuler la session", danger: true }
  );
  if (ok) window.resetTimer();
};

window.resetTimer = function () {
  state.timer = {
    bookId: null,
    isRunning: false,
    startTimeMs: null,
    accumulatedSec: 0,
    sessionStartMs: null,
    lastEndMs: null,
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
    const pctEl = document.getElementById("bm-end-pct");
    const ahEl = document.getElementById("bm-audio-h");
    const amEl = document.getElementById("bm-audio-m");
    const pageEl = document.getElementById("bm-end");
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
    toast("Erreur lors de la sauvegarde : " + e.message, "error");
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
  // Dates réelles : début = premier démarrage, fin = dernière pause (ou maintenant si le chrono tourne encore).
  // La durée reste le temps de lecture effectif : une pause d'une nuit n'allonge pas la session.
  const realStartMs = Number(state.timer.sessionStartMs) || (Date.now() - totalSec * 1000);
  const realEndMs = state.timer.isRunning ? Date.now() : (Number(state.timer.lastEndMs) || Date.now());
  const isFocused = book && isAudioFormat(book.format) ? false : (state.timer.isFocused !== false);
  if (!pctInput && !(useAudioTracking && audioHInput && audioMInput)) {
    endPage = Math.max(0, Math.min(totP, Math.round(Number(endPage) || 0)));
  }

  if (activeTome) activeTome.current_page = endPage;

  const timerBackup = { ...state.timer };
  state.timer = { bookId: null, isRunning: false, startTimeMs: null, accumulatedSec: 0, sessionStartMs: null, lastEndMs: null, isFocused: state.timer.isFocused };
  saveLocalTimer();

  setSyncStatus(true, "Enregistrement…");
  let res;
  try {
    res = await window.recordSession({
      bookId,
      startPage,
      endPage,
      durationMin,
      isFocused,
      audioEndMinutes,
      startedAtMs: realStartMs,
      endedAtMs: realEndMs,
      fromTimer: true,
      volumeKey: activeTome ? String(activeTome.id) : null
    });
  } catch (e) {
    // Rien n'est perdu : le chrono est restauré tel quel, la session pourra être réenregistrée
    state.timer = timerBackup;
    saveLocalTimer();
    setSyncStatus(false, "Erreur");
    renderReadingView();
    if (!e.network && !e.authRequired) { try { await window.syncFromServer(false); } catch {} }
    toast(`Session non enregistrée (${e.message}). Ton chrono est conservé : réessaie.`, "error", 7000);
    return;
  }
  renderReadingView();

  if (activeTome && book) {
    if (endPage >= totP && !res.queued) {
      await window.finishActiveGraphicTome(bookId);
      return;
    }
    await apiCall("update_book", { book_id: bookId, data: { magazine_issues: book.magazine_issues } });
  }
  await window.syncFromServer();
  const reachedEnd = useAudioTracking ? (audioEndMinutes !== null && audioEndMinutes >= audioTotal) : (endPage >= totP);
  if (reachedEnd && book && book.status === "En cours" && !isGraphicSeriesFormat(book.format)) {
    window.openFinishBookModal(bookId);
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

