/**
 * Génère `schema.sql` (documentation du schéma complet) en appliquant toutes les migrations
 * sur une base PGlite vierge.   npm run schema
 */
import fs from "node:fs";
import { installFakeNeon, TEST_CONN } from "../tests/helpers/fake-neon.js";
import { ensureSchema } from "../api/db.js";
import { LATEST_SCHEMA_VERSION } from "../api/migrations.js";

const neon = await installFakeNeon();
await ensureSchema(TEST_CONN);
const q = (sql, p) => neon.db.query(sql, p || []).then((r) => r.rows);

const tables = await q(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`);
let out = `-- StaTome — schéma PostgreSQL complet (version ${LATEST_SCHEMA_VERSION})
-- Fichier GÉNÉRÉ par \`npm run schema\` à partir de api/migrations.js : ne pas modifier à la main.
-- Les migrations s'appliquent automatiquement au démarrage du Worker (api/db.js → ensureSchema).\n`;

for (const { table_name: t } of tables) {
  const cols = await q(
    `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, [t]);
  const cons = await q(
    `SELECT conname, pg_get_constraintdef(c.oid) AS def FROM pg_constraint c
     JOIN pg_class r ON r.oid = c.conrelid WHERE r.relname = $1 ORDER BY contype, conname`, [t]);
  const lines = cols.map((c) =>
    `  ${c.column_name} ${c.data_type}${c.is_nullable === "NO" ? " NOT NULL" : ""}${c.column_default ? ` DEFAULT ${c.column_default}` : ""}`);
  for (const c of cons) lines.push(`  CONSTRAINT ${c.conname} ${c.def}`);
  out += `\nCREATE TABLE ${t} (\n${lines.join(",\n")}\n);\n`;
  const idx = await q(
    `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1
     AND indexname NOT IN (SELECT conname FROM pg_constraint) ORDER BY indexname`, [t]);
  for (const i of idx) out += `${i.indexdef};\n`;
}
fs.writeFileSync("schema.sql", out, "utf8");
neon.restore();
console.log(`schema.sql généré (${tables.length} tables, version ${LATEST_SCHEMA_VERSION})`);
