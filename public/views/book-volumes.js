/**
 * StaTome — Fiche livre : tomes de séries manga / BD et numéros de revues.
 */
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

// ------------------------------------------
// Catalogue d'une série manga / BD : tomes parus, pages réelles, couvertures
// ------------------------------------------
const seriesLookups = new Map(); // bookId → promesse { volumes, published }
const VOLUMES_REFRESH_DAYS = 14;

function lookupSeries(book) {
  const key = Number(book.id);
  if (!seriesLookups.has(key)) {
    const p = apiCall("saga_volumes", { series_name: book.series_name || book.title, author: book.author || "", graphic: true })
      .then(async (res) => {
        const result = { volumes: (res && res.volumes) || [], published: (res && res.published) || null };
        if (result.volumes.length === 0) seriesLookups.delete(key); // on retentera
        await rememberPublished(key, result.published);
        return result;
      })
      .catch(() => { seriesLookups.delete(key); return null; });
    seriesLookups.set(key, p);
  }
  return seriesLookups.get(key);
}

async function rememberPublished(bookId, published) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book || !published) return;
  // Un relevé partiel (catalogue lent) ne fait jamais baisser le compte
  const data = { volumes_published: Math.max(published, Number(book.volumes_published || 0)), volumes_checked_at: localDateKey(new Date()) };
  const changed = data.volumes_published !== Number(book.volumes_published || 0) || data.volumes_checked_at !== book.volumes_checked_at;
  if (!changed) return;
  Object.assign(book, data);
  saveLocalCache();
  paintPublishedLine(book);
  await apiCall("update_book", { book_id: book.id, data }).catch(() => {});
}

/** Tomes du catalogue par numéro ; vide si la réponse tarde (l'ajout ne doit pas attendre). */
async function seriesVolumeMap(book, timeoutMs = 3500) {
  const res = await Promise.race([lookupSeries(book), new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs))]);
  const map = new Map();
  for (const ev of (res && res.volumes) || []) {
    if (ev.series_volume !== null && ev.series_volume !== undefined) map.set(Number(ev.series_volume), ev);
  }
  return map;
}

/** Pages, couverture et sous-titre d'un tome : ceux du catalogue, sinon une estimation signalée « ≈ ». */
function applyTomeData(book, issue, ev) {
  const real = ev && Number(ev.page_count) > 10 ? Number(ev.page_count) : null;
  if (real) {
    issue.page_count = real;
    issue.pages_estimated = false;
  } else if (!issue.page_count) {
    issue.page_count = Math.max(1, Number(book.page_count || 192));
    issue.pages_estimated = true;
  }
  issue.current_page = issue.status === "Terminé" ? issue.page_count : Number(issue.current_page || 0);
  issue.cover_url = issue.cover_url || (ev && ev.cover_url) || "";
  const sub = String((ev && ev.title) || "").trim();
  if (sub && !issue.title && ![book.title, book.series_name].some((t) => normStr(t || "") === normStr(sub))) issue.title = sub;
  return issue;
}

function newTome(number, status, extra = {}) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    number: String(number), is_hs: false, title: "", status,
    current_page: 0, cover_url: "", rating: null,
    finished_at: status === "Terminé" ? localDateKey(new Date()) : null,
    ...extra
  };
}

async function completeTome(book, issue) {
  if (issue.is_hs) return applyTomeData(book, issue, null);
  setSyncStatus(true, "Pages du tome...");
  const map = await seriesVolumeMap(book);
  return applyTomeData(book, issue, map.get(parseFloat(String(issue.number).replace(",", "."))));
}

/** Au-delà des tomes référencés : on demande, sans jamais bloquer (catalogue parfois en retard). */
async function confirmBeyondPublished(book, number) {
  const info = window.STATOME_SERIES.publishedInfo(book);
  const n = parseFloat(String(number).replace(",", "."));
  if (!info.known || isNaN(n) || Math.floor(n) <= info.known) return true;
  const why = info.source === "manual" ? `tu as indiqué ${info.known} tomes parus` : `le catalogue en référence ${info.known}`;
  return confirmDialog(`Le tome ${number} n'est pas encore référencé : ${why}. L'ajouter quand même ?`, { confirmLabel: "Ajouter" });
}

function refuseDuplicate(book, number, isSpecial) {
  if (!window.STATOME_SERIES.findIssue(book.magazine_issues, number, isSpecial)) return false;
  const what = isSpecial ? `Le hors-série ${number}` : (isGraphicSeriesFormat(book.format) ? `Le tome ${number}` : `Le numéro ${number}`);
  toast(`${what} est déjà dans ta liste.`, "error");
  return true;
}

function publishedLineHtml(book) {
  const info = window.STATOME_SERIES.publishedInfo(book);
  const read = (book.magazine_issues || []).filter((i) => !i.is_hs && i.status === "Terminé").length;
  const text = info.shown
    ? `<b>${read} lu${read > 1 ? "s" : ""}</b> · <b>${info.shown} paru${info.shown > 1 ? "s" : ""}</b> en français <span style="color:var(--muted);">(${info.source === "manual" ? "ta correction" : "d'après le catalogue BnF"})</span>`
    : `<span style="color:var(--muted);">Nombre de tomes parus inconnu</span>`;
  return `<span>${text}</span>
    <button type="button" class="btn" style="padding:3px 9px;font-size:0.72rem;" onclick="window.editSeriesPublished(${book.id})">${info.shown ? "Corriger" : "Indiquer"}</button>`;
}

function paintPublishedLine(book) {
  const el = document.getElementById("series-published-line");
  if (el && el.dataset.book === String(book.id)) el.innerHTML = publishedLineHtml(book);
}

/** Ligne « 6 lus · 19 parus » de la fiche ; relevé rafraîchi en arrière-plan s'il est ancien. */
window.seriesPublishedHtml = function (book) {
  const age = book.volumes_checked_at ? (Date.now() - new Date(book.volumes_checked_at).getTime()) / 86400000 : Infinity;
  if (age > VOLUMES_REFRESH_DAYS && navigator.onLine) setTimeout(() => lookupSeries(book), 0);
  return `<div id="series-published-line" data-book="${book.id}" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:0.76rem;margin-top:7px;">${publishedLineHtml(book)}</div>`;
};

window.editSeriesPublished = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const info = window.STATOME_SERIES.publishedInfo(book);
  const asked = await promptDialog("Laisse vide pour revenir au nombre relevé dans le catalogue.", {
    title: "Tomes parus en français", label: "Nombre de tomes", type: "number", value: info.shown ? String(info.shown) : ""
  });
  if (asked === null) return;
  const n = asked.trim() === "" ? null : parseInt(asked, 10);
  if (n !== null && !(n >= 1 && n <= 2000)) return toast("Saisis un nombre de tomes entre 1 et 2000.", "error");
  book.volumes_published_manual = n;
  saveLocalCache();
  paintPublishedLine(book);
  await apiCall("update_book", { book_id: book.id, data: { volumes_published_manual: n } });
};

/** Tomes restés à une pagination par défaut : ni saisie à la main, ni déjà tirée du catalogue. */
function hasDefaultPages(issue) {
  if (issue.is_hs || issue.pages_estimated === false) return false;
  return Boolean(issue.pages_estimated) || !issue.page_count || Number(issue.page_count) === 192;
}

/** Passe toutes les séries manga / BD au catalogue et ne remplace que les pages par défaut. */
window.completeMangaPages = async function () {
  if (!navigator.onLine) return toast("Pas de connexion : réessaie une fois en ligne.", "info");
  const targets = state.books.filter((b) => isGraphicSeriesFormat(b.format) && (b.magazine_issues || []).some(hasDefaultPages));
  if (targets.length === 0) return toast("Rien à compléter : tes tomes ont déjà leurs pages.", "success");
  const ok = await confirmDialog(
    `${targets.length} série(s) ont des tomes à 192 pages ou estimés. Seules ces pages-là seront remplacées par celles du catalogue ; celles que tu as corrigées ne bougent pas. Cela peut prendre une minute.`,
    { title: "Compléter les pages de mes mangas ?", confirmLabel: "Compléter" }
  );
  if (!ok) return;
  window.closeModal();
  let tomes = 0;
  let series = 0;
  let missed = 0;
  for (const [i, target] of targets.entries()) {
    setSyncStatus(true, `Pages des mangas ${i + 1}/${targets.length}…`);
    const res = await lookupSeries(target);
    if (!res || res.volumes.length === 0) { missed++; continue; }
    const book = state.books.find((b) => b.id === target.id);
    if (!book) continue;
    const byNum = new Map(res.volumes.map((v) => [Number(v.series_volume), v]));
    let changed = 0;
    const issues = (book.magazine_issues || []).map((iss) => {
      const ev = byNum.get(parseFloat(String(iss.number || "").replace(",", ".")));
      if (!hasDefaultPages(iss) || !ev || !(Number(ev.page_count) > 10)) return iss;
      const pages = Number(ev.page_count);
      changed++;
      return {
        ...iss, page_count: pages, pages_estimated: false,
        current_page: iss.status === "Terminé" ? pages : Math.min(pages, Number(iss.current_page || 0)),
        cover_url: iss.cover_url || ev.cover_url || ""
      };
    });
    if (changed === 0) continue;
    book.magazine_issues = issues;
    saveLocalCache();
    try {
      await apiCall("update_book", { book_id: book.id, data: { magazine_issues: issues } });
      tomes += changed;
      series++;
    } catch { missed++; }
  }
  await window.syncFromServer();
  toast(`${tomes} tome(s) complété(s) dans ${series} série(s).${missed ? ` ${missed} série(s) non vérifiée(s) : réessaie plus tard.` : ""}`, missed ? "info" : "success", 6000);
};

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
  if (refuseDuplicate(book, numStr, false)) return;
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
  if (refuseDuplicate(book, num, is_hs)) return;
  if (isGraphic && !is_hs && !(await confirmBeyondPublished(book, num))) return;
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
    // Pages saisies à la main : elles priment ; champ vide : celles du catalogue
    const typed = Number(document.getElementById("mag-add-pages")?.value || 0);
    if (typed > 0) {
      newItem.page_count = Math.round(typed);
      newItem.pages_estimated = false;
    }
    newItem.current_page = 0;
    newItem.cover_url = "";
    await completeTome(book, newItem);
    if (typed > 0) newItem.page_count = Math.round(typed);
    if (typed > 0) newItem.current_page = status === "Terminé" ? newItem.page_count : 0;
  }
  if (window.STATOME_SERIES.findIssue(book.magazine_issues, num, is_hs)) return; // double appui pendant la recherche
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
  if (isGraphic && !(await confirmBeyondPublished(book, to))) return;
  const issues = Array.isArray(book.magazine_issues) ? [...book.magazine_issues] : [];
  const added = [];
  for (let n = from; n <= to; n++) {
    if (window.STATOME_SERIES.findIssue(issues, n)) continue;
    added.push(newTome(n, status, { id: `${Date.now()}-${n}-${Math.random().toString(36).slice(2, 5)}`, ...(omitFinishDate ? { finished_at: null } : {}) }));
  }
  if (added.length === 0) return toast(isGraphic ? "Ces tomes sont déjà dans ta liste." : "Ces numéros sont déjà dans ta liste.", "error");
  if (isGraphic) {
    setSyncStatus(true, "Pages réelles des tomes...");
    const map = await seriesVolumeMap(book);
    for (const it of added) applyTomeData(book, it, map.get(Number(it.number)));
  }
  await persistMagIssues(bookId, issues.concat(added));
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
    seriesLookups.delete(Number(book.id));
    const res = await lookupSeries(book);
    if (!res) throw new Error("catalogue injoignable");
    const extVols = res.volumes;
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
      if (ev.page_count && Number(ev.page_count) > 10) iss.pages_estimated = false;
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
      await apiCall("update_book", { book_id: book.id, data: { magazine_issues: issues } });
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
  if (!book || !ev || refuseDuplicate(book, ev.series_volume, false)) return;
  const issue = applyTomeData(book, newTome(ev.series_volume, status, { finished_at: null }), ev);
  await persistMagIssues(bookId, [...(book.magazine_issues || []), issue]);
};

/** Boutons de la fiche d'une série : le tome à lire maintenant, et celui à ajouter. */
window.seriesTomeButtonsHtml = function (book) {
  const plan = window.STATOME_SERIES.tomePlan(book.magazine_issues);
  const n = escapeHtml(plan.next.number);
  const main = plan.next.kind === "continue"
    ? `<button class="btn btn-primary" onclick="window.continueSeries(${book.id})">${icon("play", { size: 15 })} Continuer le T.${n}</button>`
    : (plan.next.kind === "owned"
      ? `<button class="btn btn-primary" onclick="window.startGraphicTome(${book.id}, '${escapeJsAttr(String(plan.next.id))}')">${icon("play", { size: 15 })} Commencer le T.${n}</button>`
      : `<button class="btn btn-primary" onclick="window.addNextGraphicTomeWithStatus(${book.id}, 'En cours', '${escapeJsAttr(plan.next.number)}')">${icon("play", { size: 15 })} Commencer le T.${n}</button>`);
  const missing = plan.gaps.map(String).includes(plan.addNumber);
  return `${main}
    <button class="btn" onclick="window.addNextGraphicTomeWithStatus(${book.id}, 'À lire', '${escapeJsAttr(plan.addNumber)}')">${icon("plus", { size: 15 })} Ajouter le T.${escapeHtml(plan.addNumber)}${missing ? " (manquant)" : ""}</button>`;
};

window.continueSeries = function (bookId) {
  state.selectedBookId = Number(bookId);
  window.closeModal();
  window.switchTab("reading");
};

window.startGraphicTome = async function (bookId, issueId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const issues = (book.magazine_issues || []).map((i) => (String(i.id) === String(issueId) ? { ...i, status: "En cours" } : { ...i }));
  await persistMagIssues(bookId, issues, book.status !== "En cours" ? { status: "En cours" } : {}, { reopen: false });
  window.continueSeries(bookId);
};

window.addNextGraphicTomeWithStatus = async function (bookId, status, number = null) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const num = number || window.STATOME_SERIES.tomePlan(book.magazine_issues).addNumber;
  if (refuseDuplicate(book, num, false) || !(await confirmBeyondPublished(book, num))) return;
  const issue = await completeTome(book, newTome(num, status));
  if (refuseDuplicate(book, num, false)) return; // double appui pendant la recherche
  await persistMagIssues(bookId, [...(book.magazine_issues || []), issue]);
  toast(`Tome ${num} ajouté.`, "success");
};

/** Ajoute le tome suivant d'une série et le passe « En cours ». */
window.addNextGraphicTome = async function (bookId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const num = window.STATOME_SERIES.tomePlan(book.magazine_issues).next.number;
  if (refuseDuplicate(book, num, false) || !(await confirmBeyondPublished(book, num))) return;
  const issue = await completeTome(book, newTome(num, "En cours"));
  if (refuseDuplicate(book, num, false)) return;
  await persistMagIssues(bookId, [...(book.magazine_issues || []), issue], book.status !== "En cours" ? { status: "En cours" } : {}, { reopen: false });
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
            <label style="margin-top:0;font-size:0.72rem;">Pages du tome${iss.pages_estimated ? " (estimation)" : ""}</label>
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
      if (pVal !== Number(i.page_count)) updated.pages_estimated = false;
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
  await apiCall("update_book", { book_id: book.id, data: patch });
  await window.syncFromServer();
  window.openBookDetailModal(book.id, "issues");
};

window.deleteMagIssue = async function (bookId, issueId) {
  const book = state.books.find((b) => b.id === Number(bookId));
  if (!book) return;
  const issues = (book.magazine_issues || []).filter((i) => String(i.id) !== String(issueId));
  await persistMagIssues(bookId, issues);
};

// Messages d'erreur clairs sur les actions de tomes et numéros (voir guardAction dans app.js)
for (const [name, label] of [
  ["enrichGraphicSeriesVolumes", "Tomes non mis à jour"], ["convertBookToGraphicSeries", "Conversion non enregistrée"]
]) {
  if (typeof window[name] === "function") window[name] = window.guardAction(window[name], label);
}
