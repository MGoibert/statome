/**
 * Faux endpoint HTTP Neon (`https://<host>/sql`) adossé à PGlite (Postgres en WebAssembly).
 * Reproduit le format de réponse de Neon : `{ rows }` ou `{ results: [{ rows }] }` pour une transaction,
 * avec toutes les valeurs renvoyées en texte Postgres (booléens "t"/"f", nombres en chaîne…).
 */
import { PGlite } from "@electric-sql/pglite";

export const TEST_CONN = "postgresql://user:pass@fake-neon.test/statome";

const TEXT_TYPES = [1082, 1114, 1184]; // date, timestamp, timestamptz : laissés tels quels (texte)

function toPgText(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? "t" : "f";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  return v;
}

function textRows(result) {
  return result.rows.map((row) => {
    const out = {};
    for (const [k, v] of Object.entries(row)) out[k] = toPgText(v);
    return out;
  });
}

export async function installFakeNeon({ allowExternal = false } = {}) {
  const db = new PGlite();
  const parsers = Object.fromEntries(TEXT_TYPES.map((t) => [t, (x) => x]));
  const run = (query, params) => db.query(query, params || [], { parsers });
  const realFetch = globalThis.fetch;
  const external = [];

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith("https://fake-neon.test/sql")) {
      external.push(u);
      // Tests : aucun accès réseau. Serveur de démonstration : les vraies sources sont interrogées.
      if (allowExternal) return realFetch(url, init);
      return new Response("blocked in tests", { status: 599 });
    }
    const payload = JSON.parse(init.body);
    try {
      if (Array.isArray(payload.queries)) {
        const results = await db.transaction(async (tx) => {
          const out = [];
          for (const q of payload.queries) {
            out.push({ rows: textRows(await tx.query(q.query, q.params || [], { parsers })) });
          }
          return out;
        });
        return Response.json({ results });
      }
      return Response.json({ rows: textRows(await run(payload.query, payload.params)) });
    } catch (e) {
      return new Response(JSON.stringify({ message: e.message }), { status: 400 });
    }
  };

  return {
    db,
    query: async (q, p) => textRows(await run(q, p)),
    externalCalls: external,
    restore: () => { globalThis.fetch = realFetch; }
  };
}
