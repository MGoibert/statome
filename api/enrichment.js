/**
 * StaTome API — Cascade d'enrichissement multi-sources (BnF SRU UNIMARC, Goodreads, OpenLibrary, Google Books)
 * Gère les livres papier/numériques/audio, les revues/périodiques (ISSN 977 / Kiosque 378) et les sagas.
 */
import {
  SUBGENRE_TO_GENRE,
  inferGenresAndTags,
  inferFantasySubgenres,
  mapOfficialShelvesToGenres,
  classifyBookWithWorkersAI
} from "./ai-classifier.js";

export const TAXONOMY_VERSION = 19;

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

export function unescapeHtml(str) {
  return decodeHtmlEntities(String(str || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function repairFrenchTypography(str) {
  return String(str || "")
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    // Espace accidentel avant virgule, point ou parenthèse fermante
    .replace(/ +([,.)\]])/g, "$1")
    // Espace accidentel après apostrophe d'élision (ex: "l' histoire" -> "l'histoire")
    .replace(/\b([cCdDjJlLmMnNsStT]|qu|Qu|[lL]orsqu|[pP]uisqu|[qQ]uoiqu|[jJ]usqu|[qQ]uelqu|[pP]resqu)['’]\s+([a-zàâäéèêëiîïoôöuùûüyœA-ZÀÂÄÉÈÊËIÎÏOÔÖUÙÛÜŒhH])/g, "$1'$2")
    // Apostrophes manquantes sur élisions incomplètes (ex: BnF/Electre "lorsqu elle", "aujourd hui", "qu elles")
    .replace(/\b(lorsqu|puisqu|quoiqu|jusqu|quelqu|presqu)\s+([a-zàâäéèêëiîïoôöuùûüyœhA-ZÀÂÄÉÈÊËIÎÏOÔÖUÙÛÜŒ])/gi, "$1'$2")
    .replace(/\b(aujourd)\s+(hui)\b/gi, "$1'$2")
    .replace(/\b(qu)\s+([aàâäeéèêëiîïoôöuùûüyœAÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜŒ]|[hH][aàâäeéèêëiîïoôöuùûüyœ])/gi, "$1'$2")
    // d / l minuscules devant voyelle ou h muet (y compris noms propres : "d Histoire", "d Artepolis", "d Argilès")
    .replace(/(^|[\s(«"'-])([dl])\s+([aàâäeéèêëiîïoôöuùûüyœAÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜŒ]|[hH][aàâäeéèêëiîïoôöuùûüyœ])/g, "$1$2'$3")
    // Majuscules d'élision en début de phrase (ex: "C est", "L histoire", "D autres", "J ai")
    .replace(/(^|[.!?…«"\n]\s*)([DLCJMNST])\s+([aàâäeéèêëiîïoôöuùûüyœ]|h[aàâäeéèêëiîïoôöuùûüyœ]|[AÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜŒ][a-zàâäéèêëîïôöùûüçœ])/g, "$1$2'$3")
    // Pronoms/négations minuscules devant voyelle minuscule (ex: "s agit-il", "n a pas", "s apprêtent")
    .replace(/(^|[\s(«"'-])([cjmnst])\s+([aàâäeéèêëiîïoôöuùûüyœ]|h[aàâäeéèêëiîïoôöuùûüyœ])/g, "$1$2'$3")
    // Espaces manquants après ponctuation collée à une majuscule (ex: "?De", "meurtre.Les", "!Rien", "…Mais")
    .replace(/([a-zàâäéèêëîïôöùûüçœ0-9»")]{2,}[.!?…]+|\s[!?…]+)([A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇŒ«])/g, "$1 $2")
    .replace(/,([A-Za-zÀ-ÖØ-öø-ÿ])/g, ", $1")
    .replace(/([:;])([A-Za-zÀ-ÖØ-öø-ÿ«])/g, "$1 $2")
    // Entité HTML tronquée en toute fin de notice BnF (ex: "changer le monde&amp;")
    .replace(/\s*&(?:amp|[a-z0-9#]{0,6})?;?$/i, "…")
    .trim();
}

export function formatCleanSummary(raw) {
  if (!raw) return "";
  const withBreaks = String(raw)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|blockquote|h[1-6])>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  return repairFrenchTypography(decodeHtmlEntities(withBreaks))
    .replace(/^(?:résumé|quatrième de couverture|4e de couverture|synopsis)\s*[:\-–—]\s*/i, "")
    .trim()
    .slice(0, 2200);
}

export function isFrenchSummary(text) {
  const s = String(text || "").trim();
  if (s.length < 25) return false;
  // Rejette immédiatement les diacritiques propres aux langues d'Europe centrale/orientale, germaniques ou ibériques
  if (/[čďěňřšťůžľĺŕășțąćęłńśźżß¿¡]/i.test(s.slice(0, 400))) return false;
  const frMatches = s.match(/\b(?:le|la|les|un|une|des|du|dans|pour|avec|sur|par|plus|mais|son|sa|ses|cette|ces|qui|que|dont|est|sont|tout|tous|toute|sans|entre|après|avant|contre|chez|leur|leurs|elle|ils|elles|nous|vous|aux|d'|l'|qu'|n'|s'|c')\b/gi);
  const enMatches = s.match(/\b(?:the|and|with|from|that|this|have|has|had|will|would|their|there|where|when|what|which|who|into|about|after|before|between|through|without|her|his|she|they|them|been|were|was|are)\b/gi);
  const otherMatches = s.match(/\b(?:und|der|die|das|ein|eine|mit|für|una|del|los|las|por|para|con|uma|não|della|nel|degli|een|het|van)\b/gi);
  const frCount = frMatches ? frMatches.length : 0;
  const enCount = enMatches ? enMatches.length : 0;
  const otherCount = otherMatches ? otherMatches.length : 0;
  if (frCount >= 3 && frCount > enCount * 1.5 && frCount > otherCount * 1.8) return true;
  if (frCount >= 2 && enCount === 0 && otherCount === 0 && /[éèêëàâùûçœ]/i.test(s)) return true;
  return false;
}

export function pickFrenchSummary(candidates = []) {
  const scored = [];
  candidates.forEach((c, idx) => {
    const s = formatCleanSummary(c);
    if (s.length >= 25 && isFrenchSummary(s)) {
      // Privilégie la 4e de couverture éditeur propre (Apple Books FR en idx 0) et les textes structurés en paragraphes
      const sourceBonus = idx === 0 && s.length >= 160 ? 320 : 0;
      const paraBonus = s.includes("\n\n") && s.length >= 160 ? 180 : 0;
      scored.push({ s, score: Math.min(s.length, 1500) + sourceBonus + paraBonus });
    }
  });
  if (scored.length === 0) return "";
  return scored.sort((a, b) => b.score - a.score)[0].s;
}

export function normStr(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function authorLastNameToken(author = "") {
  const parts = normStr(author).split(" ").filter((w) => w.length >= 3);
  return parts.length > 0 ? parts[parts.length - 1] : "";
}

export function extractSeriesInfo(text) {
  if (!text) return { seriesName: null, seriesVolume: null };
  const cleaned = unescapeHtml(text)
    .replace(/\s*\((?:French|English|Kindle|Paperback|Hardcover|Broché|Poche|Relié).*?\)\s*$/i, "")
    .trim();

  const parenRegex = /\(([^()]+?)(?:,\s*|\s+)(?:#|book\s*|vol(?:ume)?\.?\s*|tome\s*|t\.\s*)0*([0-9]+(?:[.,][0-9]+)?)(?:\s*(?:part(?:ie)?\.?|tome|vol\.?)\s*[0-9]+)?\)/gi;
  let matches = [...cleaned.matchAll(parenRegex)];
  if (matches.length === 0) {
    const parenRegex2 = /\(([^(),]+?)(?:,\s*|\s+\()0*([0-9]+(?:[.,][0-9]+)?)\)?\)/gi;
    matches = [...cleaned.matchAll(parenRegex2)];
  }
  if (matches.length > 0) {
    const m = matches[matches.length - 1];
    const sName = m[1].replace(/^[-:;,()\s]+|[-:;,()\s]+$/g, "");
    if (sName.length > 1 && !/^(?:tome|vol|volume|part|partie|book|édition|edition)\b/i.test(sName)) {
      let vol = parseFloat(m[2].replace(",", "."));
      if (vol >= 1 && (Math.round((vol % 1) * 10) === 1 || Math.round((vol % 1) * 10) === 2)) {
        vol = Math.floor(vol);
      }
      return { seriesName: sName, seriesVolume: isNaN(vol) ? null : vol };
    }
  }

  const mPrefix = cleaned.match(/^([^:()]+?)[,.\s]+(?:tome|vol(?:ume)?\.?|t\.?)\s*0*([0-9]+(?:[.,][0-9]+)?)\s*:\s*(.+)$/i);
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

export function cleanTitleFromSeries(title) {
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

async function fetchGoodreadsBookGenres(bookUrl) {
  if (!bookUrl) return [];
  const fullUrl = bookUrl.startsWith("http") ? bookUrl : `https://www.goodreads.com${bookUrl}`;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 2800) : null;
  try {
    const resp = await fetch(fullUrl, {
      headers: DEFAULT_HEADERS,
      signal: controller ? controller.signal : undefined
    });
    if (!resp.ok) return [];
    const html = await resp.text();
    const blockMatch = html.match(/"bookGenres":\[(.*?)\]/);
    if (!blockMatch) return [];
    const names = [...blockMatch[1].matchAll(/"name":"([^"]+)"/g)].map((m) => unescapeHtml(m[1]));
    return Array.from(new Set(names));
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchFromGoodreads(query, expectedAuthor = "") {
  const data = {};
  if (!query) return data;
  try {
    const url = `https://www.goodreads.com/book/auto_complete?format=json&q=${encodeURIComponent(query.trim())}`;
    const resp = await fetch(url, { headers: DEFAULT_HEADERS });
    if (!resp.ok) return data;
    const items = await resp.json();
    if (!Array.isArray(items) || items.length === 0) return data;

    const authToken = authorLastNameToken(expectedAuthor);
    const matchingItems = authToken
      ? items.filter((it) => normStr((it.author && it.author.name) || "").includes(authToken))
      : items;
    const pool = matchingItems.length > 0 ? matchingItems : (expectedAuthor ? [] : items);
    if (pool.length === 0) return data;

    let bestItem = pool[0];
    for (const it of pool) {
      if (Number(it.avgRating || 0) > 0 && Number(it.ratingsCount || 0) > Number(bestItem.ratingsCount || 0)) {
        bestItem = it;
      }
    }

    if (bestItem.bookUrl) data.book_url = bestItem.bookUrl;
    data.ratings_count = Number(bestItem.ratingsCount || 0);

    const rawTitle = unescapeHtml(bestItem.title || "");
    const bareTitle = cleanTitleFromSeries(bestItem.bookTitleBare || rawTitle);
    if (bareTitle) data.title = bareTitle;

    const bestWid = bestItem.workId;
    const bestNormT = normStr(bareTitle);

    for (const it of [bestItem, ...items]) {
      const candTitle = unescapeHtml(it.title || "");
      const { seriesName, seriesVolume } = extractSeriesInfo(candTitle);
      if (seriesName && seriesVolume !== null) {
        const candBare = normStr(cleanTitleFromSeries(it.bookTitleBare || candTitle));
        if ((bestWid && it.workId === bestWid) || (bestNormT && candBare === bestNormT)) {
          data.series_name = seriesName;
          data.series_volume = seriesVolume;
          break;
        }
      }
    }

    if (Number(bestItem.avgRating || 0) > 0) {
      data.popularity_score = Math.round(Number(bestItem.avgRating) * 100) / 100;
    }
    if (Number(bestItem.numPages || 0) > 0) {
      data.page_count = Number(bestItem.numPages);
    }
    if (bestItem.author && bestItem.author.name) {
      data.author = unescapeHtml(bestItem.author.name);
    }
    const imgUrl = String(bestItem.imageUrl || "");
    if (imgUrl && !imgUrl.includes("nophoto")) {
      data.cover_url = imgUrl
        .replace(/\._S[XY]\d+_\./g, ".")
        .replace(/\._S[XY]\d+_CR\d+,\d+,\d+,\d+_\./g, ".");
    }
    const descHtml = (bestItem.description && bestItem.description.html) || "";
    if (descHtml) {
      data.summary = unescapeHtml(descHtml);
    }
  } catch (e) {
    console.warn("Goodreads error:", e);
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

async function fetchFromGoogleBooks(isbnOrQuery, apiKey = "") {
  const data = {};
  const results = [];
  const cleanQ = String(isbnOrQuery || "").replace(/-/g, "").trim();
  const isIsbn = /^\d{10}(\d{3})?$/.test(cleanQ);
  const qParam = isIsbn ? `isbn:${cleanQ}` : isbnOrQuery;
  const keySuffix = apiKey ? `&key=${encodeURIComponent(apiKey)}` : "";
  try {
    let resp = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(qParam)}&maxResults=6${keySuffix}`);
    let json = resp.ok ? await resp.json() : null;
    let items = (json && json.items) || [];
    if (items.length === 0 && isIsbn) {
      resp = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(cleanQ)}&maxResults=4${keySuffix}`);
      json = resp.ok ? await resp.json() : null;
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
  } catch {}
  return { data, results };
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

function looksFrenchTitle(title = "") {
  const s = String(title || "");
  if (/[éèêëàâäîïôöùûüçœæ]/i.test(s)) return true;
  return /\b(?:le|la|les|des|du|un|une|tome|livre|l'|d'|aux|dans|pour|sur|sous|avec|sans|entre|vers|chevalier|royaume|couronne|ombre|flamme|sang|nuit|étoile|etoile|monde|destin|secret|chroniques?|édition|français)\b/i.test(s);
}

async function fetchBnfMagazineSuggestions(queryStr) {
  const q = String(queryStr || "").trim();
  if (q.length < 2) return [];
  try {
    const url = `https://catalogue.bnf.fr/api/SRU?operation=searchRetrieve&version=1.2&query=bib.title+all+"${encodeURIComponent(q)}"+and+bib.recordtype+all+"per"&recordSchema=unimarcXchange&maximumRecords=12`;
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
      .slice(0, 6)
      .map(({ _rank, ...clean }) => clean);
  } catch {
    return [];
  }
}

export async function fetchQuickAutocomplete(queryStr, formatHint = "") {
  const q = String(queryStr || "").trim();
  if (q.length < 2 || /^https?:\/\//i.test(q)) return [];
  if (formatHint === "Magazine / Revue") {
    return await fetchBnfMagazineSuggestions(q);
  }
  try {
    const grPromise = fetch(`https://www.goodreads.com/book/auto_complete?format=json&q=${encodeURIComponent(q)}`, { headers: DEFAULT_HEADERS })
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
    const applePromise = fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=fr&entity=ebook&limit=5`, { headers: DEFAULT_HEADERS })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && Array.isArray(j.results) ? j.results : []))
      .catch(() => []);

    const [items, appleItems] = await Promise.all([grPromise, applePromise]);
    const mappedGr = (Array.isArray(items) ? items : []).slice(0, 8).map((it) => {
      const rawTitle = unescapeHtml(it.title || "");
      const bareTitle = cleanTitleFromSeries(it.bookTitleBare || rawTitle) || rawTitle;
      const { seriesName, seriesVolume } = extractSeriesInfo(rawTitle);
      const imgUrl = String(it.imageUrl || "");
      const cover = imgUrl && !imgUrl.includes("nophoto")
        ? imgUrl.replace(/\._S[XY]\d+_\./g, ".").replace(/\._S[XY]\d+_CR\d+,\d+,\d+,\d+_\./g, ".")
        : "";
      return {
        title: bareTitle,
        author: unescapeHtml((it.author && it.author.name) || ""),
        cover_url: cover,
        isbn: "",
        popularity_score: Number(it.avgRating || 0) > 0 ? Math.round(Number(it.avgRating) * 100) / 100 : null,
        page_count: Number(it.numPages || 0) > 0 ? Number(it.numPages) : null,
        series_name: seriesName || "",
        series_volume: seriesVolume,
        is_fr: looksFrenchTitle(rawTitle)
      };
    }).filter((x) => x.title);

    const seenKeys = new Set(mappedGr.map((x) => `${normStr(x.title)}|${authorLastNameToken(x.author)}`));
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

    const combined = [
      ...mappedGr.filter((x) => x.is_fr),
      ...mappedApple,
      ...mappedGr.filter((x) => !x.is_fr)
    ];
    return combined.slice(0, 6);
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
    author_country: "France",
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

  const [bnfData, grInitial, olData, gbRes, appleInitial] = await Promise.all([
    fetchFromBnf(isbn || cleanInput),
    fetchFromGoodreads(isbn || cleanInput),
    fetchFromOpenLibrary(isbn || cleanInput),
    fetchFromGoogleBooks(isbn || cleanInput, googleBooksApiKey),
    !isIsbn ? fetchFromAppleBooksFr(cleanInput) : Promise.resolve({})
  ]);

  for (const [k, v] of Object.entries(bnfData)) {
    if (k === "original_title" || k === "bnf_subjects" || k === "summary" || k === "collection" || k === "is_magazine") continue;
    if (v !== null && v !== undefined && v !== "") result[k] = v;
  }

  let grData = grInitial;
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
    const qOrigAuth = origTitle ? `${cleanTitleFromSeries(origTitle)} ${knownAuthor}`.trim() : "";
    const qTitleAuth = `${cleanT} ${knownAuthor}`.trim();
    const needGrFallback = !grData.book_url || Number(grData.ratings_count || 0) < 25;
    const needAppleFallback = !appleData.summary || appleData.summary.length < 120;
    const currentGbCats = String((gbRes.data && gbRes.data.categories) || "").trim();
    const needGbTitleFallback = !currentGbCats || /^fiction$/i.test(currentGbCats);
    const gbQueryStr = origTitle
      ? `intitle:${cleanTitleFromSeries(origTitle)} ${authorLastNameToken(knownAuthor)}`
      : `intitle:${cleanT} ${authorLastNameToken(knownAuthor)}`;

    const [grOrig, grTitleAuth, grTitleOnly, subjectsFr, subjectsOrig, gbTitleRes, appleByTitle] = await Promise.all([
      needGrFallback && qOrigAuth ? fetchFromGoodreads(qOrigAuth, knownAuthor) : Promise.resolve(null),
      needGrFallback && qTitleAuth ? fetchFromGoodreads(qTitleAuth, knownAuthor) : Promise.resolve(null),
      needGrFallback && cleanT ? fetchFromGoodreads(cleanT, knownAuthor) : Promise.resolve(null),
      fetchOpenLibrarySubjects(cleanT, knownAuthor),
      origTitle ? fetchOpenLibrarySubjects(origTitle, knownAuthor) : Promise.resolve(""),
      needGbTitleFallback ? fetchFromGoogleBooks(gbQueryStr.trim(), googleBooksApiKey) : Promise.resolve(null),
      needAppleFallback && qTitleAuth ? fetchFromAppleBooksFr(qTitleAuth, knownAuthor, cleanT) : Promise.resolve(null)
    ]);

    if (appleByTitle && (appleByTitle.summary || (appleByTitle.genres && appleByTitle.genres.length))) {
      appleData = appleByTitle;
    }

    olSubjects = `${subjectsFr || ""} ${subjectsOrig || ""}`.trim();
    if (gbTitleRes && gbTitleRes.results) {
      gbFallbackCategories = gbTitleRes.results.map((r) => r.categories || "").filter(Boolean).join(" ");
      gbFallbackDesc = (gbTitleRes.data && gbTitleRes.data.description) || "";
    }

    const grCandidates = [grData, grOrig, grTitleAuth, grTitleOnly].filter((c) => c && (c.title || c.book_url));
    grCandidates.sort((a, b) => Number(b.ratings_count || 0) - Number(a.ratings_count || 0));
    if (grCandidates[0]) {
      const bestGr = { ...grCandidates[0] };
      for (const cand of grCandidates.slice(1)) {
        for (const [k, v] of Object.entries(cand)) {
          if (v !== null && v !== undefined && v !== "" && !bestGr[k]) bestGr[k] = v;
        }
      }
      grData = bestGr;
    }
  }

  const grOfficialGenres = grData.book_url ? await fetchGoodreadsBookGenres(grData.book_url) : [];

  if (grData.popularity_score) result.popularity_score = grData.popularity_score;
  if (grData.genres && grData.genres.length) result.genres = grData.genres;
  if (grData.tags && grData.tags.length) result.tags = grData.tags;
  if (grData.series_name && !result.series_name) {
    result.series_name = grData.series_name;
    result.series_volume = grData.series_volume;
  }
  if (grData.cover_url && !result.cover_url) result.cover_url = grData.cover_url;
  if (grData.title && !result.title) result.title = grData.title;
  if (grData.author && !result.author) result.author = grData.author;
  if (grData.page_count && !bnfData.page_count) result.page_count = grData.page_count;

  for (const src of [olData, gbRes.data || {}, appleData]) {
    for (const k of ["title", "author", "publisher", "publication_year", "page_count", "cover_url", "isbn", "popularity_score"]) {
      if (src[k] && (!result[k] || (k === "page_count" && result.page_count === 300 && !bnfData.page_count))) {
        result[k] = src[k];
      }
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
    ...grOfficialGenres,
    ...appleGenres,
    ...(bnfData.bnf_subjects ? bnfData.bnf_subjects.split(/\s{2,}|;|,/) : []),
    ...((gbRes.data && gbRes.data.categories) ? [gbRes.data.categories] : []),
    ...(gbFallbackCategories ? [gbFallbackCategories] : []),
    ...(olSubjects ? olSubjects.split(/\s{2,}|;|,/) : [])
  ].filter(Boolean);

  const officialGenres = mapOfficialShelvesToGenres(structuredLabels);
  const allCategoriesText = `${grOfficialGenres.join(" ")} ${appleGenres.join(" ")} ${bnfData.bnf_subjects || ""} ${olSubjects} ${(gbRes.data && gbRes.data.categories) || ""} ${gbFallbackCategories}`;
  const structuredText = `${result.title} ${origTitle} ${result.series_name} ${bnfData.collection || ""} ${allCategoriesText}`;
  const strictTagsText = `${result.title} ${origTitle} ${grOfficialGenres.join(" ")} ${appleGenres.join(" ")}`;
  const summaryCandidates = [
    appleData.summary,
    bnfData.summary,
    grData.summary,
    gbRes.data && gbRes.data.description,
    gbFallbackDesc
  ];
  const combinedSummary = pickRichestSummary(summaryCandidates);
  result.summary = pickFrenchSummary(summaryCandidates);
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
  result.taxonomy_v = TAXONOMY_VERSION;

  // Garde-fou Manga / BD / Comics : les éditeurs spécialisés & labels officiels priment sur un classement "Fantasy" / "Action"
  const graphicPubRe = /\b(?:kana|gl[ée]nat|ki-oon|pika\s*[ée]dition|pika|kaz[ée]|crunchyroll|kurokawa|tonkam|akata|soleil\s+manga|panini\s+(?:manga|comics)|urban\s+comics|hi\s*comics|bliss\s+comics|dupuis|dargaud|le\s+lombard|casterman|shueisha|kodansha|shogakukan|viz\s+media|mangetsu|noeve\s+grafx|meian|nobi\s+nobi|ototo|doki-doki|komikku|vegas\s+manga|vega-dupuis)\b/i;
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
        result.fantasy_subgenres = ["Manga Shōnen"];
      } else if (/\b(?:seinen|berserk|vinland|vagabond|monster|akira|tokyo ghoul|kingdom|20th century)\b/i.test(probeG)) {
        result.fantasy_subgenres = ["Manga Seinen"];
      } else if (/\b(?:sh[oō]jo|josei|nana|fruits basket|sailor moon)\b/i.test(probeG)) {
        result.fantasy_subgenres = ["Manga Shōjo / Josei"];
      } else if (/\b(?:comics|marvel|dc comics|urban comics|panini comics|batman|spider-man|walking dead|saga)\b/i.test(probeG)) {
        result.fantasy_subgenres = ["Comics"];
      } else if (/\b(?:dupuis|dargaud|lombard|casterman|franco-belge|bande dessin[ée]e)\b/i.test(probeG)) {
        result.fantasy_subgenres = ["BD Franco-Belge"];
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

  const listResults = (gbRes.results && gbRes.results.length > 0)
    ? [result, ...gbRes.results.slice(1)]
    : [result];

  return { best: result, results: listResults };
}

export async function fetchSagaVolumes(seriesName, author = "") {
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

  const fetchGrList = async (q) => {
    try {
      const url = `https://www.goodreads.com/book/auto_complete?format=json&q=${encodeURIComponent(q.trim())}`;
      const resp = await fetch(url, { headers: DEFAULT_HEADERS });
      if (!resp.ok) return [];
      const items = await resp.json();
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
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

  const [gr1, gr2, bnfItems] = await Promise.all([
    fetchGrList(authLast ? `${cleanSeries} ${authLast}` : cleanSeries),
    fetchGrList(cleanSeries),
    fetchBnfList(authLast ? `${cleanSeries} ${authLast}` : cleanSeries)
  ]);

  const byVol = new Map();
  for (const item of bnfItems) {
    const key = String(item.series_volume);
    if (!byVol.has(key)) byVol.set(key, item);
  }

  for (const it of [...gr1, ...gr2]) {
    const rawT = unescapeHtml(it.title || "");
    if (!rawT || isBoxSet(rawT)) continue;
    const itAuth = unescapeHtml((it.author && it.author.name) || "");
    if (authLast && itAuth && !normStr(itAuth).includes(authLast)) continue;

    const cleanT = cleanTitleFromSeries(it.bookTitleBare || rawT) || rawT;
    const imgUrl = String(it.imageUrl || "");
    const hdCover = imgUrl && !imgUrl.includes("nophoto")
      ? imgUrl.replace(/\._S[XY]\d+_\./g, ".").replace(/\._S[XY]\d+_CR\d+,\d+,\d+,\d+_\./g, ".")
      : "";
    const rating = Number(it.avgRating || 0) > 0 ? Math.round(Number(it.avgRating) * 100) / 100 : null;
    const pages = Number(it.numPages || 0) > 0 ? Number(it.numPages) : null;
    const ratingsCount = Number(it.ratingsCount || 0);

    let vol = extractVolFromTitle(rawT);
    if (vol === null) {
      const normGr = normStr(rawT);
      for (const ex of byVol.values()) {
        const normEx = normStr(ex.title);
        if (normEx.length >= 4 && normGr.includes(normEx)) {
          vol = ex.series_volume;
          break;
        }
      }
    }
    if (vol === null || vol <= 0 || vol > 150) continue;

    const normRaw = normStr(rawT);
    const seriesTokens = normSeries.split(" ").filter((w) => w.length >= 4);
    const matchesSeries = seriesTokens.length === 0 || seriesTokens.some((tok) => normRaw.includes(tok)) || byVol.has(String(vol));
    if (!matchesSeries) continue;

    const key = String(vol);
    if (!byVol.has(key)) {
      byVol.set(key, {
        series_volume: vol,
        title: cleanT,
        author: itAuth || author,
        isbn: "",
        page_count: pages,
        publication_year: null,
        popularity_score: rating,
        cover_url: hdCover,
        ratings_count: ratingsCount,
        source: "goodreads"
      });
    } else {
      const ex = byVol.get(key);
      if (!ex.popularity_score && rating) ex.popularity_score = rating;
      if (!ex.cover_url && hdCover) ex.cover_url = hdCover;
      if (!ex.page_count && pages) ex.page_count = pages;
      if (ex.source === "goodreads" && ratingsCount > Number(ex.ratings_count || 0)) {
        ex.title = cleanT;
        ex.ratings_count = ratingsCount;
        if (hdCover) ex.cover_url = hdCover;
        if (rating) ex.popularity_score = rating;
      }
    }
  }

  return Array.from(byVol.values()).sort((a, b) => Number(a.series_volume) - Number(b.series_volume));
}

/**
 * Récupère rapidement (sans appel IA, 0 Neuron) la 4e de couverture en français
 * pour un livre existant en bibliothèque via Apple Books FR, la BnF et Google Books.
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

  return pickFrenchSummary([
    appleRes && appleRes.summary,
    bnfByIsbn && bnfByIsbn.summary,
    bnfByTitle && bnfByTitle.summary,
    bnfTitleFallback && bnfTitleFallback.summary,
    gbRes && gbRes.data && gbRes.data.description,
    ...((gbRes && gbRes.results) || []).map((r) => r.description)
  ]);
}

function authorOrderAgnosticKey(name = "") {
  return normStr(name)
    .split(" ")
    .filter((w) => w.length >= 2)
    .sort()
    .join(" ");
}

/**
 * Recherche d'auteurs vérifiés sur Apple Books FR pour l'ajout sans erreur aux auteurs suivis.
 * Retourne le nom canonique (`Brandon Sanderson`), l'`artist_id` officiel, une vignette et 2-3 titres connus.
 */
export async function searchRadarAuthors(queryStr) {
  const q = String(queryStr || "").trim();
  if (q.length < 2) return [];
  try {
    const [rAttr, rGen] = await Promise.all([
      fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&attribute=authorTerm&country=fr&entity=ebook&limit=25`, { headers: DEFAULT_HEADERS })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=fr&entity=ebook&limit=15`, { headers: DEFAULT_HEADERS })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    ]);
    const items = [
      ...((rAttr && Array.isArray(rAttr.results)) ? rAttr.results : []),
      ...((rGen && Array.isArray(rGen.results)) ? rGen.results : [])
    ];
    const qTokens = normStr(q).split(" ").filter((w) => w.length >= 2);
    const byAuthor = new Map();

    for (const it of items) {
      const rawTrack = unescapeHtml(it.trackName || "");
      if (!rawTrack || /^(?:résumé|resume|fiche de lecture|summary of|study guide)\b/i.test(rawTrack)) continue;
      if (/[čďěňřšťůžľĺŕășțąćęłńśźżß]/i.test(rawTrack)) continue;

      const fullArtist = unescapeHtml(it.artistName || "");
      // Prend l'auteur principal si co-écrit / traduit ("Brandon Sanderson & ...")
      const primaryArtist = fullArtist.split(/\s*(?:&|,|;)\s*/)[0].trim() || fullArtist;
      const normA = normStr(primaryArtist);
      if (!normA || !qTokens.every((tok) => normStr(fullArtist).includes(tok))) continue;

      const aKey = it.artistId ? `id:${it.artistId}` : `k:${authorOrderAgnosticKey(primaryArtist)}`;
      const entry = byAuthor.get(aKey) || {
        name: primaryArtist,
        artist_id: it.artistId ? Number(it.artistId) : null,
        cover_url: "",
        sample_books: [],
        fr_hits: 0,
        total_hits: 0
      };
      entry.total_hits += 1;
      const desc = formatCleanSummary(it.description || "");
      const isFr = (desc.length >= 25 && isFrenchSummary(desc)) || looksFrenchTitle(rawTrack);
      if (isFr) entry.fr_hits += 1;

      const cleanT = cleanTitleFromSeries(rawTrack) || rawTrack;
      if (cleanT && entry.sample_books.length < 3 && !entry.sample_books.some((t) => normStr(t) === normStr(cleanT))) {
        if (isFr || entry.sample_books.length === 0) {
          entry.sample_books.push(cleanT);
        }
      }
      if (!entry.cover_url && it.artworkUrl100) {
        entry.cover_url = String(it.artworkUrl100).replace(/100x100bb/i, "200x200bb");
      }
      byAuthor.set(aKey, entry);
    }

    return Array.from(byAuthor.values())
      .sort((a, b) => (b.fr_hits * 4 + b.total_hits) - (a.fr_hits * 4 + a.total_hits))
      .slice(0, 6)
      .map(({ name, artist_id, cover_url, sample_books }) => ({
        name,
        artist_id,
        cover_url,
        sample_books
      }));
  } catch {
    return [];
  }
}

/**
 * Radar des Sorties VF (P4 bis) : détecte les prochaines sorties / précommandes et suites récentes
 * pour les sagas entamées et les auteurs favoris / suivis du lecteur via Apple Books FR (0 Neuron IA).
 */
export async function fetchReleasesRadar(books = [], radarPrefs = {}, todayIso = "") {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(todayIso) ? todayIso : new Date().toISOString().slice(0, 10);
  const cutoffDt = new Date(`${today}T00:00:00Z`);
  cutoffDt.setUTCMonth(cutoffDt.getUTCMonth() - 18);
  const recentFloorIso = cutoffDt.toISOString().slice(0, 10);

  const rawFollowed = Array.isArray(radarPrefs.followed_authors) ? radarPrefs.followed_authors : [];
  const mutedKeySet = new Set(
    (Array.isArray(radarPrefs.muted_authors) ? radarPrefs.muted_authors : []).map((a) => authorOrderAgnosticKey(typeof a === "object" ? a.name : a))
  );
  const hiddenSet = new Set(Array.isArray(radarPrefs.hidden_keys) ? radarPrefs.hidden_keys : []);

  const ownedTitleKeys = new Set();
  const ownedSagaVols = new Map();
  const sagaStats = new Map();
  const authorStats = new Map();

  for (const b of books) {
    if (!b || b.format === "Magazine / Revue") continue;
    const tNorm = normStr(cleanTitleFromSeries(b.title || ""));
    const fullNorm = normStr(b.title || "");
    if (tNorm.length >= 2) ownedTitleKeys.add(tNorm);
    if (fullNorm.length >= 2) ownedTitleKeys.add(fullNorm);

    const sName = String(b.series_name || "").trim();
    const sNorm = normStr(sName);
    const vol = b.series_volume !== null && b.series_volume !== undefined ? Number(b.series_volume) : null;
    if (sNorm.length >= 2) {
      if (!ownedSagaVols.has(sNorm)) ownedSagaVols.set(sNorm, new Set());
      if (vol !== null && !isNaN(vol)) ownedSagaVols.get(sNorm).add(vol);

      if (b.status !== "DNF") {
        const cur = sagaStats.get(sNorm) || {
          name: sName,
          norm: sNorm,
          author: String(b.author || "").trim(),
          maxVol: 0,
          activeScore: 0
        };
        if (vol !== null && vol > cur.maxVol) cur.maxVol = vol;
        if (b.status === "En cours") cur.activeScore += 5;
        else if (b.status === "Terminé") cur.activeScore += 3;
        else if (b.status === "Bibliothèque") cur.activeScore += 1;
        sagaStats.set(sNorm, cur);
      }
    }

    const rawAuth = String(b.author || "").split(",")[0].trim();
    const aKey = authorOrderAgnosticKey(rawAuth);
    if (
      aKey.length >= 4 &&
      !mutedKeySet.has(aKey) &&
      !/\b(inconnu|collectif|redaction|anonyme)\b/.test(aKey)
    ) {
      const st = authorStats.get(aKey) || { name: rawAuth, key: aKey, maxRating: 0, count: 0, reading: false };
      if (Number(b.rating_global || 0) > st.maxRating) st.maxRating = Number(b.rating_global);
      if (b.status === "Terminé" || b.status === "En cours") st.count += 1;
      if (b.status === "En cours") st.reading = true;
      authorStats.set(aKey, st);
    }
  }

  const targetAuthorsMap = new Map();
  for (const fa of rawFollowed) {
    const cleanA = typeof fa === "object" && fa ? String(fa.name || "").trim() : String(fa || "").trim();
    const explicitId = typeof fa === "object" && fa && fa.artist_id ? Number(fa.artist_id) : null;
    const aKey = authorOrderAgnosticKey(cleanA);
    if (aKey.length >= 3 && !mutedKeySet.has(aKey)) {
      targetAuthorsMap.set(aKey, { name: cleanA, key: aKey, artist_id: explicitId, followed: true, score: 200 });
    }
  }

  const rankedLibAuthors = Array.from(authorStats.values())
    .filter((a) => a.maxRating >= 4.0 || a.count >= 2 || a.reading)
    .sort((a, b) => (b.maxRating * 10 + b.count * 3 + (b.reading ? 8 : 0)) - (a.maxRating * 10 + a.count * 3 + (a.reading ? 8 : 0)));

  for (const a of rankedLibAuthors) {
    if (targetAuthorsMap.size >= 14) break;
    if (!targetAuthorsMap.has(a.key)) {
      targetAuthorsMap.set(a.key, { name: a.name, key: a.key, artist_id: null, followed: false, score: a.maxRating * 10 + a.count * 3 });
    }
  }
  if (targetAuthorsMap.size < 4) {
    for (const a of authorStats.values()) {
      if (targetAuthorsMap.size >= 8) break;
      if (!targetAuthorsMap.has(a.key)) {
        targetAuthorsMap.set(a.key, { name: a.name, key: a.key, artist_id: null, followed: false, score: 1 });
      }
    }
  }

  const topSagas = Array.from(sagaStats.values())
    .filter((s) => s.activeScore > 0)
    .sort((a, b) => b.activeScore - a.activeScore)
    .slice(0, 10);

  for (const sg of topSagas) {
    const firstAuth = sg.author.split(",")[0].trim();
    const aKey = authorOrderAgnosticKey(firstAuth);
    if (aKey.length >= 4 && !mutedKeySet.has(aKey) && !targetAuthorsMap.has(aKey) && targetAuthorsMap.size < 16) {
      targetAuthorsMap.set(aKey, { name: firstAuth, key: aKey, artist_id: null, followed: false, score: sg.activeScore });
    }
  }

  const authorList = Array.from(targetAuthorsMap.values());
  const isBoxOrGuide = (t) =>
    /^(?:résumé|resume|fiche de lecture|analyse complète|summary of|study guide)\b/i.test(t) ||
    /\b(?:intégrale|integrale|coffret|box\s*set|omnibus|tomes?\s*\d+\s*[-àa]\s*\d+)\b/i.test(t) ||
    /\b(?:english|spanish|german|italian)\s+edition\b/i.test(t) ||
    /[čďěňřšťůžľĺŕășțąćęłńśźżß¿¡]/i.test(t);

  // Résout l'artistId officiel Apple Books (indépendant de l'ordre "Nom Prénom" vs "Prénom Nom")
  // puis récupère les 100 parutions les plus récentes / précommandes triées par date (`sort=recent`) !
  const fetchAppleByAuthor = async (authorObj) => {
    try {
      const expectedTokens = authorObj.key.split(" ").filter((w) => w.length >= 3);
      let artistId = authorObj.artist_id || null;
      let canonicalName = authorObj.name;
      let searchItems = [];

      const searchUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(authorObj.name)}&attribute=authorTerm&country=fr&entity=ebook&limit=25`;
      const sResp = await fetch(searchUrl, { headers: DEFAULT_HEADERS });
      if (sResp.ok) {
        const sJson = await sResp.json();
        searchItems = Array.isArray(sJson && sJson.results) ? sJson.results : [];
        for (const it of searchItems) {
          const fullArt = unescapeHtml(it.artistName || "");
          const normArt = normStr(fullArt);
          if (expectedTokens.length > 0 && expectedTokens.every((tok) => normArt.includes(tok))) {
            const primary = fullArt.split(/\s*(?:&|,|;)\s*/)[0].trim();
            if (primary && expectedTokens.every((tok) => normStr(primary).includes(tok))) {
              canonicalName = primary;
              if (!artistId && it.artistId) artistId = Number(it.artistId);
              break;
            }
          }
        }
      }

      authorObj.canonicalName = canonicalName;
      authorObj.resolvedArtistId = artistId;

      let lookupItems = [];
      if (artistId) {
        const lUrl = `https://itunes.apple.com/lookup?id=${artistId}&entity=ebook&country=fr&limit=100&sort=recent`;
        const lResp = await fetch(lUrl, { headers: DEFAULT_HEADERS });
        if (lResp.ok) {
          const lJson = await lResp.json();
          lookupItems = (Array.isArray(lJson && lJson.results) ? lJson.results : []).filter(
            (x) => x.kind === "ebook" || x.wrapperType === "track"
          );
        }
      }

      const combined = [...lookupItems, ...searchItems];
      return combined.map((it) => ({ it, authorObj }));
    } catch {
      return [];
    }
  };

  const rawBatches = await Promise.all(authorList.map(fetchAppleByAuthor));
  const candidatesByKey = new Map();
  const unseenSagaHighestByKey = new Map();

  for (const batch of rawBatches) {
    for (const { it, authorObj } of batch) {
      const rawTrack = unescapeHtml(it.trackName || "");
      if (!rawTrack || isBoxOrGuide(rawTrack)) continue;

      const rawArtist = unescapeHtml(it.artistName || "");
      const normArtist = normStr(rawArtist);
      const expectedTokens = authorObj.key.split(" ").filter((w) => w.length >= 3);
      if (expectedTokens.length === 0 || !expectedTokens.every((tok) => normArtist.includes(tok))) continue;

      const relIso = String(it.releaseDate || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(relIso)) continue;

      const summary = formatCleanSummary(it.description || "");
      const hasFrSummary = summary.length >= 30 && isFrenchSummary(summary);
      const isFuture = relIso > today;
      if (!hasFrSummary && !(isFuture && looksFrenchTitle(rawTrack) && !/\b(?:the|of|and|in|with|for)\b/i.test(rawTrack))) continue;

      const cleanedTrack = rawTrack
        .replace(/\s*[-–—]?\s*(?:version française|édition française|french edition|e-?book)\s*$/i, "")
        .replace(/\s*\((?:e-?book|version française|édition française)\)\s*$/i, "")
        .trim();
      const { seriesName: extSeries, seriesVolume: extVol } = extractSeriesInfo(cleanedTrack);
      const bareTitle = cleanTitleFromSeries(cleanedTrack) || cleanedTrack;
      const normBare = normStr(bareTitle);
      if (!normBare || ownedTitleKeys.has(normBare) || ownedTitleKeys.has(normStr(cleanedTrack))) continue;

      // Vérifie si ce titre correspond à une saga connue du lecteur
      let matchedSaga = null;
      let resolvedVol = extVol;
      const probeNorm = normStr(`${extSeries || ""} ${cleanedTrack}`);
      for (const sg of sagaStats.values()) {
        if (sg.norm.length >= 4 && probeNorm.includes(sg.norm)) {
          matchedSaga = sg;
          if (resolvedVol === null) {
            const vm = cleanedTrack.match(/(?:\b(?:tome|vol(?:ume)?|livre|t)\.?\s*|#)(\d+(?:[.,]\d+)?)\b/i);
            if (vm) resolvedVol = parseFloat(vm[1].replace(",", "."));
          }
          break;
        }
      }
      if (resolvedVol === null) {
        const vmGen = cleanedTrack.match(/(?:\b(?:tome|vol(?:ume)?|livre|t)\.?\s*|#)(\d+(?:[.,]\d+)?)\b/i);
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

      if (!isFuture && !isSagaNext && relIso < recentFloorIso) continue;
      // Pour une sortie déjà passée d'une saga non commencée, ne garder que le Tome 1 (sauf si précommande future !)
      if (!isFuture && !matchedSaga && resolvedVol !== null && resolvedVol > 1) continue;

      const displayAuthor = authorObj.canonicalName || authorObj.name;
      const dedupKey = `${normBare.slice(0, 32)}|${authorLastNameToken(displayAuthor)}`;
      if (hiddenSet.has(dedupKey) || candidatesByKey.has(dedupKey)) continue;

      // Évite d'empiler 2 précommandes différentes de la même saga inconnue
      if (isFuture && !matchedSaga && finalSeriesNorm && resolvedVol !== null) {
        const prevVol = unseenSagaHighestByKey.get(finalSeriesNorm);
        if (prevVol !== undefined && resolvedVol > prevVol) continue;
        unseenSagaHighestByKey.set(finalSeriesNorm, resolvedVol);
      }

      const rawGenres = Array.isArray(it.genres)
        ? it.genres.map((g) => String(g || "").trim()).filter((g) => g && !/^(?:livres?|books?)$/i.test(g))
        : [];
      const officialG = mapOfficialShelvesToGenres(rawGenres);
      const { genres: kwG, tags } = inferGenresAndTags(`${bareTitle} ${rawGenres.join(" ")} ${summary}`, "", `${bareTitle} ${rawGenres.join(" ")}`);
      const primaryG = officialG[0] || kwG[0] || "Littérature & Contemporain";
      const subgenres = inferFantasySubgenres(`${bareTitle} ${rawGenres.join(" ")} ${summary}`, "", bareTitle, displayAuthor)
        .filter((sg) => {
          const parents = SUBGENRE_TO_GENRE[sg] || [];
          return parents.length === 0 || parents.includes(primaryG);
        })
        .slice(0, 2);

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
        fantasy_subgenres: subgenres,
        tags: tags.slice(0, 4)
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

  return {
    upcoming,
    recent,
    tracked_authors: authorList.map((a) => ({
      name: a.canonicalName || a.name,
      raw_name: a.name,
      artist_id: a.resolvedArtistId || a.artist_id || null,
      followed: a.followed
    })),
    tracked_sagas_count: topSagas.length
  };
}
