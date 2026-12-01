/**
 * StaTome — Vue 4 : Statistiques analytiques (Calendrier, ADN Lecteur, Rythme, Catalogue & Notes)
 */

// ==========================================
// 4. VUE STATISTIQUES (5 SOUS-ONGLETS + CHARGEMENT À LA DEMANDE PLOTLY)
// ==========================================
const PLOTLY_CDN_URL = "https://cdn.plot.ly/plotly-2.32.0.min.js";
// Empreinte SRI du fichier ci-dessus : à recalculer si la version change
//   curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A
const PLOTLY_SRI = "sha384-7TVmlZWH60iKX5Uk7lSvQhjtcgw2tkFjuwLcXoRSR4zXTyWFJRm9aPAguMh7CIra";

async function ensurePlotlyAndRender(expectedTab, renderFn) {
  if (typeof Plotly !== "undefined") return true;
  const ok = await loadScriptOnce(PLOTLY_CDN_URL, PLOTLY_SRI);
  if (!ok || typeof Plotly === "undefined") {
    document.querySelectorAll(".chart-box").forEach((el) => {
      if (!el.innerHTML.trim()) {
        el.innerHTML = `<div style="text-align:center;color:var(--muted);padding:32px;font-size:0.82rem;">📡 Graphiques interactifs indisponibles hors-ligne.</div>`;
      }
    });
    return false;
  }
  if (state.activeTab === "stats" && state.statsSubTab === expectedTab) {
    renderFn();
  }
  return false;
}

function getFilteredBooksForStats() {
  const now = new Date();
  const curMonth = localMonthKey(now);
  const curYear = now.getFullYear();
  const nonMagBooks = expandBooksForStats(state.books);

  if (state.statsScope === "read") {
    const readBooks = nonMagBooks.filter((b) => normalizeBookStatus(b.status) === "Terminé");
    // Même date de fin que le Résumé et les stories : date saisie, sinon jour de la dernière session
    const finDate = finishDateResolver();
    if (state.statsTimeFilter === "month") {
      return readBooks.filter((b) => finDate(b).startsWith(curMonth));
    }
    if (state.statsTimeFilter === "year") {
      return readBooks.filter((b) => finDate(b).startsWith(String(curYear)));
    }
    return readBooks;
  }
  if (state.statsScope === "pal_month") {
    return nonMagBooks.filter((b) => b.pal_month === curMonth);
  }
  if (state.statsScope === "pal_year") {
    return nonMagBooks.filter((b) => Number(b.pal_year) === curYear || String(b.pal_month || "").startsWith(String(curYear)));
  }
  if (state.statsScope === "biblio") {
    return nonMagBooks.filter((b) => normalizeBookStatus(b.status) === "Bibliothèque");
  }
  if (state.statsScope === "wishlist") {
    return nonMagBooks.filter((b) => normalizeBookStatus(b.status) === "Wishlist");
  }
  return nonMagBooks;
}

/**
 * Boutons des stories : mois en cours, mois précédent (utile en début de mois), année en cours,
 * et l'année précédente en début d'année.
 */
function storyBarHtml() {
  const now = new Date();
  const monthName = (offset) => new Date(now.getFullYear(), now.getMonth() - offset, 1).toLocaleDateString("fr-FR", { month: "long" });
  const earlyInMonth = now.getDate() <= 10;
  const btn = (label, mode, back, primary) =>
    `<button class="btn ${primary ? "btn-primary" : ""}" onclick="window.exportWrapUpStory('${mode}', ${back})">${icon("share")} ${escapeHtml(label)}</button>`;
  const items = [
    btn(`Story de ${monthName(1)}`, "month", 1, earlyInMonth),
    btn(`Story de ${monthName(0)}`, "month", 0, !earlyInMonth),
    btn(`Story ${now.getFullYear()}`, "year", 0, false)
  ];
  if (now.getMonth() <= 1) items.push(btn(`Story ${now.getFullYear() - 1}`, "year", 1, now.getMonth() === 0));
  return `<div class="story-bar">${items.join("")}</div>`;
}

function renderStatsView() {
  const el = document.getElementById("view-stats");
  const now = new Date();
  const curMonthCode = localMonthKey(now);
  const curMonthFr = formatMonthYearFrench(curMonthCode);
  const curYear = now.getFullYear();

  const filteredBooks = getFilteredBooksForStats();
  const usesScopeFilter = state.statsSubTab === "catalog" || state.statsSubTab === "ratings";

  const tabs = [
    ["summary", "Résumé"],
    ["calendar", "Calendrier"],
    ["dna", "Mon ADN"],
    ["rhythm", "Rythme"],
    ["catalog", "Genres"],
    ["ratings", "Notes"]
  ];
  el.innerHTML = `
    <div class="tabs-grid" role="tablist" aria-label="Statistiques">
      ${tabs.map(([key, label]) => `
        <button type="button" role="tab" aria-selected="${state.statsSubTab === key}" class="pill ${state.statsSubTab === key ? "active" : ""}" onclick="window.setStatsSubTab('${key}')">${label}</button>
      `).join("")}
    </div>

    ${usesScopeFilter ? `
      <div class="card" style="padding:12px;margin-bottom:10px;">
        <div class="grid-2">
          <div>
            <label style="margin-top:0;">🎯 Périmètre d'analyse</label>
            <select onchange="window.setStatsScope(this.value)">
              <option value="read" ${state.statsScope === "read" ? "selected" : ""}>📖 Livres lus (Historique)</option>
              <option value="pal_month" ${state.statsScope === "pal_month" ? "selected" : ""}>🎯 Ma PAL du mois (${curMonthFr})</option>
              <option value="pal_year" ${state.statsScope === "pal_year" ? "selected" : ""}>📅 Ma PAL de l'année (${curYear})</option>
              <option value="biblio" ${state.statsScope === "biblio" ? "selected" : ""}>📚 Ma Bibliothèque (Non lus)</option>
              <option value="wishlist" ${state.statsScope === "wishlist" ? "selected" : ""}>💫 Ma Wishlist</option>
            </select>
          </div>
          <div>
            <label style="margin-top:0;">📅 Période</label>
            ${state.statsScope === "read" ? `
              <select onchange="window.setStatsTimeFilter(this.value)">
                <option value="all" ${state.statsTimeFilter === "all" ? "selected" : ""}>Tout l'historique</option>
                <option value="month" ${state.statsTimeFilter === "month" ? "selected" : ""}>Mois en cours (${curMonthFr})</option>
                <option value="year" ${state.statsTimeFilter === "year" ? "selected" : ""}>Année en cours (${curYear})</option>
              </select>
            ` : `<div style="padding:10px 4px;font-size:0.83rem;color:var(--muted);"><b>${filteredBooks.length}</b> livre(s) dans ce périmètre</div>`}
          </div>
        </div>
      </div>
    ` : ""}

    <div id="stats-subview-container"></div>
  `;

  if (state.statsSubTab === "summary") renderStatsSummaryTab();
  else if (state.statsSubTab === "calendar") renderStatsCalendarTab();
  else if (state.statsSubTab === "dna") renderStatsDnaTab();
  else if (state.statsSubTab === "rhythm") renderStatsRhythmTab();
  else if (state.statsSubTab === "catalog") renderStatsCatalogTab(filteredBooks);
  else if (state.statsSubTab === "ratings") renderStatsRatingsTab(filteredBooks);
}

window.setStatsScope = function (s) {
  state.statsScope = s;
  renderStatsView();
};

window.setStatsTimeFilter = function (tf) {
  state.statsTimeFilter = tf;
  renderStatsView();
};

window.setStatsSubTab = function (st) {
  state.statsSubTab = st;
  renderStatsView();
};

// ------------------------------------------
// 4.0 SOUS-ONGLET RÉSUMÉ (écran d'accueil des stats)
// ------------------------------------------
function sumSessions(sessions, fromMs, toMs = Infinity) {
  let minutes = 0;
  let pages = 0;
  for (const s of sessions) {
    const t = new Date(s.start_time).getTime();
    if (t >= fromMs && t < toMs) {
      minutes += Number(s.duration_minutes || 0);
      pages += Number(s.pages_read || 0);
    }
  }
  return { minutes: Math.round(minutes), pages };
}

function formatMinutesShort(min) {
  const m = Math.round(Number(min || 0));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

function ringHtml(pctValue, color, value, label) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pctValue));
  return `
    <div class="ring-card">
      <svg width="84" height="84" viewBox="0 0 84 84" role="img" aria-label="${escapeHtml(label)} : ${p} %">
        <circle cx="42" cy="42" r="${r}" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="8" />
        <circle cx="42" cy="42" r="${r}" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round"
          stroke-dasharray="${(c * p) / 100} ${c}" transform="rotate(-90 42 42)" />
        <text x="42" y="47" text-anchor="middle" font-size="15" font-weight="800" fill="#F8FAFC">${p}%</text>
      </svg>
      <div class="ring-value">${value}</div>
      <div class="ring-label">${escapeHtml(label)}</div>
    </div>
  `;
}

function renderStatsSummaryTab() {
  const box = document.getElementById("stats-subview-container");
  if (!box) return;
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const DAY = 86400000;
  const sessions = state.sessions || [];
  const books = state.books || [];
  const week = sumSessions(sessions, dayStart - 6 * DAY);
  const prevWeek = sumSessions(sessions, dayStart - 13 * DAY, dayStart - 6 * DAY);
  const today = sumSessions(sessions, dayStart);
  const yearStart = new Date(now.getFullYear(), 0, 1).getTime();
  const year = sumSessions(sessions, yearStart);
  const finDate = finishDateResolver();
  const finished = expandBooksForStats(books).filter((b) => b.status === "Terminé" && finDate(b)).map((b) => ({ ...b, finished_at: finDate(b) }));
  const finishedYear = finished.filter((b) => b.finished_at.startsWith(String(now.getFullYear())));
  const goalBooks = Number((state.goals && state.goals.annual_books) || 0);
  const goalMin = Number((state.goals && state.goals.daily_minutes) || 0);
  const streak = computeReadingStreakAndGoals();
  const speeds = computeSpeeds();
  const reading = books.filter((b) => b.status === "En cours");

  if (sessions.length === 0 && finished.length === 0) {
    box.innerHTML = `
      <div class="card empty-state">
        <div class="empty-state-icon">${icon("chart", { size: 30 })}</div>
        <h3>Tes statistiques apparaîtront ici</h3>
        <p>Lance le chrono pendant ta lecture ou importe ton historique Goodreads / Babelio pour voir tes chiffres dès maintenant.</p>
        <div class="empty-state-actions">
          <button class="btn btn-primary" onclick="window.switchTab('reading')">${icon("play")} Lancer une session</button>
          <button class="btn" onclick="window.openCsvImportModal()">${icon("upload")} Importer un CSV</button>
        </div>
      </div>
    `;
    return;
  }

  // --- Bandeau principal
  const user = getAuthUser();
  const firstName = user && user.name ? String(user.name).split(/\s+/)[0] : "";
  const hello = `${now.getHours() >= 18 || now.getHours() < 5 ? "Bonsoir" : "Bonjour"}${firstName ? ` ${firstName}` : ""}`;
  const trend = prevWeek.minutes > 0 ? Math.round(((week.minutes - prevWeek.minutes) / prevWeek.minutes) * 100) : null;
  const streakVal = streak.streakMode === "weekly" ? streak.weeklyStreak : streak.currentStreak;
  const streakUnit = streak.streakMode === "weekly" ? "sem." : "j";
  const heroMessage = week.minutes > 0
    ? `${formatMinutesShort(week.minutes)} de lecture cette semaine`
    : "Pas encore de lecture cette semaine";
  const heroSub = week.minutes > 0
    ? `${week.pages} pages${trend !== null ? ` · ${trend >= 0 ? "+" : ""}${trend} % vs semaine passée` : ""}`
    : "Lance le chrono : quelques minutes suffisent.";

  // --- Anneaux d'objectifs
  const bookPct = goalBooks > 0 ? Math.round((finishedYear.length / goalBooks) * 100) : 0;
  const minPct = goalMin > 0 ? Math.round((today.minutes / goalMin) * 100) : 0;
  const projected = finishedYear.length > 0
    ? Math.round((finishedYear.length * 365) / Math.max(1, Math.floor((now - new Date(now.getFullYear(), 0, 1)) / DAY) + 1))
    : 0;

  // --- 7 jours
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const from = dayStart - i * DAY;
    const d = sumSessions(sessions, from, from + DAY);
    days.push({ label: new Date(from).toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", ""), ...d });
  }
  const maxMin = Math.max(30, ...days.map((d) => d.minutes));

  // --- Derniers livres terminés
  const recent = [...finished].sort((x, y) => String(y.finished_at).localeCompare(String(x.finished_at))).slice(0, 8);

  // --- Faits marquants
  const rated = finished.filter((b) => Number(b.rating_global) > 0).sort((x, y) => Number(y.rating_global) - Number(x.rating_global));
  const genreCount = {};
  for (const b of finishedYear) for (const g of (b.genres || [])) genreCount[g] = (genreCount[g] || 0) + 1;
  const topGenre = Object.entries(genreCount).sort((x, y) => y[1] - x[1])[0];
  const longest = [...sessions].sort((x, y) => Number(y.duration_minutes) - Number(x.duration_minutes))[0];
  const highlights = [];
  if (rated[0]) highlights.push({ icon: "star", color: "#FBBF24", label: "Coup de cœur", value: rated[0].title, sub: `${String(rated[0].rating_global).replace(".", ",")}/5` });
  if (topGenre) highlights.push({ icon: "library", color: "#818CF8", label: `Genre ${now.getFullYear()}`, value: topGenre[0], sub: `${topGenre[1]} livre${topGenre[1] > 1 ? "s" : ""} terminé${topGenre[1] > 1 ? "s" : ""}` });
  if (longest && Number(longest.duration_minutes) >= 5) highlights.push({ icon: "clock", color: "#38BDF8", label: "Plus longue session", value: formatMinutesShort(longest.duration_minutes), sub: longest.book_title ? String(longest.book_title) : "" });
  if (year.pages > 0) highlights.push({ icon: "book-open", color: "#34D399", label: `Pages en ${now.getFullYear()}`, value: year.pages.toLocaleString("fr-FR"), sub: `${formatMinutesShort(year.minutes)} de lecture` });

  box.innerHTML = `
    <div class="sum-hero">
      <div class="sum-hello">${escapeHtml(hello)}</div>
      <div class="sum-main">
        <div>
          <div class="sum-big">${escapeHtml(heroMessage)}</div>
          <div class="sum-sub">${escapeHtml(heroSub)}</div>
        </div>
        <div class="sum-streak" title="Série de lecture en cours">
          <span class="sum-flame" aria-hidden="true">🔥</span>
          <span class="sum-streak-val">${streakVal}</span>
          <span class="sum-streak-unit">${streakUnit}</span>
        </div>
      </div>
      <div class="sum-chips">
        <span class="sum-chip">Record : ${streak.streakMode === "weekly" ? streak.bestWeeklyStreak : streak.bestStreak} ${streakUnit}</span>
        ${speeds.globalFocusSpeed > 0 ? `<span class="sum-chip">${Math.round(speeds.globalFocusSpeed)} pages/h en Focus</span>` : ""}
        <span class="sum-chip">${formatMinutesShort(year.minutes)} en ${now.getFullYear()}</span>
      </div>
    </div>

    ${storyBarHtml()}

    <div class="rings">
      ${ringHtml(bookPct, "#A78BFA", `${finishedYear.length}${goalBooks ? ` / ${goalBooks}` : ""}`, `Livres ${now.getFullYear()}`)}
      ${ringHtml(minPct, "#34D399", `${today.minutes} / ${goalMin} min`, "Aujourd'hui")}
    </div>
    ${goalBooks > 0 && finishedYear.length > 0 && finishedYear.length < goalBooks ? `<div class="ring-note">Au rythme actuel, tu finiras environ <b>${projected}</b> livres en ${now.getFullYear()}.</div>` : ""}

    <div class="card">
      <div class="card-title">Ta semaine</div>
      <div class="week-bars" role="img" aria-label="${days.map((d) => `${d.label} ${d.minutes} minutes`).join(", ")}">
        ${days.map((d, i) => `
          <div class="week-bar">
            <div class="week-bar-value">${d.minutes > 0 ? d.minutes : ""}</div>
            <div class="week-bar-track"><div class="week-bar-fill ${i === 6 ? "today" : ""}" style="height:${Math.max(d.minutes > 0 ? 8 : 0, Math.round((d.minutes / maxMin) * 100))}%;"></div></div>
            <div class="week-bar-label ${i === 6 ? "today" : ""}">${escapeHtml(d.label)}</div>
          </div>
        `).join("")}
      </div>
      <div class="card-foot">Minutes de lecture par jour</div>
    </div>

    ${recent.length > 0 ? `
      <div class="card">
        <div class="card-title">Derniers livres terminés</div>
        <div class="cover-strip">
          ${recent.map((b) => `
            <button type="button" class="cover-strip-item" onclick="window.openBookDetailModal(${b.parent_book_id || b.id}, 'info')">
              ${renderCover({ url: b.cover_url, title: b.title, w: 74, h: 110, radius: 8, shadow: true })}
              <span class="cover-strip-rating">${Number(b.rating_global) > 0 ? `★ ${String(b.rating_global).replace(".", ",")}` : "&nbsp;"}</span>
            </button>
          `).join("")}
        </div>
      </div>
    ` : ""}

    ${highlights.length > 0 ? `
      <div class="highlight-grid">
        ${highlights.map((h) => `
          <div class="highlight">
            <div class="highlight-icon" style="color:${h.color};">${icon(h.icon, { size: 18 })}</div>
            <div class="highlight-label">${escapeHtml(h.label)}</div>
            <div class="highlight-value">${escapeHtml(h.value)}</div>
            ${h.sub ? `<div class="highlight-sub">${escapeHtml(h.sub)}</div>` : ""}
          </div>
        `).join("")}
      </div>
    ` : ""}

    ${reading.length > 0 ? `
      <div class="card">
        <div class="card-title">En cours</div>
        ${reading.slice(0, 4).map((b) => {
          const pct = bookProgress(b).pct;
          return `
            <button type="button" class="summary-book-row" onclick="window.openBookDetailModal(${b.id}, 'info')">
              ${renderCover({ url: b.cover_url, title: b.title, w: 34, h: 50, radius: 5 })}
              <span class="summary-book-title">${escapeHtml(b.title)}</span>
              <span class="progress-track" style="height:6px;"><span class="progress-fill" style="width:${pct}%;display:block;height:100%;"></span></span>
              <span class="summary-book-pct">${pct} %</span>
            </button>
          `;
        }).join("")}
      </div>
    ` : ""}

  `;
}

// ------------------------------------------
// 4.1 SOUS-ONGLET CALENDRIER (SEMAINIER / MENSUEL / ANNUEL)
// ------------------------------------------
const toDateKey = localDateKey;

// Couverture et titre à jour d'un livre lu : on lit la bibliothèque (et non la copie figée dans la session)
let calBookIndex = new Map();
function calBookInfo(s) {
  const b = calBookIndex.get(Number(s.book_id));
  return { title: (b && b.title) || s.book_title || "", cover: (b && b.cover_url) || s.book_cover || "" };
}

function renderStatsCalendarTab() {
  const box = document.getElementById("stats-subview-container");
  const mode = state.calMode;
  calBookIndex = new Map((state.books || []).map((b) => [Number(b.id), b]));

  let bodyHtml = "";
  const todayKey = toDateKey(new Date());

  if (mode === "week") {
    const ref = new Date();
    ref.setDate(ref.getDate() + state.weekOffset * 7);
    const dayOfWeek = (ref.getDay() + 6) % 7; // 0 = Monday
    const monday = new Date(ref);
    monday.setDate(ref.getDate() - dayOfWeek);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    const dayNames = ["Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam.", "Dim."];
    let totPages = 0;
    let totMin = 0;
    const colsHtml = [];

    for (let i = 0; i < 7; i++) {
      const curD = new Date(monday);
      curD.setDate(monday.getDate() + i);
      const dKey = toDateKey(curD);
      const dStr = `${String(curD.getDate()).padStart(2, "0")}/${String(curD.getMonth() + 1).padStart(2, "0")}`;
      const daySessions = state.sessions.filter((s) => toDateKey(s.start_time) === dKey);
      const dPages = daySessions.reduce((a, s) => a + Number(s.pages_read || 0), 0);
      const dMin = daySessions.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);
      totPages += dPages;
      totMin += dMin;

      const booksMap = {};
      daySessions.forEach((s) => {
        if (!booksMap[s.book_id]) {
          booksMap[s.book_id] = { ...calBookInfo(s), pages: 0 };
        }
        booksMap[s.book_id].pages += Number(s.pages_read || 0);
      });
      const booksList = Object.values(booksMap);
      const isToday = dKey === todayKey;
      const isActive = dMin > 0 || dPages > 0;
      const borderCol = isToday ? "#6366F1" : (isActive ? "#38BDF8" : "#334155");
      const bgCol = isActive ? "rgba(30,41,59,0.9)" : "rgba(15,23,42,0.4)";

      const coversHtml = booksList.length > 0
        ? booksList.map((b) => `<span title="${escapeHtml(b.title)} (+${b.pages} p.)" style="margin:2px auto;display:block;">${renderCover({ url: b.cover, title: b.title, w: 42, h: 62, radius: 5, shadow: true })}</span>`).join("")
        : `<div style="color:#475569;font-size:0.75rem;">—</div>`;

      colsHtml.push(`
        <div style="background:${bgCol};border:1.5px solid ${borderCol};border-radius:10px;padding:8px 5px;text-align:center;display:flex;flex-direction:column;justify-content:space-between;min-height:175px;">
          <div>
            <div style="font-weight:700;font-size:0.84rem;">${dayNames[i]} ${isToday ? '<span style="background:#6366F1;color:white;padding:1px 4px;border-radius:5px;font-size:0.62rem;">Auj.</span>' : ""}</div>
            <div style="font-size:0.74rem;color:var(--muted);margin-bottom:5px;">${dStr}</div>
            <div style="min-height:66px;display:flex;flex-direction:column;justify-content:center;align-items:center;">${coversHtml}</div>
          </div>
          <div style="margin-top:5px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.08);">
            <div style="font-weight:700;font-size:0.82rem;color:${isActive ? "#34D399" : "#64748B"};">${isActive ? `+${dPages} p.` : "0 p."}</div>
            <div style="font-size:0.72rem;color:var(--muted);">${isActive ? `${Math.round(dMin)} min` : "—"}</div>
          </div>
        </div>
      `);
    }

    bodyHtml = `
      <div class="grid-3" style="margin-bottom:10px;">
        <button class="btn" onclick="window.shiftCalOffset('week', -1)" aria-label="Semaine précédente">${icon("chevron-left", { size: 16 })} Préc.</button>
        <button class="btn" onclick="window.shiftCalOffset('week', 0)">Aujourd'hui</button>
        <button class="btn" onclick="window.shiftCalOffset('week', 1)" aria-label="Semaine suivante">Suiv. ${icon("chevron-right", { size: 16 })}</button>
      </div>
      <div style="text-align:center;color:var(--primary-light);font-weight:700;margin-bottom:3px;">
        Semaine du ${monday.toLocaleDateString("fr-FR")} au ${sunday.toLocaleDateString("fr-FR")}
      </div>
      <div style="text-align:center;font-size:0.83rem;color:var(--muted);margin-bottom:12px;">
        Total semaine : <b style="color:#34D399;">+${totPages} pages</b> • <b style="color:#38BDF8;">${Math.round(totMin)} min</b>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7, minmax(88px, 1fr));gap:7px;overflow-x:auto;padding-bottom:8px;">
        ${colsHtml.join("")}
      </div>
    `;
  } else if (mode === "month") {
    const now = new Date();
    const totalM = now.getFullYear() * 12 + now.getMonth() + state.monthOffset;
    const tYear = Math.floor(totalM / 12);
    const tMonth = ((totalM % 12) + 12) % 12; // 0..11
    const numDays = new Date(tYear, tMonth + 1, 0).getDate();
    const firstWeekday = (new Date(tYear, tMonth, 1).getDay() + 6) % 7; // 0=Mon

    let totPages = 0;
    let totMin = 0;
    let activeDays = 0;
    const distinctBooks = new Set();
    const cells = [];

    for (let i = 0; i < firstWeekday; i++) {
      cells.push(`<div style="background:rgba(15,23,42,0.2);border:1px dashed rgba(51,65,85,0.3);border-radius:8px;min-height:76px;"></div>`);
    }

    for (let d = 1; d <= numDays; d++) {
      const dKey = `${tYear}-${String(tMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const daySessions = state.sessions.filter((s) => toDateKey(s.start_time) === dKey);
      const dPages = daySessions.reduce((a, s) => a + Number(s.pages_read || 0), 0);
      const dMin = daySessions.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);
      const isActive = dPages > 0 || dMin > 0;
      if (isActive) activeDays++;
      totPages += dPages;
      totMin += dMin;

      const coversMap = {};
      daySessions.forEach((s) => {
        distinctBooks.add(s.book_id);
        if (!coversMap[s.book_id]) coversMap[s.book_id] = calBookInfo(s);
      });
      const coversHtml = Object.values(coversMap)
        .slice(0, 2)
        .map((c) => `<span style="margin:1px;" title="${escapeHtml(c.title)}">${renderCover({ url: c.cover, title: c.title, w: 24, h: 35, radius: 3 })}</span>`)
        .join("");

      const isToday = dKey === todayKey;
      const borderCol = isToday ? "#6366F1" : (isActive ? "#38BDF8" : "rgba(51,65,85,0.5)");
      const bgCol = isActive ? "rgba(30,41,59,0.95)" : "rgba(15,23,42,0.4)";

      cells.push(`
        <div style="background:${bgCol};border:1px solid ${borderCol};border-radius:8px;padding:4px;min-height:76px;display:flex;flex-direction:column;justify-content:space-between;text-align:center;">
          <div style="font-weight:700;font-size:0.76rem;text-align:left;">${d}${isToday ? ' <span style="color:#6366F1;">●</span>' : ""}</div>
          <div style="display:flex;justify-content:center;align-items:center;min-height:35px;">${coversHtml}</div>
          <div style="font-size:0.64rem;font-weight:700;color:#34D399;">${isActive ? `+${dPages}p` : ""}</div>
        </div>
      `);
    }

    bodyHtml = `
      <div class="grid-3" style="margin-bottom:10px;">
        <button class="btn" onclick="window.shiftCalOffset('month', -1)" aria-label="Mois précédent">${icon("chevron-left", { size: 16 })} Préc.</button>
        <button class="btn" onclick="window.shiftCalOffset('month', 0)">Aujourd'hui</button>
        <button class="btn" onclick="window.shiftCalOffset('month', 1)" aria-label="Mois suivant">Suiv. ${icon("chevron-right", { size: 16 })}</button>
      </div>
      <div style="text-align:center;color:var(--primary-light);font-weight:700;font-size:1.05rem;margin-bottom:3px;">
        ${FRENCH_MONTHS[tMonth]} ${tYear}
      </div>
      <div style="text-align:center;font-size:0.82rem;color:var(--muted);margin-bottom:10px;">
        <b style="color:#34D399;">+${totPages} pages</b> • <b style="color:#38BDF8;">${Math.round(totMin)} min</b> •
        <b>${activeDays}/${numDays} j. actifs</b> • <b style="color:#A78BFA;">${distinctBooks.size} livre(s)</b>
      </div>
      <div style="text-align:center;margin-bottom:12px;">
        <button class="btn" style="padding:5px 12px;font-size:0.78rem;color:var(--primary-light);border-color:rgba(129,140,248,0.45);" onclick="window.exportMonthlyCalendarStory(${tYear}, ${tMonth})">
          📸 Exporter ce calendrier en Story
        </button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center;font-weight:700;font-size:0.78rem;color:var(--primary-light);margin-bottom:5px;">
        <div>Lun</div><div>Mar</div><div>Mer</div><div>Jeu</div><div>Ven</div><div>Sam</div><div>Dim</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;">
        ${cells.join("")}
      </div>
    `;
  } else {
    const tYear = new Date().getFullYear() + state.yearOffset;
    let yearPages = 0;
    let yearMin = 0;
    const yearDays = new Set();
    const yearBooks = new Set();
    const monthCards = [];

    for (let m = 0; m < 12; m++) {
      const prefix = `${tYear}-${String(m + 1).padStart(2, "0")}`;
      const mSessions = state.sessions.filter((s) => toDateKey(s.start_time).startsWith(prefix));
      const mPages = mSessions.reduce((a, s) => a + Number(s.pages_read || 0), 0);
      const mMin = mSessions.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);
      yearPages += mPages;
      yearMin += mMin;

      const mDays = new Set();
      const coversMap = {};
      mSessions.forEach((s) => {
        const dk = toDateKey(s.start_time);
        mDays.add(dk);
        yearDays.add(dk);
        yearBooks.add(s.book_id);
        if (!coversMap[s.book_id]) coversMap[s.book_id] = calBookInfo(s);
      });

      const isActive = mPages > 0 || mMin > 0;
      const coversHtml = Object.values(coversMap)
        .slice(0, 4)
        .map((c) => `<span style="margin-right:4px;" title="${escapeHtml(c.title)}">${renderCover({ url: c.cover, title: c.title, w: 30, h: 44, radius: 4 })}</span>`)
        .join("");

      monthCards.push(`
        <div style="background:${isActive ? "rgba(30,41,59,0.9)" : "rgba(15,23,42,0.4)"};border:1.5px solid ${isActive ? "#38BDF8" : "#334155"};border-radius:10px;padding:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <span style="font-weight:700;font-size:0.92rem;">${FRENCH_MONTHS[m]}</span>
            <span style="font-size:0.73rem;color:var(--muted);">${mDays.size} j. actifs</span>
          </div>
          <div style="display:flex;align-items:center;min-height:46px;">
            ${coversHtml || `<span style="font-size:0.75rem;color:#475569;">Aucune lecture</span>`}
          </div>
          <div style="display:flex;justify-content:space-between;margin-top:6px;padding-top:5px;border-top:1px solid rgba(255,255,255,0.08);font-size:0.78rem;">
            <b style="color:${isActive ? "#34D399" : "#64748B"};">+${mPages} p.</b>
            <span style="color:var(--muted);">${isActive ? `${Math.round(mMin)} min` : "—"}</span>
          </div>
        </div>
      `);
    }

    bodyHtml = `
      <div class="grid-3" style="margin-bottom:10px;">
        <button class="btn" onclick="window.shiftCalOffset('year', -1)" aria-label="Année précédente">${icon("chevron-left", { size: 16 })} ${tYear - 1}</button>
        <button class="btn" onclick="window.shiftCalOffset('year', 0)">Année actuelle</button>
        <button class="btn" onclick="window.shiftCalOffset('year', 1)" aria-label="Année suivante">${tYear + 1} ${icon("chevron-right", { size: 16 })}</button>
      </div>
      <div style="text-align:center;color:var(--primary-light);font-weight:700;font-size:1.1rem;margin-bottom:3px;">
        Bilan Annuel ${tYear}
      </div>
      <div style="text-align:center;font-size:0.82rem;color:var(--muted);margin-bottom:12px;">
        <b style="color:#34D399;">+${yearPages} pages</b> • <b style="color:#38BDF8;">${Math.round(yearMin)} min</b> •
        <b>${yearDays.size} jours de lecture</b> • <b style="color:#A78BFA;">${yearBooks.size} livre(s)</b>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;">
        ${monthCards.join("")}
      </div>
    `;
  }

  box.innerHTML = `
    ${storyBarHtml()}
    <div class="card">
      <div class="grid-3" style="margin-bottom:12px;">
        <button class="btn ${mode === "month" ? "btn-primary" : ""}" aria-pressed="${mode === "month"}" onclick="window.setCalMode('month')">Mois</button>
        <button class="btn ${mode === "week" ? "btn-primary" : ""}" aria-pressed="${mode === "week"}" onclick="window.setCalMode('week')">Semaine</button>
        <button class="btn ${mode === "year" ? "btn-primary" : ""}" aria-pressed="${mode === "year"}" onclick="window.setCalMode('year')">Année</button>
      </div>
      ${bodyHtml}
    </div>
  `;
}

window.setCalMode = function (m) {
  state.calMode = m;
  renderStatsCalendarTab();
};

window.shiftCalOffset = function (type, delta) {
  if (type === "week") state.weekOffset = delta === 0 ? 0 : state.weekOffset + delta;
  if (type === "month") state.monthOffset = delta === 0 ? 0 : state.monthOffset + delta;
  if (type === "year") state.yearOffset = delta === 0 ? 0 : state.yearOffset + delta;
  renderStatsCalendarTab();
};

// ------------------------------------------
// 4.2 SOUS-ONGLET RYTHME & PAL (FOCUS vs DÉTENTE + PLOTS + PROJECTION PAL)
// ------------------------------------------
function getBasePlotlyLayout(extra = {}) {
  return {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { color: "#F8FAFC", family: "-apple-system, BlinkMacSystemFont, sans-serif", size: 11 },
    margin: { l: 42, r: 22, t: 16, b: 64 },
    xaxis: { gridcolor: "#334155", zerolinecolor: "#334155", automargin: true },
    yaxis: { gridcolor: "#334155", zerolinecolor: "#334155", automargin: true },
    legend: {
      orientation: "h",
      yanchor: "top",
      y: -0.22,
      xanchor: "center",
      x: 0.5,
      font: { size: 11 }
    },
    ...extra
  };
}

function renderStatsRhythmTab() {
  const box = document.getElementById("stats-subview-container");
  const { globalFocusSpeed, globalChillSpeed, focusCount, chillCount, refFocusSpeed } = computeSpeeds();

  const now = Date.now();
  const s7 = state.sessions.filter((s) => now - new Date(s.start_time).getTime() <= 7 * 86400 * 1000);
  const s30 = state.sessions.filter((s) => now - new Date(s.start_time).getTime() <= 30 * 86400 * 1000);

  const wPages = s7.reduce((a, s) => a + Number(s.pages_read || 0), 0);
  const wMin = s7.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);
  const mPages = s30.reduce((a, s) => a + Number(s.pages_read || 0), 0);
  const mMin = s30.reduce((a, s) => a + Number(s.duration_minutes || 0), 0);

  const curDate = new Date();
  const curMonthCode = localMonthKey(curDate);
  const curMonthFr = formatMonthYearFrench(curMonthCode);
  const palBooks = state.books.filter((b) => b.pal_month === curMonthCode && normalizeBookStatus(b.status) !== "Terminé");
  const pagesRemainingPal = palBooks.reduce((a, b) => a + Math.max(0, Number(b.page_count || 0) - Number(b.current_page || 0)), 0);
  const hoursNeeded = refFocusSpeed > 0 ? pagesRemainingPal / refFocusSpeed : 0;
  const lastDayOfMonth = new Date(curDate.getFullYear(), curDate.getMonth() + 1, 0).getDate();
  const daysLeft = Math.max(1, lastDayOfMonth - curDate.getDate());
  const dailyPagesNeeded = pagesRemainingPal / daysLeft;

  box.innerHTML = `
    ${renderStreakGoalsBannerHtml(true)}
    <div class="kpi-grid kpi-grid-4">
      <div class="kpi-card" style="border-color:rgba(99,102,241,0.5);">
        <div class="kpi-label">🎯 Vitesse Focus</div>
        <div class="kpi-value" style="color:#818CF8;">${globalFocusSpeed > 0 ? globalFocusSpeed.toFixed(1) + " p/h" : "—"}</div>
        <div class="kpi-sub">${focusCount} session(s) focus</div>
      </div>
      <div class="kpi-card" style="border-color:rgba(245,158,11,0.5);">
        <div class="kpi-label">🛋️ Vitesse Détente</div>
        <div class="kpi-value" style="color:#F59E0B;">${globalChillSpeed > 0 ? globalChillSpeed.toFixed(1) + " p/h" : "—"}</div>
        <div class="kpi-sub">${chillCount} session(s) détente</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">📄 Pages lues (7j)</div>
        <div class="kpi-value" style="color:#34D399;">${wPages} p.</div>
        <div class="kpi-sub">${(wMin / 60).toFixed(1)} h cette semaine</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">⏱️ Temps lu (30j)</div>
        <div class="kpi-value" style="color:#38BDF8;">${(mMin / 60).toFixed(1)} h</div>
        <div class="kpi-sub">${mPages} pages (30j)</div>
      </div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Activité Journalière (Pages & Minutes)</div>
      <div class="chart-sub">14 derniers jours actifs — Survole ou touche une barre pour voir les livres lus</div>
      <div id="plot-daily-activity" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Comparatif Semaine (Lun-Ven) vs Week-end (Sam-Dim)</div>
      <div class="chart-sub">Durée moyenne (min) et Vitesse moyenne (p/h) par séance</div>
      <div id="plot-weekday-weekend" class="chart-box"></div>
    </div>

    <div class="card" style="border-color:#6366F1;">
      <div style="font-size:1.05rem;font-weight:700;color:#818CF8;">
        🎯 Projection de fin de PAL (${curMonthFr}) : ${palBooks.length} livre(s) restant(s)
      </div>
      ${palBooks.length > 0 ? `
        <div style="margin-top:8px;font-size:0.9rem;line-height:1.6;">
          📄 <b>${pagesRemainingPal} pages</b> à lire pour terminer ta sélection mensuelle.<br/>
          ⏱️ Temps estimé nécessaire : <b style="color:#38BDF8;">~${hoursNeeded.toFixed(1)} heures</b> (sur base de ta vitesse Focus de ${refFocusSpeed.toFixed(1)} p/h).<br/>
          📅 Objectif quotidien restant : <b style="color:#34D399;">${dailyPagesNeeded.toFixed(1)} pages / jour</b> pendant les ${daysLeft} jours restants ce mois-ci.
        </div>
      ` : `<div style="margin-top:6px;font-size:0.86rem;color:var(--muted);">Aucun livre non terminé dans la PAL de ce mois.</div>`}
    </div>
  `;

  if (typeof Plotly === "undefined") {
    ensurePlotlyAndRender("rhythm", renderStatsRhythmTab);
    return;
  }

  // Plot 1: Daily Reading Activity
  const byDate = {};
  state.sessions.forEach((s) => {
    const dk = toDateKey(s.start_time);
    if (!dk) return;
    if (!byDate[dk]) byDate[dk] = { pages: 0, min: 0, books: new Set() };
    byDate[dk].pages += Number(s.pages_read || 0);
    byDate[dk].min += Number(s.duration_minutes || 0);
    if (s.book_title) byDate[dk].books.add(s.book_title);
  });
  const sortedDates = Object.keys(byDate).sort().slice(-14);
  const xLabels = sortedDates.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`);
  const yPages = sortedDates.map((d) => byDate[d].pages);
  const yMin = sortedDates.map((d) => Math.round(byDate[d].min * 10) / 10);
  const hoverBooks = sortedDates.map((d) => Array.from(byDate[d].books).map((b) => `<br>• ${escapeHtml(b)}`).join(""));

  Plotly.newPlot(
    "plot-daily-activity",
    [
      {
        x: xLabels,
        y: yPages,
        name: "Pages lues",
        type: "bar",
        marker: { color: "#6366F1" },
        customdata: hoverBooks,
        hovertemplate: "<b>%{x}</b><br>Pages : <b>%{y} p.</b><br><b>Livres :</b>%{customdata}<extra></extra>"
      },
      {
        x: xLabels,
        y: yMin,
        name: "Minutes lues",
        type: "scatter",
        mode: "lines+markers",
        yaxis: "y2",
        marker: { size: 7, color: "#38BDF8" },
        line: { width: 3, color: "#38BDF8" },
        hovertemplate: "<b>%{x}</b><br>Temps : <b>%{y} min</b><extra></extra>"
      }
    ],
    getBasePlotlyLayout({
      yaxis: { title: "Pages", gridcolor: "#334155" },
      yaxis2: { title: "Min", overlaying: "y", side: "right", showgrid: false },
      margin: { l: 42, r: 42, t: 16, b: 68 }
    }),
    { displayModeBar: false, responsive: true }
  );

  // Plot 2: Weekday vs Weekend (vitesse calculée sur les romans uniquement, hors audio/manga/BD/revues)
  const excludedSpdIds = new Set(
    state.books
      .filter((b) => isAudioFormat(b.format) || isMagazineFormat(b.format) || isGraphicOrMangaBook(b))
      .map((b) => Number(b.id))
  );
  const wkSessions = state.sessions.filter((s) => !s.is_weekend);
  const weSessions = state.sessions.filter((s) => s.is_weekend);
  const wkNovelSessions = wkSessions.filter((s) => !excludedSpdIds.has(Number(s.book_id)));
  const weNovelSessions = weSessions.filter((s) => !excludedSpdIds.has(Number(s.book_id)));
  const avg = (arr, field) => (arr.length > 0 ? Math.round((arr.reduce((a, s) => a + Number(s[field] || 0), 0) / arr.length) * 10) / 10 : 0);

  const cats = ["Semaine (Lun-Ven)", "Week-end (Sam-Dim)"];
  const durMeans = [avg(wkSessions, "duration_minutes"), avg(weSessions, "duration_minutes")];
  const spdMeans = [avg(wkNovelSessions, "pages_per_hour"), avg(weNovelSessions, "pages_per_hour")];

  Plotly.newPlot(
    "plot-weekday-weekend",
    [
      {
        x: cats,
        y: durMeans,
        name: "Durée moy. (min)",
        type: "bar",
        marker: { color: "#818CF8" },
        text: durMeans.map((v) => `${v} min`),
        textposition: "auto"
      },
      {
        x: cats,
        y: spdMeans,
        name: "Vitesse moy. (p/h)",
        type: "bar",
        marker: { color: "#34D399" },
        text: spdMeans.map((v) => `${v} p/h`),
        textposition: "auto"
      }
    ],
    getBasePlotlyLayout({ barmode: "group" }),
    { displayModeBar: false, responsive: true }
  );
}

// ------------------------------------------
// 4.3 SOUS-ONGLET CATALOGUE & GENRES (6 PLOTS PLOTLY)
// ------------------------------------------
function renderStatsCatalogTab(books) {
  const box = document.getElementById("stats-subview-container");
  const prices = books.map((b) => Number(b.price || 0)).filter((p) => p > 0);
  const totalVal = prices.reduce((a, b) => a + b, 0);
  const avgPrice = prices.length > 0 ? totalVal / prices.length : 0;
  const totalPages = books.reduce((a, b) => a + Number(b.page_count || 0), 0);
  const cph = computeCostPerHour(books, state.sessions);

  box.innerHTML = `
    <div class="kpi-grid kpi-grid-4">
      <div class="kpi-card">
        <div class="kpi-label">💶 Valeur financière</div>
        <div class="kpi-value" style="color:#34D399;">${totalVal.toFixed(2)} €</div>
        <div class="kpi-sub">${prices.length} livre(s) avec prix</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">🏷️ Prix moyen</div>
        <div class="kpi-value" style="color:#38BDF8;">${avgPrice.toFixed(2)} €</div>
        <div class="kpi-sub">par ouvrage</div>
      </div>
      <div class="kpi-card" style="border-color:rgba(245,158,11,0.45);">
        <div class="kpi-label">🎬 Coût / heure de plaisir</div>
        <div class="kpi-value" style="color:#FBBF24;">${cph.avgCostPerHour !== null ? cph.avgCostPerHour.toFixed(2) + " €/h" : "—"}</div>
        <div class="kpi-sub">${cph.bestDeal ? `Record : ${escapeHtml(cph.bestDeal.title.slice(0, 18))} (${cph.bestDeal.costPerHour.toFixed(2)} €/h)` : "Prix + sessions requis"}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">📄 Pagination totale</div>
        <div class="kpi-value" style="color:#818CF8;">${totalPages.toLocaleString("fr-FR")} p.</div>
        <div class="kpi-sub">${books.length} livre(s) dans le périmètre</div>
      </div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Top 10 des Genres</div>
      <div class="chart-sub">Survole une barre pour voir les ouvrages associés</div>
      <div id="plot-genres" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">✨ Répartition des Sous-genres</div>
      <div class="chart-sub">Sous-genres représentés dans ce périmètre</div>
      <div id="plot-subgenres" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Top 15 des Tags & Tropes</div>
      <div class="chart-sub">Treemap proportionnelle aux occurrences dans tes livres</div>
      <div id="plot-tags" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Nationalité des Auteurs</div>
      <div class="chart-sub">Répartition géographique des auteurs</div>
      <div id="plot-countries" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Répartition par Format d'Édition</div>
      <div class="chart-sub">Broché, Poche, Relié, Numérique, Audio</div>
      <div id="plot-formats" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Morphologie des Livres (Pagination)</div>
      <div class="chart-sub">Distribution par tranche de nombre de pages</div>
      <div id="plot-book-sizes" class="chart-box"></div>
    </div>
  `;

  if (typeof Plotly === "undefined") {
    ensurePlotlyAndRender("catalog", () => renderStatsCatalogTab(getFilteredBooksForStats()));
    return;
  }

  const buildPreview = (titles) => {
    const sample = titles.slice(0, 4).map((t) => `<br>• ${escapeHtml(t)}`).join("");
    return titles.length > 4 ? `${sample}<br><i>... et ${titles.length - 4} autre(s)</i>` : sample;
  };

  // 1. Genres
  const genreMap = {};
  books.forEach((b) => {
    (b.genres || []).forEach((g) => {
      const k = g.trim();
      if (!k) return;
      if (!genreMap[k]) genreMap[k] = [];
      if (!genreMap[k].includes(b.title)) genreMap[k].push(b.title);
    });
  });
  const sortedGenres = Object.entries(genreMap).sort((a, b) => a[1].length - b[1].length).slice(-10);
  Plotly.newPlot(
    "plot-genres",
    [
      {
        type: "bar",
        orientation: "h",
        y: sortedGenres.map((x) => x[0]),
        x: sortedGenres.map((x) => x[1].length),
        text: sortedGenres.map((x) => x[1].length),
        textposition: "auto",
        customdata: sortedGenres.map((x) => buildPreview(x[1])),
        marker: { color: "#6366F1" },
        hovertemplate: "<b>%{y}</b> : %{x} livre(s)<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({ showlegend: false, margin: { l: 110, r: 20, t: 12, b: 36 } }),
    { displayModeBar: false, responsive: true }
  );

  // 2. Fantasy Subgenres
  const subgMap = {};
  books.forEach((b) => {
    (b.fantasy_subgenres || []).forEach((s) => {
      const k = s.trim();
      if (!k || k === "Aucun") return;
      if (!subgMap[k]) subgMap[k] = [];
      if (!subgMap[k].includes(b.title)) subgMap[k].push(b.title);
    });
  });
  const sortedSubg = Object.entries(subgMap).sort((a, b) => a[1].length - b[1].length);
  Plotly.newPlot(
    "plot-subgenres",
    [
      {
        type: "bar",
        orientation: "h",
        y: sortedSubg.length ? sortedSubg.map((x) => x[0]) : ["Aucun sous-genre"],
        x: sortedSubg.length ? sortedSubg.map((x) => x[1].length) : [0],
        text: sortedSubg.map((x) => x[1].length),
        textposition: "auto",
        customdata: sortedSubg.map((x) => buildPreview(x[1])),
        marker: { color: "#D946EF" },
        hovertemplate: "<b>%{y}</b> : %{x} livre(s)<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({ showlegend: false, margin: { l: 130, r: 20, t: 12, b: 36 } }),
    { displayModeBar: false, responsive: true }
  );

  // 3. Tags Treemap
  const tagMap = {};
  books.forEach((b) => {
    (b.tags || []).forEach((t) => {
      const k = t.trim();
      if (!k) return;
      if (!tagMap[k]) tagMap[k] = [];
      if (!tagMap[k].includes(b.title)) tagMap[k].push(b.title);
    });
  });
  const sortedTags = Object.entries(tagMap).sort((a, b) => b[1].length - a[1].length).slice(0, 15);
  if (sortedTags.length > 0) {
    Plotly.newPlot(
      "plot-tags",
      [
        {
          type: "treemap",
          labels: sortedTags.map((x) => x[0]),
          parents: sortedTags.map(() => ""),
          values: sortedTags.map((x) => x[1].length),
          customdata: sortedTags.map((x) => buildPreview(x[1])),
          textinfo: "label+value",
          hovertemplate: "<b>%{label}</b> : %{value} livre(s)<br>%{customdata}<extra></extra>"
        }
      ],
      getBasePlotlyLayout({ margin: { l: 10, r: 10, t: 10, b: 10 } }),
      { displayModeBar: false, responsive: true }
    );
  } else {
    document.getElementById("plot-tags").innerHTML = `<div style="text-align:center;color:var(--muted);padding:40px;">Aucun tag/trope renseigné sur ce périmètre.</div>`;
  }

  // 4. Author Countries Donut
  const countryMap = {};
  books.forEach((b) => {
    const c = b.author_country || "Inconnu";
    if (!countryMap[c]) countryMap[c] = [];
    countryMap[c].push(`${b.title} (${b.author})`);
  });
  const sortedCountries = Object.entries(countryMap).sort((a, b) => b[1].length - a[1].length);
  Plotly.newPlot(
    "plot-countries",
    [
      {
        type: "pie",
        hole: 0.45,
        labels: sortedCountries.map((x) => x[0]),
        values: sortedCountries.map((x) => x[1].length),
        customdata: sortedCountries.map((x) => buildPreview(x[1])),
        textinfo: "percent",
        hovertemplate: "<b>%{label}</b> : %{value} livre(s) (%{percent})<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({
      margin: { l: 20, r: 20, t: 15, b: 75 },
      legend: { orientation: "h", yanchor: "top", y: -0.15, xanchor: "center", x: 0.5 }
    }),
    { displayModeBar: false, responsive: true }
  );

  // 5. Formats Pie
  const fmtMap = {};
  books.forEach((b) => {
    const f = b.format || "Broché";
    if (!fmtMap[f]) fmtMap[f] = [];
    fmtMap[f].push(b.title);
  });
  const sortedFmts = Object.entries(fmtMap).sort((a, b) => b[1].length - a[1].length);
  Plotly.newPlot(
    "plot-formats",
    [
      {
        type: "pie",
        hole: 0.35,
        labels: sortedFmts.map((x) => x[0]),
        values: sortedFmts.map((x) => x[1].length),
        customdata: sortedFmts.map((x) => buildPreview(x[1])),
        textinfo: "percent",
        hovertemplate: "<b>%{label}</b> : %{value} livre(s) (%{percent})<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({
      margin: { l: 20, r: 20, t: 15, b: 75 },
      legend: { orientation: "h", yanchor: "top", y: -0.15, xanchor: "center", x: 0.5 }
    }),
    { displayModeBar: false, responsive: true }
  );

  // 6. Book Sizes
  const sizeCats = ["< 300 p.", "300–499 p.", "500–799 p.", "800+ p."];
  const sizeMap = { "< 300 p.": [], "300–499 p.": [], "500–799 p.": [], "800+ p.": [] };
  books.forEach((b) => {
    const p = Number(b.page_count || 0);
    const label = `${b.title} (${p} p.)`;
    if (p < 300) sizeMap["< 300 p."].push(label);
    else if (p < 500) sizeMap["300–499 p."].push(label);
    else if (p < 800) sizeMap["500–799 p."].push(label);
    else sizeMap["800+ p."].push(label);
  });

  Plotly.newPlot(
    "plot-book-sizes",
    [
      {
        type: "bar",
        x: sizeCats,
        y: sizeCats.map((c) => sizeMap[c].length),
        text: sizeCats.map((c) => sizeMap[c].length),
        textposition: "auto",
        marker: { color: ["#38BDF8", "#818CF8", "#A855F7", "#EC4899"] },
        customdata: sizeCats.map((c) => buildPreview(sizeMap[c])),
        hovertemplate: "<b>%{x}</b> : %{y} livre(s)<br>%{customdata}<extra></extra>"
      }
    ],
    getBasePlotlyLayout({ showlegend: false, margin: { l: 38, r: 20, t: 15, b: 40 } }),
    { displayModeBar: false, responsive: true }
  );
}

// ------------------------------------------
// 4.4 SOUS-ONGLET NOTES & RADAR (RADAR 5 CRITÈRES + CORRÉLATION)
// ------------------------------------------
function renderStatsRatingsTab(books) {
  const box = document.getElementById("stats-subview-container");
  const rated = books.filter((b) => b.rating_global !== null && b.rating_global !== undefined && Number(b.rating_global) > 0);
  const avgGlobal = rated.length > 0 ? rated.reduce((a, b) => a + Number(b.rating_global), 0) / rated.length : 0;
  const favs = rated.filter((b) => Number(b.rating_global) >= 4.5);

  box.innerHTML = `
    <div class="kpi-grid kpi-grid-3">
      <div class="kpi-card">
        <div class="kpi-label">⭐ Note moyenne</div>
        <div class="kpi-value" style="color:#FBBF24;">${rated.length > 0 ? avgGlobal.toFixed(2) + " / 5" : "—"}</div>
        <div class="kpi-sub">sur ${rated.length} livre(s) noté(s)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">💛 Coups de cœur</div>
        <div class="kpi-value" style="color:#F472B6;">${favs.length}</div>
        <div class="kpi-sub">note ≥ 4.5 / 5</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">📊 Taux d'évaluation</div>
        <div class="kpi-value" style="color:#38BDF8;">${books.length > 0 ? Math.round((rated.length / books.length) * 100) : 0}%</div>
        <div class="kpi-sub">du périmètre sélectionné</div>
      </div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Profil d'Évaluation (Moyenne des 5 Sous-Critères)</div>
      <div class="chart-sub">Rythme • Personnages • Worldbuilding • Plume • Intrigue (/5)</div>
      <div id="plot-radar" class="chart-box"></div>
    </div>

    <div class="chart-card">
      <div class="chart-title">Note communauté vs ta note personnelle</div>
      <div class="chart-sub">Comparaison avec la ligne d'accord parfait (y = x)</div>
      <div id="plot-correlation" class="chart-box"></div>
    </div>
  `;

  if (typeof Plotly === "undefined") {
    ensurePlotlyAndRender("ratings", () => renderStatsRatingsTab(getFilteredBooksForStats()));
    return;
  }

  if (rated.length === 0) {
    document.getElementById("plot-radar").innerHTML = `<div style="text-align:center;color:var(--muted);padding:40px;">Aucun livre évalué dans ce périmètre.</div>`;
    document.getElementById("plot-correlation").innerHTML = `<div style="text-align:center;color:var(--muted);padding:40px;">Aucun livre évalué dans ce périmètre.</div>`;
    return;
  }

  const meanCrit = (field) => {
    const vals = rated.map((b) => b[field]).filter((v) => v !== null && v !== undefined && Number(v) > 0);
    return vals.length > 0 ? Math.round((vals.reduce((a, b) => a + Number(b), 0) / vals.length) * 100) / 100 : 0;
  };

  const rVals = [
    meanCrit("rating_pacing"),
    meanCrit("rating_chars"),
    meanCrit("rating_world"),
    meanCrit("rating_writing"),
    meanCrit("rating_plot")
  ];
  rVals.push(rVals[0]);
  const rCats = ["Rythme", "Personnages", "Worldbuilding", "Plume", "Intrigue", "Rythme"];

  Plotly.newPlot(
    "plot-radar",
    [
      {
        type: "scatterpolar",
        r: rVals,
        theta: rCats,
        fill: "toself",
        fillcolor: "rgba(99, 102, 241, 0.3)",
        line: { color: "#818CF8", width: 2 },
        hovertemplate: "<b>%{theta}</b> : %{r:.2f} / 5<extra></extra>"
      }
    ],
    {
      paper_bgcolor: "rgba(0,0,0,0)",
      font: { color: "#F8FAFC", size: 11 },
      polar: {
        bgcolor: "rgba(0,0,0,0)",
        radialaxis: { visible: true, range: [0, 5], gridcolor: "#334155", linecolor: "#334155" },
        angularaxis: { gridcolor: "#334155" }
      },
      margin: { l: 45, r: 45, t: 25, b: 25 },
      showlegend: false
    },
    { displayModeBar: false, responsive: true }
  );

  const bothRated = rated.filter((b) => b.popularity_score !== null && b.popularity_score !== undefined && Number(b.popularity_score) > 0);
  if (bothRated.length > 0) {
    Plotly.newPlot(
      "plot-correlation",
      [
        {
          type: "scatter",
          mode: "markers",
          name: "Livres notés",
          x: bothRated.map((b) => b.popularity_score),
          y: bothRated.map((b) => b.rating_global),
          text: bothRated.map((b) => `${b.title} (${b.author})`),
          marker: { size: 10, color: "#38BDF8" },
          hovertemplate: "<b>%{text}</b><br>Communauté : %{x}/5<br>Ta note : %{y}/5<extra></extra>"
        },
        {
          type: "scatter",
          mode: "lines",
          name: "Accord parfait (y=x)",
          x: [2, 5],
          y: [2, 5],
          line: { color: "#64748B", dash: "dash" }
        }
      ],
      getBasePlotlyLayout({
        xaxis: { title: "Note Communauté (/5)", range: [2.2, 5.1], gridcolor: "#334155" },
        yaxis: { title: "Ta note (/5)", range: [1.0, 5.2], gridcolor: "#334155" },
        margin: { l: 48, r: 20, t: 15, b: 70 }
      }),
      { displayModeBar: false, responsive: true }
    );
  } else {
    document.getElementById("plot-correlation").innerHTML = `<div style="text-align:center;color:var(--muted);padding:40px;">Ajoute une note communauté sur tes livres notés pour voir la corrélation.</div>`;
  }
}

// ------------------------------------------
// 4.5 SOUS-ONGLET 🧬 MON ADN LECTEUR (ANALYSEUR HOLISTIQUE)
// ------------------------------------------
function renderStatsDnaTab() {
  const box = document.getElementById("stats-subview-container");
  if (!box || typeof window.computeReaderDna !== "function") return;
  const dna = window.computeReaderDna();

  const maxSpeed = Math.max(1, ...dna.speedCurve.map((c) => c.pph));
  const maxSlotPct = Math.max(1, ...dna.slots.map((s) => s.pct));

  box.innerHTML = `
    <div class="dna-hero">
      <div class="dna-eyebrow">Ton archétype lecteur</div>
      <div class="dna-emoji" aria-hidden="true">${dna.archetype.emoji}</div>
      <div class="dna-title">${escapeHtml(dna.archetype.title)}</div>
      <p class="dna-long">${escapeHtml(dna.archetype.long || dna.archetype.desc)}</p>
      ${dna.ready ? `
        <div class="dna-stats">
          <span><b>${dna.finishedCount}</b> terminés</span>
          <span><b>${dna.totalHours} h</b> lues</span>
          ${dna.avgRating ? `<span><b>${String(dna.avgRating).replace(".", ",")}/5</b> en moyenne</span>` : ""}
        </div>
        <button class="btn btn-primary" style="width:100%;margin-top:14px;" onclick="window.exportReaderDnaStory()">${icon("share")} Partager ma carte ADN</button>
      ` : ""}
    </div>

    ${!dna.ready ? `
      <div class="card">
        <div class="card-title">Pour révéler ton archétype</div>
        ${[
          ["Livres terminés", dna.progress.books, dna.progress.needBooks, ""],
          ["Heures de lecture", dna.progress.hours, dna.progress.needHours, " h"]
        ].map(([label, cur, need, unit]) => `
          <div class="dna-progress">
            <div class="dna-progress-head"><span>${label}</span><b>${Math.min(cur, need)}${unit} / ${need}${unit}</b></div>
            <div class="progress-track" style="height:8px;"><div class="progress-fill" style="width:${Math.min(100, Math.round((cur / need) * 100))}%;"></div></div>
          </div>
        `).join("")}
      </div>
    ` : ""}

    ${dna.traits && dna.traits.length > 0 ? `
      <div class="card">
        <div class="card-title">Ce qui te caractérise aussi</div>
        ${dna.traits.slice(0, 4).map((t) => `
          <div class="dna-trait">
            <span class="dna-trait-emoji" aria-hidden="true">${t.emoji}</span>
            <div>
              <div class="dna-trait-label">${escapeHtml(t.label)}</div>
              <div class="dna-trait-detail">${escapeHtml(t.detail)}</div>
            </div>
          </div>
        `).join("")}
      </div>
    ` : ""}

    ${dna.portrait && dna.portrait.length > 0 ? `
      <div class="card">
        <div class="card-title">Ton portrait en chiffres</div>
        ${dna.portrait.map((r) => `
          <div class="dna-row">
            <span class="dna-row-emoji" aria-hidden="true">${r.emoji}</span>
            <div>
              <div class="dna-row-title">${escapeHtml(r.title)}</div>
              <div class="dna-row-text">${escapeHtml(r.text)}</div>
            </div>
          </div>
        `).join("")}
      </div>
    ` : ""}

    ${dna.nextStep ? `
      <div class="card dna-next">
        <div class="card-title">Ton prochain défi</div>
        <p>${escapeHtml(dna.nextStep)}</p>
      </div>
    ` : ""}

    <div class="card">
      <div style="font-weight:800;font-size:0.95rem;margin-bottom:6px;">🎯 Moteurs de tes coups de cœur</div>
      ${dna.rankedCriteria.length >= 2 ? `
        <div style="font-size:0.82rem;color:#CBD5E1;margin-bottom:10px;line-height:1.45;">
          ${dna.topDriver
            ? `Ton critère le plus décisif est <b>${dna.topDriver.emoji} ${dna.topDriver.label}</b> (moyenne <b>${dna.topDriver.avgTop}/5</b> sur tes meilleures lectures)${dna.forgivenCriterion && dna.forgivenCriterion.key !== dna.topDriver.key ? `, tandis que tu pardonnes plus facilement <b>${dna.forgivenCriterion.emoji} ${dna.forgivenCriterion.label}</b>.` : "."}`
            : "Pour l'instant, tes critères pèsent à égalité dans tes coups de cœur. Les écarts apparaîtront au fil de tes notes."}
        </div>
        <div style="display:grid;gap:8px;">
          ${dna.rankedCriteria.map((c) => {
            const barW = Math.max(8, Math.round((c.avgTop / 5) * 100));
            return `
              <div>
                <div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-bottom:3px;">
                  <span>${c.emoji} <b>${c.label}</b></span>
                  <span style="color:var(--primary-light);">Tops : <b>${c.avgTop}/5</b> <span style="color:var(--muted);">(moy. ${c.avgAll})</span></span>
                </div>
                <div class="progress-track" style="height:7px;">
                  <div class="progress-fill" style="width:${barW}%;"></div>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      ` : `
        <div style="font-size:0.82rem;color:var(--muted);">
          Note au moins 3 livres avec les critères détaillés (Intrigue, Personnages, Worldbuilding, Plume, Rythme) pour révéler ce qui déclenche tes coups de cœur.
        </div>
      `}
    </div>

    <div class="card">
      <div style="font-weight:800;font-size:0.95rem;margin-bottom:6px;">📈 Dynamique de vitesse au fil d'un livre</div>
      <div style="font-size:0.82rem;color:#CBD5E1;margin-bottom:10px;">${escapeHtml(dna.curveInsight)}</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
        ${dna.speedCurve.map((c) => {
          const pctH = c.pph > 0 ? Math.max(18, Math.round((c.pph / maxSpeed) * 100)) : 8;
          return `
            <div style="background:rgba(15,23,42,0.55);border:1px solid var(--border);border-radius:10px;padding:10px 6px;text-align:center;">
              <div style="height:56px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:6px;">
                <div style="width:32px;height:${pctH}%;background:linear-gradient(180deg,#38BDF8,#6366F1);border-radius:6px 6px 2px 2px;"></div>
              </div>
              <div style="font-weight:800;font-size:0.92rem;color:${c.pph > 0 ? "#F8FAFC" : "var(--muted)"};">${c.pph > 0 ? `${c.pph} p/h` : "—"}</div>
              <div style="font-size:0.7rem;color:var(--muted);margin-top:2px;">${c.label}</div>
            </div>
          `;
        }).join("")}
      </div>
    </div>

    <div class="card">
      <div style="font-weight:800;font-size:0.95rem;margin-bottom:8px;">🕒 Habitudes horaires & Style</div>
      <div style="display:grid;gap:7px;margin-bottom:10px;">
        ${dna.slots.map((sl) => {
          const w = Math.max(4, Math.round((sl.pct / maxSlotPct) * 100));
          const isPeak = sl.id === dna.peakTimeSlot.id && sl.pct > 0;
          return `
            <div>
              <div style="display:flex;justify-content:space-between;font-size:0.77rem;margin-bottom:2px;">
                <span>${sl.emoji} ${sl.label} ${isPeak ? '<b style="color:#38BDF8;">★ Pic</b>' : ""}</span>
                <span><b>${sl.pct}%</b>${sl.pph > 0 ? ` <span style="color:var(--muted);">(${sl.pph} p/h)</span>` : ""}</span>
              </div>
              <div class="progress-track" style="height:6px;">
                <div class="progress-fill" style="width:${w}%;background:${isPeak ? "linear-gradient(90deg,#38BDF8,#818CF8)" : "rgba(129,140,248,0.55)"};"></div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;font-size:0.77rem;color:#CBD5E1;padding-top:8px;border-top:1px solid var(--border);">
        <span>🎯 Focus : <b>${dna.focusPct}%</b> vs 🛋️ Détente : <b>${100 - dna.focusPct}%</b></span>
        <span>•</span>
        <span>📅 Week-end : <b>${dna.weekendPct}%</b></span>
        ${dna.peakSpeedSlot ? `<span>•</span><span>⚡ Plus rapide : <b>${dna.peakSpeedSlot.emoji} ${dna.peakSpeedSlot.pph} p/h</b></span>` : ""}
      </div>
    </div>

    <div class="card">
      <div style="font-weight:800;font-size:0.95rem;margin-bottom:8px;">📚 Empreinte Genres, DNF & Thèmes de tes notes</div>
      ${dna.genreStats.length > 0 ? `
        <div style="display:grid;gap:6px;margin-bottom:12px;">
          ${dna.genreStats.map((g) => `
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.8rem;padding:6px 9px;background:rgba(15,23,42,0.5);border-radius:8px;">
              <b>${escapeHtml(g.genre)}</b>
              <span style="color:var(--muted);">
                <b style="color:var(--text);">${g.read}</b> lus
                ${g.avgRating ? ` • <b style="color:#FBBF24;">★ ${g.avgRating}</b>` : ""}
                ${g.dnf > 0 ? ` • <span style="color:#F87171;">${g.dnfRate}% DNF</span>` : ""}
              </span>
            </div>
          `).join("")}
        </div>
      ` : `<div style="font-size:0.8rem;color:var(--muted);margin-bottom:10px;">Termine quelques livres pour voir ton empreinte par genre.</div>`}

      ${dna.topKeywords.length > 0 ? `
        <div style="font-size:0.76rem;color:var(--muted);margin-bottom:6px;">💬 Mots & motifs récurrents dans tes notes et critiques :</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${dna.topKeywords.map((k) => `<span style="padding:4px 10px;border-radius:999px;background:rgba(56,189,248,0.14);border:1px solid rgba(56,189,248,0.35);font-size:0.76rem;color:#7DD3FC;">#${escapeHtml(k.word)} <span style="opacity:0.7;">(${k.count})</span></span>`).join("")}
        </div>
      ` : `<div style="font-size:0.78rem;color:var(--muted);">Ajoute des notes et critiques finales pour extraire tes thèmes récurrents.</div>`}
    </div>
  `;
}

