/**
 * StaTome — Vue 2 : Bibliothèque (Livres, Sagas, Piocheur de PAL & Radar des Sorties VF)
 */

// ==========================================
// 2. VUE BIBLIOTHÈQUE
// ==========================================
function renderSagasResultsHtml(resultsEl) {
  const q = state.libSearch.toLowerCase().trim();
  const subTarget = state.libSubgenre && state.libSubgenre !== "Tous" ? state.libSubgenre.toLowerCase() : "";

  const sagaMap = {};
  const graphicSeriesCards = [];
  for (const b of state.books) {
    if (isGraphicSeriesFormat(b.format)) {
      graphicSeriesCards.push(b);
      continue;
    }
    const sName = (b.series_name || "").trim();
    if (!sName) continue;
    const key = sName.toLowerCase();
    if (!sagaMap[key]) sagaMap[key] = { name: sName, books: [] };
    sagaMap[key].books.push(b);
  }

  let sagas = Object.values(sagaMap).map((sg) => {
    sg.books.sort((a, b) => Number(a.series_volume || 999) - Number(b.series_volume || 999));
    const finished = sg.books.filter((b) => b.status === "Terminé").length;
    const inProgress = sg.books.some((b) => b.status === "En cours");
    const rated = sg.books.map((b) => Number(b.rating_global || 0)).filter((r) => r > 0);
    const avgRating = rated.length > 0 ? rated.reduce((a, b) => a + b, 0) / rated.length : null;
    const author = sg.books[0] ? sg.books[0].author : "";
    const bookIds = new Set(sg.books.map((b) => b.id));
    const notesCount = state.notes.filter((n) => bookIds.has(Number(n.book_id))).length;

    // Détection simple de trous de numérotation (ex: T.1 et T.3 possédés -> T.2 manquant)
    const intVols = sg.books
      .map((b) => Number(b.series_volume || 0))
      .filter((v) => Number.isInteger(v) && v >= 1 && v <= 50);
    const maxVol = intVols.length > 0 ? Math.max(...intVols) : 0;
    const volSet = new Set(intVols);
    const missingVols = [];
    for (let v = 1; v < maxVol; v++) {
      if (!volSet.has(v)) missingVols.push(v);
    }

    return { ...sg, isGraphic: false, finished, total: sg.books.length, inProgress, avgRating, author, notesCount, missingVols };
  });

  // Ajouter les séries Manga / BD / Comics (1 seule fiche-série avec ses tomes) dans l'onglet Sagas
  for (const gb of graphicSeriesCards) {
    const issues = Array.isArray(gb.magazine_issues) ? gb.magazine_issues : [];
    const sortedIssues = [...issues].sort((a, b) => {
      if (Boolean(a.is_hs) !== Boolean(b.is_hs)) return a.is_hs ? 1 : -1;
      const na = parseFloat(String(a.number || "").replace(",", "."));
      const nb = parseFloat(String(b.number || "").replace(",", "."));
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      return String(a.number || "").localeCompare(String(b.number || ""));
    });
    const finished = sortedIssues.filter((i) => i.status === "Terminé").length;
    const inProgress = gb.status === "En cours" || sortedIssues.some((i) => i.status === "En cours");
    const rated = sortedIssues.map((i) => Number(i.rating || 0)).filter((r) => r > 0);
    const avgRating = rated.length > 0
      ? rated.reduce((a, b) => a + b, 0) / rated.length
      : (Number(gb.rating_global || 0) > 0 ? Number(gb.rating_global) : null);
    const intVols = sortedIssues
      .filter((i) => !i.is_hs)
      .map((i) => Number(String(i.number || "").replace(",", ".")))
      .filter((v) => Number.isInteger(v) && v >= 1 && v <= 250);
    const maxVol = intVols.length > 0 ? Math.max(...intVols) : 0;
    const volSet = new Set(intVols);
    const missingVols = [];
    for (let v = 1; v < maxVol; v++) {
      if (!volSet.has(v)) missingVols.push(v);
    }
    const notesCount = state.notes.filter((n) => Number(n.book_id) === gb.id).length;
    sagas.push({
      name: (gb.series_name || gb.title || "").trim(),
      isGraphic: true,
      graphicBook: gb,
      graphicIssues: sortedIssues,
      books: [gb],
      finished,
      total: sortedIssues.length,
      inProgress,
      avgRating,
      author: gb.author || "",
      notesCount,
      missingVols
    });
  }

  if (subTarget) {
    sagas = sagas.filter((sg) =>
      sg.books.some((b) => (b.fantasy_subgenres || []).some((s) => s.toLowerCase() === subTarget))
    );
  }
  if (q) {
    sagas = sagas.filter(
      (sg) =>
        sg.name.toLowerCase().includes(q) ||
        sg.author.toLowerCase().includes(q) ||
        sg.books.some((b) => (b.title || "").toLowerCase().includes(q))
    );
  }

  sagas.sort((a, b) => {
    if (a.inProgress !== b.inProgress) return a.inProgress ? -1 : 1;
    const aDone = a.finished === a.total ? 1 : 0;
    const bDone = b.finished === b.total ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    return b.total - a.total;
  });

  const statusEmoji = {
    "Terminé": "✅",
    "En cours": "📖",
    "Bibliothèque": "📚",
    "Wishlist": "💫",
    "DNF": "❌"
  };

  const html = sagas
    .map((sg) => {
      const pct = sg.total > 0 ? Math.round((sg.finished / Math.max(1, sg.total)) * 100) : 0;
      const cover = sg.books.find((b) => b.cover_url)?.cover_url || "";
      const safeName = escapeJsAttr(sg.name);
      const headerClick = sg.isGraphic
        ? `window.openBookDetailModal(${sg.graphicBook.id}, 'issues')`
        : `window.openSagaDetailModal('${safeName}')`;

      let pillsHtml = "";
      if (sg.isGraphic) {
        const gIssues = sg.graphicIssues || [];
        const shownIssues = gIssues.length > 14 ? gIssues.slice(-12) : gIssues;
        const hiddenCount = Math.max(0, gIssues.length - shownIssues.length);
        pillsHtml = `
          ${hiddenCount > 0 ? `<button class="btn" style="padding:3px 8px;font-size:0.72rem;color:var(--muted);" onclick="window.openBookDetailModal(${sg.graphicBook.id}, 'issues')">+${hiddenCount} tome(s)…</button>` : ""}
          ${shownIssues.map((iss) => {
            const normSt = iss.status === "À lire" ? "Bibliothèque" : normalizeBookStatus(iss.status);
            const col = STATUS_COLORS[normSt] || "#818CF8";
            const lbl = iss.is_hs ? `HS ${iss.number}` : `T.${iss.number}`;
            return `<button class="btn" style="padding:3px 8px;font-size:0.73rem;border-color:${col}66;background:${col}18;color:var(--text);" onclick="window.openBookDetailModal(${sg.graphicBook.id}, 'issues')">${statusEmoji[normSt] || "📖"} ${escapeHtml(lbl)}</button>`;
          }).join("")}
          ${gIssues.length === 0 ? `<button class="btn" style="padding:3px 9px;font-size:0.73rem;color:#E879F9;border-color:rgba(232,121,249,0.45);" onclick="window.openBookDetailModal(${sg.graphicBook.id}, 'issues')">➕ Ajouter des tomes</button>` : ""}
        `;
      } else {
        pillsHtml = sg.books.map((b) => {
          const col = STATUS_COLORS[b.status] || "#64748B";
          const volLbl = b.series_volume ? `T.${b.series_volume}` : b.title.slice(0, 12);
          return `<button class="btn" style="padding:3px 8px;font-size:0.73rem;border-color:${col}66;background:${col}18;color:var(--text);" onclick="window.openBookDetailModal(${b.id}, 'info')">${statusEmoji[b.status] || "📖"} ${escapeHtml(volLbl)}</button>`;
        }).join("");
      }

      const missingLabel = sg.missingVols.length > 6
        ? `${sg.missingVols.slice(0, 5).map((v) => "T." + v).join(", ")}… (+${sg.missingVols.length - 5})`
        : sg.missingVols.map((v) => "T." + v).join(", ");

      return `
        <div class="card" style="padding:12px;margin-bottom:10px;border-color:${sg.inProgress ? "rgba(99,102,241,0.5)" : "var(--border)"};">
          <div style="display:flex;gap:10px;align-items:flex-start;cursor:pointer;" onclick="${headerClick}">
            ${cover
              ? renderCover({ url: cover, title: sg.name, w: 46, h: 68, radius: 6 })
              : `<div style="width:46px;height:68px;background:#334155;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0;">${sg.isGraphic ? "🗯️" : "🐉"}</div>`
            }
            <div style="flex:1;min-width:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <div style="font-weight:800;font-size:0.96rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${sg.isGraphic ? "🗯️ " : ""}${escapeHtml(sg.name)}</div>
                ${sg.avgRating ? `<span style="color:#FBBF24;font-size:0.78rem;font-weight:700;flex-shrink:0;">⭐ ${sg.avgRating.toFixed(2).replace(/\.?0+$/, "")}</span>` : ""}
              </div>
              <div style="font-size:0.78rem;color:var(--muted);margin-bottom:5px;display:flex;justify-content:space-between;gap:6px;">
                <span>${escapeHtml(sg.author)} • <b>${sg.finished}/${sg.total}</b> tome(s) lu(s)</span>
                <span style="color:var(--primary-light);font-weight:600;flex-shrink:0;">${sg.isGraphic ? "Gérer les tomes ▸" : "Toute la saga ▸"}</span>
              </div>
              <div class="progress-track" style="height:5px;"><div class="progress-fill" style="width:${pct}%;background:${pct === 100 && sg.total > 0 ? "#10B981" : "var(--primary)"};"></div></div>
              ${sg.missingVols.length > 0 ? `<div style="font-size:0.71rem;color:#FBBF24;margin-top:4px;">⚠️ Tome(s) manquant(s) : ${missingLabel}</div>` : ""}
            </div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:9px;align-items:center;">
            ${pillsHtml}
            ${sg.notesCount > 0 ? `<button class="btn" style="padding:3px 8px;font-size:0.73rem;color:#E879F9;border-color:rgba(232,121,249,0.4);margin-left:auto;" onclick="${sg.isGraphic ? `window.openBookDetailModal(${sg.graphicBook.id}, 'notes')` : `window.openSagaNotesModal('${safeName}', 9999)`}">🧠 Notes (${sg.notesCount})</button>` : ""}
          </div>
        </div>
      `;
    })
    .join("");

  resultsEl.innerHTML = `
    <div style="font-size:0.78rem;color:var(--muted);margin-bottom:10px;"><b>${sagas.length}</b> saga(s) suivie(s)</div>
    ${html || `<div style="text-align:center;color:var(--muted);padding:30px;">Aucune saga trouvée. Renseigne le champ « Série / Saga » sur tes livres !</div>`}
  `;
}

let currentSagaExternalVolumes = [];
let currentSagaModalName = "";

function renderSagaDetailTimeline(seriesName, externalVolumes = [], loadingExternal = false) {
  const target = String(seriesName || "").toLowerCase();
  const ownedBooks = state.books
    .filter((b) => b.series_name && b.series_name.toLowerCase() === target)
    .sort((a, b) => Number(a.series_volume || 999) - Number(b.series_volume || 999));

  const author = ownedBooks[0] ? ownedBooks[0].author : "";
  const baseGenres = (ownedBooks[0] && ownedBooks[0].genres) || [];
  const baseSubg = (ownedBooks[0] && ownedBooks[0].fantasy_subgenres) || [];

  // Fusionne mes tomes + les tomes parus détectés en ligne
  const rows = [];
  const ownedVols = new Set();
  const ownedTitles = new Set();

  for (const b of ownedBooks) {
    if (b.series_volume) ownedVols.add(String(Number(b.series_volume)));
    ownedTitles.add((b.title || "").toLowerCase().trim());
    rows.push({ kind: "owned", vol: Number(b.series_volume || 999), book: b });
  }

  currentSagaExternalVolumes = [];
  for (const ev of externalVolumes || []) {
    const vKey = ev.series_volume ? String(Number(ev.series_volume)) : "";
    const tKey = (ev.title || "").toLowerCase().trim();
    if ((vKey && ownedVols.has(vKey)) || (tKey && ownedTitles.has(tKey))) continue;
    const extIdx = currentSagaExternalVolumes.length;
    currentSagaExternalVolumes.push({
      ...ev,
      series_name: seriesName,
      author: ev.author || author,
      genres: baseGenres,
      fantasy_subgenres: baseSubg
    });
    rows.push({ kind: "missing", vol: Number(ev.series_volume || 999), ext: ev, extIdx });
  }

  rows.sort((a, b) => a.vol - b.vol);

  const cardsHtml = rows
    .map((r) => {
      if (r.kind === "owned") {
        const b = r.book;
        const col = STATUS_COLORS[b.status] || "#64748B";
        return `
          <div onclick="window.openBookDetailModal(${b.id}, 'info', true)" style="cursor:pointer;display:flex;gap:10px;align-items:center;background:rgba(30,41,59,0.75);padding:9px 10px;border-radius:10px;border:1px solid ${col}55;">
            ${renderCover({ url: b.cover_url, title: b.title, w: 42, h: 62, radius: 5 })}
            <div style="flex:1;min-width:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:2px;">
                <span style="font-size:0.73rem;font-weight:700;color:var(--primary-light);">${b.series_volume ? `Tome ${b.series_volume}` : "Hors-série"}</span>
                <span class="status-badge" style="background:${col}22;color:${col};border:1px solid ${col}55;">${escapeHtml(b.status)}</span>
              </div>
              <div style="font-weight:700;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.title)}</div>
              <div style="font-size:0.74rem;color:var(--muted);margin-top:2px;">
                ${b.page_count} p.${b.rating_global ? ` • ⭐ ${Number(b.rating_global).toFixed(2).replace(/\.?0+$/, "")}/5` : ""}
              </div>
            </div>
          </div>
        `;
      } else {
        const ev = r.ext;
        return `
          <div style="display:flex;gap:10px;align-items:center;background:rgba(15,23,42,0.5);padding:9px 10px;border-radius:10px;border:1px dashed rgba(148,163,184,0.45);">
            ${ev.cover_url
              ? `<span style="opacity:0.85;display:inline-flex;flex-shrink:0;">${renderCover({ url: ev.cover_url, title: ev.title || `Tome ${ev.series_volume}`, w: 42, h: 62, radius: 5 })}</span>`
              : `<div style="width:42px;height:62px;background:#1e293b;border-radius:5px;display:flex;align-items:center;justify-content:center;opacity:0.7;">📘</div>`
            }
            <div style="flex:1;min-width:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:2px;">
                <span style="font-size:0.73rem;font-weight:700;color:#94A3B8;">Tome ${ev.series_volume}</span>
                <span class="status-badge" style="background:rgba(148,163,184,0.16);color:#CBD5E1;border:1px solid rgba(148,163,184,0.35);">🆕 Pas dans ma liste</span>
              </div>
              <div style="font-weight:700;font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#E2E8F0;">${escapeHtml(ev.title)}</div>
              <div style="font-size:0.72rem;color:var(--muted);margin-top:2px;">
                ${ev.page_count ? `${ev.page_count} p.` : ""}${ev.popularity_score ? `${ev.page_count ? " • " : ""}⭐ ${ev.popularity_score}/5` : ""}${ev.publication_year ? ` • ${ev.publication_year}` : ""}
              </div>
              <div style="display:flex;gap:6px;margin-top:6px;">
                <button class="btn" style="padding:3px 8px;font-size:0.72rem;color:#E879F9;border-color:rgba(232,121,249,0.4);" onclick="window.quickAddSagaVolume(${r.extIdx}, 'Wishlist')">💫 + Wishlist</button>
                <button class="btn" style="padding:3px 8px;font-size:0.72rem;color:#38BDF8;border-color:rgba(56,189,248,0.4);" onclick="window.quickAddSagaVolume(${r.extIdx}, 'Bibliothèque')">📚 + À lire</button>
              </div>
            </div>
          </div>
        `;
      }
    })
    .join("");

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <div>
        <h3 style="margin:0;">🐉 ${escapeHtml(seriesName)}</h3>
        <div style="font-size:0.78rem;color:var(--muted);">${escapeHtml(author)} • ${ownedBooks.length} dans ma biblio${externalVolumes.length > 0 ? ` • ${rows.length} tome(s) au total` : ""}</div>
      </div>
      <button class="btn" style="padding:4px 10px;" aria-label="Fermer" onclick="window.closeModal()">✕</button>
    </div>
    ${loadingExternal ? `<div style="font-size:0.76rem;color:var(--primary-light);margin-bottom:8px;">⏳ Recherche des autres tomes parus (BnF / Google Books)…</div>` : ""}
    <div style="display:grid;gap:8px;margin-top:8px;">
      ${cardsHtml}
    </div>
  `;
}

window.openSagaDetailModal = async function (seriesName) {
  currentSagaModalName = seriesName;
  const target = String(seriesName || "").toLowerCase();
  const firstBook = state.books.find((b) => b.series_name && b.series_name.toLowerCase() === target);
  const author = firstBook ? firstBook.author : "";

  openModal(renderSagaDetailTimeline(seriesName, [], true));

  try {
    const res = await apiCall("saga_volumes", { series_name: seriesName, author });
    if (currentSagaModalName === seriesName) {
      const box = document.getElementById("modal-content");
      if (box) box.innerHTML = renderSagaDetailTimeline(seriesName, (res && res.volumes) || [], false);
    }
  } catch {
    if (currentSagaModalName === seriesName) {
      const box = document.getElementById("modal-content");
      if (box) box.innerHTML = renderSagaDetailTimeline(seriesName, [], false);
    }
  }
};

window.quickAddSagaVolume = async function (extIdx, targetStatus = "Wishlist") {
  const ev = currentSagaExternalVolumes[extIdx];
  if (!ev) return;
  setSyncStatus(true, "Ajout...");
  try {
    await apiCall("add_book", {
      isbn: ev.isbn || null,
      title: ev.title,
      author: ev.author || "Auteur inconnu",
      series_name: ev.series_name,
      series_volume: ev.series_volume || null,
      publication_year: ev.publication_year || null,
      page_count: ev.page_count || 320,
      popularity_score: ev.popularity_score || null,
      cover_url: ev.cover_url || null,
      genres: ev.genres || [],
      fantasy_subgenres: ev.fantasy_subgenres || [],
      status: targetStatus
    });
    await window.syncFromServer();
    await window.openSagaDetailModal(ev.series_name);
  } catch (e) {
    setSyncStatus(false, "Erreur");
    toast("Erreur lors de l'ajout : " + e.message, "error");
  }
};

window.openSagaNotesModal = function (seriesName, maxVolume = 9999) {
  const target = String(seriesName || "").toLowerCase();
  const sagaBooks = state.books
    .filter(
      (b) =>
        b.series_name &&
        b.series_name.toLowerCase() === target &&
        (maxVolume >= 9999 || (Number(b.series_volume || 0) > 0 && Number(b.series_volume) < maxVolume))
    )
    .sort((a, b) => Number(a.series_volume || 0) - Number(b.series_volume || 0));

  const sections = sagaBooks
    .map((b) => {
      const bNotes = state.notes.filter((n) => Number(n.book_id) === b.id);
      if (bNotes.length === 0) return "";
      return `
        <div style="margin-bottom:12px;">
          <div style="font-weight:700;font-size:0.84rem;color:var(--primary-light);margin-bottom:4px;">
            📖 ${b.series_volume ? `Tome ${b.series_volume} — ` : ""}${escapeHtml(b.title)}
          </div>
          ${bNotes.map((n) => `
            <div style="background:rgba(15,23,42,0.6);padding:7px 9px;border-radius:8px;border:1px solid var(--border);margin-bottom:5px;font-size:0.8rem;">
              <b style="color:#E879F9;">${escapeHtml(n.note_type)}</b> ${n.page_number ? `<span style="color:var(--muted);">(p. ${n.page_number})</span>` : ""}<br/>
              <span>${escapeHtml(n.content)}</span>
            </div>
          `).join("")}
        </div>
      `;
    })
    .filter(Boolean)
    .join("");

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <h3 style="margin:0;">🧠 Notes — ${escapeHtml(seriesName)}</h3>
      <button class="btn" style="padding:4px 10px;" aria-label="Fermer" onclick="window.closeModal()">✕</button>
    </div>
    ${sections || `<div style="color:var(--muted);font-size:0.84rem;">Aucune note enregistrée sur les tomes précédents.</div>`}
  `);
};

let palPickerState = { duration: "all", genre: "all", sagaOnly: false, highRated: false, picks: [] };

function computePalPickerPool() {
  const { refSpeed: speed, refSource: speedSource } = computeSpeeds();
  const startedSagas = new Set(
    state.books
      .filter((b) => b.series_name && (b.status === "Terminé" || b.status === "En cours"))
      .map((b) => b.series_name.toLowerCase())
  );

  let pool = state.books.filter((b) => normalizeBookStatus(b.status) === "Bibliothèque" && b.format !== "Magazine / Revue");
  if (palPickerState.duration !== "all") {
    pool = pool.filter((b) => {
      const isAudio = /audio/i.test(b.format || "") && Number(b.audio_duration_minutes || 0) > 0;
      if (isAudio) {
        const hrs = Number(b.audio_duration_minutes) / 60;
        if (palPickerState.duration === "short") return hrs < 7;
        if (palPickerState.duration === "medium") return hrs >= 7 && hrs < 12;
        if (palPickerState.duration === "long") return hrs >= 12 && hrs < 18;
        if (palPickerState.duration === "pave") return hrs >= 18;
        return true;
      }
      const p = Number(b.page_count || 300);
      if (palPickerState.duration === "short") return p < 300;
      if (palPickerState.duration === "medium") return p >= 300 && p < 500;
      if (palPickerState.duration === "long") return p >= 500 && p < 800;
      if (palPickerState.duration === "pave") return p >= 800;
      return true;
    });
  }
  if (palPickerState.genre !== "all") {
    pool = pool.filter((b) => (b.genres || []).some((g) => g.toLowerCase() === palPickerState.genre.toLowerCase()));
  }
  if (palPickerState.sagaOnly) {
    pool = pool.filter((b) => b.series_name && startedSagas.has(b.series_name.toLowerCase()));
  }
  if (palPickerState.highRated) {
    pool = pool.filter((b) => Number(b.popularity_score || 0) >= 4.0);
  }
  return { pool, speed, speedSource, startedSagas };
}

function runPalPickerDraw(redraw = true) {
  const { pool, speed, speedSource, startedSagas } = computePalPickerPool();
  if (redraw || palPickerState.picks.length === 0) {
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    palPickerState.picks = shuffled.slice(0, 3);
  } else {
    palPickerState.picks = palPickerState.picks
      .map((old) => state.books.find((b) => b.id === old.id))
      .filter(Boolean);
  }
  return { totalMatches: pool.length, speed, speedSource, startedSagas };
}

window.openPalPickerModal = function (redraw = true) {
  const { totalMatches, speed, speedSource, startedSagas } = runPalPickerDraw(redraw);
  const palGenres = Array.from(
    new Set(
      state.books
        .filter((b) => normalizeBookStatus(b.status) === "Bibliothèque")
        .flatMap((b) => b.genres || [])
        .filter(Boolean)
    )
  ).sort();

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h3 style="margin:0;">🎲 Piocheur de PAL</h3>
      <button class="btn" style="padding:4px 10px;" aria-label="Fermer" onclick="window.closeModal()">✕</button>
    </div>
    <div style="font-size:0.8rem;color:var(--muted);margin:6px 0 10px;">
      Choisis ton humeur : StaTome pioche 3 candidats dans ta bibliothèque « À lire ».
    </div>

    <div class="grid-2" style="gap:8px;margin-bottom:8px;">
      <div>
        <label style="margin-top:0;">📏 Taille du livre</label>
        <select onchange="window.updatePalPickerFilter('duration', this.value)">
          <option value="all" ${palPickerState.duration === "all" ? "selected" : ""}>Peu importe</option>
          <option value="short" ${palPickerState.duration === "short" ? "selected" : ""}>⚡ Court (&lt; 300 p.)</option>
          <option value="medium" ${palPickerState.duration === "medium" ? "selected" : ""}>📖 Moyen (300–499 p.)</option>
          <option value="long" ${palPickerState.duration === "long" ? "selected" : ""}>📚 Long (500–799 p.)</option>
          <option value="pave" ${palPickerState.duration === "pave" ? "selected" : ""}>🧱 Pavé (800+ p.)</option>
        </select>
      </div>
      <div>
        <label style="margin-top:0;">📚 Genre</label>
        <select onchange="window.updatePalPickerFilter('genre', this.value)">
          <option value="all" ${palPickerState.genre === "all" ? "selected" : ""}>Tous les genres</option>
          ${palGenres.map((g) => `<option value="${escapeHtml(g)}" ${palPickerState.genre === g ? "selected" : ""}>${escapeHtml(g)}</option>`).join("")}
        </select>
      </div>
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px;font-size:0.8rem;">
      <label style="display:flex;align-items:center;gap:5px;margin:0;cursor:pointer;color:var(--text);">
        <input type="checkbox" ${palPickerState.sagaOnly ? "checked" : ""} onchange="window.updatePalPickerFilter('sagaOnly', this.checked)" />
        🐉 Suite de saga commencée
      </label>
      <label style="display:flex;align-items:center;gap:5px;margin:0;cursor:pointer;color:var(--text);">
        <input type="checkbox" ${palPickerState.highRated ? "checked" : ""} onchange="window.updatePalPickerFilter('highRated', this.checked)" />
        ⭐ Pépite (≥ 4.0/5)
      </label>
    </div>

    <div style="font-size:0.76rem;color:var(--muted);margin-bottom:8px;">
      <b>${totalMatches}</b> livre(s) éligible(s) dans ta PAL :
    </div>

    <div style="display:grid;gap:10px;margin-bottom:12px;">
      ${palPickerState.picks.length > 0
        ? palPickerState.picks.map((b) => {
            const est = formatHoursMinutes(Number(b.page_count || 300) / speed);
            const isSagaCont = b.series_name && startedSagas.has(b.series_name.toLowerCase());
            const vibeBadges = [
              ...(b.genres || []).slice(0, 1).map((g) => `<span class="meta-tag meta-tag-genre">${escapeHtml(g)}</span>`),
              ...(b.fantasy_subgenres || []).slice(0, 1).map((s) => `<span class="meta-tag meta-tag-sub">${escapeHtml(s)}</span>`),
              ...(b.tags || []).slice(0, 2).map((t) => `<span class="meta-tag">${escapeHtml(t)}</span>`)
            ].join("");
            const sumHtml = renderSummarySlotContent(b, `pal-${b.id}`, "clamped-3", true);
            return `
              <div style="background:rgba(15,23,42,0.68);padding:10px;border-radius:12px;border:1px solid var(--border);">
                <div style="display:flex;gap:10px;align-items:center;">
                  <div onclick="window.openBookDetailModal(${b.id}, 'info', true)" style="cursor:pointer;display:flex;gap:10px;align-items:center;flex:1;min-width:0;">
                    ${renderCover({ url: b.cover_url, title: b.title, w: 46, h: 69, radius: 6 })}
                    <div style="flex:1;min-width:0;">
                      <div style="font-weight:700;font-size:0.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.title)}</div>
                      <div style="font-size:0.76rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                        ${escapeHtml(b.author)}${b.series_name ? ` • ${escapeHtml(b.series_name)}${b.series_volume ? ` #${b.series_volume}` : ""}` : ""}
                      </div>
                      <div style="font-size:0.72rem;color:#38BDF8;margin-top:3px;">
                        📏 ${b.page_count} p. (~${est}${speedSource === "default" ? " à un rythme moyen" : ""})${b.popularity_score ? ` • ⭐ ${b.popularity_score}` : ""}${isSagaCont ? " • 🐉 Suite" : ""}
                      </div>
                    </div>
                  </div>
                  <button class="btn btn-success" style="padding:6px 10px;font-size:0.76rem;flex-shrink:0;" onclick="window.startPickedBook(${b.id})">▶️ Lire</button>
                </div>
                ${vibeBadges ? `<div class="book-sheet-badges" style="margin:7px 0 0;">${vibeBadges}</div>` : ""}
                <div id="pal-summary-slot-${b.id}" style="margin-top:${sumHtml ? "7px" : "0"};">${sumHtml}</div>
              </div>
            `;
          }).join("")
        : `<div style="text-align:center;color:var(--muted);padding:18px;font-size:0.83rem;">Aucun livre « À lire » ne correspond à ces critères. Essaie d'élargir un filtre !</div>`
      }
    </div>

    <button class="btn btn-primary" style="width:100%;padding:11px;" onclick="window.openPalPickerModal(true)">
      🔀 Repiocher 3 autres livres
    </button>
  `);

  for (const b of palPickerState.picks) {
    ensureBookSummary(b.id);
  }
};

window.updatePalPickerFilter = function (key, val) {
  palPickerState[key] = val;
  window.openPalPickerModal(true);
};

window.startPickedBook = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  book.status = "En cours";
  if (!book.started_at) book.started_at = localDateKey(new Date());
  state.selectedBookId = book.id;
  saveLocalCache();
  window.closeModal();
  window.switchTab("reading");
  try {
    await apiCall("update_book", { book_id: book.id, data: { status: "En cours", started_at: book.started_at } });
  } catch (e) {
    console.warn("startPickedBook sync warning:", e);
  }
};

function formatReleaseDateFr(isoStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoStr || ""))) return isoStr || "";
  const [y, m, d] = isoStr.split("-").map(Number);
  const shortMonths = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  return `${d} ${shortMonths[m - 1] || ""} ${y}`;
}

function renderRadarCardHtml(item, idx, sectionPrefix) {
  const uid = `radar-${sectionPrefix}-${idx}`;
  const safeKey = escapeJsAttr(item.key || "");
  const badges = [
    `<span class="meta-tag" style="background:${item.is_upcoming ? "rgba(245,158,11,0.2)" : "rgba(56,189,248,0.16)"};border-color:${item.is_upcoming ? "rgba(245,158,11,0.5)" : "rgba(56,189,248,0.45)"};color:${item.is_upcoming ? "#FDE68A" : "#BAE6FD"};">${item.is_upcoming ? `⏳ Sortie le ${escapeHtml(formatReleaseDateFr(item.release_date))}` : `🆕 Paru le ${escapeHtml(formatReleaseDateFr(item.release_date))}`}</span>`,
    ...(item.genres || []).slice(0, 1).map((g) => `<span class="meta-tag meta-tag-genre">${escapeHtml(g)}</span>`),
    ...(item.fantasy_subgenres || []).slice(0, 1).map((s) => `<span class="meta-tag meta-tag-sub">${escapeHtml(s)}</span>`)
  ].join("");

  return `
    <div class="card" style="padding:12px;margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;align-items:start;gap:10px;">
        <div style="display:flex;gap:11px;align-items:start;flex:1;min-width:0;">
          ${renderCover({ url: item.cover_url, title: item.title, w: 54, h: 81, radius: 7, shadow: true })}
          <div style="flex:1;min-width:0;">
            <div style="font-size:0.72rem;font-weight:700;color:var(--primary-light);margin-bottom:2px;">${escapeHtml(item.reason || "")}</div>
            <div style="font-weight:800;font-size:0.95rem;overflow-wrap:anywhere;">${escapeHtml(item.title)}</div>
            <div style="font-size:0.8rem;color:var(--muted);margin-top:1px;">
              ${escapeHtml(item.author)}${item.series_name ? ` • ${escapeHtml(item.series_name)}${item.series_volume ? ` #${item.series_volume}` : ""}` : ""}
            </div>
            <div class="book-sheet-badges" style="margin:6px 0 0;">${badges}</div>
          </div>
        </div>
        <button type="button" class="btn" style="padding:3px 8px;font-size:0.72rem;color:var(--muted);flex-shrink:0;" title="Masquer cette suggestion" onclick="window.hideRadarRelease('${safeKey}')">✕</button>
      </div>

      ${item.summary ? `
        <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);">
          <div id="sum-txt-${uid}" class="summary-text clamped-3" style="font-size:0.79rem;color:#CBD5E1;">${escapeHtml(item.summary)}</div>
          ${item.summary.length > 190 ? `<button type="button" class="summary-toggle-btn" onclick="window.toggleSummaryClamp('${uid}', 'clamped-3', this)">Lire la suite ▾</button>` : ""}
        </div>
      ` : ""}

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;">
        <button type="button" class="btn btn-primary" style="padding:8px;font-size:0.79rem;" onclick="window.addRadarReleaseToLibrary('${safeKey}', 'Wishlist')">
          💫 + Wishlist
        </button>
        <button type="button" class="btn" style="padding:8px;font-size:0.79rem;" onclick="window.addRadarReleaseToLibrary('${safeKey}', 'Bibliothèque')">
          📚 + À lire
        </button>
      </div>
    </div>
  `;
}

function renderRadarAuthorSuggestionsBox() {
  const box = document.getElementById("radar-author-suggestions");
  if (!box) return;
  const q = String(state.radarAuthorQuery || "").trim();
  if (q.length < 2) {
    box.innerHTML = "";
    return;
  }
  if (state.radarAuthorSearching) {
    box.innerHTML = `<div style="display:flex;align-items:center;gap:6px;font-size:0.76rem;color:var(--muted);padding:6px 2px;"><span class="mini-spinner"></span><span>Recherche de l'auteur sur Apple Books FR…</span></div>`;
    return;
  }
  const items = state.radarAuthorSuggestions || [];
  if (items.length === 0) {
    box.innerHTML = `<div style="font-size:0.76rem;color:var(--muted);padding:6px 2px;">Aucun auteur vérifié trouvé pour « ${escapeHtml(q)} ».</div>`;
    return;
  }
  box.innerHTML = `
    <div style="display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin-bottom:8px;width:100%;max-width:100%;">
      ${items.map((cand, idx) => {
        const already = window.isAuthorFollowed(cand.name);
        const samples = Array.isArray(cand.sample_books) && cand.sample_books.length > 0
          ? cand.sample_books.slice(0, 2).map((t) => (t.length > 34 ? t.slice(0, 33).trim() + "…" : t)).join(" • ")
          : "Catalogue Apple Books FR";
        return `
          <div style="display:flex;align-items:center;gap:10px;padding:7px 9px;border-radius:10px;background:rgba(15,23,42,0.78);border:1px solid var(--border);min-width:0;max-width:100%;overflow:hidden;">
            ${renderCover({ url: cand.cover_url, title: cand.name, w: 32, h: 48, radius: 5, kind: "author" })}
            <div style="flex:1;min-width:0;overflow:hidden;">
              <div style="font-weight:700;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cand.name)}</div>
              <div style="font-size:0.72rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">📚 ${escapeHtml(samples)}</div>
            </div>
            ${already
              ? `<span style="font-size:0.73rem;color:#34D399;font-weight:700;flex-shrink:0;">✓ Suivi</span>`
              : `<button type="button" class="btn btn-primary" style="padding:5px 10px;font-size:0.75rem;flex-shrink:0;" onclick="window.selectRadarAuthorToFollow(${idx})">+ Suivre</button>`
            }
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderReleasesRadarHtml(resultsEl) {
  if (!state.radarData && !state.radarLoading && !state.radarError) {
    window.loadReleasesRadar(false);
  }

  const r = state.radarData || { upcoming: [], recent: [], tracked_authors: [], tracked_sagas_count: 0 };
  const qRel = String(state.libSearch || "").toLowerCase().trim();
  const matchesRelQuery = (it) => {
    if (!qRel) return true;
    return (
      String(it.title || "").toLowerCase().includes(qRel) ||
      String(it.author || "").toLowerCase().includes(qRel) ||
      String(it.series_name || "").toLowerCase().includes(qRel) ||
      String(it.reason || "").toLowerCase().includes(qRel) ||
      (Array.isArray(it.genres) && it.genres.some((g) => String(g || "").toLowerCase().includes(qRel)))
    );
  };
  const upcoming = (r.upcoming || []).filter(matchesRelQuery);
  const recent = (r.recent || []).filter(matchesRelQuery);
  const trackedAuthors = r.tracked_authors || [];

  resultsEl.innerHTML = `
    <div class="card" style="padding:12px;margin-bottom:12px;background:rgba(99,102,241,0.1);border-color:rgba(129,140,248,0.35);min-width:0;max-width:100%;overflow:hidden;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div style="min-width:0;flex:1;">
          <div style="font-weight:800;font-size:0.92rem;color:var(--primary-light);">📅 Radar des Sorties VF</div>
          <div style="font-size:0.76rem;color:var(--muted);margin-top:2px;">
            Veille sur tes sagas commencées (${r.tracked_sagas_count || 0}) et tes auteurs suivis (${trackedAuthors.length}).
          </div>
        </div>
        <button type="button" class="btn" style="padding:6px 10px;font-size:0.76rem;flex-shrink:0;" onclick="window.loadReleasesRadar(true)" ${state.radarLoading ? "disabled" : ""}>
          ${state.radarLoading ? "⏳ Scan..." : "🔄 Actualiser"}
        </button>
      </div>

      <details style="margin-top:8px;min-width:0;max-width:100%;" ${state.radarManageOpen ? "open" : ""} ontoggle="state.radarManageOpen = this.open">
        <summary style="cursor:pointer;font-size:0.76rem;font-weight:700;color:var(--primary-light);">
          🔔 Gérer mes auteurs suivis (${trackedAuthors.length})
        </summary>
        <div style="margin-top:8px;min-width:0;max-width:100%;overflow:hidden;">
          <input type="search" id="radar-follow-input" value="${escapeHtml(state.radarAuthorQuery || "")}" placeholder="🔍 Chercher un auteur à suivre (ex: Sanderson, Maas, Dabos…)" oninput="window.onRadarAuthorSearchInput(this.value)" style="margin-bottom:8px;" />
          <div id="radar-author-suggestions" style="min-width:0;max-width:100%;overflow:hidden;"></div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${trackedAuthors.map((a) => `
              <span class="meta-tag" style="gap:5px;padding:4px 9px;max-width:100%;">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🔔 ${escapeHtml(a.name)}</span>
                <span style="cursor:pointer;color:#FCA5A5;font-weight:800;flex-shrink:0;" title="Ne plus suivre cet auteur" onclick="window.removeRadarAuthor('${escapeJsAttr(a.name)}')">✕</span>
              </span>
            `).join("") || `<span style="font-size:0.75rem;color:var(--muted);">Aucun auteur suivi pour l'instant — recherche un auteur ci-dessus ou touche « 🔔 Suivre » depuis la fiche d'un livre.</span>`}
          </div>
        </div>
      </details>
    </div>

    ${state.radarLoading && !state.radarData ? `
      <div class="card" style="text-align:center;padding:28px 16px;">
        <span class="mini-spinner" style="width:20px;height:20px;"></span>
        <div style="font-size:0.84rem;color:var(--muted);margin-top:10px;">Analyse des précommandes et nouveautés VF sur Apple Books…</div>
      </div>
    ` : ""}

    ${state.radarError ? `
      <div class="card" style="border-color:rgba(239,68,68,0.4);color:#FCA5A5;font-size:0.82rem;">
        ⚠️ ${escapeHtml(state.radarError)}
      </div>
    ` : ""}

    ${!state.radarLoading || state.radarData ? `
      ${upcoming.length > 0 ? `
        <div style="font-weight:800;font-size:0.88rem;color:#FBBF24;margin:6px 0 8px;">⏳ À paraître & Précommandes VF (${upcoming.length})</div>
        ${upcoming.map((it, i) => renderRadarCardHtml(it, i, "up")).join("")}
      ` : ""}

      ${recent.length > 0 ? `
        <div style="font-weight:800;font-size:0.88rem;color:#38BDF8;margin:12px 0 8px;">🆕 Suites de sagas & Sorties récentes manquantes (${recent.length})</div>
        ${recent.map((it, i) => renderRadarCardHtml(it, i, "rec")).join("")}
      ` : ""}

      ${upcoming.length === 0 && recent.length === 0 && !state.radarLoading && !state.radarError ? `
        <div class="card" style="text-align:center;padding:26px 16px;color:var(--muted);font-size:0.84rem;">
          Aucune nouvelle parution VF non possédée détectée pour le moment.<br/>
          <span style="font-size:0.76rem;">Tu peux rechercher et suivre tes auteurs favoris dans « 🔔 Gérer mes auteurs suivis » !</span>
        </div>
      ` : ""}
    ` : ""}
  `;

  if (state.radarAuthorQuery && state.radarAuthorQuery.trim().length >= 2) {
    renderRadarAuthorSuggestionsBox();
  }
}

let radarAuthorSearchTimer = null;
let radarAuthorSearchSeq = 0;

window.onRadarAuthorSearchInput = function (val) {
  state.radarAuthorQuery = val;
  state.radarManageOpen = true;
  if (radarAuthorSearchTimer) clearTimeout(radarAuthorSearchTimer);
  const q = String(val || "").trim();
  if (q.length < 2) {
    state.radarAuthorSearching = false;
    state.radarAuthorSuggestions = [];
    renderRadarAuthorSuggestionsBox();
    return;
  }
  const seq = ++radarAuthorSearchSeq;
  state.radarAuthorSearching = true;
  renderRadarAuthorSuggestionsBox();
  radarAuthorSearchTimer = setTimeout(async () => {
    try {
      const authors = await searchAppleAuthorsClient(q, state.books);
      if (seq !== radarAuthorSearchSeq) return;
      state.radarAuthorSuggestions = Array.isArray(authors) ? authors : [];
    } catch {
      if (seq !== radarAuthorSearchSeq) return;
      state.radarAuthorSuggestions = [];
    } finally {
      if (seq === radarAuthorSearchSeq) {
        state.radarAuthorSearching = false;
        renderRadarAuthorSuggestionsBox();
      }
    }
  }, 220);
};

window.selectRadarAuthorToFollow = async function (idx) {
  const cand = (state.radarAuthorSuggestions || [])[idx];
  if (!cand || !cand.name) return;
  state.radarAuthorQuery = "";
  state.radarAuthorSuggestions = [];
  state.radarManageOpen = true;
  await window.setAuthorFollowed(cand.name, true, cand.artist_id || null);
  await window.loadReleasesRadar(true);
};

window.loadReleasesRadar = async function (force = false) {
  if (state.radarLoading) return;
  state.radarLoading = true;
  state.radarError = "";
  if (state.libViewMode === "releases") renderLibraryResultsOnly();
  try {
    // Exécuté directement depuis le navigateur sur Apple Books FR (`access-control-allow-origin: *`)
    // pour éviter tout blocage Akamai sur les IP datacenter Cloudflare Workers !
    // Si les auteurs suivis changent pendant le chargement, on recommence : sinon la sortie du nouvel auteur serait perdue
    const followedNow = () => JSON.stringify((state.radarPrefs && state.radarPrefs.followed_authors) || []);
    let res;
    let asked;
    do {
      asked = followedNow();
      res = await computeAppleReleasesRadarClient(state.books, state.radarPrefs);
    } while (asked !== followedNow());
    state.radarError = res.warning || "";
    state.radarData = {
      upcoming: res.upcoming || [],
      recent: res.recent || [],
      tracked_authors: res.tracked_authors || [],
      tracked_sagas_count: res.tracked_sagas_count || 0
    };
  } catch (e) {
    state.radarError = e.message || "Impossible de charger le radar des sorties.";
  } finally {
    state.radarLoading = false;
    if (state.libViewMode === "releases") renderLibraryResultsOnly();
  }
};

window.addRadarReleaseToLibrary = async function (key, targetStatus = "Wishlist") {
  if (!state.radarData) return;
  const all = [...(state.radarData.upcoming || []), ...(state.radarData.recent || [])];
  const item = all.find((x) => x.key === key);
  if (!item) return;
  setSyncStatus(true, "Ajout...");
  try {
    const added = await apiCall("add_book", {
      _keepRadar: true,
      title: item.title,
      author: item.author,
      series_name: item.series_name || null,
      series_volume: item.series_volume || null,
      publication_year: item.publication_year || new Date().getFullYear(),
      page_count: 320,
      format: "Broché",
      genres: item.genres || [],
      fantasy_subgenres: item.fantasy_subgenres || [],
      tags: item.tags || [],
      cover_url: item.cover_url || null,
      status: targetStatus
    });
    if (added && added.id && item.summary) window.setCachedSummary(added.id, item.summary, "Apple Books");
    if (state.radarData) {
      state.radarData.upcoming = (state.radarData.upcoming || []).filter((x) => x.key !== key);
      state.radarData.recent = (state.radarData.recent || []).filter((x) => x.key !== key);
    }
    await window.syncFromServer();
  } catch (e) {
    setSyncStatus(false, "Erreur");
    toast(e.message, "error");
  }
};

window.hideRadarRelease = async function (key) {
  if (!key) return;
  const prefs = state.radarPrefs || { followed_authors: [], muted_authors: [], hidden_keys: [] };
  if (!prefs.hidden_keys.includes(key)) prefs.hidden_keys.push(key);
  state.radarPrefs = prefs;
  if (state.radarData) {
    state.radarData.upcoming = (state.radarData.upcoming || []).filter((x) => x.key !== key);
    state.radarData.recent = (state.radarData.recent || []).filter((x) => x.key !== key);
  }
  saveLocalCache();
  renderLibraryResultsOnly();
  await apiCall("save_radar_prefs", prefs);
};

window.removeRadarAuthor = async function (name) {
  state.radarManageOpen = true;
  await window.setAuthorFollowed(name, false);
  await window.loadReleasesRadar(true);
};

function renderLibraryResultsOnly() {
  const resultsEl = document.getElementById("lib-results-box");
  if (!resultsEl) return;
  if (state.libViewMode === "sagas") {
    renderSagasResultsHtml(resultsEl);
    return;
  }
  if (state.libViewMode === "releases") {
    renderReleasesRadarHtml(resultsEl);
    return;
  }
  if (state.libViewMode === "notes") {
    renderNotesCarnetHtml(resultsEl);
    return;
  }
  const curMonth = localMonthKey(new Date());

  let filtered = state.books.filter((b) => {
    const st = normalizeBookStatus(b.status);
    if (state.libFilter === "En cours") return st === "En cours";
    if (state.libFilter === "À lire") return st === "Bibliothèque" && (!state.libPalOnly || b.pal_month === curMonth);
    if (state.libFilter === "Terminé") return st === "Terminé";
    if (state.libFilter === "Wishlist") return st === "Wishlist";
    if (state.libFilter === "DNF") return st === "DNF";
    if (state.libFilter === "🤝 Prêtés") return Boolean((b.loaned_to || "").trim());
    return true;
  });

  if (state.libGenre && state.libGenre !== "Tous") {
    const gTarget = state.libGenre.toLowerCase();
    filtered = filtered.filter((b) => (b.genres || []).some((g) => g.toLowerCase() === gTarget));
  }

  if (state.libSubgenre && state.libSubgenre !== "Tous") {
    const target = state.libSubgenre.toLowerCase();
    filtered = filtered.filter((b) =>
      (b.fantasy_subgenres || []).some((s) => s.toLowerCase() === target)
    );
  }

  if (state.libTrope && state.libTrope !== "Tous") {
    const tTarget = state.libTrope.toLowerCase();
    filtered = filtered.filter((b) =>
      (b.tags || []).some((t) => t.toLowerCase() === tTarget)
    );
  }

  if (state.libSearch.trim()) {
    const q = state.libSearch.toLowerCase().trim();
    filtered = filtered.filter(
      (b) =>
        (b.title || "").toLowerCase().includes(q) ||
        (b.author || "").toLowerCase().includes(q) ||
        (b.series_name || "").toLowerCase().includes(q) ||
        (b.fantasy_subgenre || "").toLowerCase().includes(q) ||
        (b.genres || []).some((g) => g.toLowerCase().includes(q)) ||
        (b.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }

  // Tri de la bibliothèque
  filtered = [...filtered].sort((a, b) => {
    if (state.libSort === "finished") {
      return String(b.finished_at || "").localeCompare(String(a.finished_at || "")) || (Number(b.id) - Number(a.id));
    }
    if (state.libSort === "rating") {
      return (Number(b.rating_global || 0) - Number(a.rating_global || 0)) || (Number(b.id) - Number(a.id));
    }
    if (state.libSort === "pages_desc") {
      return (Number(b.page_count || 0) - Number(a.page_count || 0));
    }
    if (state.libSort === "pages_asc") {
      return (Number(a.page_count || 0) - Number(b.page_count || 0));
    }
    if (state.libSort === "title") {
      return String(a.title || "").localeCompare(String(b.title || ""), "fr");
    }
    if (state.libSort === "author") {
      return String(a.author || "").localeCompare(String(b.author || ""), "fr");
    }
    return Number(b.id) - Number(a.id);
  });

  const cardsHtml = filtered
    .map((b) => {
      const st = normalizeBookStatus(b.status);
      const col = STATUS_COLORS[st] || "#64748B";
      const totP = Math.max(Number(b.page_count || 1), 1);
      const pct = bookProgress(b).pct;
      const cover = renderCover({ url: b.cover_url, title: b.title, w: 64, h: 96, radius: 8 });
      const rating = b.rating_global ? `<span style="color:#FBBF24;font-size:0.78rem;font-weight:700;flex-shrink:0;">⭐ ${Number(b.rating_global).toFixed(2).replace(/\.?0+$/, "")}/5</span>` : "";
      const pendingTag = b.pending ? `<span class="pending-tag" title="Ajouté sans connexion : sera envoyé au retour du réseau">en attente</span>` : "";
      const series = b.series_name
        ? `<div style="font-size:0.75rem;color:var(--primary-light);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.series_name)}${b.series_volume ? ` • T.${b.series_volume}` : ""}</div>`
        : "";
      const subgLine = (b.fantasy_subgenres && b.fantasy_subgenres.length > 0)
        ? `<div style="font-size:0.71rem;color:#E879F9;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">✨ ${escapeHtml(b.fantasy_subgenres.join(" • "))}</div>`
        : "";
      const rereadTag = Array.isArray(b.read_history) && b.read_history.length > 0
        ? `<span style="margin-left:5px;font-size:0.68rem;font-weight:700;color:#38BDF8;">🔁 ×${b.read_history.length + (st === "Terminé" ? 1 : 0)}</span>`
        : "";
      const loanLine = (b.loaned_to || "").trim()
        ? `<div style="font-size:0.71rem;color:#FBBF24;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">🤝 Prêté à ${escapeHtml(b.loaned_to)}${b.loaned_at ? ` (${b.loaned_at.split("-").reverse().slice(0, 2).join("/")})` : ""}</div>`
        : "";
      const isMag = isMagazineFormat(b.format);
      const isGraphic = isGraphicSeriesFormat(b.format);
      const magIssues = Array.isArray(b.magazine_issues) ? b.magazine_issues : [];
      const magDone = magIssues.filter((i) => i.status === "Terminé").length;
      const magInProg = magIssues.filter((i) => i.status === "En cours");
      const magHs = magIssues.filter((i) => i.is_hs).length;
      const magRel = isMag ? computeMagazineReleaseStatus(b) : { active: false };
      const magRelBadge = magRel.status === "suspect"
        ? `<span class="status-badge" style="background:rgba(244,63,94,0.18);color:#FB7185;border:1px solid rgba(244,63,94,0.5);margin-left:4px;">⚠️ N° ${magRel.suspectNumber} ? (actuel ~${magRel.currentEstNum})</span>`
        : (magRel.status === "due"
          ? `<span class="status-badge" style="background:rgba(245,158,11,0.2);color:#FBBF24;border:1px solid rgba(245,158,11,0.55);margin-left:4px;">🔔 ${magRel.nextNumber ? `N° ${magRel.nextNumber} ?` : "Nouveau n° ?"}</span>`
          : (magRel.status === "up_to_date"
            ? `<span class="status-badge" style="background:rgba(52,211,153,0.16);color:#34D399;border:1px solid rgba(52,211,153,0.45);margin-left:4px;">✅ À jour</span>`
            : ""));
      const graphicInProgLbl = magInProg.length > 0
        ? ` • ${magInProg[0].is_hs ? `HS ${magInProg[0].number}` : `T.${magInProg[0].number}`} en cours`
        : "";
      const footer = isMag
        ? `<div style="font-size:0.72rem;color:#FBBF24;margin-top:4px;">📰 ${magIssues.length} numéro(s)${magIssues.length > 0 ? ` • ${magDone} lu(s)${magInProg.length ? ` • ${magInProg.length} en cours` : ""}${magHs ? ` • ${magHs} HS` : ""}` : " — touche pour gérer"}</div>`
        : (isGraphic
          ? `<div style="font-size:0.72rem;color:#E879F9;margin-top:4px;">🗯️ ${magIssues.length} tome(s)${magIssues.length > 0 ? ` • ${magDone} lu(s)${graphicInProgLbl}${magHs ? ` • ${magHs} HS` : ""}` : " — touche pour gérer les tomes"}</div>`
          : (st === "En cours"
            ? `<div class="progress-track" style="height:5px;margin-top:7px;"><div class="progress-fill" style="width:${pct}%"></div></div>
               <div style="font-size:0.72rem;color:var(--muted);margin-top:3px;">${escapeHtml(bookProgress(b).label)} (${pct}%)</div>`
            : `<div style="font-size:0.72rem;color:var(--muted);margin-top:4px;">${totP} p.${b.pal_month ? ` • 🎯 PAL ${formatMonthYearFrench(b.pal_month)}` : ""}</div>`));

      return `
        <div class="lib-card" onclick="window.openBookDetailModal(${b.id}, '${isMag || isGraphic ? "issues" : "info"}')">
          ${cover}
          <div style="flex:1;min-width:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;gap:4px;">
              <div style="display:flex;flex-wrap:wrap;gap:3px;align-items:center;min-width:0;">
                <span class="status-badge" style="background:${col}22;color:${col};border:1px solid ${col}55;">${escapeHtml(st)}</span>
                ${rereadTag}${magRelBadge}${pendingTag}
              </div>
              ${rating}
            </div>
            <div style="font-weight:700;font-size:0.95rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.title)}</div>
            <div style="font-size:0.8rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.author)}</div>
            ${series}
            ${subgLine}
            ${loanLine}
            ${footer}
          </div>
        </div>
      `;
    })
    .join("");

  // Livres affichés (filtres, recherche et ordre compris) : c'est ce que le bouton « Partager » propose
  state.libShareIds = filtered.map((b) => b.id);
  const showPickerHint = ["Tous", "À lire"].includes(state.libFilter);
  // La PAL du mois est un sous-ensemble de « À lire » : simple pastille dans cette vue, seulement s'il y en a une
  const palCount = state.books.filter((b) => normalizeBookStatus(b.status) === "Bibliothèque" && b.pal_month === curMonth).length;
  const palToggle = state.libFilter === "À lire" && (palCount > 0 || state.libPalOnly)
    ? `<button type="button" class="pill ${state.libPalOnly ? "active" : ""}" aria-pressed="${Boolean(state.libPalOnly)}" style="padding:5px 11px;font-size:0.78rem;" onclick="window.toggleLibPalOnly()">Ma PAL du mois (${palCount})</button>`
    : "";
  resultsEl.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
      <span style="font-size:0.85rem;color:var(--muted);"><b>${filtered.length}</b> livre(s)</span>
      ${filtered.length > 0 ? `<button type="button" class="btn lib-share-btn" onclick="window.openLibraryShare()">${icon("share", { size: 14 })} Partager</button>` : ""}
      ${palToggle}
      ${showPickerHint ? `<button class="btn" style="padding:5px 10px;font-size:0.75rem;color:var(--primary-light);border-color:rgba(129,140,248,0.4);" onclick="window.openPalPickerModal(true)">🎲 Que lire maintenant ?</button>` : ""}
    </div>
    <div class="lib-grid">
      ${cardsHtml || `<div style="text-align:center;color:var(--muted);padding:30px;">Aucun livre ne correspond à tes filtres.</div>`}
    </div>
  `;
  autoProbeMissingMagazineAnchors(filtered);
}

function renderLibraryView() {
  const el = document.getElementById("view-library");
  const isBooksMode = state.libViewMode === "books";
  const isSagas = state.libViewMode === "sagas";
  const isReleases = state.libViewMode === "releases";
  const isNotes = state.libViewMode === "notes";
  const hasLoaned = state.books.some((b) => Boolean((b.loaned_to || "").trim()));
  const pills = ["Tous", "En cours", "À lire", ...(hasLoaned ? ["🤝 Prêtés"] : []), "Terminé", "Wishlist", "DNF"];
  const sagaCount = new Set(
    state.books
      .map((b) => (isGraphicSeriesFormat(b.format) ? (b.series_name || b.title || "") : (b.series_name || "")).trim().toLowerCase())
      .filter(Boolean)
  ).size;
  const activeAdvCount =
    (state.libSort !== "recent" ? 1 : 0) +
    (state.libGenre !== "Tous" ? 1 : 0) +
    (state.libSubgenre !== "Tous" ? 1 : 0) +
    (state.libTrope !== "Tous" ? 1 : 0);

  // Tropes réellement présents dans la bibliothèque (+ liste officielle)
  const usedTropes = Array.from(
    new Set(
      state.books.flatMap((b) => Array.isArray(b.tags) ? b.tags.map((t) => t.trim()).filter(Boolean) : [])
    )
  ).sort((a, b) => a.localeCompare(b, "fr"));
  const tropeOptions = usedTropes.length > 0 ? usedTropes : VALID_BOOK_TROPES;

  if (!document.getElementById("lib-search-input")) {
    el.innerHTML = `
      <div id="lib-mode-switch"></div>
      <div id="lib-toolbar-row" style="display:flex;gap:6px;margin-bottom:10px;">
        <input type="search" id="lib-search-input" aria-label="Rechercher dans ma bibliothèque" placeholder="Titre, auteur, saga, trope…" value="${escapeHtml(state.libSearch)}" oninput="window.setLibSearch(this.value)" />
        <button id="lib-adv-btn" class="btn" style="padding:10px 12px;flex-shrink:0;font-size:0.8rem;" onclick="window.toggleLibAdv()">Filtres</button>
      </div>
      <div id="lib-adv-box"></div>
      <div id="lib-pills-box" class="tabs-grid tabs-4" role="group" aria-label="Filtrer par statut"></div>
      <div id="lib-results-box"></div>
    `;
  } else {
    const searchInput = document.getElementById("lib-search-input");
    if (searchInput && document.activeElement !== searchInput && searchInput.value !== state.libSearch) {
      searchInput.value = state.libSearch;
    }
  }

  const modeSwitchEl = document.getElementById("lib-mode-switch");
  if (modeSwitchEl) {
    modeSwitchEl.innerHTML = `
      <div class="mode-toggle mode-toggle-4" style="margin-bottom:10px;">
        <button class="mode-btn ${isBooksMode ? "active-focus" : ""}" onclick="window.setLibViewMode('books')">
          Livres (${state.books.length})
        </button>
        <button class="mode-btn ${isSagas ? "active-focus" : ""}" onclick="window.setLibViewMode('sagas')">
          Sagas (${sagaCount})
        </button>
        <button class="mode-btn ${isReleases ? "active-focus" : ""}" onclick="window.setLibViewMode('releases')">
          Sorties
        </button>
        <button class="mode-btn ${isNotes ? "active-focus" : ""}" onclick="window.setLibViewMode('notes')">
          Citations
        </button>
      </div>
    `;
  }

  const toolbarRow = document.getElementById("lib-toolbar-row");
  if (toolbarRow) toolbarRow.style.display = "flex";

  const searchInputEl = document.getElementById("lib-search-input");
  if (searchInputEl) {
    searchInputEl.placeholder = isNotes
      ? "Chercher dans mes notes, citations et critiques…"
      : isReleases
      ? "Filtrer les sorties par titre, auteur ou saga…"
      : (isSagas
        ? "Rechercher une saga, une série ou un auteur…"
        : "Titre, auteur, saga, trope…");
  }

  const advBtn = document.getElementById("lib-adv-btn");
  if (advBtn) {
    advBtn.style.display = isBooksMode ? "inline-flex" : "none";
    advBtn.innerHTML = `${icon("filter", { size: 16 })} ${activeAdvCount > 0 ? `Filtres (${activeAdvCount})` : "Trier"}`;
    advBtn.style.borderColor = activeAdvCount > 0 ? "var(--primary-light)" : "";
    advBtn.style.color = activeAdvCount > 0 ? "var(--primary-light)" : "";
  }

  const advEl = document.getElementById("lib-adv-box");
  if (advEl) {
    advEl.innerHTML = (isBooksMode && state.libAdvOpen) ? `
      <div class="card" style="padding:12px;margin-bottom:10px;">
        <div class="grid-2">
          <div>
            <label style="margin-top:0;">↕️ Trier par</label>
            <select onchange="window.setLibSort(this.value)">
              <option value="recent" ${state.libSort === "recent" ? "selected" : ""}>Ajout récent</option>
              <option value="finished" ${state.libSort === "finished" ? "selected" : ""}>Date de fin de lecture</option>
              <option value="rating" ${state.libSort === "rating" ? "selected" : ""}>Meilleure note (★)</option>
              <option value="pages_desc" ${state.libSort === "pages_desc" ? "selected" : ""}>Pages (décroissant)</option>
              <option value="pages_asc" ${state.libSort === "pages_asc" ? "selected" : ""}>Pages (croissant)</option>
              <option value="title" ${state.libSort === "title" ? "selected" : ""}>Titre (A → Z)</option>
              <option value="author" ${state.libSort === "author" ? "selected" : ""}>Auteur (A → Z)</option>
            </select>
          </div>
          <div>
            <label style="margin-top:0;">📚 Genre principal</label>
            <select onchange="window.setLibGenre(this.value)">
              <option value="Tous" ${state.libGenre === "Tous" ? "selected" : ""}>Tous les genres</option>
              ${MAIN_GENRES.map((g) => `<option value="${escapeHtml(g)}" ${state.libGenre === g ? "selected" : ""}>${escapeHtml(g)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="grid-2" style="margin-top:8px;">
          <div>
            <label style="margin-top:0;">✨ Sous-genre</label>
            <select onchange="window.setLibSubgenre(this.value)">
              <option value="Tous" ${state.libSubgenre === "Tous" ? "selected" : ""}>Tous les sous-genres</option>
              ${(state.libGenre !== "Tous" ? getSubgenresForGenres(state.libGenre) : ALL_SUBGENRES).map((s) => `<option value="${escapeHtml(s)}" ${state.libSubgenre === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
            </select>
          </div>
          <div>
            <label style="margin-top:0;">🏷️ Trope / Tag</label>
            <select onchange="window.setLibTrope(this.value)">
              <option value="Tous" ${state.libTrope === "Tous" ? "selected" : ""}>Tous les tropes</option>
              ${tropeOptions.map((t) => `<option value="${escapeHtml(t)}" ${state.libTrope === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
            </select>
          </div>
        </div>
        ${activeAdvCount > 0 ? `
          <button class="btn" style="width:100%;margin-top:10px;padding:7px;font-size:0.76rem;" onclick="window.resetLibFilters()">
            ↺ Réinitialiser le tri et les filtres
          </button>
        ` : ""}
      </div>
    ` : "";
  }

  const pillsEl = document.getElementById("lib-pills-box");
  if (pillsEl) {
    // Libellés courts à l'écran ; la valeur du filtre reste inchangée
    const PILL_LABELS = { "Terminé": "Lus", "DNF": "Abandonnés", "🤝 Prêtés": "Prêtés" };
    pillsEl.style.display = isBooksMode ? "grid" : "none";
    pillsEl.innerHTML = pills
      .map(
        (p) =>
          `<button class="pill ${state.libFilter === p ? "active" : ""}" aria-pressed="${state.libFilter === p}" onclick="window.setLibFilter('${escapeJsAttr(p)}')">${escapeHtml(PILL_LABELS[p] || p)}</button>`
      )
      .join("");
  }

  renderLibraryResultsOnly();
}

window.setLibViewMode = function (mode) {
  state.libViewMode = ["sagas", "releases", "notes"].includes(mode) ? mode : "books";
  renderLibraryView();
};

window.toggleLibPalOnly = function () {
  state.libPalOnly = !state.libPalOnly;
  renderLibraryResultsOnly();
};

window.setLibFilter = function (f) {
  state.libFilter = f;
  renderLibraryView();
};

window.setLibSearch = function (q) {
  state.libSearch = q;
  renderLibraryResultsOnly();
};

window.toggleLibAdv = function () {
  state.libAdvOpen = !state.libAdvOpen;
  renderLibraryView();
};

window.setLibSort = function (s) {
  state.libSort = s;
  renderLibraryView();
};

window.setLibGenre = function (g) {
  state.libGenre = g;
  state.libSubgenre = "Tous";
  renderLibraryView();
};

window.setLibSubgenre = function (s) {
  state.libSubgenre = s;
  renderLibraryView();
};

window.setLibTrope = function (t) {
  state.libTrope = t;
  renderLibraryView();
};

window.resetLibFilters = function () {
  state.libSort = "recent";
  state.libGenre = "Tous";
  state.libSubgenre = "Tous";
  state.libTrope = "Tous";
  renderLibraryView();
};


// ==========================================
// CARNET : toutes mes notes, citations et critiques, avec recherche
// ==========================================
const CARNET_TYPES = ["Tous", "Citation", "Commentaire", "Personnage", "Théorie", "Critique"];

/** Entrées du carnet : notes et citations, plus les critiques finales des livres. */
function carnetEntries() {
  const booksById = Object.fromEntries(state.books.map((b) => [b.id, b]));
  const notes = (state.notes || []).map((n) => {
    const b = booksById[Number(n.book_id)] || {};
    return {
      kind: "note", id: n.id, type: n.note_type || "Commentaire", text: n.content || "", bookId: Number(n.book_id),
      title: b.title || n.book_title || "", author: b.author || "", page: n.page_number, chapter: n.chapter_number,
      date: n.created_at || ""
    };
  });
  const reviews = state.books
    .filter((b) => String(b.final_review || "").trim())
    .map((b) => ({ kind: "review", id: `review-${b.id}`, type: "Critique", text: b.final_review, bookId: b.id, title: b.title, author: b.author || "", date: b.finished_at || "" }));
  return [...notes, ...reviews].sort((x, y) => String(y.date).localeCompare(String(x.date)));
}

function renderNotesCarnetHtml(el) {
  const all = carnetEntries();
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const terms = String(state.libSearch || "").trim().split(/\s+/).filter((t) => t.length >= 2);
  const type = state.libNotesType || "Tous";
  const list = all.filter((e) => {
    if (type !== "Tous" && e.type !== type) return false;
    if (terms.length === 0) return true;
    const hay = norm(`${e.text} ${e.title} ${e.author} ${e.type}`);
    return terms.every((t) => hay.includes(norm(t)));
  });
  const counts = Object.fromEntries(CARNET_TYPES.map((t) => [t, t === "Tous" ? all.length : all.filter((e) => e.type === t).length]));
  el.innerHTML = `
    <div class="carnet-types" role="group" aria-label="Filtrer par type">
      ${CARNET_TYPES.filter((t) => t === "Tous" || counts[t] > 0).map((t) => `
        <button type="button" class="pill ${type === t ? "active" : ""}" aria-pressed="${type === t}" onclick="window.setCarnetType('${t}')">${t}${counts[t] ? ` (${counts[t]})` : ""}</button>
      `).join("")}
    </div>
    ${list.length === 0
      ? `<div class="empty-state" style="padding:26px 12px;text-align:center;color:var(--muted);">
          ${all.length === 0
            ? "Ton carnet est vide. Ajoute des citations ou des réflexions depuis la fiche d'un livre (onglet Notes), elles apparaîtront ici."
            : "Rien ne correspond à ta recherche."}
        </div>`
      : `<div class="carnet-list">
          ${list.map((e) => `
            <article class="carnet-item ${e.type === "Citation" ? "is-quote" : ""}">
              <p class="carnet-text">${window.STATOME_TEXT.highlightHtml(e.text, terms)}</p>
              <div class="carnet-meta">
                <span class="carnet-type">${escapeHtml(e.type)}</span>
                <button type="button" class="link-btn" onclick="window.openBookDetailModal(${e.bookId}, '${e.kind === "review" ? "eval" : "notes"}')">${window.STATOME_TEXT.highlightHtml(e.title, terms)}</button>
                ${e.page ? `<span>p. ${e.page}${e.chapter ? ` · ch. ${e.chapter}` : ""}</span>` : ""}
                <span class="carnet-actions">
                  ${e.kind === "note" ? `
                    <button type="button" class="btn btn-icon-sm" aria-label="Modifier" onclick="window.openEditNoteModal('${escapeJsAttr(String(e.id))}', 'carnet')">${icon("edit", { size: 14 })}</button>
                    <button type="button" class="btn btn-icon-sm" aria-label="Créer une carte citation" onclick="window.exportQuoteStory('${escapeJsAttr(String(e.id))}')">${icon("share", { size: 14 })}</button>` : ""}
                </span>
              </div>
            </article>
          `).join("")}
        </div>`}
  `;
}

window.setCarnetType = function (t) {
  state.libNotesType = CARNET_TYPES.includes(t) ? t : "Tous";
  renderLibraryResultsOnly();
};

window.hideRadarRelease = window.guardAction(window.hideRadarRelease, "Sortie non masquée");
