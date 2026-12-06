/**
 * StaTome — Outils texte partagés (navigateur + Worker) : normalisation, entités HTML,
 * typographie française des résumés, détection de langue, séries/tomes et clés d'auteur.
 *
 * Chargé comme script classique côté navigateur (`window.STATOME_TEXT`) et importé côté API
 * (`import "../public/shared/text.js"` puis `globalThis.STATOME_TEXT`), comme `taxonomy.js`.
 */
(function initStaTomeText(root) {
  function decodeHtmlEntities(str) {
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

  /** Retire les balises, décode les entités et compacte les espaces. */
  function unescapeHtml(str) {
    return decodeHtmlEntities(String(str || "").replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
  }

  /** Répare la typographie française des notices (élisions cassées, espaces, ponctuation collée). */
  function repairFrenchTypography(str) {
    return String(str || "")
      .replace(/[   -   　]/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+/g, " ")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      // Espace accidentel avant virgule, point ou parenthèse fermante
      .replace(/ +([,.)\]])/g, "$1")
      // Espace accidentel après apostrophe d'élision (ex : « l' histoire » → « l'histoire »)
      .replace(/\b([cCdDjJlLmMnNsStT]|qu|Qu|[lL]orsqu|[pP]uisqu|[qQ]uoiqu|[jJ]usqu|[qQ]uelqu|[pP]resqu)['’]\s+([a-zàâäéèêëiîïoôöuùûüyœA-ZÀÂÄÉÈÊËIÎÏOÔÖUÙÛÜŒhH])/g, "$1'$2")
      // Apostrophes manquantes (ex : BnF « lorsqu elle », « aujourd hui », « qu elles »)
      .replace(/\b(lorsqu|puisqu|quoiqu|jusqu|quelqu|presqu)\s+([a-zàâäéèêëiîïoôöuùûüyœhA-ZÀÂÄÉÈÊËIÎÏOÔÖUÙÛÜŒ])/gi, "$1'$2")
      .replace(/\b(aujourd)\s+(hui)\b/gi, "$1'$2")
      .replace(/\b(qu)\s+([aàâäeéèêëiîïoôöuùûüyœAÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜŒ]|[hH][aàâäeéèêëiîïoôöuùûüyœ])/gi, "$1'$2")
      // d / l devant voyelle ou h muet (y compris noms propres : « d Histoire »)
      .replace(/(^|[\s(«"'-])([dl])\s+([aàâäeéèêëiîïoôöuùûüyœAÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜŒ]|[hH][aàâäeéèêëiîïoôöuùûüyœ])/g, "$1$2'$3")
      // Majuscules d'élision en début de phrase (ex : « C est », « L histoire »)
      .replace(/(^|[.!?…«"\n]\s*)([DLCJMNST])\s+([aàâäeéèêëiîïoôöuùûüyœ]|h[aàâäeéèêëiîïoôöuùûüyœ]|[AÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜŒ][a-zàâäéèêëîïôöùûüçœ])/g, "$1$2'$3")
      // Pronoms/négations devant voyelle (ex : « s agit-il », « n a pas »)
      .replace(/(^|[\s(«"'-])([cjmnst])\s+([aàâäeéèêëiîïoôöuùûüyœ]|h[aàâäeéèêëiîïoôöuùûüyœ])/g, "$1$2'$3")
      // Espace manquant après une ponctuation collée à une majuscule (ex : « meurtre.Les »)
      .replace(/([a-zàâäéèêëîïôöùûüçœ0-9»")]{2,}[.!?…]+|\s[!?…]+)([A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇŒ«])/g, "$1 $2")
      .replace(/,([A-Za-zÀ-ÖØ-öø-ÿ])/g, ", $1")
      .replace(/([:;])([A-Za-zÀ-ÖØ-öø-ÿ«])/g, "$1 $2")
      // Entité HTML tronquée en fin de notice BnF (ex : « changer le monde&amp; »)
      .replace(/\s*&(?:amp|[a-z0-9#]{0,6})?;?$/i, "…")
      .trim();
  }

  /** Résumé propre : HTML → texte avec paragraphes, typographie réparée, 2 200 caractères max. */
  function formatCleanSummary(raw) {
    if (!raw) return "";
    const withBreaks = String(raw)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|blockquote|h[1-6])>/gi, "\n\n")
      .replace(/<[^>]+>/g, "");
    const withoutLabel = decodeHtmlEntities(withBreaks)
      .trim()
      .replace(/^(?:résumé|quatrième de couverture|4e de couverture|synopsis)\s*[:\-–—]\s*/i, "");
    return repairFrenchTypography(withoutLabel).slice(0, 2200);
  }

  const NON_FRENCH_CHARS_RE = /[åøðþğışőűãõñčďěňřšťůžľĺŕășțąćęłńśźżß¿¡Ѐ-ӿͰ-Ͽ]/i;

  // Mots outils propres à d'autres langues (italien, espagnol, anglais, allemand) et absents du français courant.
  // Les mots ambigus (« il », « non », « que », « de ») sont volontairement exclus.
  const FOREIGN_STRONG_RE = /(?<![\p{L}])(?:di|del|della|delle|dei|degli|gli|nel|nella|nell|dello|alla|alle|dal|sul|sulla|per|che|è|sono|più|una|el|los|las|por|para|the|and|of|with|is|for|his|her|from|was|were|that|this|der|die|das|und|ein|eine|mit|für|nicht|ist)(?![\p{L}])/giu;
  const FOREIGN_WEAK_TITLE_RE = /(?<![\p{L}])(?:e|il)(?![\p{L}])/gu;

  function foreignWordCount(text) {
    const m = String(text || "").match(FOREIGN_STRONG_RE);
    return m ? m.length : 0;
  }

  /**
   * Le titre est-il (très probablement) celui d'une édition étrangère ?
   * « Yumi e il pittore di incubi », « Il Manuale del Mago Modesto per sopravvivere… », « The Way of Kings ».
   */
  function looksForeignTitle(title = "") {
    const s = String(title || "");
    if (NON_FRENCH_CHARS_RE.test(s)) return true;
    const strong = foreignWordCount(s);
    const weakMatch = s.match(FOREIGN_WEAK_TITLE_RE);
    const weak = weakMatch ? weakMatch.length : 0;
    // « Il » en début de titre est aussi du français (« Il était une fois ») : on ne le compte qu'avec un mot étranger
    const weakAny = (s.match(/(?<![\p{L}])(?:e|il)(?![\p{L}])/giu) || []).length;
    return strong >= 2 || (strong >= 1 && weakAny >= 1) || weak >= 2;
  }

  /** Heuristique : le texte est-il un résumé rédigé en français ? */
  function isFrenchSummary(text) {
    const s = String(text || "").trim();
    if (s.length < 25) return false;
    if (NON_FRENCH_CHARS_RE.test(s.slice(0, 400))) return false;
    const frMatches = s.match(/\b(?:le|la|les|un|une|des|du|dans|pour|avec|sur|par|plus|mais|son|sa|ses|cette|ces|qui|que|dont|est|sont|tout|tous|toute|sans|entre|après|avant|contre|chez|leur|leurs|elle|ils|elles|nous|vous|aux|d'|l'|qu'|n'|s'|c')\b/gi);
    const enMatches = s.match(/\b(?:the|and|with|from|that|this|have|has|had|will|would|their|there|where|when|what|which|who|into|about|after|before|between|through|without|her|his|she|they|them|been|were|was|are)\b/gi);
    const otherMatches = s.match(/\b(?:und|der|die|das|ein|eine|mit|für|una|del|los|las|por|para|con|uma|não|della|nel|degli|een|het|van|och|det|att|som|ikke|jeg)\b/gi);
    const frCount = frMatches ? frMatches.length : 0;
    const enCount = enMatches ? enMatches.length : 0;
    const otherCount = otherMatches ? otherMatches.length : 0;
    // Un texte italien/espagnol/anglais contient aussi « un », « le », « les » : on compte ses mots propres
    const foreign = foreignWordCount(s.slice(0, 700));
    if (foreign >= 3 && foreign > frCount * 0.6) return false;
    if (frCount >= 3 && frCount > enCount * 1.5 && frCount > otherCount * 1.8) return true;
    if (frCount >= 2 && enCount === 0 && otherCount === 0 && /[éèêëàâùûçœ]/i.test(s)) return true;
    return false;
  }

  function looksFrenchTitle(title = "") {
    const s = String(title || "");
    if (/[éèêëàâäîïôöùûüçœæ]/i.test(s)) return true;
    return /\b(?:le|la|les|des|du|un|une|tome|livre|l'|d'|aux|dans|pour|sur|sous|avec|sans|entre|vers|chevalier|royaume|couronne|ombre|flamme|sang|nuit|étoile|etoile|monde|destin|secret|chroniques?|roman|édition|français)\b/i.test(s);
  }

  /** Minuscules, sans accents ni ponctuation, espaces compactés. */
  function normStr(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function authorLastNameToken(author = "") {
    const parts = normStr(author).split(" ").filter((w) => w.length >= 3);
    return parts.length > 0 ? parts[parts.length - 1] : "";
  }

  /** Premier auteur d'une liste ; « Sanderson, Brandon » → « Brandon Sanderson ». */
  function normalizePrimaryAuthor(raw = "") {
    const s = String(raw || "").trim();
    if (!s) return "";
    const mLastFirst = s.match(/^([^,;&\s]+),\s*([^,;&\s]+(?:\s+[A-Z]\.)?)$/);
    if (mLastFirst) return `${mLastFirst[2]} ${mLastFirst[1]}`.trim();
    return s.split(/\s*(?:,|;|&)\s*/)[0].trim();
  }

  /** Clé d'auteur indépendante de l'ordre prénom/nom. */
  function authorOrderAgnosticKey(name = "") {
    return normStr(normalizePrimaryAuthor(name) || name)
      .split(" ")
      .filter((w) => w.length >= 2)
      .sort()
      .join(" ");
  }

  /**
   * Détecte « Série, Tome N » dans un titre (parenthèses Goodreads/Amazon, préfixe « Série - Tome N : Titre »,
   * mention « Saga X, tome N »). Renvoie `{ seriesName: string|null, seriesVolume: number|null }`.
   */
  function extractSeriesInfo(text) {
    if (!text) return { seriesName: null, seriesVolume: null };
    const cleaned = unescapeHtml(text)
      .replace(/\s*\((?:French|English|Kindle|Paperback|Hardcover|Broché|Poche|Relié|e-?book).*?\)\s*$/i, "")
      .trim();

    const parenRegex = /\(([^()]+?)(?:,\s*|\s+)(?:#|book\s*|vol(?:ume)?\.?\s*|tome\s*|livre\s*|t\.?\s*)0*([0-9]+(?:[.,][0-9]+)?)(?:\s*(?:part(?:ie)?\.?|tome|vol\.?)\s*[0-9]+)?\)/gi;
    let matches = [...cleaned.matchAll(parenRegex)];
    if (matches.length === 0) {
      matches = [...cleaned.matchAll(/\(([^(),]+?)(?:,\s*|\s+\()0*([0-9]+(?:[.,][0-9]+)?)\)?\)/gi)];
    }
    if (matches.length > 0) {
      const m = matches[matches.length - 1];
      const sName = m[1].replace(/^[-:;,()\s]+|[-:;,()\s]+$/g, "");
      if (sName.length > 1 && !/^(?:tome|vol|volume|part|partie|book|édition|edition)\b/i.test(sName)) {
        let vol = parseFloat(m[2].replace(",", "."));
        // « Tome 1.1 / 1.2 » = parties d'un même tome
        if (vol >= 1 && (Math.round((vol % 1) * 10) === 1 || Math.round((vol % 1) * 10) === 2)) vol = Math.floor(vol);
        return { seriesName: sName, seriesVolume: isNaN(vol) ? null : vol };
      }
    }

    const mPrefix = cleaned.match(/^([^:()]+?)(?:[,.\s]+|\s*[-–—]\s*)(?:tome|vol(?:ume)?\.?|livre|t\.?)\s*0*([0-9]+(?:[.,][0-9]+)?)\s*(?:[:\-–—]\s*(.+))?$/i);
    if (mPrefix) {
      const sName = mPrefix[1].replace(/^[-:;,()\s]+|[-:;,()\s]+$/g, "");
      const vol = parseFloat(mPrefix[2].replace(",", "."));
      if (sName.length > 1) return { seriesName: sName, seriesVolume: isNaN(vol) ? null : vol };
    }

    const mExp = cleaned.match(/(?:série|saga|cycle)\s*[:\-]?\s*([^,()]+),\s*(?:tome|vol(?:ume)?\.?)\s*0*([0-9]+(?:[.,][0-9]+)?)/i);
    if (mExp) {
      const sName = mExp[1].replace(/^[-:;,()\s]+|[-:;,()\s]+$/g, "");
      const vol = parseFloat(mExp[2].replace(",", "."));
      if (sName.length > 1) return { seriesName: sName, seriesVolume: isNaN(vol) ? null : vol };
    }
    return { seriesName: null, seriesVolume: null };
  }

  /** Titre sans mention de série/tome ni parenthèses finales (« Dune, tome 1 (Poche) » → « Dune »). */
  function cleanTitleFromSeries(title) {
    if (!title) return "";
    let cleaned = unescapeHtml(title);
    cleaned = cleaned.replace(/\s*-\s*(?:tome|vol(?:ume)?\.?)\s*0*[0-9]+\s+.*$/i, "").trim();
    while (/\s*\([^()]*\)\s*$/.test(cleaned)) {
      cleaned = cleaned.replace(/\s*\([^()]*\)\s*$/, "").trim();
    }
    const mPref = cleaned.match(/^([^:]+?)[,.\s]+(?:tome|vol(?:ume)?\.?|t\.?)\s*0*[0-9]+(?:[.,][0-9]+)?\s*:\s*(.+)$/i);
    if (mPref) cleaned = mPref[2].trim();
    cleaned = cleaned.replace(/(?:,|\s+-)\s*(?:tome|vol(?:ume)?\.?|partie|part\.?)\s*[0-9]+\s*$/i, "").trim();
    return cleaned.replace(/^[-:;.,\s]+|[-:;.,\s]+$/g, "");
  }

  /**
   * Variante « titre nu » utilisée pour comparer des éditions : garde le sous-titre après « Tome N : »
   * et retire les mentions d'édition (« version française », « e-book »).
   */
  function cleanTitleBare(rawTitle) {
    if (!rawTitle) return "";
    let cleaned = decodeHtmlEntities(String(rawTitle).replace(/<[^>]+>/g, " "))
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

  // Nombre minimal d'avis pour qu'une note de communauté soit jugée fiable (une note à 5/5 sur 3 avis n'en est pas une)
  const MIN_RATING_VOTES = { "Apple Books": 20, "Open Library": 30 };

  /**
   * Combine des notes de communauté `{ value, count, source }` en une seule, pondérée par le nombre d'avis.
   * Renvoie `{ value, count, source }` (source = « Apple Books + Open Library ») ou null.
   */
  function combineCommunityRatings(list) {
    const valid = (Array.isArray(list) ? list : []).filter((r) =>
      r && Number(r.value) > 0 && Number(r.value) <= 5 && Number(r.count) >= (MIN_RATING_VOTES[r.source] || 20));
    if (valid.length === 0) return null;
    const count = valid.reduce((a, r) => a + Number(r.count), 0);
    const value = valid.reduce((a, r) => a + Number(r.value) * Number(r.count), 0) / count;
    return {
      value: Math.round(value * 100) / 100,
      count: Math.round(count),
      source: Array.from(new Set(valid.map((r) => r.source))).join(" + ")
    };
  }

  /**
   * Deux titres désignent-ils le même livre ? Identiques, ou le candidat ajoute un simple sous-titre
   * (« Dune : le roman » ≈ « Dune »). « Dune Messiah » n'est PAS « Dune » : une suite n'est pas le même livre.
   */
  function titlesMatch(candidate, wanted) {
    const c = cleanTitleBare(candidate || "");
    const w = cleanTitleBare(wanted || "");
    const nc = normStr(c);
    const nw = normStr(w);
    if (!nc || !nw) return false;
    if (nc === nw) return true;
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`^${esc}\\s*[:\\-–—(]`, "i").test(String(candidate || "").trim());
  }

  /** Minuscules sans accents, caractère par caractère (garde la correspondance avec le texte d'origine). */
  function foldChars(text) {
    let folded = "";
    const origin = []; // origin[i] = position, dans le texte d'origine, du i-ème caractère « plié »
    const src = String(text);
    for (let i = 0; i < src.length; i++) {
      const piece = src[i].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      for (let k = 0; k < piece.length; k++) { folded += piece[k]; origin.push(i); }
    }
    return { folded, origin };
  }

  /**
   * Texte d'origine → HTML sûr avec les mots cherchés entourés de <mark>, sans tenir compte des accents ni de la casse.
   * Un seul passage sur le texte BRUT (on échappe ensuite) : jamais de HTML cassé, même si on cherche « mark » ou « ar ».
   */
  function highlightHtml(text, terms) {
    const src = String(text === null || text === undefined ? "" : text);
    const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    const needles = (terms || []).map((t) => foldChars(t).folded).filter(Boolean);
    if (needles.length === 0) return esc(src);
    const { folded, origin } = foldChars(src);
    // Intervalles trouvés (dans le texte d'origine), puis fusionnés
    const ranges = [];
    for (const n of needles) {
      for (let at = folded.indexOf(n); at !== -1; at = folded.indexOf(n, at + 1)) {
        ranges.push([origin[at], origin[at + n.length - 1] + 1]);
      }
    }
    if (ranges.length === 0) return esc(src);
    ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const merged = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([...r]);
    }
    let out = "";
    let pos = 0;
    for (const [a, b] of merged) {
      out += esc(src.slice(pos, a)) + "<mark>" + esc(src.slice(a, b)) + "</mark>";
      pos = b;
    }
    return out + esc(src.slice(pos));
  }

  /**
   * Sélectionne parmi des candidats externes (ex. Apple Books FR après un scan ISBN)
   * le meilleur match STRICT pour un livre déjà identifié `{ title, author, series_name, series_volume }`.
   * Exige : même nom de famille d'auteur (si connu), même titre (ou même série + même tome),
   * aucun conflit de numéro de tome, et écarte les éditions étrangères si le titre demandé est français.
   */
  function pickStrictBookMatch(candidates, wanted) {
    if (!Array.isArray(candidates) || !wanted || !wanted.title) return null;
    const wantedTitle = String(wanted.title || "").trim();
    const wantedAuthor = String(wanted.author || "").trim();
    const wantedLast = authorLastNameToken(normalizePrimaryAuthor(wantedAuthor) || wantedAuthor);
    const wantedSeries = String(wanted.series_name || "").trim();
    const extractVol = (raw) => {
      const info = extractSeriesInfo(raw);
      if (info.seriesVolume !== null) return info.seriesVolume;
      const m = String(raw || "").match(/(?:\btome|\bvol(?:ume)?\.?|\bt\.?\s*|#)\s*0*(\d+(?:[.,]\d+)?)\b/i);
      return m ? parseFloat(m[1].replace(",", ".")) : null;
    };
    const wantedVol = wanted.series_volume !== null && wanted.series_volume !== undefined && wanted.series_volume !== ""
      ? Number(wanted.series_volume)
      : extractVol(wantedTitle);
    const wantedIsFr = !looksForeignTitle(wantedTitle);

    let best = null;
    let bestScore = -1;

    for (const c of candidates) {
      if (!c || !c.title) continue;
      if (!c.cover_url && !c.summary) continue;

      if (wantedLast && !/^(?:inconnu|collectif)$/.test(wantedLast)) {
        const candAuthNorm = normStr(c.author || "");
        if (!candAuthNorm || !candAuthNorm.split(" ").includes(wantedLast)) continue;
      }

      const candVol = c.series_volume !== null && c.series_volume !== undefined && c.series_volume !== ""
        ? Number(c.series_volume)
        : extractVol(c.title);
      if (wantedVol !== null && !isNaN(wantedVol)) {
        if (candVol !== null && !isNaN(candVol) && candVol !== wantedVol) continue;
      } else if (candVol !== null && !isNaN(candVol) && candVol > 1) {
        continue;
      }

      const directTitleOk = titlesMatch(c.title, wantedTitle) || titlesMatch(wantedTitle, c.title);
      const seriesTitleOk = Boolean(
        wantedSeries &&
        wantedVol !== null && !isNaN(wantedVol) &&
        candVol === wantedVol &&
        (titlesMatch(c.title, wantedSeries) || normStr(c.title).includes(normStr(wantedSeries)))
      );
      if (!directTitleOk && !seriesTitleOk) continue;

      if (wantedIsFr && looksForeignTitle(c.title)) continue;

      let sc = 0;
      if (c.cover_url) sc += 10;
      if (c.summary) sc += 4;
      if (c.is_fr) sc += 3;
      if (directTitleOk) sc += 5;
      if (wantedVol !== null && candVol === wantedVol) sc += 4;
      if (sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    return best;
  }

  root.STATOME_TEXT = {
    highlightHtml,
    titlesMatch,
    pickStrictBookMatch,
    combineCommunityRatings,
    MIN_RATING_VOTES,
    NON_FRENCH_CHARS_RE,
    decodeHtmlEntities,
    unescapeHtml,
    repairFrenchTypography,
    formatCleanSummary,
    isFrenchSummary,
    looksFrenchTitle,
    looksForeignTitle,
    foreignWordCount,
    normStr,
    authorLastNameToken,
    normalizePrimaryAuthor,
    authorOrderAgnosticKey,
    extractSeriesInfo,
    cleanTitleFromSeries,
    cleanTitleBare
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
