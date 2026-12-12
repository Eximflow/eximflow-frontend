#!/usr/bin/env node
/**
 * Compare an HTTP-smoke run with the baseline of expected failures (docs/build/HTTP_SMOKE.md "CI").
 *
 *   node scripts/smoke-compare.mjs <run.json> <baseline.json> [section]          exit 1 on a regression
 *   node scripts/smoke-compare.mjs --init <run.json> <baseline.json> [section]   write the run's failures into the section
 *                                                                               (replaces the routes the run visited, keeps the rest)
 *
 * `run.json` is what scripts/http-smoke.mjs writes: one record per visit (or per write with --writes).
 * `baseline.json` is `{ "<section>": { "<route>": ["GET /ai/accuracy 404", ...] } }`, one section per demo subject
 * (default `demo_owner`); keys starting with `_` are notes. A route may list `@error` when its screen is expected
 * to show its error state (the main endpoint is still `// MOCK:`), or `@skipped` when it is expected to be skipped.
 *
 * Fails (exit 1) when a route has a failing call that is not in its baseline list, or shows an error state while
 * the baseline doesn't expect one (an `ok` route became `error`). Routes that improved are printed as
 * "baseline can shrink" and don't fail. A route that the run skipped (or a baseline route the run no longer has)
 * is a regression too unless the baseline marks it `@skipped`: a skip must not hide a break. Exit 2 = bad usage or unreadable file.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const ERROR_MARK = "@error";
/** The baseline expects the route to be skipped (no sample in the demo data). A skip nobody expects is a regression. */
export const SKIPPED_MARK = "@skipped";
export const DEFAULT_SECTION = "demo_owner";

/** `/api/v1/shipments/01a2…/trips?x=1` → `/api/v1/shipments/{id}/trips`: ids differ run to run. */
export function normalisePath(url) {
  return String(url ?? "")
    .split("?")[0]
    .split("/")
    .map((seg) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg) || (seg.length >= 6 && /\d/.test(seg)) ? "{id}" : seg))
    .join("/");
}

/** `GET /api/v1/x/{id} 404`. A blocked request (status 0) reads `GET /x 0`. */
export function signature(call) {
  return `${call.method} ${normalisePath(call.url)} ${call.status}`;
}

/** True when the visit shows an error state: error text, navigation error or a 4xx/5xx page response. */
export function hasErrorState(rec) {
  return Boolean(rec.errText || rec.navErr || (typeof rec.status === "number" && rec.status >= 400));
}

/** Per route: the failing-call signatures seen (all visits of the route merged), whether it showed an error, and whether it only has skipped records. */
export function summarise(run) {
  const routes = new Map();
  for (const rec of run) {
    const key = rec.route ?? rec.url;
    const cur = routes.get(key) ?? { calls: new Set(), error: false, skipped: null };
    if (rec.skipped) {
      if (cur.skipped === null) cur.skipped = String(rec.skipped);
      routes.set(key, cur);
      continue;
    }
    cur.skipped = false;
    for (const f of rec.failing ?? []) cur.calls.add(signature(f));
    if (hasErrorState(rec)) cur.error = true;
    routes.set(key, cur);
  }
  return routes;
}

const isWriteRoute = (route) => route.startsWith("write:");

export function sectionOf(baseline, section = DEFAULT_SECTION) {
  const s = baseline?.[section];
  return s && typeof s === "object" && !Array.isArray(s) ? s : {};
}

/** @returns {{ regressions: string[], improvements: string[] }} */
export function compare(run, baseline, section = DEFAULT_SECTION) {
  const expected = sectionOf(baseline, section);
  const regressions = [];
  const improvements = [];
  const seen = summarise(run);
  for (const [route, now] of [...seen].sort(([a], [b]) => a.localeCompare(b))) {
    const was = new Set(expected[route] ?? []);
    if (now.skipped) {
      if (!was.has(SKIPPED_MARK)) regressions.push(`${route}: skipped (${now.skipped}) but the baseline expects it to run`);
      continue;
    }
    if (was.has(SKIPPED_MARK)) improvements.push(`${route}: no longer skipped`);
    for (const sig of [...now.calls].sort()) {
      if (!was.has(sig)) regressions.push(`${route}: new failing call ${sig}`);
    }
    if (now.error && !was.has(ERROR_MARK)) {
      regressions.push(`${route}: ${was.size ? "now shows its error state" : "was ok, now shows its error state"}`);
    }
    for (const sig of [...was].sort()) {
      if (sig === SKIPPED_MARK) continue;
      if (sig === ERROR_MARK) {
        if (!now.error) improvements.push(`${route}: no longer shows its error state`);
      } else if (!now.calls.has(sig)) improvements.push(`${route}: ${sig} no longer fails`);
    }
  }
  // A baseline route the run doesn't have is a regression (reads and writes share a section: judge only the kind this run is).
  const runIsWrites = [...seen.keys()].some(isWriteRoute);
  for (const route of Object.keys(expected).sort()) {
    if (route.startsWith("_") || seen.has(route) || isWriteRoute(route) !== runIsWrites) continue;
    if (!(expected[route] ?? []).includes(SKIPPED_MARK)) regressions.push(`${route}: in the baseline but missing from the run`);
  }
  return { regressions, improvements };
}

/** The section a run would make: every route that has a failing call or an error state. */
export function baselineFrom(run) {
  const out = {};
  for (const [route, now] of [...summarise(run)].sort(([a], [b]) => a.localeCompare(b))) {
    if (now.skipped) {
      out[route] = [SKIPPED_MARK];
      continue;
    }
    const list = [...now.calls].sort();
    if (now.error) list.push(ERROR_MARK);
    if (list.length) out[route] = list;
  }
  return out;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function main(argv) {
  const init = argv[0] === "--init";
  const [runPath, basePath, section = DEFAULT_SECTION] = init ? argv.slice(1) : argv;
  if (!runPath || !basePath) {
    console.error("usage: smoke-compare.mjs [--init] <run.json> <baseline.json> [section]");
    return 2;
  }
  let run, baseline;
  try {
    run = readJson(runPath);
    if (!Array.isArray(run)) throw new Error(`${runPath} is not a smoke run (expected an array of visits)`);
    try {
      baseline = readJson(basePath);
    } catch (e) {
      if (!init) throw e;
      baseline = {};
    }
  } catch (e) {
    console.error(String(e.message ?? e));
    return 2;
  }
  if (init) {
    // Replace only the routes this run visited, so owner reads and owner writes can share the `demo_owner` section.
    const kept = Object.fromEntries(Object.entries(sectionOf(baseline, section)).filter(([route]) => !summarise(run).has(route)));
    baseline[section] = Object.fromEntries(Object.entries({ ...kept, ...baselineFrom(run) }).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(basePath, JSON.stringify(baseline, null, 2) + "\n");
    console.log(`baseline section "${section}": ${Object.keys(baseline[section]).length} routes written to ${basePath}`);
    return 0;
  }
  const { regressions, improvements } = compare(run, baseline, section);
  if (improvements.length) {
    console.log(`baseline can shrink (${improvements.length}):`);
    for (const line of improvements) console.log(`  ${line}`);
  }
  if (regressions.length) {
    console.error(`smoke regressions (${regressions.length}):`);
    for (const line of regressions) console.error(`  ${line}`);
    return 1;
  }
  console.log(`smoke ok: no regressions against the "${section}" baseline`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
