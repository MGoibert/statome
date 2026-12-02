/**
 * StaTome — Accessibilité appliquée automatiquement à chaque écran affiché.
 *
 * L'interface est générée en HTML (gabarits) : plutôt que de corriger chaque gabarit un par un, ce module repasse
 * sur tout ce qui apparaît à l'écran (MutationObserver) et :
 *  - rend utilisables au clavier et annonce comme « bouton » les éléments cliquables qui n'en sont pas
 *    (cartes de livres, puces de genres…) : Tab pour les atteindre, Entrée ou Espace pour les activer ;
 *  - annonce l'état des puces à cocher (aria-pressed) ;
 *  - relie chaque <label> à son champ (VoiceOver lit « Email, champ de texte » et non « champ de texte ») ;
 *  - donne un nom aux boutons qui ne contiennent qu'une icône ou un emoji (repris de leur title) ;
 *  - annonce les groupes d'onglets comme des onglets (role="tab", aria-selected).
 * Rien ne change visuellement.
 */
(function initStaTomeA11y(root) {
  if (typeof document === "undefined") return;

  const NATIVE = "button, a, input, select, textarea, summary, label, option";
  let labelSeq = 0;

  function textOf(el) {
    return (el.textContent || "").replace(/\s+/g, " ").trim();
  }

  /** Un bouton « sans nom » : uniquement des pictogrammes (emoji, ✕, icône SVG), sans lettre ni chiffre. */
  function needsName(el) {
    if (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")) return false;
    return !/[\p{L}\p{N}]/u.test(textOf(el));
  }

  /** Le nœud lui-même (s'il correspond) et ses descendants qui correspondent. */
  function within(scope, selector) {
    const found = Array.from(scope.querySelectorAll(selector));
    if (scope.matches && scope.matches(selector)) found.unshift(scope);
    return found;
  }

  function enhance(scope) {
    if (!scope || !scope.querySelectorAll) return;

    // 1. Éléments cliquables non natifs → boutons accessibles au clavier
    for (const el of within(scope, "[onclick]")) {
      if (el.matches(NATIVE) || el.closest("svg")) continue;
      if (!el.hasAttribute("role")) el.setAttribute("role", "button");
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "0");
      if (el.classList.contains("chip-check")) el.setAttribute("aria-pressed", String(el.classList.contains("selected")));
      if (needsName(el) && el.title) el.setAttribute("aria-label", el.title);
    }

    // 2. Boutons icône sans nom : on reprend leur info-bulle
    for (const b of within(scope, "button")) {
      if (needsName(b)) {
        const name = b.title || b.getAttribute("data-label") || "";
        if (name) b.setAttribute("aria-label", name);
      }
    }

    // 3. Libellés reliés à leur champ
    for (const label of within(scope, "label:not([for])")) {
      if (label.querySelector("input, select, textarea")) continue; // champ déjà contenu dans le libellé
      let next = label.nextElementSibling;
      while (next && !next.matches("input, select, textarea") && next.tagName === "BR") next = next.nextElementSibling;
      if (!next || !next.matches("input, select, textarea")) continue;
      if (!next.id) next.id = `fld-${++labelSeq}`;
      label.htmlFor = next.id;
    }

    // 4. Groupes d'onglets
    for (const list of within(scope, '[role="tablist"]')) {
      for (const tab of list.querySelectorAll(":scope > button, :scope > .pill")) {
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", String(tab.classList.contains("active") || tab.getAttribute("aria-pressed") === "true"));
      }
    }
  }

  // Entrée / Espace activent un élément devenu « bouton » (les vrais boutons le font déjà)
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const el = e.target;
    if (!el || !el.getAttribute || el.getAttribute("role") !== "button" || el.matches(NATIVE)) return;
    e.preventDefault();
    el.click();
  });

  // On ne repasse que sur les éléments AJOUTÉS (un texte qui change, comme le chrono chaque seconde, ne coûte rien)
  const pending = new Set();
  let scheduled = false;
  const run = () => {
    scheduled = false;
    const nodes = Array.from(pending);
    pending.clear();
    for (const n of nodes) if (n.isConnected) enhance(n);
  };
  /** Une pastille ou un onglet change d'état (classe « selected » / « active ») sans être reconstruit : on met à jour l'état annoncé. */
  function refreshState(el) {
    if (el.classList.contains("chip-check") && el.getAttribute("role") === "button") {
      el.setAttribute("aria-pressed", String(el.classList.contains("selected")));
    } else if (el.getAttribute("role") === "tab") {
      el.setAttribute("aria-selected", String(el.classList.contains("active")));
    }
  }

  function onMutations(mutations) {
    for (const m of mutations) {
      if (m.type === "attributes") { refreshState(m.target); continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) pending.add(n);
    }
    if (pending.size > 0 && !scheduled) {
      scheduled = true;
      (root.requestAnimationFrame || setTimeout)(run);
    }
  }

  function start() {
    enhance(document.body);
    new MutationObserver(onMutations).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  root.STATOME_A11Y = { enhance };
})(typeof window !== "undefined" ? window : globalThis);
