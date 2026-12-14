import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * Every route in the product, discovered from app/**\/page.tsx (no list to keep up to date). Each must:
 * answer 200, render exactly one <h1>, log no console errors, never scroll sideways at 390 px, never say "agent",
 * and pass axe (moderate, serious and critical issues fail; minor ones are attached to the report).
 *
 * Dynamic segments come from tests/e2e/samples/*.json, which modules add next to their routes:
 *   { "/shipments/[id]": ["EXP-0418", "EXP-0409"] }
 * A dynamic route without samples is skipped with a note; catch-alls ([...x]) are not routes to visit.
 */

const ROOT = process.cwd();
const APP = join(ROOT, "app");
const SAMPLES = join(ROOT, "tests", "e2e", "samples");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name === "page.tsx") out.push(p);
  }
  return out;
}

/** app/(app)/shipments/[id]/page.tsx → /shipments/[id]; route groups vanish; private folders (_x) are skipped. */
export function routeOf(file: string): string | null {
  const parts = relative(APP, file).split(sep).slice(0, -1);
  if (parts.some((p) => p.startsWith("_") || p.startsWith("@"))) return null;
  const segs = parts.filter((p) => !(p.startsWith("(") && p.endsWith(")")));
  return "/" + segs.join("/");
}

function loadSamples(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let files: string[] = [];
  try {
    files = readdirSync(SAMPLES).filter((f) => f.endsWith(".json"));
  } catch {
    return out;
  }
  for (const f of files) {
    const data = JSON.parse(readFileSync(join(SAMPLES, f), "utf8")) as Record<string, string[] | string[][]>;
    for (const [route, values] of Object.entries(data)) out[route] = [...(out[route] ?? []), ...(values as string[])];
  }
  return out;
}

/** Known findings in screens built before F0 (tests/e2e/known-issues.json): annotated, not failed. */
const KNOWN = JSON.parse(readFileSync(join(ROOT, "tests", "e2e", "known-issues.json"), "utf8")) as Record<string, string[] | string>;
const known = (route: string, key: string) => Array.isArray(KNOWN[route]) && (KNOWN[route] as string[]).includes(key);

const devCatalogue = (file: string) => relative(APP, file).split(sep)[0] === "(dev)";
const samples = loadSamples();
export const routes = walk(APP)
  .filter((f) => !devCatalogue(f) || process.env.E2E_DEV_CATALOGUE === "1")
  .map(routeOf)
  .filter((r): r is string => !!r && !/\[\.\.\./.test(r));

interface Visit {
  route: string;
  url: string | null;
}

export const visits: Visit[] = [...new Set(routes)].sort().flatMap((route): Visit[] => {
  if (!route.includes("[")) return [{ route, url: route }];
  const values = samples[route];
  if (!values?.length) return [{ route, url: null }];
  return values.map((v) => {
    // One sample fills every dynamic segment in order: "EXP-0418" or "EXP-0418/doc-1".
    const parts = v.split("/");
    let i = 0;
    return { route, url: route.replace(/\[[^\]]+\]/g, () => encodeURIComponent(parts[i++] ?? parts[0])) };
  });
});

/** Console noise that isn't the page's fault (dev overlay, HMR, React DevTools hint). */
const IGNORE = [/Download the React DevTools/, /\[HMR\]/, /\[Fast Refresh\]/, /webpack-hmr/, /favicon/];

export const supplierPreviewRoute = "/purchasing/orders/[id]/preview";

export async function checkRoute(page: Page, info: TestInfo, { route, url }: Visit) {
  const supplierPreview = route === supplierPreviewRoute;
  test.skip(!url, `No sample for ${route}: add it to tests/e2e/samples/<module>.json`);
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && !IGNORE.some((r) => r.test(m.text())) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  const res = await page.goto(url!);
  expect(res?.status(), "HTTP status").toBe(200);
  await page.waitForLoadState("networkidle");
  await expect(page.locator("h1").first()).toBeAttached();
  // Headings inside aria-hidden/inert previews (e.g. print gallery thumbnails) are not part of the page outline.
  const h1s = await page.locator('h1:not([aria-hidden="true"] *, [inert] *)').count();
  if (known(route, "h1") && h1s !== 1) info.annotations.push({ type: "known issue", description: `${h1s} h1 elements` });
  else expect(h1s, "exactly one h1").toBe(1);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "horizontal page overflow at 390 px").toBeLessThanOrEqual(1);

  const text = await page.locator("body").innerText();
  expect(text, 'UI must not say "agent"').not.toMatch(/\bagents?\b/i);

  // Back to the project's viewport for the accessibility pass (desktop and phone layouts both get checked).
  const vp = info.project.use.viewport;
  if (vp) await page.setViewportSize(vp);
  const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
  const mobileForm = supplierPreview && vp && vp.width < 768
    ? await new AxeBuilder({ page }).withTags(tags).analyze()
    : null;
  if (supplierPreview) {
    if (mobileForm) await page.getByRole("radio", { name: "Preview" }).click();
    await expect(page.locator("main iframe[sandbox=''][srcdoc]")).toBeVisible();
  }
  // The supplier copy blocks script execution by design. Audit its host (including
  // the iframe title) and the exact mock sheet separately, with identical rules.
  const builder = new AxeBuilder({ page });
  if (supplierPreview) builder.exclude("main iframe[sandbox]");
  const axe = await builder.withTags(tags).analyze();
  if (supplierPreview) {
    if (mobileForm) axe.violations.push(...mobileForm.violations);
    const frame = page.locator("main iframe");
    await expect(frame).toHaveAccessibleName(/Supplier copy/i);
    const html = await frame.getAttribute("srcdoc");
    expect(html).toBeTruthy();
    await info.attach("supplier-copy.html", { body: html!, contentType: "text/html" });
    const sheet = await page.context().newPage();
    try {
      await sheet.setViewportSize({ width: 794, height: 1123 });
      await sheet.setContent(html!);
      await expect(sheet.locator("body")).toContainText("Purchase order");
      const embedded = await new AxeBuilder({ page: sheet }).withTags(tags).analyze();
      expect(embedded.passes.length).toBeGreaterThan(0);
      axe.violations.push(...embedded.violations);
    } finally {
      await sheet.close();
    }
  }
  const serious = axe.violations.filter((v) => v.impact === "moderate" || v.impact === "serious" || v.impact === "critical"); // #135: moderate fails too
  const blocking = serious.filter((v) => !known(route, `axe:${v.id}`));
  for (const v of serious.filter((x) => !blocking.includes(x))) info.annotations.push({ type: "known issue", description: `axe ${v.id} (${v.nodes.length})` });
  const minor = axe.violations.filter((v) => !serious.includes(v));
  if (minor.length) await info.attach("axe-minor.json", { body: JSON.stringify(minor.map((v) => ({ id: v.id, nodes: v.nodes.length })), null, 2), contentType: "application/json" });
  expect(
    blocking.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`),
    "axe moderate/serious/critical violations",
  ).toEqual([]);

  expect(errors, "console errors").toEqual([]);
}
