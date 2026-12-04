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

  /**
   * Quel tome proposer pour une série ? `issues` : les tomes enregistrés (les hors-séries ne comptent pas).
   * - un tome « En cours » : on le continue ;
   * - sinon le premier tome non lu dans l'ordre : celui que tu possèdes déjà, ou celui qui manque avant lui ;
   * - sinon le suivant du dernier enregistré.
   * `addNumber` : le tome à ajouter (d'abord un trou dans la collection, sinon le suivant).
   */
  function tomePlan(issues) {
    const list = (issues || [])
      .filter((i) => i && !i.is_hs)
      .map((i) => ({ i, n: parseFloat(String(i.number || "").replace(",", ".")) }))
      .filter((x) => !isNaN(x.n))
      .sort((a, b) => a.n - b.n);
    const owned = new Set(list.map((x) => x.n));
    const max = list.length ? Math.floor(list[list.length - 1].n) : 0;
    const gaps = [];
    for (let k = list.length ? Math.ceil(list[0].n) : 1; k <= max; k++) if (!owned.has(k)) gaps.push(k);
    const reading = list.find((x) => x.i.status === "En cours");
    const readMax = list.filter((x) => x.i.status === "Terminé").reduce((m, x) => Math.max(m, x.n), 0);
    const todo = list.find((x) => x.i.status === "À lire" || x.i.status === "Wishlist");
    let next;
    if (reading) {
      next = { kind: "continue", number: String(reading.i.number), id: reading.i.id };
    } else {
      const gap = gaps.find((k) => k > readMax);
      if (gap !== undefined && (!todo || gap < todo.n)) next = { kind: "new", number: String(gap) };
      else if (todo) next = { kind: "owned", number: String(todo.i.number), id: todo.i.id };
      else next = { kind: "new", number: String(max + 1) };
    }
    return { next, addNumber: String(gaps.length ? gaps[0] : max + 1), gaps };
  }

  const volumeNumber = (i) => parseFloat(String((i && i.number) || "").replace(",", "."));

  /** Même numéro (« 06 » et « 6 » se valent) et même nature (régulier ou hors-série). */
  function findIssue(issues, number, isSpecial = false) {
    const raw = String(number ?? "").trim().toLowerCase();
    const n = volumeNumber({ number: raw });
    const numeric = /^\d+(?:[.,]\d+)?$/.test(raw);
    return (issues || []).find((i) => i && Boolean(i.is_hs) === Boolean(isSpecial) &&
      (numeric && /^\s*\d+(?:[.,]\d+)?\s*$/.test(String(i.number)) ? volumeNumber(i) === n : String(i.number).trim().toLowerCase() === raw)) || null;
  }

  /**
   * Tomes parus d'une série : la correction manuelle prime sur le relevé du catalogue.
   * `known` : le nombre de référence (null si inconnu) ; `shown` : ce qu'on affiche (jamais moins que les tomes possédés,
   * le catalogue pouvant être en retard).
   */
  function publishedInfo(book) {
    const manual = Number(book && book.volumes_published_manual) || 0;
    const auto = Number(book && book.volumes_published) || 0;
    const known = manual || auto || null;
    const ownedMax = ((book && book.magazine_issues) || []).filter((i) => i && !i.is_hs).reduce((m, i) => Math.max(m, Math.floor(volumeNumber(i)) || 0), 0);
    return { known, shown: manual || (auto ? Math.max(auto, ownedMax) : null), source: manual ? "manual" : (auto ? "catalog" : null) };
  }

  root.STATOME_SERIES = { collapse, label, isGraphic, tomeCount, tomePlan, findIssue, publishedInfo };
})(typeof globalThis !== "undefined" ? globalThis : window);
