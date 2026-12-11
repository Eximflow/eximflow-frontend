#!/usr/bin/env node
/**
 * #137: per-route JavaScript budget, read from the production build (no terminal-table parsing).
 *
 * Next 16 removed "First Load JS" from the build output, so this script defines its own measure:
 *   route JS = gzip size of the UNIQUE .js chunks in the union of
 *     - every `entryJSFiles` entry of the route's `page_client-reference-manifest.js` (page, layouts, error, not-found;
 *       all but the global-error entry), and
 *     - `rootMainFiles` of `.next/build-manifest.json` (the shared bootstrap).
 *   `polyfillFiles` (nomodule only) are not counted. A chunk shared by several entries is counted once. Sizes are gzip
 *   (zlib default level) of the file bytes, so the number is stable for the same build. It is an upper bound on what a
 *   page loads at first paint (error/not-found chunks load only on failure), which is what a budget should guard.
 *
 *   node scripts/check-bundle.mjs [--dir .next] [--budgets perf/budgets.json]   # table, exit 1 when over budget
 *   node scripts/check-bundle.mjs --measure                                     # JSON of the measured sizes (for budgets.json)
 *
 * Budget lookup per route: `routes[route]` (stricter, e.g. "/" and "/shipments"), else `groups[<route group>]`.
 * A route in a group with no budget fails, so a new route group cannot ship unbudgeted. A missing manifest, an empty
 * `rootMainFiles` or zero measured routes fails too. Deterministic: file reads only.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";

const KB = 1024;

/** `/(app)/shipments/[id]/page` -> `{ route: "/shipments/[id]", group: "(app)" }`; null for non-pages and Next internals. */
export function parsePageKey(key) {
  if (!key.endsWith("/page") || key.startsWith("/_")) return null;
  const group = key.match(/^\/(\([^)]+\))/)?.[1] ?? "(root)";
  const route = key.replace(/\/page$/, "").replace(/\/\([^)]+\)/g, "") || "/";
  return { route, group };
}

function readManifest(file) {
  const sandbox = { globalThis: {} };
  sandbox.globalThis.__RSC_MANIFEST = {};
  runInNewContext(readFileSync(file, "utf8"), sandbox);
  return Object.values(sandbox.globalThis.__RSC_MANIFEST)[0]?.entryJSFiles ?? null;
}

const NEED_BUILD = "run a production build first (pnpm build)";

/** Measure every page route of a build. Returns [{ route, group, files, bytes }] sorted by route. */
export function measure(buildDir) {
  const need = (file) => {
    if (!existsSync(file)) throw new Error(`${file} not found: ${NEED_BUILD}`);
    return JSON.parse(readFileSync(file, "utf8"));
  };
  const routes = need(join(buildDir, "app-path-routes-manifest.json"));
  const shared = need(join(buildDir, "build-manifest.json")).rootMainFiles ?? [];
  if (!shared.length) throw new Error(`rootMainFiles is missing or empty in ${buildDir}/build-manifest.json: ${NEED_BUILD}`);
  const sizes = new Map();
  const size = (rel) => {
    if (!sizes.has(rel)) sizes.set(rel, gzipSync(readFileSync(join(buildDir, rel))).length);
    return sizes.get(rel);
  };
  const out = [];
  for (const key of Object.keys(routes)) {
    const parsed = parsePageKey(key);
    if (!parsed) continue;
    const manifest = join(buildDir, "server/app", `${key}_client-reference-manifest.js`);
    if (!existsSync(manifest)) throw new Error(`no client reference manifest for ${key} (${manifest}): ${NEED_BUILD}`);
    const entries = readManifest(manifest);
    if (!entries) throw new Error(`no entryJSFiles in ${manifest}`);
    const chunks = Object.entries(entries)
      .filter(([name]) => !name.endsWith("/global-error"))
      .flatMap(([, files]) => files);
    const files = [...new Set([...shared, ...chunks])].filter((f) => f.endsWith(".js"));
    out.push({ ...parsed, files: files.length, bytes: files.reduce((n, f) => n + size(f), 0) });
  }
  if (!out.length) throw new Error(`no page routes measured in ${buildDir}: ${NEED_BUILD}`);
  return out.sort((a, b) => a.route.localeCompare(b.route));
}

/** Compare measurements with budgets (KB, gzip). Returns [{ route, group, kb, budget, source, status }]. */
export function evaluate(results, budgets) {
  return results.map((r) => {
    const kb = r.bytes / KB;
    const own = budgets.routes?.[r.route];
    const budget = own ?? budgets.groups?.[r.group];
    const source = own !== undefined ? "route" : r.group;
    const status = budget === undefined ? "nobudget" : kb > budget ? "over" : "ok";
    return { route: r.route, group: r.group, kb, budget, source, status };
  });
}

export function formatTable(rows) {
  const w = Math.max(5, ...rows.map((r) => r.route.length));
  const line = (r) =>
    `${r.route.padEnd(w)}  ${r.group.padEnd(8)}  ${r.kb.toFixed(1).padStart(8)} KB  ${(r.budget === undefined ? "-" : `${r.budget} KB`).padStart(8)}  ${r.status === "ok" ? "ok" : r.status === "over" ? "OVER BUDGET" : "NO BUDGET"}`;
  return [`${"route".padEnd(w)}  ${"group".padEnd(8)}  ${"first-load".padStart(11)}  ${"budget".padStart(8)}`, ...rows.map(line)].join("\n");
}

function main(argv) {
  const arg = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
  const dir = arg("--dir", ".next");
  if (!existsSync(join(dir, "build-manifest.json"))) {
    console.error(`check-bundle: ${dir}/build-manifest.json not found (run a production build first)`);
    process.exit(1);
  }
  let results;
  try {
    results = measure(dir);
  } catch (e) {
    console.error(`check-bundle: ${e.message}`);
    process.exit(1);
  }
  if (argv.includes("--measure")) {
    console.log(JSON.stringify(results.map((r) => ({ ...r, kb: Number((r.bytes / KB).toFixed(1)) })), null, 1));
    return;
  }
  const budgets = JSON.parse(readFileSync(arg("--budgets", join(dirname(fileURLToPath(import.meta.url)), "../perf/budgets.json")), "utf8"));
  const rows = evaluate(results, budgets);
  console.log(formatTable(rows));
  const bad = rows.filter((r) => r.status !== "ok");
  console.log(`\n${rows.length} routes, ${bad.length} over budget or unbudgeted (gzip KB, measured on ${budgets.measuredAt?.commit ?? "?"})`);
  if (bad.length) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
