/**
 * Turkish (tr) part B: the nine trade namespaces (parties, products, purchasing, sales, money, proceeds, customs, lc,
 * risk). Checks the catalogue against messages/en: exact leaf-key parity, ICU structure (arguments, select and =N keys,
 * tags, # markers) with every value formatting, the identical-to-English list both ways, English words left in Turkish
 * prose, TODO markers, and that the nine namespaces load for tr. Then renders the parties list and the LC record through
 * the real provider and useT, with no "[i18n]" warning, and asserts Turkish labels appear and English ones do not.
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
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import trParties from "@/messages/tr/parties.json";
import trLc from "@/messages/tr/lc.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parties",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

const trMessages = { parties: trParties, lc: trLc } as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "tr"; messages: Messages; children?: ReactNode }>;

function renderTr(node: ReactNode) {
  return render(createElement(Provide, { locale: "tr", messages: trMessages }, createElement(Providers, null, node)));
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

describe("tr part B renders (real screens) and the real provider", () => {
  it("loads all nine part B namespaces for tr", () => {
    expect(Object.keys(LOADERS.tr ?? {})).toEqual(expect.arrayContaining([...PART_B]));
  });

  it("useT resolves Turkish through the real provider without an [i18n] warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    function Probe() {
      const t = useT("lc");
      return createElement("span", { "data-testid": "probe" }, t("tabs.terms"));
    }
    renderTr(createElement(Probe));
    expect(screen.getByTestId("probe").textContent).toBe("Koşullar");
    expectNoFallbackWarnings(warn);
  });

  it("renders the parties list with Turkish labels and no English labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderTr(createElement(PartiesScreen));
    await waitFor(() => expect(screen.getAllByText("Cariler").length).toBeGreaterThan(0));
    expect(screen.getAllByText(/Ticaret yaptığınız ya da aracılığıyla çalıştığınız herkes/).length).toBeGreaterThan(0);
    for (const english of ["Parties", "Everyone you trade with or work through"]) {
      expect(screen.queryAllByText(english, { exact: true })).toEqual([]);
    }
    expectNoRawKeys();
    expectNoFallbackWarnings(warn);
  });

  it("renders the LC record tabs with Turkish labels and no English labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderTr(createElement(LcRecord, { id: LC_IDS.alNoor }));
    // The issuing bank and balance labels are not asserted as present: they show on the Terms tab and in the header
    // only once their data loads. They are asserted absent in English.
    await waitFor(() => expect(screen.getAllByText("Koşullar").length).toBeGreaterThan(0));
    expect(screen.getAllByText("Gerekli belgeler").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Geçmiş").length).toBeGreaterThan(0);
    for (const english of ["Terms", "Required documents", "History", "Parties", "Issuing bank", "Balance"]) {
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

/** Sample values for an English message's arguments, so each Turkish message can be formatted like the screen does. */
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

/** Latin codes and names that may appear in any Turkish value: standards, document codes, currencies, product brands
 * and the platform name. Kept short on purpose; anything else is allowed per key in KEY_ALLOWED_LATIN, with a reason. */
const SHARED_CODES = new Set(
  [
    "AI", "BL", "CI", "CIF", "CSV", "EximFlow", "FOB", "HS", "IBAN", "Incoterm", "ISO", "MT700", "MT707", "PDF", "PI",
    "PL", "PO", "SKU", "SWIFT", "UCP", "URDG", "ISP98", "WhatsApp", "LC", "D/P", "D/A",
  ].map((w) => w.toLowerCase()),
);

/** English words that must not appear in Turkish prose. A hit means a value was left in English. Turkish words that
 * happen to match a common English word (Limit, Net, Portal, Global, Test, Proforma, Not = note) are not on this list. */
const ENGLISH_WORDS = new Set(
  [
    "the", "and", "of", "with", "your", "you", "are", "this", "that", "will", "from", "we", "our", "have", "has",
    "can", "must", "please", "add", "save", "cancel", "edit", "status", "terms", "history", "parties", "party", "bank",
    "balance", "issuing", "required", "documents", "shipment", "amount", "supplier", "customer", "buyer", "invoice",
    "payment", "open", "new", "list", "search", "screen", "claim", "policy",
  ].map((w) => w.toLowerCase()),
);

/** Per-key Latin allowances. Each entry is a reason, not a blanket exemption, and each word must occur in its value. */
const KEY_ALLOWED_LATIN: Record<string, string[]> = {
  // Official scheme and list names, kept English on purpose (the brief keeps official scheme and list names).
  "proceeds.licence.schemes.advance_authorisation": ["Advance", "Authorisation"],
  "products.origin.result.deMinimis": ["De", "minimis"],
  "products.origin.findings.de_minimis": ["De", "minimis"],
  // Keyboard hints name the keys the user presses.
  "lc.scrutiny.keys.spoken": ["J", "K", "S", "Command", "Control"],
  "risk.screening.keysHint": ["F", "C"],
  // Sample MT700 text is the bank's SWIFT message, not prose.
  "lc.create.pastePlaceholder": ["COMMERCIAL", "INVOICE", "SIGNED", "PLACE", "LC-NUMBER", "USD100000"],
  // A purpose-code example is a format sample, not prose.
  "money.rules.remittance_purpose_format": ["P0102"],
  // Product and place names in placeholders.
  "products.pl.placePlaceholder": ["Hamburg"],
  "purchasing.inspect.agencyPlaceholder": ["Intertek", "Veritas", "Bureau", "SGS"],
  "products.specs.methodPlaceholder": ["ASTM", "D1209"],
};

/** The literal Turkish prose of a message: literal text only, with parenthesised glosses of 3 words or fewer removed. */
function literalWords(nodes: IcuNode[]): string[] {
  return nodes.flatMap((n): string[] => {
    if ("text" in n) {
      const prose = n.text.replace(/\(([^()]*)\)/g, (m, inner: string) => {
        const words = inner.trim().split(/\s+/).filter(Boolean).length;
        return words <= 3 ? " " : m;
      });
      // A run of letters, digits and code punctuation. Runs with Turkish letters (editöründe) are Turkish, not English,
      // and runs that start with a digit (46A) are codes; only pure ASCII words starting with a letter are checked.
      return [...prose.matchAll(/[\p{L}\p{N}/&.\-]+/gu)].map((m) => m[0]).filter((w) => /^[A-Za-z][\x00-\x7F]*$/.test(w));
    }
    if ("arg" in n) return Object.values(n.branches).flatMap(literalWords);
    return [];
  });
}

/** Keys whose Turkish value is identical to English on purpose: unit symbols, codes, brands, format strings, and
 * Turkish words that are spelled the same way (Limit, Net, Portal, Global, Test, Proforma, Incoterm). */
const IDENTICAL_OK = new Set(
  [
    "parties.channels.whatsapp", "parties.channels.portal", "parties.bank.fields.iban", "parties.bank.fields.swift",
    "parties.contacts.fields.whatsapp", "parties.documentRules.when.hs", "parties.documentRules.fields.incoterms",
    "parties.credit.limit", "parties.list.moreRoles", "parties.keyFacts.incoterm", "parties.commission.fields.namePlaceholder",
    "products.units.KGM", "products.units.GRM", "products.units.LBR", "products.units.CMT", "products.units.MMT",
    "products.units.MTR", "products.fields.sku", "products.fields.dg", "products.list.dgPill", "products.packing.inner",
    "products.packing.cbm", "products.packing.net_weight", "products.dgTab.ems", "products.dgTab.unPrefix",
    "products.prices.range", "products.prices.incoterm", "products.specs.between", "products.specs.atLeast",
    "products.specs.atMost", "products.specs.methodPlaceholder", "products.certs.kinds.gmp", "products.certs.kinds.reach",
    "products.certs.kinds.iso", "products.pl.incoterm", "products.pl.placePlaceholder", "products.bulk.sku",
    "products.origin.rules.CTH", "products.origin.rules.CTSH", "products.origin.rules.CC", "products.origin.rules.RVC",
    "products.origin.rules.WO", "products.origin.screen.subtitle", "products.origin.result.deMinimis",
    "products.origin.result.inputLine", "products.origin.findings.de_minimis", "products.exportControl.listLine",
    "purchasing.movement.qc", "purchasing.terms.incoterm", "purchasing.docs.version", "purchasing.stock.sku",
    "purchasing.stock.qc", "purchasing.lot.qcTab", "purchasing.inspect.agencyPlaceholder", "purchasing.send.whatsapp",
    "purchasing.rfq.ref", "purchasing.jobWork.transition.title", "purchasing.jobWork.issue.lotOption",
    "sales.source.whatsapp", "sales.fields.incoterm", "sales.send.whatsapp", "sales.analysis.fields.incoterm",
    "sales.chain.proforma", "sales.chain.purchase_order", "sales.followUp.kinds.whatsapp", "sales.order.etd",
    "sales.order.eta", "sales.response.channels.whatsapp", "sales.proforma.bank.option", "sales.proforma.bank.iban",
    "sales.proforma.bank.swift", "sales.exportControl.dialog.subtitle", "money.invoice.kindShort.proforma",
    "money.receipt.adviceReference", "money.receipt.rateHint", "money.receipt.evidence", "money.forward.rateHint",
    "money.forward.spot", "proceeds.incentive.updateTitle", "proceeds.licence.schemes.advance_authorisation",
    "proceeds.licence.schemes.epcg", "customs.flags.rodtep_claimed", "customs.flags.igstValue.lut",
    "customs.form.titleEdit", "customs.via.portal", "customs.facts.igst_status", "lc.create.pastePlaceholder",
    "lc.bank.route.dp", "lc.bank.route.da", "lc.facilities.limit", "lc.record.ended", "lc.guarantees.rules.urdg_758",
    "lc.guarantees.rules.isp98", "lc.guarantees.rules.ucp600", "risk.screening.listShort.fake",
    "risk.insurance.clause.icc_a", "risk.insurance.clause.icc_b", "risk.insurance.clause.icc_c",
    "risk.insurance.form.limit", "risk.insurance.declaration.incoterm", "risk.claims.fields.net",
    "risk.claims.history.moved", "risk.exportLicences.kind.global",
  ],
);

describe("tr part B catalogue parity, ICU, English words and markers", () => {
  for (const ns of PART_B) {
    it(`${ns}: exact leaf-key parity with messages/en (no missing and no extra keys)`, () => {
      const en = leafKeys(readCatalogue(`messages/en/${ns}.json`));
      const tr = leafKeys(readCatalogue(`messages/tr/${ns}.json`));
      const trSet = new Set(tr);
      const enSet = new Set(en);
      expect(en.filter((k) => !trSet.has(k))).toEqual([]); // missing in tr
      expect(tr.filter((k) => !enSet.has(k))).toEqual([]); // extra in tr
      expect(tr.length).toBe(en.length);
    });

    it(`${ns}: ICU structure (arguments, select and =N keys, tags, # markers) matches English and every value formats`, () => {
      const enTree = readCatalogue(`messages/en/${ns}.json`);
      const trTree = readCatalogue(`messages/tr/${ns}.json`);
      const errors: string[] = [];
      const t = createTranslator({
        locale: "tr",
        namespace: ns,
        messages: { [ns]: trTree },
        onError: (e: { message: string }) => errors.push(e.message),
      } as never) as unknown as (key: string, values?: Record<string, unknown>) => string;
      for (const key of leafKeys(enTree)) {
        const en = leafValue(enTree, key);
        const tr = leafValue(trTree, key);
        expect(canonIcu(parseIcu(tr)), key).toEqual(canonIcu(parseIcu(en)));
        t(key, sampleValues(en));
      }
      expect(errors).toEqual([]);
    });

    it(`${ns}: English words do not survive in Turkish prose (shared codes and per-key allowances only)`, () => {
      const trTree = readCatalogue(`messages/tr/${ns}.json`);
      const leaks: string[] = [];
      for (const key of leafKeys(trTree)) {
        const perKey = (KEY_ALLOWED_LATIN[`${ns}.${key}`] ?? []).map((w) => w.toLowerCase());
        for (const word of literalWords(parseIcu(leafValue(trTree, key)))) {
          const lower = word.toLowerCase();
          if (!ENGLISH_WORDS.has(lower)) continue;
          if (SHARED_CODES.has(lower) || perKey.includes(lower)) continue;
          leaks.push(`${key}: ${word}`);
        }
      }
      expect(leaks).toEqual([]);
    });

    it(`${ns}: every per-key allowance names a word that really appears in that value`, () => {
      const trTree = readCatalogue(`messages/tr/${ns}.json`);
      const stale: string[] = [];
      for (const [id, words] of Object.entries(KEY_ALLOWED_LATIN)) {
        if (!id.startsWith(`${ns}.`)) continue;
        const key = id.slice(ns.length + 1);
        const found = new Set(literalWords(parseIcu(leafValue(trTree, key))).map((w) => w.toLowerCase()));
        for (const word of words) {
          if (!found.has(word.toLowerCase()) && !leafValue(trTree, key).includes(word)) stale.push(`${id}: ${word}`);
        }
      }
      expect(stale).toEqual([]);
    });

    it(`${ns}: identical-to-English values are exactly the reviewed set, both ways`, () => {
      const enTree = readCatalogue(`messages/en/${ns}.json`);
      const trTree = readCatalogue(`messages/tr/${ns}.json`);
      const differs: string[] = [];
      for (const key of leafKeys(enTree)) {
        const id = `${ns}.${key}`;
        if (leafValue(trTree, key) === leafValue(enTree, key)) {
          if (!IDENTICAL_OK.has(id)) differs.push(`${id} is identical to English but not reviewed`);
        } else if (IDENTICAL_OK.has(id)) {
          differs.push(`${id} is in IDENTICAL_OK but differs from English`);
        }
      }
      expect(differs).toEqual([]);
    });

    it(`${ns}: no TODO, FIXME or TBD in any value`, () => {
      const trTree = readCatalogue(`messages/tr/${ns}.json`);
      const marked = leafKeys(trTree).filter((k) => /\b(?:TODO|FIXME|TBD)\b/.test(leafValue(trTree, k)));
      expect(marked).toEqual([]);
    });
  }
});
