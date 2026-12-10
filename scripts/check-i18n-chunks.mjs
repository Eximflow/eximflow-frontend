// After `next build`: which message catalogues ship in a route's initial client JavaScript, and how big it is (#133).
//
//   node scripts/check-i18n-chunks.mjs                 # table for the default routes; exit 1 if `/` ships a lazy namespace
//   node scripts/check-i18n-chunks.mjs /shipments /lc  # other routes (app paths; route groups are found automatically)
//
// A namespace counts as shipped when at least half of its distinctive English strings (long, plain, found in no other
// namespace) appear in the route's initial chunks: the root main files plus every synchronous chunk of the route's
// client reference manifest (half, because a few modules repeat some strings in code, e.g. lib/api/autonomy/labels.ts). Lazily imported catalogue chunks are not initial, so they don't count.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";

const ROOT = process.cwd();
const NEXT = join(ROOT, ".next");
const CORE = new Set(["common", "shell", "ui", "patterns", "auth"]);
const DEFAULT_ROUTES = ["/", "/shipments", "/sales/quotations", "/settings/company", "/letters-of-credit"];

function strings(tree, out = []) {
  for (const v of Object.values(tree)) {
    if (typeof v === "string") out.push(v);
    else strings(v, out);
  }
  return out;
}

/** The distinctive strings of each English namespace. */
function markers() {
  const dir = join(ROOT, "messages/en");
  const files = Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => [f.slice(0, -5), readFileSync(join(dir, f), "utf8")]),
  );
  const out = {};
  for (const [ns, text] of Object.entries(files)) {
    out[ns] = strings(JSON.parse(text))
      .filter((v) => v.length >= 30 && /^[\w ,.:;()?!-]+$/.test(v))
      .filter((v) => Object.entries(files).every(([other, t]) => other === ns || !t.includes(v)))
      ;
  }
  return out;
}

/** `.next/server/app/<groups>/<route>/page_client-reference-manifest.js` for an app path. */
function manifestFile(route) {
  const want = route === "/" ? [] : route.split("/").filter(Boolean);
  const walk = (dir, rest) => {
    if (!rest.length) {
      const f = join(dir, "page_client-reference-manifest.js");
      if (existsSync(f)) return f;
    }
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (!statSync(full).isDirectory()) continue;
      if (name.startsWith("(") && name.endsWith(")")) {
        const hit = walk(full, rest);
        if (hit) return hit;
      } else if (rest.length && name === rest[0]) {
        const hit = walk(full, rest.slice(1));
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(join(NEXT, "server/app"), want);
}

function initialChunks(route) {
  const file = manifestFile(route);
  if (!file) throw new Error(`no client reference manifest for ${route} (run next build first)`);
  const sandbox = { globalThis: {} };
  sandbox.globalThis = sandbox;
  runInNewContext(readFileSync(file, "utf8"), sandbox);
  const chunks = new Set(JSON.parse(readFileSync(join(NEXT, "build-manifest.json"), "utf8")).rootMainFiles.map((f) => `/_next/${f}`));
  for (const manifest of Object.values(sandbox.__RSC_MANIFEST)) {
    for (const mod of Object.values(manifest.clientModules ?? {})) if (!mod.async) mod.chunks.forEach((c) => chunks.add(c));
    for (const list of Object.values(manifest.entryJSFiles ?? {})) list.forEach((c) => chunks.add(`/_next/${c}`.replace("/_next//_next/", "/_next/")));
  }
  return [...chunks].filter((c) => c.endsWith(".js")).map((c) => join(NEXT, c.replace(/^\/_next\//, "")));
}

const routes = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_ROUTES;
const marks = markers();
let failed = false;
console.log("route                  initial JS (raw / gzip)   lazy namespaces in it");
for (const route of routes) {
  const files = initialChunks(route).filter((f) => existsSync(f));
  const text = files.map((f) => readFileSync(f, "utf8")).join("\n");
  const raw = Buffer.byteLength(text);
  const gz = gzipSync(text).length;
  const shipped = Object.entries(marks)
    .filter(([, list]) => list.length && list.filter((m) => text.includes(JSON.stringify(m))).length >= list.length / 2)
    .map(([ns]) => ns);
  const lazy = shipped.filter((ns) => !CORE.has(ns));
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  console.log(`${route.padEnd(22)} ${kb(raw).padStart(8)} / ${kb(gz).padStart(7)}        ${lazy.join(", ") || "none"}`);
  if (route === "/" && lazy.length) failed = true;
}
if (failed) {
  console.error("FAIL: / ships namespaces that should load on demand");
  process.exit(1);
}
