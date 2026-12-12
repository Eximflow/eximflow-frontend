#!/usr/bin/env node
/**
 * HTTP-mode smoke (docs/build/HTTP_SMOKE.md): visit every route against the real backend as one demo subject and
 * record each failing API call (status >= 400 or blocked), console errors and error states. Ids for dynamic routes
 * come from the API (the seeded demo); entities the backend doesn't have yet keep the mock samples (expected 404).
 *
 *   NEXT_PUBLIC_API_MODE=http NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1 pnpm dev --port 3098
 *   node scripts/http-smoke.mjs demo_owner smoke-owner.json [routeRegex]
 *   node scripts/http-smoke.mjs demo_owner smoke-writes.json --writes     (API only, no browser: the key writes)
 *
 * `--writes` creates a party, product, enquiry and quotation, requests and decides the margin approval, uploads a
 * PDF to a shipment and adds a comment and a task. Each write is checked by status and by finding the record in its
 * list afterwards. In CI, scripts/smoke-compare.mjs judges the JSON against docs/build/smoke-baseline.json.
 *
 * Env: SMOKE_BASE (default http://localhost:3098), SMOKE_API (http://localhost:8000), CONC (parallel pages, 4).
 * The API must allow the app's origin (CORS_ORIGINS).
 */
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { chromium } from "@playwright/test";

const ROOT = process.cwd();
const WRITES = process.argv.includes("--writes");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const subject = args[0] ?? "demo_owner";
const out = args[1] ?? "smoke.json";
const filter = args[2] ? new RegExp(args[2]) : null;
const BASE = process.env.SMOKE_BASE ?? "http://localhost:3098";
const API = process.env.SMOKE_API ?? "http://localhost:8000";

async function list(path) {
  const res = await fetch(`${API}/api/v1${path}`, { headers: { Authorization: "Bearer fake:org_demo_meridian:demo_owner" } });
  if (!res.ok) return [];
  const body = await res.json();
  return Array.isArray(body) ? body : (body.items ?? []);
}
const first = async (path) => (await list(path))[0]?.id ?? null;
const ships = await list("/shipments?limit=100");
const SHIP = (ships.find((s) => s.ref === "EXP-0418") ?? ships[0])?.id;
const SHIP_REF = (ships.find((s) => s.ref === "EXP-0418") ?? ships[0])?.ref;
if (WRITES) {
  const { runWrites } = await import("./http-smoke-writes.mjs");
  const results = await runWrites({ api: API, subject, shipmentId: SHIP });
  writeFileSync(out, JSON.stringify(results, null, 2));
  console.log(`done ${results.length} writes, ${results.filter((r) => r.failing?.length).length} failed`);
  process.exit(0);
}
const PARTY = await first("/parties?limit=1");
const found = {
  "/shipments/[id]": [SHIP, SHIP_REF],
  "/parties/[id]": [PARTY],
  "/parties/[id]/[tab]": [`${PARTY}/bank`, `${PARTY}/contacts`],
  "/products/[id]": [await first("/products?limit=1")],
  "/documents/[id]": [await first("/documents?limit=1")],
  "/payments/invoices/[id]": [await first("/invoices?limit=1")],
  "/sales/orders/[id]": [await first("/orders/sales-orders?limit=1")],
  "/sales/quotations/[id]": [await first("/orders/quotations?limit=1")],
  "/sales/enquiries/[id]": [await first("/orders/requirements?limit=1")],
  "/customs/jobs/[shipmentId]": [SHIP],
  "/customs/[id]": [await first("/customs-declarations?limit=1")],
  "/letters-of-credit/[id]": [await first("/letters-of-credit?limit=1")],
  "/bank-submissions/[id]": [await first("/bank-submissions?limit=1")],
  "/price-lists/[id]": [await first("/price-lists?limit=1")],
  "/purchasing/orders/[id]": [await first("/orders/purchase-orders?limit=1")],
  "/settings/ai/skills/[id]": [await first("/skills?limit=1")],
  "/cases/[id]": [await first("/cases?limit=1")],
};
const SAMPLES = {
  "/settings/templates/[type]": ["CI"],
  "/reports/[key]": ["order-book", "shipments", "ageing", "realisation"],
  "/reports/dashboards/[id]": ["72646200-0000-4000-8000-000000000001"],
  "/ai/desks/[desk]": ["logistics"],
  "/ai/desks/cases/[caseId]": ["dc000000-0000-4000-8000-0000000001a2"],
  "/ai/activity/[runId]": ["e3000000-0000-4000-8000-000000000009"],
  "/claims/[id]": ["0190f0d4-6000-7000-9000-000000000005"],
  "/s/[token]": ["Rw7kQm2pX9vLc4Hn8sT3bZ6yJd5fGa2E"],
  "/portal/shipments/[id]": ["0190f0d4-2000-7000-9000-000000000002"],
  "/portal/purchase-orders/[id]": ["0190f0d4-9200-7000-9000-000000000001"],
  "/stock/lots/[id]": ["00000064-0000-7000-8000-000000000001"],
  "/licences/[id]": ["00000000-0000-4000-8022-000000000001"],
  "/document-sets/[id]": ["5eb46ce9-7f71-4e14-8077-f7d370a06326"],
  // No demo rows yet for these: the mock sample stands in (a handled 404).
  "/customs/[id]": ["ead62469-e4b6-40ba-8e06-573f7da55dd0"],
  "/letters-of-credit/[id]": ["35a94d04-8afe-4053-8bd0-ed5af77f89d1"],
  "/bank-submissions/[id]": ["9bb1b2d6-2e69-4687-a973-6ee44876d0a5"],
  "/price-lists/[id]": ["00000021-0000-7000-8000-000000000001"],
  "/purchasing/orders/[id]": ["00000041-0000-7000-8000-000000000001"],
  "/settings/ai/skills/[id]": ["5c000000-0000-4000-8000-000000000002"],
  "/invite/[token]": ["inv-demo-token"],
  // Fixed ids, not from the API. The accounting route has nothing to sample from: the provider is a fixed key, and quickbooks
  // renders its not-connected screen. /ops answers 403 `operator_only` to the demo subjects (no staff organisation on the smoke
  // backend), so no workspace can be listed and the id is made up.
  "/integrations/accounting/[provider]": ["quickbooks"],
  "/ops/insights/[workspaceId]": ["72646200-0000-4000-8000-0000000000a1"],
};
for (const [route, ids] of Object.entries(found)) {
  const real = ids.filter(Boolean);
  if (real.length) SAMPLES[route] = real;
}
const INVOICE = SAMPLES["/payments/invoices/[id]"]?.[0];
if (INVOICE) SAMPLES["/print/[kind]/[id]"] = [`invoice/${INVOICE}`];

function walk(dir, acc = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (n === "page.tsx") acc.push(p);
  }
  return acc;
}
function routeOf(file) {
  const parts = relative(join(ROOT, "app"), file).split(sep).slice(0, -1);
  if (parts.some((p) => p.startsWith("_") || p.startsWith("@"))) return null;
  if (parts[0] === "(dev)") return null;
  return "/" + parts.filter((p) => !(p.startsWith("(") && p.endsWith(")"))).join("/");
}
function sampleFor(route) {
  if (SAMPLES[route]) return SAMPLES[route];
  // sub-route of a sampled parent: /shipments/[id]/cargo → parent /shipments/[id]
  const m = Object.keys(SAMPLES).filter((k) => route.startsWith(k + "/")).sort((a, b) => b.length - a.length)[0];
  return m ? SAMPLES[m].slice(0, 1) : null;
}
const routes = [...new Set(walk(join(ROOT, "app")).map(routeOf).filter((r) => r && !/\[\.\.\./.test(r)))].sort();
const visits = routes.flatMap((route) => {
  if (!route.includes("[")) return [{ route, url: route }];
  const vals = sampleFor(route);
  if (!vals) return [{ route, url: null }];
  return vals.map((v) => {
    const parts = v.split("/");
    let i = 0;
    return { route, url: route.replace(/\[[^\]]+\]/g, () => encodeURIComponent(parts[i++] ?? parts[0])) };
  });
}).filter((v) => !filter || filter.test(v.route));

const ERR_TEXT = /Couldn’t load this|didn’t load|Something went wrong|This page doesn’t exist/;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addCookies([{ name: "ef_demo_subject", value: subject, url: BASE }]);
const results = [];
const CONC = Number(process.env.CONC ?? 4);
let idx = 0;
async function worker() {
  while (idx < visits.length) {
    const v = visits[idx++];
    if (!v.url) { results.push({ ...v, skipped: "no sample" }); continue; }
    const page = await ctx.newPage();
    const api = [];
    const inflight = new Set();
    const consoleErrors = [];
    page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text().slice(0, 300)));
    page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message.slice(0, 300)));
    page.on("request", (r) => { if (r.url().startsWith(API) && !r.url().includes("/stream")) inflight.add(r); });
    page.on("requestfailed", (r) => {
      inflight.delete(r);
      // ERR_ABORTED = a query cancelled on unmount/refetch (dev double-mount), not a failed call; CORS shows as ERR_FAILED.
      if (r.failure()?.errorText === "net::ERR_ABORTED") return;
      if (r.url().startsWith(API) && !r.url().includes("/stream")) api.push({ method: r.method(), url: r.url().slice(API.length), status: 0, err: r.failure()?.errorText });
    });
    page.on("response", async (res) => {
      const r = res.request();
      inflight.delete(r);
      if (!r.url().startsWith(API) || r.method() === "OPTIONS") return;
      const e = { method: r.method(), url: r.url().slice(API.length), status: res.status() };
      if (res.status() >= 400) { try { e.body = (await res.text()).slice(0, 400); } catch {} }
      api.push(e);
    });
    let status = null, h1 = null, errText = null, navErr = null;
    try {
      const res = await page.goto(BASE + v.url, { waitUntil: "domcontentloaded", timeout: 90000 });
      status = res?.status();
      // settle: no API requests in flight for 1 s (max 25 s)
      const t0 = Date.now(); let quiet = 0;
      while (Date.now() - t0 < 25000) {
        await page.waitForTimeout(250);
        quiet = inflight.size === 0 ? quiet + 250 : 0;
        if (quiet >= 1500 && Date.now() - t0 > 2500) break;
      }
      h1 = await page.locator("h1").first().textContent({ timeout: 2000 }).catch(() => null);
      const body = await page.locator("body").innerText().catch(() => "");
      const m = body.match(ERR_TEXT); errText = m ? m[0] : null;
    } catch (e) { navErr = String(e).slice(0, 200); }
    const failing = api.filter((a) => a.status >= 400 || a.status === 0);
    results.push({ ...v, status, h1, errText, navErr, failing, calls: api.map((a) => `${a.method} ${a.url.split("?")[0]} ${a.status}`), consoleErrors: consoleErrors.slice(0, 5) });
    process.stdout.write(`${failing.length || errText || navErr ? "x" : "."} ${v.url} ${failing.length ? failing.map((f) => f.status + " " + f.method + " " + f.url.split("?")[0]).join(", ") : ""}${errText ? " [" + errText + "]" : ""}\n`);
    await page.close();
  }
}
await Promise.all(Array.from({ length: CONC }, worker));
await browser.close();
results.sort((a, b) => (a.url ?? a.route).localeCompare(b.url ?? b.route));
writeFileSync(out, JSON.stringify(results, null, 2));
console.log(`done ${results.length} visits, ${results.filter((r) => r.failing?.length || r.errText).length} with failures`);
