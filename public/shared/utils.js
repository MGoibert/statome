/**
 * StaTome — Utilitaires navigateur (sécurité XSS, dates locales, formats, chargement différé, Apple Books FR).
 * Dépend de `shared/taxonomy.js` et `shared/text.js` (chargés avant).
 */
(function initStaTomeUtils(root) {
  // Outils texte communs au navigateur et au Worker (public/shared/text.js)
  const T = root.STATOME_TEXT;
  const normStr = T.normStr;
  const cleanFrenchSummary = T.formatCleanSummary;
  const isFrenchSummaryText = T.isFrenchSummary;
  const looksFrenchTitleClient = T.looksFrenchTitle;
  const extractSeriesClient = T.extractSeriesInfo;
  const cleanTitleBareClient = T.cleanTitleBare;
  const normalizePrimaryAuthorClient = T.normalizePrimaryAuthor;
  const authorOrderAgnosticKeyClient = T.authorOrderAgnosticKey;
  const looksForeignTitle = T.looksForeignTitle;

  const MONTHS = (root.STATOME_TAXONOMY && root.STATOME_TAXONOMY.FRENCH_MONTHS) || [
    "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
    "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"
  ];

  /**
   * Échappement HTML complet (inclut `"` et `'` pour protéger tous les attributs HTML).
   */
  function escapeHtml(s) {
    if (s === null || s === undefined) return "";
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /**
   * Échappement sûr d'une chaîne JS placée dans un attribut HTML `onclick="fn('...')"`.
   */
  function escapeJsAttr(s) {
    if (s === null || s === undefined) return "";
    return escapeHtml(
      String(s)
        .replace(/\\/g, "\\\\")
        .replace(/'/g, "\\'")
        .replace(/\r/g, "")
        .replace(/\n/g, "\\n")
    );
  }

  /**
   * Clé de date locale `YYYY-MM-DD` (sans décalage UTC entre minuit et 2h du matin).
   */
  function localDateKey(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return "";
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  /**
   * Clé de mois local `YYYY-MM`.
   */
  function localMonthKey(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return "";
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
  }

  /**
   * Formate `"2026-11"` en `"Novembre 2026"` (ou `"2026"` en `"Année 2026"`).
   */
  function formatFrenchMonthYear(ym) {
    if (!ym) return "";
    const s = String(ym).trim();
    if (/^\d{4}$/.test(s)) return `Année ${s}`;
    const m = s.match(/^(\d{4})-(\d{2})/);
    if (!m) return s;
    const idx = parseInt(m[2], 10) - 1;
    return idx >= 0 && idx < 12 ? `${MONTHS[idx]} ${m[1]}` : s;
  }


  /**
   * Charge dynamiquement un script externe une seule fois (avec déduplication des promesses).
   */
  const scriptPromises = new Map();
  /** Charge un script une seule fois. `integrity` (SRI) : le navigateur refuse un fichier modifié sur le CDN. */
  function loadScriptOnce(src, integrity = "") {
    if (typeof document === "undefined") return Promise.resolve(false);
    if (scriptPromises.has(src)) return scriptPromises.get(src);
    const existing = Array.from(document.scripts).find((el) => el.getAttribute("src") === src || el.src === src);
    if (existing && existing.dataset.loaded === "1") return Promise.resolve(true);

    const p = new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      if (integrity) {
        s.integrity = integrity;
        s.crossOrigin = "anonymous";
      }
      s.onload = () => {
        s.dataset.loaded = "1";
        resolve(true);
      };
      s.onerror = () => {
        scriptPromises.delete(src);
        resolve(false);
      };
      document.head.appendChild(s);
    });
    scriptPromises.set(src, p);
    return p;
  }

  function isAudioFormat(fmt) {
    return /audio/i.test(String(fmt || ""));
  }

  function isEbookFormat(fmt) {
    return /num[ée]rique|ebook|e-book|kindle|kobo/i.test(String(fmt || ""));
  }

  function isMagazineFormat(fmt) {
    return String(fmt || "") === "Magazine / Revue";
  }

  function isGraphicSeriesFormat(fmt) {
    return String(fmt || "") === "Série Manga / BD / Comics";
  }

  function isIssueTrackedFormat(fmt) {
    return isMagazineFormat(fmt) || isGraphicSeriesFormat(fmt);
  }

  function isGraphicOrMangaBook(b) {
    if (!b) return false;
    if (isGraphicSeriesFormat(b.format)) return true;
    const gs = Array.isArray(b.genres) ? b.genres : [];
    return gs.some((g) => /manga|bd|graphique|comics/i.test(String(g || "")));
  }









  /**
   * Recherche directe navigateur sur Apple Books FR (`access-control-allow-origin: *`) :
   * Contourne le blocage Akamai des IP datacenter Cloudflare Workers et répond en ~100 ms.
   */
  /** GET JSON avec délai maximal ; null en cas d'échec. */
  async function fetchJsonWithTimeout(url, ms = 4000) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), ms) : null;
    try {
      const resp = await fetch(url, { signal: controller ? controller.signal : undefined });
      return resp.ok ? await resp.json() : null;
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Note de communauté d'un livre, depuis des sources publiques : Apple Books FR (lecteurs francophones)
   * et Open Library (note précise sur les titres connus). Les deux sont combinées, pondérées par le nombre d'avis.
   * @returns {Promise<{value:number,count:number,source:string}|null>}
   */
  async function fetchCommunityRatingClient(title, author = "", isbn = "") {
    const cleanT = T.cleanTitleBare(title || "") || String(title || "").trim();
    if (cleanT.length < 2) return null;
    const authTok = T.authorLastNameToken(normalizePrimaryAuthorClient(author || ""));
    const unknownAuthor = !authTok || /inconnu|collectif|redaction/.test(normStr(author || ""));
    const titleMatches = (t) => T.titlesMatch(t, cleanT);

    const cleanIsbn = String(isbn || "").replace(/[^0-9Xx]/g, "");
    const hasIsbn = /^\d{10}(\d{3})?$/.test(cleanIsbn);
    const olFields = "title,author_name,ratings_average,ratings_count";
    const [apple, olByIsbn, olByTitle] = await Promise.all([
      fetchJsonWithTimeout(`https://itunes.apple.com/search?term=${encodeURIComponent(`${cleanT} ${author || ""}`.trim())}&country=fr&media=ebook&limit=10`),
      hasIsbn ? fetchJsonWithTimeout(`https://openlibrary.org/search.json?isbn=${cleanIsbn}&fields=${olFields}&limit=3`) : Promise.resolve(null),
      fetchJsonWithTimeout(`https://openlibrary.org/search.json?title=${encodeURIComponent(cleanT)}${unknownAuthor ? "" : `&author=${encodeURIComponent(authTok)}`}&fields=${olFields}&limit=5`)
    ]);

    const ratings = [];
    // Apple : l'édition la plus notée correspondant au titre et à l'auteur
    const appleHits = ((apple && apple.results) || []).filter((r) =>
      Number(r.averageUserRating) > 0 && Number(r.userRatingCount) > 0 &&
      titleMatches(r.trackName) && !looksForeignTitle(String(r.trackName || "")) &&
      (unknownAuthor || normStr(r.artistName).includes(authTok))
    ).sort((a, b) => Number(b.userRatingCount) - Number(a.userRatingCount));
    if (appleHits[0]) {
      ratings.push({ value: Number(appleHits[0].averageUserRating), count: Number(appleHits[0].userRatingCount), source: "Apple Books" });
    }
    // Par ISBN, l'œuvre est certaine (même si Open Library la nomme en anglais) ; sinon il faut que le titre corresponde
    const hasRating = (d) => Number(d.ratings_average) > 0 && Number(d.ratings_count) > 0;
    const olHit = ((olByIsbn && olByIsbn.docs) || []).find(hasRating) ||
      ((olByTitle && olByTitle.docs) || []).find((d) =>
        hasRating(d) && titleMatches(d.title) &&
        (unknownAuthor || (d.author_name || []).some((a) => normStr(a).includes(authTok)))
      );
    if (olHit) {
      ratings.push({ value: Number(olHit.ratings_average), count: Number(olHit.ratings_count), source: "Open Library" });
    }
    return T.combineCommunityRatings(ratings);
  }

  async function searchAppleAuthorsClient(queryStr, localBooks = []) {
    const q = String(queryStr || "").trim();
    if (q.length < 2) return [];
    const qTokens = normStr(q).split(" ").filter((w) => w.length >= 2);
    const byAuthor = new Map();

    try {
      const [rAttr, rGen] = await Promise.all([
        fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&attribute=authorTerm&country=fr&lang=fr_fr&media=ebook&limit=25`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=fr&lang=fr_fr&media=ebook&limit=15`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      ]);
      const items = [
        ...((rAttr && Array.isArray(rAttr.results)) ? rAttr.results : []),
        ...((rGen && Array.isArray(rGen.results)) ? rGen.results : [])
      ];

      for (const it of items) {
        const rawTrack = String(it.trackName || "").trim();
        if (!rawTrack || /^(?:résumé|resume|fiche de lecture|summary of|study guide)\b/i.test(rawTrack)) continue;
        if (looksForeignTitle(rawTrack)) continue;

        const fullArtist = String(it.artistName || "").trim();
        const normFull = normStr(fullArtist);
        if (!normFull || !qTokens.every((tok) => normFull.includes(tok))) continue;

        const parts = fullArtist.split(/\s*(?:&|,|;)\s*/).map((p) => p.trim()).filter(Boolean);
        const matchingPart = parts.find((p) => qTokens.every((tok) => normStr(p).includes(tok))) || parts[0] || fullArtist;
        const matchedIdx = parts.indexOf(matchingPart);
        const resolvedId = Array.isArray(it.artistIds) && matchedIdx >= 0 && it.artistIds[matchedIdx]
          ? Number(it.artistIds[matchedIdx])
          : (matchedIdx <= 0 && it.artistId ? Number(it.artistId) : null);

        const aKey = authorOrderAgnosticKeyClient(matchingPart);
        if (!aKey) continue;
        const entry = byAuthor.get(aKey) || {
          name: matchingPart,
          artist_id: resolvedId || null,
          cover_url: "",
          fr_books: [],
          fallback_books: [],
          fr_hits: 0,
          total_hits: 0
        };
        if (!entry.artist_id && resolvedId) entry.artist_id = resolvedId;
        entry.total_hits += 1;

        const desc = cleanFrenchSummary(it.description || "");
        const isStrictFr = desc.length >= 30 && isFrenchSummaryText(desc);
        if (isStrictFr) entry.fr_hits += 1;

        const cleanT = cleanTitleBareClient(rawTrack);
        if (cleanT && !looksForeignTitle(cleanT)) {
          // La couverture ne dépend plus du jugement sur le résumé : toute édition au titre français convient
          if (!entry.cover_url && it.artworkUrl100) {
            entry.cover_url = String(it.artworkUrl100).replace(/100x100bb/i, "200x200bb");
          }
          if (isStrictFr) {
            if (entry.fr_books.length < 3 && !entry.fr_books.some((t) => normStr(t) === normStr(cleanT))) {
              entry.fr_books.push(cleanT);
            }
          } else if (entry.fallback_books.length < 2 && !entry.fallback_books.some((t) => normStr(t) === normStr(cleanT))) {
            entry.fallback_books.push(cleanT);
          }
        }
        byAuthor.set(aKey, entry);
      }
    } catch {}

    // Enrichit / complète avec les livres déjà dans la bibliothèque locale du lecteur
    for (const b of localBooks || []) {
      if (!b || isMagazineFormat(b.format)) continue;
      const rawA = normalizePrimaryAuthorClient(b.author || "");
      const normA = normStr(rawA);
      if (!normA || !qTokens.every((tok) => normA.includes(tok))) continue;
      const aKey = authorOrderAgnosticKeyClient(rawA);
      const ex = byAuthor.get(aKey);
      if (ex) {
        if (b.title && !ex.fr_books.some((t) => normStr(t) === normStr(b.title))) {
          ex.fr_books.unshift(b.title);
          ex.fr_books = ex.fr_books.slice(0, 3);
        }
        if (!ex.cover_url && b.cover_url) ex.cover_url = b.cover_url;
      } else {
        byAuthor.set(aKey, {
          name: rawA,
          artist_id: null,
          cover_url: b.cover_url || "",
          fr_books: b.title ? [b.title] : [],
          fallback_books: [],
          fr_hits: 2,
          total_hits: 1
        });
      }
    }

    return Array.from(byAuthor.values())
      .sort((a, b) => (b.fr_hits * 4 + b.total_hits) - (a.fr_hits * 4 + a.total_hits))
      .slice(0, 6)
      .map((e) => ({
        name: e.name,
        artist_id: e.artist_id,
        cover_url: e.cover_url,
        sample_books: e.fr_books.length > 0 ? e.fr_books.slice(0, 3) : e.fallback_books.slice(0, 2)
      }));
  }

  async function fetchAppleFrenchSummaryClient(title, author) {
    const cleanT = cleanTitleBareClient(title || "");
    const q = `${cleanT} ${author || ""}`.trim();
    if (!q) return "";
    try {
      const resp = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=fr&media=ebook&limit=8`);
      if (!resp.ok) return "";
      const json = await resp.json();
      const items = Array.isArray(json && json.results) ? json.results : [];
      const authTokens = normStr(author || "").split(" ").filter((w) => w.length >= 3);
      const lastTok = authTokens.length > 0 ? authTokens[authTokens.length - 1] : "";
      const normExpT = normStr(cleanT);

      for (const it of items) {
        const rawTrack = String(it.trackName || "").trim();
        if (/^(?:résumé|resume|fiche de lecture|summary of|study guide)\b/i.test(rawTrack)) continue;
        const itAuth = normStr(it.artistName || "");
        const itTitle = normStr(cleanTitleBareClient(rawTrack));
        if (lastTok && itAuth && !itAuth.includes(lastTok)) continue;
        if (normExpT.length >= 4 && itTitle && !itTitle.includes(normExpT) && !normExpT.includes(itTitle)) continue;
        const sum = cleanFrenchSummary(it.description || "");
        if (sum.length >= 30 && isFrenchSummaryText(sum)) return sum;
      }
    } catch {}
    return "";
  }

  function mapAppleGenreClient(genres = []) {
    const joined = (genres || []).join(" ").toLowerCase();
    if (/\b(?:manga|bandes? dessin|comics|roman graphique|bd)\b/.test(joined)) return "Manga / BD & Graphique";
    if (/\b(?:fantasy|romantasy)\b/.test(joined)) return "Fantasy";
    if (/\b(?:science[- ]fiction|sci-fi|anticipation|space opera|dystop)\b/.test(joined)) return "Science-Fiction";
    if (/\b(?:policier|suspense|thriller|polar|crime|myst[èe]re)\b/.test(joined)) return "Thriller / Polar";
    if (/\b(?:romance|amoureux)\b/.test(joined)) return "Romance";
    if (/\b(?:horreur|[ée]pouvante|fantastique|paranormal)\b/.test(joined)) return "Horreur & Fantastique";
    if (/\b(?:biograph|m[ée]moires|essai|d[ée]veloppement personnel|psychologie|philosophie|[ée]conomie)\b/.test(joined)) return "Non-Fiction & Essais";
    if (/\b(?:fiction historique|roman historique)\b/.test(joined)) return "Historique";
    return "Littérature & Contemporain";
  }

  /**
   * Calcule le Radar des Sorties VF directement depuis le navigateur via Apple Books FR (`lookup?sort=recent`) :
   * - Sagas commencées (`En cours` / `Terminé`) : uniquement les prochains tomes de CES sagas.
   * - Auteurs suivis : UNIQUEMENT les auteurs explicitement suivis par l'utilisateur (`followed_authors`), sans ajout surprise.
   */
  async function computeAppleReleasesRadarClient(books = [], radarPrefs = {}) {
    const today = localDateKey(new Date());
    const cutoffDt = new Date();
    cutoffDt.setMonth(cutoffDt.getMonth() - 18);
    const recentFloorIso = localDateKey(cutoffDt);

    const rawFollowed = Array.isArray(radarPrefs.followed_authors) ? radarPrefs.followed_authors : [];
    const hiddenSet = new Set(Array.isArray(radarPrefs.hidden_keys) ? radarPrefs.hidden_keys : []);

    const ownedTitleKeys = new Set();
    const ownedSagaVols = new Map();
    const sagaStats = new Map();

    for (const b of books || []) {
      if (!b || isMagazineFormat(b.format)) continue;
      const tNorm = normStr(cleanTitleBareClient(b.title || ""));
      const fullNorm = normStr(b.title || "");
      if (tNorm.length >= 2) ownedTitleKeys.add(tNorm);
      if (fullNorm.length >= 2) ownedTitleKeys.add(fullNorm);

      const isGraphicSeries = isGraphicSeriesFormat(b.format);
      const sName = String(b.series_name || (isGraphicSeries ? b.title : "") || "").trim();
      const sNorm = normStr(sName);
      if (isGraphicSeries && sNorm.length >= 2) {
        if (!ownedSagaVols.has(sNorm)) ownedSagaVols.set(sNorm, new Set());
        const issues = Array.isArray(b.magazine_issues) ? b.magazine_issues : [];
        let maxOwnedVol = 0;
        let hasActiveIssue = false;
        for (const iss of issues) {
          if (iss.is_hs) continue;
          const n = parseFloat(String(iss.number || "").replace(",", "."));
          if (!isNaN(n) && n > 0) {
            ownedSagaVols.get(sNorm).add(n);
            if (n > maxOwnedVol) maxOwnedVol = n;
          }
          if (iss.status === "En cours" || iss.status === "Terminé") hasActiveIssue = true;
        }
        if (hasActiveIssue || b.status === "En cours" || b.status === "Terminé") {
          const cur = sagaStats.get(sNorm) || {
            name: sName,
            norm: sNorm,
            author: normalizePrimaryAuthorClient(b.author || ""),
            maxVol: 0,
            activeScore: 0
          };
          if (maxOwnedVol > cur.maxVol) cur.maxVol = maxOwnedVol;
          cur.activeScore += (b.status === "En cours" || issues.some((i) => i.status === "En cours")) ? 5 : 3;
          sagaStats.set(sNorm, cur);
        }
        continue;
      }

      const vol = b.series_volume !== null && b.series_volume !== undefined ? Number(b.series_volume) : null;
      if (sNorm.length >= 2) {
        if (!ownedSagaVols.has(sNorm)) ownedSagaVols.set(sNorm, new Set());
        if (vol !== null && !isNaN(vol)) ownedSagaVols.get(sNorm).add(vol);

        if (b.status === "En cours" || b.status === "Terminé") {
          const cur = sagaStats.get(sNorm) || {
            name: sName,
            norm: sNorm,
            author: normalizePrimaryAuthorClient(b.author || ""),
            maxVol: 0,
            activeScore: 0
          };
          if (vol !== null && vol > cur.maxVol) cur.maxVol = vol;
          cur.activeScore += b.status === "En cours" ? 5 : 3;
          sagaStats.set(sNorm, cur);
        }
      }
    }

    // 1. Auteurs explicitement suivis par le lecteur (aucun auteur injecté automatiquement !)
    const followedMap = new Map();
    for (const fa of rawFollowed) {
      const cleanA = typeof fa === "object" && fa ? String(fa.name || "").trim() : String(fa || "").trim();
      const explicitId = typeof fa === "object" && fa && fa.artist_id ? Number(fa.artist_id) : null;
      const aKey = authorOrderAgnosticKeyClient(cleanA);
      if (aKey.length >= 3 && !followedMap.has(aKey)) {
        followedMap.set(aKey, { name: cleanA, key: aKey, artist_id: explicitId, followed: true, sagaOnly: false });
      }
    }

    // 2. Sagas entamées dont l'auteur n'est pas suivi : interrogées UNIQUEMENT pour détecter le tome suivant de cette saga
    const topSagas = Array.from(sagaStats.values())
      .filter((s) => s.activeScore > 0)
      .sort((a, b) => b.activeScore - a.activeScore)
      .slice(0, 10);

    const queryAuthorsMap = new Map(followedMap);
    for (const sg of topSagas) {
      const aKey = authorOrderAgnosticKeyClient(sg.author);
      if (aKey.length >= 4 && !queryAuthorsMap.has(aKey) && queryAuthorsMap.size < 18) {
        queryAuthorsMap.set(aKey, { name: sg.author, key: aKey, artist_id: null, followed: false, sagaOnly: true });
      }
    }

    const queryList = Array.from(queryAuthorsMap.values());
    // Réponses refusées ou injoignables d'Apple Books : à signaler, sinon le radar affiche « rien à paraître » à tort
    let appleRequests = 0;
    let appleFailures = 0;
    const askApple = async (url) => {
      appleRequests++;
      try {
        const resp = await fetch(url);
        if (resp.ok) return await resp.json();
      } catch { /* réseau, bloqueur de contenu… */ }
      appleFailures++;
      return null;
    };
    const isBoxOrGuide = (t) =>
      /^(?:résumé|resume|fiche de lecture|analyse complète|summary of|study guide)\b/i.test(t) ||
      /\b(?:intégrale|integrale|coffret|box\s*set|omnibus|tomes?\s*\d+\s*[-àa]\s*\d+)\b/i.test(t) ||
      /\b(?:english|spanish|german|italian)\s+edition\b/i.test(t) ||
      looksForeignTitle(t);

    const fetchByAuthor = async (authorObj) => {
      try {
        const expectedTokens = authorObj.key.split(" ").filter((w) => w.length >= 3);
        let artistId = authorObj.artist_id || null;
        let canonicalName = authorObj.name;
        let searchItems = [];

        const sJson = await askApple(`https://itunes.apple.com/search?term=${encodeURIComponent(authorObj.name)}&attribute=authorTerm&country=fr&lang=fr_fr&media=ebook&limit=25`);
        if (sJson) {
          searchItems = Array.isArray(sJson && sJson.results) ? sJson.results : [];
          for (const it of searchItems) {
            const fullArt = String(it.artistName || "").trim();
            if (expectedTokens.length > 0 && expectedTokens.every((tok) => normStr(fullArt).includes(tok))) {
              const parts = fullArt.split(/\s*(?:&|,|;)\s*/).map((p) => p.trim()).filter(Boolean);
              const matchPart = parts.find((p) => expectedTokens.every((tok) => normStr(p).includes(tok)));
              if (matchPart) {
                canonicalName = matchPart;
                const pIdx = parts.indexOf(matchPart);
                if (!artistId) {
                  artistId = (Array.isArray(it.artistIds) && pIdx >= 0 && it.artistIds[pIdx])
                    ? Number(it.artistIds[pIdx])
                    : (pIdx <= 0 && it.artistId ? Number(it.artistId) : null);
                }
                break;
              }
            }
          }
        }

        authorObj.canonicalName = canonicalName;
        authorObj.resolvedArtistId = artistId;

        let lookupItems = [];
        if (artistId) {
          const lJson = await askApple(`https://itunes.apple.com/lookup?id=${artistId}&entity=ebook&country=fr&lang=fr_fr&limit=100&sort=recent`);
          if (lJson) {
            lookupItems = (Array.isArray(lJson && lJson.results) ? lJson.results : []).filter(
              (x) => x.kind === "ebook" || x.wrapperType === "track"
            );
          }
        }
        return [...lookupItems, ...searchItems].map((it) => ({ it, authorObj }));
      } catch {
        return [];
      }
    };

    const rawBatches = await Promise.all(queryList.map(fetchByAuthor));
    if (appleRequests > 0 && appleFailures === appleRequests) {
      throw new Error("Apple Books ne répond pas pour le moment (connexion, bloqueur de contenu ou trop de demandes). Réessaie dans quelques minutes.");
    }
    const candidatesByKey = new Map();
    const unseenSagaHighestByKey = new Map();

    for (const batch of rawBatches) {
      for (const { it, authorObj } of batch) {
        const rawTrack = String(it.trackName || "").trim();
        if (!rawTrack || isBoxOrGuide(rawTrack)) continue;

        const rawArtist = String(it.artistName || "").trim();
        const expectedTokens = authorObj.key.split(" ").filter((w) => w.length >= 3);
        if (expectedTokens.length === 0 || !expectedTokens.every((tok) => normStr(rawArtist).includes(tok))) continue;

        const relIso = String(it.releaseDate || "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(relIso)) continue;

        const summary = cleanFrenchSummary(it.description || "");
        const hasFrSummary = summary.length >= 30 && isFrenchSummaryText(summary);
        const isFuture = relIso > today;
        // Un résumé un peu long qui n'est pas du français désigne une édition étrangère, même si le titre a des accents
        // (« melodieën », « Flammengeküsst ») : le titre seul ne sert de repère que lorsqu'il n'y a pas de résumé
        const rawDesc = String(it.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (!hasFrSummary && rawDesc.length >= 80 && !isFrenchSummaryText(rawDesc)) continue;
        if (!hasFrSummary && !(isFuture && looksFrenchTitleClient(rawTrack) && !/\b(?:the|of|and|in|with|for)\b/i.test(rawTrack))) continue;

        const { seriesName: extSeries, seriesVolume: extVol } = extractSeriesClient(rawTrack);
        const bareTitle = cleanTitleBareClient(rawTrack);
        const normBare = normStr(bareTitle);
        if (!normBare || ownedTitleKeys.has(normBare) || ownedTitleKeys.has(normStr(rawTrack))) continue;

        let matchedSaga = null;
        let resolvedVol = extVol;
        const probeNorm = normStr(`${extSeries || ""} ${rawTrack}`);
        for (const sg of sagaStats.values()) {
          if (sg.norm.length >= 4 && probeNorm.includes(sg.norm)) {
            matchedSaga = sg;
            if (resolvedVol === null) {
              const vm = rawTrack.match(/(?:\b(?:tome|vol(?:ume)?|livre|t)\.?\s*|#)(\d+(?:[.,]\d+)?)\b/i);
              if (vm) resolvedVol = parseFloat(vm[1].replace(",", "."));
            }
            break;
          }
        }
        if (resolvedVol === null) {
          const vmGen = rawTrack.match(/(?:\b(?:tome|vol(?:ume)?|livre|t)\.?\s*|#)(\d+(?:[.,]\d+)?)\b/i);
          if (vmGen) resolvedVol = parseFloat(vmGen[1].replace(",", "."));
        }

        const finalSeriesName = matchedSaga ? matchedSaga.name : (extSeries || "");
        const finalSeriesNorm = normStr(finalSeriesName);
        if (finalSeriesNorm && resolvedVol !== null && ownedSagaVols.has(finalSeriesNorm)) {
          if (ownedSagaVols.get(finalSeriesNorm).has(Number(resolvedVol))) continue;
        }

        const isSagaNext = Boolean(
          matchedSaga &&
          ((resolvedVol !== null && resolvedVol > matchedSaga.maxVol) || isFuture)
        );

        // Si cet auteur n'est pas suivi explicitement (interrogé uniquement pour une saga entamée), ne garder QUE la suite de cette saga !
        if (authorObj.sagaOnly && !isSagaNext) continue;
        if (!isFuture && !isSagaNext && relIso < recentFloorIso) continue;
        if (!isFuture && !matchedSaga && resolvedVol !== null && resolvedVol > 1) continue;

        const displayAuthor = authorObj.canonicalName || authorObj.name;
        const lastTok = normStr(displayAuthor).split(" ").pop() || "";
        const dedupKey = `${normBare.slice(0, 32)}|${lastTok}`;
        if (hiddenSet.has(dedupKey) || candidatesByKey.has(dedupKey)) continue;

        if (isFuture && !matchedSaga && finalSeriesNorm && resolvedVol !== null) {
          const prevVol = unseenSagaHighestByKey.get(finalSeriesNorm);
          if (prevVol !== undefined && resolvedVol > prevVol) continue;
          unseenSagaHighestByKey.set(finalSeriesNorm, resolvedVol);
        }

        const rawGenres = Array.isArray(it.genres)
          ? it.genres.map((g) => String(g || "").trim()).filter((g) => g && !/^(?:livres?|books?)$/i.test(g))
          : [];
        const primaryG = mapAppleGenreClient(rawGenres);
        const rawArt = String(it.artworkUrl100 || "");
        const cover_url = rawArt ? rawArt.replace(/100x100bb/i, "600x600bb") : "";
        const reason = matchedSaga
          ? `🐉 Suite de « ${matchedSaga.name} »${resolvedVol ? ` (Tome ${resolvedVol})` : ""}`
          : (authorObj.followed ? `🔔 Auteur suivi : ${displayAuthor}` : `⭐ Coup de cœur : ${displayAuthor}`);

        candidatesByKey.set(dedupKey, {
          key: dedupKey,
          title: bareTitle,
          author: displayAuthor,
          series_name: finalSeriesName || "",
          series_volume: resolvedVol,
          release_date: relIso,
          publication_year: Number(relIso.slice(0, 4)),
          is_upcoming: isFuture,
          is_saga_next: isSagaNext,
          reason,
          cover_url,
          summary,
          genres: [primaryG],
          fantasy_subgenres: [],
          tags: []
        });
      }
    }

    const all = Array.from(candidatesByKey.values());
    const upcoming = all
      .filter((x) => x.is_upcoming)
      .sort((a, b) => a.release_date.localeCompare(b.release_date))
      .slice(0, 20);
    const recent = all
      .filter((x) => !x.is_upcoming)
      .sort((a, b) => {
        if (a.is_saga_next !== b.is_saga_next) return a.is_saga_next ? -1 : 1;
        return b.release_date.localeCompare(a.release_date);
      })
      .slice(0, 24);

    const followedList = Array.from(followedMap.values());
    return {
      warning: appleFailures > 0 ? "Apple Books n'a pas répondu à toutes les demandes : certaines sorties peuvent manquer. Actualise dans quelques minutes." : "",
      upcoming,
      recent,
      tracked_authors: followedList.map((a) => ({
        name: a.canonicalName || a.name,
        raw_name: a.name,
        artist_id: a.resolvedArtistId || a.artist_id || null,
        followed: true
      })),
      tracked_sagas_count: topSagas.length
    };
  }

  root.STATOME_UTILS = {
    escapeHtml,
    escapeJsAttr,
    localDateKey,
    localMonthKey,
    formatFrenchMonthYear,
    normStr,
    loadScriptOnce,
    isAudioFormat,
    isEbookFormat,
    isMagazineFormat,
    isGraphicSeriesFormat,
    isIssueTrackedFormat,
    isGraphicOrMangaBook,
    cleanFrenchSummary,
    isFrenchSummaryText,
    normalizePrimaryAuthorClient,
    authorOrderAgnosticKeyClient,
    searchAppleAuthorsClient,
    fetchCommunityRatingClient,
    fetchAppleFrenchSummaryClient,
    computeAppleReleasesRadarClient
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
