/**
 * #81 AC1/AC3: every key of the nine zh-Hans trade catalogues (parties, products, purchasing, sales, money, proceeds,
 * customs, lc, risk) has the same leaf keys as English, resolves through the real provider and useT with Simplified
 * Chinese text (no "[i18n]" warning, no raw key path, no empty string, no ICU placeholder left), and the parties list
 * title and the LC record heading render in Simplified Chinese with no English labels.
 *
 * Values with no CJK characters are allowed only when they are product or trade codes and Latin proper names listed in
 * LATIN_ALLOW below. Every allow-list entry must still occur in the catalogues, so a stale entry fails the test.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import zhCustoms from "@/messages/zh-Hans/customs.json";
import zhLc from "@/messages/zh-Hans/lc.json";
import zhMoney from "@/messages/zh-Hans/money.json";
import zhParties from "@/messages/zh-Hans/parties.json";
import zhProceeds from "@/messages/zh-Hans/proceeds.json";
import zhProducts from "@/messages/zh-Hans/products.json";
import zhPurchasing from "@/messages/zh-Hans/purchasing.json";
import zhRisk from "@/messages/zh-Hans/risk.json";
import zhSales from "@/messages/zh-Hans/sales.json";
import enCustoms from "@/messages/en/customs.json";
import enLc from "@/messages/en/lc.json";
import enMoney from "@/messages/en/money.json";
import enParties from "@/messages/en/parties.json";
import enProceeds from "@/messages/en/proceeds.json";
import enProducts from "@/messages/en/products.json";
import enPurchasing from "@/messages/en/purchasing.json";
import enRisk from "@/messages/en/risk.json";
import enSales from "@/messages/en/sales.json";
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

const chinese: Record<TradeNs, Tree> = {
  parties: zhParties,
  products: zhProducts,
  purchasing: zhPurchasing,
  sales: zhSales,
  money: zhMoney,
  proceeds: zhProceeds,
  customs: zhCustoms,
  lc: zhLc,
  risk: zhRisk,
};

/**
 * Latin-only values that are allowed in zh-Hans: trade and product codes, Incoterms (kept in English by decision),
 * banking and messaging names, and ICU-only placeholders. Each entry is the exact catalogue value.
 */
const LATIN_ALLOW = new Set<string>([
  // Incoterms and trade/product codes
  "Incoterm",
  "Incoterms",
  "SKU",
  "EmS",
  "UN",
  "PI",
  "PO",
  "AI",
  "HS {list}",
  "GCC 2027",
  "RoDTEP",
  "EPCG",
  "IGST",
  "LUT",
  "IGST：{value}",
  "ICC (A)",
  "ICC (B)",
  "ICC (C)",
  "ICC (Air)",
  "CIF/CIP ×（1 + {pct}%）",
  "URDG 758",
  "ISP98",
  "UCP 600",
  // Messaging and banking names
  "WhatsApp",
  "IBAN",
  "SWIFT / BIC",
  "SWIFT/BIC",
  // ICU-only placeholders and formulas with no words to translate
  "{name} {number}",
  "{ref} · {country}",
  "{label}",
  "1 {from} = ? {to}",
  "1 {base} = ? {quote}",
  "“{quote}”",
  "{done} / {required}",
  "{term}",
  "{programme} · {ref}",
  "{count} × {type}",
  "{sku} · {name}",
  "{pct}%",
  "{rate}%",
  "{value}%",
  "{n}。{description}",
  "{list}（{version}）",
  "{status}。{reason}",
  "v{v}",
  "+{count}",
  "{from} → {to}",
  "{got} / {asked}",
  "{label} · {currency} · {bank}",
  "{regime} · {code}",
  "SGS、Intertek、Bureau Veritas…",
]);

/**
 * The top-level ICU argument names of a message: `name` in `{name}` and `{name, plural|select|...}`. Text inside a
 * plural or select branch (for example "{days, plural, other {in # days}}") is skipped, so branch words are not arguments.
 */
function topLevelArgs(source: string): string {
  const names: string[] = [];
  let depth = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch !== "{") {
      if (ch === "}") depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0) {
      const m = /^\{\s*([A-Za-z_]\w*)/.exec(source.slice(i));
      if (m) names.push(m[1]);
    }
    depth++;
  }
  return [...new Set(names)].sort().join(",");
}

const CJK = /[㐀-䶿一-鿿豈-﫿]/;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const zhMessages = Object.fromEntries(
  (Object.keys(chinese) as TradeNs[]).map((ns) => [ns, chinese[ns]]),
) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "zh-Hans"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Chinese message can be formatted the way the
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
    render(createElement(Provide, { locale: "zh-Hans", messages: zhMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 the zh-Hans trade catalogues match the English keys exactly", () => {
  for (const ns of Object.keys(english) as TradeNs[]) {
    it(`${ns}: same leaf keys as English, same ICU argument names`, () => {
      const en = new Map(leaves(english[ns]));
      const zh = new Map(leaves(chinese[ns]));
      expect([...en.keys()].filter((k) => !zh.has(k))).toEqual([]);
      expect([...zh.keys()].filter((k) => !en.has(k))).toEqual([]);
      const argNames = topLevelArgs;
      for (const [key, source] of en) {
        expect(argNames(zh.get(key) ?? ""), key).toBe(argNames(source));
      }
    });
  }
});

describe("AC3 every zh-Hans trade value is Simplified Chinese or an allow-listed Latin term", () => {
  it("no value lacks CJK text unless it is on the allow-list", () => {
    const offenders: string[] = [];
    const seenLatin = new Set<string>();
    for (const ns of Object.keys(chinese) as TradeNs[]) {
      for (const [key, value] of leaves(chinese[ns])) {
        if (CJK.test(value)) continue;
        seenLatin.add(value);
        if (!LATIN_ALLOW.has(value)) offenders.push(`${ns}.${key}: ${value}`);
      }
    }
    expect(offenders).toEqual([]);
    expect([...LATIN_ALLOW].filter((v) => !seenLatin.has(v))).toEqual([]);
  });
});

describe("AC3 every zh-Hans trade key renders Chinese through useT", () => {
  for (const ns of Object.keys(chinese) as TradeNs[]) {
    it(`${ns}: every leaf key resolves, no [i18n] warnings, no raw keys, no ICU placeholders left`, () => {
      const pairs = leaves(chinese[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
      const enKeys = new Set(leaves(english[ns]).map(([k]) => k));
      const zhKeys = new Set(keys);
      expect([...enKeys].filter((k) => !zhKeys.has(k))).toEqual([]);
    });
  }
});

function Heading({ ns, k }: { ns: TradeNs; k: string }) {
  const t = useT(ns) as unknown as (key: string) => string;
  return createElement("h1", null, t(k));
}

describe("AC3 the parties list and the LC record heading render in Simplified Chinese", () => {
  it("parties list title and LC record noun, with no English labels", () => {
    render(
      createElement(
        Provide,
        { locale: "zh-Hans", messages: zhMessages },
        createElement(
          "div",
          null,
          createElement(Heading, { ns: "parties", k: "list.title" }),
          createElement(Heading, { ns: "lc", k: "record.noun" }),
        ),
      ),
    );
    expect(screen.getByRole("heading", { level: 1, name: "往来单位" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "信用证" })).toBeTruthy();
    expect(screen.queryByText(enParties.list.title)).toBeNull();
    expect(screen.queryByText(enLc.record.noun)).toBeNull();
  });
});
