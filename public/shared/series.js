/**
 * StaTome — Tomes et séries : deux unités de compte.
 *
 * Une série manga / BD « dépliée » (expandBooksForStats) devient un livre par tome. Selon la question posée :
 *  - quantité / effort (livres lus, pages, temps, objectif) → on compte les TOMES ;
 *  - goûts et répartitions (genres, tropes, formats, pays, notes, podium, auteurs) → on compte la SÉRIE UNE FOIS.
 * `collapse()` regroupe les tomes d'une même série en une seule entrée ; les livres ordinaires passent tels quels.
 *
 * Fonctions pures, partagées par les Stats, les stories et l'ADN.
 */
(function initStaTomeSeries(root) {
  /** Livre graphique (manga, BD, comics) : format ou genre. */
  function isGraphic(b) {
    const f = String((b && b.format) || "");
    const genres = Array.isArray(b && b.genres) ? b.genres : [];
    return /manga|bd|comics/i.test(f) || genres.includes("Manga / BD & Graphique") || Boolean(b && b.is_expanded_tome);
  }

  const mean = (vals) => (vals.length > 0 ? vals.reduce((a, v) => a + v, 0) / vals.length : null);

  /**
   * @param {Array} books livres, tomes de séries déjà dépliés (`is_expanded_tome`, `parent_book_id`)
   * @returns {Array} un élément par série (`tome_count` = nombre de tomes regroupés) et par livre ordinaire
   */
  function collapse(books) {
    const out = [];
    const groups = new Map();
    for (const b of books || []) {
      if (!b || !b.is_expanded_tome || b.parent_book_id === undefined || b.parent_book_id === null) {
        out.push(b);
        continue;
      }
      const key = String(b.parent_book_id);
      if (!groups.has(key)) {
        const entry = { _tomes: [], _pos: out.length };
        groups.set(key, entry);
        out.push(entry); // place provisoire, remplacée ci-dessous
      }
      groups.get(key)._tomes.push(b);
    }
    return out.map((item) => {
      if (!item || !item._tomes) return item;
      const tomes = item._tomes;
      const first = tomes[0];
      const own = tomes.map((t) => Number(t.rating_global)).filter((r) => r > 0);
      const seriesRating = Number(first.series_rating) > 0 ? Number(first.series_rating) : null;
      const finished = tomes.map((t) => String(t.finished_at || "")).filter(Boolean).sort();
      return {
        ...first,
        id: first.parent_book_id,
        title: first.parent_title || first.series_name || first.title,
        is_expanded_tome: false,
        is_series: true,
        tome_count: tomes.length,
        page_count: tomes.reduce((a, t) => a + Number(t.page_count || 0), 0),
        // Une seule note par série : moyenne des notes propres aux tomes, sinon la note de la série elle-même
        rating_global: own.length > 0 ? Math.round(mean(own) * 100) / 100 : seriesRating,
        finished_at: finished.length > 0 ? finished[finished.length - 1] : null
      };
    });
  }

  /** Libellé pour une bulle : « One Piece · 12 tomes » pour une série, le titre sinon. */
  function label(b) {
    return b && b.tome_count > 1 ? `${b.title} · ${b.tome_count} tomes` : String(b && b.title ? b.title : "");
  }

  /** Nombre de tomes de séries manga / BD dans une liste de livres dépliés. */
  function tomeCount(books) {
    return (books || []).filter((b) => b && b.is_expanded_tome).length;
  }

  root.STATOME_SERIES = { collapse, label, isGraphic, tomeCount };
})(typeof globalThis !== "undefined" ? globalThis : window);
