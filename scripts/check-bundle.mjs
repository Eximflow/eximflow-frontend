#!/usr/bin/env node
/**
 * #137: per-route first-load JavaScript budget, read from the production build (no terminal-table parsing).
 *
 * Next 16 (Turbopack) writes no size table, but every page has `.next/server/app/<route>/page_client-reference-manifest.js`
 * whose `entryJSFiles` lists the client chunks of the page entry and of each layout above it (a server-only page has no
 * entry of its own, only its layouts). First-load JS = gzip size of those chunks plus the shared bootstrap (`rootMainFiles` + `polyfillFiles`
 * from `.next/build-manifest.json`). A chunk shared by several entries is counted once.
 *
 *   node scripts/check-bundle.mjs [--dir .next] [--budgets perf/budgets.json]   # table, exit 1 when over budget
 *   node scripts/check-bundle.mjs --measure                                     # JSON of the measured sizes (for budgets.json)
 *
 * Budget lookup per route: `routes[route]` (stricter, e.g. "/" and "/shipments"), else `groups[<route group>]`.
 * A route in a group with no budget fails, so a new route group cannot ship unbudgeted. Deterministic: file reads only.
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

function readManifest(file, pageKey) {
  const sandbox = { globalThis: {} };
  sandbox.globalThis.__RSC_MANIFEST = {};
  runInNewContext(readFileSync(file, "utf8"), sandbox);
  const all = Object.values(sandbox.globalThis.__RSC_MANIFEST)[0];
  const entries = all?.entryJSFiles;
  if (!entries) return null;
  // The page's own entry (absent for a server-only page) plus every layout above it; error/not-found load only on failure.
  return Object.entries(entries)
    .filter(([name]) => name === `[project]/app${pageKey}` || name.endsWith("/layout"))
    .flatMap(([, files]) => files);
}

/** Measure every page route of a build. Returns [{ route, group, files, bytes }] sorted by route. */
export function measure(buildDir) {
  const routes = JSON.parse(readFileSync(join(buildDir, "app-path-routes-manifest.json"), "utf8"));
  const build = JSON.parse(readFileSync(join(buildDir, "build-manifest.json"), "utf8"));
  const shared = [...(build.rootMainFiles ?? []), ...(build.polyfillFiles ?? [])];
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
    if (!existsSync(manifest)) continue;
    const entry = readManifest(manifest, key);
    if (!entry) throw new Error(`check-bundle: no entryJSFiles for ${key} in ${manifest}`);
    const files = [...new Set([...shared, ...entry])].filter((f) => f.endsWith(".js"));
    out.push({ ...parsed, files: files.length, bytes: files.reduce((n, f) => n + size(f), 0) });
  }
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
  const results = measure(dir);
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
