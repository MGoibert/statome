/**
 * StaTome — Fiche livre : résumés éditeur à la demande (cache local de l'appareil, jamais stockés côté serveur).
 */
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
