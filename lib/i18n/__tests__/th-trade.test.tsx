/**
 * Thai (th) part B: the nine trade namespaces (parties, products, purchasing, sales, money, proceeds, customs, lc,
 * risk). Checks the catalogue against messages/en (exact leaf-key parity, ICU structure, Latin words, TODO markers,
 * trailing English full stops), then renders the parties list and the LC record in Thai and asserts that no English
 * label reaches the page.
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

// ICU structure. A small parser (@formatjs is not a devDependency) reads each message into its arguments, their
// types, their selector keys (`=0`, `one`, `other`, a select value) and the number of `#` in each branch. The Thai
// value must have the same structure as the English one; the words inside branches may differ.
type IcuNode = { arg: string; type: string; branches: Record<string, IcuSig> } | { hashes: number };
type IcuSig = IcuNode[];

function parseIcu(text: string): IcuSig {
  let i = 0;
  const parseBody = (closing: boolean): IcuSig => {
    const out: IcuSig = [];
    let hashes = 0;
    const flushHashes = () => {
      if (hashes) out.push({ hashes });
      hashes = 0;
    };
    while (i < text.length) {
      const c = text[i];
      if (c === "}") {
        if (closing) break;
        i++;
        continue;
      }
      if (c === "#") {
        hashes++;
        i++;
        continue;
      }
      if (c === "{") {
        flushHashes();
        i++;
        const head = /^\s*([A-Za-z_]\w*)\s*(?:,\s*([a-z]+)\s*)?([,}])/.exec(text.slice(i));
        if (!head) throw new Error(`unparseable argument near "${text.slice(i, i + 24)}"`);
        i += head[0].length;
        const name = head[1];
        if (head[3] === "}") {
          out.push({ arg: name, type: "simple", branches: {} });
          continue;
        }
        const type = head[2] ?? "";
        const branches: Record<string, IcuSig> = {};
        if (type === "plural" || type === "select" || type === "selectordinal") {
          for (;;) {
            const key = /^\s*(=\d+|[A-Za-z_][\w-]*)\s*\{/.exec(text.slice(i));
            if (key) {
              i += key[0].length;
              branches[key[1]] = parseBody(true);
              i++; // the branch's closing brace
              continue;
            }
            if (text[i] === "}") {
              i++;
              break;
            }
            if (/\s/.test(text[i])) {
              i++;
              continue;
            }
            throw new Error(`unparseable selector near "${text.slice(i, i + 24)}"`);
          }
        } else {
          throw new Error(`unsupported argument type "${type}" for ${name}`);
        }
        out.push({ arg: name, type, branches });
        continue;
      }
      i++;
    }
    flushHashes();
    return out;
  };
  return parseBody(false);
}

/** Argument order and branch order are not significant in ICU, so compare a sorted canonical form. */
function canonIcu(sig: IcuSig): string[] {
  return sig
    .map((n) =>
      "hashes" in n
        ? `#${n.hashes}`
        : `${n.arg}:${n.type}{${Object.keys(n.branches)
            .sort()
            .map((k) => `${k}=>${canonIcu(n.branches[k]).join("|")}`)
            .join(";")}}`,
    )
    .sort();
}

/** Latin words a Thai value may keep: official scheme, list and form names, codes, brands, keyboard keys and terms. */
const ALLOWED_LATIN = new Set(
  [
    // Trade and customs codes, documents and standards
    "A", "B", "C", "D", "F", "J", "K", "S", "n", "c", "v", "BL", "B/L", "D/A", "D/P", "CI", "PL", "PI", "PO", "AWB", "CoO", "BIC",
    "SWIFT", "SWIFT/BIC", "IBAN", "IFSC", "CNPJ", "EUR", "USD", "CAD", "HS", "HS6", "CTH", "CTSH", "CC", "CTH_OR_RVC",
    "RVC", "WO", "CAS", "CBM", "DG", "EmS", "F-E", "S-D", "GMP", "REACH", "SDS", "ISO", "Halal", "Kosher", "HDPE", "MOQ",
    "MB", "PDF", "PNG", "JPEG", "TIFF", "CSV", "Excel", "Word", "QR", "SKU", "sku", "PO-5521", "LC", "LC-NUMBER",
    "MT700", "MT707", "MT940", "P0102", "PLACE", "SIGNED", "INVOICE", "COMMERCIAL", "USD100000", "A", "EODC", "EGM",
    "FBN", "FIRA", "IRM", "PCFC", "THC", "UTR", "EEI", "MRN", "ISPM", "ASTM", "D1209", "IMDG", "UN", "UN/ECE", "ICS2",
    "KYC", "QC", "KC", "ICC", "ISP98", "URDG", "UCP", "GCC", "WCO", "RFQ", "rfq", "po", "ETA", "ETD", "FOB", "CIF",
    "CIF/CIP", "EXW", "Incoterm", "Incoterms", "IGST", "LUT", "EPCG", "RoDTEP", "minimis", "De", "De minimis",
    "Advance", "Authorisation", "Standby", "Export", "General", "Manifest", "Open", "account", "Hamburg", "Purser",
    "EximFlow", "WhatsApp", "AI", "IN", "VN", "TR", "US", "UK", "EU", "UN", "GMP", "DG", "SI", "UN",
    // Sanctions list and screening official names
    "Australian", "Autonomous", "Canada", "Consolidated", "Council", "Financial", "Files", "List", "Sanctions",
    "Screening", "Security", "CSL", "Bureau", "Veritas", "Intertek", "SGS", "Command", "Control", "Enter", "Tab",
    "catch-all",
  ].map((w) => w.toLowerCase()),
);

/** The part of a Thai value that is Thai prose: ICU syntax, tags and parenthesised Latin glosses are removed. */
function latinWordsOf(value: string): string[] {
  let s = value;
  s = s.replace(/\{\s*[A-Za-z_]\w*\s*,\s*(?:plural|select|selectordinal)\s*,/g, "{");
  s = s.replace(/(?:=\d+|\b[A-Za-z_][\w-]*)\s*\{/g, "{");
  s = s.replace(/\{\s*[A-Za-z_]\w*\s*\}/g, " ");
  s = s.replace(/<\/?[A-Za-z_][\w-]*>/g, " ");
  s = s.replace(/\{|\}/g, " ");
  s = s.replace(/\([^()]*\)/g, (m) => (/[฀-๿]/.test(m) ? m : " "));
  return [...s.matchAll(/[A-Za-z][A-Za-z0-9/&.\-]*/g)].map((m) => m[0]);
}

describe("th part B catalogue parity, ICU, Latin and markers", () => {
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

    it(`${ns}: ICU structure (arguments, select and =N keys, # counts) matches English and every value formats`, () => {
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

    it(`${ns}: Latin words per value are on the reviewed allowlist`, () => {
      const thTree = readCatalogue(`messages/th/${ns}.json`);
      const leaks: string[] = [];
      for (const key of leafKeys(thTree)) {
        for (const word of latinWordsOf(leafValue(thTree, key))) {
          if (!ALLOWED_LATIN.has(word.toLowerCase())) leaks.push(`${key}: ${word}`);
        }
      }
      expect(leaks).toEqual([]);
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
