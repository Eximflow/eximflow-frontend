/**
 * #81 AC1/AC3: every key of the nine zh-Hans trade catalogues (parties, products, purchasing, sales, money, proceeds,
 * customs, lc, risk) has the same leaf keys as English, the same ICU argument names, the same select options and tags
 * (read from the parser AST), resolves through the real provider and useT with Simplified Chinese (no "[i18n]" warning,
 * no raw key path, no empty string, no ICU placeholder left), contains no Traditional-only characters, and the parties
 * list and the LC record render in Simplified Chinese through the real screens.
 *
 * Latin text is checked token by token: the literal text of each value is parsed with
 * @formatjs/icu-messageformat-parser, and every run of three or more Latin letters must be on TOKEN_ALLOW (Incoterms,
 * trade and banking codes, messaging and bank names, proper names of inspection agencies, and the product name).
 */
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PartiesScreen } from "@/components/parties/parties-screen";
import { LcRecord } from "@/components/lc/lc-record";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { resetTradeFinanceDb } from "@/lib/api/lc";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { resetPurchasingMock } from "@/lib/api/purchasing";
import { setCurrentDemo } from "@/lib/auth/demo";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import zhCatalogue from "@/messages/zh-Hans";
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

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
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
 * Latin runs of three or more letters that may appear in zh-Hans literal text: Incoterms and trade terms, codes and
 * document names, banking and messaging names, inspection-agency names, the product name and the assistant's name.
 */
const TOKEN_ALLOW = new Set<string>([
  // Incoterms and trade terms
  "Incoterm", "Incoterms", "CIF", "CIP", "FOB", "FCA", "CFR", "EXW", "DAP", "DDP",
  // Messaging, banking and document formats
  "WhatsApp", "IBAN", "SWIFT", "BIC", "PDF", "CSV", "Excel", "Word", "PNG", "JPEG", "TIFF", "USD", "CAD", "UTR", "FIRA", "IFSC", "CNPJ",
  // Product, trade and customs codes
  "SKU", "sku", "UCP", "URDG", "ISP", "ISPM", "ICC", "ICS", "ISO", "REACH", "GMP", "EGM", "RoDTEP", "EPCG", "IGST", "LUT", "GCC", "AWB",
  "ASTM", "CAS", "CBM", "CIM", "CMR", "CSL", "CTH", "CTSH", "ECE", "EEI", "EODC", "ETA", "ETD", "FBN", "HDPE", "IMDG", "IRM", "KYC",
  "LEO", "MRN", "PCFC", "RVC", "SDS", "SECO", "THC", "WCO", "Air", "Command", "Control", "Enter", "Tab", "NUMBER", "PLACE",
  // Inspection agencies, product and assistant names
  "SGS", "Intertek", "Bureau", "Veritas", "EmS", "Purser", "EximFlow",
  // IGST refund check (#355): the Indian return, tax registration, portal and file format names
  "GSTR", "GSTIN", "GST", "JSON",
  // refund account status (#366): the Indian customs portal name
  "ICEGATE",
]);

/** Traditional-only characters. Part A's list, extended with the terms the trade files could otherwise slip into. */
const TRADITIONAL_ONLY = [
  ..."們這個與為對於會從來時後說還檔設資訊裡麼價單據號碼帳戶",
  ..."貨運報關證據幣種匯額稅與發訂購項關結餘戶",
];

const LATIN_RUN = /[A-Za-z]{3,}/g;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** Parser-level facts about one message: argument names, select and plural options, tags, and literal text. */
type Facts = { args: string[]; selects: string[]; plurals: string[]; tags: string[]; literal: string };

function factsOf(source: string): Facts {
  const facts: Facts = { args: [], selects: [], plurals: [], tags: [], literal: "" };
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.literal) facts.literal += el.value;
      else if (el.type === TYPE.argument) facts.args.push(el.value);
      else if (el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) facts.args.push(el.value);
      else if (el.type === TYPE.select) {
        facts.args.push(el.value);
        for (const [option, branch] of Object.entries(el.options)) {
          facts.selects.push(`${el.value}=${option}`);
          walk(branch.value);
        }
      } else if (el.type === TYPE.plural) {
        facts.args.push(el.value);
        facts.plurals.push(`${el.value}:${Object.keys(el.options).includes("other") ? "other" : "none"}`);
        for (const branch of Object.values(el.options)) walk(branch.value);
      } else if (el.type === TYPE.tag) {
        facts.tags.push(el.value);
        walk(el.children);
      }
    }
  };
  walk(parse(source, { ignoreTag: false }));
  return facts;
}

/** Sample values for the arguments of an English message, so each Chinese message can be formatted the way the screen formats it. */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const name of factsOf(source).args) {
    if (name in values) continue;
    values[name] = "X";
  }
  // Plural and number arguments format with 1, select arguments with "other", dates with a fixed instant.
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.plural || el.type === TYPE.number) values[el.value] = 1;
      if (el.type === TYPE.date || el.type === TYPE.time) values[el.value] = new Date("2026-01-01T00:00:00Z");
      if (el.type === TYPE.select) values[el.value] = "other";
      if ("options" in el) for (const b of Object.values(el.options)) walk(b.value);
      if (el.type === TYPE.tag) walk(el.children);
    }
  };
  walk(parse(source, { ignoreTag: false }));
  return values;
}

const zhMessages = Object.fromEntries(
  (Object.keys(chinese) as TradeNs[]).map((ns) => [ns, chinese[ns]]),
) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "zh-Hans"; messages: Messages; children?: ReactNode }>;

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

describe("AC1 the zh-Hans trade catalogues match the English keys, arguments, selects and tags", () => {
  for (const ns of Object.keys(english) as TradeNs[]) {
    it(`${ns}: same leaf keys, same argument names, same select options and tags (parser AST)`, () => {
      const en = new Map(leaves(english[ns]));
      const zh = new Map(leaves(chinese[ns]));
      expect([...en.keys()].filter((k) => !zh.has(k))).toEqual([]);
      expect([...zh.keys()].filter((k) => !en.has(k))).toEqual([]);
      for (const [key, source] of en) {
        const e = factsOf(source);
        const z = factsOf(zh.get(key) ?? "");
        expect([...new Set(z.args)].sort(), `${key} args`).toEqual([...new Set(e.args)].sort());
        // Select options and tags must match English exactly. Plural categories differ by language, so only "other" is required.
        expect([...new Set(z.selects)].sort(), `${key} selects`).toEqual([...new Set(e.selects)].sort());
        expect([...new Set(z.tags)].sort(), `${key} tags`).toEqual([...new Set(e.tags)].sort());
        expect(z.plurals.map((p) => p.split(":")[0]).sort(), `${key} plural args`).toEqual(e.plurals.map((p) => p.split(":")[0]).sort());
        for (const p of z.plurals) expect(p.endsWith(":other"), `${key} plural needs other`).toBe(true);
      }
    });
  }
});

describe("AC3 zh-Hans trade values: Chinese text, Latin only as allow-listed tokens, no Traditional-only characters", () => {
  it("every Latin run of three or more letters in the literal text is an allow-listed code or name", () => {
    const offenders: string[] = [];
    for (const ns of Object.keys(chinese) as TradeNs[]) {
      for (const [key, value] of leaves(chinese[ns])) {
        const literal = factsOf(value).literal;
        const runs = literal.match(LATIN_RUN) ?? [];
        for (const run of runs) {
          if (!TOKEN_ALLOW.has(run)) offenders.push(`${ns}.${key}: ${run}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no value contains a Traditional-only character", () => {
    const hits: string[] = [];
    for (const ns of Object.keys(chinese) as TradeNs[]) {
      for (const [key, value] of leaves(chinese[ns])) {
        const ch = TRADITIONAL_ONLY.find((c) => value.includes(c));
        if (ch) hits.push(`${ns}.${key}: ${ch}`);
      }
    }
    expect(hits).toEqual([]);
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

/** The real screens under the zh-Hans provider, with the mock API the screen tests use. */
function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryClientProvider,
      { client },
      createElement(ToastProvider, null, createElement(Provide, { locale: "zh-Hans", messages: zhCatalogue as unknown as Messages }, children)),
    );
  };
}

describe("AC3 the parties list and the LC record render in Simplified Chinese", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    resetTradeFinanceDb();
    resetPurchasingMock();
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    setApiMode(null);
    setCurrentDemo(null);
  });

  const tradeWarnings = () =>
    warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]") && /\bparties\b|\blc\b/.test(m));

  it("the parties list shows 往来单位 and no English Parties label", async () => {
    const Wrapper = makeWrapper();
    render(createElement(PartiesScreen), { wrapper: Wrapper });
    await waitFor(() => expect(screen.getAllByText("往来单位").length).toBeGreaterThan(0));
    expect(screen.queryAllByText(enParties.list.title)).toHaveLength(0);
    expect(tradeWarnings()).toEqual([]);
  });

  it("the LC record shows its Simplified tab labels and no raw lc. keys", async () => {
    const Wrapper = makeWrapper();
    render(createElement(LcRecord, { id: LC_IDS.alNoor }), { wrapper: Wrapper });
    await waitFor(() => expect(screen.getAllByText(zhLc.tabs.documents).length).toBeGreaterThan(0));
    expect(screen.queryAllByText(enLc.tabs.documents)).toHaveLength(0);
    expect(document.body.textContent ?? "").not.toMatch(/\blc\.[a-zA-Z]/);
    expect(tradeWarnings()).toEqual([]);
  });
});
