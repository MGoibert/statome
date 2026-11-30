/**
 * StaTome — Utilitaires universels partagés (Sécurité XSS, Dates locales, Normalisation & Lazy-loading)
 */
(function initStaTomeUtils(root) {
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
   * Normalisation NFD minuscule sans accents ni ponctuation superflue.
   */
  function normStr(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  /**
   * Charge dynamiquement un script externe une seule fois (avec déduplication des promesses).
   */
  const scriptPromises = new Map();
  function loadScriptOnce(src) {
    if (typeof document === "undefined") return Promise.resolve(false);
    if (scriptPromises.has(src)) return scriptPromises.get(src);
    const existing = Array.from(document.scripts).find((el) => el.getAttribute("src") === src || el.src === src);
    if (existing && existing.dataset.loaded === "1") return Promise.resolve(true);

    const p = new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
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

  function decodeHtmlEntitiesClient(str) {
    return String(str || "")
      .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
      .replace(/&apos;|&#39;|&#x27;|&rsquo;|&lsquo;/gi, "'")
      .replace(/&quot;|&ldquo;|&rdquo;/gi, '"')
      .replace(/&laquo;/gi, "« ")
      .replace(/&raquo;/gi, " »")
      .replace(/&hellip;/gi, "…")
      .replace(/&mdash;/gi, "—")
      .replace(/&ndash;/gi, "–")
      .replace(/&oelig;/g, "œ")
      .replace(/&OElig;/g, "Œ")
      .replace(/&#(\d+);/g, (_, code) => {
        const n = Number(code);
        return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const n = parseInt(hex, 16);
        return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
      })
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">");
  }

  function cleanFrenchSummary(raw) {
    if (!raw) return "";
    const withBreaks = String(raw)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|blockquote|h[1-6])>/gi, "\n\n")
      .replace(/<[^>]+>/g, "");
    return decodeHtmlEntitiesClient(withBreaks)
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+/g, " ")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/ +([,.)\]])/g, "$1")
      .replace(/\b([cCdDjJlLmMnNsStT]|qu|Qu|[lL]orsqu|[pP]uisqu|[qQ]uoiqu|[jJ]usqu|[qQ]uelqu|[pP]resqu)['’]\s+([a-zàâäéèêëiîïoôöuùûüyœA-ZÀÂÄÉÈÊËIÎÏOÔÖUÙÛÜŒhH])/g, "$1'$2")
      .replace(/\b(lorsqu|puisqu|quoiqu|jusqu|quelqu|presqu)\s+([a-zàâäéèêëiîïoôöuùûüyœhA-ZÀÂÄÉÈÊËIÎÏOÔÖUÙÛÜŒ])/gi, "$1'$2")
      .replace(/\b(aujourd)\s+(hui)\b/gi, "$1'$2")
      .replace(/\b(qu)\s+([aàâäeéèêëiîïoôöuùûüyœAÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜŒ]|[hH][aàâäeéèêëiîïoôöuùûüyœ])/gi, "$1'$2")
      .replace(/(^|[\s(«"'-])([dl])\s+([aàâäeéèêëiîïoôöuùûüyœAÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜŒ]|[hH][aàâäeéèêëiîïoôöuùûüyœ])/g, "$1$2'$3")
      .replace(/(^|[.!?…«"\n]\s*)([DLCJMNST])\s+([aàâäeéèêëiîïoôöuùûüyœ]|h[aàâäeéèêëiîïoôöuùûüyœ]|[AÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜŒ][a-zàâäéèêëîïôöùûüçœ])/g, "$1$2'$3")
      .replace(/(^|[\s(«"'-])([cjmnst])\s+([aàâäeéèêëiîïoôöuùûüyœ]|h[aàâäeéèêëiîïoôöuùûüyœ])/g, "$1$2'$3")
      .replace(/([a-zàâäéèêëîïôöùûüçœ0-9»")]{2,}[.!?…]+|\s[!?…]+)([A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇŒ«])/g, "$1 $2")
      .replace(/,([A-Za-zÀ-ÖØ-öø-ÿ])/g, ", $1")
      .replace(/([:;])([A-Za-zÀ-ÖØ-öø-ÿ«])/g, "$1 $2")
      .replace(/\s*&(?:amp|[a-z0-9#]{0,6})?;?$/i, "…")
      .replace(/^(?:résumé|quatrième de couverture|4e de couverture|synopsis)\s*[:\-–—]\s*/i, "")
      .trim()
      .slice(0, 2200);
  }

  const NON_FRENCH_CHARS_RE = /[åøðþğışőűãõñčďěňřšťůžľĺŕășțąćęłńśźżß¿¡\u0400-\u04FF\u0370-\u03FF]/i;

  function isFrenchSummaryText(text) {
    const s = String(text || "").trim();
    if (s.length < 25) return false;
    if (NON_FRENCH_CHARS_RE.test(s.slice(0, 400))) return false;
    const frMatches = s.match(/\b(?:le|la|les|un|une|des|du|dans|pour|avec|sur|par|plus|mais|son|sa|ses|cette|ces|qui|que|dont|est|sont|tout|tous|toute|sans|entre|après|avant|contre|chez|leur|leurs|elle|ils|elles|nous|vous|aux|d'|l'|qu'|n'|s'|c')\b/gi);
    const enMatches = s.match(/\b(?:the|and|with|from|that|this|have|has|had|will|would|their|there|where|when|what|which|who|into|about|after|before|between|through|without|her|his|she|they|them|been|were|was|are)\b/gi);
    const otherMatches = s.match(/\b(?:und|der|die|das|ein|eine|mit|für|una|del|los|las|por|para|con|uma|não|della|nel|degli|een|het|van|och|det|att|som|ikke|jeg)\b/gi);
    const frCount = frMatches ? frMatches.length : 0;
    const enCount = enMatches ? enMatches.length : 0;
    const otherCount = otherMatches ? otherMatches.length : 0;
    if (frCount >= 3 && frCount > enCount * 1.5 && frCount > otherCount * 1.8) return true;
    if (frCount >= 2 && enCount === 0 && otherCount === 0 && /[éèêëàâùûçœ]/i.test(s)) return true;
    return false;
  }

  function looksFrenchTitleClient(title = "") {
    const s = String(title || "");
    if (/[éèêëàâäîïôöùûüçœæ]/i.test(s)) return true;
    return /\b(?:le|la|les|des|du|un|une|tome|livre|l'|d'|aux|dans|pour|sur|sous|avec|sans|entre|vers|chevalier|royaume|couronne|ombre|flamme|sang|nuit|étoile|etoile|monde|destin|secret|chroniques?|édition|français)\b/i.test(s);
  }

  function extractSeriesClient(rawTitle) {
    const cleaned = decodeHtmlEntitiesClient(String(rawTitle || "").replace(/<[^>]+>/g, " "))
      .replace(/\s*\((?:French|English|Kindle|Paperback|Hardcover|Broché|Poche|Relié|e-?book).*?\)\s*$/i, "")
      .trim();
    const parenRegex = /\(([^()]+?)(?:,\s*|\s+)(?:#|book\s*|vol(?:ume)?\.?\s*|tome\s*|livre\s*|t\.?\s*)0*([0-9]+(?:[.,][0-9]+)?)(?:\s*(?:part(?:ie)?\.?|tome|vol\.?)\s*[0-9]+)?\)/gi;
    const matches = [...cleaned.matchAll(parenRegex)];
    if (matches.length > 0) {
      const m = matches[matches.length - 1];
      const sName = m[1].replace(/^[-:;,()\s]+|[-:;,()\s]+$/g, "");
      const vol = parseFloat(m[2].replace(",", "."));
      if (sName.length > 1 && !/^(?:tome|vol|volume|part|partie|book|édition|edition)\b/i.test(sName)) {
        return { seriesName: sName, seriesVolume: isNaN(vol) ? null : vol };
      }
    }
    const mPref = cleaned.match(/^([^:()]+?)(?:[,.\s]+|\s*[-–—]\s*)(?:tome|vol(?:ume)?\.?|livre|t\.?)\s*0*([0-9]+(?:[.,][0-9]+)?)\s*(?:[:\-–—]\s*(.+))?$/i);
    if (mPref) {
      const sName = mPref[1].replace(/^[-:;,()\s]+|[-:;,()\s]+$/g, "");
      const vol = parseFloat(mPref[2].replace(",", "."));
      if (sName.length > 1) return { seriesName: sName, seriesVolume: isNaN(vol) ? null : vol };
    }
    return { seriesName: "", seriesVolume: null };
  }

  function cleanTitleBareClient(rawTitle) {
    if (!rawTitle) return "";
    let cleaned = decodeHtmlEntitiesClient(String(rawTitle).replace(/<[^>]+>/g, " "))
      .replace(/\s*[-–—]?\s*(?:version française|édition française|french edition|e-?book)\s*$/i, "")
      .trim();
    while (/\s*\([^()]*\)\s*$/.test(cleaned)) {
      cleaned = cleaned.replace(/\s*\([^()]*\)\s*$/, "").trim();
    }
    const mPref = cleaned.match(/^([^:]+?)(?:[,.\s]+|\s*[-–—]\s*)(?:tome|vol(?:ume)?\.?|livre|t\.?)\s*0*[0-9]+(?:[.,][0-9]+)?\s*[:\-–—]\s*(.+)$/i);
    if (mPref && mPref[2]) cleaned = mPref[2].trim();
    cleaned = cleaned.replace(/(?:,|\s+[-–—])\s*(?:tome|vol(?:ume)?\.?|partie|part\.?)\s*0*[0-9]+\s*$/i, "").trim();
    return cleaned.replace(/^[-:;.,\s]+|[-:;.,\s]+$/g, "") || String(rawTitle).trim();
  }

  function normalizePrimaryAuthorClient(raw = "") {
    const s = String(raw || "").trim();
    if (!s) return "";
    // Format "Sanderson, Brandon" (1 seule virgule, 1 mot de chaque côté) -> "Brandon Sanderson"
    const mLastFirst = s.match(/^([^,;&\s]+),\s*([^,;&\s]+(?:\s+[A-Z]\.)?)$/);
    if (mLastFirst) return `${mLastFirst[2]} ${mLastFirst[1]}`.trim();
    return s.split(/\s*(?:,|;|&)\s*/)[0].trim();
  }

  function authorOrderAgnosticKeyClient(name = "") {
    return normStr(normalizePrimaryAuthorClient(name) || name)
      .split(" ")
      .filter((w) => w.length >= 2)
      .sort()
      .join(" ");
  }

  /**
   * Recherche directe navigateur sur Apple Books FR (`access-control-allow-origin: *`) :
   * Contourne le blocage Akamai des IP datacenter Cloudflare Workers et répond en ~100 ms.
   */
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
        if (NON_FRENCH_CHARS_RE.test(rawTrack)) continue;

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
        if (cleanT && !NON_FRENCH_CHARS_RE.test(cleanT)) {
          if (isStrictFr) {
            if (entry.fr_books.length < 3 && !entry.fr_books.some((t) => normStr(t) === normStr(cleanT))) {
              entry.fr_books.push(cleanT);
            }
            if (!entry.cover_url && it.artworkUrl100) {
              entry.cover_url = String(it.artworkUrl100).replace(/100x100bb/i, "200x200bb");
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
    const isBoxOrGuide = (t) =>
      /^(?:résumé|resume|fiche de lecture|analyse complète|summary of|study guide)\b/i.test(t) ||
      /\b(?:intégrale|integrale|coffret|box\s*set|omnibus|tomes?\s*\d+\s*[-àa]\s*\d+)\b/i.test(t) ||
      /\b(?:english|spanish|german|italian)\s+edition\b/i.test(t) ||
      NON_FRENCH_CHARS_RE.test(t);

    const fetchByAuthor = async (authorObj) => {
      try {
        const expectedTokens = authorObj.key.split(" ").filter((w) => w.length >= 3);
        let artistId = authorObj.artist_id || null;
        let canonicalName = authorObj.name;
        let searchItems = [];

        const sResp = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(authorObj.name)}&attribute=authorTerm&country=fr&lang=fr_fr&media=ebook&limit=25`);
        if (sResp.ok) {
          const sJson = await sResp.json();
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
          const lResp = await fetch(`https://itunes.apple.com/lookup?id=${artistId}&entity=ebook&country=fr&lang=fr_fr&limit=100&sort=recent`);
          if (lResp.ok) {
            const lJson = await lResp.json();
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
    fetchAppleFrenchSummaryClient,
    computeAppleReleasesRadarClient
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
