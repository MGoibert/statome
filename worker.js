/**
 * StaTome — Point d'entrée Cloudflare Worker : assets statiques PWA, API `/api` et proxy de couvertures.
 */
import { handleApiRequest, runScheduledMaintenance } from "./api/index.js";
import { BUILD_DATABASE_URL, BUILD_GOOGLE_BOOKS_API_KEY, BUILD_RESEND_API_KEY, BUILD_RESEND_FROM } from "./build-env.js";

// Actions de lecture seule, autorisées en GET (toutes les autres exigent POST)
const READ_ONLY_ACTIONS = new Set(["bootstrap", "auth_status"]);

const API_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff"
};

// Proxy de couvertures (export Story Canvas sans « tainted canvas ») : hôtes d'images connus uniquement.
const COVER_HOSTS = new Set([
  "books.google.com", "books.googleusercontent.com", "covers.openlibrary.org", "catalogue.bnf.fr",
  "m.media-amazon.com", "images-na.ssl-images-amazon.com", "images-eu.ssl-images-amazon.com",
  "i.gr-assets.com", "images.gr-assets.com", "static.fnac-static.com", "products-images.di-static.com"
]);
const COVER_HOST_SUFFIXES = [".mzstatic.com"];
const COVER_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];
const COVER_MAX_BYTES = 5 * 1024 * 1024;

function isAllowedCoverUrl(parsed) {
  const host = parsed.hostname.toLowerCase();
  return parsed.protocol === "https:" &&
    (COVER_HOSTS.has(host) || COVER_HOST_SUFFIXES.some((s) => host.endsWith(s)));
}

async function handleCoverProxy(request, url) {
  // Réservé aux pages de l'app (les navigateurs récents envoient Sec-Fetch-Site).
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") {
    return new Response("Forbidden", { status: 403 });
  }
  let parsed;
  try {
    parsed = new URL(url.searchParams.get("url") || "");
  } catch {
    return new Response("Invalid URL", { status: 400 });
  }
  if (!isAllowedCoverUrl(parsed)) {
    return new Response("Forbidden host", { status: 403 });
  }
  const imgResp = await fetch(parsed.toString(), {
    headers: { "User-Agent": "StaTome/2.0 (cover proxy)" },
    redirect: "manual"
  }).catch(() => null);
  if (!imgResp || !imgResp.ok) {
    return new Response("Upstream error", { status: 502 });
  }
  const contentType = (imgResp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const length = Number(imgResp.headers.get("content-length") || 0);
  if (!COVER_TYPES.includes(contentType) || length > COVER_MAX_BYTES) {
    return new Response("Unsupported image", { status: 415 });
  }
  return new Response(imgResp.body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=86400",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin"
    }
  });
}

function buildEnv(env) {
  return {
    ...(env || {}),
    DATABASE_URL: (env && env.DATABASE_URL) || BUILD_DATABASE_URL || "",
    GOOGLE_BOOKS_API_KEY: (env && env.GOOGLE_BOOKS_API_KEY) || BUILD_GOOGLE_BOOKS_API_KEY || "",
    RESEND_API_KEY: (env && env.RESEND_API_KEY) || BUILD_RESEND_API_KEY || "",
    RESEND_FROM: (env && env.RESEND_FROM) || BUILD_RESEND_FROM || ""
  };
}

async function handleApi(request, env, ctx, url) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }
  // Les écritures passent toujours par POST : un simple lien ou une image ne peut jamais déclencher une action
  if (request.method !== "POST" && !READ_ONLY_ACTIONS.has(url.searchParams.get("action") || "")) {
    return new Response(JSON.stringify({ ok: false, error: "Méthode non autorisée." }), { status: 405, headers: { ...API_HEADERS, Allow: "POST" } });
  }
  const headers = {};
  request.headers.forEach((val, key) => {
    headers[key.toLowerCase()] = val;
  });
  let body = {};
  if (request.method === "POST") {
    // Taille maximale d'une requête : 1 Mo, sauf restauration de sauvegarde et import (gros volumes légitimes)
    const bulk = ["restore_backup", "import_books_batch"].includes(url.searchParams.get("action") || "");
    const maxBytes = bulk ? 25 * 1024 * 1024 : 1024 * 1024;
    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > maxBytes) {
      return new Response(JSON.stringify({ ok: false, error: "Requête trop volumineuse." }), { status: 413, headers: API_HEADERS });
    }
    try {
      const text = await request.text();
      if (text.length > maxBytes) {
        return new Response(JSON.stringify({ ok: false, error: "Requête trop volumineuse." }), { status: 413, headers: API_HEADERS });
      }
      if (text) body = JSON.parse(text);
    } catch {
      return new Response(JSON.stringify({ ok: false, error: "Requête invalide." }), { status: 400, headers: API_HEADERS });
    }
  }
  const query = Object.fromEntries(url.searchParams.entries());
  const result = await handleApiRequest({ query, headers, body, env: buildEnv(env), ctx });
  return new Response(JSON.stringify(result.data), { status: result.status || 200, headers: API_HEADERS });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/cover-proxy") {
      return handleCoverProxy(request, url);
    }
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return handleApi(request, env, ctx, url);
    }
    // Les fichiers de ./public sont servis directement par Cloudflare (en-têtes : public/_headers).
    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("StaTome Worker Active", { status: 200 });
  },

  // Cron quotidien (voir wrangler.toml) : purge des caches et compteurs expirés.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runScheduledMaintenance(buildEnv(env)));
  }
};
