/**
 * #84 AC1/AC3: every key of the nine Japanese trade namespaces (parties, products, purchasing, sales, money, proceeds,
 * customs, lc, risk) resolves through the real provider and useT with Japanese text (no "[i18n]" warning, no raw key
 * path, no empty string, no ICU placeholder left), the key sets match English, and the party drawer renders Japanese
 * labels with no English label left.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LcRecord } from "@/components/lc/lc-record";
import { NewPartyDrawer } from "@/components/parties/new-party-drawer";
import { PartiesScreen } from "@/components/parties/parties-screen";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setCurrentDemo } from "@/lib/auth/demo";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { resetTradeFinanceDb } from "@/lib/api/lc";
import { resetPurchasingMock } from "@/lib/api/purchasing";
import { LOADERS } from "@/lib/i18n/loaders.gen";
import { setApiMode } from "@/lib/api/core";
import { resetPartiesMock } from "@/lib/api/parties";
import { mergeMessages } from "@/lib/i18n/catalogue";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import { enMessages } from "@/lib/i18n/messages";
import enCustoms from "@/messages/en/customs.json";
import enLc from "@/messages/en/lc.json";
import enMoney from "@/messages/en/money.json";
import enParties from "@/messages/en/parties.json";
import enProceeds from "@/messages/en/proceeds.json";
import enProducts from "@/messages/en/products.json";
import enPurchasing from "@/messages/en/purchasing.json";
import enRisk from "@/messages/en/risk.json";
import enSales from "@/messages/en/sales.json";
import jaCustoms from "@/messages/ja/customs.json";
import jaLc from "@/messages/ja/lc.json";
import jaMoney from "@/messages/ja/money.json";
import jaParties from "@/messages/ja/parties.json";
import jaProceeds from "@/messages/ja/proceeds.json";
import jaProducts from "@/messages/ja/products.json";
import jaPurchasing from "@/messages/ja/purchasing.json";
import jaRisk from "@/messages/ja/risk.json";
import jaSales from "@/messages/ja/sales.json";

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

const japanese: Record<Ns, Tree> = {
  parties: jaParties,
  products: jaProducts,
  purchasing: jaPurchasing,
  sales: jaSales,
  money: jaMoney,
  proceeds: jaProceeds,
  customs: jaCustoms,
  lc: jaLc,
  risk: jaRisk,
};

const NAMESPACES = Object.keys(english) as Ns[];
const JAPANESE = /[぀-ヿ㐀-䶿一-鿿]/;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/**
 * Japanese values that are intentionally Latin-only: product codes, units, brand and standard names, document codes,
 * and placeholder-only strings (docs/i18n/TRANSLATION_GUIDE.md §3). Every other non-empty ja value must contain
 * Japanese script.
 */
const ALLOWED_NON_JA = new Set<string>([
  "parties.channels.whatsapp",
  "parties.bank.fields.iban",
  "parties.bank.fields.swift",
  "parties.contacts.fields.whatsapp",
  "parties.documentRules.when.hs",
  "parties.list.moreRoles",
  "parties.commission.fields.namePlaceholder",
  "products.dg.packingGroup",
  "products.units.KGM",
  "products.units.GRM",
  "products.units.LBR",
  "products.units.CMT",
  "products.units.MMT",
  "products.units.MTR",
  "products.fields.sku",
  "products.packing.inner",
  "products.packing.cbm",
  "products.dgTab.ems",
  "products.dgTab.unPrefix",
  "products.prices.range",
  "products.specs.between",
  "products.specs.methodPlaceholder",
  "products.certs.kinds.gmp",
  "products.certs.kinds.reach",
  "products.certs.kinds.iso",
  "products.bulk.sku",
  "products.origin.rules.CTH",
  "products.origin.rules.CTSH",
  "products.origin.rules.CC",
  "products.origin.rules.RVC",
  "products.origin.rules.WO",
  "products.origin.result.rvcOnly",
  "products.origin.result.inputLine",
  "products.exportControl.listLine",
  "purchasing.docs.version",
  "purchasing.stock.sku",
  "purchasing.inspect.agencyPlaceholder",
  "purchasing.send.whatsapp",
  "sales.source.whatsapp",
  "sales.send.whatsapp",
  "sales.chain.proforma",
  "sales.chain.purchase_order",
  "sales.cols.ai",
  "sales.followUp.kinds.whatsapp",
  "sales.order.etd",
  "sales.order.eta",
  "sales.costing.pack.rate",
  "sales.response.channels.whatsapp",
  "sales.proforma.bank.iban",
  "sales.proforma.bank.swift",
  "money.receipt.adviceReference",
  "money.receipt.rateHint",
  "money.receipt.evidence",
  "money.forward.rateHint",
  "proceeds.request.declarations",
  "proceeds.licence.schemes.epcg",
  "customs.flags.rodtep_claimed",
  "customs.flags.igst_status",
  "customs.flags.igstValue.lut",
  "customs.form.titleEdit",
  "customs.facts.igst_status",
  "lc.bank.route.dp",
  "lc.bank.route.da",
  "lc.record.ended",
  "lc.guarantees.rules.urdg_758",
  "lc.guarantees.rules.isp98",
  "lc.guarantees.rules.ucp600",
  "risk.screening.listShort.eu_fsf",
  "risk.insurance.clause.icc_a",
  "risk.insurance.clause.icc_b",
  "risk.insurance.clause.icc_c",
  "risk.insurance.clause.icc_air",
  "risk.insurance.pct",
  "risk.insurance.declaration.timesUplift",
  "risk.claims.history.moved",
  "purchasing.jobWork.record.perUnit",
  "purchasing.jobWork.transition.title",
]);

/**
 * Latin words of three or more letters that may appear in Japanese text. Code tokens pass by shape: all-caps codes
 * (SWIFT, IBAN, EGM, MRN), tokens with an inner capital or digit (WhatsApp, EximFlow, RoDTEP, EmS, ICS2), as they are
 * written in the English source. The few plain English words that are proper names or file formats are listed here.
 * Any other Latin word is an English word left in the Japanese, which fails the test.
 */
const ALLOWED_LATIN_WORDS = new Set<string>([
  "Excel", // spreadsheet product name in import instructions
  "CSV", "PDF", "Word", // file formats users upload
  "Web", // Webサイト, the standard term for a website
  "Tab", "Enter", "Command", "Control", // keyboard keys in hints
  "Intertek", "Bureau", "Veritas", // inspection agency brands in the placeholder
  "Air", "Advance", "Authorisation", "Purser", // clause names, the AI assistant's name
]);
const isCodeToken = (w: string) => w === w.toUpperCase() || /[a-z][A-Z]/.test(w) || /\d/.test(w);

/**
 * Sample values for the ICU arguments of an English message, so each Japanese message can be formatted the way the
 * screen formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant, and
 * every other argument gets a short placeholder.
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
  // Rich-text tags such as <b></b> take a formatter, not a value: pass each one through unchanged.
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) {
    values[m[1]] = (chunks: unknown) => chunks;
  }
  return values;
}

const jaMessages = mergeMessages(enMessages, japanese as unknown as Partial<Messages>) as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ja"; messages: Messages; children?: ReactNode }>;

/** Renders each key through the real useT path with the Japanese catalogue, collecting the output. */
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
    render(createElement(Provide, { locale: "ja", messages: jaMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 every ja trade key renders Japanese through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Japanese text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(japanese[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      const enPairs = new Map(leaves(english[ns]));
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        // English keeps a few keys intentionally empty (docs/i18n/TRANSLATION_GUIDE.md §4); those stay empty.
        if (enPairs.get(key) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        if (enPairs.get(key) !== "" && !ALLOWED_NON_JA.has(`${ns}.${key}`)) expect(rendered, key).toMatch(JAPANESE);
      }
      // Every English key exists in the Japanese file, so no key falls back to English.
      const enKeys = new Set(enPairs.keys());
      const jaKeys = new Set(keys);
      expect([...enKeys].filter((k) => !jaKeys.has(k))).toEqual([]);
    });
  }
});

describe("AC3 a trade screen renders Japanese labels, with no English left", () => {
  beforeEach(() => {
    setApiMode("mock");
    resetPartiesMock();
  });

  it("renders the new-party drawer in Japanese: 取引先を追加 title, no English title or field label", () => {
    render(
      <Providers>
        <Provide locale="ja" messages={jaMessages}>
          <NewPartyDrawer open onClose={() => {}} />
        </Provide>
      </Providers>,
    );
    expect(screen.getAllByText("取引先を追加").length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain("正式名称");
    expect(document.body.textContent).not.toContain("Add party");
    expect(document.body.textContent).not.toContain("Legal name");
    expect(document.body.textContent).not.toMatch(/\bcreate\.[a-zA-Z]+/);
    expect(document.body.textContent).not.toMatch(/\{[A-Za-z_]\w*\}/);
  });
});

/**
 * The Japanese value as a reader sees its words: ICU argument names, plural/select keywords (other, =0), braces and
 * rich-text tags are removed, the branch text is kept.
 */
function visibleText(value: string): string {
  return value
    .replace(/<\/?[A-Za-z_][\w-]*>/g, " ")
    .replace(/\{\s*[A-Za-z_]\w*\s*(,\s*(plural|select|selectordinal)\s*,)?/g, " ")
    .replace(/[A-Za-z_]\w*\s*(?=\{)/g, " ")
    .replace(/=\d+|\bother\b/g, " ")
    .replace(/[{}]/g, " ");
}

describe("AC2 no English words or camelCase identifiers in the Japanese text", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no camelCase identifier and no unlisted Latin word of 3+ letters`, () => {
      const problems: string[] = [];
      for (const [key, value] of leaves(japanese[ns])) {
        const text = visibleText(value);
        // camelCase or snake_case identifiers (valueDate, rodtep_claimed), not brand tokens such as WhatsApp.
        for (const id of text.match(/\b[a-z]+(?:[A-Z][A-Za-z]*|_[a-z_]+)\b/g) ?? []) problems.push(`${key}: identifier "${id}" in "${value}"`);
        for (const word of text.match(/[A-Za-z]{3,}/g) ?? []) {
          const allowed = isCodeToken(word) || ALLOWED_LATIN_WORDS.has(word);
          if (!allowed) problems.push(`${key}: "${word}" in "${value}"`);
        }
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("AC3 the parties list and the LC record headers render in Japanese", () => {
  beforeEach(() => {
    setApiMode("mock");
    resetPartiesMock();
    resetTradeFinanceDb();
    resetPurchasingMock();
    setCurrentDemo("demo_owner");
  });
  afterEach(() => {
    setApiMode(null);
    setCurrentDemo(null);
  });

  it("the parties list shows 取引先 as its heading, not Parties", () => {
    render(
      <Providers>
        <Provide locale="ja" messages={jaMessages}>
          <PartiesScreen />
        </Provide>
      </Providers>,
    );
    expect(screen.getAllByRole("heading", { name: "取引先" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "Parties" })).toBeNull();
  });

  it("the LC record shows the Japanese back link 信用状 and no English register title", async () => {
    renderWithProviders(
      <Provide locale="ja" messages={jaMessages}>
        <LcRecord id={LC_IDS.alNoor} />
      </Provide>,
    );
    expect((await screen.findAllByRole("link", { name: "信用状" })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Letters of credit" })).toBeNull();
  });
});

describe("AC4 the loader registry ships every ja namespace of part B", () => {
  it("LOADERS.ja has the nine trade namespaces", () => {
    // Other parts (A, C) also register ja namespaces; part B must ship all nine of its own.
    const registered = Object.keys(LOADERS.ja ?? {});
    for (const ns of NAMESPACES) expect(registered).toContain(ns);
  });
});
