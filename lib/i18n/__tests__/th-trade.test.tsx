/**
 * Thai (th) part B: the nine trade namespaces (parties, products, purchasing, sales, money, proceeds, customs, lc,
 * risk). Checks the catalogue against messages/en (exact leaf-key parity, ICU structure with tags, literal Latin
 * words, identical-value list, TODO markers, trailing English full stops), that the nine namespaces are loaded for th,
 * then renders the parties list and the LC record in Thai and asserts that no English label reaches the page.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { PartiesScreen } from "@/components/parties/parties-screen";
import { LcRecord } from "@/components/lc/lc-record";
import { setApiMode } from "@/lib/api/core";
import { resetPartiesMock } from "@/lib/api/parties";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { resetTradeFinanceDb } from "@/lib/api/lc/mock-db";
import { setCurrentDemo } from "@/lib/auth/demo";
import { LOADERS } from "@/lib/i18n/loaders.gen";
import { I18nProvider } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import thParties from "@/messages/th/parties.json";
import thLc from "@/messages/th/lc.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parties",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

const thMessages = { parties: thParties, lc: thLc } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "th"; messages: Messages; children?: ReactNode }>;

function renderTh(node: ReactNode) {
  return render(createElement(Provide, { locale: "th", messages: thMessages }, createElement(Providers, null, node)));
}

beforeEach(() => {
  setApiMode("mock");
  resetPartiesMock();
  resetTradeFinanceDb();
});
afterEach(() => {
  cleanup();
  setCurrentDemo("demo_owner");
  setApiMode(null);
  vi.restoreAllMocks();
});

/** Raw catalogue keys look like `list.title` or `tabs.terms`; none may reach the page. */
function expectNoRawKeys() {
  const text = document.body.textContent ?? "";
  expect(text).not.toMatch(/\b(?:parties|lc)\.[a-z][A-Za-z]*\.[a-z][A-Za-z]*/);
}

function expectNoFallbackWarnings(warn: { mock: { calls: unknown[][] } }) {
  expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[i18n]"))).toEqual([]);
}

describe("th part B renders (real screens)", () => {
  it("renders the parties list with Thai labels and no English labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderTh(createElement(PartiesScreen));
    await waitFor(() => expect(screen.getAllByText("คู่ค้า").length).toBeGreaterThan(0));
    expect(screen.getAllByText(/ทุกคนที่คุณค้าขายหรือทำงานผ่าน/).length).toBeGreaterThan(0);
    for (const english of ["Parties", "Everyone you trade with or work through"]) {
      expect(screen.queryAllByText(english, { exact: true })).toEqual([]);
    }
    expectNoRawKeys();
    expectNoFallbackWarnings(warn);
  });

  it("renders the LC record header and tabs with Thai labels and no English labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderTh(createElement(LcRecord, { id: LC_IDS.alNoor }));
    // Header and tabs. The issuing bank label is shown only once the Terms tab lists fields, so it is not asserted here.
    await waitFor(() => expect(screen.getAllByText("เงื่อนไข").length).toBeGreaterThan(0));
    expect(screen.getAllByText("เล็ตเตอร์ออฟเครดิต").length).toBeGreaterThan(0);
    expect(screen.getAllByText("จำนวนเงิน").length).toBeGreaterThan(0);
    expect(screen.getAllByText("เอกสารที่ต้องการ").length).toBeGreaterThan(0);
    expect(screen.getAllByText("ประวัติ").length).toBeGreaterThan(0);
    for (const english of ["Terms", "Required documents", "History", "Letters of credit", "Amount"]) {
      expect(screen.queryAllByText(english, { exact: true })).toEqual([]);
    }
    expectNoRawKeys();
    expectNoFallbackWarnings(warn);
  });
});

/** The nine part B namespaces. Each must mirror messages/en/<ns>.json exactly. */
const PART_B = ["parties", "products", "purchasing", "sales", "money", "proceeds", "customs", "lc", "risk"] as const;

type Tree = { [key: string]: unknown };

/** Every leaf key of a catalogue tree as a dotted path. */
function leafKeys(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leafKeys(v as Tree, path) : [path];
  });
}

/** Leaf value by dotted key. */
function leafValue(tree: Tree, key: string): string {
  return String(key.split(".").reduce<unknown>((o, k) => (o as Tree)[k], tree));
}

function readCatalogue(path: string): Tree {
  return JSON.parse(readFileSync(join(process.cwd(), path), "utf8")) as Tree;
}

/** Sample values for an English message's arguments, so each Thai message can be formatted like the screen does. */
function sampleValues(english: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of english.matchAll(/\{\s*([A-Za-z_]\w*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  for (const m of english.matchAll(/<([A-Za-z_][\w-]*)>/g)) values[m[1]] = (chunks: unknown) => chunks;
  return values;
}

// A small ICU parser (@formatjs is not a devDependency). It reads a message into literal text, tags (`<b>`, `</b>`),
// `#` markers, and typed arguments whose branches are parsed recursively. Selector keys (`=0`, `one`, `other`, a
// select value) are syntax, not text, so they never reach the literal-text check.
type IcuNode =
  | { text: string }
  | { tag: string }
  | { hash: true }
  | { arg: string; type: string; branches: Record<string, IcuNode[]> };

function parseIcu(source: string): IcuNode[] {
  let i = 0;
  const parseBody = (closing: boolean): IcuNode[] => {
    const out: IcuNode[] = [];
    let buf = "";
    const flush = () => {
      if (buf.trim()) out.push({ text: buf });
      buf = "";
    };
    while (i < source.length) {
      const c = source[i];
      if (c === "}") {
        if (closing) break;
        i++;
        continue;
      }
      if (c === "#") {
        flush();
        out.push({ hash: true });
        i++;
        continue;
      }
      const tag = /^<(\/?)([A-Za-z_][\w-]*)>/.exec(source.slice(i));
      if (tag) {
        flush();
        out.push({ tag: `${tag[1] ? "/" : ""}${tag[2]}` });
        i += tag[0].length;
        continue;
      }
      if (c === "{") {
        flush();
        i++;
        const head = /^\s*([A-Za-z_]\w*)\s*(?:,\s*([a-z]+)\s*)?([,}])/.exec(source.slice(i));
        if (!head) throw new Error(`unparseable argument near "${source.slice(i, i + 24)}"`);
        i += head[0].length;
        const name = head[1];
        if (head[3] === "}") {
          out.push({ arg: name, type: "simple", branches: {} });
          continue;
        }
        const type = head[2] ?? "";
        if (type !== "plural" && type !== "select" && type !== "selectordinal") {
          throw new Error(`unsupported argument type "${type}" for ${name}`);
        }
        const branches: Record<string, IcuNode[]> = {};
        for (;;) {
          const key = /^\s*(=\d+|[A-Za-z_][\w-]*)\s*\{/.exec(source.slice(i));
          if (key) {
            i += key[0].length;
            branches[key[1]] = parseBody(true);
            i++; // the branch's closing brace
            continue;
          }
          if (source[i] === "}") {
            i++;
            break;
          }
          if (/\s/.test(source[i])) {
            i++;
            continue;
          }
          throw new Error(`unparseable selector near "${source.slice(i, i + 24)}"`);
        }
        out.push({ arg: name, type, branches });
        continue;
      }
      buf += c;
      i++;
    }
    flush();
    return out;
  };
  return parseBody(false);
}

/** Argument order and branch order are not significant, so compare a sorted canonical form: arguments with their
 * types and select keys, `#` markers and tags. Literal text is translated and is not compared. */
function canonIcu(nodes: IcuNode[]): string[] {
  return nodes
    .flatMap((n): string[] => {
      if ("text" in n) return [];
      if ("hash" in n) return ["#"];
      if ("tag" in n) return [`<${n.tag}>`];
      const branches = Object.keys(n.branches)
        .sort()
        .map((k) => `${k}=>${canonIcu(n.branches[k]).join("|")}`)
        .join(";");
      return [`${n.arg}:${n.type}{${branches}}`];
    })
    .sort();
}

/** Latin words allowed anywhere: trade codes, standards, document codes, currencies, and brand names. Official
 * scheme and list names and keyboard keys are allowed per key in KEY_ALLOWED_LATIN, with the reason next to them. */
const ALLOWED_LATIN = new Set(
  [
    "AI", "AWB", "BIC", "BL", "B/L", "CAS", "CBM", "CC", "CI", "CIF", "CIF/CIP", "CNPJ", "CoO", "CSV", "CTH", "CTSH",
    "D/A", "D/P", "DG", "D1209", "EEI", "EGM", "EmS", "EODC", "EPCG", "ETA", "ETD", "EUR", "EXW", "Excel", "F-E", "FBN",
    "FIRA", "FOB", "GMP", "HDPE", "HS", "IBAN", "ICC", "ICS2", "IFSC", "IGST", "IMDG", "IRM", "ISO", "ISP98", "ISPM",
    "Incoterm", "Incoterms", "JPEG", "KC", "KYC", "LC", "LUT", "MB", "MOQ", "MRN", "MT700", "MT707", "MT940", "PCFC",
    "PDF", "PI", "PL", "PNG", "PO", "QC", "QR", "REACH", "RFQ", "RoDTEP", "RVC", "S-D", "SDS", "SKU", "SWIFT", "SWIFT/BIC",
    "THC", "TIFF", "UCP", "UN", "UN/ECE", "URDG", "USD", "UTR", "WCO", "WO", "WhatsApp", "GCC", "EXW", "EximFlow",
    "CIP", "SI", "ASTM", "PO-5521", "IN", "VN", "TR", "US", "UK", "EU", "CA", "AU", "CSL", "CH", "SECO", "Word",
    "SGS", "Intertek", "Veritas", "Bureau", "Purser", "Hamburg", "WCO", "EODC",
    // IGST refund check (#355): the Indian return, tax registration, portal and file format names
    "GSTR", "GSTR-1", "GSTIN", "GST", "JSON",
    // refund account status (#366): the Indian customs portal name
    "ICEGATE",
  ].map((w) => w.toLowerCase()),
);

/** Per-key Latin allowances. Each entry is a reason, not a blanket exemption. */
const KEY_ALLOWED_LATIN: Record<string, string[]> = {
  // Official scheme and list names, kept English on purpose (brief: official scheme names keep English).
  "proceeds.licence.schemes.advance_authorisation": ["Advance", "Authorisation"],
  "lc.guarantees.instrument.standby_lc": ["Standby"],
  "risk.screening.lists.us_csl": ["Consolidated", "Screening", "List"],
  "risk.screening.lists.uk_sl": ["Sanctions", "List"],
  "risk.screening.lists.un_sc": ["Security", "Council", "Consolidated", "List"],
  "risk.screening.lists.eu_fsf": ["Financial", "Sanctions", "Files"],
  "risk.screening.lists.ca_sema": ["Canada", "Consolidated", "Autonomous", "Sanctions", "List"],
  "risk.screening.lists.au_dfat": ["Australian", "Sanctions", "Consolidated", "List"],
  "risk.screening.lists.ch_seco": ["Swiss", "sanctions", "list"],
  "risk.screening.listShort.us_csl": ["US", "CSL"],
  "risk.insurance.clause.icc_a": ["ICC"],
  "risk.insurance.clause.icc_b": ["ICC"],
  "risk.insurance.clause.icc_c": ["ICC"],
  "risk.insurance.clause.icc_air": ["ICC", "Air"],
  "products.origin.result.deMinimis": ["De", "minimis"],
  "products.origin.findings.de_minimis": ["De", "minimis"],
  // Keyboard hints name the keys the user presses.
  "lc.scrutiny.keys.spoken": ["J", "K", "S", "Command", "Control"],
  "risk.screening.keysHint": ["F", "C"],
  "purchasing.create.saveHint": ["Enter"],
  "purchasing.lines.hint": ["Excel", "Tab"],
  // Sample MT700 text is the bank's SWIFT message, not prose.
  "lc.create.pastePlaceholder": ["A", "B", "D", "PLACE", "SIGNED", "INVOICE", "COMMERCIAL", "USD100000", "LC-NUMBER"],
  // Example placeholders and product names.
  "products.packing.namePlaceholder": ["HDPE"],
  // A purpose-code example and a version prefix are format samples, not prose.
  "money.rules.remittance_purpose_format": ["P0102"],
  "purchasing.docs.version": ["v"],
  // The standby LC is the official instrument name.
  "lc.guarantees.register.empty.body": ["standby"],
  "lc.guarantees.create.description": ["standby"],
};

/** The Thai prose of a message: literal text only, with parenthesised glosses of 3 words or fewer removed. */
function literalWords(nodes: IcuNode[]): string[] {
  return nodes.flatMap((n): string[] => {
    if ("text" in n) {
      // Temperature units (°C, °F) are symbols, not words.
      const unitFree = n.text.replace(/°\s?[CF]\b/g, " ");
      const prose = unitFree.replace(/\(([^()]*)\)/g, (m, inner: string) => {
        const words = inner.trim().split(/\s+/).filter(Boolean).length;
        const thai = /[฀-๿]/.test(inner);
        return words <= 3 && !thai ? " " : m;
      });
      // A word that starts inside a code such as 46A is part of the code, not a separate word.
      return [...prose.matchAll(/(?<![\w/])[A-Za-z][A-Za-z0-9/&.\-]*/g)].map((m) => m[0]);
    }
    if ("arg" in n) return Object.values(n.branches).flatMap(literalWords);
    return [];
  });
}

/** Keys whose Thai value is identical to English on purpose: codes, brands, placeholders, formats and official names. */
const IDENTICAL_OK = new Set([
  // IGST refund check (#355): the GSTIN label with its value, and two column heads that name a form and the product
  "proceeds.igstCheck.gstin", "proceeds.igstCheck.diff.returnValue", "proceeds.igstCheck.diff.ourValue",
  // Brands, codes, standards and abbreviations the trade uses as-is
  "parties.channels.whatsapp", "parties.bank.fields.iban", "parties.bank.fields.swift", "parties.contacts.fields.whatsapp",
  "parties.documentRules.when.hs", "parties.documentRules.fields.incoterms", "parties.keyFacts.incoterm",
  "parties.commission.fields.namePlaceholder", "parties.list.moreRoles",
  "products.fields.sku", "products.fields.dg", "products.list.dgPill", "products.packing.inner", "products.packing.cbm",
  "products.dgTab.ems", "products.dgTab.unPrefix", "products.prices.range", "products.prices.incoterm",
  "products.specs.between", "products.specs.atLeast", "products.specs.atMost", "products.specs.methodPlaceholder",
  "products.certs.kinds.gmp", "products.certs.kinds.reach", "products.certs.kinds.iso", "products.suppliers.moqValue",
  "products.pl.incoterm", "products.pl.placePlaceholder", "products.grid.moq", "products.bulk.sku",
  "products.origin.rules.CTH", "products.origin.rules.CTSH", "products.origin.rules.CC", "products.origin.rules.RVC",
  "products.origin.rules.WO", "products.origin.screen.subtitle", "products.origin.result.rvcOnly",
  "products.origin.result.inputLine", "products.exportControl.listLine",
  "purchasing.movement.qc", "purchasing.terms.incoterm", "purchasing.docs.version", "purchasing.stock.sku",
  "purchasing.stock.qc", "purchasing.lot.qcTab", "purchasing.inspect.agencyPlaceholder", "purchasing.send.whatsapp",
  "purchasing.rfq.ref", "purchasing.jobWork.transition.title", "purchasing.jobWork.issue.lotOption",
  "sales.source.whatsapp", "sales.fields.incoterm", "sales.send.whatsapp", "sales.analysis.fields.incoterm",
  "sales.chain.proforma", "sales.chain.purchase_order", "sales.cols.ai", "sales.followUp.kinds.whatsapp",
  "sales.order.etd", "sales.order.eta", "sales.costing.pack.rate", "sales.response.channels.whatsapp",
  "sales.proforma.bank.option", "sales.proforma.bank.iban", "sales.proforma.bank.swift", "sales.exportControl.dialog.subtitle",
  "money.receipt.adviceReference", "money.receipt.rateHint", "money.receipt.evidence", "money.forward.rateHint",
  "proceeds.incentive.updateTitle", "customs.flags.igst_status", "customs.form.titleEdit", "customs.facts.igst_status",
  "customs.flags.igstValue.lut", "customs.flags.rodtep_claimed", "lc.bank.register.columns.lc", "lc.bank.route.dp",
  "lc.bank.route.da", "lc.guarantees.rules.urdg_758", "lc.guarantees.rules.isp98", "lc.guarantees.rules.ucp600",
  "lc.create.pastePlaceholder", "proceeds.licence.schemes.epcg", "proceeds.licence.schemes.advance_authorisation",
  "lc.guarantees.instrument.standby_lc",
  // Official scheme, list and clause names (kept English per the brief)
  "risk.screening.lists.us_csl", "risk.screening.lists.uk_sl", "risk.screening.lists.un_sc", "risk.screening.lists.eu_fsf",
  "risk.screening.lists.ca_sema", "risk.screening.lists.au_dfat", "risk.screening.listShort.us_csl",
  "risk.screening.listShort.uk_sl", "risk.screening.listShort.un_sc", "risk.screening.listShort.eu_fsf",
  "risk.insurance.clause.icc_a", "risk.insurance.clause.icc_b", "risk.insurance.clause.icc_c", "risk.insurance.clause.icc_air",
  "risk.insurance.declaration.incoterm", "risk.insurance.pct", "risk.insurance.declaration.timesUplift",
  "risk.claims.history.moved",
  "risk.screening.lists.ch_seco",
  // Format strings and placeholders with no English words
  "products.specs.atLeast",
]);

describe("th part B catalogue parity, ICU, Latin and markers", () => {
  it("loads all nine part B namespaces for th", () => {
    expect(Object.keys(LOADERS.th ?? {})).toEqual(expect.arrayContaining([...PART_B]));
  });

  for (const ns of PART_B) {
    it(`${ns}: exact leaf-key parity with messages/en (no missing and no extra keys)`, () => {
      const en = leafKeys(readCatalogue(`messages/en/${ns}.json`));
      const th = leafKeys(readCatalogue(`messages/th/${ns}.json`));
      const thSet = new Set(th);
      const enSet = new Set(en);
      expect(en.filter((k) => !thSet.has(k))).toEqual([]); // missing in th
      expect(th.filter((k) => !enSet.has(k))).toEqual([]); // extra in th
      expect(th.length).toBe(en.length);
    });

    it(`${ns}: ICU structure (arguments, select and =N keys, tags, # markers) matches English and every value formats`, () => {
      const enTree = readCatalogue(`messages/en/${ns}.json`);
      const thTree = readCatalogue(`messages/th/${ns}.json`);
      const errors: string[] = [];
      const t = createTranslator({
        locale: "th",
        namespace: ns,
        messages: { [ns]: thTree },
        onError: (e: { message: string }) => errors.push(e.message),
      } as never) as unknown as (key: string, values?: Record<string, unknown>) => string;
      for (const key of leafKeys(enTree)) {
        const en = leafValue(enTree, key);
        const th = leafValue(thTree, key);
        expect(canonIcu(parseIcu(th)), key).toEqual(canonIcu(parseIcu(en)));
        t(key, sampleValues(en));
      }
      expect(errors).toEqual([]);
    });

    it(`${ns}: literal Thai text carries no Latin words outside the allowlist`, () => {
      const thTree = readCatalogue(`messages/th/${ns}.json`);
      const leaks: string[] = [];
      for (const key of leafKeys(thTree)) {
        const allowed = new Set([...ALLOWED_LATIN, ...(KEY_ALLOWED_LATIN[`${ns}.${key}`] ?? []).map((w) => w.toLowerCase())]);
        for (const word of literalWords(parseIcu(leafValue(thTree, key)))) {
          if (!allowed.has(word.toLowerCase())) leaks.push(`${key}: ${word}`);
        }
      }
      expect(leaks).toEqual([]);
    });

    it(`${ns}: identical-to-English values are exactly the reviewed set`, () => {
      const enTree = readCatalogue(`messages/en/${ns}.json`);
      const thTree = readCatalogue(`messages/th/${ns}.json`);
      const differs: string[] = [];
      for (const key of leafKeys(enTree)) {
        const id = `${ns}.${key}`;
        if (leafValue(thTree, key) === leafValue(enTree, key)) {
          if (!IDENTICAL_OK.has(id)) differs.push(`${id} is identical to English but not reviewed`);
        } else if (IDENTICAL_OK.has(id)) {
          differs.push(`${id} is in IDENTICAL_OK but differs from English`);
        }
      }
      expect(differs).toEqual([]);
    });

    it(`${ns}: no TODO, FIXME or TBD in any value`, () => {
      const thTree = readCatalogue(`messages/th/${ns}.json`);
      const marked = leafKeys(thTree).filter((k) => /\b(?:TODO|FIXME|TBD)\b/.test(leafValue(thTree, k)));
      expect(marked).toEqual([]);
    });

    it(`${ns}: no value ends with an English full stop after Latin text`, () => {
      const thTree = readCatalogue(`messages/th/${ns}.json`);
      const trailing = leafKeys(thTree).filter((k) => /[A-Za-z]\.$/.test(leafValue(thTree, k).trim()));
      expect(trailing).toEqual([]);
    });
  }
});
