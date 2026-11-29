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
    isMagazineFormat
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
