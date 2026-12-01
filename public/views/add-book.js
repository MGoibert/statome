/**
 * StaTome — Vue 3 : Ajouter un livre (Scanner code-barres ZBar WASM, Recherche rapide & Fiche compacte)
 */

// ==========================================
// 3. VUE AJOUTER UN LIVRE (SCAN CODE-BARRES VIDÉO PAR DÉFAUT !)
// ==========================================
function renderAddView() {
  const el = document.getElementById("view-add");
  const d = state.addDraft;
  const isCam = state.addMode === "camera";
  const curY = new Date().getFullYear();
  const years = ["Aucune"];
  for (let y = curY - 1; y <= curY + 5; y++) years.push(String(y));

  const resultsHtml = state.searchResults
    .map(
      (r, idx) => `
      <div class="lib-card" onclick="window.applyEnrichedBook(${idx})">
        ${renderCover({ url: r.cover_url, title: r.title, w: 48, h: 72, radius: 6 })}
        <div style="flex:1;min-width:0;">
          <div style="font-weight:700;font-size:0.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(r.title)}</div>
          <div style="font-size:0.78rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(r.author)} • ${r.page_count} p.</div>
        </div>
        <span style="color:var(--primary-light);font-weight:700;font-size:0.8rem;flex-shrink:0;">Choisir</span>
      </div>
    `
    )
    .join("");

  const hasDraftBook = Boolean((d.title || "").trim() || state.addFormManualOpen);
  const currentGenreList = String(d.genres || "").split(",").map((x) => x.trim()).filter(Boolean);
  const isAudioDraft = isAudioFormat(d.format);
  const isMagDraft = isMagazineFormat(d.format);
  const isGraphicDraft = isGraphicSeriesFormat(d.format);
  const isTrackedDraft = isMagDraft || isGraphicDraft;

  const formCardHtml = !hasDraftBook ? `
    <div style="display:flex;justify-content:center;align-items:center;gap:14px;flex-wrap:wrap;margin-top:6px;padding:8px 4px;font-size:0.8rem;color:var(--muted);">
      <a href="#" onclick="event.preventDefault();window.openManualBookDraft();" style="color:var(--primary-light);font-weight:700;text-decoration:none;">Saisir un livre à la main</a>
      <span>•</span>
      <a href="#" onclick="event.preventDefault();window.openCsvImportModal();" style="color:var(--primary-light);font-weight:700;text-decoration:none;">Importer un fichier CSV</a>
    </div>
  ` : `
    <div class="card">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:10px;">
        <div style="display:flex;gap:12px;align-items:center;min-width:0;">
          ${renderCover({ url: d.cover_url, title: d.title || "Nouveau livre", w: 56, h: 84, radius: 8, shadow: true })}
          <div style="min-width:0;">
            <div style="font-weight:800;font-size:1.05rem;">${isGraphicDraft ? "Série manga / BD" : (isMagDraft ? "Revue" : "Livre à ajouter")}</div>
          </div>
        </div>
        <button type="button" class="btn" style="padding:5px 10px;font-size:0.75rem;flex-shrink:0;" onclick="window.resetAddDraft()">Vider</button>
      </div>

      ${state.scanNotFound ? `
        <div class="scan-notice" role="status">
          <div><b>Code ${escapeHtml(state.scanNotFound)} introuvable</b> dans nos bases. Les livres très récents ne sont pas toujours référencés.</div>
          <button type="button" class="btn btn-primary" onclick="window.searchByTitleKeepingCode()">${icon("search", { size: 16 })} Chercher par titre</button>
          <div class="scan-notice-sub">Le code scanné sera conservé sur la fiche.</div>
        </div>
      ` : ""}

      <div class="grid-2">
        <div>
          <label id="add-title-label">${isGraphicDraft ? "Nom de la série *" : (isMagDraft ? "Nom de la revue *" : "Titre *")}</label>
          <input id="add-title" value="${escapeHtml(d.title)}" oninput="window.syncAddDraft()" placeholder="${isGraphicDraft ? "Ex: One Piece, Naruto, Astérix" : "Titre de l'ouvrage"}" />
        </div>
        <div>
          <label>Auteur *</label>
          <input id="add-author" value="${escapeHtml(d.author)}" oninput="window.syncAddDraft()" placeholder="Nom de l'auteur" />
        </div>
      </div>

      <div class="grid-3">
        <div>
          <label id="add-pages-label">${isGraphicDraft ? "Pages / tome (réf.)" : "Pages *"}</label>
          <input type="number" id="add-pages" value="${escapeHtml(d.page_count)}" oninput="window.syncAddDraft()" />
        </div>
        <div>
          <label>Format</label>
          <select id="add-format" onchange="window.onAddFormatChange()">
            ${BOOK_FORMATS.map((f) => `<option value="${escapeHtml(f)}" ${d.format === f ? "selected" : ""}>${escapeHtml(f)}</option>`).join("")}
          </select>
        </div>
        <div>
          <label>Statut initial</label>
          <select id="add-status" onchange="window.syncAddDraft()">
            ${BOOK_STATUSES.map((s) => `<option value="${escapeHtml(s)}" ${normalizeBookStatus(d.status) === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
          </select>
        </div>
      </div>

      <div id="add-series-row" class="grid-2" style="display:${isTrackedDraft ? "none" : "grid"};">
        <div>
          <label>Série / Saga (opt.)</label>
          <input id="add-series" value="${escapeHtml(d.series_name)}" oninput="window.syncAddDraft()" placeholder="Nom de la saga" />
        </div>
        <div>
          <label>Tome (opt.)</label>
          <input type="number" step="0.5" id="add-vol" value="${escapeHtml(d.series_volume)}" oninput="window.syncAddDraft()" placeholder="Ex: 1" />
        </div>
      </div>

      <div id="add-audio-dur-row" style="display:${isAudioDraft ? "block" : "none"};margin-top:8px;padding:10px;border-radius:10px;background:rgba(99,102,241,0.1);border:1px solid rgba(99,102,241,0.35);">
        <div style="font-size:0.85rem;font-weight:700;color:var(--primary-light);margin-bottom:6px;">Durée du livre audio (facultatif)</div>
        <div class="grid-2">
          <div>
            <label style="font-size:0.74rem;">Heures</label>
            <input type="number" min="0" id="add-audio-h" value="${escapeHtml(d.audio_duration_hours)}" oninput="window.syncAddDraft()" placeholder="Ex: 14" />
          </div>
          <div>
            <label style="font-size:0.74rem;">Minutes</label>
            <input type="number" min="0" max="59" id="add-audio-m" value="${escapeHtml(d.audio_duration_mins)}" oninput="window.syncAddDraft()" placeholder="Ex: 30" />
          </div>
        </div>
      </div>

      <div id="add-mag-issues-row" style="display:${isMagazineFormat(d.format) ? "block" : "none"};margin-top:8px;">
        <details class="add-volume-box" ${(d.magazine_issues_raw || d.magazine_est_current_num) ? "open" : ""}>
          <summary>Ajouter des numéros maintenant (facultatif)</summary>
          <div class="grid-2" style="margin-top:8px;">
            <div>
              <label for="add-mag-issues-raw" style="margin-top:2px;">Numéros</label>
              <input id="add-mag-issues-raw" value="${escapeHtml(d.magazine_issues_raw || "")}" oninput="window.syncAddDraft()" placeholder="570-584, HS 12" />
            </div>
            <div>
              <label for="add-mag-issues-status" style="margin-top:2px;">Statut</label>
              <select id="add-mag-issues-status" onchange="window.syncAddDraft()">
                ${["À lire", "Terminé", "En cours", "Wishlist"].map((st) => `<option value="${st}" ${(d.magazine_issues_status || "À lire") === st ? "selected" : ""}>${st}</option>`).join("")}
              </select>
            </div>
          </div>
          <label for="add-mag-frequency">Périodicité</label>
          <select id="add-mag-frequency" onchange="window.syncAddDraft()">
            ${MAGAZINE_FREQUENCIES.map((f) => `<option value="${f.value}" ${(d.magazine_frequency || "") === f.value ? "selected" : ""}>${f.label}</option>`).join("")}
          </select>
          ${d.magazine_est_current_num ? `
            <div style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:0.85rem;">
              <span>Dernier numéro estimé : <b style="color:#FBBF24;">n° ${d.magazine_est_current_num}</b></span>
              <button type="button" class="btn" style="padding:6px 10px;font-size:0.8rem;" onclick="window.useEstimatedLatestMagIssue(${d.magazine_est_current_num})">Utiliser le n° ${d.magazine_est_current_num}</button>
            </div>
          ` : ""}
        </details>
      </div>

      <div id="add-graphic-issues-row" style="display:${isGraphicDraft ? "block" : "none"};margin-top:8px;">
        <details class="add-volume-box" ${d.magazine_issues_raw ? "open" : ""}>
          <summary>Ajouter des tomes maintenant (facultatif)</summary>
          <div class="grid-2" style="margin-top:8px;">
            <div>
              <label for="add-graphic-issues-raw" style="margin-top:2px;">Tomes</label>
              <input id="add-graphic-issues-raw" value="${escapeHtml(d.magazine_issues_raw || "")}" oninput="window.syncAddDraft()" placeholder="1-30, HS 1" />
            </div>
            <div>
              <label for="add-graphic-issues-status" style="margin-top:2px;">Statut</label>
              <select id="add-graphic-issues-status" onchange="window.syncAddDraft();const w=document.getElementById('add-graphic-past-wrap');if(w)w.style.display=this.value==='Terminé'?'flex':'none';">
                ${["À lire", "Terminé", "En cours", "Wishlist"].map((st) => `<option value="${st}" ${(d.magazine_issues_status || "À lire") === st ? "selected" : ""}>${st}</option>`).join("")}
              </select>
            </div>
          </div>
          <label id="add-graphic-past-wrap" style="display:${(d.magazine_issues_status || "À lire") === "Terminé" ? "flex" : "none"};align-items:center;gap:7px;margin-top:8px;cursor:pointer;color:var(--text);font-size:0.85rem;">
            <input type="checkbox" id="add-graphic-issues-past" ${d.magazine_issues_past ? "checked" : ""} onchange="window.syncAddDraft()" style="width:auto;margin:0;" />
            <span>Lus il y a longtemps (sans date de fin)</span>
          </label>
        </details>
      </div>

      <label>Genre</label>
      <div class="chips-wrap" style="margin-bottom:6px;">
        ${MAIN_GENRES.map((mg) => {
          const sel = currentGenreList.some((x) => x.toLowerCase() === mg.toLowerCase());
          return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleDraftMainGenre('${escapeJsAttr(mg)}')">${escapeHtml(mg)}</span>`;
        }).join("")}
      </div>

      <label>Sous-genres</label>
      <div class="chips-wrap" style="margin-bottom:6px;">
        ${getSubgenresForGenres(d.genres, d.fantasy_subgenres).map((sg) => {
          const sel = (d.fantasy_subgenres || []).includes(sg);
          return `<span class="chip-check ${sel ? "selected" : ""}" onclick="window.toggleDraftSubgenre('${escapeJsAttr(sg)}')">${escapeHtml(sg)}</span>`;
        }).join("")}
      </div>

      <div>
        <label for="add-tags">Tropes (séparés par des virgules)</label>
        <input id="add-tags" value="${escapeHtml(d.tags)}" oninput="window.syncAddDraft()" placeholder="Enemies to Lovers, Huis clos…" />
        ${(typeof location !== "undefined" && /staging/i.test(location.hostname) && d.ai_debug) ? `<div style="font-size:0.7rem;margin-top:3px;color:${d.ai_debug.startsWith("🤖") ? "#34D399" : "var(--muted)"};">${escapeHtml(d.ai_debug)}</div>` : ""}
      </div>

      ${(d.summary || "").trim() ? `
        <div class="summary-card" style="margin:10px 0 0;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:3px;">
            <span style="font-size:0.74rem;font-weight:700;color:var(--primary-light);">Résumé</span>
            <span style="font-size:0.68rem;color:var(--muted);">Source : Apple Books</span>
          </div>
          <div id="sum-txt-add-draft" class="summary-text clamped-2">${escapeHtml(d.summary)}</div>
          ${d.summary.length > 150 ? `<button type="button" class="summary-toggle-btn" onclick="window.toggleSummaryClamp('add-draft', 'clamped-2', this)">Lire la suite ▾</button>` : ""}
        </div>
      ` : ""}

      <details style="margin-top:12px;background:rgba(15,23,42,0.5);border:1px solid var(--border);border-radius:10px;padding:9px 11px;">
        <summary style="cursor:pointer;font-size:0.85rem;font-weight:700;color:var(--primary-light);">Plus de détails (prix, éditeur, ISBN, PAL…)</summary>
        <div style="margin-top:8px;">
          <div class="grid-2">
            <div>
              <label style="margin-top:2px;">Mois de la PAL</label>
              <select id="add-pal-m" onchange="window.syncAddDraft()">
                ${["Aucun", ...FRENCH_MONTHS].map((m) => `<option value="${m}" ${d.pal_month_name === m ? "selected" : ""}>${m}</option>`).join("")}
              </select>
            </div>
            <div>
              <label style="margin-top:2px;">Année de la PAL</label>
              <select id="add-pal-y" onchange="window.syncAddDraft()">
                ${years.map((y) => `<option value="${y}" ${String(d.pal_year_val) === y ? "selected" : ""}>${y}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="grid-3">
            <div>
              <label>Prix (€)</label>
              <input type="number" step="0.1" id="add-price" value="${escapeHtml(d.price)}" oninput="window.syncAddDraft()" placeholder="Ex: 22.90" />
            </div>
            <div>
              <label>Chapitres</label>
              <input type="number" id="add-chaps" value="${escapeHtml(d.chapter_count)}" oninput="window.syncAddDraft()" placeholder="0" />
            </div>
            <div>
              <label for="add-pop">Note communauté (/5)</label>
              <input type="number" step="0.05" id="add-pop" value="${escapeHtml(d.popularity_score)}" oninput="window.syncAddDraft()" placeholder="Ex: 4.15" />
            </div>
          </div>
          <div class="grid-3">
            <div>
              <label>Éditeur</label>
              <input id="add-publisher" value="${escapeHtml(d.publisher)}" oninput="window.syncAddDraft()" />
            </div>
            <div>
              <label>Pays auteur</label>
              <input id="add-country" value="${escapeHtml(d.author_country)}" oninput="window.syncAddDraft()" />
            </div>
            <div>
              <label>Année</label>
              <input type="number" id="add-year" value="${escapeHtml(d.publication_year)}" oninput="window.syncAddDraft()" />
            </div>
          </div>
          <div class="grid-2">
            <div>
              <label>ISBN-13</label>
              <input id="add-isbn" value="${escapeHtml(d.isbn)}" oninput="window.syncAddDraft()" />
            </div>
            <div>
              <label>URL Couverture</label>
              <input id="add-cover" value="${escapeHtml(d.cover_url)}" oninput="window.syncAddDraft()" placeholder="https://..." />
            </div>
          </div>
        </div>
      </details>

      <button id="add-submit-btn" class="btn btn-primary" style="width:100%;margin-top:14px;padding:14px;" onclick="window.submitNewBook()" ${state.addSubmitting ? "disabled" : ""}>
        ${icon("check")} Ajouter à ma bibliothèque
      </button>
    </div>
  `;

  el.innerHTML = `
    <div class="mode-toggle" style="margin-bottom:12px;">
      <button class="mode-btn ${isCam ? "active-focus" : ""}" onclick="window.setAddMode('camera')">
        ${icon("scan")} Scanner
      </button>
      <button class="mode-btn ${!isCam ? "active-focus" : ""}" onclick="window.setAddMode('search')">
        ${icon("search")} Rechercher
      </button>
    </div>

    ${isCam ? `
      <div class="card" style="text-align:center;">
        ${!state.cameraActive ? `
          <button class="btn btn-primary" style="width:100%;padding:14px;font-size:1rem;" onclick="window.startBarcodeCamera()">
            📸 Allumer la caméra pour scanner
          </button>
          <div style="font-size:0.82rem;color:var(--muted);margin-top:8px;">
            Pointez la caméra vers le code-barres ISBN au dos du livre : la fiche se remplit toute seule !
          </div>
        ` : `
          <button class="btn btn-danger" style="width:100%;margin-bottom:8px;" onclick="window.stopBarcodeCamera()">
            🛑 Éteindre la caméra
          </button>
          <div style="font-size:0.8rem;color:var(--primary-light);margin-bottom:6px;">
            📹 Visée en direct : placez le code-barres du livre face à l'objectif...
          </div>
        `}
        <div class="scanner-viewport" style="display:${state.cameraActive ? "block" : "none"};">
          <video id="live-barcode-video" autoplay muted playsinline webkit-playsinline></video>
          <div id="barcode-scanner-box"></div>
          ${state.cameraActive ? `
            <div class="scanner-overlay" aria-hidden="true">
              <div class="scanner-reticle">
                <div class="scanner-laser"></div>
              </div>
            </div>
          ` : ""}
        </div>
        ${state.cameraActive ? `
          <div id="scanner-live-status" style="font-size:0.74rem;color:#34D399;margin-top:6px;">
            ⏳ Initialisation du flux vidéo...
          </div>
          <div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:6px;margin-top:8px;">
            <span style="font-size:0.76rem;color:var(--muted);">🔍 Zoom :</span>
            ${[1, 1.5, 2].map((z) => `
              <button class="btn cam-zoom-btn ${state.cameraZoom === z ? "btn-primary" : ""}" data-zoom="${z}" style="padding:4px 10px;font-size:0.78rem;" onclick="window.setCameraZoom(${z})">${z}x</button>
            `).join("")}
            <button id="cam-lens-btn" class="btn" style="display:${state.rearCameras.length > 1 ? "inline-flex" : "none"};padding:4px 10px;font-size:0.78rem;" onclick="window.cycleRearCamera()">
              🔄 Objectif (${state.rearCameraIdx + 1}/${Math.max(1, state.rearCameras.length)})
            </button>
            <button id="cam-torch-btn" class="btn ${state.cameraTorch ? "btn-warning" : ""}" style="display:${state.cameraHasTorch ? "inline-flex" : "none"};padding:4px 10px;font-size:0.78rem;" onclick="window.toggleCameraTorch()">
              🔦 Flash
            </button>
          </div>
        ` : ""}
        <div id="scanner-slow-hint" style="display:${state.cameraActive && state.cameraSlowHint ? "block" : "none"};margin-top:8px;padding:8px 10px;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.35);border-radius:8px;font-size:0.8rem;color:#fde68a;text-align:left;">
          💡 <b>Astuce :</b> passez en zoom <b>2x</b> en tenant le livre à 20 cm (pour une mise au point nette), ou utilisez le bouton <b>Photo</b> ci-dessous.
        </div>
        <div style="margin-top:10px;">
          <input type="file" id="barcode-photo-input" accept="image/*" capture="environment" style="display:none;" onchange="window.handleBarcodePhoto(event)" />
          <button class="btn" style="width:100%;padding:10px;font-size:0.85rem;border:1px dashed var(--primary-light);color:var(--primary-light);" onclick="document.getElementById('barcode-photo-input').click()">
            📷 Ou prendre une photo nette du code-barres
          </button>
        </div>
        ${state.cameraError ? `
          <div style="margin-top:10px;padding:10px 12px;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.4);border-radius:10px;font-size:0.83rem;color:#fecaca;text-align:left;">
            <div style="font-weight:700;margin-bottom:4px;">⚠️ ${escapeHtml(state.cameraError.title)}</div>
            <div style="color:#fee2e2;line-height:1.4;">${escapeHtml(state.cameraError.hint)}</div>
            ${state.cameraError.tech ? `<div style="margin-top:6px;font-size:0.72rem;color:#fca5a5;opacity:0.85;">Détail technique : ${escapeHtml(state.cameraError.tech)}</div>` : ""}
            <button class="btn" style="margin-top:8px;padding:6px 10px;font-size:0.78rem;" onclick="window.setAddMode('search')">
              🔍 Passer à la recherche manuelle
            </button>
          </div>
        ` : ""}
        ${state.lastScannedCode ? `
          <div style="margin-top:10px;padding:8px 12px;background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.4);border-radius:8px;font-size:0.84rem;color:#6ee7b7;">
            ✅ Dernier ISBN scanné : <b>${escapeHtml(state.lastScannedCode)}</b> — <i>${escapeHtml(d.title)}</i>
          </div>
        ` : ""}
      </div>
    ` : `
      <div class="card">
        <label for="ext-search-q" style="margin-top:0;font-size:0.85rem;color:var(--text);">Titre, auteur, ISBN ou lien (Amazon, Kobo, Fnac, Audible…)</label>
        <div class="search-row">
          <input type="search" id="ext-search-q" value="${escapeHtml(state.extSearchQuery || "")}" placeholder="Ex. Le Nom du vent" enterkeyhint="search" oninput="window.onExtSearchInput(this.value)" onpaste="window.onExtSearchPaste(event)" onkeydown="if(event.key==='Enter')window.runExternalSearch()" />
          <button class="btn btn-primary btn-icon" onclick="window.runExternalSearch()" aria-label="Chercher">${icon("search", { size: 20 })}</button>
        </div>
        <div class="format-row" role="group" aria-label="Format">
          <span class="format-row-label">Format</span>
          ${[
            { fmt: "Broché", label: "Papier" },
            { fmt: "Numérique (E-book)", label: "Liseuse" },
            { fmt: "Livre Audio", label: "Audio" },
            { fmt: "Série Manga / BD / Comics", label: "Manga / BD" },
            { fmt: "Magazine / Revue", label: "Revue" }
          ].map((opt) => {
            const isSel = (opt.fmt === "Broché" && ["Broché", "Poche", "Relié / Collector", "Relié"].includes(d.format)) ||
              (opt.fmt === "Numérique (E-book)" && /num[ée]rique/i.test(d.format || "")) ||
              (opt.fmt === "Livre Audio" && /audio/i.test(d.format || "")) ||
              d.format === opt.fmt;
            return `<button type="button" class="pill quick-fmt-pill ${isSel ? "active" : ""}" aria-pressed="${isSel}" data-fmt="${opt.fmt}" onclick="window.setQuickAddFormat('${opt.fmt}')">${opt.label}</button>`;
          }).join("")}
        </div>
        <div id="ext-autocomplete-box" style="margin-top:8px;"></div>
        <div id="add-enrich-banner" style="display:${state.enrichLoadingText ? "flex" : "none"};align-items:center;gap:8px;margin-top:8px;padding:9px 11px;border-radius:10px;background:rgba(99,102,241,0.14);border:1px solid rgba(99,102,241,0.4);font-size:0.8rem;color:var(--primary-light);font-weight:600;">
          <span class="mini-spinner"></span>
          <span id="add-enrich-banner-text">${escapeHtml(state.enrichLoadingText || "")}</span>
        </div>
        ${resultsHtml ? `<div style="display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-top:12px;">${resultsHtml}</div>` : ""}
      </div>
    `}

    ${formCardHtml}
  `;
}

window.openManualBookDraft = function () {
  state.addFormManualOpen = true;
  renderAddView();
};

/**
 * Vide la fiche d'ajout. Seuls les choix de l'utilisatrice (format, statut, PAL) sont conservés :
 * aucune donnée du livre précédent (auteur, série, genres, résumé…) ne passe au suivant.
 */
window.resetAddDraft = function ({ render = true } = {}) {
  state.addFormManualOpen = false;
  state.lastScannedCode = "";
  state.scanNotFound = "";
  state.searchResults = [];
  const keep = state.addDraft || {};
  state.addDraft = {
    ...window.newAddDraft(),
    format: keep.format || "Broché",
    status: keep.status || "Bibliothèque",
    pal_month_name: keep.pal_month_name || "Aucun",
    pal_year_val: keep.pal_year_val || String(new Date().getFullYear())
  };
  if (render) renderAddView();
};

window.setAddMode = async function (mode) {
  if (state.cameraActive && mode !== "camera") {
    await window.stopBarcodeCamera();
  }
  state.addMode = mode;
  renderAddView();
};

window.syncAddDraft = function () {
  if (!document.getElementById("add-title")) return;
  const g = (id, fallback = "") => {
    const el = document.getElementById(id);
    return el ? el.value : fallback;
  };
  state.addDraft.title = g("add-title", state.addDraft.title);
  state.addDraft.author = g("add-author", state.addDraft.author);
  state.addDraft.series_name = g("add-series", state.addDraft.series_name);
  state.addDraft.series_volume = g("add-vol", state.addDraft.series_volume);
  state.addDraft.page_count = g("add-pages", state.addDraft.page_count);
  state.addDraft.chapter_count = g("add-chaps", state.addDraft.chapter_count);
  state.addDraft.price = g("add-price", state.addDraft.price);
  state.addDraft.format = g("add-format", state.addDraft.format);
  state.addDraft.audio_duration_hours = g("add-audio-h", state.addDraft.audio_duration_hours);
  state.addDraft.audio_duration_mins = g("add-audio-m", state.addDraft.audio_duration_mins);
  if (isGraphicSeriesFormat(state.addDraft.format)) {
    state.addDraft.magazine_issues_raw = g("add-graphic-issues-raw", state.addDraft.magazine_issues_raw);
    state.addDraft.magazine_issues_status = g("add-graphic-issues-status", state.addDraft.magazine_issues_status || "À lire");
    const pastEl = document.getElementById("add-graphic-issues-past");
    if (pastEl) state.addDraft.magazine_issues_past = Boolean(pastEl.checked);
  } else {
    state.addDraft.magazine_issues_raw = g("add-mag-issues-raw", state.addDraft.magazine_issues_raw);
    state.addDraft.magazine_issues_status = g("add-mag-issues-status", state.addDraft.magazine_issues_status || "À lire");
    state.addDraft.magazine_frequency = g("add-mag-frequency", state.addDraft.magazine_frequency || "");
  }
  state.addDraft.publisher = g("add-publisher", state.addDraft.publisher);
  state.addDraft.author_country = g("add-country", state.addDraft.author_country);
  state.addDraft.isbn = g("add-isbn", state.addDraft.isbn);
  state.addDraft.publication_year = g("add-year", state.addDraft.publication_year);
  const typedPop = g("add-pop", state.addDraft.popularity_score);
  if (String(typedPop) !== String(state.addDraft.popularity_score)) {
    state.addDraft.popularity_count = "";
    state.addDraft.popularity_source = "";
  }
  state.addDraft.popularity_score = typedPop;
  state.addDraft.tags = g("add-tags", state.addDraft.tags);
  state.addDraft.cover_url = g("add-cover", state.addDraft.cover_url);
  state.addDraft.summary = g("add-summary", state.addDraft.summary);
  state.addDraft.status = g("add-status", state.addDraft.status);
  state.addDraft.pal_month_name = g("add-pal-m", state.addDraft.pal_month_name);
  state.addDraft.pal_year_val = g("add-pal-y", state.addDraft.pal_year_val);
};

window.toggleDraftMainGenre = function (mg) {
  window.syncAddDraft();
  const list = String(state.addDraft.genres || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const idx = list.findIndex((x) => x.toLowerCase() === mg.toLowerCase());
  if (idx >= 0) list.splice(idx, 1);
  else list.push(mg);
  state.addDraft.genres = list.join(", ");
  renderAddView();
};

window.toggleDraftSubgenre = function (sg) {
  window.syncAddDraft();
  const arr = state.addDraft.fantasy_subgenres || [];
  const idx = arr.indexOf(sg);
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(sg);
  state.addDraft.fantasy_subgenres = arr;
  renderAddView();
};

let isProcessingScan = false;

function populateDraftFromMeta(meta, opts = {}) {
  if (!meta) return;
  const keepGraphicSeries = Boolean(
    opts.preserveGraphicSeries ||
    isGraphicSeriesFormat(state.quickFormatChoice) ||
    isGraphicSeriesFormat(meta.format) ||
    isGraphicSeriesFormat(meta.detected_format)
  );
  const resolvedFormat = keepGraphicSeries
    ? "Série Manga / BD / Comics"
    : (meta.detected_format || state.quickFormatChoice || meta.format || state.addDraft.format || "Broché");
  const keepTitle = opts.lockedTitle || "";
  const keepAuthor = opts.lockedAuthor || "";
  const resolvedTitle = keepTitle || meta.title || "";
  const resolvedSeriesName = isGraphicSeriesFormat(resolvedFormat)
    ? (keepTitle || meta.series_name || resolvedTitle)
    : (meta.series_name || "");
  const resolvedIssuesRaw = opts.clearIssuesRaw
    ? ""
    : (meta.detected_issue_number ? String(meta.detected_issue_number) : state.addDraft.magazine_issues_raw);
  let resolvedGenres = Array.isArray(meta.genres) && meta.genres.length > 0
    ? meta.genres.join(", ")
    : (meta.genres || (isGraphicSeriesFormat(resolvedFormat) ? "Manga / BD & Graphique" : ""));
  if (isGraphicSeriesFormat(resolvedFormat)) {
    const gList = String(resolvedGenres || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (!gList.some((g) => /manga|bd|graphique/i.test(g))) {
      resolvedGenres = "Manga / BD & Graphique";
    }
  }

  state.addDraft = {
    ...state.addDraft,
    isbn: meta.isbn || state.addDraft.isbn || "",
    title: resolvedTitle,
    author: keepAuthor || meta.author || "",
    author_country: meta.author_country || "",
    series_name: resolvedSeriesName,
    series_volume: isGraphicSeriesFormat(resolvedFormat)
      ? ""
      : (meta.series_volume !== null && meta.series_volume !== undefined ? meta.series_volume : ""),
    publisher: meta.publisher || "",
    publication_year: meta.publication_year || new Date().getFullYear(),
    page_count: meta.page_count || (isGraphicSeriesFormat(resolvedFormat) ? 192 : 320),
    price: meta.price !== null && meta.price !== undefined ? meta.price : "",
    format: resolvedFormat,
    magazine_issues_raw: resolvedIssuesRaw,
    magazine_frequency: meta.magazine_frequency || state.addDraft.magazine_frequency || "",
    genres: resolvedGenres,
    tags: Array.isArray(meta.tags) ? meta.tags.join(", ") : (meta.tags || ""),
    ai_debug: meta.ai_debug || "",
    fantasy_subgenres: Array.isArray(meta.fantasy_subgenres) ? meta.fantasy_subgenres : [],
    popularity_score: meta.popularity_score !== null && meta.popularity_score !== undefined ? meta.popularity_score : "",
    popularity_count: meta.popularity_count || "",
    popularity_source: meta.popularity_source || "",
    cover_url: meta.cover_url || "",
    // Résumé éditeur affiché pendant l'ajout (Apple Books, côté navigateur) : jamais envoyé au serveur
    summary: meta.summary || opts.summary || ""
  };
}

function forceSyncDraftToDom() {
  const d = state.addDraft;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val !== null && val !== undefined ? val : "";
  };
  setVal("add-title", d.title);
  setVal("add-author", d.author);
  setVal("add-series", d.series_name);
  setVal("add-vol", d.series_volume);
  setVal("add-pages", d.page_count);
  setVal("add-chaps", d.chapter_count);
  setVal("add-price", d.price);
  setVal("add-format", d.format);
  setVal("add-mag-issues-raw", d.magazine_issues_raw);
  setVal("add-mag-frequency", d.magazine_frequency || "");
  setVal("add-graphic-issues-raw", d.magazine_issues_raw);
  setVal("add-graphic-issues-status", d.magazine_issues_status || "À lire");
  const pastChk = document.getElementById("add-graphic-issues-past");
  if (pastChk) pastChk.checked = Boolean(d.magazine_issues_past);
  const magRow = document.getElementById("add-mag-issues-row");
  if (magRow) magRow.style.display = isMagazineFormat(d.format) ? "block" : "none";
  const graphicRow = document.getElementById("add-graphic-issues-row");
  if (graphicRow) graphicRow.style.display = isGraphicSeriesFormat(d.format) ? "block" : "none";
  const seriesRow = document.getElementById("add-series-row");
  if (seriesRow) seriesRow.style.display = isIssueTrackedFormat(d.format) ? "none" : "grid";
  setVal("add-publisher", d.publisher);
  setVal("add-country", d.author_country);
  setVal("add-isbn", d.isbn);
  setVal("add-year", d.publication_year);
  setVal("add-pop", d.popularity_score);
  setVal("add-genres", d.genres);
  setVal("add-tags", d.tags);
  setVal("add-cover", d.cover_url);
  setVal("add-summary", d.summary);
}

window.handleDetectedIsbn = async function (clean) {
  if (isProcessingScan) return;
  isProcessingScan = true;
  if (navigator.vibrate) navigator.vibrate(100);
  // Nouvelle fiche vierge pour ce code ; le formulaire reste affiché pendant et après la recherche
  window.resetAddDraft();
  state.addDraft.genres = "";
  // Un code-barres est celui d'une édition papier : on n'hérite pas d'un format choisi pour un livre précédent
  state.addDraft.format = "Broché";
  state.quickFormatChoice = null;
  state.addFormManualOpen = true;
  state.lastScannedCode = clean;
  state.addDraft.isbn = clean;
  await window.stopBarcodeCamera();
  renderAddView();
  setSyncStatus(true, `ISBN ${clean} : recherche en cours…`);
  try {
    const data = await apiCall("enrich_book", { q: clean });
    if (data && data.best) {
      // Si c'est une revue ou une série Manga/BD déjà présente dans la bibliothèque, ouvrir directement son gestionnaire !
      if (isIssueTrackedFormat(data.best.format) && data.best.title) {
        const normT = normalizeDupTitle(data.best.title);
        const existingSeries = state.books.find(
          (b) =>
            isIssueTrackedFormat(b.format) &&
            (normalizeDupTitle(b.title) === normT ||
              normalizeDupTitle(b.series_name) === normT ||
              (b.isbn && b.isbn === clean))
        );
        if (existingSeries) {
          setSyncStatus(false, "Synchronisé");
          window.openDuplicateExistingBook(
            existingSeries.id,
            data.best.detected_issue_number || "",
            data.best.page_count || null
          );
          return;
        }
      }
      populateDraftFromMeta(mergeEnrichedWithDraft(data.best, null, false));
      state.addDraft.isbn = clean;
    }
    ensureDraftVisible(clean, data && data.warnings);
    setSyncStatus(false, "Synchronisé");
    renderAddView();
    forceSyncDraftToDom();
    fillDraftCommunityRating();
  } catch (e) {
    setSyncStatus(false, "Erreur");
    state.addFormManualOpen = true;
    state.addDraft.isbn = clean;
    const why = e && e.message ? ` (${e.status ? e.status + " : " : ""}${String(e.message).slice(0, 110)})` : "";
    toast(`Impossible de récupérer les informations${why}. La fiche reste à compléter à la main.`, "error", 7000);
    renderAddView();
    forceSyncDraftToDom();
  } finally {
    isProcessingScan = false;
  }
};

let cameraSlowTimer = null;
let zbarLiveInterval = null;
let activeMediaStream = null;
let cachedZbarScanner = null;
let cachedNativeDetector = null;
let liveHwZoomActive = false;

async function getConfiguredZbarScanner() {
  if (cachedZbarScanner) return cachedZbarScanner;
  if (typeof zbarWasm === "undefined") {
    await loadScriptOnce("/zbar-wasm.js?v=dev");
  }
  if (typeof zbarWasm === "undefined" || !zbarWasm.ZBarScanner) return null;
  try {
    const sc = await zbarWasm.ZBarScanner.create();
    const ST = zbarWasm.ZBarSymbolType;
    const CT = zbarWasm.ZBarConfigType;
    sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_ENABLE, 0);
    sc.setConfig(ST.ZBAR_EAN13, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_ISBN13, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_ISBN10, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_EAN8, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_UPCA, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_UPCE, CT.ZBAR_CFG_ENABLE, 1);
    sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_X_DENSITY, 2);
    sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_Y_DENSITY, 2);
    if (CT.ZBAR_CFG_TEST_INVERTED !== undefined) {
      sc.setConfig(ST.ZBAR_NONE, CT.ZBAR_CFG_TEST_INVERTED, 1);
    }
    sc.enableCache(false);
    cachedZbarScanner = sc;
    return sc;
  } catch (e) {
    console.warn("ZBar init error:", e);
    return null;
  }
}

function getNativeBarcodeDetector() {
  if (cachedNativeDetector) return cachedNativeDetector;
  try {
    if (typeof window.BarcodeDetector !== "undefined") {
      cachedNativeDetector = new window.BarcodeDetector({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e"]
      });
      return cachedNativeDetector;
    }
  } catch {}
  return null;
}

function extractValidIsbn(raw) {
  const digits = String(raw || "").replace(/[^0-9Xx]/g, "").toUpperCase();
  if (digits.length === 13 && (digits.startsWith("978") || digits.startsWith("979") || digits.startsWith("977") || digits.startsWith("378"))) return digits;
  if (digits.length === 10) return digits;
  const m13 = digits.match(/((?:97[789]|378)\d{10})/);
  if (m13) return m13[1];
  return null;
}

function rgbaToGrayBuffer(rgba, stretchContrast = false) {
  const len = rgba.length >> 2;
  const gray = new Uint8Array(len);
  let minL = 255;
  let maxL = 0;
  for (let i = 0, p = 0; i < len; i++, p += 4) {
    const l = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    gray[i] = l;
    if (stretchContrast) {
      if (l < minL) minL = l;
      if (l > maxL) maxL = l;
    }
  }
  if (stretchContrast && maxL - minL > 20) {
    const low = minL + ((maxL - minL) * 0.08);
    const high = maxL - ((maxL - minL) * 0.08);
    const span = Math.max(1, high - low);
    for (let i = 0; i < len; i++) {
      const v = ((gray[i] - low) * 255) / span;
      gray[i] = v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
    }
  }
  return gray;
}

async function decodeCanvasForIsbn(canvas, zbarScanner, nativeDetector) {
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return { isbn: null, raw: "" };
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, w, h);
  let lastRaw = "";

  if (zbarScanner && typeof zbarWasm !== "undefined") {
    // 1. Luminance brute
    const gray1 = rgbaToGrayBuffer(imgData.data, false);
    const syms1 = await zbarWasm.scanGrayBuffer(gray1.buffer, w, h, zbarScanner).catch(() => []);
    for (const s of syms1 || []) {
      const val = s.decode();
      if (val) lastRaw = val;
      const isbn = extractValidIsbn(val);
      if (isbn) return { isbn, raw: val };
    }
    // 2. Luminance à contraste normalisé (très efficace sur couvertures brillantes / faible lumière)
    const gray2 = rgbaToGrayBuffer(imgData.data, true);
    const syms2 = await zbarWasm.scanGrayBuffer(gray2.buffer, w, h, zbarScanner).catch(() => []);
    for (const s of syms2 || []) {
      const val = s.decode();
      if (val) lastRaw = val;
      const isbn = extractValidIsbn(val);
      if (isbn) return { isbn, raw: val };
    }
  }

  if (nativeDetector) {
    const hits = await nativeDetector.detect(canvas).catch(() => []);
    for (const hit of hits || []) {
      if (hit && hit.rawValue) {
        lastRaw = hit.rawValue;
        const isbn = extractValidIsbn(hit.rawValue);
        if (isbn) return { isbn, raw: hit.rawValue };
      }
    }
  }

  return { isbn: null, raw: lastRaw };
}

window.setCameraZoom = async function (z) {
  state.cameraZoom = Number(z) || 1;
  document.querySelectorAll(".cam-zoom-btn").forEach((btn) => {
    const bz = Number(btn.getAttribute("data-zoom"));
    btn.classList.toggle("btn-primary", bz === state.cameraZoom);
  });
  const video = document.getElementById("live-barcode-video");
  if (!video) return;
  liveHwZoomActive = false;
  try {
    const track = activeMediaStream && activeMediaStream.getVideoTracks && activeMediaStream.getVideoTracks()[0];
    if (track && track.getCapabilities) {
      const caps = track.getCapabilities();
      if (caps && caps.zoom) {
        const targetZoom = Math.min(caps.zoom.max || state.cameraZoom, Math.max(caps.zoom.min || 1, state.cameraZoom));
        await track.applyConstraints({ advanced: [{ zoom: targetZoom }] });
        liveHwZoomActive = true;
      }
    }
  } catch {}
  video.style.transition = "transform 0.2s ease";
  video.style.transformOrigin = "center center";
  video.style.transform = liveHwZoomActive ? "scale(1)" : `scale(${state.cameraZoom})`;
};

window.toggleCameraTorch = async function () {
  const track = activeMediaStream && activeMediaStream.getVideoTracks && activeMediaStream.getVideoTracks()[0];
  if (!track) return;
  const next = !state.cameraTorch;
  try {
    await track.applyConstraints({ advanced: [{ torch: next }] });
    state.cameraTorch = next;
    const btn = document.getElementById("cam-torch-btn");
    if (btn) btn.classList.toggle("btn-warning", next);
  } catch {}
};

window.cycleRearCamera = async function () {
  if (!state.rearCameras || state.rearCameras.length < 2) return;
  state.rearCameraIdx = (state.rearCameraIdx + 1) % state.rearCameras.length;
  const targetDev = state.rearCameras[state.rearCameraIdx];
  await openCameraStreamWithDevice(targetDev ? targetDev.deviceId : null);
  const btn = document.getElementById("cam-lens-btn");
  if (btn) btn.textContent = `🔄 Objectif (${state.rearCameraIdx + 1}/${state.rearCameras.length})`;
};

function stopActiveMediaStreamOnly() {
  if (activeMediaStream) {
    try {
      activeMediaStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
    } catch {}
    activeMediaStream = null;
  }
}

async function openCameraStreamWithDevice(explicitDeviceId = null) {
  stopActiveMediaStreamOnly();
  state.cameraTorch = false;
  state.cameraHasTorch = false;
  liveHwZoomActive = false;

  const attempts = [];
  if (explicitDeviceId) {
    attempts.push({
      audio: false,
      video: { deviceId: { exact: explicitDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    attempts.push({
      audio: false,
      video: { deviceId: { exact: explicitDeviceId } }
    });
  } else {
    attempts.push({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    attempts.push({
      audio: false,
      video: { facingMode: "environment" }
    });
    attempts.push({ audio: false, video: true });
  }

  let lastErr = null;
  for (const c of attempts) {
    try {
      activeMediaStream = await navigator.mediaDevices.getUserMedia(c);
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!activeMediaStream) throw lastErr || new Error("Impossible d'ouvrir le flux vidéo");

  const video = document.getElementById("live-barcode-video");
  if (!video) throw new Error("Élément vidéo introuvable");
  video.srcObject = activeMediaStream;
  video.setAttribute("playsinline", "true");
  video.muted = true;
  await video.play();

  const track = activeMediaStream.getVideoTracks()[0];
  if (track) {
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
        await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
      }
      state.cameraHasTorch = Boolean(caps && caps.torch);
      const torchBtn = document.getElementById("cam-torch-btn");
      if (torchBtn) torchBtn.style.display = state.cameraHasTorch ? "inline-flex" : "none";
    } catch {}

    // Liste les objectifs arrière pour permettre le changement d'objectif en 1 clic si nécessaire
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const vids = devices.filter((d) => d.kind === "videoinput");
      const rears = vids.filter((d) => !/\b(front|user|selfie|facetime|avant)\b/i.test(d.label || ""));
      state.rearCameras = rears.length > 0 ? rears : vids;
      const curSettings = track.getSettings ? track.getSettings() : {};
      if (curSettings.deviceId) {
        const idx = state.rearCameras.findIndex((d) => d.deviceId === curSettings.deviceId);
        if (idx >= 0) state.rearCameraIdx = idx;
      }
      const lensBtn = document.getElementById("cam-lens-btn");
      if (lensBtn) {
        lensBtn.style.display = state.rearCameras.length > 1 ? "inline-flex" : "none";
        lensBtn.textContent = `🔄 Objectif (${state.rearCameraIdx + 1}/${state.rearCameras.length})`;
      }
    } catch {}
  }

  if (state.cameraZoom !== 1) {
    await window.setCameraZoom(state.cameraZoom);
  }
}

function formatCameraError(err) {
  const ua = navigator.userAgent || "";
  const isInApp = /FBAN|FBAV|Instagram|WhatsApp|Snapchat|Line|MicroMessenger|TikTok/i.test(ua);
  const name = (err && err.name) || "";
  const msg = (err && err.message) || String(err || "");

  if (isInApp) {
    return {
      title: "Navigateur intégré détecté (WhatsApp / Instagram...)",
      hint: "Les navigateurs intégrés aux messageries bloquent souvent l'appareil photo. Ouvrez ce lien directement dans Safari (iPhone) ou Chrome (Android).",
      tech: name || msg
    };
  }
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return {
      title: "Connexion non sécurisée",
      hint: "L'accès à la caméra nécessite une adresse en HTTPS.",
      tech: name || msg
    };
  }
  if (/NotAllowedError|PermissionDenied/i.test(name + " " + msg)) {
    return {
      title: "Accès à la caméra refusé",
      hint: "Autorisez la caméra dans les réglages de Safari / Chrome (icône cadenas ou « Aa » dans la barre d'adresse), puis réessayez.",
      tech: name || msg
    };
  }
  if (/NotFoundError|DevicesNotFound/i.test(name + " " + msg)) {
    return {
      title: "Aucune caméra détectée",
      hint: "Votre appareil ne semble pas exposer de caméra compatible au navigateur.",
      tech: name || msg
    };
  }
  if (/NotReadableError|TrackStartError|AbortError/i.test(name + " " + msg)) {
    return {
      title: "Caméra déjà utilisée",
      hint: "Une autre application utilise peut-être déjà la caméra. Fermez-la et réessayez.",
      tech: name || msg
    };
  }
  return {
    title: "Impossible de démarrer la caméra",
    hint: "Essayez de recharger la page, d'ouvrir l'app dans Safari/Chrome, ou utilisez la recherche par titre.",
    tech: name ? `${name}: ${msg}` : msg
  };
}

window.startBarcodeCamera = async function () {
  isProcessingScan = false;
  state.cameraActive = true;
  state.cameraZoom = 1;
  state.cameraTorch = false;
  state.cameraError = null;
  state.cameraSlowHint = false;
  if (cameraSlowTimer) clearTimeout(cameraSlowTimer);
  if (zbarLiveInterval) clearInterval(zbarLiveInterval);
  renderAddView();

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("getUserMedia non supporté par ce navigateur");
    }

    const [zbarScanner, nativeDetector] = await Promise.all([
      getConfiguredZbarScanner(),
      Promise.resolve(getNativeBarcodeDetector())
    ]);

    await openCameraStreamWithDevice(null);

    const cropCanvas = document.createElement("canvas");
    const cropCtx = cropCanvas.getContext("2d", { willReadFrequently: true });
    const fullCanvas = document.createElement("canvas");
    const fullCtx = fullCanvas.getContext("2d", { willReadFrequently: true });

    let frameBusy = false;
    let frameCount = 0;

    zbarLiveInterval = setInterval(async () => {
      if (!state.cameraActive || isProcessingScan || frameBusy) return;
      const video = document.getElementById("live-barcode-video");
      if (!video || !video.videoWidth || !video.videoHeight || video.readyState < 2) return;

      frameBusy = true;
      frameCount++;
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;

        const statusEl = document.getElementById("scanner-live-status");
        if (statusEl && frameCount % 4 === 1) {
          const engineLbl = zbarScanner ? "ZBar C++" : (nativeDetector ? "Natif" : "ZXing");
          statusEl.textContent = `🟢 Analyse active (${vw}×${vh} • ${engineLbl})`;
        }

        // Passe 1 : Recadrage central en résolution 1:1 native du capteur (zéro perte de netteté sur les barres fines)
        const zoomDiv = (!liveHwZoomActive && state.cameraZoom > 1) ? state.cameraZoom : 1;
        const cw = Math.max(160, Math.round((vw * 0.80) / zoomDiv));
        const ch = Math.max(100, Math.round((vh * 0.48) / zoomDiv));
        const sx = Math.round((vw - cw) / 2);
        const sy = Math.round((vh - ch) / 2);
        cropCanvas.width = cw;
        cropCanvas.height = ch;
        cropCtx.drawImage(video, sx, sy, cw, ch, 0, 0, cw, ch);

        const res1 = await decodeCanvasForIsbn(cropCanvas, zbarScanner, nativeDetector);
        if (res1.isbn) {
          await window.handleDetectedIsbn(res1.isbn);
          return;
        }

        // Passe 2 : Image complète redimensionnée proprement à 960 px (si le code-barres est décentré)
        const scale = Math.min(1, 960 / Math.max(vw, vh));
        const fw = Math.max(240, Math.round(vw * scale));
        const fh = Math.max(180, Math.round(vh * scale));
        fullCanvas.width = fw;
        fullCanvas.height = fh;
        fullCtx.drawImage(video, 0, 0, vw, vh, 0, 0, fw, fh);

        const res2 = await decodeCanvasForIsbn(fullCanvas, zbarScanner, nativeDetector);
        if (res2.isbn) {
          await window.handleDetectedIsbn(res2.isbn);
          return;
        }
      } catch {} finally {
        frameBusy = false;
      }
    }, 140);

    cameraSlowTimer = setTimeout(() => {
      if (state.cameraActive && !isProcessingScan) {
        state.cameraSlowHint = true;
        const hintEl = document.getElementById("scanner-slow-hint");
        if (hintEl) hintEl.style.display = "block";
      }
    }, 7000);
  } catch (err) {
    stopActiveMediaStreamOnly();
    state.cameraActive = false;
    state.cameraSlowHint = false;
    if (cameraSlowTimer) clearTimeout(cameraSlowTimer);
    if (zbarLiveInterval) clearInterval(zbarLiveInterval);
    state.cameraError = formatCameraError(err);
    renderAddView();
  }
};

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

function buildPhotoCandidateCanvases(img) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const specs = [
    { crop: 1.0, maxDim: 1600, rot: 0 },
    { crop: 0.68, maxDim: 1400, rot: 0 },
    { crop: 0.45, maxDim: 1100, rot: 0 },
    { crop: 1.0, maxDim: 1400, rot: 90 },
    { crop: 0.68, maxDim: 1200, rot: 90 },
    { crop: 1.0, maxDim: 960, rot: 0 }
  ];
  const canvases = [];
  for (const sp of specs) {
    const sw = Math.round(iw * sp.crop);
    const sh = Math.round(ih * sp.crop);
    const sx = Math.round((iw - sw) / 2);
    const sy = Math.round((ih - sh) / 2);
    const scale = Math.min(1, sp.maxDim / Math.max(sw, sh));
    const dw = Math.max(120, Math.round(sw * scale));
    const dh = Math.max(120, Math.round(sh * scale));

    const c = document.createElement("canvas");
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (sp.rot === 90) {
      c.width = dh;
      c.height = dw;
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
    } else {
      c.width = dw;
      c.height = dh;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
    }
    canvases.push(c);
  }
  return canvases;
}

function canvasToFile(canvas, name = "crop.jpg") {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return resolve(null);
      resolve(new File([blob], name, { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  });
}

window.handleBarcodePhoto = async function (event) {
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;
  state.cameraError = null;
  if (state.cameraActive) {
    await window.stopBarcodeCamera();
  }
  setSyncStatus(true, "Lecture photo...");
  try {
    const [img, zbarScanner, nativeDetector] = await Promise.all([
      loadImageElement(file),
      getConfiguredZbarScanner(),
      Promise.resolve(getNativeBarcodeDetector())
    ]);
    const candidates = buildPhotoCandidateCanvases(img);
    let foundIsbn = null;
    let lastRawCode = "";

    for (const c of candidates) {
      const res = await decodeCanvasForIsbn(c, zbarScanner, nativeDetector);
      if (res.raw) lastRawCode = res.raw;
      if (res.isbn) {
        foundIsbn = res.isbn;
        break;
      }
    }

    if (foundIsbn) {
      await window.handleDetectedIsbn(foundIsbn);
    } else if (lastRawCode) {
      setSyncStatus(false, "Prêt");
      state.cameraError = {
        title: "Code détecté mais ce n'est pas un ISBN de livre",
        hint: `Code lu : ${lastRawCode}. Photographiez bien le code-barres commençant par 978 ou 979.`,
        tech: ""
      };
      renderAddView();
    } else {
      throw new Error("Aucun code ISBN-13 lisible trouvé sur la photo.");
    }
  } catch (err) {
    setSyncStatus(false, "Prêt");
    state.cameraError = {
      title: "Code-barres non détecté sur la photo",
      hint: "Prenez la photo à environ 15–20 cm pour qu'elle soit bien nette et sans reflet sur les barres, ou utilisez la recherche par titre.",
      tech: (err && err.message) || String(err || "")
    };
    renderAddView();
  } finally {
    if (event && event.target) event.target.value = "";
  }
};

window.stopBarcodeCamera = async function () {
  state.cameraActive = false;
  state.cameraTorch = false;
  state.cameraSlowHint = false;
  if (cameraSlowTimer) {
    clearTimeout(cameraSlowTimer);
    cameraSlowTimer = null;
  }
  if (zbarLiveInterval) {
    clearInterval(zbarLiveInterval);
    zbarLiveInterval = null;
  }
  stopActiveMediaStreamOnly();
  const video = document.getElementById("live-barcode-video");
  if (video) {
    try { video.srcObject = null; } catch {}
  }
  if (state.activeTab === "add") renderAddView();
};

let extAutocompleteTimer = null;
let extAutocompleteSeq = 0;

window.setQuickAddFormat = function (fmt) {
  state.quickFormatChoice = fmt;
  state.addDraft.format = fmt;
  if (isMagazineFormat(fmt) && !state.addDraft.genres) {
    state.addDraft.genres = "Presse & Magazines";
    const gEl = document.getElementById("add-genres");
    if (gEl) gEl.value = "Presse & Magazines";
  } else if (isGraphicSeriesFormat(fmt)) {
    if (!state.addDraft.genres) {
      state.addDraft.genres = "Manga / BD & Graphique";
      const gEl = document.getElementById("add-genres");
      if (gEl) gEl.value = "Manga / BD & Graphique";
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
  return Array.from(byKey.values()).sort((a, b) => b._groupScore - a._groupScore);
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
        const [appleItems, appleTome1] = await Promise.all([
          fetchAppleBooksFrClient(q, 25),
          fetchAppleBooksFrClient(`${q} Tome 1`, 8)
        ]);
        if (seq !== extAutocompleteSeq) return;
        let grouped = groupGraphicSeriesSuggestions([...appleTome1, ...appleItems], q);
        if (grouped.length < 2) {
          const apiRes = await apiCall("quick_autocomplete", { q }).catch(() => ({ suggestions: [] }));
          if (seq !== extAutocompleteSeq) return;
          grouped = groupGraphicSeriesSuggestions([...appleTome1, ...appleItems, ...((apiRes && apiRes.suggestions) || [])], q);
        }
        state.autocompleteLoading = false;
        state.autocompleteResults = grouped.slice(0, 6);
        renderAutocompleteBox();
        return;
      }

      const appleItems = await fetchAppleBooksFrClient(q);
      if (seq !== extAutocompleteSeq) return;
      const appleFr = appleItems.filter((x) => x.is_fr);

      let serverItems = [];
      // Optimisation scalabilité : on n'appelle le Worker (Goodreads) qu'en renfort si Apple Books FR renvoie < 3 résultats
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
      // 2. Renfort serveur (Goodreads FR puis international) uniquement si besoin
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

function findExistingLibraryDuplicate(title, isbn, seriesName = "", seriesVolume = null) {
  const normT = normalizeDupTitle(title);
  const coreT = extractCoreDupTitle(title);
  const normS = normalizeDupTitle(seriesName);
  const volNum = seriesVolume !== null && seriesVolume !== undefined && seriesVolume !== "" ? Number(seriesVolume) : null;
  const cleanIsbn = String(isbn || "").replace(/[^0-9xX]/g, "").toUpperCase();
  return (state.books || []).find((b) => {
    if (cleanIsbn.length >= 8) {
      const bIsbn = String(b.isbn || "").replace(/[^0-9xX]/g, "").toUpperCase();
      if (bIsbn && bIsbn === cleanIsbn) return true;
    }
    const bNormT = normalizeDupTitle(b.title);
    if (normT.length >= 2 && bNormT === normT) return true;

    const bVol = b.series_volume !== null && b.series_volume !== undefined && b.series_volume !== "" ? Number(b.series_volume) : null;
    const sameVolOrUnknown = volNum === null || bVol === null || volNum === bVol;

    // Même saga + même numéro de tome (ex: "Harry Potter" tome 1)
    if (normS.length >= 3 && volNum !== null && bVol === volNum) {
      const bNormS = normalizeDupTitle(b.series_name);
      if (bNormS && (bNormS === normS || bNormS.includes(normS) || normS.includes(bNormS))) return true;
    }

    // Correspondance par inclusion du titre principal (ex: "La Voie des rois" vs "Les Archives de Roshar, Tome 1 : La Voie des rois")
    const bCoreT = extractCoreDupTitle(b.title);
    const minLen = Math.min(coreT.length, bCoreT.length);
    if (sameVolOrUnknown && minLen >= 8 && (coreT.includes(bCoreT) || bCoreT.includes(coreT))) {
      return true;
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
  const isTracked = isMag || isGraphic;
  const issueCount = Array.isArray(existing.magazine_issues) ? existing.magazine_issues.length : 0;
  const safeIssue = escapeJsAttr(String(detectedIssueNumber || ""));
  const safeNorm = escapeJsAttr(normalizeDupTitle(existing.title));
  const pagesArg = detectedPages && Number(detectedPages) > 0 ? Number(detectedPages) : "null";
  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;">
      <h3 style="margin:0;color:#FBBF24;">⚠️ Déjà dans votre bibliothèque</h3>
      <button class="btn" style="padding:4px 10px;" onclick="window.closeModal()">✕</button>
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
          ? `Cette série est déjà dans votre bibliothèque ! Voulez-vous ouvrir sa fiche pour ajouter le tome <b>${escapeHtml(detectedIssueNumber)}</b>${detectedPages ? ` (${Number(detectedPages)} p.)` : ""} ?`
          : "Cette série Manga / BD existe déjà. Voulez-vous ouvrir sa fiche pour gérer ses tomes ?")
        : (isMag
          ? (detectedIssueNumber
            ? `Voulez-vous ouvrir la fiche existante pour y ajouter le numéro <b>${escapeHtml(detectedIssueNumber)}</b>, ou créer quand même une nouvelle fiche ?`
            : "Cette revue existe déjà. Voulez-vous ouvrir sa fiche pour gérer ses numéros, ou créer quand même un doublon ?")
          : "Ce livre est déjà enregistré. Voulez-vous ouvrir sa fiche existante ou continuer l'ajout malgré tout ?")}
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
        : `erreur de Google (${(errW || "").split(":")[1] || "motif inconnu"}) : vérifiez la clé et ses restrictions`);
    toast(`Admin : Google Books indisponible, ${why}.`, "error", 9000);
  } else if (!isCode) {
    toast("Aucune information trouvée : vérifiez la fiche et complétez-la.", "info", 5500);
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
  // Si c'est une fiche-revue BnF déjà propre, ne pas l'écraser avec Goodreads !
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
    ? `${lockedGraphicTitle} Tome 1 ${lockedGraphicAuthor}`.trim()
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
    // L'enrichissement a échoué : on garde la fiche telle que choisie, à compléter à la main
    setAddEnrichBanner("");
    setSyncStatus(false, "Synchronisé");
    renderAddView();
    forceSyncDraftToDom();
    toast(`Informations complémentaires indisponibles${e && e.message ? ` (${e.status ? e.status + " : " : ""}${String(e.message).slice(0, 110)})` : ""} : vérifiez la fiche et complétez-la.`, "info", 7000);
  }
};

window.runExternalSearch = async function () {
  const qEl = document.getElementById("ext-search-q");
  const q = qEl ? qEl.value.trim() : "";
  if (!q) return;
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

/** Un seul envoi à la fois : un double tap (ou un enrichissement lent) ne crée jamais de doublon. */
window.submitNewBook = async function () {
  if (state.addSubmitting) return;
  state.addSubmitting = true;
  const btn = document.getElementById("add-submit-btn");
  if (btn) { btn.disabled = true; btn.dataset.label = btn.innerHTML; btn.textContent = "Ajout en cours…"; }
  try {
    await submitNewBookNow();
  } finally {
    state.addSubmitting = false;
    const b = document.getElementById("add-submit-btn");
    if (b) { b.disabled = false; if (b.dataset.label) b.innerHTML = b.dataset.label; }
  }
};

async function submitNewBookNow() {
  window.syncAddDraft();
  const d = state.addDraft;
  if (!d.title.trim()) return toast("Le titre du livre est obligatoire.", "error");
  const dupBook = findExistingLibraryDuplicate(d.title, d.isbn, d.series_name, d.series_volume);
  if (dupBook && state.confirmedDupTitle !== normalizeDupTitle(dupBook.title) && state.confirmedDupTitle !== normalizeDupTitle(d.title)) {
    if (!(await confirmDialog(`« ${dupBook.title} » est déjà dans votre bibliothèque (${dupBook.status}).`, { title: "Ajouter un doublon ?", confirmLabel: "Ajouter quand même" }))) {
      return;
    }
  }

  let pal_year = d.pal_year_val && d.pal_year_val !== "Aucune" ? Number(d.pal_year_val) : null;
  let pal_month = null;
  if (d.pal_month_name && d.pal_month_name !== "Aucun") {
    const mIdx = FRENCH_MONTHS.indexOf(d.pal_month_name);
    if (mIdx >= 0) {
      const y = pal_year || new Date().getFullYear();
      pal_year = y;
      pal_month = `${y}-${String(mIdx + 1).padStart(2, "0")}`;
    }
  }

  const audioH = Math.max(0, Number(d.audio_duration_hours || 0));
  const audioM = Math.max(0, Number(d.audio_duration_mins || 0));
  const audioTotalMin = (isAudioFormat(d.format) && (audioH > 0 || audioM > 0)) ? Math.round(audioH * 60 + audioM) : null;

  // Parser les numéros / tomes / plages / HS saisis à l'ajout d'une revue ou série Manga/BD (ex: "1-30, 31, HS 1")
  const isMagDraft = isMagazineFormat(d.format);
  const isGraphicDraft = isGraphicSeriesFormat(d.format);
  let initialMagIssues = null;
  if ((isMagDraft || isGraphicDraft) && String(d.magazine_issues_raw || "").trim()) {
    const rawParts = String(d.magazine_issues_raw).split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
    const issStatus = d.magazine_issues_status || "À lire";
    const parsedList = [];
    const seenIss = new Set();
    const todayIso = localDateKey(new Date());
    const defaultTomePages = Math.max(1, Number(d.page_count || (isGraphicDraft ? 192 : 100)));
    const omitFinishDate = isGraphicDraft && Boolean(d.magazine_issues_past);
    const pushIss = (numStr, isHs) => {
      const k = `${isHs ? "HS" : "N"}:${numStr}`;
      if (seenIss.has(k)) return;
      seenIss.add(k);
      const baseItem = {
        id: `${Date.now()}-${parsedList.length}-${Math.random().toString(36).slice(2, 5)}`,
        number: numStr,
        is_hs: isHs,
        title: "",
        status: issStatus,
        rating: null,
        finished_at: issStatus === "Terminé" ? (omitFinishDate ? null : todayIso) : null
      };
      if (isGraphicDraft) {
        baseItem.page_count = defaultTomePages;
        baseItem.current_page = issStatus === "Terminé" ? defaultTomePages : 0;
        baseItem.cover_url = "";
      }
      parsedList.push(baseItem);
    };
    for (const part of rawParts) {
      const rangeM = part.match(/^(\d+)\s*[-àa]\s*(\d+)$/i);
      if (rangeM) {
        const a = parseInt(rangeM[1], 10);
        const b = parseInt(rangeM[2], 10);
        if (b >= a && b - a <= 200) {
          for (let n = a; n <= b; n++) pushIss(String(n), false);
        }
      } else if (/^hs\b/i.test(part)) {
        const num = part.replace(/^hs\s*/i, "").trim() || part;
        pushIss(num, true);
      } else {
        pushIss(part.replace(/^(?:n°|t\.?|tome)\s*/i, "").trim(), false);
      }
    }
    if (parsedList.length > 0) initialMagIssues = parsedList;
  }

  // Pour une Série Manga / BD / Comics avec tomes saisis, enrichir automatiquement les vrais nombres de pages par tome (BnF / Goodreads)
  if (isGraphicDraft && initialMagIssues && initialMagIssues.length > 0) {
    try {
      setSyncStatus(true, "Pages réelles des tomes...");
      const volLookup = await Promise.race([
        apiCall("saga_volumes", {
          series_name: d.series_name.trim() || d.title.trim(),
          author: d.author.trim()
        }).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 2800))
      ]);
      const extVols = (volLookup && Array.isArray(volLookup.volumes)) ? volLookup.volumes : [];
      if (extVols.length > 0) {
        const byNum = new Map();
        for (const ev of extVols) {
          if (ev.series_volume !== null && ev.series_volume !== undefined) {
            byNum.set(String(Number(ev.series_volume)), ev);
          }
        }
        for (const iss of initialMagIssues) {
          if (iss.is_hs) continue;
          const nKey = String(Number(String(iss.number || "").replace(",", ".")));
          const ev = byNum.get(nKey);
          if (!ev) continue;
          if (ev.page_count && Number(ev.page_count) > 10) {
            iss.page_count = Number(ev.page_count);
            if (iss.status === "Terminé") iss.current_page = iss.page_count;
          }
          if (ev.cover_url && !iss.cover_url) iss.cover_url = ev.cover_url;
          const cleanSub = String(ev.title || "").trim();
          if (cleanSub && normStr(cleanSub) !== normStr(d.title) && !iss.title) {
            iss.title = cleanSub;
          }
        }
      }
    } catch {}
  }

  let magRefNum = isMagDraft && d.magazine_ref_number ? Number(d.magazine_ref_number) : null;
  let magRefDate = isMagDraft && d.magazine_ref_date ? String(d.magazine_ref_date) : null;
  if (isMagDraft && d.magazine_frequency && !magRefNum) {
    setSyncStatus(true, "Recherche du dernier numéro...");
    const anchor = await fetchLatestMagazineAnchorClient(d.title.trim());
    if (anchor) {
      magRefNum = anchor.refNumber;
      magRefDate = isMonthlyGranularityFreq(d.magazine_frequency) ? anchor.refMonth : anchor.refDateIso;
    }
  }

  const resolvedSeriesName = d.series_name.trim() || (isGraphicDraft ? d.title.trim() : null);

  const payload = {
    isbn: d.isbn.trim() || null,
    title: d.title.trim(),
    author: d.author.trim() || "Auteur inconnu",
    author_country: d.author_country.trim(),
    series_name: resolvedSeriesName,
    series_volume: !isGraphicDraft && d.series_volume !== "" && Number(d.series_volume) > 0 ? Number(d.series_volume) : null,
    publisher: d.publisher.trim() || null,
    publication_year: d.publication_year ? Number(d.publication_year) : null,
    page_count: Math.max(1, Number(d.page_count || (isGraphicDraft ? 192 : 300))),
    chapter_count: d.chapter_count && Number(d.chapter_count) > 0 ? Number(d.chapter_count) : null,
    price: d.price !== "" && Number(d.price) > 0 ? Number(d.price) : null,
    format: d.format || "Broché",
    audio_duration_minutes: audioTotalMin,
    magazine_issues: initialMagIssues,
    magazine_frequency: isMagDraft ? (d.magazine_frequency || null) : null,
    magazine_last_release_date: magRefDate,
    magazine_ref_number: magRefNum,
    genres: d.genres.split(",").map((s) => s.trim()).filter(Boolean),
    tags: d.tags.split(",").map((s) => s.trim()).filter(Boolean),
    fantasy_subgenres: d.fantasy_subgenres || [],
    popularity_score: d.popularity_score !== "" && Number(d.popularity_score) > 0 ? Number(d.popularity_score) : null,
    popularity_count: Number(d.popularity_count) > 0 ? Number(d.popularity_count) : null,
    popularity_source: d.popularity_source ? String(d.popularity_source) : null,
    cover_url: d.cover_url.trim() || null,
    status: (initialMagIssues && initialMagIssues.some((i) => i.status === "En cours"))
      ? "En cours"
      : (isGraphicDraft && initialMagIssues && initialMagIssues.length > 0 && initialMagIssues.every((i) => i.status === "Terminé")
        ? "Terminé"
        : (d.status || "Bibliothèque")),
    pal_month,
    pal_year
  };

  setSyncStatus(true, "Ajout...");
  try {
    const added = await apiCall("add_book", payload);
    // Le résumé éditeur n'est pas stocké côté serveur : on le garde dans le cache local de l'appareil
    if (added && added.id && (d.summary || "").trim()) window.setCachedSummary(added.id, d.summary.trim(), "Apple Books");
    state.searchResults = [];
    state.autocompleteResults = [];
    state.extSearchQuery = "";
    state.quickFormatChoice = null;
    state.lastScannedCode = "";
    state.scanNotFound = "";
    state.addFormManualOpen = false;
    window.resetAddDraft({ render: false });
    await window.syncFromServer();
    window.switchTab(payload.status === "En cours" ? "reading" : "library");
  } catch (e) {
    toast("Erreur : " + e.message, "error");
  }
};

