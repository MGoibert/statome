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
// MARQUE-PAGE : noter une lecture, sans chrono
// ------------------------------------------
/** Jour choisi dans la feuille : « now », « yesterday » ou une date AAAA-MM-JJ (« Autre jour »). */
let bookmarkDay = "now";
/** Saisie de la progression : "pages", "pct" ou "audio" (h / min). */
let bookmarkMode = "pages";

// Espaces insécables : « 21 h 30 » ne se coupe jamais en fin de ligne
const clockLabel = (d) => `${d.getHours()}\u00a0h\u00a0${String(d.getMinutes()).padStart(2, "0")}`;
window.clockLabel = clockLabel;

/** Ce qu'il faut savoir d'un livre pour noter une lecture (tome en cours pour une série manga / BD). */
function bookmarkCtx(book) {
  const activeTome = isGraphicSeriesFormat(book.format) ? getActiveGraphicTome(book) : null;
  const isAudio = isAudioFormat(book.format);
  const audioTotal = Number(book.audio_duration_minutes || 0);
  return {
    activeTome,
    curP: Number((activeTome ? activeTome.current_page : book.current_page) || 0),
    totP: Math.max(1, Number((activeTome ? (activeTome.page_count || book.page_count) : book.page_count) || 1)),
    isAudio,
    audioTotal,
    audioCur: Number(book.audio_current_minutes || 0),
    useAudio: isAudio && audioTotal > 0,
    canPct: isAudio || /num[ée]rique|ebook/i.test(book.format || ""),
    canFragment: !isAudio && !isGraphicSeriesFormat(book.format)
  };
}

/**
 * Lecture « Marque-page » du jour encore sans page d'arrivée : la dernière lecture de ce livre (ou de son tome en cours),
 * notée aujourd'hui, sans durée ni page. Proposée à la complétion ; une lecture de la veille ne l'est plus.
 */
window.openBookmarkOf = function (book) {
  if (!book) return null;
  const tome = isGraphicSeriesFormat(book.format) ? getActiveGraphicTome(book) : null;
  const last = state.sessions
    .filter((s) => Number(s.book_id) === Number(book.id))
    .sort((a, b) => String(b.start_time).localeCompare(String(a.start_time)))[0];
  if (!last || localDateKey(last.start_time) !== localDateKey(new Date())) return null;
  if (Number(last.duration_minutes) > 0 || Number(last.pages_read) > 0) return null;
  if (tome && last.volume_key && String(last.volume_key) !== String(tome.id)) return null;
  return last;
};

/** « Lecture de 21 h 30 » ou « Lecture d'aujourd'hui » quand l'heure n'a pas été précisée. */
window.bookmarkLabel = function (s) {
  return s.time_unknown ? "Lecture d'aujourd'hui" : `Lecture de ${clockLabel(new Date(s.start_time))}`;
};

window.setBookmarkDay = function (value) {
  bookmarkDay = value;
  document.querySelectorAll("[data-bm-day]").forEach((b) => {
    const on = b.dataset.bmDay === value || (b.dataset.bmDay === "other" && !["now", "yesterday"].includes(value));
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  const other = document.getElementById("bm-other-date");
  if (other) other.hidden = ["now", "yesterday"].includes(value);
  const time = document.getElementById("bm-time-row");
  if (time) time.hidden = value === "now";
};

/** Bascule Pages / % (ou h / min / % pour l'audio) sans perdre ce qui est déjà saisi. */
window.setBookmarkMode = function (mode) {
  bookmarkMode = mode;
  document.querySelectorAll("[data-bm-mode]").forEach((b) => b.classList.toggle("active", b.dataset.bmMode === mode));
  document.querySelectorAll("[data-bm-group]").forEach((g) => { g.hidden = g.dataset.bmGroup !== mode; });
};

function modeSwitchHtml(c) {
  if (!c.canPct) return "";
  const first = c.useAudio ? "audio" : "pages";
  return `<span class="bm-switch">
    <button type="button" class="pill ${bookmarkMode !== "pct" ? "active" : ""}" data-bm-mode="${first}" onclick="window.setBookmarkMode('${first}')">${c.useAudio ? "h / min" : "Pages"}</button>
    <button type="button" class="pill ${bookmarkMode === "pct" ? "active" : ""}" data-bm-mode="pct" onclick="window.setBookmarkMode('pct')">%</button>
  </span>`;
}

/** Champs de progression. `withStart` : page (ou %) de départ en plus de l'arrivée (nouvelle lecture). */
function progressFieldsHtml(c, prefix, withStart) {
  const pct = c.useAudio ? Math.round((c.audioCur / c.audioTotal) * 100) : Math.round((c.curP / c.totP) * 100);
  const field = (id, label, value, attrs = "") => `<div><label for="${prefix}-${id}">${label}</label><input type="number" id="${prefix}-${id}" ${attrs} value="${value}" /></div>`;
  const pagesGroup = `<div class="grid-2" data-bm-group="pages" ${bookmarkMode === "pages" ? "" : "hidden"}>
      ${withStart ? field("start", "Page de départ", c.curP, `min="0" max="${c.totP}"`) : ""}
      ${field("end", `Page d'arrivée <span class="bm-optional">/ ${c.totP}</span>`, "", `min="0" max="${c.totP}" placeholder="—"`)}
    </div>`;
  const pctGroup = c.canPct ? `<div class="grid-2" data-bm-group="pct" ${bookmarkMode === "pct" ? "" : "hidden"}>
      ${withStart ? field("start-pct", "Départ (%)", pct, 'min="0" max="100"') : ""}
      ${field("end-pct", "Arrivée (%)", "", 'min="0" max="100" placeholder="—"')}
    </div>` : "";
  const audioGroup = c.useAudio ? `<div data-bm-group="audio" ${bookmarkMode === "audio" ? "" : "hidden"}>
      <label>Position d'arrivée <span class="bm-optional">actuelle : ${formatAudioHM(c.audioCur)} / ${formatAudioHM(c.audioTotal)}</span></label>
      <div class="bm-where">
        <input type="number" id="${prefix}-audio-h" min="0" placeholder="—" aria-label="Heures" /> <span class="bm-unit">h</span>
        <input type="number" id="${prefix}-audio-m" min="0" max="59" placeholder="—" aria-label="Minutes" /> <span class="bm-unit">min</span>
      </div>
    </div>` : "";
  return pagesGroup + pctGroup + audioGroup;
}

/** Lit l'arrivée saisie : { endPage, audioEnd } (null si rien n'est saisi) et, pour une nouvelle lecture, le départ. */
function readProgress(c, prefix) {
  const val = (id) => { const el = document.getElementById(`${prefix}-${id}`); return el ? String(el.value).trim() : ""; };
  const clampPage = (n) => Math.min(c.totP, Math.max(0, Math.round(n)));
  let startPage = c.curP;
  let endPage = null;
  let audioEnd = null;
  if (bookmarkMode === "pct") {
    if (val("start-pct") !== "") startPage = clampPage((Number(val("start-pct")) / 100) * c.totP);
    if (val("end-pct") !== "") {
      const p = Math.max(0, Math.min(100, Number(val("end-pct"))));
      endPage = clampPage((p / 100) * c.totP);
      if (c.useAudio) audioEnd = Math.round((p / 100) * c.audioTotal);
    }
  } else if (bookmarkMode === "audio") {
    if (val("audio-h") !== "" || val("audio-m") !== "") {
      audioEnd = Math.min(c.audioTotal, Math.max(0, Math.round(Number(val("audio-h") || 0) * 60 + Number(val("audio-m") || 0))));
      endPage = clampPage((audioEnd / c.audioTotal) * c.totP);
    }
  } else {
    if (val("start") !== "") startPage = clampPage(Number(val("start")));
    if (val("end") !== "") endPage = clampPage(Number(val("end")));
  }
  if (!Number.isFinite(startPage)) startPage = c.curP;
  if (endPage !== null && !Number.isFinite(endPage)) endPage = null;
  return { startPage, endPage, audioEnd };
}

/** Après une lecture : avance le tome en cours (et passe au suivant s'il est fini), ou propose de clôturer le livre. */
async function afterBookmark(book, c, endPage, finished) {
  if (c.activeTome) {
    if (endPage > Number(c.activeTome.current_page || 0)) c.activeTome.current_page = endPage;
    if (finished || endPage >= c.totP) {
      await window.finishActiveGraphicTome(book.id);
      return;
    }
    await apiCall("update_book", { book_id: book.id, data: { magazine_issues: book.magazine_issues } });
  }
  renderCurrentTab();
  await window.syncFromServer();
  if (finished && !c.activeTome && book.status !== "Terminé") window.openFinishBookModal(book.id);
}

/**
 * Feuille « Marque-page » : nouvelle lecture (Maintenant par défaut, Hier, Autre jour, heure facultative) et,
 * s'il y en a une, la lecture du jour à compléter. Pages, durée et fin du livre sont facultatives.
 */
window.openBookmarkSheet = function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const c = bookmarkCtx(book);
  bookmarkDay = "now";
  bookmarkMode = c.useAudio ? "audio" : "pages";
  const open = window.openBookmarkOf(book);
  const today = localDateKey(new Date());

  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;display:flex;align-items:center;gap:8px;">${icon("bookmark", { size: 20 })} Marque-page</h3>
      <button class="btn btn-icon" onclick="window.closeModal()" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div class="bm-book">${escapeHtml(book.title)}${c.activeTome ? ` · tome ${escapeHtml(String(c.activeTome.number))}` : ""}</div>

    ${open ? `
      <div class="bm-open">
        <div><b>${escapeHtml(window.bookmarkLabel(open))}</b><span>sans page d'arrivée</span></div>
        <button type="button" class="btn" onclick="window.openBookmarkCompletion(${book.id}, '${escapeJsAttr(String(open.id))}')">Indiquer ma page d'arrivée ${icon("chevron-right", { size: 15 })}</button>
      </div>
      <div class="bm-section">Nouvelle lecture</div>
    ` : ""}

    <div class="bm-label">Début de ta lecture</div>
    <div class="bm-days" role="group" aria-label="Début de ta lecture">
      <button type="button" class="pill active" data-bm-day="now" aria-pressed="true" onclick="window.setBookmarkDay('now')">Maintenant</button>
      <button type="button" class="pill" data-bm-day="yesterday" aria-pressed="false" onclick="window.setBookmarkDay('yesterday')">Hier</button>
      <button type="button" class="pill" data-bm-day="other" aria-pressed="false" onclick="window.setBookmarkDay(document.getElementById('bm-other-date').value || '${today}')">Autre jour</button>
    </div>
    <input type="date" id="bm-other-date" hidden max="${today}" value="${today}" onchange="window.setBookmarkDay(this.value || 'now')" aria-label="Jour de la lecture" />
    <div id="bm-time-row" class="bm-time" hidden>
      <label for="bm-time">Heure <span class="bm-optional">facultatif</span></label>
      <input type="time" id="bm-time" />
    </div>

    <details class="bm-more">
      <summary>Plus de détails <span class="bm-optional">facultatif</span></summary>
      <div class="bm-more-body">
        ${c.canPct ? `<div class="bm-label" style="margin-top:4px;">Progression ${modeSwitchHtml(c)}</div>` : ""}
        ${progressFieldsHtml(c, "bm", true)}
        <div class="grid-2">
          <div><label for="bm-dur">Durée (min)</label><input type="number" id="bm-dur" min="0" step="1" placeholder="—" /></div>
        </div>
        ${c.canFragment ? `<label class="bm-check"><input type="checkbox" id="bm-fragmented" /> <span>Lecture fragmentée <small>(avec une durée : ne compte pas dans ta vitesse)</small></span></label>` : ""}
        <label class="bm-check"><input type="checkbox" id="bm-finished" /> <span>J'ai terminé ${c.activeTome ? `le tome ${escapeHtml(String(c.activeTome.number))}` : "le livre"}</span></label>
      </div>
    </details>

    <button class="btn btn-primary" style="width:100%;margin-top:16px;padding:13px;" onclick="window.saveBookmark(${book.id})">${icon("check")} Enregistrer</button>
  `);
};

window.saveBookmark = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const c = bookmarkCtx(book);
  let { startPage, endPage, audioEnd } = readProgress(c, "bm");
  const finished = Boolean(document.getElementById("bm-finished")?.checked);
  if (finished && endPage === null) {
    endPage = c.totP;
    if (c.useAudio) audioEnd = c.audioTotal;
  }
  if (endPage !== null && endPage < startPage) return toast("La page d'arrivée doit être après la page de départ.", "error");
  if (endPage === null) endPage = startPage;
  if (audioEnd !== null && audioEnd < c.audioCur) audioEnd = null;

  const durRaw = Number(document.getElementById("bm-dur")?.value || 0);
  const durationMin = Number.isFinite(durRaw) && durRaw > 0 ? Math.min(24 * 60, durRaw) : 0;
  const fragmented = Boolean(document.getElementById("bm-fragmented")?.checked);

  // Début : maintenant (ou il y a « durée » minutes si une durée est donnée), sinon le jour choisi à l'heure choisie
  const now = Date.now();
  let startedAtMs = now - durationMin * 60000;
  let timeUnknown = false;
  if (bookmarkDay !== "now") {
    const d = new Date();
    if (bookmarkDay === "yesterday") d.setDate(d.getDate() - 1);
    const dayKey = bookmarkDay === "yesterday" ? localDateKey(d) : (/^\d{4}-\d{2}-\d{2}$/.test(bookmarkDay) ? bookmarkDay : localDateKey(d));
    const time = String(document.getElementById("bm-time")?.value || "").trim();
    timeUnknown = !time;
    const at = new Date(`${dayKey}T${time || "12:00"}`).getTime();
    if (!isNaN(at)) {
      if (time && at > now) return toast("Cette heure n'est pas encore passée.", "error");
      startedAtMs = Math.min(at, now - durationMin * 60000);
    }
  }

  window.closeModal();
  try {
    await window.recordSession({
      bookId,
      startPage,
      endPage,
      durationMin,
      isFocused: c.isAudio ? false : !(durationMin > 0 && fragmented),
      audioEndMinutes: audioEnd,
      startedAtMs,
      timeUnknown,
      volumeKey: c.activeTome ? String(c.activeTome.id) : null
    });
  } catch (e) {
    renderCurrentTab();
    if (!e.network && !e.authRequired) { try { await window.syncFromServer(false); } catch {} }
    toast(`Lecture non enregistrée : ${e.message}`, "error", 7000);
    return;
  }
  toast(endPage > startPage ? `Lecture notée : +${endPage - startPage} p.` : (bookmarkDay === "now" ? "Bonne lecture ! C'est noté." : "Lecture notée."), "success");
  await afterBookmark(book, c, endPage, finished || (endPage >= c.totP && endPage > c.curP));
};

/**
 * Compléter la lecture du jour : les mêmes champs qu'une nouvelle lecture (heure de début, page de départ et d'arrivée,
 * durée, lecture fragmentée, fin du livre), préremplis avec ce qui est déjà noté.
 */
window.openBookmarkCompletion = function (bookId, sessionId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const s = state.sessions.find((x) => String(x.id) === String(sessionId));
  if (!book || !s) return;
  // La page de départ proposée est celle de cette lecture, pas la page actuelle du livre
  const c = { ...bookmarkCtx(book), curP: Number(s.start_page || 0) };
  bookmarkMode = c.useAudio ? "audio" : "pages";
  const start = new Date(s.start_time);
  // Durée écoulée depuis le début : proposée d'un appui, seulement si elle est plausible
  const elapsed = Math.round((Date.now() - start.getTime()) / 60000);
  const suggest = !s.time_unknown && elapsed >= 1 && elapsed <= 240;
  const timeVal = s.time_unknown ? "" : `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`;
  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">${escapeHtml(window.bookmarkLabel(s))}</h3>
      <button class="btn btn-icon" onclick="window.closeModal()" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div class="bm-book">${escapeHtml(book.title)}${c.activeTome ? ` · tome ${escapeHtml(String(c.activeTome.number))}` : ""}</div>

    <div class="bm-time" style="max-width:none;">
      <label for="bmc-time">Heure de début${s.time_unknown ? ' <span class="bm-optional">facultatif</span>' : ""}</label>
      <input type="time" id="bmc-time" value="${timeVal}" style="max-width:220px;" />
    </div>

    <div class="bm-label">Où en es-tu ? ${modeSwitchHtml(c)}</div>
    ${progressFieldsHtml(c, "bmc", true)}
    <div class="grid-2" style="margin-top:6px;">
      <div><label for="bmc-dur">Durée (min)</label><input type="number" id="bmc-dur" min="0" step="1" placeholder="—" /></div>
      ${suggest ? `<div style="display:flex;align-items:flex-end;"><button type="button" class="btn" style="width:100%;" onclick="document.getElementById('bmc-dur').value = '${elapsed}'">≈ ${elapsed} min écoulées</button></div>` : ""}
    </div>
    ${c.canFragment ? `<label class="bm-check"><input type="checkbox" id="bmc-fragmented" ${s.is_focused === false ? "checked" : ""} /> <span>Lecture fragmentée <small>(avec une durée : ne compte pas dans ta vitesse)</small></span></label>` : ""}
    <label class="bm-check"><input type="checkbox" id="bmc-finished" /> <span>J'ai terminé ${c.activeTome ? `le tome ${escapeHtml(String(c.activeTome.number))}` : "le livre"}</span></label>

    <div class="bm-actions">
      <button class="btn" onclick="window.openBookmarkSheet(${book.id})">Retour</button>
      <button class="btn btn-primary" onclick="window.saveBookmarkCompletion(${book.id}, '${escapeJsAttr(String(s.id))}')">${icon("check")} Enregistrer</button>
    </div>
  `);
};

window.saveBookmarkCompletion = async function (bookId, sessionId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  const s = state.sessions.find((x) => String(x.id) === String(sessionId));
  if (!book || !s) return;
  const c = bookmarkCtx(book);
  let { startPage, endPage, audioEnd } = readProgress({ ...c, curP: Number(s.start_page || 0) }, "bmc");
  const finished = Boolean(document.getElementById("bmc-finished")?.checked);
  if (finished && endPage === null) {
    endPage = c.totP;
    if (c.useAudio) audioEnd = c.audioTotal;
  }
  if (endPage !== null && endPage < startPage) return toast("La page d'arrivée doit être après la page de départ.", "error");
  if (endPage === null) endPage = startPage;
  const durRaw = Number(document.getElementById("bmc-dur")?.value || 0);
  const durationMin = Number.isFinite(durRaw) && durRaw > 0 ? Math.min(24 * 60, durRaw) : 0;
  const fragmented = Boolean(document.getElementById("bmc-fragmented")?.checked);

  // Heure de début modifiée (ou enfin précisée) : même jour, nouvelle heure
  const start = new Date(s.start_time);
  const time = String(document.getElementById("bmc-time")?.value || "").trim();
  let startedAtMs = null;
  let timeUnknown;
  if (time) {
    const [h, m] = time.split(":").map(Number);
    const at = new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, m).getTime();
    if (at > Date.now()) return toast("Cette heure n'est pas encore passée.", "error");
    if (s.time_unknown || Math.abs(at - start.getTime()) >= 60000) {
      startedAtMs = at;
      timeUnknown = false;
    }
  }

  window.closeModal();
  try {
    await window.editSession(s.id, {
      startPage, endPage, durationMin, startedAtMs, timeUnknown,
      isFocused: c.isAudio ? false : !(durationMin > 0 && fragmented)
    });
    // La progression du livre suit (le tome en cours est mis à jour plus bas)
    const data = {};
    if (!c.activeTome && endPage > Number(book.current_page || 0)) { book.current_page = endPage; data.current_page = endPage; }
    if (audioEnd !== null && audioEnd > Number(book.audio_current_minutes || 0)) { book.audio_current_minutes = audioEnd; data.audio_current_minutes = audioEnd; }
    saveLocalCache();
    if (Object.keys(data).length > 0) await apiCall("update_book", { book_id: book.id, data });
  } catch (e) {
    toast(`Lecture non complétée : ${e.message}`, "error", 7000);
    await window.syncFromServer();
    return;
  }
  toast(endPage > startPage ? `Lecture complétée : +${endPage - startPage} p.` : "Lecture complétée.", "success");
  const done = finished || (endPage >= c.totP && endPage > c.curP);
  await afterBookmark(book, c, endPage, done);
  // Lecture complétée : retour à la feuille Marque-page, prête pour une nouvelle lecture (sauf livre ou tome terminé)
  if (!done) window.openBookmarkSheet(book.id);
};

// Ancien point d'entrée : la saisie manuelle d'une session passe désormais par le marque-page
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
  // Heure inconnue (lecture notée pour un autre jour) : champ vide, l'heure reste facultative
  const timeVal = s.time_unknown ? "" : `${two2(d.getHours())}:${two2(d.getMinutes())}`;
  openModal(`
    <div class="modal-header">
      <h3 style="margin:0;">Corriger la session</h3>
      <button class="btn btn-icon" onclick="window.closeEditAndReturn(${Number(s.book_id)}, 'sessions')" aria-label="Fermer">${icon("x")}</button>
    </div>
    <div style="font-size:0.85rem;color:var(--muted);margin:4px 0 10px;">${escapeHtml(book ? book.title : s.book_title || "")}</div>
    <div class="grid-2">
      <div><label for="es-date">Date</label><input type="date" id="es-date" value="${dateVal}" /></div>
      <div><label for="es-time">Heure de début${s.time_unknown ? " (facultatif)" : ""}</label><input type="time" id="es-time" value="${timeVal}" /></div>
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
  const timeGiven = g("es-time").trim() !== "";
  const picked = new Date(`${g("es-date")}T${timeGiven ? g("es-time") : "12:00"}`);
  // Heure enfin précisée : on l'envoie même si elle tombe sur midi
  const timeNowKnown = Boolean(s.time_unknown) && timeGiven;
  const dateChanged = !isNaN(picked.getTime()) && (timeNowKnown || Math.abs(picked.getTime() - original.getTime()) >= 60000);
  if (dateChanged && picked.getTime() > Date.now()) return toast("La session ne peut pas être dans le futur.", "error");
  const bookId = Number(s.book_id);
  try {
    await window.editSession(sessionId, {
      // Champ vidé : la durée d'origine est gardée ; « 0 » : lecture sans chrono
      startPage, endPage, durationMin: g("es-dur").trim() === "" ? s.duration_minutes : Math.max(0, Number(g("es-dur")) || 0),
      startedAtMs: dateChanged ? picked.getTime() : null, isFocused: g("es-mode") !== "chill",
      ...(dateChanged ? { timeUnknown: !timeGiven } : {})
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
