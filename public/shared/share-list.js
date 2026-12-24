/**
 * StaTome — Liste de livres à partager (message, mail, notes…) : texte brut, sans emoji.
 *
 * Fonctions pures (aucun accès au DOM ni à l'état global) : `STATOME_SHARE.buildListText(books, options)`.
 * Rien de personnel n'est écrit : ni avis, ni notes, ni prêts, ni prix payé.
 */
(function initStaTomeShare(root) {
  /** Priorité d'un livre : 1 haute, 2 normale, 3 basse. Seule la wishlist en a une ; les autres livres sont « normaux ». */
  function priorityOf(book) {
    if (!book || book.status !== "Wishlist") return 2;
    const p = Number(book.wish_priority);
    return p === 1 || p === 3 ? p : 2;
  }

  const PRIORITY_GROUPS = { 1: "En priorité", 2: "Aussi", 3: "Plus tard" };
  const PRIORITY_NAMES = { 1: "Haute", 2: "Normale", 3: "Basse" };

  const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
  const text = (v) => String(v == null ? "" : v).trim();
  const volumeOf = (b) => (b.series_volume === null || b.series_volume === undefined || b.series_volume === "" ? Infinity : Number(b.series_volume));
  const norm = (s) => text(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const sagaOf = (b) => text(b.series_name) || text(b.title);
  // Auteurs rangés par nom de famille (dernier mot) : « Christelle Dabos » avant « Margot Dessenne »
  const surname = (b) => { const w = text(b.author).split(/\s+/); return w[w.length - 1] || ""; };
  const byAuthor = (a, b) => collator.compare(surname(a), surname(b)) || collator.compare(text(a.author), text(b.author)) || collator.compare(sagaOf(a), sagaOf(b)) || volumeOf(a) - volumeOf(b) || collator.compare(text(a.title), text(b.title));

  const SORTS = {
    author: byAuthor,
    title: (a, b) => collator.compare(text(a.title), text(b.title)),
    series: (a, b) => collator.compare(sagaOf(a), sagaOf(b)) || volumeOf(a) - volumeOf(b) || collator.compare(text(a.title), text(b.title)),
    recent: (a, b) => Number(b.id) - Number(a.id),
    priority: (a, b) => priorityOf(a) - priorityOf(b) || byAuthor(a, b)
  };

  /** Livres triés ; l'ordre « priority » range d'abord les envies hautes, puis les normales, puis les basses. */
  function sortBooks(books, sort = "author") {
    return [...(books || [])].sort(SORTS[sort] || SORTS.author);
  }

  /** « 3 » ou « 2,5 » : numéro de tome lisible. */
  function volumeLabel(v) {
    const n = Number(v);
    return Number.isFinite(n) ? String(n).replace(".", ",") : text(v);
  }

  /**
   * Une ligne : « Titre — Auteur (Saga, T.2) » puis, si demandés, « · Éditeur · poche · ISBN … · 352 p. ».
   * `details` : { publisher, isbn, format, pages } (booléens).
   */
  function bookLine(book, details = {}) {
    const title = text(book.title) || "Sans titre";
    const author = text(book.author);
    const hasAuthor = author && !/^auteur inconnu$/i.test(author);
    const series = text(book.series_name) && norm(book.series_name) !== norm(title) ? text(book.series_name) : "";
    const hasVolume = book.series_volume !== null && book.series_volume !== undefined && book.series_volume !== "" && Number(book.series_volume) > 0;
    const inParens = [series, hasVolume ? `T.${volumeLabel(book.series_volume)}` : ""].filter(Boolean).join(", ");
    const extras = [];
    if (details.publisher && text(book.publisher)) extras.push(text(book.publisher));
    if (details.format && text(book.format)) extras.push(text(book.format).toLowerCase());
    if (details.isbn && text(book.isbn)) extras.push(`ISBN ${text(book.isbn)}`);
    if (details.pages && Number(book.page_count) > 0) extras.push(`${Number(book.page_count)} p.`);
    return `${title}${hasAuthor ? ` — ${author}` : ""}${inParens ? ` (${inParens})` : ""}${extras.length > 0 ? ` · ${extras.join(" · ")}` : ""}`;
  }

  /**
   * Texte complet à coller.
   * @param {Array} books livres choisis
   * @param {object} o { heading, sort, style, details, intro, footer }
   *   style : "dash" (tirets), "numbered" (1. 2. 3.) ou "checkbox" (☐) ; sort : author | title | series | recent | priority
   * @returns {{ text: string, count: number, grouped: boolean }}
   */
  function buildListText(books, o = {}) {
    const list = sortBooks(books, o.sort || "author");
    const style = ["numbered", "checkbox"].includes(o.style) ? o.style : "dash";
    // Titres de groupe seulement si l'ordre est « priorité » et qu'il existe au moins deux niveaux
    const levels = new Set(list.map(priorityOf));
    const grouped = o.sort === "priority" && levels.size >= 2;
    let n = 0;
    const lineOf = (b) => {
      n++;
      const mark = style === "numbered" ? `${n}. ` : (style === "checkbox" ? "☐ " : "- ");
      return `${mark}${bookLine(b, o.details || {})}`;
    };
    const parts = [];
    if (text(o.intro)) parts.push(text(o.intro));
    const count = list.length;
    parts.push(`${text(o.heading) || "Ma liste"} — ${count} livre${count > 1 ? "s" : ""}`);
    if (grouped) {
      for (const level of [1, 2, 3]) {
        const inLevel = list.filter((b) => priorityOf(b) === level);
        if (inLevel.length > 0) parts.push([PRIORITY_GROUPS[level], ...inLevel.map(lineOf)].join("\n"));
      }
    } else if (count > 0) {
      parts.push(list.map(lineOf).join("\n"));
    }
    if (o.footer) parts.push("Liste faite avec StaTome (statome.com)");
    return { text: parts.join("\n\n"), count, grouped };
  }

  root.STATOME_SHARE = { priorityOf, sortBooks, bookLine, buildListText, PRIORITY_GROUPS, PRIORITY_NAMES };
})(typeof globalThis !== "undefined" ? globalThis : window);
