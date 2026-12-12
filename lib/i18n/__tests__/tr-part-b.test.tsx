/**
 * Turkish (tr) part B: the nine trade namespaces (parties, products, purchasing, sales, money, proceeds, customs, lc,
 * risk), checked against messages/en the way part A's tr-platform test checks the platform namespaces:
 *
 * (a) the same leaf keys in the same order as English, with no missing or extra keys, and LOADERS.tr registers every
 *     part B namespace;
 * (b) the same ICU structure per key, parsed with @formatjs/icu-messageformat-parser: arguments, number, date and time,
 *     select keys, plural selectors (=0, one, other), `#` tagged with the branch it sits in, and tags;
 * (c) a value identical to English must be in IDENTICAL_OK with a reason for that key;
 * (d) a word of four or more letters in the Turkish literal text (plural and select branches included) that is also
 *     in the English value must be in LOANWORD_GLOBAL (brands, codes, true homographs) or LOANWORD_SCOPED for that key;
 * (e) no TODO, FIXME or TBD in any value;
 * (f) no case suffix glued to a placeholder (such as "%{pct}'i" or "{count}ı");
 * (g) cheap term negatives: "Navlun acentesi", "Vazgeç", "Hesap azaltma", and "düzenle" for an English "Issue" action;
 * (h) every key resolves through the real I18nProvider and useT with no [i18n] warnings and no raw keys;
 * (i) the parties list and the LC record render Turkish, with English negatives.
 */
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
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
import enCustoms from "@/messages/en/customs.json";
import enLc from "@/messages/en/lc.json";
import enMoney from "@/messages/en/money.json";
import enParties from "@/messages/en/parties.json";
import enProceeds from "@/messages/en/proceeds.json";
import enProducts from "@/messages/en/products.json";
import enPurchasing from "@/messages/en/purchasing.json";
import enRisk from "@/messages/en/risk.json";
import enSales from "@/messages/en/sales.json";
import trCustoms from "@/messages/tr/customs.json";
import trLc from "@/messages/tr/lc.json";
import trMoney from "@/messages/tr/money.json";
import trParties from "@/messages/tr/parties.json";
import trProceeds from "@/messages/tr/proceeds.json";
import trProducts from "@/messages/tr/products.json";
import trPurchasing from "@/messages/tr/purchasing.json";
import trRisk from "@/messages/tr/risk.json";
import trSales from "@/messages/tr/sales.json";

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

const turkish: Record<Ns, Tree> = {
  parties: trParties,
  products: trProducts,
  purchasing: trPurchasing,
  sales: trSales,
  money: trMoney,
  proceeds: trProceeds,
  customs: trCustoms,
  lc: trLc,
  risk: trRisk,
};

const NAMESPACES = Object.keys(english) as Ns[];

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

/**
 * Values identical to English on purpose, each with the reason for that key. Only values that are identical in the
 * Turkish catalogues are listed: units, codes, brands, format strings, and Turkish words spelled the same way.
 */
const IDENTICAL_OK = new Map<string, string>([
  ["proceeds.igstCheck.gstin", "GSTIN, the Indian tax registration number name, with its value"],
  ["proceeds.igstCheck.diff.returnValue", "GSTR-1, the Indian return form name used as a column head"],
  ["proceeds.igstCheck.diff.ourValue", "EximFlow, the product name used as a column head"],
  ["parties.channels.whatsapp", "WhatsApp product name"],
  ["parties.channels.portal", "Portal, the Turkish word for a web portal"],
  ["parties.bank.fields.iban", "IBAN, the bank account number standard"],
  ["parties.bank.fields.swift", "SWIFT / BIC, the bank identifier standard"],
  ["parties.contacts.fields.whatsapp", "WhatsApp product name"],
  ["parties.documentRules.when.hs", "HS, the Harmonized System code, with the list argument"],
  ["parties.documentRules.fields.incoterms", "Incoterms, the trade term used as written"],
  ["parties.credit.limit", "limit, the Turkish word spelled the same way"],
  ["parties.list.moreRoles", "count argument only"],
  ["parties.keyFacts.incoterm", "Incoterm, the trade term used as written"],
  ["parties.commission.fields.namePlaceholder", "GCC 2027, a sample scheme name"],
  ["products.units.KGM", "kilogram unit symbol, the same in Turkish"],
  ["products.units.GRM", "gram unit symbol, the same in Turkish"],
  ["products.units.LBR", "pound unit symbol, the same in Turkish"],
  ["products.units.CMT", "centimetre unit symbol, the same in Turkish"],
  ["products.units.MMT", "millimetre unit symbol, the same in Turkish"],
  ["products.units.MTR", "metre unit symbol, the same in Turkish"],
  ["products.fields.sku", "SKU, the stock keeping unit code"],
  ["products.fields.dg", "DG, the dangerous goods code"],
  ["products.list.dgPill", "DG, the dangerous goods code"],
  ["products.packing.inner", "count and type arguments only"],
  ["products.packing.cbm", "CBM, the cubic metre shipping abbreviation"],
  ["products.packing.net_weight", "Net, the Turkish word spelled the same way (net weight)"],
  ["products.dgTab.ems", "EmS, the emergency schedule code"],
  ["products.dgTab.unPrefix", "UN, the UN number prefix"],
  ["products.prices.range", "min and max arguments only"],
  ["products.prices.incoterm", "Incoterm, the trade term used as written"],
  ["products.specs.between", "min, max and unit arguments only"],
  ["products.specs.atLeast", "min and unit arguments only"],
  ["products.specs.atMost", "max and unit arguments only"],
  ["products.specs.methodPlaceholder", "ASTM D1209, a test method reference"],
  ["products.certs.kinds.gmp", "GMP, the good manufacturing practice code"],
  ["products.certs.kinds.reach", "REACH, the EU chemicals regulation name"],
  ["products.certs.kinds.iso", "ISO, the standards body code"],
  ["products.pl.incoterm", "Incoterm, the trade term used as written"],
  ["products.pl.placePlaceholder", "Hamburg, a sample city"],
  ["products.bulk.sku", "SKU, the stock keeping unit code"],
  ["products.origin.rules.CTH", "CTH, the change in tariff heading rule code"],
  ["products.origin.rules.CTSH", "CTSH, the change in tariff subheading rule code"],
  ["products.origin.rules.CC", "CC, the change in chapter rule code"],
  ["products.origin.rules.RVC", "RVC, the regional value content rule code"],
  ["products.origin.rules.WO", "WO, the wholly obtained rule code"],
  ["products.origin.screen.subtitle", "sku and name arguments only"],
  ["products.origin.result.deMinimis", "De minimis, the origin rule name"],
  ["products.origin.result.inputLine", "n and description arguments only"],
  ["products.origin.findings.de_minimis", "De minimis, the origin rule name"],
  ["products.exportControl.listLine", "list and version arguments only"],
  ["purchasing.movement.qc", "QC, the quality control code"],
  ["purchasing.terms.incoterm", "Incoterm, the trade term used as written"],
  ["purchasing.docs.version", "v and version argument, a version format"],
  ["purchasing.stock.sku", "SKU, the stock keeping unit code"],
  ["purchasing.stock.qc", "QC, the quality control code"],
  ["purchasing.lot.qcTab", "QC, the quality control code"],
  ["purchasing.inspect.agencyPlaceholder", "SGS, Intertek and Bureau Veritas, inspection agency names"],
  ["purchasing.send.whatsapp", "WhatsApp product name"],
  ["purchasing.rfq.ref", "RFQ, the request for quotation code"],
  ["purchasing.jobWork.transition.title", "action and ref arguments only"],
  ["purchasing.jobWork.issue.lotOption", "ref and product arguments only"],
  ["sales.source.whatsapp", "WhatsApp product name"],
  ["sales.fields.incoterm", "Incoterm, the trade term used as written"],
  ["sales.send.whatsapp", "WhatsApp product name"],
  ["sales.analysis.fields.incoterm", "Incoterm, the trade term used as written"],
  ["sales.chain.proforma", "PI, the proforma invoice code"],
  ["sales.chain.purchase_order", "PO, the purchase order code"],
  ["sales.followUp.kinds.whatsapp", "WhatsApp product name"],
  ["sales.order.etd", "ETD, the estimated time of departure"],
  ["sales.order.eta", "ETA, the estimated time of arrival"],
  ["sales.response.channels.whatsapp", "WhatsApp product name"],
  ["sales.proforma.bank.option", "label, currency and bank arguments only"],
  ["sales.proforma.bank.iban", "IBAN, the bank account number standard"],
  ["sales.proforma.bank.swift", "SWIFT/BIC, the bank identifier standard"],
  ["sales.exportControl.dialog.subtitle", "regime and code arguments only"],
  ["money.invoice.kindShort.proforma", "Proforma, the proforma invoice short label"],
  ["money.receipt.adviceReference", "label argument only"],
  ["money.receipt.rateHint", "from and to arguments, with the exchange rate notation"],
  ["money.receipt.evidence", "quote argument only, the quotation marks are typographic"],
  ["money.forward.rateHint", "base and quote arguments, with the exchange rate notation"],
  ["proceeds.incentive.updateTitle", "programme and ref arguments only"],
  ["proceeds.licence.schemes.advance_authorisation", "Advance Authorisation, the official scheme name"],
  ["proceeds.licence.schemes.epcg", "EPCG, the official scheme name"],
  ["customs.flags.rodtep_claimed", "RoDTEP, the official export incentive scheme name"],
  ["customs.flags.igstValue.lut", "LUT, the letter of undertaking code"],
  ["customs.form.titleEdit", "name and number arguments only"],
  ["customs.via.portal", "Portal, the Turkish word for a web portal"],
  ["customs.facts.igst_status", "IGST, the integrated goods and services tax name"],
  ["lc.create.pastePlaceholder", "sample MT700 text, the bank's SWIFT message, not prose"],
  ["lc.bank.route.dp", "D/P, documents against payment code"],
  ["lc.bank.route.da", "D/A, documents against acceptance code"],
  ["lc.facilities.limit", "limit, the Turkish word spelled the same way"],
  ["lc.record.ended", "status and reason arguments only"],
  ["lc.guarantees.rules.urdg_758", "URDG 758, the guarantee rules name"],
  ["lc.guarantees.rules.isp98", "ISP98, the standby practices rules name"],
  ["lc.guarantees.rules.ucp600", "UCP 600, the documentary credit rules name"],
  ["risk.screening.listShort.fake", "Test, the Turkish word for a test list"],
  ["risk.insurance.clause.icc_a", "ICC (A), the Institute Cargo Clauses name"],
  ["risk.insurance.clause.icc_b", "ICC (B), the Institute Cargo Clauses name"],
  ["risk.insurance.clause.icc_c", "ICC (C), the Institute Cargo Clauses name"],
  ["risk.insurance.form.limit", "limit, the Turkish word spelled the same way"],
  ["risk.insurance.declaration.incoterm", "Incoterm, the trade term used as written"],
  ["risk.claims.fields.net", "Net, the Turkish word spelled the same way"],
  ["risk.claims.history.moved", "from and to arguments only"],
]);

/**
 * Latin words of four or more letters that may appear in any Turkish value: codes, brands and true homographs, each with
 * a reason. Words that are only ever kept for one purpose are scoped below to the exact key that keeps them.
 */
const LOANWORD_GLOBAL = new Map<string, string>([
  ["eximflow", "product name"],
  ["whatsapp", "WhatsApp product name"],
  ["excel", "Microsoft Excel product and file type"],
  ["portal", "Turkish word for a web portal"],
  ["limit", "Turkish word spelled the same way (credit or insurance limit)"],
  ["risk", "Turkish word spelled the same way"],
  ["test", "Turkish word spelled the same way (a test or a sample)"],
  ["proforma", "proforma invoice, a Turkish trade term"],
  ["ıncoterm", "trade term Incoterm, used as written"],
  ["ıncoterms", "trade term Incoterms, used as written"],
  ["ıban", "IBAN, the bank account number standard"],
  ["swıft", "SWIFT, the bank identifier standard"],
  ["spot", "spot exchange rate, the Turkish finance term"],
  ["draft", "draft, the bill of exchange document name"],
  ["ıfsc", "IFSC, the Indian bank branch code standard"],
  ["ımdg", "IMDG, the dangerous goods code standard"],
  ["ıgst", "IGST, the integrated goods and services tax name"],
  ["tıff", "TIFF, an image file format name"],
  ["jpeg", "JPEG, an image file format name"],
  ["cnpj", "CNPJ, the Brazilian company tax number"],
  ["pcfc", "PCFC, pre-shipment credit in foreign currency, a bank facility name"],
  ["eodc", "EODC, the export obligation discharge certificate code"],
  ["fıra", "FIRA, the foreign inward remittance advice number"],
  ["rodtep", "RoDTEP, the official export incentive scheme name"],
  ["drawback", "drawback, the official tax refund scheme name"],
  ["reach", "REACH, the EU chemicals regulation name"],
  ["seco", "SECO, the Swiss state secretariat that issues the sanctions list"],
  ["ıspm", "ISPM, the international standard for phytosanitary measures"],
  ["hdpe", "HDPE, the plastic resin code"],
  ["word", "Microsoft Word file type"],
  ["terminal", "Turkish word spelled the same way, a shipping terminal"],
  ["hamburg", "city name"],
  ["purser", "named assistant"],
  ["challan", "challan, the dispatch note used as written"],
  ["notify", "Notify party, the shipping term used as written"],
  ["gstr", "GSTR-1, the Indian goods and services tax return form name (IGST refund check)"],
  ["ıcegate", "ICEGATE, the Indian customs portal name (refund account status, #366)"],
  ["gstın", "GSTIN, the Indian goods and services tax registration number name (IGST refund check)"],
  ["json", "JSON, the file format name of the downloaded return (IGST refund check)"],
]);

/**
 * Words a Turkish value may keep from English in one spot only: a keyboard key, an official name or a search keyword.
 * Each word is allowed only for the exact keys listed, so a new use of the same word fails until it is added with its key.
 */
const LOANWORD_SCOPED = new Map<string, { reason: string; keys: Set<string> }>([
  [
    "enter",
    {
      reason: "keyboard key name Enter",
      keys: new Set([
    "purchasing.create.saveHint",
      ]),
    },
  ],
  [
    "enquiry",
    {
      reason: "English search keyword kept so the palette finds the English term",
      keys: new Set([
    "sales.palette.newEnquiryKw",
      ]),
    },
  ],
  [
    "shipping",
    {
      reason: "shipping bill, the official customs document name",
      keys: new Set([
    "proceeds.igstCheck.noDiffs.no_return_uploaded", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.noDiffs.not_in_records", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.noDiffs.missing_from_return", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.noDiffs.mismatch", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.field.declarationDate", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.field.declarationNumber", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.panelTitle", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.emptyTitle", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.col.shippingBill", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.noUploadHint", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.noun", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "customs.register.paletteKeywords",
    "money.rules.remittance_needs_target",
    "money.rules.request_needs_declarations",
    "proceeds.filing.shipping_bill_date",
    "proceeds.filing.shipping_bill_number",
    "proceeds.incentive.source.declaration", // India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.incentive.source.replaceHint",
      ]),
    },
  ],
  [
    "bill",
    {
      reason: "shipping bill and bill of entry, the official customs document names",
      keys: new Set([
    "proceeds.igstCheck.noDiffs.no_return_uploaded", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.noDiffs.not_in_records", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.noDiffs.missing_from_return", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.noDiffs.mismatch", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.field.declarationDate", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.field.declarationNumber", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.panelTitle", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.igstCheck.col.shippingBill", // IGST refund check (#355): India-specific document name kept (TRANSLATION_GUIDE §7)
    "customs.register.paletteKeywords",
    "money.rules.remittance_needs_target",
    "money.rules.request_needs_declarations",
    "proceeds.filing.shipping_bill_date",
    "proceeds.filing.shipping_bill_number",
    "proceeds.incentive.source.declaration", // India-specific document name kept (TRANSLATION_GUIDE §7)
    "proceeds.incentive.source.replaceHint",
    "proceeds.scrip.billOfEntry",
      ]),
    },
  ],
  [
    "scrip",
    {
      reason: "scrip, the official export incentive document name",
      keys: new Set([
    "money.rules.scrip_exceeds_balance",
    "money.rules.scrip_expired",
    "money.rules.scrip_not_found",
    "money.scrip.noClaims",
    "money.scrip.reasonHint",
    "money.scrip.transferredDiscount",
    "proceeds.compliance.kind.scrip_expiry",
    "proceeds.incentive.scrip",
    "proceeds.scrip.add",
    "proceeds.scrip.addConfirm",
    "proceeds.scrip.number",
    "proceeds.scrip.transferred_toast",
    "proceeds.scrip.utilised_toast",
      ]),
    },
  ],
  [
    "scroll",
    {
      reason: "scroll no., the official scrip number label",
      keys: new Set([
    "proceeds.incentive.scrip",
      ]),
    },
  ],
  [
    "entry",
    {
      reason: "bill of entry, the official customs document name",
      keys: new Set([
    "proceeds.scrip.billOfEntry",
      ]),
    },
  ],
  [
    "command",
    {
      reason: "keyboard key name Command",
      keys: new Set([
    "lc.scrutiny.keys.spoken",
      ]),
    },
  ],
  [
    "control",
    {
      reason: "keyboard key name Control",
      keys: new Set([
    "lc.scrutiny.keys.spoken",
      ]),
    },
  ],
]);

const TURKISH_LOWER = (s: string) => s.toLocaleLowerCase("tr-TR");

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/**
 * The literal text a reader sees: literal runs at every level, including the bodies of plural and select branches
 * and of tags. Arguments, numbers, dates and `#` contribute no text.
 */
function literalText(nodes: MessageFormatElement[]): string {
  return nodes
    .map((el): string => {
      switch (el.type) {
        case TYPE.literal:
          return el.value;
        case TYPE.select:
        case TYPE.plural:
          return Object.values(el.options)
            .map((o) => literalText(o.value))
            .join(" ");
        case TYPE.tag:
          return literalText(el.children);
        default:
          return " ";
      }
    })
    .join(" ");
}

/** Words of four or more letters in the literal text, lowercased in the Turkish locale. */
function sharedWordCandidates(value: string): Set<string> {
  const words = literalText(parse(value)).match(/\p{L}+/gu) ?? [];
  return new Set(words.filter((w) => w.length >= 4).map(TURKISH_LOWER));
}

/**
 * ICU structure of a message: each argument, number, date and time with its name, each select and plural with its
 * selectors, each `#` tagged with the branch it sits in (so a `#` in one branch is not matched by another), and each
 * tag with its children. Literal text is not part of the structure.
 */
function structure(nodes: MessageFormatElement[], branch = "root"): string[] {
  return nodes.flatMap((el): string[] => {
    switch (el.type) {
      case TYPE.literal:
        return [];
      case TYPE.argument:
        return [`argument:${el.value}@${branch}`];
      case TYPE.number:
        return [`number:${el.value}@${branch}`];
      case TYPE.date:
        return [`date:${el.value}@${branch}`];
      case TYPE.time:
        return [`time:${el.value}@${branch}`];
      case TYPE.pound:
        return [`#@${branch}`];
      case TYPE.select: {
        const keys = Object.keys(el.options).sort();
        return [
          `select:${el.value}:${keys.join(",")}@${branch}`,
          ...keys.flatMap((k) => structure(el.options[k].value, `${branch}/${el.value}=${k}`)),
        ];
      }
      case TYPE.plural: {
        const keys = Object.keys(el.options).sort();
        const offset = el.offset ? `:offset=${el.offset}` : "";
        return [
          `plural:${el.value}:${keys.join(",")}${offset}@${branch}`,
          ...keys.flatMap((k) => structure(el.options[k].value, `${branch}/${el.value}=${k}`)),
        ];
      }
      case TYPE.tag:
        return [`tag:${el.value}@${branch}`, ...structure(el.children, `${branch}/<${el.value}>`)];
      default:
        return [];
    }
  });
}

/** Sample values for the ICU arguments of an English message, formatted the way the screen formats them. */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of source.matchAll(/\{\s*([A-Za-z_]\w*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) values[m[1]] = (chunks: unknown) => chunks;
  return values;
}

/** English keys whose value is the action "Issue" (not "Issue date" and not "issued"), where Turkish must say "kes". */
function isIssueAction(source: string): boolean {
  return /\bissue\b(?! date)/i.test(source);
}

describe("(a) the nine Turkish namespaces match English's keys and order", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as English`, () => {
      expect(leaves(turkish[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }

  it("LOADERS.tr registers a loader for each of the nine part B namespaces", () => {
    expect(Object.keys(LOADERS.tr ?? {})).toEqual(expect.arrayContaining(NAMESPACES));
  });
});

describe("(b) every Turkish key keeps the ICU structure of its English source", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same arguments, select keys, plural selectors, # (per branch) and tags`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(turkish[ns])) {
        const source = englishValues.get(key) ?? "";
        expect(structure(parse(value)).sort(), key).toEqual(structure(parse(source)).sort());
      }
    });
  }
});

describe("(c) a value identical to English has a reason for its key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no identical value outside IDENTICAL_OK, and no empty value`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(turkish[ns])) {
        const id = `${ns}.${key}`;
        const source = englishValues.get(key) ?? "";
        expect(value, id).not.toBe("");
        if (value === source) {
          expect(IDENTICAL_OK.has(id), `${id} is identical to English and has no reason: ${value}`).toBe(true);
        } else {
          expect(IDENTICAL_OK.has(id), `${id} is in IDENTICAL_OK but differs from English`).toBe(false);
        }
      }
    });
  }
});

describe("(d) a shared word of four or more letters is an allowed loanword", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every literal word shared with the English source is global or scoped to its key`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(turkish[ns])) {
        const id = `${ns}.${key}`;
        const source = englishValues.get(key) ?? "";
        if (value === source) continue;
        const englishWords = sharedWordCandidates(source);
        for (const word of sharedWordCandidates(value)) {
          if (!englishWords.has(word)) continue;
          const scoped = LOANWORD_SCOPED.get(word);
          const allowed = LOANWORD_GLOBAL.has(word) || (scoped?.keys.has(id) ?? false);
          expect(allowed, `${id} shares "${word}" with English and it is not allowed here: ${value}`).toBe(true);
        }
      }
    });
  }
});

describe("(e) no placeholder text in any value", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no TODO, FIXME or TBD`, () => {
      for (const [key, value] of leaves(turkish[ns])) {
        expect(/\b(todo|fixme|tbd)\b/i.test(value), `${ns}.${key}: ${value}`).toBe(false);
      }
    });
  }
});

describe("(f) no case suffix is glued to a placeholder", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: a simple placeholder is never followed directly by a letter or an apostrophe and a letter`, () => {
      const glued = leaves(turkish[ns])
        .filter(([, value]) => /\{[A-Za-z_]\w*\}(?=['’]?\p{L})/u.test(value))
        .map(([key, value]) => `${ns}.${key}: ${value}`);
      expect(glued).toEqual([]);
    });
  }
});

describe("(g) term negatives", () => {
  const forbidden: [RegExp, string][] = [
    [/navlun acentesi/i, "Navlun acentesi (use nakliye komisyoncusu)"],
    [/vazgeç/i, "Vazgeç (use İptal)"],
    [/hesap azaltma/i, "Hesap azaltma (use Kredili mevduat hesabı (KMH))"],
  ];
  for (const ns of NAMESPACES) {
    it(`${ns}: none of the retired terms appears`, () => {
      for (const [key, value] of leaves(turkish[ns])) {
        for (const [pattern, label] of forbidden) {
          expect(pattern.test(value), `${ns}.${key} contains ${label}: ${value}`).toBe(false);
        }
      }
    });

    it(`${ns}: an English "Issue" action is never rendered as düzenle`, () => {
      const englishValues = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(turkish[ns])) {
        const source = englishValues.get(key) ?? "";
        if (isIssueAction(source)) {
          expect(/düzenle/i.test(value), `${ns}.${key}: ${value}`).toBe(false);
        }
      }
    });
  }
});

describe("(h) every Turkish key resolves through the provider with no warnings or raw keys", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Turkish text`, () => {
      const pairs = leaves(turkish[ns]);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const out = new Map<string, string>();
      function Probe() {
        const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
        for (const [key] of pairs) {
          const source = String(key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree));
          out.set(key, t(key, sampleValues(source)));
        }
        return null;
      }
      renderTr(createElement(Probe));
      const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        if (value !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(`${ns}.${key}`);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

describe("(i) the parties list and the LC record render Turkish", () => {
  it("renders the parties list with Turkish labels and no English labels", async () => {
    renderTr(createElement(PartiesScreen));
    await waitFor(() => expect(screen.getAllByText("Cariler").length).toBeGreaterThan(0));
    expect(screen.getAllByText(/Ticaret yaptığınız ya da aracılığıyla çalıştığınız herkes/).length).toBeGreaterThan(0);
    for (const english of ["Parties", "Everyone you trade with or work through"]) {
      expect(screen.queryAllByText(english, { exact: true })).toEqual([]);
    }
    expect(document.body.textContent ?? "").not.toMatch(/\b(?:parties|lc)\.[a-z][A-Za-z]*\.[a-z][A-Za-z]*/);
  });

  it("renders the LC record tabs with Turkish labels and no English labels", async () => {
    renderTr(createElement(LcRecord, { id: LC_IDS.alNoor }));
    await waitFor(() => expect(screen.getAllByText("Koşullar").length).toBeGreaterThan(0));
    expect(screen.getAllByText("Gerekli belgeler").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Geçmiş").length).toBeGreaterThan(0);
    for (const english of ["Terms", "Required documents", "History", "Parties", "Issuing bank", "Balance"]) {
      expect(screen.queryAllByText(english, { exact: true })).toEqual([]);
    }
  });
});
