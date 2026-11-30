/**
 * StaTome API — Classification littéraire IA (Cloudflare Workers AI Llama 3.3 70B FP8 Fast)
 * + Plan B local déterministe aligné à 100 % sur `public/shared/taxonomy.js`.
 */
import "../public/shared/taxonomy.js";

const {
  VALID_BOOK_MAIN_GENRES,
  BOOK_SUBGENRE_TO_GENRE,
  SUBGENRE_TO_GENRE,
  VALID_BOOK_TROPES_BY_CATEGORY,
  VALID_BOOK_TROPES
} = globalThis.STATOME_TAXONOMY;

export { SUBGENRE_TO_GENRE };

export function hasKeyword(text, kw) {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u").test(text);
}

function countKeyword(text, kw) {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = text.match(new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "gu"));
  return matches ? matches.length : 0;
}

/**
 * Plan B local (0 Neuron) lorsque Workers AI est indisponible ou ignoré (`skip_ai` pour les imports CSV).
 * Tous les libellés retournés sont strictement identiques à `VALID_BOOK_TROPES`.
 */
export function inferGenresAndTags(text, publisher = "", structuredText = "") {
  const combined = `${text} ${publisher}`.toLowerCase();
  const structLow = `${structuredText} ${publisher}`.toLowerCase();
  const genres = [];
  const tags = [];

  const genreRules = [
    [["magie", "magic", "sorcière", "sorcières", "sorcellerie", "witch", "dragon", "dragons", "royaume", "elfe", "sortilège", "féerique", "fae", "faë", "bragelonne", "calix", "de saxus", "mnémos", "rivka", "fantasy", "tolkien", "sanderson", "romantasy", "grimdark"], "Fantasy"],
    [["planète", "galaxie", "vaisseau", "dystopie", "dystopian", "science-fiction", "science fiction", "sci-fi", "spatial", "cyberpunk", "space opera", "robot", "androïde", "post-apo", "post-apocalyptique"], "Science-Fiction"],
    [["enquête", "meurtre", "crime", "assassin", "mystère", "mystery", "police", "policier", "roman policier", "thriller", "complot", "détective", "detective", "commissaire", "inspecteur", "polar", "suspense"], "Thriller / Polar"],
    [["amour", "romance", "amant", "passion", "romantasy", "fiancé", "séduction", "feel-good", "rom-com"], "Romance"],
    [["xviie", "xixe", "siècle", "mousquetaire", "médiéval", "historique", "historical", "antiquité", "révolution", "guerre mondiale", "history"], "Historique"],
    [["vampire", "vampires", "démon", "fantôme", "ténèbres", "horreur", "horror", "épouvante", "malédiction", "cauchemar", "paranormal", "occulte", "gothique"], "Horreur & Fantastique"],
    [["manga", "mangas", "shonen", "seinen", "shojo", "bande dessinée", "bandes dessinées", "bd", "roman graphique", "graphic novels", "comics", "webtoon", "casterman", "dargaud", "glénat", "kurokawa", "ki-oon", "pika", "kana"], "Manga / BD & Graphique"],
    [["essai", "essais", "biographie", "biography", "autobiographie", "philosophie", "philosophy", "psychologie", "psychology", "développement personnel", "self-help", "économie", "economics", "mémoires", "non-fiction", "nonfiction", "documentaire"], "Non-Fiction & Essais"],
    [["contemporain", "contemporary", "roman contemporain", "littérature contemporaine", "literary fiction", "classique", "classiques", "littérature générale"], "Littérature & Contemporain"]
  ];
  for (const [kws, label] of genreRules) {
    if (kws.some((kw) => hasKeyword(combined, kw)) && !genres.includes(label)) genres.push(label);
  }

  const tagRules = [
    { kws: ["sorcière", "sorcières", "sorcellerie", "witch", "witches", "coven"], label: "Sorciers & Sorcières", strict: true },
    { kws: ["magie", "sortilège", "magic", "alchimie"], label: "Magie", strict: false },
    { kws: ["dragon", "dragons"], label: "Dragons", strict: true },
    { kws: ["fae", "faë", "fairies"], label: "Faë", strict: true },
    { kws: ["vampire", "vampires"], label: "Vampires", strict: true },
    { kws: ["complot", "intrigue politique", "court politics", "trône"], label: "Politique & Complots", strict: false },
    { kws: ["poudlard", "hogwarts", "école de magie", "magic school"], label: "École de magie", strict: false },
    { kws: ["dark academia"], label: "Dark Academia", strict: false },
    { kws: ["enquête", "murder mystery", "détective", "detective", "policier"], label: "Enquête & Mystères", strict: false },
    { kws: ["whodunit"], label: "Whodunit", strict: false },
    { kws: ["huis clos"], label: "Huis clos", strict: false },
    { kws: ["enemies to lovers", "enemies-to-lovers"], label: "Enemies to Lovers", strict: false },
    { kws: ["found family", "famille de cœur"], label: "Found Family", strict: false },
    { kws: ["slow burn", "slow-burn"], label: "Slow Burn", strict: false },
    { kws: ["psychologique", "psychological thriller", "manipulation"], label: "Manipulation psychologique", strict: true },
    { kws: ["space opera", "planète", "galaxie", "vaisseau spatial"], label: "Exploration spatiale", strict: false },
    { kws: ["dystopie", "dystopia", "dystopian", "rébellion"], label: "Dystopie / Rébellion", strict: false },
    { kws: ["quête", "quest"], label: "Quête & Aventure", strict: false }
  ];
  for (const rule of tagRules) {
    const inStruct = rule.kws.some((kw) => hasKeyword(structLow, kw));
    const hits = rule.kws.reduce((sum, kw) => sum + countKeyword(combined, kw), 0);
    if ((inStruct || (rule.strict ? hits >= 2 : hits >= 1)) && !tags.includes(rule.label)) {
      tags.push(rule.label);
    }
  }

  return { genres: genres.slice(0, 4), tags: tags.slice(0, 5) };
}

export function inferFantasySubgenres(text = "", publisher = "", title = "", author = "") {
  const combined = `${title} ${author} ${publisher} ${text}`.toLowerCase();
  const isManga = ["manga", "mangas", "shonen", "shōnen", "seinen", "shojo", "shōjo", "josei"].some((kw) => hasKeyword(combined, kw));
  const isNonFiction = ["nonfiction", "non-fiction", "essai", "essais", "biographie", "biography", "memoir"].some((kw) => hasKeyword(combined, kw));
  const rules = [
    [["litrpg", "progression fantasy", "cultivation", "dungeon", "donjon", "will wight"], "Progression Fantasy / LitRPG"],
    [["romantasy", "romantic fantasy", "fantasy romance", "fourth wing", "yarros", "acotar", "sarah j. maas", "enemies to lovers"], "Romantasy / Romantic Fantasy"],
    [["flintlock", "powder mage", "mousquet", "mousquetaire", "lames du cardinal", "pierre pevel", "1633"], "Flintlock Fantasy / Militaire"],
    [["grimdark", "poppy war", "kuang", "abercrombie", "john gwynne", "malice", "guerre sanglante"], "Grimdark"],
    [["cozy fantasy", "cosy fantasy", "slice of life", "tranche de vie", "travis baldree", "rewitched", "lucy jane wood", "salon de thé"], "Cozy Fantasy / Tranche de vie"],
    [["retelling", "retellings", "réécriture", "fairy tale", "fairy tales"], "Contes & Réécritures (Retellings)"],
    [["fantasy of manners", "fantasy de mœurs"], "Fantasy de Mœurs (Fantasy of Manners)"],
    [["uchronie", "alternate history"], "Uchronie / Histoire Alternative"],
    [["fantasy historique", "historical fantasy", "guy gavriel kay", "jacquelyn benson"], "Fantasy Historique"],
    [["sword and sorcery", "sword & sorcery", "conan"], "Sword & Sorcery"],
    [["science fantasy", "tamsyn muir", "jemisin", "margot dessenne"], "Science Fantasy"],
    [["steampunk", "victorien"], "Steampunk"],
    [["new weird"], "New Weird"],
    [["weird west"], "Weird West / Fantasy Western"],
    [["urban fantasy", "fantastique urbain", "dresden", "patricia briggs"], "Urban Fantasy"],
    [["dark fantasy", "nécromancie", "anouck faure", "cité diaphane"], "Dark Fantasy"],
    [["epic fantasy", "high fantasy", "tolkien", "sanderson", "gwynne", "épopée"], "High / Epic Fantasy"],
    [["mythology", "mythic", "mythologie", "mythologique", "madeline miller"], "Fantasy Mythologique"],
    [["paranormal romance", "romance paranormale"], "Romance Paranormale"],
    [["magical realism", "réalisme magique"], "Réalisme Magique"],
    [["young adult fantasy", "ya fantasy", "bardugo"], "Young Adult Fantasy"],
    [["space opera", "empire galactique", "asimov", "dune"], "Space Opera"],
    [["dystopia", "dystopie", "dystopian", "post-apocalyptique", "post apocalyptic", "post-apo", "effondrement"], "Dystopie / Post-Apocalyptique"],
    [["cyberpunk", "solarpunk", "intelligence artificielle", "hacker"], "Cyberpunk / Solarpunk"],
    [["hard sf", "hard science fiction", "hard science", "astrophysique"], "Hard SF"],
    [["anticipation", "near future", "near-future"], "Anticipation / Near-Future"],
    [["time travel", "voyage temporel"], "Uchronie / Voyage temporel"],
    [["planet opera"], "Planet Opera"],
    [["aliens", "first contact", "extraterrestre"], "First Contact / Aliens"],
    [["psychological thriller", "thriller psychologique", "domestic thriller", "manipulation", "huis clos"], "Thriller Psychologique"],
    [["polar", "enquête policière", "murder mystery", "mystery thriller", "crime", "commissaire", "inspecteur", "détective", "detective"], "Polar / Enquête policière"],
    [["cosy mystery", "cozy mystery", "détective amateur", "agatha christie"], "Cosy Mystery"],
    [["roman noir", "hardboiled", "noir"], "Roman Noir / Hardboiled"],
    [["thriller historique", "historical mystery"], "Thriller Historique"],
    [["espionnage", "espionage", "espion", "géopolitique"], "Espionnage / Géopolitique"],
    [["medical thriller", "thriller scientifique", "thriller médical"], "Thriller Scientifique / Médical"],
    [["true crime"], "True Crime"],
    [["contemporary romance", "romance contemporaine", "coup de foudre", "amour moderne"], "Romance Contemporaine"],
    [["rom-com", "romantic comedy", "chick lit", "comédie romantique", "feel-good", "feel good"], "Rom-Com / Feel-Good"],
    [["dark romance"], "Dark Romance"],
    [["new adult", "sports romance", "college", "campus", "université", "colocation"], "New Adult / Campus"],
    [["historical romance", "romance historique", "regency", "régence", "bridgerton"], "Romance Historique"],
    [["classics", "classique", "littérature classique"], "Classique"],
    [["roman contemporain", "contemporary fiction", "contemporary"], "Roman Contemporain"],
    [["saga familiale", "family saga"], "Saga Familiale"],
    [["coming of age", "récit initiatique"], "Récit initiatique"],
    [["poetry", "poésie", "théâtre", "plays"], "Poésie / Théâtre"],
    [["short stories", "nouvelles"], "Nouvelles"],
    [["historical fiction", "roman historique", "mémoire historique"], "Roman Historique"],
    [["world war", "guerre mondiale", "xxe siècle"], "XXe siècle / Guerres mondiales"],
    [["medieval", "moyen âge", "antiquité", "ancient history"], "Antiquité / Moyen Âge"],
    [["horror", "horreur", "épouvante", "stephen king", "terreur"], "Horreur / Épouvante"],
    [["gothic", "gothique", "manoir", "hanté"], "Gothique"],
    [["folk horror"], "Folk Horror"],
    [["paranormal", "supernatural", "occult", "occulte"], "Paranormal / Occulte"],
    [["lovecraft", "cosmic horror"], "Cosmic Horror / Lovecraftien"],
    [["shonen", "shōnen"], "Manga (Shōnen)"],
    [["seinen"], "Manga (Seinen)"],
    [["shojo", "shōjo", "josei"], "Manga (Shōjo / Josei)"],
    ...(isManga ? [] : [
      [["bande dessinée", "franco-belge"], "Bande Dessinée Franco-Belge"],
      [["graphic novels", "graphic novel", "roman graphique"], "Roman Graphique"],
      [["comics", "comic book"], "Comics"]
    ]),
    [["webtoon", "manhwa"], "Webtoon"],
    ...(isNonFiction ? [[["history", "histoire", "civilisations"], "Histoire & Civilisations"]] : []),
    [["self help", "self-help", "personal development", "développement personnel"], "Développement Personnel"],
    [["biography", "autobiography", "memoir", "biographie", "autobiographie", "mémoires"], "Biographie / Mémoires"],
    [["psychology", "philosophy", "psychologie", "philosophie"], "Philosophie & Psychologie"],
    [["sociology", "politics", "feminism", "société", "politique", "féminisme"], "Société & Politique"],
    [["business", "economics", "finance", "économie"], "Économie & Business"],
    [["popular science", "science", "nature", "écologie"], "Sciences & Nature"]
  ];
  const detected = [];
  for (const [kws, label] of rules) {
    if (kws.some((kw) => hasKeyword(combined, kw)) && !detected.includes(label)) detected.push(label);
  }
  return detected.slice(0, 4);
}

function mapSingleShelfToGenre(s, allNormShelves = []) {
  const matchAny = (list) => list.some((kw) => s === kw || hasKeyword(s, kw));
  if (matchAny(["manga", "mangas", "bd et mangas", "comics", "graphic novels", "graphic novel", "bande dessinée", "bandes dessinées", "shonen", "seinen", "shojo", "josei", "webtoon", "manhwa", "comic book"])) {
    return "Manga / BD & Graphique";
  }
  if (matchAny(["fantasy", "romantasy", "high fantasy", "epic fantasy", "urban fantasy", "dark fantasy", "grimdark", "cozy fantasy", "fae", "magic", "dragons", "witches", "mythology", "fairy tales"])) {
    return "Fantasy";
  }
  if (matchAny(["science fiction", "science-fiction", "sci-fi", "sci fi", "dystopia", "dystopian", "space opera", "cyberpunk", "post apocalyptic", "post-apocalyptic", "time travel", "steampunk", "hard science fiction", "aliens"])) {
    return "Science-Fiction";
  }
  if (matchAny(["thriller", "mystery", "crime", "mystery thriller", "psychological thriller", "policier et suspense", "detective", "suspense", "noir", "cozy mystery", "espionage", "policier", "polar", "whodunit"])) {
    return "Thriller / Polar";
  }
  if (matchAny(["contemporary romance", "romance contemporaine", "historical romance", "romance historique", "dark romance", "paranormal romance", "romance paranormale", "romans amoureux", "new adult", "chick lit", "romantic comedy", "comédie romantique", "rom-com", "sports romance"])) {
    return "Romance";
  }
  if (s === "romance") {
    const romIdx = allNormShelves.indexOf("romance");
    const ficIdx = allNormShelves.findIndex((x) => x === "fiction" || x === "roman");
    const hasLitMarkers = allNormShelves.some((x) => ["french literature", "book club", "literary fiction", "classics"].includes(x));
    const hasDedicatedRom = allNormShelves.some((x) => ["contemporary romance", "dark romance", "historical romance", "new adult", "sports romance", "romantasy"].includes(x));
    if (ficIdx >= 0 && ficIdx < romIdx && hasLitMarkers && !hasDedicatedRom) {
      return "Littérature & Contemporain";
    }
    return "Romance";
  }
  if (matchAny(["historical fiction", "roman historique", "world war ii", "ancient history", "medieval"])) {
    return "Historique";
  }
  if (matchAny(["horror", "horreur", "épouvante", "gothic", "ghosts", "vampires", "supernatural", "occult", "paranormal", "zombies", "werewolves", "lovecraftian"])) {
    return "Horreur & Fantastique";
  }
  if (matchAny(["nonfiction", "non-fiction", "biography", "memoir", "autobiography", "self help", "self-help", "personal development", "développement personnel", "psychology", "philosophy", "business", "economics", "sociology", "politics", "essays", "popular science", "true crime", "essai", "essais", "biographie", "biographies", "mémoires"])) {
    return "Non-Fiction & Essais";
  }
  if (matchAny(["contemporary", "contemporary fiction", "literary fiction", "classics", "classic", "poetry", "plays", "short stories", "womens fiction"])) {
    return "Littérature & Contemporain";
  }
  return null;
}

export function mapOfficialShelvesToGenres(shelves = []) {
  const normShelves = shelves.map((s) => String(s || "").trim().toLowerCase()).filter(Boolean);
  if (normShelves.length === 0) return [];
  const hasAny = (list) => normShelves.some((s) => list.some((kw) => s === kw || hasKeyword(s, kw)));

  if (hasAny(["manga", "mangas", "comics", "graphic novels", "graphic novel", "bande dessinée", "bandes dessinées", "shonen", "seinen", "shojo", "josei", "webtoon", "manhwa", "comic book"])) {
    return ["Manga / BD & Graphique"];
  }
  const nonFicIdx = normShelves.findIndex((s) => ["nonfiction", "non-fiction", "biography", "memoir", "autobiography", "self help", "self-help", "essai", "essais", "biographie"].some((kw) => s === kw || hasKeyword(s, kw)));
  const ficIdx = normShelves.findIndex((s) => s === "fiction" || s === "roman" || s === "novels");
  if (nonFicIdx >= 0 && (ficIdx === -1 || nonFicIdx < ficIdx)) {
    return ["Non-Fiction & Essais"];
  }
  for (const s of normShelves) {
    const mapped = mapSingleShelfToGenre(s, normShelves);
    if (mapped) return [mapped];
  }
  if (hasAny(["fiction", "roman", "novels", "novel", "literature", "french literature", "book club", "general fiction", "drama"])) {
    return ["Littérature & Contemporain"];
  }
  return [];
}

/**
 * Classification intelligente par LLM open-source (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) sur Cloudflare Workers AI.
 */
export async function classifyBookWithWorkersAI(aiBinding, info) {
  if (!aiBinding || typeof aiBinding.run !== "function") {
    return { ok: false, reason: "no_binding" };
  }
  const title = String((info && info.title) || "").trim();
  if (!title) return { ok: false, reason: "no_title" };
  const author = String((info && info.author) || "").trim();
  const series = String((info && info.series_name) || "").trim();
  const publisher = String((info && info.publisher) || "").trim();
  const collection = String((info && info.collection) || "").trim();
  const shelves = Array.isArray(info && info.structuredLabels)
    ? info.structuredLabels.slice(0, 12).join(", ")
    : "";
  const summary = String((info && info.summary) || "").replace(/\s+/g, " ").trim().slice(0, 1400);
  const subgenreList = Object.keys(BOOK_SUBGENRE_TO_GENRE).join(" | ");
  const categorizedTropes = Object.entries(VALID_BOOK_TROPES_BY_CATEGORY)
    .map(([cat, items]) => `- ${cat}: ${items.join(" | ")}`)
    .join("\n");

  const systemPrompt =
    "Libraire expert. Utilise le titre, l'auteur, l'éditeur/collection, les tags officiels, le résumé complet et ta connaissance littéraire. Réponds en JSON STRICT uniquement.\n" +
    `Format: {"genre":"<1 genre exact>","subgenres":["<1 à 2 sous-genres exacts>"],"tropes":["<2 à 5 tropes exacts>"]}\n` +
    `Genres (1 exact): ${VALID_BOOK_MAIN_GENRES.join(" | ")}\n` +
    `Sous-genres (1-2 cohérents): ${subgenreList}\n` +
    `Tropes autorisés (2 à 5 pour une fiction ; vide uniquement pour un essai/non-fiction sans trope) :\n${categorizedTropes}\n` +
    "Règles: 1) Cœur du livre d'abord en lisant TOUT le résumé jusqu'à la fin ET les signaux éditeur/tags (ex: Mnémos/Bragelonne/De Saxus/L'Atalante/Le Bélial = Fantasy ou Science-Fiction ; Steampunk/alchimie/magie en fin de résumé = Fantasy/Steampunk). " +
    "2) En Romantasy/Romance, inclure 1-2 tropes Romance & Relations + univers. " +
    "3) Pas de Magie/Portail en horreur psychologique, pas d'Enemies to Lovers sans vrai arc amoureux, et jamais Manga / BD & Graphique pour un roman (même illustré ou collector).";

  const pubLine = publisher
    ? `Éditeur: ${publisher}${collection && collection.toLowerCase() !== publisher.toLowerCase() ? ` (Collection: ${collection})` : ""}\n`
    : (collection ? `Collection: ${collection}\n` : "");

  const userPrompt =
    `Titre: ${title}\n` +
    (author ? `Auteur: ${author}\n` : "") +
    (series ? `Saga: ${series}\n` : "") +
    pubLine +
    (shelves ? `Tags officiels: ${shelves}\n` : "") +
    (summary ? `Résumé: ${summary}` : "");

  try {
    const aiCall = aiBinding.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      max_tokens: 260,
      temperature: 0.1,
      response_format: { type: "json_object" }
    });
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ __timeout: true }), 8000));
    const resp = await Promise.race([aiCall, timeout]);
    if (!resp || resp.__timeout) return { ok: false, reason: resp && resp.__timeout ? "timeout" : "empty_resp" };

    let parsed = null;
    if (resp && typeof resp.response === "object" && resp.response !== null) {
      parsed = resp.response;
    } else {
      const rawText = typeof resp === "string"
        ? resp
        : (typeof resp.response === "string"
          ? resp.response
          : ((resp.choices && resp.choices[0] && resp.choices[0].message && resp.choices[0].message.content) || JSON.stringify(resp)));
      const jsonMatch = String(rawText).match(/\{[\s\S]*\}/);
      if (!jsonMatch) return { ok: false, reason: `no_json:${String(rawText).slice(0, 40)}` };
      parsed = JSON.parse(jsonMatch[0]);
    }
    if (!parsed || typeof parsed !== "object") return { ok: false, reason: "bad_parsed" };

    const normKey = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

    // 1. Genre principal
    const rawGenre = String(parsed.genre || "").trim();
    const matchedGenre = VALID_BOOK_MAIN_GENRES.find((g) => normKey(g) === normKey(rawGenre)) || "";

    // 2. Sous-genres (exact ou moitié autour de / et & + cohérence avec le genre parent)
    const validSubKeys = Object.keys(BOOK_SUBGENRE_TO_GENRE);
    const subByNorm = new Map(validSubKeys.map((k) => [normKey(k), k]));
    const subByPart = new Map();
    for (const k of validSubKeys) {
      const parts = k.split(/\s*[\/&]\s*/).map((p) => normKey(p.replace(/\([^)]*\)/g, ""))).filter((p) => p.length >= 4);
      for (const p of parts) {
        if (!subByPart.has(p)) subByPart.set(p, k);
      }
    }
    const rawSubs = Array.isArray(parsed.subgenres) ? parsed.subgenres : [];
    const validatedSubs = [];
    for (const s of rawSubs) {
      const nk = normKey(s);
      const exact = subByNorm.get(nk) || subByPart.get(nk) || "";
      if (!exact || validatedSubs.includes(exact)) continue;
      if (matchedGenre) {
        const parents = BOOK_SUBGENRE_TO_GENRE[exact] || [];
        if (parents.length > 0 && !parents.includes(matchedGenre)) continue;
      }
      validatedSubs.push(exact);
      if (validatedSubs.length >= 3) break;
    }

    // 3. Tropes (exact ou moitié autour de / et &)
    const tropesByNorm = new Map(VALID_BOOK_TROPES.map((t) => [normKey(t), t]));
    const tropesByPart = new Map();
    for (const t of VALID_BOOK_TROPES) {
      const parts = t.split(/\s*[\/&]\s*/).map(normKey).filter((p) => p.length >= 4);
      for (const p of parts) {
        if (!tropesByPart.has(p)) tropesByPart.set(p, t);
      }
    }
    const rawTropes = Array.isArray(parsed.tropes) ? parsed.tropes : [];
    const cleanedTropes = [];
    for (const t of rawTropes) {
      const cleanedRaw = String(t || "").replace(/^[^:]{2,35}:\s*/, "").trim();
      const nk = normKey(cleanedRaw);
      const exact = tropesByNorm.get(nk) || tropesByPart.get(nk) || "";
      if (!exact || cleanedTropes.includes(exact)) continue;
      cleanedTropes.push(exact);
      if (cleanedTropes.length >= 5) break;
    }

    if (!matchedGenre && validatedSubs.length === 0 && cleanedTropes.length === 0) {
      return { ok: false, reason: "empty_fields" };
    }
    return {
      ok: true,
      genre: matchedGenre,
      subgenres: validatedSubs,
      tropes: cleanedTropes,
      intentionalEmptyTropes: rawTropes.length === 0,
      rawTropes
    };
  } catch (e) {
    return { ok: false, reason: `err:${String((e && e.message) || e).slice(0, 60)}` };
  }
}
