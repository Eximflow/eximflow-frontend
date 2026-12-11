/**
 * #99 AC1/AC2/AC3: the nine Korean trade namespaces (parties, products, purchasing, sales, money, proceeds, customs,
 * lc, risk) have the same keys as English, every non-empty value is Korean (Hangul) unless it is an allow-listed
 * brand, code or format, every key resolves through the real provider and useT with no "[i18n]" warning, and the
 * parties list and the LC record heading render Korean with no English label left on the page.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import enCustoms from "@/messages/en/customs.json";
import enLc from "@/messages/en/lc.json";
import enMoney from "@/messages/en/money.json";
import enParties from "@/messages/en/parties.json";
import enProceeds from "@/messages/en/proceeds.json";
import enProducts from "@/messages/en/products.json";
import enPurchasing from "@/messages/en/purchasing.json";
import enRisk from "@/messages/en/risk.json";
import enSales from "@/messages/en/sales.json";
import koCustoms from "@/messages/ko/customs.json";
import koLc from "@/messages/ko/lc.json";
import koMoney from "@/messages/ko/money.json";
import koParties from "@/messages/ko/parties.json";
import koProceeds from "@/messages/ko/proceeds.json";
import koProducts from "@/messages/ko/products.json";
import koPurchasing from "@/messages/ko/purchasing.json";
import koRisk from "@/messages/ko/risk.json";
import koSales from "@/messages/ko/sales.json";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parties",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type TradeNs = "parties" | "products" | "purchasing" | "sales" | "money" | "proceeds" | "customs" | "lc" | "risk";

const english: Record<TradeNs, Tree> = {
  parties: enParties,
  products: enProducts,
  purchasing: enPurchasing,
  sales: enSales,
  money: enMoney,
  proceeds: enProceeds,
  customs: enCustoms,
  lc: enLc,
  risk: enRisk,
};

const korean: Record<TradeNs, Tree> = {
  parties: koParties,
  products: koProducts,
  purchasing: koPurchasing,
  sales: koSales,
  money: koMoney,
  proceeds: koProceeds,
  customs: koCustoms,
  lc: koLc,
  risk: koRisk,
};

const NAMESPACES = Object.keys(english) as TradeNs[];

const HANGUL = /[가-힣]/;

/**
 * Values that stay Latin on purpose: a code, a unit, a standard, a brand or a channel name (docs/i18n/TRANSLATION_GUIDE.md
 * §3). Anything else without Hangul fails the check below.
 */
const LATIN_ALLOWED = new Set([
  // channels, banking and identifiers
  "WhatsApp", "IBAN", "SWIFT / BIC", "SWIFT/BIC", "HS {list}", "GCC 2027", "PI", "PO", "AI", "ETD", "ETA",   "EPCG", "IGST", "SKU", "DG", "UN", "EmS", "CBM", "GMP", "REACH", "ISO", "ASTM D1209", "CTH", "CTSH", "CC", "RVC", "WO",
  // units
  "kg", "g", "lb", "cm", "mm", "m", "in", "ft", "L × W × H",
  // trade rules, clauses and standards
  "URDG 758", "ISP98", "UCP 600", "ICC (A)", "ICC (B)", "ICC (C)", "CIF/CIP × (1 + {pct}%)",
  // inspection agencies and version strings
  "SGS, Intertek, Bureau Veritas…", "v{v}",
  // L/C message sample kept as the SWIFT example it is
  ":20:LC-NUMBER\n:31D:261231PLACE\n:32B:USD100000,00\n:46A:+SIGNED COMMERCIAL INVOICE…",
]);

/** A value made only of placeholders, digits, spaces and punctuation has no words to translate. */
function isFormatOnly(value: string): boolean {
  return value.replace(/\{[^}]*\}|<[^>]*>|[\d\s\p{P}\p{S}]/gu, "") === "";
}

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const koMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, korean[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ko"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Korean message can be formatted the way the
 * screen formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant,
 * and every other argument gets a short placeholder.
 */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of source.matchAll(/\{\s*([A-Za-z_][\w]*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: TradeNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: TradeNs, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "ko", messages: koMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the Korean trade catalogues have the same keys in the same order as English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order`, () => {
      expect(leaves(korean[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("AC2 every non-empty Korean value is Korean unless it is a brand, code or format", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: each value contains Hangul, or is allow-listed, or has no letters`, () => {
      const offenders = leaves(korean[ns])
        .filter(([, value]) => value !== "")
        .filter(([, value]) => !HANGUL.test(value) && !LATIN_ALLOWED.has(value) && !isFormatOnly(value))
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      const enEmpty = leaves(english[ns]).filter(([, v]) => v === "").map(([k]) => k);
      const koValues = new Map(leaves(korean[ns]));
      for (const key of enEmpty) expect(koValues.get(key), `${ns}.${key}`).toBe("");
    }
  });
});

describe("AC3 every Korean trade key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Korean text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(korean[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        const source = leaves(english[ns]).find(([k]) => k === key)?.[1];
        expect(rendered, key).toBeTypeOf("string");
        if (String(source) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermission: () => true, usePermissions: () => ({ permissions: ["settings:manage", "tenant:read", "trade:write", "finance:write"], role: "owner", ready: true }) };
});

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));

describe("every English =N exact selector exists in the Korean catalogues", () => {
  const EXACT = /=\d+\s*\{/g;
  for (const ns of NAMESPACES) {
    it(`${ns}: each =N branch English has, Korean has too`, () => {
      const koValues = new Map(leaves(korean[ns]));
      const missing: string[] = [];
      for (const [key, value] of leaves(english[ns])) {
        for (const sel of value.match(EXACT) ?? []) {
          const selector = sel.replace(/\s*\{$/, "");
          if (!(koValues.get(key) ?? "").includes(selector)) missing.push(`${key} ${selector}`);
        }
      }
      expect(missing).toEqual([]);
    });
  }
});

describe("AC3 the parties list and the LC record header render Korean with mocked data", () => {
  it("the parties list title is 거래처 and no English title is left", async () => {
    const { PartiesScreen } = await import("@/components/parties/parties-screen");
    const { container } = renderWithProviders(
      createElement(Provide, { locale: "ko", messages: koMessages }, createElement(Suspense, { fallback: null }, createElement(PartiesScreen))),
    );
    expect(await screen.findByRole("heading", { level: 1, name: "거래처" })).toBeTruthy();
    const text = container.textContent ?? "";
    expect(text).not.toContain(String((english.parties.list as Tree).title));
    expect(text).not.toMatch(/\[i18n\]|\{[A-Za-z_]\w*\}/);
  });

  it("the LC record header is 신용장 and no English noun is left", async () => {
    const { LcRecord } = await import("@/components/lc/lc-record");
    const { container } = renderWithProviders(
      createElement(Provide, { locale: "ko", messages: koMessages }, createElement(Suspense, { fallback: null }, createElement(LcRecord, { id: LC_IDS.alNoor }))),
    );
    // The record's type kicker and its party section come from the lc and parties catalogues.
    expect(await screen.findByText("신용장", { exact: true })).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 2, name: "거래처" })).toBeTruthy();
    const text = container.textContent ?? "";
    // English lc and parties labels are gone. Shared "patterns" labels (Next deadlines, Related) are part A's namespace.
    for (const value of [(english.lc.record as Tree).noun, (english.parties.list as Tree).title]) {
      expect(text.toLowerCase()).not.toContain(String(value).toLowerCase());
    }
    expect(text).not.toMatch(/\[i18n\]|\{[A-Za-z_]\w*\}/);
  });
});
