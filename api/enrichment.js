/**
 * StaTome API — Cascade d'enrichissement multi-sources (BnF SRU UNIMARC, Google Books, OpenLibrary, Apple Books FR)
 * Gère les livres papier/numériques/audio, les revues/périodiques (ISSN 977 / Kiosque 378) et les sagas.
 */
import {
  SUBGENRE_TO_GENRE,
  inferGenresAndTags,
  inferFantasySubgenres,
  mapOfficialShelvesToGenres,
  classifyBookWithWorkersAI
} from "./ai-classifier.js";

import "../public/shared/text.js";
import "../public/shared/taxonomy.js";

const { GENRE_TAXONOMY } = globalThis.STATOME_TAXONOMY;

const { looksFrenchTitle } = globalThis.STATOME_TEXT;

export const {
  unescapeHtml,
  formatCleanSummary,
  isFrenchSummary,
  normStr,
  authorLastNameToken,
  extractSeriesInfo,
  cleanTitleFromSeries
} = globalThis.STATOME_TEXT;

export const TAXONOMY_VERSION = 20;

const DEFAULT_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7"
};

const ISO_COUNTRY_MAP = {
  FR: "France", GB: "Royaume-Uni", UK: "Royaume-Uni", US: "États-Unis",
  CA: "Canada", BE: "Belgique", CH: "Suisse", AU: "Australie",
  NZ: "Nouvelle-Zélande", IE: "Irlande", DE: "Allemagne", AT: "Autriche",
  IT: "Italie", ES: "Espagne", PT: "Portugal", JP: "Japon",
  CN: "Chine", KR: "Corée du Sud", PL: "Pologne", RU: "Russie",
  SE: "Suède", NO: "Norvège", DK: "Danemark", FI: "Finlande",
  NL: "Pays-Bas", AR: "Argentine", MX: "Mexique", BR: "Brésil",
  IN: "Inde", ZA: "Afrique du Sud"
};






/**
 * Choisit le meilleur résumé français parmi des candidats `{ text, source }` (ou de simples chaînes).
 * @returns {{ summary: string, source: string }}
 */
export function pickFrenchSummaryWithSource(candidates = []) {
  const scored = [];
  candidates.forEach((c, idx) => {
    const raw = c && typeof c === "object" ? c.text : c;
    const s = formatCleanSummary(raw);
    if (s.length >= 25 && isFrenchSummary(s)) {
      // Privilégie la 4e de couverture éditeur propre (Apple Books FR en idx 0) et les textes structurés en paragraphes
      const sourceBonus = idx === 0 && s.length >= 160 ? 320 : 0;
      const paraBonus = s.includes("\n\n") && s.length >= 160 ? 180 : 0;
      scored.push({ s, source: (c && c.source) || "", score: Math.min(s.length, 1500) + sourceBonus + paraBonus });
    }
  });
  if (scored.length === 0) return { summary: "", source: "" };
  const best = scored.sort((a, b) => b.score - a.score)[0];
  return { summary: best.s, source: best.source };
}

export function pickFrenchSummary(candidates = []) {
  return pickFrenchSummaryWithSource(candidates).summary;
}





async function fetchBnfAuthorCountry(authorRecordId) {
  if (!authorRecordId) return null;
  try {
    const url = `https://catalogue.bnf.fr/api/SRU?operation=searchRetrieve&version=1.2&query=aut.recordid+all+"${encodeURIComponent(authorRecordId)}"&recordSchema=unimarcXchange&maximumRecords=1`;
    const resp = await fetch(url, { headers: DEFAULT_HEADERS });
    if (!resp.ok) return null;
    const xml = await resp.text();
    const df102 = xml.match(/<mxc:datafield[^>]*tag="102"[^>]*>([\s\S]*?)<\/mxc:datafield>/i);
    if (df102) {
      const sfa = df102[1].match(/<mxc:subfield[^>]*code="a"[^>]*>([\s\S]*?)<\/mxc:subfield>/i);
      if (sfa) {
        const code = sfa[1].trim().toUpperCase();
        if (ISO_COUNTRY_MAP[code]) return ISO_COUNTRY_MAP[code];
      }
    }
  } catch {}
  return null;
}

function ean977ToIssn(raw) {
  const digits = String(raw || "").replace(/[^0-9Xx]/g, "").toUpperCase();
  if (/^977\d{10}$/.test(digits)) {
    const core = digits.slice(3, 10);
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += Number(core[i]) * (8 - i);
    const rem = sum % 11;
    const check = rem === 0 ? "0" : (rem === 1 ? "X" : String(11 - rem));
    return `${core.slice(0, 4)}-${core.slice(4, 7)}${check}`;
  }
  const mIssn = String(raw || "").trim().toUpperCase().match(/^(\d{4})-?(\d{3}[\dX])$/);
  if (mIssn) return `${mIssn[1]}-${mIssn[2]}`;
  return null;
}

function parseKiosque378(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!/^378\d{10}$/.test(digits)) return null;
  const priceCents = Number(digits.slice(8, 12));
  const price = priceCents > 0 && priceCents < 10000 ? Math.round(priceCents) / 100 : null;
  return { code: digits, price };
}

function detectKnownMagazineFrequency(text = "") {
  const t = String(text || "").toLowerCase();
  if (!t) return "";
  const rules = [
    [/\bfluide\s+glacial\b/, "monthly"],
    [/\bbifrost\b/, "quarterly"],
    [/\bm[ée]tal\s+hurlant\b/, "quarterly"],
    [/\bscience\s*(?:&|et)\s*vie\b/, "monthly"],
    [/\bepsiloon\b/, "monthly"],
    [/\bcanard\s*pc\b/, "monthly"],
    [/\bcourrier\s+international\b/, "weekly"],
    [/\bsociety\b/, "biweekly"],
    [/\bles\s+inrockuptibles\b/, "monthly"],
    [/\bmad\s+movies\b/, "monthly"],
    [/\bcasus\s+belli\b/, "bimonthly"],
    [/\bphilosophie\s+magazine\b/, "monthly"],
    [/\bsciences\s+humaines\b/, "monthly"],
    [/\blire\s+magazine\b/, "monthly"],
    [/\bgeo\s+magazine\b/, "monthly"],
    [/\bnational\s+geographic\b/, "monthly"],
    [/\bcharlie\s+hebdo\b/, "weekly"],
    [/\ble\s+canard\s+encha[îi]n[ée]\b/, "weekly"],
    [/\bt[ée]l[ée]rama\b/, "weekly"],
    [/\ble\s+point\b|\bl['’]express\b|\ble\s+nouvel\s+obs\b/, "weekly"]
  ];
  for (const [re, freq] of rules) {
    if (re.test(t)) return freq;
  }
  return "";
}

function parseBnfPeriodicity(field326 = "", field110 = "", fallbackText = "") {
  const fromText = (txt) => {
    const t = String(txt || "").toLowerCase();
    if (!t) return "";
    if (/\bhebdomadaire\b/.test(t)) return "weekly";
    if (/\bbimensuel\b|\bquinzaine\b|2\s*fois\s*par\s*mois/.test(t)) return "biweekly";
    if (/\bbimestriel\b|tous\s*les\s*2\s*mois/.test(t)) return "bimonthly";
    if (/\bmensuel\b/.test(t)) return "monthly";
    if (/\btrimestriel\b/.test(t)) return "quarterly";
    if (/\bsemestriel\b/.test(t)) return "semiannual";
    if (/\bannuel\b/.test(t)) return "annual";
    return "";
  };
  const by326 = fromText(field326);
  if (by326) return by326;
  const f110 = String(field110 || "");
  if (f110.length >= 2) {
    const code = f110[1].toLowerCase();
    const map = { c: "weekly", d: "biweekly", e: "biweekly", f: "monthly", g: "bimonthly", h: "quarterly", j: "semiannual", k: "annual" };
    if (map[code]) return map[code];
  }
  return fromText(fallbackText);
}

async function fetchFromBnf(isbnOrQuery) {
  const data = {};
  try {
    const issn = ean977ToIssn(isbnOrQuery);
    const cleanQ = String(isbnOrQuery || "").replace(/-/g, "").trim();
    const isIsbn = !issn && /^\d{10}(\d{3})?$/.test(cleanQ);
    const queryStr = issn
      ? `bib.issn+all+"${issn}"`
      : (isIsbn
        ? `bib.isbn+adj+"${cleanQ}"`
        : `bib.anywhere+all+"${encodeURIComponent(isbnOrQuery)}"`);

    const url = `https://catalogue.bnf.fr/api/SRU?operation=searchRetrieve&version=1.2&query=${queryStr}&recordSchema=unimarcXchange&maximumRecords=1`;
    const resp = await fetch(url, { headers: DEFAULT_HEADERS });
    if (!resp.ok) return data;
    const xml = await resp.text();
    if (!xml.includes("<mxc:record")) return data;

    const getFieldBlocks = (tag) => {
      const re = new RegExp(`<mxc:datafield[^>]*tag="${tag}"[^>]*>([\\s\\S]*?)<\\/mxc:datafield>`, "gi");
      return [...xml.matchAll(re)].map((m) => m[1]);
    };
    const getSub = (block, code) => {
      const re = new RegExp(`<mxc:subfield[^>]*code="${code}"[^>]*>([\\s\\S]*?)<\\/mxc:subfield>`, "i");
      const m = block.match(re);
      return m ? unescapeHtml(m[1]) : "";
    };

    const recMatch = xml.match(/<mxc:record[^>]*id="([^"]+)"/i);
    const arkId = recMatch ? recMatch[1] : "";
    const leaderMatch = xml.match(/<mxc:leader>([\s\S]*?)<\/mxc:leader>/i);
    const leaderStr = leaderMatch ? leaderMatch[1] : "";
    const hasIssnField = getFieldBlocks("011").length > 0;
    const isBnfSerial = Boolean(issn || hasIssnField || (leaderStr.length >= 8 && leaderStr[7].toLowerCase() === "s"));
    if (isBnfSerial) {
      data.format = "Magazine / Revue";
      data.is_magazine = true;
    }

    for (const b of getFieldBlocks("010")) {
      const sfa = getSub(b, "a").replace(/\D/g, "");
      if ((sfa.length === 10 || sfa.length === 13) && !data.isbn) data.isbn = sfa;
      const sfb = getSub(b, "b").toLowerCase();
      if (sfb.includes("rel") || sfb.includes("cart")) data.format = "Relié / Collector";
      else if (sfb.includes("poche")) data.format = "Poche";
      else if (sfb.includes("br")) data.format = "Broché";
      const sfd = getSub(b, "d");
      const pm = sfd.match(/(\d+(?:[.,]\d{1,2})?)/);
      if (pm) {
        const pv = parseFloat(pm[1].replace(",", "."));
        if (pv >= 1 && pv <= 300) data.price = Math.round(pv * 100) / 100;
      }
    }

    for (const b of getFieldBlocks("073")) {
      const sfa = getSub(b, "a").replace(/\D/g, "");
      if (sfa.length === 13) data.isbn = sfa;
    }

    let origLang = "";
    for (const b of getFieldBlocks("101")) {
      const sfc = getSub(b, "c").toLowerCase();
      if (sfc) origLang = sfc;
    }

    for (const b of getFieldBlocks("200")) {
      const sfa = getSub(b, "a");
      if (sfa) data.title = sfa;
      const sfh = getSub(b, "h");
      if (sfh && !data.series_volume) {
        const vm = sfh.match(/(\d+(?:[.,]\d+)?)/);
        if (vm) data.series_volume = parseFloat(vm[1].replace(",", "."));
      }
      const sfe = getSub(b, "e");
      if (sfe) {
        const { seriesName, seriesVolume } = extractSeriesInfo(sfe);
        if (seriesName) {
          data.series_name = seriesName;
          data.series_volume = seriesVolume;
        }
      }
      const sff = getSub(b, "f");
      if (sff && !data.author) data.author = sff;
    }

    for (const tag of ["214", "210"]) {
      for (const b of getFieldBlocks(tag)) {
        const sfc = getSub(b, "c").replace(/^[\[\]\s:]+|[\[\]\s:]+$/g, "");
        if (sfc && !sfc.toLowerCase().includes("impr.") && !data.publisher) {
          data.publisher = sfc;
        }
        const sfd = getSub(b, "d");
        const ym = sfd.match(/\b(19\d\d|20\d\d)\b/);
        if (ym && !data.publication_year) data.publication_year = Number(ym[1]);
      }
    }

    for (const b of getFieldBlocks("215")) {
      const sfa = getSub(b, "a");
      const pm = sfa.match(/(\d+)\s*p\b/i) || sfa.match(/(\d{2,4})/);
      if (pm) data.page_count = Number(pm[1]);
    }

    const bnfSummaries = [];
    for (const b of getFieldBlocks("330")) {
      const sfa = getSub(b, "a");
      if (sfa) bnfSummaries.push(sfa);
    }
    if (bnfSummaries.length) data.summary = bnfSummaries.join(" ");

    const bnfSubjects = [];
    for (const tag of ["606", "608", "610"]) {
      for (const b of getFieldBlocks(tag)) {
        const sfa = getSub(b, "a");
        if (sfa) bnfSubjects.push(sfa);
      }
    }
    if (bnfSubjects.length) data.bnf_subjects = bnfSubjects.join(" ");

    for (const b of getFieldBlocks("454")) {
      const sft = getSub(b, "t").trim();
      if (sft && !data.original_title) data.original_title = sft;
    }

    for (const tag of ["461", "410", "225"]) {
      for (const b of getFieldBlocks(tag)) {
        const sft = getSub(b, "t") || getSub(b, "a");
        const sfv = getSub(b, "v");
        if (sft && !data.collection) data.collection = sft;
        if (sft && /poche|folio|pocket|j'ai lu|livre de poche|10-18|points/i.test(sft)) {
          data.format = "Poche";
        } else if (sft && sfv && !data.series_name) {
          const vm = sfv.match(/(\d+(?:[.,]\d+)?)/);
          if (vm) {
            data.series_name = sft;
            data.series_volume = parseFloat(vm[1].replace(",", "."));
          }
        }
      }
    }

    for (const b of getFieldBlocks("700")) {
      const sfa = getSub(b, "a");
      const sfb = getSub(b, "b");
      if (sfa) data.author = `${sfb} ${sfa}`.trim();
      const sf3 = getSub(b, "3");
      if (sf3) {
        const country = await fetchBnfAuthorCountry(sf3);
        if (country) data.author_country = country;
      }
    }

    if (!data.author_country && origLang) {
      const langMap = {
        eng: "Royaume-Uni", jpn: "Japon", ger: "Allemagne", deu: "Allemagne",
        spa: "Espagne", ita: "Italie", pol: "Pologne", rus: "Russie", swe: "Suède"
      };
      if (langMap[origLang]) data.author_country = langMap[origLang];
    }

    const f326 = getFieldBlocks("326").map((b) => getSub(b, "a")).filter(Boolean).join(" ");
    const f110 = getFieldBlocks("110").map((b) => getSub(b, "a")).filter(Boolean)[0] || "";
    const detectedFreq = parseBnfPeriodicity(f326, f110, data.title || "");
    if (detectedFreq) data.magazine_frequency = detectedFreq;

    if (arkId) {
      for (const b of getFieldBlocks("856")) {
        const sfb = getSub(b, "b").toLowerCase();
        if (sfb.includes("couverture")) {
          data.cover_url = `https://catalogue.bnf.fr/couverture?appName=NE&idArk=${arkId}&couverture=1`;
          break;
        }
      }
    }
  } catch (e) {
    console.warn("BnF error:", e);
  }
  return data;
}

async function fetchFromOpenLibrary(isbnOrQuery) {
  const data = {};
  const cleanQ = String(isbnOrQuery || "").replace(/-/g, "").trim();
  const isIsbn = /^\d{10}(\d{3})?$/.test(cleanQ);
  try {
    if (isIsbn) {
      const resp = await fetch(`https://openlibrary.org/isbn/${cleanQ}.json`, { headers: DEFAULT_HEADERS });
      if (resp.ok) {
        const item = await resp.json();
        if (item.title) data.title = item.title;
        if (item.number_of_pages) data.page_count = Number(item.number_of_pages);
        if (item.publish_date) {
          const ym = String(item.publish_date).match(/\b(19\d\d|20\d\d)\b/);
          if (ym) data.publication_year = Number(ym[1]);
        }
        if (Array.isArray(item.publishers) && item.publishers[0]) data.publisher = item.publishers[0];
        if (Array.isArray(item.covers) && item.covers[0]) {
          data.cover_url = `https://covers.openlibrary.org/b/id/${item.covers[0]}-L.jpg`;
        }
      }
    }
  } catch {}
  return data;
}

async function fetchOpenLibrarySubjects(title, author = "") {
  const q = `${cleanTitleFromSeries(title || "")} ${author || ""}`.trim();
  if (!q) return "";
  try {
    const resp = await fetch(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=2&fields=title,author_name,subject`,
      { headers: DEFAULT_HEADERS }
    );
    if (!resp.ok) return "";
    const json = await resp.json();
    const docs = (json && json.docs) || [];
    const subjects = [];
    for (const d of docs) {
      if (Array.isArray(d.subject)) subjects.push(...d.subject.slice(0, 15));
    }
    return subjects.join(" ");
  } catch {
    return "";
  }
}

/**
 * Interroge Apple Books FR (`country=fr&entity=ebook`) pour récupérer la 4e de couverture complète,
 * les genres éditeur francophones (ex: `['Fantasy', 'SF et fantasy']`) et la couverture HD.
 */
async function fetchFromAppleBooksFr(queryStr, expectedAuthor = "", expectedTitle = "") {
  const q = String(queryStr || "").trim();
  if (!q) return {};
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=fr&entity=ebook&limit=8`;
    const resp = await fetch(url, { headers: DEFAULT_HEADERS });
    if (!resp.ok) return {};
    const json = await resp.json();
    const items = Array.isArray(json && json.results) ? json.results : [];
    if (items.length === 0) return {};

    const authTok = authorLastNameToken(expectedAuthor);
    const normExpT = normStr(cleanTitleFromSeries(expectedTitle || ""));

    const matching = items.filter((it) => {
      const rawTrack = String(it.trackName || "").trim();
      if (/^(?:résumé|resume|fiche de lecture|analyse complète|summary of|study guide)\b/i.test(rawTrack)) return false;
      const itAuth = normStr(it.artistName || "");
      const itTitle = normStr(cleanTitleFromSeries(rawTrack));
      if (authTok && itAuth && !itAuth.includes(authTok)) return false;
      if (normExpT && normExpT.length >= 4 && itTitle && !itTitle.includes(normExpT) && !normExpT.includes(itTitle)) {
        return false;
      }
      return true;
    });
    const best =
      matching.find((it) => isFrenchSummary(formatCleanSummary(it.description || ""))) ||
      matching[0] ||
      (!authTok && !normExpT ? items.find((it) => isFrenchSummary(formatCleanSummary(it.description || ""))) || items[0] : null);
    if (!best) return {};

    const genres = Array.isArray(best.genres)
      ? best.genres.map((g) => String(g || "").trim()).filter((g) => g && !/^(?:livres?|books?)$/i.test(g))
      : [];
    const summary = formatCleanSummary(best.description || "");
    const rawArt = String(best.artworkUrl100 || "");
    const cover_url = rawArt ? rawArt.replace(/100x100bb/i, "600x600bb") : "";
    const ym = String(best.releaseDate || "").match(/^(\d{4})/);
    const avg = Number(best.averageUserRating || 0);
    const cnt = Number(best.userRatingCount || 0);

    return {
      title: cleanTitleFromSeries(best.trackName || "") || "",
      author: unescapeHtml(best.artistName || ""),
      genres,
      summary,
      cover_url,
      publication_year: ym ? Number(ym[1]) : null,
      popularity_score: avg > 0 && cnt >= 3 ? Math.round(avg * 100) / 100 : null
    };
  } catch {
    return {};
  }
}

function pickRichestSummary(candidates = []) {
  const french = pickFrenchSummary(candidates);
  if (french && french.length >= 60) return french;
  const cleaned = candidates
    .map((s) => formatCleanSummary(s))
    .filter((s) => s.length > 0);
  if (cleaned.length === 0) return "";
  return french || cleaned.sort((a, b) => b.length - a.length)[0];
}

async function fetchFromGoogleBooks(isbnOrQuery, apiKey = "", maxResults = 6) {
  const data = {};
  const results = [];
  // "ok" | "quota" (quota dépassé, typique sans clé API) | "error" (+ `detail` : motif renvoyé par Google)
  let status = "ok";
  let detail = "";
  const cleanQ = String(isbnOrQuery || "").replace(/-/g, "").trim();
  const isIsbn = /^\d{10}(\d{3})?$/.test(cleanQ);
  const qParam = isIsbn ? `isbn:${cleanQ}` : isbnOrQuery;
  const keySuffix = apiKey ? `&key=${encodeURIComponent(apiKey)}` : "";
  try {
    const readJson = async (r) => {
      let body = null;
      try { body = await r.json(); } catch {}
      if (!r.ok || (body && body.error)) {
        const err = (body && body.error) || {};
        const msg = String(err.message || "");
        status = r.status === 429 || /quota/i.test(msg) ? "quota" : "error";
        detail = String((err.errors && err.errors[0] && err.errors[0].reason) || err.status || r.status || "").slice(0, 60);
        return null;
      }
      return body;
    };
    let resp = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(qParam)}&maxResults=${maxResults}${keySuffix}`);
    let json = await readJson(resp);
    let items = (json && json.items) || [];
    if (items.length === 0 && isIsbn && status === "ok") {
      resp = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(cleanQ)}&maxResults=4${keySuffix}`);
      json = await readJson(resp);
      items = (json && json.items) || [];
    }

    for (const it of items) {
      const vol = it.volumeInfo || {};
      const ids = vol.industryIdentifiers || [];
      const isbnObj = ids.find((i) => i.type === "ISBN_13") || ids.find((i) => i.type === "ISBN_10") || {};
      let cover = (vol.imageLinks && (vol.imageLinks.thumbnail || vol.imageLinks.smallThumbnail)) || "";
      if (cover) {
        cover = cover.replace("http://", "https://").replace(/&edge=curl/g, "");
      }
      const { seriesName, seriesVolume } = extractSeriesInfo(vol.subtitle || vol.title || "");
      const cleanT = cleanTitleFromSeries(vol.title || "");
      const ym = String(vol.publishedDate || "").match(/\b(19\d\d|20\d\d)\b/);
      results.push({
        isbn: isbnObj.identifier || (isIsbn ? cleanQ : ""),
        title: cleanT || vol.title || "",
        author: (vol.authors || []).join(", "),
        publisher: vol.publisher || "",
        publication_year: ym ? Number(ym[1]) : null,
        page_count: vol.pageCount ? Number(vol.pageCount) : null,
        series_name: seriesName || "",
        series_volume: seriesVolume,
        cover_url: cover,
        popularity_score: vol.averageRating ? Number(vol.averageRating) : null,
        description: vol.description || "",
        categories: Array.isArray(vol.categories) ? vol.categories.join(" ") : ""
      });
    }

    if (results[0]) Object.assign(data, results[0]);
  } catch {
    status = "error";
    detail = detail || "network";
  }
  return { data, results, status, detail };
}

function parseBookLinkUrl(rawInput) {
  const s = String(rawInput || "").trim();
  const looksLikeUrl = /^https?:\/\//i.test(s) || /\b(?:amazon|audible|kobo|fnac|goodreads)\.[a-z]{2,}\//i.test(s);
  if (!looksLikeUrl) return { query: s, detectedFormat: null, isUrl: false };

  let urlObj = null;
  try {
    urlObj = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return { query: s, detectedFormat: null, isUrl: false };
  }

  const host = urlObj.hostname.toLowerCase();
  const pathRaw = decodeURIComponent(urlObj.pathname || "");
  const fullLower = `${host}${pathRaw}${urlObj.search || ""}`.toLowerCase();

  let detectedFormat = null;
  if (host.includes("audible.") || /\/(?:livre-audio|audiobook|audio-book)\b/i.test(fullLower) || fullLower.includes("livre-audio")) {
    detectedFormat = "Livre Audio";
  } else if (host.includes("kobo.") || /\b(?:kindle|ebook|e-book|livre-numerique)\b/i.test(fullLower)) {
    detectedFormat = "Numérique (E-book)";
  }

  const mIsbn13 = fullLower.match(/(97[89]\d{10})/);
  if (mIsbn13) return { query: mIsbn13[1], detectedFormat, isUrl: true };

  const mAmzId = pathRaw.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})\b/i);
  if (mAmzId && /^\d{9}[\dX]$/i.test(mAmzId[1])) {
    return { query: mAmzId[1].toUpperCase(), detectedFormat, isUrl: true };
  }

  let slug = "";
  if (host.includes("audible.")) {
    const m = pathRaw.match(/\/pd\/([^/]+)/i);
    if (m) slug = m[1];
  } else if (host.includes("amazon.")) {
    const m = pathRaw.match(/^\/([^/]+)\/(?:dp|gp\/product)\//i);
    if (m && m[1] !== "dp" && m[1] !== "gp") slug = m[1];
  } else if (host.includes("kobo.")) {
    const m = pathRaw.match(/\/(?:ebook|audiobook)\/([^/]+)/i);
    if (m) slug = m[1];
  } else if (host.includes("fnac.")) {
    const m = pathRaw.match(/\/a\d+\/([^/]+)/i);
    if (m) slug = m[1];
  } else if (host.includes("goodreads.")) {
    const m = pathRaw.match(/\/book\/show\/\d+[.-]([^/?]+)/i);
    if (m) slug = m[1];
  }

  if (!slug) {
    const segs = pathRaw.split("/").filter((p) => p.length > 4 && !/^(dp|gp|pd|book|show|ebook|audiobook|product|fr|en|us|uk)$/i.test(p));
    slug = segs.sort((a, b) => b.length - a.length)[0] || "";
  }

  const cleanedQuery = slug
    .replace(/[-_]+/g, " ")
    .replace(/\b(?:livre audio|audiobook|unabridged|ebook|e book|format kindle|kindle edition|french edition|edition francaise|broche|poche|relie)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  return { query: cleanedQuery || s, detectedFormat, isUrl: true };
}


// Revues françaises courantes : proposées en premier, car la BnF renvoie surtout des titres rares ou anciens.
const POPULAR_MAGAZINES = [
  "Science & Vie", "Science & Vie Junior", "Sciences et Avenir", "Sciences Humaines", "La Recherche", "Pour la Science",
  "Epsiloon", "Ça m'intéresse", "Géo", "National Geographic France", "Courrier international", "L'Obs", "Le Point",
  "L'Express", "Marianne", "Charlie Hebdo", "Le Canard enchaîné", "Télérama", "Les Inrockuptibles", "Society",
  "Philosophie Magazine", "Lire", "Le Magazine Littéraire", "Fluide Glacial", "Bifrost", "Métal Hurlant", "Canard PC",
  "Casus Belli", "Mad Movies", "Positif", "Les Cahiers du cinéma", "Première", "L'Histoire", "Historia",
  "Le Monde diplomatique", "Alternatives économiques", "Vie des Arts", "Rock & Folk", "Jeux vidéo magazine", "Okapi"
];

function matchPopularMagazines(queryStr) {
  const tokens = normStr(queryStr).split(" ").filter((t) => t.length >= 2 && !["et", "le", "la", "les", "de", "du", "des"].includes(t));
  if (tokens.length === 0) return [];
  return POPULAR_MAGAZINES
    .map((title) => ({ title, key: normStr(title) }))
    .filter((m) => tokens.every((t) => m.key.includes(t)))
    .sort((a, b) => {
      const sa = a.key.startsWith(tokens[0]) ? 0 : 1;
      const sb = b.key.startsWith(tokens[0]) ? 0 : 1;
      return sa - sb || a.key.length - b.key.length;
    })
    .map(({ title }) => ({
      title,
      author: "Rédaction / Collectif",
      publisher: "",
      isbn: "",
      cover_url: "",
      format: "Magazine / Revue",
      detected_format: "Magazine / Revue",
      magazine_frequency: detectKnownMagazineFrequency(title),
      genres: ["Presse & Magazines"],
      series_name: title,
      series_volume: null,
      page_count: 100,
      popularity_score: null,
      is_fr: true
    }));
}

async function fetchBnfMagazineSuggestions(queryStr) {
  const q = String(queryStr || "").trim();
  if (q.length < 2) return [];
  try {
    const url = `https://catalogue.bnf.fr/api/SRU?operation=searchRetrieve&version=1.2&query=bib.title+all+"${encodeURIComponent(q)}"+and+bib.recordtype+all+"per"&recordSchema=unimarcXchange&maximumRecords=40`;
    const resp = await fetch(url, { headers: DEFAULT_HEADERS });
    if (!resp.ok) return [];
    const xml = await resp.text();
    const records = [...xml.matchAll(/<mxc:record[^>]*id="([^"]*)"[^>]*>([\s\S]*?)<\/mxc:record>/gi)];
    const out = [];
    const seen = new Set();
    const normQ = normStr(q);
    for (const rec of records) {
      const arkId = rec[1] || "";
      const body = rec[2] || "";
      const getField = (tag, code) => {
        const re = new RegExp(`<mxc:datafield[^>]*tag="${tag}"[^>]*>[\\s\\S]*?<mxc:subfield[^>]*code="${code}"[^>]*>([\\s\\S]*?)<\\/mxc:subfield>`, "i");
        const m = body.match(re);
        return m ? unescapeHtml(m[1]).trim() : "";
      };
      const rawTitle = getField("200", "a");
      if (!rawTitle || rawTitle.startsWith("[")) continue;
      const title = rawTitle.replace(/\s+/g, " ").trim();
      const key = normStr(title);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const issn = getField("011", "a").replace(/\s+/g, "");
      const publisher = getField("214", "c") || getField("210", "c") || "";
      const magFreq = detectKnownMagazineFrequency(title) || parseBnfPeriodicity(getField("326", "a"), getField("110", "a"), rawTitle);
      const cover = arkId && body.toLowerCase().includes("couverture")
        ? `https://catalogue.bnf.fr/couverture?appName=NE&idArk=${arkId}&couverture=1`
        : "";
      const exactBonus = key === normQ ? 10 : (key.startsWith(normQ) ? 5 : 0);
      out.push({
        title,
        author: publisher || "Rédaction / Collectif",
        publisher,
        isbn: issn,
        cover_url: cover,
        format: "Magazine / Revue",
        detected_format: "Magazine / Revue",
        magazine_frequency: magFreq,
        genres: ["Presse & Magazines"],
        series_name: title,
        series_volume: null,
        page_count: 100,
        popularity_score: null,
        is_fr: true,
        _rank: exactBonus + (issn ? 2 : 0) + (cover ? 1 : 0)
      });
    }
    return out
      .sort((a, b) => b._rank - a._rank)
      .slice(0, 8)
      .map(({ _rank, ...clean }) => clean);
  } catch {
    return [];
  }
}

/** Revues populaires d'abord, puis résultats BnF (sans doublons), 8 maximum. */
async function suggestMagazines(queryStr) {
  const popular = matchPopularMagazines(queryStr);
  const bnf = await fetchBnfMagazineSuggestions(queryStr);
  const seen = new Set(popular.map((m) => normStr(m.title)));
  const merged = [...popular];
  for (const item of bnf) {
    const k = normStr(item.title);
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(item);
  }
  return merged.slice(0, 8);
}

async function bnfBookSearch(words) {
  const q = words.join(" ");
  const url = `https://catalogue.bnf.fr/api/SRU?operation=searchRetrieve&version=1.2&query=bib.title+all+"${encodeURIComponent(q)}"+and+bib.recordtype+all+"mon"&recordSchema=unimarcXchange&maximumRecords=20`;
  const resp = await Promise.race([
    fetch(url, { headers: DEFAULT_HEADERS }),
    new Promise((resolve) => setTimeout(() => resolve(null), 4500))
  ]);
  if (!resp || !resp.ok) return [];
  const xml = await resp.text();
  const records = [...xml.matchAll(/<mxc:record[^>]*id="([^"]*)"[^>]*>([\s\S]*?)<\/mxc:record>/gi)];
  const groups = new Map();
  for (const rec of records) {
    const arkId = rec[1] || "";
    const body = rec[2] || "";
    const field = (tag, code) => {
      const re = new RegExp(`<mxc:datafield[^>]*tag="${tag}"[^>]*>[\\s\\S]*?<mxc:subfield[^>]*code="${code}"[^>]*>([\\s\\S]*?)<\\/mxc:subfield>`, "i");
      const m = body.match(re);
      return m ? unescapeHtml(m[1]).trim() : "";
    };
    const title = field("200", "a").replace(/\s+/g, " ");
    if (!title || title.startsWith("[")) continue;
    const author = `${field("700", "b")} ${field("700", "a")}`.trim() || field("200", "f");
    const volRaw = field("200", "h");
    const vm = volRaw.match(/^\s*(\d+(?:[.,]\d+)?)\s*$/);
    const volume = vm ? parseFloat(vm[1].replace(",", ".")) : null;
    const isbn = field("010", "a").replace(/\D/g, "");
    const publisher = (field("214", "c") || field("210", "c") || "").replace(/^[\[\]\s:]+|[\[\]\s:]+$/g, "");
    const key = `${normStr(title)}|${authorLastNameToken(author)}`;
    const cur = groups.get(key);
    const item = {
      title,
      author,
      cover_url: arkId && body.toLowerCase().includes("couverture") ? `https://catalogue.bnf.fr/couverture?appName=NE&idArk=${arkId}&couverture=1` : "",
      isbn: isbn.length === 13 ? isbn : "",
      publisher,
      popularity_score: null,
      page_count: null,
      series_name: volume != null ? title : "",
      series_volume: volume,
      is_fr: true
    };
    const vol = volume == null ? Infinity : volume;
    if (!cur || vol < cur._vol) groups.set(key, { ...item, _vol: vol });
  }
  return [...groups.values()].map(({ _vol, ...clean }) => clean);
}

/**
 * Suggestions de livres via le catalogue de la BnF (titre) : une entrée par série / œuvre, tome 1 en tête.
 * Tolérant : si la saisie contient en plus un début de nom d'auteur (« le bateau de thésée tosh »),
 * on réessaie sans le ou les derniers mots.
 */
async function fetchBnfBookSuggestions(queryStr) {
  const words = String(queryStr || "").replace(/\b(?:tome|t\.?|vol\.?|volume)\s*\d+\b/gi, " ").replace(/["+]/g, " ").split(/\s+/).filter(Boolean);
  if (words.join(" ").length < 3) return [];
  const variants = [words];
  if (words.length >= 3) variants.push(words.slice(0, -1));
  if (words.length >= 4) variants.push(words.slice(0, -2));
  try {
    const lists = await Promise.all(variants.map((w) => bnfBookSearch(w).catch(() => [])));
    const first = lists.find((l) => l.length > 0) || [];
    return first.slice(0, 4);
  } catch {
    return [];
  }
}

/** Couverture Open Library par ISBN (l'image peut ne pas exister : l'affichage retombe alors sur la tuile colorée). */
function openLibraryCoverUrl(isbn, size = "M") {
  const clean = String(isbn || "").replace(/\D/g, "");
  return clean.length === 13 ? `https://covers.openlibrary.org/b/isbn/${clean}-${size}.jpg?default=false` : "";
}

export async function fetchQuickAutocomplete(queryStr, formatHint = "", googleBooksApiKey = "") {
  const q = String(queryStr || "").trim();
  if (q.length < 2 || /^https?:\/\//i.test(q)) return [];
  if (formatHint === "Magazine / Revue") {
    return await suggestMagazines(q);
  }
  try {
    const gbPromise = fetchFromGoogleBooks(q, googleBooksApiKey, 10).then((r) => r.results).catch(() => []);
    const applePromise = fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=fr&entity=ebook&limit=5`, { headers: DEFAULT_HEADERS })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && Array.isArray(j.results) ? j.results : []))
      .catch(() => []);

    const bnfPromise = fetchBnfBookSuggestions(q);
    const [gbItems, appleItems, bnfItems] = await Promise.all([gbPromise, applePromise, bnfPromise]);
    const mappedGb = gbItems.slice(0, 8).map((it) => ({
      title: it.title,
      author: it.author,
      cover_url: it.cover_url,
      isbn: it.isbn || "",
      popularity_score: it.popularity_score,
      page_count: it.page_count,
      series_name: it.series_name || "",
      series_volume: it.series_volume,
      is_fr: looksFrenchTitle(it.title)
    })).filter((x) => x.title);

    const seenKeys = new Set(mappedGb.map((x) => `${normStr(x.title)}|${authorLastNameToken(x.author)}`));
    const mappedApple = [];
    for (const it of appleItems) {
      const rawT = unescapeHtml(it.trackName || "");
      const bareT = cleanTitleFromSeries(rawT) || rawT;
      const auth = unescapeHtml(it.artistName || "");
      if (!bareT) continue;
      const key = `${normStr(bareT)}|${authorLastNameToken(auth)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const { seriesName, seriesVolume } = extractSeriesInfo(rawT);
      const rawArt = String(it.artworkUrl100 || "");
      const avg = Number(it.averageUserRating || 0);
      const cnt = Number(it.userRatingCount || 0);
      mappedApple.push({
        title: bareT,
        author: auth,
        cover_url: rawArt ? rawArt.replace(/100x100bb/i, "600x600bb") : "",
        isbn: "",
        popularity_score: avg > 0 && cnt >= 3 ? Math.round(avg * 100) / 100 : null,
        page_count: null,
        series_name: seriesName || "",
        series_volume: seriesVolume,
        is_fr: true
      });
    }

    const qTokens = normStr(q).split(" ").filter((t) => t.length >= 3 && t !== "tome");
    const mappedBnf = bnfItems.filter((it) => {
      const k = `${normStr(it.title)}|${authorLastNameToken(it.author)}`;
      if (seenKeys.has(k)) return false;
      seenKeys.add(k);
      return true;
    }).map((it) => ({ ...it, cover_url: it.cover_url || openLibraryCoverUrl(it.isbn) }));
    // Une fiche BnF qui contient tous les mots tapés (titre ou auteur) passe en tête : catalogue fiable, auteur renseigné
    const bnfHay = (it) => normStr(`${it.title} ${it.author}`);
    const bnfStrong = mappedBnf.filter((it) => qTokens.length > 0 && qTokens.every((t) => bnfHay(it).includes(t)));
    const bnfOthers = mappedBnf.filter((it) => !bnfStrong.includes(it));
    let combined = [
      ...bnfStrong,
      ...mappedGb.filter((x) => x.is_fr),
      ...mappedApple,
      ...bnfOthers,
      ...mappedGb.filter((x) => !x.is_fr)
    ];
    // Une fiche sans auteur est écartée si le même titre existe avec un auteur
    const hasAuthor = (x) => x.author && !/^auteur inconnu$/i.test(String(x.author).trim());
    const authored = new Set(combined.filter(hasAuthor).map((x) => normStr(x.title)));
    combined = combined.filter((x) => hasAuthor(x) || !authored.has(normStr(x.title)));
    return combined.slice(0, 8);
  } catch {
    return [];
  }
}

export async function enrichBookMetadata(isbnOrQuery, googleBooksApiKey = "", aiBinding = null, appleHint = null) {
  const parsedLink = parseBookLinkUrl(isbnOrQuery);
  const cleanInput = parsedLink.query;
  const digitsOnly = cleanInput.replace(/[^0-9Xx]/g, "").toUpperCase();
  const detectedIssn = ean977ToIssn(cleanInput);
  const kiosque378 = parseKiosque378(cleanInput);
  const isMagazineCode = Boolean(detectedIssn || kiosque378);
  const isIsbn = !isMagazineCode && (digitsOnly.length === 10 || digitsOnly.length === 13) &&
    (digitsOnly.startsWith("978") || digitsOnly.startsWith("979") || digitsOnly.length === 10);
  const isbn = isIsbn ? digitsOnly : (isMagazineCode ? digitsOnly : "");

  const result = {
    isbn,
    title: "",
    series_name: "",
    series_volume: null,
    author: "",
    author_country: "",
    publisher: "",
    publication_year: new Date().getFullYear(),
    page_count: isMagazineCode ? 100 : 300,
    chapter_count: null,
    price: kiosque378 ? kiosque378.price : null,
    format: isMagazineCode ? "Magazine / Revue" : (parsedLink.detectedFormat || "Broché"),
    detected_format: isMagazineCode ? "Magazine / Revue" : (parsedLink.detectedFormat || null),
    genres: [],
    tags: [],
    fantasy_subgenres: [],
    popularity_score: null,
    cover_url: "",
    summary: ""
  };

  if (kiosque378) {
    result.title = "";
    result.author = "Rédaction / Collectif";
    result.genres = ["Presse & Magazines"];
    return { best: result, results: [result] };
  }

  if (detectedIssn) {
    const bnfMag = await fetchFromBnf(detectedIssn);
    for (const [k, v] of Object.entries(bnfMag)) {
      if (k === "original_title" || k === "bnf_subjects" || k === "summary" || k === "is_magazine") continue;
      if (v !== null && v !== undefined && v !== "") result[k] = v;
    }
    result.format = "Magazine / Revue";
    result.detected_format = "Magazine / Revue";
    result.genres = ["Presse & Magazines"];
    if (result.title && !result.series_name) result.series_name = result.title;
    if (!result.author) result.author = result.publisher || "Rédaction / Collectif";
    return { best: result, results: [result] };
  }

  const warnings = [];
  const [bnfData, olData, gbRes, appleInitial] = await Promise.all([
    fetchFromBnf(isbn || cleanInput),
    fetchFromOpenLibrary(isbn || cleanInput),
    fetchFromGoogleBooks(isbn || cleanInput, googleBooksApiKey),
    !isIsbn ? fetchFromAppleBooksFr(cleanInput) : Promise.resolve({})
  ]);

  if (gbRes.status === "quota") warnings.push(googleBooksApiKey ? "google_books_quota" : "google_books_no_key");
  else if (gbRes.status === "error") warnings.push(`google_books_error:${gbRes.detail || ""}`);

  for (const [k, v] of Object.entries(bnfData)) {
    if (k === "original_title" || k === "bnf_subjects" || k === "summary" || k === "collection" || k === "is_magazine") continue;
    if (v !== null && v !== undefined && v !== "") result[k] = v;
  }

  let appleData = appleInitial || {};
  if (appleHint && typeof appleHint === "object") {
    appleData = {
      ...appleData,
      genres: (Array.isArray(appleHint.genres) && appleHint.genres.length > 0) ? appleHint.genres : (appleData.genres || []),
      summary: appleHint.summary ? formatCleanSummary(appleHint.summary) : (appleData.summary || ""),
      cover_url: appleHint.cover_url || appleData.cover_url || ""
    };
  }
  const knownTitle = result.title || (gbRes.data && gbRes.data.title) || olData.title || appleData.title || "";
  const knownAuthor = result.author || (gbRes.data && gbRes.data.author) || appleData.author || "";
  const origTitle = bnfData.original_title || "";
  let olSubjects = "";
  let gbFallbackCategories = "";
  let gbFallbackDesc = "";

  if (knownTitle) {
    const cleanT = cleanTitleFromSeries(knownTitle);
    const qTitleAuth = `${cleanT} ${knownAuthor}`.trim();
    const needAppleFallback = !appleData.summary || appleData.summary.length < 120;
    const currentGbCats = String((gbRes.data && gbRes.data.categories) || "").trim();
    const needGbTitleFallback = !currentGbCats || /^fiction$/i.test(currentGbCats);
    const gbQueryStr = origTitle
      ? `intitle:${cleanTitleFromSeries(origTitle)} ${authorLastNameToken(knownAuthor)}`
      : `intitle:${cleanT} ${authorLastNameToken(knownAuthor)}`;

    const [subjectsFr, subjectsOrig, gbTitleRes, appleByTitle] = await Promise.all([
      fetchOpenLibrarySubjects(cleanT, knownAuthor),
      origTitle ? fetchOpenLibrarySubjects(origTitle, knownAuthor) : Promise.resolve(""),
      needGbTitleFallback ? fetchFromGoogleBooks(gbQueryStr.trim(), googleBooksApiKey) : Promise.resolve(null),
      needAppleFallback && qTitleAuth ? fetchFromAppleBooksFr(qTitleAuth, knownAuthor, cleanT) : Promise.resolve(null)
    ]);

    if (appleByTitle && (appleByTitle.summary || appleByTitle.cover_url || (appleByTitle.genres && appleByTitle.genres.length))) {
      appleData = appleByTitle;
    }

    olSubjects = `${subjectsFr || ""} ${subjectsOrig || ""}`.trim();
    if (gbTitleRes && gbTitleRes.results) {
      gbFallbackCategories = gbTitleRes.results.map((r) => r.categories || "").filter(Boolean).join(" ");
      gbFallbackDesc = (gbTitleRes.data && gbTitleRes.data.description) || "";
    }
  }

  for (const src of [olData, gbRes.data || {}, appleData]) {
    for (const k of ["title", "author", "publisher", "publication_year", "page_count", "cover_url", "isbn", "popularity_score"]) {
      if (src[k] && (!result[k] || (k === "page_count" && result.page_count === 300 && !bnfData.page_count))) {
        result[k] = src[k];
      }
    }
    if (src.series_name && !result.series_name) {
      result.series_name = src.series_name;
      result.series_volume = src.series_volume;
    }
  }

  if (!result.series_name && result.title) {
    const { seriesName, seriesVolume } = extractSeriesInfo(result.title);
    if (seriesName) {
      result.series_name = seriesName;
      result.series_volume = seriesVolume;
      result.title = cleanTitleFromSeries(result.title);
    }
  } else if (result.title) {
    result.title = cleanTitleFromSeries(result.title) || result.title;
  }

  const appleGenres = Array.isArray(appleData.genres) ? appleData.genres : [];
  const structuredLabels = [
    ...appleGenres,
    ...(bnfData.bnf_subjects ? bnfData.bnf_subjects.split(/\s{2,}|;|,/) : []),
    ...((gbRes.data && gbRes.data.categories) ? [gbRes.data.categories] : []),
    ...(gbFallbackCategories ? [gbFallbackCategories] : []),
    ...(olSubjects ? olSubjects.split(/\s{2,}|;|,/) : [])
  ].filter(Boolean);

  const officialGenres = mapOfficialShelvesToGenres(structuredLabels);
  const allCategoriesText = `${appleGenres.join(" ")} ${bnfData.bnf_subjects || ""} ${olSubjects} ${(gbRes.data && gbRes.data.categories) || ""} ${gbFallbackCategories}`;
  const structuredText = `${result.title} ${origTitle} ${result.series_name} ${bnfData.collection || ""} ${allCategoriesText}`;
  const strictTagsText = `${result.title} ${origTitle} ${appleGenres.join(" ")}`;
  const summaryCandidates = [
    appleData.summary,
    bnfData.summary,
    gbRes.data && gbRes.data.description,
    gbFallbackDesc
  ];
  // Le résumé sert uniquement à la classification : il n'est ni renvoyé ni stocké (affiché à la demande).
  const combinedSummary = pickRichestSummary(summaryCandidates);
  const textBlob = `${structuredText} ${combinedSummary}`;

  const { genres: kwGenres, tags } = inferGenresAndTags(textBlob, result.publisher, strictTagsText);
  if (!result.tags || result.tags.length === 0) result.tags = tags;

  const rawSubgenres = inferFantasySubgenres(
    `${textBlob} ${result.tags.join(" ")}`,
    result.publisher,
    `${result.title} ${origTitle}`,
    result.author
  );

  let primaryGenre = "";
  if (officialGenres.length > 0) {
    primaryGenre = officialGenres[0];
  } else if (kwGenres.includes("Manga / BD & Graphique")) {
    primaryGenre = "Manga / BD & Graphique";
  } else if (kwGenres.includes("Non-Fiction & Essais") && kwGenres.length === 1) {
    primaryGenre = "Non-Fiction & Essais";
  } else if (kwGenres.length > 0) {
    primaryGenre = kwGenres[0];
  } else if (rawSubgenres.length > 0) {
    const parents = SUBGENRE_TO_GENRE[rawSubgenres[0]] || [];
    if (parents[0]) primaryGenre = parents[0];
  }

  result.genres = primaryGenre ? [primaryGenre] : [];
  result.fantasy_subgenres = primaryGenre
    ? rawSubgenres.filter((sg) => {
        const parents = SUBGENRE_TO_GENRE[sg] || [];
        return parents.length === 0 || parents.includes(primaryGenre);
      }).slice(0, 3)
    : rawSubgenres.slice(0, 3);

  const magCheckText = `${cleanInput} ${result.title || ""} ${result.publisher || ""} ${bnfData.bnf_subjects || ""}`;
  const looksLikeMagazine =
    Boolean(bnfData.is_magazine) ||
    /\b(?:magazine|revue|mensuel|bimensuel|trimestriel|hebdomadaire|hors[- ]série|hors[- ]serie|périodique|periodique)\b/i.test(magCheckText) ||
    /\b(?:fluide glacial|bifrost|métal hurlant|metal hurlant|science\s*&\s*vie|science et vie|epsiloon|canard pc|courrier international|society|les inrockuptibles|mad movies|casus belli|philosophie magazine|sciences humaines|lire magazine|geo\s+magazine|national geographic)\b/i.test(magCheckText);

  // Affinage intelligent via Cloudflare Workers AI (Llama 3.3 70B FP8 Fast) pour les livres
  if (!looksLikeMagazine && result.title) {
    const aiCls = await classifyBookWithWorkersAI(aiBinding, {
      title: result.title,
      author: result.author,
      series_name: result.series_name,
      publisher: result.publisher,
      collection: bnfData.collection || "",
      structuredLabels,
      summary: combinedSummary
    });
    if (aiCls && aiCls.ok) {
      if (aiCls.genre) result.genres = [aiCls.genre];
      if (aiCls.subgenres.length > 0) result.fantasy_subgenres = aiCls.subgenres;
      if (aiCls.tropes.length > 0 || aiCls.intentionalEmptyTropes) result.tags = aiCls.tropes;
      const rawNote = aiCls.tropes.length === 0 ? ` [raw: ${JSON.stringify(aiCls.rawTropes || []).slice(0, 90)}]` : "";
      result.ai_debug = `🤖 Classé par Llama 3.3 70B${rawNote}`;
    } else {
      result.ai_debug = `ℹ️ Plan B local (${(aiCls && aiCls.reason) || "inactif"})`;
    }
  }
  // Aucune couverture trouvée : dernier recours, la couverture Open Library par ISBN (vérifiée, pour ne pas enregistrer un lien mort)
  if (!result.cover_url && /^\d{13}$/.test(String(result.isbn || "").replace(/\D/g, ""))) {
    try {
      const olUrl = openLibraryCoverUrl(result.isbn, "L");
      const head = await Promise.race([
        fetch(olUrl, { method: "HEAD", headers: DEFAULT_HEADERS }),
        new Promise((resolve) => setTimeout(() => resolve(null), 3000))
      ]);
      if (head && head.ok) result.cover_url = olUrl;
    } catch { /* pas de couverture de secours */ }
  }
  result.taxonomy_v = TAXONOMY_VERSION;

  // Garde-fou Manga / BD / Comics : les éditeurs spécialisés & labels officiels priment sur un classement "Fantasy" / "Action"
  const graphicPubRe = /\b(?:kana|gl[ée]nat|ki-oon|pika\s*[ée]dition|pika|kaz[ée]|crunchyroll|kurokawa|tonkam|akata|soleil\s+manga|panini\s+(?:manga|comics)|urban\s+comics|hi\s*comics|bliss\s+comics|dupuis|dargaud|le\s+lombard|casterman|shueisha|kodansha|shogakukan|viz\s+media|mangetsu|noeve\s+grafx|meian|nobi\s+nobi|ototo|doki-doki|komikku|vegas\s+manga|v[ée]ga(?:-dupuis)?)\b/i;
  const graphicLabelRe = /\b(?:manga|sh[oō]nen|seinen|sh[oō]jo|josei|manhwa|webtoon|bande\s+dessin[ée]e|bandes\s+dessin[ée]es|comics|graphic\s+novel|roman\s+graphique)\b/i;
  const isClearGraphicWork =
    !looksLikeMagazine &&
    (graphicPubRe.test(`${result.publisher || ""} ${bnfData.collection || ""}`) ||
      graphicLabelRe.test(`${structuredLabels.join(" ")} ${bnfData.collection || ""}`));
  if (isClearGraphicWork) {
    result.genres = ["Manga / BD & Graphique"];
    const validGraphicSubs = new Set(GENRE_TAXONOMY["Manga / BD & Graphique"] || []);
    const keptSubs = (result.fantasy_subgenres || []).filter((sg) => validGraphicSubs.has(sg));
    if (keptSubs.length > 0) {
      result.fantasy_subgenres = keptSubs;
    } else {
      const probeG = `${structuredText} ${result.publisher || ""} ${combinedSummary}`.toLowerCase();
      if (/\b(?:sh[oō]nen|shueisha|weekly shonen|naruto|one piece|bleach|dragon ball|my hero academia|demon slayer|jujutsu|hunter x hunter|fullmetal|attaque des titans|attack on titan|chainsaw man|death note|fairy tail)\b/i.test(probeG)) {
        result.fantasy_subgenres = ["Manga (Shōnen)"];
      } else if (/\b(?:seinen|berserk|vinland|vagabond|monster|akira|tokyo ghoul|kingdom|20th century)\b/i.test(probeG)) {
        result.fantasy_subgenres = ["Manga (Seinen)"];
      } else if (/\b(?:sh[oō]jo|josei|nana|fruits basket|sailor moon)\b/i.test(probeG)) {
        result.fantasy_subgenres = ["Manga (Shōjo / Josei)"];
      } else if (/\b(?:comics|marvel|dc comics|urban comics|panini comics|batman|spider-man|walking dead|saga)\b/i.test(probeG)) {
        result.fantasy_subgenres = ["Comics"];
      } else if (/\b(?:dupuis|dargaud|lombard|casterman|franco-belge|bande dessin[ée]e)\b/i.test(probeG)) {
        result.fantasy_subgenres = ["Bande Dessinée Franco-Belge"];
      } else {
        result.fantasy_subgenres = [];
      }
    }
  }

  if (looksLikeMagazine && !parsedLink.detectedFormat) {
    result.format = "Magazine / Revue";
    result.detected_format = "Magazine / Revue";
    if (!result.genres || result.genres.length === 0 || (result.genres.length === 1 && result.genres[0] === "Littérature & Contemporain")) {
      result.genres = ["Presse & Magazines"];
    }
    const rawMagT = String(result.title || cleanInput || "").trim();
    const issueProbe = `${rawMagT} ${cleanInput || ""}`;
    const hsM = issueProbe.match(/\b(?:hors[- ]?s[ée]rie|hs)\s*(?:n[°o.]?\s*)?(\d+)\b/i);
    const numM =
      rawMagT.match(/(?:\bn[°o.]|\bnum[ée]ro|\bvol\.?|\btome|#)\s*(\d+)\b/i) ||
      rawMagT.match(/\s+(\d{1,4})(?:\s*[-:,].*)?$/) ||
      String(cleanInput || "").match(/(?:\bn[°o.]|\bnum[ée]ro|\bvol\.?|\btome|#)\s*(\d+)\b/i) ||
      String(cleanInput || "").match(/\s+(\d{1,4})(?:\s*[-:,].*)?$/);
    if (hsM) {
      result.detected_issue_number = `HS ${hsM[1]}`;
    } else if (numM) {
      result.detected_issue_number = numM[1];
    } else if (result.series_volume) {
      result.detected_issue_number = String(result.series_volume);
    }
    const baseMagTitle = rawMagT
      .replace(/^(?:magazine|revue|mensuel|bimensuel|trimestriel|hebdomadaire)\s+/i, "")
      .replace(/\s*[-:,–—]?\s*\b(?:hors[- ]?s[ée]rie|hs)\s*(?:n[°o.]?\s*)?\d+.*$/i, "")
      .replace(/\s*[-:,–—]?\s*(?:\bn[°o.]|\bnum[ée]ro|\bvol\.?|\btome|#)\s*\d+.*$/i, "")
      .replace(/\s+\d{1,4}(?:\s*[-:,–—].*)?$/, "")
      .replace(/\s*[-:,–—]\s*$/, "")
      .trim();
    if (baseMagTitle.length >= 3) {
      result.title = baseMagTitle;
      result.series_name = baseMagTitle;
      result.series_volume = null;
    }
    let resolvedFreq =
      detectKnownMagazineFrequency(baseMagTitle || magCheckText) ||
      bnfData.magazine_frequency ||
      parseBnfPeriodicity("", "", magCheckText);
    if (baseMagTitle.length >= 3) {
      try {
        const perHits = await fetchBnfMagazineSuggestions(baseMagTitle);
        const normBase = normStr(baseMagTitle);
        const canonical = perHits.find((h) => normStr(h.title) === normBase) || perHits[0];
        if (canonical && normStr(canonical.title).includes(normBase)) {
          result.title = canonical.title;
          result.series_name = canonical.title;
          if (canonical.isbn) result.isbn = canonical.isbn;
          if (canonical.publisher) result.publisher = canonical.publisher;
          if (canonical.author) result.author = canonical.author;
          if (!result.cover_url && canonical.cover_url) result.cover_url = canonical.cover_url;
          if (!resolvedFreq && canonical.magazine_frequency) resolvedFreq = canonical.magazine_frequency;
        }
      } catch {}
    }
    if (resolvedFreq) result.magazine_frequency = resolvedFreq;
  }

  if (!looksLikeMagazine && !parsedLink.detectedFormat && (result.genres || []).includes("Manga / BD & Graphique")) {
    const rawGraphicTitle = String(result.title || cleanInput || "").trim();
    const volProbe = `${rawGraphicTitle} ${cleanInput || ""}`;
    const hsM = volProbe.match(/\b(?:hors[- ]?s[ée]rie|hs|tome\s*0)\s*(?:n[°o.]?\s*)?(\d+)\b/i);
    const numM =
      rawGraphicTitle.match(/(?:\btome|\bvol(?:ume)?\.?|\bn[°o.]|#)\s*(\d+(?:[.,]\d+)?)\b/i) ||
      String(cleanInput || "").match(/(?:\btome|\bvol(?:ume)?\.?|\bn[°o.]|#)\s*(\d+(?:[.,]\d+)?)\b/i) ||
      rawGraphicTitle.match(/\s+(\d{1,3})(?:\s*[-:,–—].*)?$/);
    const detectedVol = hsM
      ? `HS ${hsM[1]}`
      : (result.series_volume !== null && result.series_volume !== undefined && Number(result.series_volume) > 0
        ? String(result.series_volume)
        : (numM ? numM[1].replace(",", ".") : ""));
    if (detectedVol) {
      result.format = "Série Manga / BD / Comics";
      result.detected_format = "Série Manga / BD / Comics";
      result.detected_issue_number = detectedVol;
      const baseGraphicTitle = (result.series_name && result.series_name.trim().length >= 2)
        ? result.series_name.trim()
        : rawGraphicTitle
            .replace(/\s*[-:,–—]?\s*\b(?:hors[- ]?s[ée]rie|hs)\s*(?:n[°o.]?\s*)?\d+.*$/i, "")
            .replace(/\s*[-:,–—]?\s*(?:\btome|\bvol(?:ume)?\.?|\bn[°o.]|#)\s*\d+(?:[.,]\d+)?.*$/i, "")
            .replace(/\s+\d{1,3}(?:\s*[-:,–—].*)?$/, "")
            .replace(/\s*[-:,–—]\s*$/, "")
            .trim();
      if (baseGraphicTitle.length >= 2) {
        result.title = baseGraphicTitle;
        result.series_name = baseGraphicTitle;
        result.series_volume = null;
      }
    }
  }

  if (parsedLink.detectedFormat) {
    result.format = parsedLink.detectedFormat;
    result.detected_format = parsedLink.detectedFormat;
  }

  delete result.summary;
  const listResults = (gbRes.results && gbRes.results.length > 0)
    ? [result, ...gbRes.results.slice(1).map(({ description, ...rest }) => rest)]
    : [result];

  return { best: result, results: listResults, warnings };
}

/** Nom de série comparable : sans accents, ponctuation ni article de tête. */
function seriesKey(name) {
  return normStr(String(name || "").replace(/[\u0088\u0089\u0098\u009c]/g, "")).replace(/^(?:le|la|les|l|the) /, "");
}

/** Numéro de tome d'une zone BnF (« 12 », « Tome 3 », « [4] ») ; les plages et les années sont refusées. */
function bnfVolumeNumber(raw) {
  const m = String(raw || "").match(/^\D{0,12}?(\d{1,3})\s*\]?\s*$/);
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 400 ? n : null;
}

/** Notices d'une réponse BnF dont la série porte exactement ce nom. */
function parseBnfSeriesRecords(xml, key) {
  const out = [];
  for (const rec of xml.matchAll(/<mxc:record[^>]*id="([^"]*)"[^>]*>([\s\S]*?)<\/mxc:record>/gi)) {
    const arkId = rec[1] || "";
    const body = rec[2] || "";
    const fields = new Map(); // « 200a » → première valeur
    for (const df of body.matchAll(/<mxc:datafield[^>]*tag="(010|073|200|210|214|215|225|461|700|701|702)"[^>]*>([\s\S]*?)<\/mxc:datafield>/g)) {
      for (const sf of df[2].matchAll(/<mxc:subfield[^>]*code="(\w)"[^>]*>([\s\S]*?)<\/mxc:subfield>/g)) {
        const k = df[1] + sf[1];
        const v = unescapeHtml(sf[2]).trim();
        if (k === "700a" || k === "701a" || k === "702a") fields.set("authors", `${fields.get("authors") || ""} ${v}`);
        if (!fields.has(k)) fields.set(k, v);
      }
    }
    const get = (k) => fields.get(k) || "";
    const title = get("200a");
    // Titre exact, ou « titre + sous-titre » quand la personne a saisi le nom complet d'une série dérivée
    const fullTitle = seriesKey(`${title} ${get("200e")}`) === key;
    const isTitle = fullTitle || seriesKey(title) === key;
    if (!isTitle && seriesKey(get("461t")) !== key && seriesKey(get("225a")) !== key) continue;
    if (/\b(dvd|blu-?ray|vid[ée]o|disque)\b/i.test(get("215a"))) continue;
    // Sous-titre qui désigne une série dérivée (« enquêtes à la cour »), hors mentions d'édition
    const spinoff = fullTitle || /^(?:[ée]dition\b|manga\b|roman graphique|bande dessin)/i.test(get("200e")) ? "" : normStr(get("200e"));
    const volume = bnfVolumeNumber(isTitle ? (get("200h") || get("461v") || get("225v")) : (get("461v") || get("225v")));
    if (volume === null || /\b(int[ée]grale|coffret|box|pack)\b/i.test(`${title} ${get("200e")} ${get("200i")}`)) continue;
    const isbn = (get("073a") || get("010a")).replace(/\D/g, "");
    const pages = get("215a").match(/(\d{2,4})\s*(?:p\b|pages)/i) || get("215a").match(/\((?:[^)]*?)(\d{2,4})/);
    const year = (get("214d") || get("210d")).match(/\b(19\d\d|20\d\d)\b/);
    out.push({
      series_volume: volume,
      spinoff,
      title: isTitle ? get("200i") : title,
      author: get("200f"),
      authors: normStr(`${fields.get("authors") || ""} ${get("200f")}`),
      isbn: isbn.length === 13 || isbn.length === 10 ? isbn : "",
      page_count: pages ? Number(pages[1]) : null,
      publication_year: year ? Number(year[1]) : null,
      popularity_score: null,
      cover_url: arkId && body.toLowerCase().includes("couverture") ? `https://catalogue.bnf.fr/couverture?appName=NE&idArk=${arkId}&couverture=1` : "",
      source: "bnf"
    });
  }
  return out;
}

/**
 * Tomes d'une série manga / BD au catalogue de la BnF : recherche sur le titre, jusqu'à 800 notices,
 * un tome par numéro (la notice la plus complète). Seules les séries au nom exact sont retenues.
 */
async function fetchBnfGraphicVolumes(seriesName, author = "") {
  const words = String(seriesName || "").replace(/["+()]/g, " ").replace(/\s+/g, " ").trim();
  const key = seriesKey(words);
  if (!key) return [];
  const PAGE = 200;
  const getPage = async (start) => {
    try {
      const url = `https://catalogue.bnf.fr/api/SRU?operation=searchRetrieve&version=1.2&query=bib.title+all+"${encodeURIComponent(words)}"+and+bib.recordtype+all+"mon"&recordSchema=unimarcXchange&maximumRecords=${PAGE}&startRecord=${start}`;
      const resp = await Promise.race([fetch(url, { headers: DEFAULT_HEADERS }), new Promise((resolve) => setTimeout(() => resolve(null), 9000))]);
      return resp && resp.ok ? await resp.text() : "";
    } catch {
      return "";
    }
  };
  const first = await getPage(1);
  const total = Number((first.match(/numberOfRecords>(\d+)</) || [])[1] || 0);
  const starts = [];
  for (let s = PAGE + 1; s <= Math.min(total, PAGE * 4); s += PAGE) starts.push(s);
  const pages = [first, ...(await Promise.all(starts.map(getPage)))];
  let records = pages.flatMap((xml) => parseBnfSeriesRecords(xml, key));
  const volumesOf = (list) => new Set(list.map((r) => r.series_volume)).size;
  // Séries dérivées : écartées quand la série principale (sans sous-titre) existe bien
  const main = records.filter((r) => !r.spinoff);
  if (volumesOf(main) >= 3) records = main;
  // Romans portant le même titre : écartés quand la série compte des tomes au format manga / BD
  const slim = records.filter((r) => r.page_count && r.page_count <= 260);
  if (volumesOf(slim) >= 3) records = records.filter((r) => !r.page_count || r.page_count <= 300);
  // L'auteur départage les homonymes ; une saisie approximative (romanisation différente) ne doit pas amputer la série
  const authLast = authorLastNameToken(author);
  const byAuthor = authLast ? records.filter((r) => r.authors.includes(authLast)) : [];
  const trustAuthor = byAuthor.length > 0 && volumesOf(byAuthor) >= volumesOf(records) * 0.6;
  // Plusieurs notices pour un même numéro (éditions) : la plus complète, à pagination la plus habituelle de la série
  const sizes = records.map((r) => r.page_count).filter(Boolean).sort((a, b) => a - b);
  const median = sizes.length > 0 ? sizes[Math.floor(sizes.length / 2)] : 0;
  const score = (r) => (r.page_count ? 1000 - Math.min(900, Math.abs(r.page_count - median)) : 0) + (r.cover_url ? 20 : 0) + (r.isbn ? 10 : 0);
  const byVol = new Map();
  for (const r of trustAuthor ? byAuthor : records) {
    const cur = byVol.get(r.series_volume);
    if (!cur || score(r) > score(cur)) byVol.set(r.series_volume, r);
  }
  return [...byVol.values()].map(({ authors: _a, spinoff: _s, ...r }) => ({ ...r, title: r.title || words, author: r.author || author }));
}

/** Nombre de tomes parus en français : le plus grand numéro référencé par la BnF (null si inconnu). */
export function publishedVolumeCount(volumes) {
  const nums = (volumes || []).filter((v) => v && v.source === "bnf").map((v) => Math.floor(Number(v.series_volume))).filter((n) => n >= 1);
  return nums.length > 0 ? Math.max(...nums) : null;
}

export async function fetchSagaVolumes(seriesName, author = "", googleBooksApiKey = "", { graphic = false } = {}) {
  const cleanSeries = String(seriesName || "").trim();
  if (!cleanSeries) return [];
  const authLast = authorLastNameToken(author);
  const normSeries = normStr(cleanSeries);
  const isBoxSet = (t) => /\b(intégrale|integrale|coffret|box\s*set|books?\s*set|collection\s+\d|omnibus|tomes?\s*\d+\s*[-àa]\s*\d+|#\d+-\d+)\b/i.test(t || "");

  const extractVolFromTitle = (t) => {
    const info = extractSeriesInfo(t || "");
    if (info.seriesVolume !== null && info.seriesVolume !== undefined) return info.seriesVolume;
    const m = String(t || "").match(/(?:\b(?:tome|vol(?:ume)?|livre|t)\.?\s*|#)(\d+(?:[.,]\d+)?)\b/i);
    return m ? parseFloat(m[1].replace(",", ".")) : null;
  };

  // Google Books : liste des volumes de la série (titre + sous-titre portent souvent « Tome N »)
  const fetchGbList = async (q) => {
    const { results } = await fetchFromGoogleBooks(q, googleBooksApiKey, 20);
    return results;
  };

  const fetchBnfList = async (q) => {
    try {
      const url = `https://catalogue.bnf.fr/api/SRU?operation=searchRetrieve&version=1.2&query=bib.anywhere+all+"${encodeURIComponent(q)}"&recordSchema=unimarcXchange&maximumRecords=12`;
      const resp = await fetch(url, { headers: DEFAULT_HEADERS });
      if (!resp.ok) return [];
      const xml = await resp.text();
      const records = [...xml.matchAll(/<mxc:record[^>]*id="([^"]*)"[^>]*>([\s\S]*?)<\/mxc:record>/gi)];
      const out = [];
      for (const rec of records) {
        const arkId = rec[1] || "";
        const body = rec[2] || "";
        const getField = (tag, code) => {
          const re = new RegExp(`<mxc:datafield[^>]*tag="${tag}"[^>]*>[\\s\\S]*?<mxc:subfield[^>]*code="${code}"[^>]*>([\\s\\S]*?)<\\/mxc:subfield>`, "i");
          const m = body.match(re);
          return m ? unescapeHtml(m[1]).trim() : "";
        };
        const title = getField("200", "a");
        if (!title || isBoxSet(title)) continue;
        const fAuth = getField("200", "f") || `${getField("700", "b")} ${getField("700", "a")}`.trim();
        if (authLast && fAuth && !normStr(fAuth).includes(authLast)) continue;
        const s225a = getField("225", "a") || getField("461", "t");
        const s225v = getField("225", "v") || getField("461", "v") || getField("200", "h");
        const directVolM = String(s225v || "").match(/(\d+(?:[.,]\d+)?)/);
        const vol = directVolM ? parseFloat(directVolM[1].replace(",", ".")) : extractVolFromTitle(title);
        if (vol === null || vol <= 0 || vol > 150) continue;
        if (s225a && !normStr(s225a).includes(normSeries.slice(0, 8)) && !normSeries.includes(normStr(s225a).slice(0, 8))) continue;
        const isbn = getField("073", "a").replace(/\D/g, "") || getField("010", "a").replace(/\D/g, "");
        const pagesM = getField("215", "a").match(/(\d{2,4})/);
        const yearM = (getField("214", "d") || getField("210", "d")).match(/\b(19\d\d|20\d\d)\b/);
        const cover = arkId && body.toLowerCase().includes("couverture")
          ? `https://catalogue.bnf.fr/couverture?appName=NE&idArk=${arkId}&couverture=1`
          : "";
        out.push({
          series_volume: vol,
          title: cleanTitleFromSeries(title) || title,
          author: fAuth || author,
          isbn: isbn.length === 13 || isbn.length === 10 ? isbn : "",
          page_count: pagesM ? Number(pagesM[1]) : null,
          publication_year: yearM ? Number(yearM[1]) : null,
          popularity_score: null,
          cover_url: cover,
          source: "bnf"
        });
      }
      return out;
    } catch {
      return [];
    }
  };

  const [gb1, gb2, bnfItems] = await Promise.all([
    fetchGbList(authLast ? `intitle:${cleanSeries} inauthor:${authLast}` : `intitle:${cleanSeries}`),
    fetchGbList(authLast ? `${cleanSeries} ${authLast}` : cleanSeries),
    graphic ? fetchBnfGraphicVolumes(cleanSeries, author) : fetchBnfList(authLast ? `${cleanSeries} ${authLast}` : cleanSeries)
  ]);
  const published = graphic ? publishedVolumeCount(bnfItems) : null;

  // La BnF (notices officielles FR) fait foi ; Google Books complète les tomes et couvertures manquants
  const byVol = new Map();
  for (const item of bnfItems) {
    const key = String(item.series_volume);
    if (!byVol.has(key)) byVol.set(key, item);
  }

  const seriesTokens = normSeries.split(" ").filter((w) => w.length >= 4);
  for (const it of [...gb1, ...gb2]) {
    const rawT = `${it.title || ""} ${it.series_name ? `(${it.series_name}, Tome ${it.series_volume})` : ""}`.trim();
    if (!it.title || isBoxSet(rawT)) continue;
    if (authLast && it.author && !normStr(it.author).includes(authLast)) continue;
    const vol = it.series_volume !== null && it.series_volume !== undefined ? Number(it.series_volume) : extractVolFromTitle(rawT);
    if (vol === null || isNaN(vol) || vol <= 0 || vol > 150) continue;
    // Manga / BD : Google Books ne crée pas de tome au-delà de ce que la BnF référence (numéros souvent fantaisistes)
    if (published !== null && !byVol.has(String(vol)) && vol > published) continue;
    const normRaw = normStr(`${rawT} ${it.series_name || ""}`);
    if (seriesTokens.length > 0 && !seriesTokens.some((tok) => normRaw.includes(tok)) && !byVol.has(String(vol))) continue;

    const key = String(vol);
    if (!byVol.has(key)) {
      byVol.set(key, {
        series_volume: vol,
        title: it.title,
        author: it.author || author,
        isbn: it.isbn || "",
        page_count: it.page_count || null,
        publication_year: it.publication_year || null,
        popularity_score: it.popularity_score || null,
        cover_url: it.cover_url || "",
        source: "google_books"
      });
    } else {
      const ex = byVol.get(key);
      if (!ex.popularity_score && it.popularity_score) ex.popularity_score = it.popularity_score;
      if (!ex.cover_url && it.cover_url) ex.cover_url = it.cover_url;
      if (!ex.page_count && it.page_count) ex.page_count = it.page_count;
      if (!ex.isbn && it.isbn) ex.isbn = it.isbn;
    }
  }

  return Array.from(byVol.values()).sort((a, b) => Number(a.series_volume) - Number(b.series_volume));
}

/**
 * Récupère à la demande (sans IA) la 4e de couverture en français via Apple Books FR, la BnF et Google Books.
 * Le texte n'est jamais stocké côté serveur : il est renvoyé avec sa source pour affichage.
 * @returns {Promise<{ summary: string, source: string }>}
 */
export async function fetchFrenchSummaryForBook({ isbn = "", title = "", author = "" } = {}, googleBooksApiKey = "") {
  const cleanIsbn = String(isbn || "").replace(/[^0-9Xx]/g, "").toUpperCase();
  const hasIsbn = /^\d{10}(\d{3})?$/.test(cleanIsbn);
  const bareTitle = cleanTitleFromSeries(title || "") || String(title || "").trim();
  const qTitleAuth = `${bareTitle} ${author || ""}`.trim();
  const gbQuery = hasIsbn
    ? cleanIsbn
    : `intitle:${bareTitle} ${authorLastNameToken(author)}`.trim();

  const [appleRes, bnfByIsbn, bnfByTitle, gbRes] = await Promise.all([
    qTitleAuth ? fetchFromAppleBooksFr(qTitleAuth, author, bareTitle) : Promise.resolve({}),
    hasIsbn ? fetchFromBnf(cleanIsbn) : Promise.resolve({}),
    !hasIsbn && qTitleAuth ? fetchFromBnf(qTitleAuth) : Promise.resolve({}),
    gbQuery ? fetchFromGoogleBooks(gbQuery, googleBooksApiKey) : Promise.resolve({ data: {}, results: [] })
  ]);

  let bnfTitleFallback = {};
  if (hasIsbn && !bnfByIsbn.summary && qTitleAuth) {
    bnfTitleFallback = await fetchFromBnf(qTitleAuth);
  }

  return pickFrenchSummaryWithSource([
    { text: appleRes && appleRes.summary, source: "Apple Books" },
    { text: bnfByIsbn && bnfByIsbn.summary, source: "BnF" },
    { text: bnfByTitle && bnfByTitle.summary, source: "BnF" },
    { text: bnfTitleFallback && bnfTitleFallback.summary, source: "BnF" },
    { text: gbRes && gbRes.data && gbRes.data.description, source: "Google Books" },
    ...((gbRes && gbRes.results) || []).map((r) => ({ text: r.description, source: "Google Books" }))
  ]);
}
