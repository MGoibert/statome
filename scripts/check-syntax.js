/** Vérifie la syntaxe de tous les fichiers JS du projet (`npm run check`). */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DIRS = ["api", "public", "scripts", "tests", "tests-e2e"];
const ROOT_FILES = ["worker.js", "inject-env.js"];
const SKIP = new Set(["public/zbar-wasm.js"]);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith(".js") && !SKIP.has(full)) out.push(full);
  }
  return out;
}

const files = [...ROOT_FILES, ...DIRS.filter((d) => fs.existsSync(d)).flatMap((d) => walk(d))];
let failed = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
  } catch (e) {
    failed++;
    console.error(`✖ ${f}\n${String(e.stderr || e.message)}`);
  }
}
console.log(`${files.length - failed}/${files.length} fichiers OK`);
process.exit(failed ? 1 : 0);
