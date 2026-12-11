/**
 * #115 AC1-AC3: the nine Malay trade namespaces (parties, products, purchasing, sales, money, proceeds, customs, lc,
 * risk) match the English catalogues, parse as ICU MessageFormat with the same arguments, select options and plural
 * tags, contain no empty values, placeholders or Indonesian-only wording, keep English only where it is a code,
 * unit, brand or loanword, are registered in LOADERS.ms, and render through the real provider and useT with Malay text.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { parse, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOADERS } from "@/lib/i18n/loaders.gen";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import enCustoms from "@/messages/en/customs.json";
import enLc from "@/messages/en/lc.json";
import enMoney from "@/messages/en/money.json";
import enParties from "@/messages/en/parties.json";
import enProceeds from "@/messages/en/proceeds.json";
import enProducts from "@/messages/en/products.json";
import enPurchasing from "@/messages/en/purchasing.json";
import enRisk from "@/messages/en/risk.json";
import enSales from "@/messages/en/sales.json";
import msCustoms from "@/messages/ms/customs.json";
import msLc from "@/messages/ms/lc.json";
import msMoney from "@/messages/ms/money.json";
import msParties from "@/messages/ms/parties.json";
import msProceeds from "@/messages/ms/proceeds.json";
import msProducts from "@/messages/ms/products.json";
import msPurchasing from "@/messages/ms/purchasing.json";
import msRisk from "@/messages/ms/risk.json";
import msSales from "@/messages/ms/sales.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parties",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type Ns = "parties" | "products" | "purchasing" | "sales" | "money" | "proceeds" | "customs" | "lc" | "risk";

const english: Record<Ns, Tree> = {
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

const malay: Record<Ns, Tree> = {
  parties: msParties,
  products: msProducts,
  purchasing: msPurchasing,
  sales: msSales,
  money: msMoney,
  proceeds: msProceeds,
  customs: msCustoms,
  lc: msLc,
  risk: msRisk,
};

const NAMESPACES = Object.keys(english) as Ns[];

/**
 * English values that are kept in Malay text on purpose: codes, units, brands, standards, file and scheme names, and
 * loanwords that are the standard term in Malaysian trade usage (docs/i18n/TRANSLATION_GUIDE.md). Any other Malay
 * value equal to its English source is an untranslated string and fails.
 */
const ALLOWED_EQUAL = new Set<string>([
  // Codes, standards, brands, scheme and file names, and units.
  "AI", "ID", "SKU", "DG", "QC", "RFQ", "PI", "PO", "ETD", "ETA", "CBM", "EmS", "UN", "PG {pg}", "HS", "HS {list}",
  "CTH", "CTSH", "CC", "RVC", "WO", "GMP", "REACH", "ISO", "Halal", "Kosher", "MOQ", "min", "kg", "g", "lb", "cm",
  "mm", "m", "in", "ft", "KGM", "GRM", "LBR", "CMT", "MMT", "MTR", "INH", "FOT", "RoDTEP", "IGST", "IGST: {value}",
  "LUT", "EPCG", "URDG 758", "ISP98", "UCP 600", "UK", "EU", "Australia", "Switzerland", "ICC (A)", "ICC (B)",
  "ICC (C)", "D/P", "D/A", "LC usance", "GCC 2027", "ASTM D1209", "Intertek", "SGS", "Bureau Veritas",
  "SGS, Intertek, Bureau Veritas…", "SWIFT / BIC", "SWIFT/BIC", "IBAN", "WhatsApp", "Advance Authorisation",
  "Ex works (EXW)", "Free on board (FOB)", "De minimis", "Hamburg", "Multimodal", "Apostille", "RFQ",
  // Loanwords that are the standard term in Malaysian trade usage.
  "Bank", "Portal", "Label", "Status", "Incoterms", "Unit", "Margin", "Incoterm", "Parameter", "Minimum", "Data", "Batch", "Lot",
  "lot", "Input", "Vendor", "Global", "Broker", "Premium", "Import", "Agenda", "Proforma", "Cleared", "OK",
  // Placeholder-only strings and value templates, which carry no English words.
  "v{v}", "{count} × {type}", "{min} – {max}", "{min} – {max}{unit}", "≥ {min}{unit}", "≤ {max}{unit}",
  "{sku} · {name}", "{pct} %", "{pct}%", "{n}. {description}", "{list} ({version})", "{rate}%", "{value}%",
  "{regime} · {code}", "{label} · {currency} · {bank}", "{ref} · {product}", "{action}: {ref}",
  "{programme} · {ref}", "{name} {number}", "MOQ {moq} {unit}", "CIF/CIP × (1 + {pct}%)", "{from} → {to}",
  "{label}", "“{quote}”", "1 {from} = ? {to}", "1 {base} = ? {quote}", "spot {rate}", "{status}. {reason}",
  "Batch {batch}", "+{count}", "{count}",
  ":20:LC-NUMBER\n:31D:261231PLACE\n:32B:USD100000,00\n:46A:+SIGNED COMMERCIAL INVOICE…",
]);

/**
 * Indonesian-only wording that Malaysian Malay does not use (TRANSLATION_GUIDE.md, Malaysian register). Matched as whole
 * words, case-insensitively.
 */
const INDONESIANISMS = [
  "silakan", "kamu", "bisa", "unduh", "unggah", "tautan", "faktur", "kuitansi", "ponsel", "handphone", "mengupdate",
  "kantor", "anda sekalian", "udah", "gimana", "aja", "nggak", "tidak bisa",
  "mengunduh", "mengunggah", "memperbarui", "diperbarui", "pembaruan", "dikirimkan", "dikirim ulang",
];

/** Words left in English that the wording rule forbids in UI text. */
const FORBIDDEN_ENGLISH = /\bagent\b/i;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** The ICU signature of a message: argument names, types, select options and plural tags, read from the AST. */
function icuSignature(source: string): string[] {
  const out: string[] = [];
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === 0) continue; // literal
      if (el.type === 1 || el.type === 2 || el.type === 3 || el.type === 4) {
        out.push(`arg:${el.value}:${el.type}`);
        continue;
      }
      if (el.type === 5 || el.type === 6) {
        out.push(`${el.type === 5 ? "plural" : "select"}:${el.value}`);
        for (const [opt, branch] of Object.entries(el.options)) {
          out.push(`opt:${opt}`);
          walk(branch.value);
        }
        continue;
      }
      if (el.type === 7) out.push("pound");
      if (el.type === 8) out.push(`tag:${el.value}`);
    }
  };
  walk(parse(source, { requiresOtherClause: false }) as MessageFormatElement[]);
  return out.sort();
}

const msMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, malay[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ms"; messages: Messages; children?: ReactNode }>;

/** Sample values for the ICU arguments of an English message, as the screens format them. */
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

function Probe({ ns, keys, out }: { ns: Ns; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: Ns, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "ms", messages: msMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("#115 AC1 key parity with English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en`, () => {
      const en = leaves(english[ns]).map(([k]) => k);
      const ms = leaves(malay[ns]).map(([k]) => k);
      expect(ms).toEqual(en);
    });
  }
});

describe("#115 AC2 ICU messages parse and keep their arguments", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every value parses and has the English argument, select and plural signature`, () => {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(malay[ns])) {
        expect(() => parse(value, { requiresOtherClause: false }), key).not.toThrow();
        expect(icuSignature(value), key).toEqual(icuSignature(enMap.get(key) ?? ""));
      }
    });
  }
});

describe("#115 AC3 no empty, placeholder or stray values", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no empty value, no TODO/FIXME/TBD, no raw key`, () => {
      for (const [key, value] of leaves(malay[ns])) {
        expect(value.trim(), key).not.toBe("");
        expect(value, key).not.toMatch(/\b(TODO|FIXME|TBD)\b/);
        expect(value, key).not.toBe(key);
        expect(value, key).not.toContain("[i18n]");
      }
    });
  }
});

describe("#115 AC4 English is left only where it is a code, unit, brand or loanword", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every value equal to English is on the allow-list`, () => {
      const enMap = new Map(leaves(english[ns]));
      const untranslated = leaves(malay[ns])
        .filter(([key, value]) => enMap.get(key) === value && !ALLOWED_EQUAL.has(value))
        .map(([key, value]) => `${key} = ${value}`);
      expect(untranslated).toEqual([]);
    });
  }
});

describe("#115 AC5 Malaysian Malay, not Indonesian, and no forbidden English words", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no Indonesian-only wording and no "agent"`, () => {
      for (const [key, value] of leaves(malay[ns])) {
        for (const word of INDONESIANISMS) {
          const re = new RegExp(`(^|[^\\p{L}])${word.replace(/ /g, "\\s+")}($|[^\\p{L}])`, "iu");
          expect(re.test(value), `${key} contains "${word}"`).toBe(false);
        }
        expect(FORBIDDEN_ENGLISH.test(value), key).toBe(false);
      }
    });
  }
});

describe("#115 AC6 the nine namespaces are registered in LOADERS.ms", () => {
  it("LOADERS.ms holds exactly the nine part-B namespaces", () => {
    expect(Object.keys(LOADERS.ms ?? {}).sort()).toEqual([...NAMESPACES].sort());
  });
});

describe("#115 AC7 every key renders Malay through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: resolves to its Malay text, no [i18n] warning, no raw key`, () => {
      const pairs = leaves(malay[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        expect(value.length > 0, key).toBe(true);
      }
    });
  }
});

function Heading({ ns, k }: { ns: Ns; k: string }) {
  const t = useT(ns) as unknown as (key: string) => string;
  return createElement("h1", null, t(k));
}

describe("#115 AC8 a part-B screen heading renders in Malay", () => {
  it("parties list title and LC record noun use the Malay catalogue", () => {
    render(
      createElement(
        Provide,
        { locale: "ms", messages: msMessages },
        createElement(
          "div",
          null,
          createElement(Heading, { ns: "parties", k: "list.title" }),
          createElement(Heading, { ns: "lc", k: "record.noun" }),
        ),
      ),
    );
    expect(screen.getByRole("heading", { level: 1, name: "Pihak" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "surat kredit" })).toBeTruthy();
    expect(screen.queryByText("Parties")).toBeNull();
    expect(screen.queryByText("Letter of credit")).toBeNull();
  });
});
