/**
 * StaTome — Source unique de vérité de la taxonomie littéraire (Front + API Worker)
 * Partagé entre le navigateur (`public/`) et le backend Cloudflare Worker (`api/`).
 *
 * Règle importante : aucun libellé de genre, sous-genre ou trope ne doit contenir de virgule (`,`),
 * car la virgule sert de séparateur de stockage dans les champs texte/listes.
 */
(function initStaTomeTaxonomy(root) {
  const STATUS_COLORS = {
    "En cours": "#38BDF8",
    "Bibliothèque": "#818CF8",
    "Wishlist": "#F472B6",
    "Terminé": "#34D399",
    "DNF": "#EF4444"
  };

  const BOOK_STATUSES = ["Bibliothèque", "En cours", "Terminé", "Wishlist", "DNF"];

  const BOOK_FORMATS = [
    "Poche",
    "Broché",
    "Relié / Collector",
    "Numérique (E-book)",
    "Livre Audio",
    "Série Manga / BD / Comics",
    "Magazine / Revue"
  ];

  const FRENCH_MONTHS = [
    "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
    "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"
  ];

  const GENRE_TAXONOMY = {
    "Fantasy": [
      "High / Epic Fantasy",
      "Dark Fantasy",
      "Grimdark",
      "Romantasy / Romantic Fantasy",
      "Cozy Fantasy / Tranche de vie",
      "Flintlock Fantasy / Militaire",
      "Progression Fantasy / LitRPG",
      "Urban Fantasy",
      "Fantasy Historique",
      "Uchronie / Histoire Alternative",
      "Contes & Réécritures (Retellings)",
      "Fantasy de Mœurs (Fantasy of Manners)",
      "Sword & Sorcery",
      "Science Fantasy",
      "Fantasy Mythologique",
      "Réalisme Magique",
      "Fantasy Humoristique",
      "Steampunk",
      "New Weird",
      "Weird West / Fantasy Western",
      "Romance Paranormale",
      "Young Adult Fantasy",
      "Exploration & Aventure",
      "Dystopie / Post-Apocalyptique",
      "Fantasy Classique"
    ],
    "Science-Fiction": [
      "Space Opera",
      "Dystopie / Post-Apocalyptique",
      "Cyberpunk / Solarpunk",
      "Hard SF",
      "Anticipation / Near-Future",
      "Uchronie / Voyage temporel",
      "Planet Opera",
      "First Contact / Aliens",
      "Science Fantasy",
      "Steampunk",
      "SF Humoristique"
    ],
    "Thriller / Polar": [
      "Thriller Psychologique",
      "Polar / Enquête policière",
      "Cosy Mystery",
      "Roman Noir / Hardboiled",
      "Thriller Historique",
      "Espionnage / Géopolitique",
      "Thriller Scientifique / Médical",
      "True Crime"
    ],
    "Romance": [
      "Romance Contemporaine",
      "Rom-Com / Feel-Good",
      "Dark Romance",
      "New Adult / Campus",
      "Romance Historique",
      "Romantasy / Romantic Fantasy",
      "Romance Paranormale",
      "Slow Burn / Found Family"
    ],
    "Littérature & Contemporain": [
      "Roman Contemporain",
      "Classique",
      "Feel-Good / Tranche de vie",
      "Saga Familiale",
      "Drame / Émotion",
      "Littérature Étrangère",
      "Récit initiatique",
      "Poésie / Théâtre",
      "Nouvelles"
    ],
    "Historique": [
      "Roman Historique",
      "Biographie Historique",
      "Antiquité / Moyen Âge",
      "XVIIe - XIXe siècle",
      "XXe siècle / Guerres mondiales",
      "Saga Historique",
      "Romance Historique",
      "Fantasy Historique"
    ],
    "Horreur & Fantastique": [
      "Horreur / Épouvante",
      "Gothique",
      "Fantastique",
      "Paranormal / Occulte",
      "Folk Horror",
      "Cosmic Horror / Lovecraftien",
      "Survival / Thriller Horrifique"
    ],
    "Manga / BD & Graphique": [
      "Manga (Shōnen)",
      "Manga (Seinen)",
      "Manga (Shōjo / Josei)",
      "Bande Dessinée Franco-Belge",
      "Roman Graphique",
      "Webtoon",
      "Comics"
    ],
    "Non-Fiction & Essais": [
      "Histoire & Civilisations",
      "Développement Personnel",
      "Sciences & Nature",
      "Philosophie & Psychologie",
      "Société & Politique",
      "Biographie / Mémoires",
      "Art / Culture & Pop-Culture",
      "Économie & Business",
      "True Crime"
    ],
    "Presse & Magazines": [
      "Sciences & Tech",
      "Actualité & Société",
      "Histoire & Géographie",
      "Culture / Arts & Cinéma",
      "Littérature & Critique",
      "BD & Humour",
      "Pop Culture & Jeux vidéo",
      "Lifestyle / Cuisine & Voyage",
      "Nature / Sport & Santé"
    ]
  };

  const MAIN_GENRES = Object.keys(GENRE_TAXONOMY);
  const VALID_BOOK_MAIN_GENRES = MAIN_GENRES.filter((g) => g !== "Presse & Magazines");
  const ALL_SUBGENRES = Array.from(new Set(Object.values(GENRE_TAXONOMY).flat()));

  // Table inversée Sous-genre -> Genres parents autorisés (générée dynamiquement : zéro divergence possible)
  const SUBGENRE_TO_GENRE = {};
  const BOOK_SUBGENRE_TO_GENRE = {};
  for (const [genre, subs] of Object.entries(GENRE_TAXONOMY)) {
    for (const sg of subs) {
      if (!SUBGENRE_TO_GENRE[sg]) SUBGENRE_TO_GENRE[sg] = [];
      if (!SUBGENRE_TO_GENRE[sg].includes(genre)) SUBGENRE_TO_GENRE[sg].push(genre);
      if (genre !== "Presse & Magazines") {
        if (!BOOK_SUBGENRE_TO_GENRE[sg]) BOOK_SUBGENRE_TO_GENRE[sg] = [];
        if (!BOOK_SUBGENRE_TO_GENRE[sg].includes(genre)) BOOK_SUBGENRE_TO_GENRE[sg].push(genre);
      }
    }
  }

  const VALID_BOOK_TROPES_BY_CATEGORY = {
    "Fantasy & Imaginaire": [
      "Magie", "Sorciers & Sorcières", "École de magie", "Dragons", "Faë", "Vampires",
      "Loups-garous / Métamorphes", "Dieux & Mythologie", "Contes & Folklore", "Élu / Prophétie",
      "Quête & Aventure", "Royauté & Cour", "Politique & Complots", "Guerre & Batailles",
      "Tournoi / Épreuves", "Portail / Autre monde", "Pirates / Maritime", "Objets magiques", "Nécromancie"
    ],
    "Romance & Relations": [
      "Enemies to Lovers", "Friends to Lovers", "Slow Burn", "Found Family", "Grumpy x Sunshine",
      "Forced Proximity", "Fake Dating", "Amour interdit", "Triangle amoureux", "Seconde chance",
      "Mariage arrangé", "Âmes sœurs", "Rivalité", "Amitié forte"
    ],
    "Polar / Thriller / Suspense": [
      "Enquête & Mystères", "Whodunit", "Huis clos", "Secrets de famille", "Tueur en série",
      "Disparition", "Vengeance", "Braquage / Heist", "Espionnage", "Manipulation psychologique",
      "Narrateur non fiable", "Cold Case", "Survie"
    ],
    "Science-Fiction & Dystopie": [
      "Exploration spatiale", "Empire galactique", "Premier contact / Aliens", "Intelligence Artificielle",
      "Voyage dans le temps", "Multivers", "Dystopie / Rébellion", "Post-Apocalyptique",
      "Écologie / Nature", "Cyberpunk / Transhumanisme"
    ],
    "Horreur, Personnages & Ambiances": [
      "Dark Academia", "Maison hantée / Fantômes", "Occulte / Malédiction", "Folie & Paranoïa",
      "Monstres & Créatures", "Anti-héros", "Rédemption", "Récit initiatique", "Double temporalité",
      "Humour / Satire", "Cozy / Réconfortant", "Drame familial", "Fresque familiale",
      "Mémoire & Histoire", "Société & Engagement"
    ]
  };

  const VALID_BOOK_TROPES = Object.values(VALID_BOOK_TROPES_BY_CATEGORY).flat();

  function getSubgenresForGenres(genresInput, currentSubgenres = []) {
    const rawList = Array.isArray(genresInput)
      ? genresInput
      : String(genresInput || "").split(",").map((s) => s.trim()).filter(Boolean);
    const pool = new Set();
    for (const g of rawList) {
      const gLow = g.toLowerCase();
      for (const [mainG, subs] of Object.entries(GENRE_TAXONOMY)) {
        if (mainG.toLowerCase() === gLow || mainG.toLowerCase().includes(gLow) || gLow.includes(mainG.toLowerCase().split(" ")[0])) {
          subs.forEach((s) => pool.add(s));
        }
      }
    }
    if (pool.size === 0) {
      GENRE_TAXONOMY["Fantasy"].forEach((s) => pool.add(s));
    }
    (currentSubgenres || []).forEach((s) => {
      if (s) pool.add(s);
    });
    return Array.from(pool);
  }

  function normalizeBookStatus(status) {
    const s = String(status || "").trim();
    if (s === "À acheter") return "Wishlist";
    return BOOK_STATUSES.includes(s) ? s : "Bibliothèque";
  }

  root.STATOME_TAXONOMY = {
    STATUS_COLORS,
    BOOK_STATUSES,
    BOOK_FORMATS,
    FRENCH_MONTHS,
    GENRE_TAXONOMY,
    MAIN_GENRES,
    VALID_BOOK_MAIN_GENRES,
    ALL_SUBGENRES,
    SUBGENRE_TO_GENRE,
    BOOK_SUBGENRE_TO_GENRE,
    VALID_BOOK_TROPES_BY_CATEGORY,
    VALID_BOOK_TROPES,
    getSubgenresForGenres,
    normalizeBookStatus
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
