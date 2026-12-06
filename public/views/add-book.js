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
            Pointe la caméra vers le code-barres ISBN au dos du livre : la fiche se remplit toute seule !
          </div>
        ` : `
          <button class="btn btn-danger" style="width:100%;margin-bottom:8px;" onclick="window.stopBarcodeCamera()">
            🛑 Éteindre la caméra
          </button>
          <div style="font-size:0.8rem;color:var(--primary-light);margin-bottom:6px;">
            📹 Visée en direct : place le code-barres du livre face à l'objectif...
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
          💡 <b>Astuce :</b> passe en zoom <b>2x</b> en tenant le livre à 20 cm (pour une mise au point nette), ou utilise le bouton <b>Photo</b> ci-dessous.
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
        <div id="add-enrich-banner" role="status" aria-live="polite" style="display:${state.enrichLoadingText ? "flex" : "none"};align-items:center;gap:8px;margin-top:10px;padding:9px 11px;border-radius:10px;background:rgba(99,102,241,0.14);border:1px solid rgba(99,102,241,0.4);font-size:0.8rem;color:var(--primary-light);font-weight:600;text-align:left;">
          <span class="mini-spinner"></span>
          <span id="add-enrich-banner-text">${escapeHtml(state.enrichLoadingText || "")}</span>
        </div>
        ${state.lastScannedCode && !state.enrichLoadingText ? `
          <div style="margin-top:10px;padding:8px 12px;background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.4);border-radius:8px;font-size:0.84rem;color:#6ee7b7;">
            ✅ Dernier ISBN scanné : <b>${escapeHtml(state.lastScannedCode)}</b>${d.title ? ` — <i>${escapeHtml(d.title)}</i>` : ""}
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
  state.addGen = (state.addGen || 0) + 1; // invalide les recherches / enrichissements encore en cours
  state.addFormManualOpen = false;
  state.lastScannedCode = "";
  state.scanNotFound = "";
  state.enrichLoadingText = "";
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
  setVal("add-tags", d.tags);
  setVal("add-cover", d.cover_url);
}

window.handleDetectedIsbn = async function (clean) {
  if (isProcessingScan) return;
  isProcessingScan = true;
  if (navigator.vibrate) navigator.vibrate(100);
  // Nouvelle fiche vierge pour ce code ; le formulaire reste affiché pendant et après la recherche
  window.resetAddDraft({ render: false });
  const addGen = state.addGen || 0;
  state.addDraft.genres = "";
  // Un code-barres est celui d'une édition papier : on n'hérite pas d'un format choisi pour un livre précédent
  state.addDraft.format = "Broché";
  state.quickFormatChoice = null;
  state.addFormManualOpen = true;
  state.lastScannedCode = clean;
  state.addDraft.isbn = clean;
  setAddEnrichBanner(`Auto-complétion des informations en cours (${clean})...`);
  await window.stopBarcodeCamera();
  renderAddView();
  setSyncStatus(true, `ISBN ${clean} : recherche en cours…`);
  try {
    const data = await apiCall("enrich_book", { q: clean });
    if ((state.addGen || 0) !== addGen) { setAddEnrichBanner(""); return; }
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
          setAddEnrichBanner("");
          setSyncStatus(false, "Synchronisé");
          renderAddView();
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
    // Rattrapage client Apple Books FR si couverture ou résumé manquent après un scan ISBN
    // (ex. romans FR récents absents de Google Books/Open Library ou IP serveur limitée par Apple)
    if (
      !isMagazineFormat(state.addDraft.format) &&
      (state.addDraft.title || "").trim() &&
      (!state.addDraft.cover_url || !(state.addDraft.summary || "").trim()) &&
      typeof fetchAppleBooksFrClient === "function" &&
      window.STATOME_TEXT && typeof window.STATOME_TEXT.pickStrictBookMatch === "function"
    ) {
      try {
        const cleanTitle = (window.STATOME_TEXT.cleanTitleFromSeries && window.STATOME_TEXT.cleanTitleFromSeries(state.addDraft.title)) || state.addDraft.title;
        const appleQ = `${cleanTitle} ${state.addDraft.author || ""}`.trim();
        const appleItems = await Promise.race([
          fetchAppleBooksFrClient(appleQ, 8),
          new Promise((resolve) => setTimeout(() => resolve([]), 1800))
        ]);
        if ((state.addGen || 0) !== addGen) { setAddEnrichBanner(""); return; }
        const match = window.STATOME_TEXT.pickStrictBookMatch(appleItems, state.addDraft);
        if (match) {
          if (!state.addDraft.cover_url && match.cover_url) state.addDraft.cover_url = match.cover_url;
          if (!(state.addDraft.summary || "").trim() && match.summary) state.addDraft.summary = match.summary;
        }
      } catch {}
    }
    ensureDraftVisible(clean, data && data.warnings);
    setAddEnrichBanner("");
    setSyncStatus(false, "Synchronisé");
    renderAddView();
    forceSyncDraftToDom();
    fillDraftCommunityRating();
  } catch (e) {
    if ((state.addGen || 0) !== addGen) { setAddEnrichBanner(""); return; }
    setAddEnrichBanner("");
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
    if (!(await confirmDialog(`« ${dupBook.title} » est déjà dans ta bibliothèque (${dupBook.status}) — ${lastDuplicateReason || "titre proche"}.`, { title: "Ajouter un doublon ?", confirmLabel: "Ajouter quand même" }))) {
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
        baseItem.pages_estimated = true;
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

  // Pour une Série Manga / BD / Comics avec tomes saisis, enrichir automatiquement les vrais nombres de pages par tome (BnF / Google Books)
  if (isGraphicDraft && initialMagIssues && initialMagIssues.length > 0) {
    try {
      setSyncStatus(true, "Pages réelles des tomes...");
      const volLookup = await Promise.race([
        apiCall("saga_volumes", {
          series_name: d.series_name.trim() || d.title.trim(),
          author: d.author.trim(),
          graphic: true
        }).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 4000))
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
            iss.pages_estimated = false;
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
    // Identifiant d'appareil (renvoi sans doublon) et numéro provisoire si le livre doit attendre le réseau
    const tempId = -Date.now();
    payload.client_uuid = newClientUuid();
    payload._temp_id = tempId;
    const added = await apiCall("add_book", payload);
    if (added && added.queued) {
      window.addPendingLocalBook(payload, tempId);
      toast("Pas de connexion : le livre est ajouté sur cet appareil et sera envoyé dès le retour du réseau.", "info", 6000);
    }
    // Le résumé éditeur n'est pas stocké côté serveur : on le garde dans le cache local de l'appareil
    const bookIdForCache = added && added.queued ? tempId : added && added.id;
    if (bookIdForCache && (d.summary || "").trim()) window.setCachedSummary(bookIdForCache, d.summary.trim(), "Apple Books");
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
