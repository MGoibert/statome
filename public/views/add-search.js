/**
 * StaTome — Ajout : recherche (auto-complétion Apple Books / serveur), revues, doublons et enrichissement de la fiche.
 * Scripts classiques à portée globale partagée avec views/add-book.js et views/scanner.js.
 */
let extAutocompleteTimer = null;
let extAutocompleteSeq = 0;

window.setQuickAddFormat = function (fmt) {
  state.quickFormatChoice = fmt;
  state.addDraft.format = fmt;
  if (isMagazineFormat(fmt) && !state.addDraft.genres) {
    state.addDraft.genres = "Presse & Magazines";
  } else if (isGraphicSeriesFormat(fmt)) {
    if (!state.addDraft.genres) {
      state.addDraft.genres = "Manga / BD & Graphique";
    }
    if (!state.addDraft.title && Number(state.addDraft.page_count) === 320) {
      state.addDraft.page_count = 192;
      const pEl = document.getElementById("add-pages");
      if (pEl) pEl.value = 192;
    }
  }
  const sel = document.getElementById("add-format");
  if (sel) sel.value = fmt;
  const audioRow = document.getElementById("add-audio-dur-row");
  if (audioRow) audioRow.style.display = isAudioFormat(fmt) ? "block" : "none";
  const magRow = document.getElementById("add-mag-issues-row");
  if (magRow) magRow.style.display = isMagazineFormat(fmt) ? "block" : "none";
  const graphicRow = document.getElementById("add-graphic-issues-row");
  if (graphicRow) graphicRow.style.display = isGraphicSeriesFormat(fmt) ? "block" : "none";
  const seriesRow = document.getElementById("add-series-row");
  if (seriesRow) seriesRow.style.display = isIssueTrackedFormat(fmt) ? "none" : "grid";
  const titleLbl = document.getElementById("add-title-label");
  if (titleLbl) titleLbl.textContent = isGraphicSeriesFormat(fmt) ? "Nom de la série *" : (isMagazineFormat(fmt) ? "Nom de la revue *" : "Titre *");
  const pagesLbl = document.getElementById("add-pages-label");
  if (pagesLbl) pagesLbl.textContent = isGraphicSeriesFormat(fmt) ? "Pages / tome (réf.)" : "Pages *";
  document.querySelectorAll(".quick-fmt-pill").forEach((btn) => {
    const bFmt = btn.getAttribute("data-fmt");
    btn.classList.toggle("active", bFmt === fmt);
  });
  // Si une recherche est déjà saisie dans la barre, relancer l'autocomplete dans le nouveau mode (ex: regroupement par série BD/Manga)
  if ((state.extSearchQuery || "").trim().length >= 3) {
    window.onExtSearchInput(state.extSearchQuery);
  }
};

window.onAddFormatChange = function () {
  window.syncAddDraft();
  const fmt = state.addDraft.format;
  state.quickFormatChoice = (isEbookFormat(fmt) || isAudioFormat(fmt) || isIssueTrackedFormat(fmt)) ? fmt : null;
  renderAddView();
};

function setAddEnrichBanner(text) {
  state.enrichLoadingText = text || "";
  const banner = document.getElementById("add-enrich-banner");
  const txtEl = document.getElementById("add-enrich-banner-text");
  if (banner) banner.style.display = state.enrichLoadingText ? "flex" : "none";
  if (txtEl) txtEl.textContent = state.enrichLoadingText;
}

window.useEstimatedLatestMagIssue = function (num) {
  state.addDraft.magazine_issues_raw = String(num);
  const inp = document.getElementById("add-mag-issues-raw");
  if (inp) inp.value = String(num);
};

async function resolveAddDraftMagazineLatest() {
  const d = state.addDraft;
  if (d.format !== "Magazine / Revue" || !String(d.title || "").trim()) {
    d.magazine_est_current_num = null;
    d.magazine_est_current_label = "";
    d.magazine_ref_number = null;
    d.magazine_ref_date = "";
    return;
  }
  const anchor = await fetchLatestMagazineAnchorClient(d.title.trim());
  if (!anchor) {
    d.magazine_est_current_num = null;
    d.magazine_est_current_label = "";
    d.magazine_ref_number = null;
    d.magazine_ref_date = "";
    return;
  }
  if (!String(d.cover_url || "").trim() && anchor.coverUrl) {
    d.cover_url = anchor.coverUrl;
  }
  if (!anchor.refNumber) {
    d.magazine_est_current_num = null;
    d.magazine_est_current_label = "";
    d.magazine_ref_number = null;
    d.magazine_ref_date = "";
    return;
  }
  const freq = d.magazine_frequency || "monthly";
  const refVal = isMonthlyGranularityFreq(freq) ? anchor.refMonth : anchor.refDateIso;
  d.magazine_ref_number = anchor.refNumber;
  d.magazine_ref_date = refVal;
  const est = computeMagazineReleaseStatus({
    format: "Magazine / Revue",
    magazine_frequency: freq,
    magazine_ref_number: anchor.refNumber,
    magazine_last_release_date: refVal,
    magazine_issues: []
  });
  d.magazine_est_current_num = est.currentEstNum || anchor.refNumber;
  d.magazine_est_current_label = est.currentEstLabel || formatFrenchMonthYear(anchor.refMonth);
}

function renderAutocompleteBox() {
  const box = document.getElementById("ext-autocomplete-box");
  if (!box) return;
  if (state.autocompleteLoading) {
    box.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;padding:9px 11px;border-radius:10px;background:rgba(99,102,241,0.12);border:1px solid rgba(99,102,241,0.35);font-size:0.8rem;color:var(--primary-light);">
        <span class="mini-spinner"></span>
        <span>Recherche de suggestions en cours...</span>
      </div>
    `;
    return;
  }
  const items = state.autocompleteResults || [];
  if (items.length === 0) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = `
    <div style="display:grid;grid-template-columns:minmax(0,1fr);gap:6px;padding-top:4px;">
      ${items.map((r, idx) => `
        <div onclick="window.pickAutocompleteSuggestion(${idx})" style="cursor:pointer;display:flex;gap:10px;align-items:center;padding:7px 9px;border-radius:10px;background:rgba(15,23,42,0.72);border:1px solid var(--border);">
          ${renderCover({ url: r.cover_url, title: r.title, w: 36, h: 54, radius: 5 })}
          <div style="flex:1;min-width:0;">
            <div style="font-weight:700;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${r.is_grouped_graphic_series ? "🗯️ " : ""}${escapeHtml(r.title)}</div>
            <div style="font-size:0.75rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${r.is_grouped_graphic_series ? `<span style="color:#E879F9;font-weight:600;">Série BD/Manga</span> • ` : ""}${escapeHtml(r.author || "Auteur inconnu")}${!r.is_grouped_graphic_series && r.series_name ? ` • ${escapeHtml(r.series_name)}${r.series_volume ? ` #${r.series_volume}` : ""}` : ""}${r.popularity_score ? ` • ⭐ ${r.popularity_score}` : ""}
            </div>
          </div>
          <span style="color:var(--primary-light);font-weight:700;font-size:0.76rem;flex-shrink:0;">Choisir</span>
        </div>
      `).join("")}
    </div>
  `;
}

const looksFrenchText = window.STATOME_TEXT.looksFrenchTitle;

function extractGraphicSeriesBaseInfo(rawTitle = "") {
  const s = String(rawTitle || "").trim();
  const volM =
    s.match(/(?:\btome|\bvol(?:ume)?\.?|\bt\.?\s*|#)\s*(\d{1,3})\b/i) ||
    s.match(/[-:,–—]\s*(\d{1,3})\b/) ||
    s.match(/\s+(\d{1,3})$/);
  const volNum = volM ? parseInt(volM[1], 10) : null;
  let base = s
    .replace(/\s*\((?:[ée]dition[^)]*|manga|bd|comics|tome\s*\d+[^)]*|vol\.?\s*\d+[^)]*)\)\s*/gi, " ")
    .replace(/\s*[-:,–—]?\s*\b(?:tome|vol(?:ume)?|livre|partie|t\.?|n°)\s*\d+.*$/i, "")
    .replace(/\s*#\s*\d+.*$/i, "")
    .replace(/\s*[-–—:]\s*\d{1,3}(?:\s*[-–—:].*)?$/i, "")
    .replace(/\s+\d{1,3}$/i, "")
    .replace(/\s*[-:,–—]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (base.length < 2) base = s;
  return { baseTitle: base, volNum };
}

// Un résultat est pertinent s'il contient la plupart des mots tapés (titre ou auteur) ; évite les livres sans rapport
function suggestionMatchesQuery(item, queryStr, ratio = 0.6) {
  const tokens = normStr(queryStr).split(" ").filter((t) => t.length >= 3 && t !== "tome");
  if (!tokens.length) return true;
  const hay = normStr(`${item.title || ""} ${item.author || ""}`);
  const hits = tokens.filter((t) => hay.includes(t)).length;
  return hits / tokens.length >= ratio;
}

function keepRelevantSuggestions(items, queryStr) {
  const good = (items || []).filter((it) => suggestionMatchesQuery(it, queryStr));
  return good.length ? good : (items || []).slice(0, 3);
}

function groupGraphicSeriesSuggestions(items = [], queryStr = "") {
  const qNorm = normStr(queryStr);
  const byKey = new Map();
  for (const it of items) {
    if (!it || !it.title) continue;
    const { baseTitle, volNum } = extractGraphicSeriesBaseInfo(it.title);
    const bNorm = normStr(baseTitle);
    if (bNorm.length < 2) continue;
    const authLast = normStr(it.author || "").split(" ").pop() || "";
    const key = `${bNorm}|${authLast}`;
    const isVol1 = volNum === 1;
    const exactMatchBonus = bNorm === qNorm ? 30 : (bNorm.startsWith(qNorm) ? 12 : 0);
    const rankScore =
      exactMatchBonus +
      (isVol1 ? 25 : (volNum && volNum <= 3 ? 10 : 0)) +
      (it.is_fr ? 8 : 0) +
      (it.summary ? 4 : 0) +
      Number(it._score || 0);

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        ...it,
        title: baseTitle,
        series_name: baseTitle,
        series_volume: null,
        format: "Série Manga / BD / Comics",
        detected_format: "Série Manga / BD / Comics",
        genres: ["Manga / BD & Graphique"],
        is_grouped_graphic_series: true,
        _bestVol: volNum || 9999,
        _groupScore: rankScore
      });
    } else {
      // Préférer la couverture & le résumé du Tome 1 (ou du plus petit tome)
      const betterVol = volNum !== null && volNum < existing._bestVol;
      if (betterVol && it.cover_url) existing.cover_url = it.cover_url;
      if ((betterVol || !existing.summary) && it.summary) existing.summary = it.summary;
      if (!existing.popularity_score && it.popularity_score) existing.popularity_score = it.popularity_score;
      if (rankScore > existing._groupScore) existing._groupScore = rankScore;
      if (betterVol) existing._bestVol = volNum;
    }
  }
  // Une série sans auteur est fusionnée dans la même série quand elle est connue avec un auteur
  const all = Array.from(byKey.values());
  const hasAuth = (e) => e.author && !/^auteur inconnu$/i.test(String(e.author).trim());
  const withAuthor = new Map();
  for (const e of all) if (hasAuth(e)) withAuthor.set(normStr(e.title), e);
  const merged = [];
  for (const e of all) {
    const twin = !hasAuth(e) ? withAuthor.get(normStr(e.title)) : null;
    if (twin) {
      if (!twin.cover_url && e.cover_url) twin.cover_url = e.cover_url;
      if (!twin.summary && e.summary) twin.summary = e.summary;
      if (e._groupScore > twin._groupScore) twin._groupScore = e._groupScore;
    } else {
      merged.push(e);
    }
  }
  return merged.sort((a, b) => b._groupScore - a._groupScore);
}

async function fetchAppleBooksFrClient(q, limit = 10) {
  try {
    const qLower = String(q || "").toLowerCase();
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=fr&media=ebook&limit=${limit}`;
    const resp = await fetch(url);
    if (!resp.ok) return [];
    const json = await resp.json();
    const items = (json && json.results) || [];
    return items
      .map((it, idx) => {
        const rawTitle = String(it.trackName || "").trim();
        if (!rawTitle) return null;
        if (/^(?:résumé|resume|fiche de lecture|analyse complète|summary of|study guide)\b/i.test(rawTitle)) return null;
        // Exclure les chapitres / épisodes numériques isolés (ex: "L'Attaque des Titans - Chapitre 115")
        if (!/\b(?:chapitre|chapter|épisode|episode)\b/i.test(qLower) && /\b(?:chapitre|chapter|ch\.|épisode|episode)\s*\d+\b/i.test(rawTitle)) {
          return null;
        }
        // Exclure les spin-offs / artbooks / guides parasites sauf si demandés explicitement
        if (
          !/\b(?:doors|color walk|databook|fanbook|artbook|character book|guide|anime comics|coffret|intégrale)\b/i.test(qLower) &&
          /\b(?:doors!?|color walk|databook|fanbook|artbook|character book|anime comics|guide officiel)\b/i.test(rawTitle)
        ) {
          return null;
        }
        const cleanedRaw = rawTitle
          .replace(/\s*\((?:Enhanced Edition|Édition enrichie|Edition enrichie|French Edition|Édition française)\)\s*/gi, " ")
          .replace(/\s+/g, " ")
          .trim();
        let author = String(it.artistName || "").trim();
        if (author.includes(" & ") && Array.isArray(it.artistIds) && it.artistIds.length > 1) {
          author = author.split(" & ")[0].trim();
        }
        const rawArt = String(it.artworkUrl100 || "");
        const cover = rawArt ? rawArt.replace(/100x100bb/i, "400x400bb") : "";
        const rating = Number(it.averageUserRating || 0) > 0 ? Math.round(Number(it.averageUserRating) * 100) / 100 : null;
        const ratingCnt = Number(it.userRatingCount || 0);
        const descSample = String(it.description || "").slice(0, 260);
        const isFrTitle = looksFrenchText(cleanedRaw);
        const isFrEdition = isFrTitle || looksFrenchText(descSample);
        const score =
          (isFrEdition ? 6 : 0) +
          (isFrTitle ? 2 : 0) +
          (ratingCnt > 0 ? Math.min(8, Math.log10(ratingCnt + 1) * 2.5) : 0) +
          (rating ? 2 : 0) +
          (cover ? 1 : 0) +
          Math.max(0, (limit - idx) * 0.35);
        const cleanDesc = cleanFrenchSummary(it.description || "");
        const appleGenres = Array.isArray(it.genres)
          ? it.genres.map((g) => String(g || "").trim()).filter((g) => g && !/^(?:livres?|books?)$/i.test(g))
          : [];
        return {
          title: cleanedRaw,
          author,
          cover_url: cover,
          isbn: "",
          popularity_score: rating,
          popularity_count: ratingCnt || null,
          popularity_source: rating ? "Apple Books" : "",
          page_count: null,
          series_name: "",
          series_volume: null,
          summary: cleanDesc && isFrenchSummaryText(cleanDesc) ? cleanDesc : "",
          apple_genres: appleGenres,
          is_fr: isFrEdition,
          _score: score
        };
      })
      .filter(Boolean)
      .sort((a, b) => b._score - a._score);
  } catch {
    return [];
  }
}

window.onExtSearchInput = function (val) {
  state.extSearchQuery = val;
  const q = String(val || "").trim();
  if (extAutocompleteTimer) clearTimeout(extAutocompleteTimer);
  const looksLikeUrl = /^https?:\/\//i.test(q) || /\b(?:amazon|audible|kobo|fnac|goodreads)\.[a-z]{2,}\//i.test(q);
  const looksLikeIsbn = /^\d[\d\s-]{8,16}[\dXx]$/.test(q);
  if (q.length < 3 || looksLikeUrl || looksLikeIsbn) {
    state.autocompleteLoading = false;
    state.autocompleteResults = [];
    renderAutocompleteBox();
    return;
  }
  const seq = ++extAutocompleteSeq;
  state.autocompleteLoading = true;
  renderAutocompleteBox();
  extAutocompleteTimer = setTimeout(async () => {
    try {
      // Mode Magazine / Revue : on interroge uniquement la BnF périodiques pour afficher LA fiche-revue unique (pas 150 numéros)
      if (state.addDraft.format === "Magazine / Revue") {
        const apiRes = await apiCall("quick_autocomplete", { q, format: "Magazine / Revue" }).catch(() => ({ suggestions: [] }));
        if (seq !== extAutocompleteSeq) return;
        state.autocompleteLoading = false;
        state.autocompleteResults = (apiRes && apiRes.suggestions) || [];
        renderAutocompleteBox();
        return;
      }

      // Mode Série Manga / BD / Comics : regrouper les résultats par SÉRIE (1 seule ligne par série, sans chapitres ni doublons de tomes)
      if (isGraphicSeriesFormat(state.addDraft.format)) {
        // Apple Books ne connaît pas toutes les séries : on interroge toujours aussi le serveur (BnF, Google Books, Open Library)
        const [appleItemsRaw, appleTome1Raw, apiRes] = await Promise.all([
          fetchAppleBooksFrClient(q, 25),
          fetchAppleBooksFrClient(`${q} Tome 1`, 8),
          apiCall("quick_autocomplete", { q }).catch(() => ({ suggestions: [] }))
        ]);
        if (seq !== extAutocompleteSeq) return;
        const appleAll = [...appleTome1Raw, ...appleItemsRaw].filter((it) => suggestionMatchesQuery(it, q));
        const serverAll = keepRelevantSuggestions((apiRes && apiRes.suggestions) || [], q);
        const grouped = groupGraphicSeriesSuggestions([...serverAll, ...appleAll], q);
        state.autocompleteLoading = false;
        state.autocompleteResults = grouped.slice(0, 6);
        renderAutocompleteBox();
        return;
      }

      const appleItems = await fetchAppleBooksFrClient(q);
      if (seq !== extAutocompleteSeq) return;
      const appleFr = appleItems.filter((x) => x.is_fr);

      let serverItems = [];
      // Optimisation : on n'appelle le Worker (BnF / Google Books) qu'en renfort si Apple Books FR renvoie < 3 résultats
      if (appleFr.length < 3) {
        const apiRes = await apiCall("quick_autocomplete", { q }).catch(() => ({ suggestions: [] }));
        if (seq !== extAutocompleteSeq) return;
        serverItems = (apiRes && apiRes.suggestions) || [];
      }

      const merged = [];
      const seen = new Set();
      const normKey = (it) =>
        `${String(it.title || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "").slice(0, 28)}|${String(it.author || "").toLowerCase().split(/\s+/).pop() || ""}`;
      const pushUnique = (item) => {
        const k = normKey(item);
        if (seen.has(k)) return;
        seen.add(k);
        merged.push(item);
      };
      // 1. Éditions françaises populaires (Apple Books FR en direct du navigateur)
      for (const a of appleFr) pushUnique(a);
      // 2. Renfort serveur (BnF / Google Books / Open Library) uniquement si besoin
      for (const s of serverItems.filter((x) => x.is_fr || looksFrenchText(x.title))) pushUnique(s);
      for (const s of serverItems) pushUnique(s);
      for (const a of appleItems) pushUnique(a);

      state.autocompleteLoading = false;
      state.autocompleteResults = merged.slice(0, 6);
      renderAutocompleteBox();
    } catch {
      if (seq === extAutocompleteSeq) {
        state.autocompleteLoading = false;
        renderAutocompleteBox();
      }
    }
  }, 300);
};

window.onExtSearchPaste = function (event) {
  const pasted = (event.clipboardData || window.clipboardData)?.getData("text") || "";
  if (/^https?:\/\//i.test(pasted.trim()) || /\b(?:amazon|audible|kobo|fnac|goodreads)\.[a-z]{2,}\//i.test(pasted)) {
    setTimeout(() => window.runExternalSearch(), 60);
  }
};

function normalizeDupTitle(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^(?:magazine|revue|mensuel|trimestriel|hebdomadaire)\s+/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function extractCoreDupTitle(str) {
  const s = normalizeDupTitle(str)
    .replace(/\b(?:tome|livre|vol|volume|partie|part|episode|n)\s*\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

// Raison du dernier doublon détecté (affichée dans la fenêtre de confirmation)
let lastDuplicateReason = "";

function containsWholeWords(haystack, needle) {
  if (!needle) return false;
  return (` ${haystack} `).includes(` ${needle} `);
}

function findExistingLibraryDuplicate(title, isbn, seriesName = "", seriesVolume = null) {
  const normT = normalizeDupTitle(title);
  const coreT = extractCoreDupTitle(title);
  const normS = normalizeDupTitle(seriesName);
  const volNum = seriesVolume !== null && seriesVolume !== undefined && seriesVolume !== "" ? Number(seriesVolume) : null;
  const cleanIsbn = String(isbn || "").replace(/[^0-9xX]/g, "").toUpperCase();
  lastDuplicateReason = "";
  const hit = (reason) => { lastDuplicateReason = reason; return true; };
  return (state.books || []).find((b) => {
    if (cleanIsbn.length >= 8) {
      const bIsbn = String(b.isbn || "").replace(/[^0-9xX]/g, "").toUpperCase();
      if (bIsbn && bIsbn === cleanIsbn) return hit("même ISBN");
    }
    const bNormT = normalizeDupTitle(b.title);
    if (normT.length >= 2 && bNormT === normT) return hit("même titre");

    const bVol = b.series_volume !== null && b.series_volume !== undefined && b.series_volume !== "" ? Number(b.series_volume) : null;

    // Même saga + même numéro de tome (ex: "Harry Potter" tome 1)
    if (normS.length >= 4 && volNum !== null && bVol === volNum) {
      const bNormS = normalizeDupTitle(b.series_name);
      if (bNormS.length >= 4 && (bNormS === normS || containsWholeWords(bNormS, normS) || containsWholeWords(normS, bNormS))) {
        return hit(`même série (« ${b.series_name} ») et même tome ${volNum}`);
      }
    }

    // Titre principal contenu dans l'autre (ex: "La Voie des rois" vs "Les Archives de Roshar, Tome 1 : La Voie des rois"),
    // seulement si les numéros de tome sont connus des deux côtés et identiques, ou inconnus des deux
    const bCoreT = extractCoreDupTitle(b.title);
    const minLen = Math.min(coreT.length, bCoreT.length);
    const sameVol = volNum === bVol;
    if (sameVol && minLen >= 10 && (containsWholeWords(coreT, bCoreT) || containsWholeWords(bCoreT, coreT))) {
      return hit("titre très proche");
    }
    return false;
  }) || null;
}

window.openDuplicateExistingBook = function (bookId, detectedIssue, detectedPages = null) {
  window.closeModal();
  const b = state.books.find((x) => x.id === Number(bookId));
  if (!b) return;
  const isTracked = isIssueTrackedFormat(b.format);
  window.openBookDetailModal(b.id, isTracked ? "issues" : "info");
  if (isTracked && detectedIssue) {
    const numInp = document.getElementById("mag-add-num");
    const hsChk = document.getElementById("mag-add-hs");
    const pagesInp = document.getElementById("mag-add-pages");
    const rawN = String(detectedIssue);
    if (/^hs\b/i.test(rawN)) {
      if (hsChk) hsChk.checked = true;
      if (numInp) numInp.value = rawN.replace(/^hs\s*/i, "").trim();
    } else if (numInp) {
      numInp.value = rawN;
    }
    if (pagesInp && detectedPages && Number(detectedPages) > 0) {
      pagesInp.value = Number(detectedPages);
    }
  }
};

window.allowDuplicateAddOnce = function (normTitle) {
  state.confirmedDupTitle = normTitle || "";
  window.closeModal();
};

function showDuplicateBookPopup(existing, detectedIssueNumber = "", detectedPages = null) {
  if (!existing) return;
  const isMag = isMagazineFormat(existing.format);
  const isGraphic = isGraphicSeriesFormat(existing.format);
  const issueCount = Array.isArray(existing.magazine_issues) ? existing.magazine_issues.length : 0;
  const safeIssue = escapeJsAttr(String(detectedIssueNumber || ""));
  const safeNorm = escapeJsAttr(normalizeDupTitle(existing.title));
  const pagesArg = detectedPages && Number(detectedPages) > 0 ? Number(detectedPages) : "null";
  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;">
      <h3 style="margin:0;color:#FBBF24;">⚠️ Déjà dans ta bibliothèque</h3>
      <button class="btn" style="padding:4px 10px;" aria-label="Fermer" onclick="window.closeModal()">✕</button>
    </div>
    <div style="background:rgba(15,23,42,0.6);border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:12px;">
      <div style="font-weight:700;font-size:0.95rem;">${escapeHtml(existing.title)}</div>
      <div style="font-size:0.8rem;color:var(--muted);margin-top:2px;">
        ${escapeHtml(existing.author || "")} • ${escapeHtml(existing.format || "")} • <b>${escapeHtml(existing.status || "")}</b>
        ${isMag ? ` • 📰 ${issueCount} numéro(s)` : (isGraphic ? ` • 🗯️ ${issueCount} tome(s)` : "")}
      </div>
    </div>
    <div style="font-size:0.82rem;color:var(--muted);margin-bottom:12px;">
      ${isGraphic
        ? (detectedIssueNumber
          ? `Cette série est déjà dans ta bibliothèque ! Veux-tu ouvrir sa fiche pour ajouter le tome <b>${escapeHtml(detectedIssueNumber)}</b>${detectedPages ? ` (${Number(detectedPages)} p.)` : ""} ?`
          : "Cette série Manga / BD existe déjà. Veux-tu ouvrir sa fiche pour gérer ses tomes ?")
        : (isMag
          ? (detectedIssueNumber
            ? `Veux-tu ouvrir la fiche existante pour y ajouter le numéro <b>${escapeHtml(detectedIssueNumber)}</b>, ou créer quand même une nouvelle fiche ?`
            : "Cette revue existe déjà. Veux-tu ouvrir sa fiche pour gérer ses numéros, ou créer quand même un doublon ?")
          : "Ce livre est déjà enregistré. Veux-tu ouvrir sa fiche existante ou continuer l'ajout malgré tout ?")}
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button type="button" class="btn btn-primary" onclick="window.openDuplicateExistingBook(${existing.id}, '${safeIssue}', ${pagesArg})">
        ${isGraphic ? "🗯️ Ouvrir la série & ajouter ce tome" : (isMag ? "📰 Ouvrir la fiche de la revue" : "📖 Ouvrir la fiche existante")}
      </button>
      <button type="button" class="btn" onclick="window.allowDuplicateAddOnce('${safeNorm}')">
        ➕ Ajouter quand même (créer une nouvelle entrée)
      </button>
    </div>
  `);
}

/**
 * Fusionne la réponse d'enrichissement avec ce que l'utilisateur vient de choisir :
 * une réponse vide ou plus pauvre ne remplace jamais le titre, l'auteur ou la couverture déjà affichés.
 */
function mergeEnrichedWithDraft(best, item, useDraft = true) {
  const d = useDraft ? state.addDraft : {};
  const pick = (a, b) => (a !== null && a !== undefined && a !== "" ? a : b);
  const chosenTitle = (item && item.title) || d.title || "";
  let title = pick(best.title, chosenTitle);
  // Si la source renvoie un titre tronqué (« Harry Potter » pour « Harry Potter à l'école des sorciers »), garder le titre choisi
  const nBest = normStr(title);
  const nChosen = normStr(chosenTitle);
  if (nChosen.length > nBest.length && nChosen.includes(nBest) && !best.series_name) title = chosenTitle;
  return {
    ...best,
    title,
    author: pick(best.author, pick(item && item.author, d.author)),
    cover_url: pick(best.cover_url, pick(item && item.cover_url, d.cover_url)),
    page_count: pick(best.page_count, pick(item && item.page_count, d.page_count)),
    publisher: pick(best.publisher, d.publisher),
    series_name: pick(best.series_name, pick(item && item.series_name, d.series_name)),
    series_volume: pick(best.series_volume, pick(item && item.series_volume, d.series_volume)),
    genres: Array.isArray(best.genres) && best.genres.length > 0 ? best.genres : (d.genres || ""),
    popularity_score: pick(best.popularity_score, pick(item && item.popularity_score, d.popularity_score)),
    popularity_count: pick(best.popularity_count, pick(item && item.popularity_count, d.popularity_count)),
    popularity_source: pick(best.popularity_source, pick(item && item.popularity_source, d.popularity_source))
  };
}

/**
 * Cherche en arrière-plan la note de communauté (Apple Books, Open Library) et la met dans la fiche en cours,
 * sauf si l'utilisateur ou la source en ont déjà fourni une fiable.
 */
async function fillDraftCommunityRating() {
  const d = state.addDraft;
  const title = (d.title || "").trim();
  if (!title || Number(d.popularity_count) >= 20) return;
  const snapshot = `${title}|${d.author}`;
  try {
    const r = await window.STATOME_UTILS.fetchCommunityRatingClient(title, d.author, d.isbn);
    // La fiche a changé pendant la recherche, ou l'utilisateur a saisi une note : ne rien écraser
    const cur = state.addDraft;
    if (!r || `${(cur.title || "").trim()}|${cur.author}` !== snapshot) return;
    if (cur.popularity_score !== "" && cur.popularity_score !== null && !cur.popularity_source) return;
    cur.popularity_score = r.value;
    cur.popularity_count = r.count;
    cur.popularity_source = r.source;
    const input = document.getElementById("add-pop");
    if (input) input.value = r.value;
  } catch {}
}

/**
 * Garantit que la fiche reste affichée, quoi qu'il arrive : si aucune source n'a répondu, on garde le code
 * scanné ou le texte cherché et on invite à compléter à la main (au lieu de faire disparaître le formulaire).
 */
function ensureDraftVisible(queryText = "", warnings = []) {
  const d = state.addDraft;
  if ((d.title || "").trim()) {
    state.scanNotFound = "";
    return false;
  }
  state.addFormManualOpen = true;
  const q = String(queryText || "").trim();
  const isCode = /^\d[\d\s-]{8,16}[\dXx]$/.test(q);
  const isCodeOrUrl = /^https?:\/\//i.test(q) || isCode;
  if (q && !isCodeOrUrl) d.title = q;
  state.scanNotFound = isCode ? q.replace(/[^0-9Xx]/g, "") : "";
  // Diagnostic réservé à l'administrateur : pourquoi les sources n'ont rien renvoyé
  const user = getAuthUser();
  if (user && user.admin && Array.isArray(warnings) && warnings.some((w) => w.startsWith("google_books"))) {
    const errW = warnings.find((w) => w.startsWith("google_books_error"));
    const why = warnings.includes("google_books_no_key")
      ? "aucune clé API configurée (GOOGLE_BOOKS_API_KEY) : le quota anonyme de Google est épuisé"
      : (warnings.includes("google_books_quota")
        ? "quota de la clé atteint"
        : `erreur de Google (${(errW || "").split(":")[1] || "motif inconnu"}) : vérifie la clé et ses restrictions`);
    toast(`Admin : Google Books indisponible, ${why}.`, "error", 9000);
  } else if (!isCode) {
    toast("Aucune information trouvée : vérifie la fiche et complète-la.", "info", 5500);
  }
  return true;
}

/** Depuis un code introuvable : passer à la recherche par titre en gardant le code scanné. */
window.searchByTitleKeepingCode = async function () {
  const code = state.scanNotFound || state.lastScannedCode || state.addDraft.isbn || "";
  await window.setAddMode("search");
  state.lastScannedCode = code;
  state.extSearchQuery = "";
  renderAddView();
  const input = document.getElementById("ext-search-q");
  if (input) {
    input.placeholder = "Titre du livre scanné";
    input.focus();
  }
};

window.pickAutocompleteSuggestion = async function (idx) {
  const item = (state.autocompleteResults || [])[idx];
  if (!item) return;
  const addGen = state.addGen || 0;
  state.autocompleteLoading = false;
  state.autocompleteResults = [];
  state.confirmedDupTitle = "";
  state.scanNotFound = "";
  state.addDraft.magazine_est_current_num = null;
  state.addDraft.magazine_est_current_label = "";
  state.addDraft.magazine_ref_number = null;
  state.addDraft.magazine_ref_date = "";
  renderAutocompleteBox();
  const isGroupedGraphic = Boolean(item.is_grouped_graphic_series || isGraphicSeriesFormat(state.addDraft.format));
  populateDraftFromMeta(item, {
    preserveGraphicSeries: isGroupedGraphic,
    lockedTitle: isGroupedGraphic ? extractGraphicSeriesBaseInfo(item.title).baseTitle : "",
    lockedAuthor: isGroupedGraphic && item.author ? item.author : "",
    clearIssuesRaw: isGroupedGraphic
  });
  renderAddView();
  forceSyncDraftToDom();
  // Si c'est une fiche-revue BnF déjà propre, ne pas l'écraser avec un enrichissement
  if (item.format === "Magazine / Revue") {
    state.extSearchQuery = item.title || "";
    setAddEnrichBanner("Recherche du dernier numéro paru...");
    await resolveAddDraftMagazineLatest();
    setAddEnrichBanner("");
    renderAddView();
    forceSyncDraftToDom();
    const existingMag = findExistingLibraryDuplicate(item.title, item.isbn);
    if (existingMag) showDuplicateBookPopup(existingMag, "");
    return;
  }
  const lockedGraphicTitle = isGroupedGraphic ? state.addDraft.title : "";
  const lockedGraphicAuthor = isGroupedGraphic ? state.addDraft.author : "";
  const fullQ = isGroupedGraphic
    ? (lockedGraphicAuthor ? `${lockedGraphicTitle} Tome 1 ${lockedGraphicAuthor}` : lockedGraphicTitle).trim()
    : `${item.title} ${item.author || ""}`.trim();
  const enrichQ = item.isbn ? item.isbn : fullQ;
  const preferredCover = item.cover_url && /mzstatic\.com/i.test(item.cover_url) ? item.cover_url : "";
  state.extSearchQuery = isGroupedGraphic ? lockedGraphicTitle : fullQ;
  setSyncStatus(true, "Enrichissement...");
  setAddEnrichBanner("Auto-complétion des informations en cours...");
  try {
    const appleHint = (item.summary || (item.apple_genres && item.apple_genres.length))
      ? { summary: item.summary || "", genres: item.apple_genres || [], cover_url: preferredCover }
      : null;
    const data = await apiCall("enrich_book", { q: enrichQ, apple_hint: appleHint });
    // La fiche a été ajoutée ou vidée pendant l'enrichissement : on n'y touche plus (sinon faux « déjà dans ta bibliothèque »)
    if ((state.addGen || 0) !== addGen) { setAddEnrichBanner(""); return; }
    if (data && data.best) {
      populateDraftFromMeta(mergeEnrichedWithDraft(data.best, item), {
        preserveGraphicSeries: isGroupedGraphic,
        lockedTitle: lockedGraphicTitle,
        lockedAuthor: lockedGraphicAuthor,
        clearIssuesRaw: isGroupedGraphic,
        summary: item.summary || ""
      });
      if (preferredCover) {
        state.addDraft.cover_url = preferredCover;
      } else if (!state.addDraft.cover_url && item.cover_url) {
        state.addDraft.cover_url = item.cover_url;
      }
    }
    if (state.addDraft.format === "Magazine / Revue") {
      setAddEnrichBanner("Détection du dernier numéro actuel de la revue...");
      await resolveAddDraftMagazineLatest();
    }
    setAddEnrichBanner("");
    setSyncStatus(false, "Synchronisé");
    renderAddView();
    forceSyncDraftToDom();
    const resolvedTitle = (data && data.best && data.best.title) || state.addDraft.title;
    const resolvedIsbn = (data && data.best && data.best.isbn) || state.addDraft.isbn;
    const existingDup = findExistingLibraryDuplicate(
      resolvedTitle,
      resolvedIsbn,
      state.addDraft.series_name,
      state.addDraft.series_volume
    );
    if (state.lastScannedCode) state.addDraft.isbn = state.lastScannedCode;
    fillDraftCommunityRating();
    if (existingDup) {
      showDuplicateBookPopup(
        existingDup,
        (data && data.best && data.best.detected_issue_number) || "",
        (data && data.best && data.best.page_count) || state.addDraft.page_count || null
      );
    }
  } catch (e) {
    if ((state.addGen || 0) !== addGen) { setAddEnrichBanner(""); return; }
    // L'enrichissement a échoué : on garde la fiche telle que choisie, à compléter à la main
    setAddEnrichBanner("");
    setSyncStatus(false, "Synchronisé");
    renderAddView();
    forceSyncDraftToDom();
    toast(`Informations complémentaires indisponibles${e && e.message ? ` (${e.status ? e.status + " : " : ""}${String(e.message).slice(0, 110)})` : ""} : vérifie la fiche et complète-la.`, "info", 7000);
  }
};

window.runExternalSearch = async function () {
  const qEl = document.getElementById("ext-search-q");
  const q = qEl ? qEl.value.trim() : "";
  if (!q) return;
  const addGen = state.addGen || 0;
  state.extSearchQuery = q;
  state.autocompleteLoading = false;
  state.autocompleteResults = [];
  state.confirmedDupTitle = "";
  renderAutocompleteBox();
  setSyncStatus(true, "Recherche...");
  setAddEnrichBanner("Recherche et auto-complétion en cours...");
  try {
    const isUrl = /^https?:\/\//i.test(q) || /\b(?:amazon|audible|kobo|fnac|goodreads)\.[a-z]{2,}\//i.test(q);
    const isCode = /^\d[\d\s-]{8,16}[\dXx]$/.test(q) || /^\d{4}-?\d{3}[\dX]$/i.test(q);

    if (state.addDraft.format === "Magazine / Revue" && !isCode && !isUrl) {
      const magRes = await apiCall("quick_autocomplete", { q, format: "Magazine / Revue" });
      const list = (magRes && magRes.suggestions) || [];
      state.searchResults = list;
      if (list[0]) {
        populateDraftFromMeta(list[0]);
        await resolveAddDraftMagazineLatest();
      }
      setAddEnrichBanner("");
      setSyncStatus(false, "Synchronisé");
      renderAddView();
      forceSyncDraftToDom();
      if (list[0]) {
        const existingMag = findExistingLibraryDuplicate(state.addDraft.title, state.addDraft.isbn);
        if (existingMag) showDuplicateBookPopup(existingMag, "");
      }
      return;
    }

    // Mode Série Manga / BD / Comics : résoudre la SÉRIE (pas un tome aléatoire ni un spin-off)
    const isGraphicMode = isGraphicSeriesFormat(state.addDraft.format) && !isUrl && !isCode;
    let queryForEnrich = q;
    let appleBest = null;
    let lockedGraphicTitle = "";
    let lockedGraphicAuthor = "";
    if (isGraphicMode) {
      const [appleItems, appleTome1] = await Promise.all([
        fetchAppleBooksFrClient(q, 25),
        fetchAppleBooksFrClient(`${q} Tome 1`, 8)
      ]);
      const grouped = groupGraphicSeriesSuggestions([...appleTome1, ...appleItems], q);
      appleBest = grouped[0] || null;
      if (appleBest) {
        lockedGraphicTitle = appleBest.title;
        lockedGraphicAuthor = appleBest.author || "";
        queryForEnrich = `${lockedGraphicTitle} Tome 1 ${lockedGraphicAuthor}`.trim();
      } else {
        lockedGraphicTitle = extractGraphicSeriesBaseInfo(q).baseTitle;
        queryForEnrich = `${lockedGraphicTitle} Tome 1`.trim();
      }
    } else if (!isUrl && !isCode) {
      const appleItems = await fetchAppleBooksFrClient(q);
      const appleFr = appleItems.filter((x) => x.is_fr);
      appleBest = appleFr[0] || appleItems[0] || null;
      if (appleBest && appleBest.title) {
        queryForEnrich = `${appleBest.title} ${appleBest.author || ""}`.trim();
      }
    }

    const appleHint = appleBest && (appleBest.summary || (appleBest.apple_genres && appleBest.apple_genres.length))
      ? { summary: appleBest.summary || "", genres: appleBest.apple_genres || [], cover_url: appleBest.cover_url || "" }
      : null;
    const data = await apiCall("enrich_book", { q: queryForEnrich, apple_hint: appleHint });
    state.searchResults = isGraphicMode ? [] : (data.results || []);
    if (data.best) {
      populateDraftFromMeta(mergeEnrichedWithDraft(data.best, appleBest, false), {
        preserveGraphicSeries: isGraphicMode,
        lockedTitle: lockedGraphicTitle,
        lockedAuthor: lockedGraphicAuthor,
        clearIssuesRaw: isGraphicMode,
        summary: (appleBest && appleBest.summary) || ""
      });
      if (appleBest && appleBest.cover_url && /mzstatic\.com/i.test(appleBest.cover_url)) {
        state.addDraft.cover_url = appleBest.cover_url;
      } else if (!state.addDraft.cover_url && appleBest && appleBest.cover_url) {
        state.addDraft.cover_url = appleBest.cover_url;
      }
      if (state.addDraft.format === "Magazine / Revue") {
        await resolveAddDraftMagazineLatest();
      }
    } else if (appleBest) {
      populateDraftFromMeta(appleBest, {
        preserveGraphicSeries: isGraphicMode,
        lockedTitle: lockedGraphicTitle,
        lockedAuthor: lockedGraphicAuthor,
        clearIssuesRaw: isGraphicMode
      });
    }
    ensureDraftVisible(q, data && data.warnings);
    setAddEnrichBanner("");
    setSyncStatus(false, "Synchronisé");
    renderAddView();
    forceSyncDraftToDom();
    fillDraftCommunityRating();
    if ((state.addGen || 0) !== addGen) return;
    const existingDup = findExistingLibraryDuplicate(
      state.addDraft.title,
      state.addDraft.isbn,
      state.addDraft.series_name,
      state.addDraft.series_volume
    );
    if (existingDup) {
      showDuplicateBookPopup(
        existingDup,
        (data && data.best && data.best.detected_issue_number) || "",
        (data && data.best && data.best.page_count) || state.addDraft.page_count || null
      );
    }
  } catch (e) {
    setAddEnrichBanner("");
    setSyncStatus(false, "Erreur");
    ensureDraftVisible(q);
    renderAddView();
    forceSyncDraftToDom();
  }
};

window.applyEnrichedBook = function (idx) {
  const r = state.searchResults[idx];
  if (!r) return;
  populateDraftFromMeta(r);
  renderAddView();
};
