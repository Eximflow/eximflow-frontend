import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getApiMode } from "@/lib/api/core";
import { VIEW_PAGES, savedViewsSupported } from "../index";

const ROOT = join(process.cwd(), "components");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" || name === "node_modules" ? [] : sources(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

/** Every `page: "<key>"` passed to `useListState({ ... })` under components/. */
function listPageKeys(): Map<string, string> {
  const found = new Map<string, string>();
  const re = /useListState\s*(?:<[^>(]*(?:<[^>]*>[^>(]*)*>)?\s*\(\s*\{[^}]*?\bpage:\s*"([^"]+)"/g;
  for (const file of sources(ROOT)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(re)) found.set(m[1]!, file);
  }
  return found;
}

describe("saved views page keys", () => {
  it("finds the list pages in the source (guards the scan itself)", () => {
    expect(listPageKeys().size).toBeGreaterThan(25);
  });

  it("supports every useListState page key except patterns-demo", () => {
    // Pages the contract's ViewPage enum doesn't know yet: saved views stay hidden there until the backend adds them.
    const notInContract = new Set(["patterns-demo", "supplier-bills" /* kushalninjatech/eximflow-backend#793 */, "export-licences" /* kushalninjatech/eximflow-backend#803 */, "cases" /* backend ViewPage enum lacks it: backend follow-up */, "igst-check" /* #355: backend ViewPage enum lacks it; saved views stay hidden until it is added */, "commissions" /* #144: backend ViewPage enum lacks it (BE #1029) */]);
    const missing = [...listPageKeys()].filter(([key]) => !notInContract.has(key) && !(VIEW_PAGES as readonly string[]).includes(key));
    expect(missing).toEqual([]);
  });

  it("has no duplicate keys and no report keys", () => {
    expect(new Set(VIEW_PAGES).size).toBe(VIEW_PAGES.length);
    expect(VIEW_PAGES.some((k) => k.startsWith("report:"))).toBe(false);
  });

  it("supports list pages and report keys, the dev catalogue only in mock mode", () => {
    expect(savedViewsSupported("vendor-bills")).toBe(true);
    expect(savedViewsSupported("report:order-book")).toBe(true);
    expect(savedViewsSupported("patterns-demo")).toBe(getApiMode() === "mock");
  });
});
