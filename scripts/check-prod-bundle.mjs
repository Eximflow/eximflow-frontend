#!/usr/bin/env node
/**
 * #6: a production build must not ship mock adapters or synthetic fixtures to the browser.
 * Scans every file under `.next/static` for marker strings that only exist in fixture / mock modules
 * (synthetic company names from `lib/api/parties/mock/fixtures.ts` and `lib/api/shipments/mock/fixtures.ts`,
 * plus `defineMockOp(` for unminified output). Exit 0 when none is found, 1 when any is (or no build exists).
 *
 *   node scripts/check-prod-bundle.mjs [dir]     # default .next/static
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export const MARKERS = [
  "Pennine Engineering Supplies",
  "Oceanic Meridian Container Line",
  "Rhein Chemie Handels",
  "Comercial Paulista de Especiarias",
  "Savannah Auto Parts",
  "defineMockOp(",
];

const SCANNED = /\.(js|mjs|cjs|json|html|txt|map)$/;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (SCANNED.test(name)) yield path;
  }
}

const root = process.argv[2] ?? ".next/static";
let files;
try {
  files = [...walk(root)];
} catch {
  console.error(`check-prod-bundle: ${root} not found (run a build first)`);
  process.exit(1);
}

const hits = new Map();
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const marker of MARKERS) {
    if (text.includes(marker)) hits.set(marker, [...(hits.get(marker) ?? []), relative(process.cwd(), file)]);
  }
}

if (hits.size) {
  console.error(`check-prod-bundle: mock/fixture code found in ${root}:`);
  for (const [marker, where] of hits) console.error(` - "${marker}" in ${where.length} file(s), e.g. ${where.slice(0, 3).join(", ")}`);
  process.exit(1);
}
console.log(`check-prod-bundle: OK (${files.length} files, no mock/fixture markers)`);
