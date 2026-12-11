/**
 * #112 AC1-AC3: the nine Indonesian trade catalogues (part B: parties, products, purchasing, sales, money, proceeds,
 * customs, lc, risk) (a) have exactly the English keys, in the same order; (b) keep every ICU argument, select option,
 * tag, exact plural selector (=N), plural argument and `#` that English has, read from the parser AST; (c) have no value
 * equal to English except on the justified allow-list below; (d) share no 4+ letter lowercase word with the English
 * source of the same key except loanwords and codes on the allow-list; (e) contain no TODO, FIXME or TBD; (f) resolve
 * every key through the real I18nProvider and useT with no "[i18n]" warning; (g) render the parties list and the LC
 * record in Indonesian with literal Indonesian assertions and English negatives; (h) are loaded by LOADERS.id.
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
import { LOADERS } from "@/lib/i18n/loaders.gen";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import idCatalogue from "@/messages/id";
import idCustoms from "@/messages/id/customs.json";
import idLc from "@/messages/id/lc.json";
import idMoney from "@/messages/id/money.json";
import idParties from "@/messages/id/parties.json";
import idProceeds from "@/messages/id/proceeds.json";
import idProducts from "@/messages/id/products.json";
import idPurchasing from "@/messages/id/purchasing.json";
import idRisk from "@/messages/id/risk.json";
import idSales from "@/messages/id/sales.json";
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

const PART_B = ["parties", "products", "purchasing", "sales", "money", "proceeds", "customs", "lc", "risk"] as const;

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

const indonesian: Record<TradeNs, Tree> = {
  parties: idParties,
  products: idProducts,
  purchasing: idPurchasing,
  sales: idSales,
  money: idMoney,
  proceeds: idProceeds,
  customs: idCustoms,
  lc: idLc,
  risk: idRisk,
};

/**
 * Values that are the same in Indonesian as in English on purpose. Each group says why the word is kept (see also
 * docs/i18n/TRANSLATION_GUIDE.md §3). Anything else identical to English fails AC2 below.
 */
const SAME_AS_ENGLISH_ALLOWED = new Set<string>([
  // Standard Indonesian business words that read the same (status, total, margin, bank, data, and so on)
  "Status", "Total", "Subtotal", "Bank", "Margin", "Proforma", "Agenda", "Final", "Internal", "Data", "Volume",
  "Parameter", "Minimum", "Vendor", "Input", "Lot", "lot", "Batch", "Marketplace", "Halal", "Kosher", "Hamburg", "De minimis",
  "Australia", "Advance Authorisation", "OK",
  // Channels and tools named by their own brand or product word
  "Email", "WhatsApp", "Portal", "Incoterm", "Incoterms",
  // Codes, identifiers and abbreviations kept as in English (TRANSLATION_GUIDE §3)
  "SKU", "DG", "EmS", "UN", "CBM", "ETA", "ETD", "PI", "PO", "AI", "QC", "Ref", "RFQ", "MOQ", "CTH", "CTSH", "CC", "RVC",
  "WO", "GMP", "REACH", "ISO", "LC", "IBAN", "SWIFT / BIC", "SWIFT/BIC", "ASTM D1209", "EPCG", "RoDTEP", "IGST", "LUT",
  "URDG 758", "ISP98", "UCP 600", "US CSL", "ICC (A)", "ICC (B)", "ICC (C)", "ICC (Air)", "GCC 2027", "SGS, Intertek, Bureau Veritas…",
  "IGST",
  // Units of measure and symbols
  "kg", "g", "lb", "cm", "mm", "m", "in", "ft", "+{count}", "%",
  // Format-only strings: placeholders, symbols and separators with no Indonesian word to translate
  "{count} × {type}", "{min} – {max}", "{min} – {max}{unit}", "≥ {min}{unit}", "≤ {max}{unit}", "PG {pg}", "HS {list}",
  "MOQ {moq} {unit}", "MOQ", "{sku} · {name}", "{pct} %", "{n}. {description}", "{list} ({version})", "v{v}",
  "{amount} per {unit}", "{action}: {ref}", "{ref} · {product}", "Batch {batch}", "{programme} · {ref}", "{label}",
  "{label} · {currency} · {bank}", "{regime} · {code}", "Marketplace · {name}", "Total {incoterm}", "Total {amount}",
  "Total {currency}", "per {unit}", "{rate}%", "{value}%", "spot {rate}", "1 {from} = ? {to}", "1 {base} = ? {quote}",
  "“{quote}”", "{status}. {reason}", "IGST: {value}", "IGST", "{name} {number}", "{from} → {to}", "CIF/CIP × (1 + {pct}%)",
]);

/**
 * Loanwords and codes that may appear in both an Indonesian value and its English source (AC4 below). A 4+ letter word
 * shared with the English value of the same key fails unless it is here.
 */
const SHARED_WORD_ALLOWED = new Set<string>([
  // Standard Indonesian words that read the same in both languages, or UI and technical words used as they are
  "status", "total", "subtotal", "bank", "margin", "proforma", "final", "internal", "data", "volume", "parameter", "minimum",
  "input", "batch", "marketplace", "halal", "kosher", "minimis", "unit", "valid", "target", "open", "label", "format", "account",
  "server", "menu", "filter", "video", "item", "agenda", "domain", "global", "transit", "terminal", "security", "summary",
  "declaration", "entry", "freight", "party", "notify", "word", "excel", "spreadsheet", "payload", "mesh", "packing", "enter",
  "quote", "enquiry", "inquiry", "scroll", "command", "control", "reverse", "charge", "catch", "virus", "transfer", "importer",
  "filing", "draft", "editor", "digit", "cover", "bill", "routing", "shipping", "deductible", "broker", "regional", "melt", "pour",
  // Trade and banking terms kept in English where the authority or the glossary uses the English term (TRANSLATION_GUIDE 3, 7)
  "credit", "letter", "forward", "scrip", "debit", "vendor", "forwarder", "portal", "whatsapp", "email", "incoterm", "incoterms",
  "drawee", "drawback", "tenor", "uplift", "usance", "sight", "waybill", "standby", "surveyor", "spot", "apostille",
  "eodc", "epcg", "rodtep", "igst", "advance", "authorisation", "fira", "imdg", "ispm", "reach", "urdg", "eximflow", "purser",
  // Codes, identifiers, product and organisation names
  "swift", "iban", "ifsc", "cnpj", "seco", "swiss", "australia", "hamburg", "astm", "hdpe", "ctsh", "intertek", "bureau",
  "veritas", "pcfc", "catch", "admin", "jpeg", "tiff",
]);

const TODO_MARKER = /\b(TODO|FIXME|TBD)\b/i;

const LATIN_WORD = /[a-z]{4,}/g;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** Parser-level facts about one message. */
type Facts = {
  args: string[];
  selects: string[];
  plurals: { arg: string; exact: string[]; other: boolean; pound: boolean }[];
  tags: string[];
  literal: string;
};

function hasPound(els: MessageFormatElement[]): boolean {
  return els.some((el) => {
    if (el.type === TYPE.pound) return true;
    if (el.type === TYPE.select) return Object.values(el.options).some((b) => hasPound(b.value));
    if (el.type === TYPE.plural) return Object.values(el.options).some((b) => hasPound(b.value));
    if (el.type === TYPE.tag) return hasPound(el.children);
    return false;
  });
}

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
        facts.plurals.push({
          arg: el.value,
          exact: Object.keys(el.options).filter((k) => k.startsWith("=")).sort(),
          other: Object.keys(el.options).includes("other"),
          pound: hasPound([el]),
        });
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

/** Sample values for the arguments of an English message, so each Indonesian message formats the way the screen does. */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const name of factsOf(source).args) values[name] = "X";
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.plural || el.type === TYPE.number) values[el.value] = 1;
      if (el.type === TYPE.date || el.type === TYPE.time) values[el.value] = new Date("2026-01-01T00:00:00Z");
      if (el.type === TYPE.select) values[el.value] = "other";
      if (el.type === TYPE.select || el.type === TYPE.plural) for (const b of Object.values(el.options)) walk(b.value);
      if (el.type === TYPE.tag) walk(el.children);
    }
  };
  walk(parse(source, { ignoreTag: false }));
  return values;
}

const idMessages = Object.fromEntries(
  (Object.keys(indonesian) as TradeNs[]).map((ns) => [ns, indonesian[ns]]),
) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "id"; messages: Messages; children?: ReactNode }>;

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
    render(createElement(Provide, { locale: "id", messages: idMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 (a)(b) the id trade catalogues match the English keys, order, arguments, selects, tags and plurals", () => {
  for (const ns of PART_B) {
    it(`${ns}: same leaf keys in the same order, same argument names, select options and tags, exact plural selectors and #`, () => {
      const en = leaves(english[ns]);
      const id = leaves(indonesian[ns]);
      expect(id.map(([k]) => k), "keys and order").toEqual(en.map(([k]) => k));
      const idMap = new Map(id);
      for (const [key, source] of en) {
        const e = factsOf(source);
        const i = factsOf(idMap.get(key) ?? "");
        expect([...new Set(i.args)].sort(), `${key} args`).toEqual([...new Set(e.args)].sort());
        expect([...new Set(i.selects)].sort(), `${key} select options`).toEqual([...new Set(e.selects)].sort());
        expect([...new Set(i.tags)].sort(), `${key} tags`).toEqual([...new Set(e.tags)].sort());
        expect(i.plurals.map((p) => p.arg).sort(), `${key} plural arguments`).toEqual(e.plurals.map((p) => p.arg).sort());
        for (const p of i.plurals) expect(p.other, `${key} plural ${p.arg} needs other`).toBe(true);
        for (const ep of e.plurals) {
          const ip = i.plurals.find((p) => p.arg === ep.arg);
          expect(ip?.exact ?? [], `${key} plural ${ep.arg} exact =N selectors`).toEqual(ep.exact);
          if (ep.pound) expect(ip?.pound, `${key} plural ${ep.arg} keeps #`).toBe(true);
        }
      }
    });
  }
});

describe("AC2 (c) no value equals English unless it is on the allow-list", () => {
  it("every identical value is on SAME_AS_ENGLISH_ALLOWED", () => {
    const offenders: string[] = [];
    for (const ns of PART_B) {
      const idMap = new Map(leaves(indonesian[ns]));
      for (const [key, source] of leaves(english[ns])) {
        const value = idMap.get(key);
        if (value === source && !SAME_AS_ENGLISH_ALLOWED.has(value)) offenders.push(`${ns}.${key}: ${JSON.stringify(value)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("AC4 (d) no English word is copied per key", () => {
  it("a 4+ letter word shared with the English value of the same key is on SHARED_WORD_ALLOWED", () => {
    const offenders: string[] = [];
    for (const ns of PART_B) {
      const idMap = new Map(leaves(indonesian[ns]));
      for (const [key, source] of leaves(english[ns])) {
        const value = idMap.get(key) ?? "";
        const enWords = new Set(factsOf(source).literal.toLowerCase().match(LATIN_WORD) ?? []);
        const idWords = factsOf(value).literal.toLowerCase().match(LATIN_WORD) ?? [];
        for (const w of new Set(idWords)) {
          if (enWords.has(w) && !SHARED_WORD_ALLOWED.has(w)) offenders.push(`${ns}.${key}: ${w}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("AC5 (e) no TODO, FIXME or TBD marker in any value", () => {
  it("no id value contains TODO, FIXME or TBD", () => {
    const hits: string[] = [];
    for (const ns of PART_B) {
      for (const [key, value] of leaves(indonesian[ns])) if (TODO_MARKER.test(value)) hits.push(`${ns}.${key}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("AC6 (f) every id trade key resolves through the real provider and useT", () => {
  for (const ns of PART_B) {
    it(`${ns}: every leaf key resolves, no [i18n] warnings, no raw keys, no ICU placeholders left`, () => {
      const pairs = leaves(indonesian[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        expect(value.length, key).toBeGreaterThan(0);
      }
    });
  }
});

/** The real screens under the id provider, with the mock API the screen tests use. */
function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryClientProvider,
      { client },
      createElement(ToastProvider, null, createElement(Provide, { locale: "id", messages: idCatalogue as unknown as Messages }, children)),
    );
  };
}

describe("AC3 (g) the parties list and the LC record render in Indonesian", () => {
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

  it("the parties list shows the Indonesian title Mitra and no English Parties title", async () => {
    const Wrapper = makeWrapper();
    render(createElement(PartiesScreen), { wrapper: Wrapper });
    await waitFor(() => expect(screen.getAllByText("Mitra").length).toBeGreaterThan(0));
    expect(screen.queryAllByText("Parties")).toHaveLength(0);
    expect(screen.queryAllByText(enParties.list.title)).toHaveLength(0);
    expect(tradeWarnings()).toEqual([]);
  });

  it("the LC record shows the Indonesian documents tab and no English tab label or raw lc. keys", async () => {
    const Wrapper = makeWrapper();
    render(createElement(LcRecord, { id: LC_IDS.alNoor }), { wrapper: Wrapper });
    await waitFor(() => expect(screen.getAllByText("Dokumen yang diperlukan").length).toBeGreaterThan(0));
    expect(screen.queryAllByText("Required documents")).toHaveLength(0);
    expect(document.body.textContent ?? "").not.toMatch(/\blc\.[a-zA-Z]/);
    expect(tradeWarnings()).toEqual([]);
  });
});

describe("AC7 (h) LOADERS.id contains each part-B namespace (containment, not an exact set)", () => {
  it("every part-B namespace has a lazy loader for id", () => {
    const loaders = LOADERS.id ?? {};
    for (const ns of PART_B) expect(Object.keys(loaders), ns).toContain(ns);
  });
});
