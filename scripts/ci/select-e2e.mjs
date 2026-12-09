#!/usr/bin/env node
/**
 * What a pull request's CI has to run (#270). Maps the PR's changed files to:
 *   - `mode`: "none" (docs only), "selective" or "full"
 *   - vitest: "none" | "changed" (`vitest run --changed <base>` plus the tests that read files from disk) | "full"
 *   - e2e: the Playwright spec files to run, a `--grep` that narrows routes.spec.ts to the touched routes, the
 *     projects (desktop only, or desktop + phone when a change is layout/responsive-relevant),
 *     and the shard count.
 *
 * How a changed file reaches e2e specs:
 *   1. A changed spec runs itself. A spec that imports a changed file (e.g. print.spec → lib/print) runs.
 *   2. A source file reaches the app's pages through the import graph (app, components, lib, messages). Every
 *      page it reaches, or every page under a changed layout/loading/error file, is a touched route.
 *   3. Specs that visit a touched route's section (/shipments/[id] → any spec naming "/shipments…") run;
 *      routes.spec.ts runs only its "renders <route>" tests for the touched routes.
 *   4. English catalogues (messages/en/<ns>.json) reach the files that call useT("<ns>"); other locales reach
 *      their i18n-<locale>.spec.ts only (no other spec renders them).
 *   5. Shared shell, primitives, the API core, the Playwright config, dependencies and anything this script
 *      doesn't recognise run everything. i18n plumbing, root error/not-found files and modules the shell layout
 *      imports run the sweeps instead: every route in routes.spec, plus global, shell, f0-core and i18n-*.
 *   6. When the selection is most of the suite anyway, run everything.
 *
 * Pushes to dev/main, merge queue, the nightly run and the `ci:full` label pass --full and skip all of this.
 *
 * CLI (GitHub Actions): node scripts/ci/select-e2e.mjs --base <ref> [--full] [--github-output <file>]
 *   Prints a summary and the JSON decision; with --github-output, appends the outputs the workflow reads.
 * The pure functions below are unit-tested in scripts/__tests__/select-e2e.test.ts.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

/** Shards for the full run (both projects). Keep in sync with nothing: the workflow reads `shards` from here. */
export const FULL_SHARDS = 6;
/** Spec lines × projects one shard takes in a selective run (the full run is ~10k lines × 2 projects / 6). */
export const SHARD_WEIGHT = 3500;
/** A selection of more than this share of the spec files runs the whole suite. */
export const LARGE_SHARE = 0.6;
/** Rough spec-line weight of one routes.spec.ts route visit (axe + checks), for shard sizing. */
const ROUTE_WEIGHT = 12;

const ROUTES_SPEC = "tests/e2e/routes.spec.ts";
/** Sweeps: specs that walk the shell or many screens. Only shared shell/layout/i18n changes select them. */
export const SWEEP_SPECS = [
  "tests/e2e/global.spec.ts",
  "tests/e2e/shell.spec.ts",
  "tests/e2e/f0-core.spec.ts",
  "tests/e2e/i18n-ar.spec.ts",
  "tests/e2e/i18n-es.spec.ts",
  "tests/e2e/i18n-fr.spec.ts",
];

/** Docs: no test can depend on them. */
const DOCS = [/^docs\//, /\.md$/i, /^LICENSE/, /^\.github\/(ISSUE_TEMPLATE|PULL_REQUEST_TEMPLATE)\//, /^\.github\/pull_request_template\.md$/i, /^\.gitignore$/, /^\.vscode\//];

/** Everything e2e runs on top of: any change runs the whole e2e suite. */
const E2E_FULL = [
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^playwright\.config\.ts$/,
  /^next\.config\.ts$/,
  /^proxy\.ts$/,
  /^tsconfig\.json$/,
  /^postcss\.config\.mjs$/,
  /^\.github\/workflows\/ci\.yml$/,
  /^\.github\/actions\//,
  /^scripts\/ci\//,
  /^components\/ui\//,
  /^components\/shell\//,
  /^lib\/api\/core\//,
  /^app\/layout\.tsx$/,
  /^app\/providers\.tsx$/,
  /^app\/globals\.css$/,
  /^app\/\([^/]+\)\/layout\.tsx$/,
  /^public\//,
  // Shared e2e helpers and data next to the specs (not samples/known-issues: those belong to routes.spec).
  /^tests\/e2e\/(?!http\/)(?!samples\/)(?!known-issues\.json$)(?!.*\.spec\.ts$)[^/]+\.(ts|json)$/,
];

/** Shared layout and i18n plumbing: run the sweep specs too. */
const SWEEP_TRIGGERS = [/^lib\/i18n\//, /^lib\/theme\//, /^app\/[^/]+\.(tsx?|png|ico|svg)$/, /^app\/\([^/]+\)\/(error|not-found|loading)\.tsx$/, /^messages\/[^/]+\/(index\.ts|_meta\.json)$/];

/** No effect on mock-mode e2e: unit tests, scripts, the contract, the http-mode specs, other workflows. */
const E2E_NONE = [
  /(^|\/)__tests__\//,
  /\.test\.tsx?$/,
  /^tests\/unit\//,
  /^tests\/fixtures\//,
  /^tests\/setup\.ts$/,
  /^tests\/e2e\/http\//,
  /^scripts\/(?!ci\/)/,
  /^contracts\//,
  /^lib\/api\/schema\.d\.ts$/,
  /^vitest\.config\.mts$/,
  /^eslint\.config\.mjs$/,
  /^\.github\/(?!workflows\/ci\.yml$)(?!actions\/)/,
  /^\.env\.example$/,
];

/** Unit tests run in full when these change (vitest's own graph can't see through them). */
const VITEST_FULL = [
  /^vitest\.config\.mts$/,
  /^tests\/setup\.ts$/,
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^tsconfig\.json$/,
  /^lib\/api\/core\//,
  /^lib\/i18n\//,
  /^\.github\/workflows\/ci\.yml$/,
  /^scripts\/ci\//,
];

/** A diff line that changes responsive behaviour: breakpoint variants, media queries, viewport checks. */
const RESPONSIVE_LINE = /(^|[\s"'`{(])!?(max-)?(sm|md|lg|xl|2xl|shell|pointer-coarse|pointer-fine|portrait|landscape|print):|@media|matchMedia|useMediaQuery|innerWidth|viewportSize|setViewportSize|isPhone|phoneShell/;

const SOURCE_EXT = /\.(ts|tsx|mts|mjs|js|jsx|css|json)$/;
const RESOLVE_EXT = ["", ".ts", ".tsx", ".mts", ".mjs", ".js", ".jsx", ".json", "/index.ts", "/index.tsx", "/index.js"];

export const isDoc = (f) => DOCS.some((r) => r.test(f));
export const isSpec = (f) => /^tests\/e2e\/(?!http\/).*\.spec\.ts$/.test(f);
const any = (list, f) => list.some((r) => r.test(f));

/** app/(app)/shipments/[id]/page.tsx → /shipments/[id] (route groups vanish; private and parallel folders skip). */
export function routeOf(file) {
  if (!file.startsWith("app/")) return null;
  const parts = file.slice(4).split("/").slice(0, -1);
  if (parts.some((p) => p.startsWith("_") || p.startsWith("@"))) return null;
  const segs = parts.filter((p) => !(p.startsWith("(") && p.endsWith(")")));
  return "/" + segs.join("/");
}

const isPage = (f) => /^app\/.*\/?page\.tsx$/.test(f) || f === "app/page.tsx";
/** Next files that wrap every page beneath their folder. */
const isShellLayout = (f) => /^app\/(\([^/]+\)\/)?layout\.tsx$/.test(f);
const isWrapper = (f) => /^app\/.*\/(layout|template|loading|error|not-found)\.tsx$/.test(f);

/** Names in a `{ a, b as c, type D }` clause: [[imported, local], …]. */
function braceNames(body) {
  return body
    .split(",")
    .map((x) => x.trim().replace(/^type\s+/, ""))
    .filter(Boolean)
    .map((x) => {
      const [from, as] = x.split(/\s+as\s+/);
      return [from.trim(), (as ?? from).trim()];
    });
}

/**
 * The imports of a module: [{ spec, names, reexport }].
 *   names: the names it takes from `spec` (a Set), or "*" (default + named mix counts "default"; namespace,
 *          side-effect, dynamic and require imports take everything).
 *   reexport: for `export … from`, a Map imported name → exported name, or "*" for `export * from`; else null.
 * Barrels (components/patterns/index.ts) then pass a change on only to the modules that import its names.
 */
export function importsOf(src) {
  const out = [];
  const re =
    /\b(import|export)\s+(?:type\s+)?([^'"`;]*?)\s*from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|\bimport\s+["']([^"']+)["']|require\(\s*["']([^"']+)["']\s*\)|@import\s+["']([^"']+)["']/g;
  for (const m of src.matchAll(re)) {
    if (!m[1]) {
      out.push({ spec: m[4] ?? m[5] ?? m[6] ?? m[7], names: "*", reexport: null });
      continue;
    }
    const [, kind, clause, spec] = m;
    const brace = clause.match(/\{([^}]*)\}/);
    const pairs = brace ? braceNames(brace[1]) : [];
    if (kind === "export") {
      if (/^\*\s*$/.test(clause)) out.push({ spec, names: "*", reexport: "*" });
      else if (/^\*\s+as\s+(\w+)/.test(clause)) {
        const ns = clause.match(/^\*\s+as\s+(\w+)/)[1];
        out.push({ spec, names: "*", reexport: new Map([["*", ns]]) });
      } else out.push({ spec, names: new Set(pairs.map(([a]) => a)), reexport: new Map(pairs) });
      continue;
    }
    if (/\*\s+as\s+\w+/.test(clause)) {
      out.push({ spec, names: "*", reexport: null });
      continue;
    }
    const names = new Set(pairs.map(([a]) => a));
    const head = clause.replace(/\{[^}]*\}/, "").replace(/,/g, "").trim();
    if (head) names.add("default");
    out.push({ spec, names, reexport: null });
  }
  return out;
}

/** Resolve a specifier from `from` to a repo file in `files` (a Set), or null for packages and misses. */
export function resolveImport(spec, from, files) {
  let base;
  if (spec.startsWith("@/")) base = spec.slice(2);
  else if (spec.startsWith("./") || spec.startsWith("../")) base = posix.normalize(posix.join(posix.dirname(from), spec));
  else return null;
  for (const ext of RESOLVE_EXT) if (files.has(base + ext)) return base + ext;
  return null;
}

/** Reverse import graph: file → [{ by, names, reexport }] (see importsOf). `sources` maps repo path → content. */
export function reverseGraph(sources) {
  const files = new Set(Object.keys(sources));
  const rev = new Map();
  for (const [file, src] of Object.entries(sources)) {
    for (const imp of importsOf(src)) {
      const target = resolveImport(imp.spec, file, files);
      if (!target || target === file) continue;
      if (!rev.has(target)) rev.set(target, []);
      rev.get(target).push({ by: file, names: imp.names, reexport: imp.reexport });
    }
  }
  return rev;
}

/**
 * Every file a change to `start` can affect: walks importers. A module is affected as a whole ("*"), except
 * through re-exports, where only the re-exported names carry on; an importer is affected when it takes one of them.
 */
export function importersOf(start, rev) {
  const interest = new Map([[start, "*"]]);
  const queue = [start];
  const widen = (file, add) => {
    const cur = interest.get(file);
    if (cur === "*") return;
    let next;
    if (add === "*") next = "*";
    else {
      next = new Set(cur ?? []);
      const size = next.size;
      for (const n of add) next.add(n);
      if (cur && next.size === size) return;
    }
    interest.set(file, next);
    queue.push(file);
  };
  while (queue.length) {
    const f = queue.shift();
    const want = interest.get(f);
    for (const { by, names, reexport } of rev.get(f) ?? []) {
      const hits = want === "*" || names === "*" || [...names].some((n) => want.has(n));
      if (!hits) continue;
      if (!reexport) widen(by, "*");
      else if (reexport === "*") widen(by, want);
      else {
        const out = new Set();
        for (const [from, as] of reexport) if (from === "*" || want === "*" || want.has(from)) out.add(as);
        if (out.size) widen(by, out);
      }
    }
  }
  return [...interest.keys()];
}

/** Files that use an English catalogue namespace: useT("ns"), useTranslations("ns"), getTranslations("ns"). */
function namespaceUsers(ns, sources) {
  const names = [ns, ns.replace(/-([a-z])/g, (_, c) => c.toUpperCase())].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(?:useT|useTranslations|getTranslations|getT)\\(\\s*["'\`](?:${names.join("|")})(?:["'\`.])`);
  return Object.keys(sources).filter((f) => !isSpec(f) && re.test(sources[f]));
}

/** Sections big enough to split by their second segment: /settings/api-keys is its own section. */
export const DEEP_SECTIONS = ["settings", "ai"];

/** A route's section: "/shipments/[id]" → "shipments", "/settings/api-keys" → "settings/api-keys", "/" → "". */
export function sectionOf(route) {
  const [, first = "", second] = route.split("/");
  return DEEP_SECTIONS.includes(first) && second && !second.startsWith("[") ? `${first}/${second}` : first;
}

/**
 * The sections a spec visits, from its URL strings and URL regexes: "/shipments/EXP-0418" → "shipments",
 * "/settings/users" → "settings/users", bare "/settings" → "settings" (it may click into any settings page),
 * and "" for the home page.
 */
export function sectionsOfSpec(src) {
  const out = new Set();
  const add = (first, second) => {
    if (DEEP_SECTIONS.includes(first) && second && !second.startsWith("$")) out.add(`${first}/${second}`);
    else out.add(first);
  };
  for (const m of src.matchAll(/["'`]\/([A-Za-z0-9][\w.~-]*)(?:\/([\w.~${}-]+))?(?=[/?#"'`$])/g)) add(m[1], m[2]);
  // Regex literals in URL assertions: toHaveURL(/\/shipments\//).
  for (const m of src.matchAll(/\\\/([a-z][a-z0-9-]*)(?:\\\/([a-z][a-z0-9-]*))?/g)) add(m[1], m[2]);
  if (/(goto|toHaveURL)\(\s*["'`]\/["'`?]|path:\s*["'`]\/["'`]|url:\s*["'`]\/["'`]/.test(src)) out.add("");
  return out;
}

/** Does a spec that visits `visits` cover a route in `section`? A bare deep section covers its sub-sections. */
const covers = (visits, section) => visits.has(section) || (section.includes("/") && visits.has(section.split("/")[0]));

/** routes.spec.ts titles are "renders <url>": a --grep that keeps other specs and only the touched routes there. */
export function routesGrep(routes) {
  if (!routes.length) return "";
  const alts = [...routes].sort().map((r) => r.replace(/[.*+?^${}()|\\]/g, "\\$&").replace(/\[[^\]]+\]/g, "[^/ ]+"));
  return `^(?!.*routes\\.spec\\.ts)|routes\\.spec\\.ts renders (?:${alts.join("|")})$`;
}

/**
 * The decision. Pure: everything it reads comes in as arguments.
 *   changed: [{ file, deleted?, diff? }]  (diff: the changed lines, for the responsive check)
 *   sources: { path: content } for app/, components/, lib/, messages/ and tests/e2e specs
 *   full: true for pushes, merge queue, nightly and `ci:full`
 */
export function select({ changed, sources, full = false }) {
  const files = changed.map((c) => c.file);
  const specs = Object.keys(sources).filter(isSpec).sort();
  const result = (over) => ({
    mode: "selective",
    vitest: "changed",
    e2e: false,
    specs: [],
    grep: "",
    projects: ["desktop"],
    shards: 0,
    reasons: [],
    ...over,
  });
  const runAll = (reasons, vitest = "full") =>
    result({ mode: "full", vitest, e2e: true, projects: ["desktop", "phone"], shards: FULL_SHARDS, reasons });

  if (full) return runAll(["full run (push, merge queue, nightly or ci:full)"]);
  if (files.length === 0 || files.every(isDoc)) return result({ mode: "none", vitest: "none", reasons: ["docs only"] });

  const code = files.filter((f) => !isDoc(f));
  const vitest = code.some((f) => any(VITEST_FULL, f)) ? "full" : "changed";
  // Unit tests never reach e2e, even next to a shared component (components/ui/__tests__).
  const fullBy = code.filter((f) => !any(E2E_NONE, f) && any(E2E_FULL, f));
  if (fullBy.length) return runAll([`shared file changed: ${fullBy.slice(0, 5).join(", ")}`], vitest);

  const rev = reverseGraph(sources);
  const chosen = new Set();
  const routes = new Set();
  const reasons = [];
  let sweep = false;
  let bothProjects = false;
  const unknown = [];

  const addRoutesUnder = (dir) => {
    for (const f of Object.keys(sources)) if (isPage(f) && f.startsWith(dir)) routes.add(routeOf(f));
  };
  /** Pages, wrapped pages and specs a change to `start` reaches through imports. */
  const reach = (start) => {
    for (const f of importersOf(start, rev)) {
      if (isSpec(f)) chosen.add(f);
      else if (isPage(f)) routes.add(routeOf(f));
      else if (f !== start && isShellLayout(f)) {
        // Reached through the shell (e.g. the notification bell's API module): the shell's own specs cover it,
        // not every page the shell wraps. A change to the layout file itself runs everything (E2E_FULL).
        sweep = true;
      } else if (isWrapper(f)) addRoutesUnder(f.slice(0, f.lastIndexOf("/") + 1));
    }
  };

  for (const c of changed) {
    const f = c.file;
    if (isDoc(f)) continue;
    if ((c.diff ?? []).some((l) => RESPONSIVE_LINE.test(l)) || /\.css$/.test(f) || isWrapper(f)) bothProjects = true;
    if (any(SWEEP_TRIGGERS, f)) {
      // Imported by every page: the sweeps (every route in routes.spec, global, shell, f0-core, i18n) stand for them.
      sweep = true;
      continue;
    }
    if (isSpec(f)) {
      // Phone runs too when the spec's diff touches phone paths (isPhone, viewport); RESPONSIVE_LINE above.
      if (!c.deleted) chosen.add(f);
      continue;
    }
    if (f === "tests/e2e/known-issues.json" || f.startsWith("tests/e2e/samples/")) {
      chosen.add(ROUTES_SPEC);
      continue;
    }
    const msg = f.match(/^messages\/([^/]+)\/([^/]+)\.json$/);
    if (msg) {
      const [, locale, ns] = msg;
      const own = `tests/e2e/i18n-${locale}.spec.ts`;
      if (locale !== "en") {
        if (sources[own] !== undefined) chosen.add(own);
      } else if (ns !== "_meta") {
        for (const user of namespaceUsers(ns, sources)) reach(user);
      }
      continue;
    }
    if (any(E2E_NONE, f)) continue;
    if (c.deleted) {
      // A removed page drops its route; its importers changed too, or the build fails.
      if (isPage(f)) routes.add(routeOf(f));
      continue;
    }
    if (SOURCE_EXT.test(f) && sources[f] !== undefined) {
      reach(f);
      continue;
    }
    unknown.push(f);
  }

  if (unknown.length) return runAll([`unrecognised files: ${unknown.slice(0, 5).join(", ")}`], vitest);

  routes.delete(null);
  const sections = new Set([...routes].map(sectionOf));
  if (sections.size) {
    for (const spec of specs) {
      if (spec === ROUTES_SPEC || SWEEP_SPECS.includes(spec)) continue;
      const visits = sectionsOfSpec(sources[spec]);
      if ([...sections].some((sec) => covers(visits, sec))) chosen.add(spec);
    }
  }
  if (sweep) for (const s of [...SWEEP_SPECS, ROUTES_SPEC]) if (sources[s] !== undefined) chosen.add(s);

  const touchedRoutes = [...routes].sort();
  let grep = "";
  if (chosen.has(ROUTES_SPEC)) {
    // A sweep, or samples / known issues changed: every route in routes.spec runs.
  } else if (touchedRoutes.length && sources[ROUTES_SPEC] !== undefined) {
    chosen.add(ROUTES_SPEC);
    grep = routesGrep(touchedRoutes);
  }

  if (touchedRoutes.length) reasons.push(`routes: ${touchedRoutes.slice(0, 12).join(" ")}${touchedRoutes.length > 12 ? " …" : ""}`);
  if (sweep) reasons.push("shared layout or i18n changed: sweep specs");
  if (bothProjects) reasons.push("layout/responsive change: desktop + phone");

  const list = [...chosen].sort();
  if (list.length === 0) return result({ vitest, reasons: [...reasons, "no e2e spec reaches the change"] });
  const projects = bothProjects ? ["desktop", "phone"] : ["desktop"];
  if (list.length > specs.length * LARGE_SHARE) {
    // Most of the suite anyway: every spec, still desktop only unless the change is responsive.
    const shards = Math.max(1, Math.round((FULL_SHARDS * projects.length) / 2));
    return result({ mode: "full", vitest, e2e: true, projects, shards, reasons: [...reasons, `selection is ${list.length}/${specs.length} specs: all specs`] });
  }

  const lines = (f) => (sources[f] ?? "").split("\n").length;
  const weight =
    list.reduce((n, f) => n + (f === ROUTES_SPEC && grep ? touchedRoutes.length * ROUTE_WEIGHT : lines(f) + (f === ROUTES_SPEC ? 190 * ROUTE_WEIGHT : 0)), 0) *
    projects.length;
  const shards = Math.max(1, Math.min(FULL_SHARDS, Math.ceil(weight / SHARD_WEIGHT)));
  return result({ vitest, e2e: true, specs: list, grep, projects, shards, reasons });
}

// ---------------------------------------------------------------------------------------------------------------
// CLI: gather the inputs from git and the working tree.

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function loadSources(root) {
  const sources = {};
  for (const top of ["app", "components", "lib", "messages", "tests/e2e"]) {
    for (const abs of walk(join(root, top))) {
      const rel = abs.slice(root.length + 1).split("\\").join("/");
      if (!SOURCE_EXT.test(rel) || rel.endsWith(".d.ts")) continue;
      sources[rel] = readFileSync(abs, "utf8");
    }
  }
  return sources;
}

function changedFiles(base) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const status = git("diff", "--name-status", "--no-renames", base, "HEAD").trim();
  if (!status) return [];
  return status.split("\n").map((line) => {
    const [st, file] = line.split("\t");
    const deleted = st === "D";
    const diff = deleted
      ? []
      : git("diff", "-U0", base, "HEAD", "--", file)
          .split("\n")
          .filter((l) => /^[+-](?![+-]{2} )/.test(l));
    return { file, deleted, diff };
  });
}

function main(argv) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const full = argv.includes("--full");
  const base = arg("--base");
  const out = arg("--github-output");
  if (!full && !base) {
    console.error("usage: select-e2e.mjs --base <ref> [--full] [--github-output <file>]");
    process.exit(2);
  }
  const root = process.cwd();
  const changed = full ? [] : changedFiles(base);
  const decision = select({ changed, sources: full ? {} : loadSources(root), full });

  console.log(`changed files: ${changed.length}`);
  for (const c of changed.slice(0, 50)) console.log(`  ${c.deleted ? "D" : "M"} ${c.file}`);
  console.log(JSON.stringify(decision, null, 2));

  if (out) {
    const shardList = Array.from({ length: decision.shards }, (_, i) => i + 1);
    const lines = [
      `mode=${decision.mode}`,
      `vitest=${decision.vitest}`,
      `e2e=${decision.e2e}`,
      `specs=${decision.specs.join(" ")}`,
      `grep=${decision.grep}`,
      `projects=${decision.projects.map((p) => `--project=${p}`).join(" ")}`,
      `shards=${decision.shards}`,
      `shard_list=${JSON.stringify(shardList)}`,
    ];
    appendFileSync(out, lines.join("\n") + "\n");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
