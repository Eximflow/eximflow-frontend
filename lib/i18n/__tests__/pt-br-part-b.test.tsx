/**
 * #118 AC1-AC4: the nine Brazilian Portuguese trade namespaces (parties, products, purchasing, sales, money, proceeds,
 * customs, lc, risk) are complete and well-formed. Checks: exact key parity and order with English; ICU structure per
 * key through the real parser; English copies only on the justified list; shared English words only on the loanword and
 * code list; no TODO; no European-Portuguese forms or NCM; every key resolves through the real provider with no
 * "[i18n]" warning; a real screen renders Brazilian text; the loader registry ships each namespace.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { LcRecord } from "@/components/lc/lc-record";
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
import ptCustoms from "@/messages/pt-BR/customs.json";
import ptLc from "@/messages/pt-BR/lc.json";
import ptMoney from "@/messages/pt-BR/money.json";
import ptParties from "@/messages/pt-BR/parties.json";
import ptProceeds from "@/messages/pt-BR/proceeds.json";
import ptProducts from "@/messages/pt-BR/products.json";
import ptPurchasing from "@/messages/pt-BR/purchasing.json";
import ptRisk from "@/messages/pt-BR/risk.json";
import ptSales from "@/messages/pt-BR/sales.json";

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

const portuguese: Record<Ns, Tree> = {
  parties: ptParties,
  products: ptProducts,
  purchasing: ptPurchasing,
  sales: ptSales,
  money: ptMoney,
  proceeds: ptProceeds,
  customs: ptCustoms,
  lc: ptLc,
  risk: ptRisk,
};

const NAMESPACES = Object.keys(english) as Ns[];

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const enLeaves = (ns: Ns) => new Map(leaves(english[ns]));

/**
 * Values that equal English on purpose: units, codes and standard names (kg, SKU, ICC (A), IBAN, UCP 600), brand names,
 * loanwords used the same way in Brazilian business Portuguese (Status, Total, Incoterm, Proforma, Material, Volume),
 * and values that are only placeholders (docs/i18n/TRANSLATION_GUIDE.md §3). Each entry is "ns.key".
 */
const EQUAL_TO_ENGLISH_OK = new Set<string>([
  // IGST refund check (#355): the pack's own document name "shipping bill" (as in filing.shipping_bill_number), a status head, the GSTIN label and two source heads
  "proceeds.igstCheck.noun",
  "proceeds.igstCheck.gstin",
  "proceeds.igstCheck.col.status",
  "proceeds.igstCheck.col.shippingBill",
  "proceeds.igstCheck.panelTitle",
  "proceeds.igstCheck.diff.returnValue",
  "proceeds.igstCheck.diff.ourValue",
  "customs.facts.igst_status",
  "customs.flags.drawback_claimed",
  "customs.flags.igstValue.lut",
  "customs.flags.igst_status",
  "customs.flags.rodtep_claimed",
  "customs.form.titleEdit",
  "customs.via.portal",
  "lc.bank.route.da",
  "lc.bank.route.dp",
  "lc.guarantees.rules.isp98",
  "lc.guarantees.rules.ucp600",
  "lc.guarantees.rules.urdg_758",
  "lc.record.ended",
  "lc.scrutiny.decision.ok",
  "money.ageing.total",
  "money.costs.subtotal",
  "money.costs.total",
  "money.forward.rateHint",
  "money.invoice.finalizeAmount",
  "money.invoice.kindShort.proforma",
  "money.invoice.total",
  "money.receipt.adviceReference",
  "money.receipt.evidence",
  "money.receipt.rateHint",
  "money.supplierBills.dialog.total",
  "money.supplierBills.total",
  "parties.bank.fields.iban",
  "parties.bank.fields.swift",
  "parties.channels.portal",
  "parties.channels.whatsapp",
  "parties.commission.fields.namePlaceholder",
  "parties.contacts.fields.whatsapp",
  "parties.documentRules.fields.incoterms",
  "parties.documentRules.modes.multimodal",
  "parties.documentRules.when.hs",
  "parties.keyFacts.incoterm",
  "parties.list.moreRoles",
  "proceeds.compliance.agenda",
  "proceeds.incentive.updateTitle",
  "proceeds.licence.schemes.epcg",
  "proceeds.request.declarations",
  "products.bulk.basePrice",
  "products.bulk.sku",
  "products.certs.kinds.gmp",
  "products.certs.kinds.halal",
  "products.certs.kinds.iso",
  "products.certs.kinds.kosher",
  "products.certs.kinds.reach",
  "products.dgTab.ems",
  "products.dgTab.unPrefix",
  "products.exportControl.listLine",
  "products.fields.dg",
  "products.fields.sku",
  "products.list.dgPill",
  "products.origin.findings.de_minimis",
  "products.origin.result.deMinimis",
  "products.origin.result.inputLine",
  "products.origin.result.rvcOnly",
  "products.origin.rules.CC",
  "products.origin.rules.CTH",
  "products.origin.rules.CTSH",
  "products.origin.rules.RVC",
  "products.origin.rules.WO",
  "products.origin.screen.subtitle",
  "products.packing.cbm",
  "products.packing.inner",
  "products.pl.incoterm",
  "products.plan.pallets",
  "products.plan.volume",
  "products.prices.incoterm",
  "products.prices.range",
  "products.specs.atLeast",
  "products.specs.atMost",
  "products.specs.between",
  "products.specs.methodPlaceholder",
  "products.units.CMT",
  "products.units.FOT",
  "products.units.GRM",
  "products.units.INH",
  "products.units.KGM",
  "products.units.LBR",
  "products.units.MMT",
  "products.units.MTR",
  "purchasing.advance.methodCheque",
  "purchasing.bills.total",
  "purchasing.docs.version",
  "purchasing.inspect.agencyPlaceholder",
  "purchasing.jobWork.balance.material",
  "purchasing.jobWork.bills.total",
  "purchasing.jobWork.columns.balance",
  "purchasing.jobWork.issue.lotOption",
  "purchasing.jobWork.record.overview",
  "purchasing.jobWork.transition.title",
  "purchasing.lines.subtotal",
  "purchasing.lines.total",
  "purchasing.list.total",
  "purchasing.lot.qcTab",
  "purchasing.movement.qc",
  "purchasing.record.total",
  "purchasing.send.whatsapp",
  "purchasing.stock.qc",
  "purchasing.stock.sku",
  "purchasing.terms.incoterm",
  "risk.claims.history.moved",
  "risk.exportLicences.kind.global",
  "risk.exportLicences.kind.individual",
  "risk.insurance.clause.icc_a",
  "risk.insurance.clause.icc_b",
  "risk.insurance.clause.icc_c",
  "risk.insurance.declaration.incoterm",
  "risk.insurance.declaration.timesUplift",
  "risk.insurance.mode.multimodal",
  "risk.insurance.pct",
  "risk.insurance.via",
  "sales.analysis.fields.incoterm",
  "sales.chain.proforma",
  "sales.chain.purchase_order",
  "sales.costing.pack.rate",
  "sales.exportControl.dialog.subtitle",
  "sales.fields.incoterm",
  "sales.fields.subtotal",
  "sales.fields.total",
  "sales.followUp.kinds.whatsapp",
  "sales.followUp.minutes",
  "sales.lead.marketplaceName",
  "sales.order.eta",
  "sales.order.etd",
  "sales.order.modes.multimodal",
  "sales.proforma.bank.iban",
  "sales.proforma.bank.option",
  "sales.proforma.bank.swift",
  "sales.proforma.final",
  "sales.quotation.totalTerm",
  "sales.response.channels.whatsapp",
  "sales.returns.lines.total",
  "sales.send.whatsapp",
  "sales.source.marketplace",
  "sales.source.whatsapp",
]);

/**
 * Latin words of four or more letters that a pt-BR value may share with its English source, for the whole catalogue:
 * product, brand, code and standard names, and Portuguese words spelled the same way (item, volume, zero, base, final).
 * Keep this list short: a word that only fits one key goes in SHARED_WORD_BY_KEY instead.
 */
const SHARED_WORD_OK = new Set<string>([
  "eximflow",
  // IGST refund check (#355): the Indian return, tax registration, file format and customs document names
  "gstr",
  "icegate", // refund account status (#366): the Indian customs portal name
  "gstin",
  "json",
  "veritas",
  "intertek",
  "bureau",
  "tiff",
  "jpeg",
  "imdg",
  "astm",
  "hdpe",
  "cnpj",
  "ifsc",
  "urdg",
  "pcfc",
  "eodc",
  "epcg",
  "fira",
  "rodtep",
  "igst",
  "reach",
  "halal",
  "kosher",
  "purser",
  "seco",
  "ctsh",
  "drawback",
  "incoterm",
  "incoterms",
  "proforma",
  "ispm",
  "postal",
  "minimis",
  "material",
  "zero",
  "base",
  "item",
  "volume",
  "original",
  "legal",
  "local",
  "multimodal",
  "final",
  "subtotal",
  "terminal",
  "regional",
  "reserve",
  "usual",
  "compare",
  "revise",
  "capital",
  "individual",
  "global",
  "agenda",
  "cheque",
  "excel",
  "total",
  "portal",
  "whatsapp",
  "swift",
  "iban",
]);

/**
 * Shared words that are right for one key only: a loanword or English name that fits that screen's text (for example
 * "Shipping bill", "Enter" on a key shortcut). Keys ending in `.*` cover every key under that prefix.
 */
const SHARED_WORD_BY_KEY: Record<string, string[]> = {
  "proceeds.licence.schemes.advance_authorisation": ["advance", "authorisation"],
  "customs.register.paletteKeywords": ["shipping", "bill"],
  "money.rules.remittance_needs_target": ["shipping", "bill"],
  "money.rules.request_needs_declarations": ["shipping", "bill"],
  "proceeds.filing.shipping_bill_date": ["shipping", "bill"],
  "proceeds.filing.shipping_bill_number": ["shipping", "bill"],
  "proceeds.incentive.source.declaration": ["shipping", "bill"], // India-specific document name kept (TRANSLATION_GUIDE §7)
  "proceeds.incentive.source.replaceHint": ["shipping", "bill"], // India-specific document name kept (TRANSLATION_GUIDE §7)
  "proceeds.certificate.bill": ["shipping", "bill"],
  "lc.scrutiny.keys.spoken": ["command", "control"],
  "money.taxTreatment.doc.SWB": ["waybill"],
  "proceeds.incentive.scrip": ["scroll"],
  "lc.bank.instructions.send_by_courier": ["courier"],
  "money.note.reasonDebitPlaceholder": ["courier"],
  "money.forward.*": ["spot"],
  "sales.lead.*": ["lead"],
  "purchasing.create.saveHint": ["enter"],
  "products.pl.newHint": ["editor"],
  "sales.preview.backToEditor": ["editor"],
  "risk.claims.evidence.badType": ["word"],
  "risk.claims.evidence.limits": ["word"],
  "money.taxTreatment.effect.reverse_charge": ["reverse", "charge"],
  "sales.lead.marketplaceName": ["marketplace"],
  "sales.source.marketplace": ["marketplace"],
  "products.plan.pallets": ["pallets"],
  "products.packing.loading": ["pallets"],
  "products.plan.subtitle": ["pallets"],
  // IGST refund check (#355): "Status" is the same Brazilian Portuguese word
  "proceeds.igstCheck.col.status": ["status"],
  // IGST refund check (#355): the pack's own document name 'shipping bill' stays English in pt-BR (as in filing.shipping_bill_number)

  // IGST refund check (#355): the pack's own document name 'shipping bill' stays English in pt-BR (as in filing.shipping_bill_number)
  "proceeds.igstCheck.noun": ["bills", "shipping"],
  "proceeds.igstCheck.noUploadHint": ["bills", "shipping"],
  "proceeds.igstCheck.col.shippingBill": ["bill", "shipping"],
  "proceeds.igstCheck.emptyTitle": ["bills", "shipping"],
  "proceeds.igstCheck.panelTitle": ["bill", "shipping"],
  "proceeds.igstCheck.field.declarationNumber": ["bill", "shipping"],
  "proceeds.igstCheck.field.declarationDate": ["bill", "shipping"],
  "proceeds.igstCheck.noDiffs.mismatch": ["bill", "shipping"],
  "proceeds.igstCheck.noDiffs.missing_from_return": ["bill", "shipping"],
  "proceeds.igstCheck.noDiffs.not_in_records": ["bill", "shipping"],
  "proceeds.igstCheck.noDiffs.no_return_uploaded": ["bill", "shipping"],
};

/** The shared words allowed for `ns.key`: the catalogue-wide list plus the key's own entries. */
function sharedWordsAllowed(id: string): Set<string> {
  const allowed = new Set<string>(SHARED_WORD_OK);
  for (const [pattern, list] of Object.entries(SHARED_WORD_BY_KEY)) {
    const hit = pattern.endsWith(".*") ? id.startsWith(pattern.slice(0, -1)) : id === pattern;
    if (hit) for (const w of list) allowed.add(w);
  }
  return allowed;
}


/** Words that are European Portuguese and must not appear in pt-BR text (docs/i18n/TRANSLATION_GUIDE.md §2). */
const EUROPEAN_PT = /\b(ficheiros?|ecr[ãa]s?|utilizadores?|registos?|equipas?|contactos?|actualiz\w*|factura[s]?|telem[óo]vel|frigor[íi]fico|autocarros?|comboios?|tens|podes|queres|clica)\b/i;

const TODO = /\b(TODO|FIXME|TBD)\b/;

/** Every key of the pt-BR catalogue resolves through useT with this English-only fallback in place. */
const ptMessages = mergeMessages(enMessages, portuguese as unknown as Partial<Messages>) as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "pt-BR"; messages: Messages; children?: ReactNode }>;

/** Sample values for the ICU arguments, so each message formats the way the screen formats it. */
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

/** Structure of an ICU message: argument names with types, select keys, plural =N keys, #, and tags. */
type Shape = { args: string[]; selects: string[]; plurals: string[]; pound: boolean; tags: string[]; other: string[] };

function shapeOf(elements: MessageFormatElement[], acc: Shape = { args: [], selects: [], plurals: [], pound: false, tags: [], other: [] }): Shape {
  for (const el of elements) {
    if (el.type === TYPE.argument || el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) {
      acc.args.push(`${el.value}:${el.type}`);
    } else if (el.type === TYPE.select || el.type === TYPE.plural) {
      acc.args.push(`${el.value}:${el.type}`);
      const keys = Object.keys(el.options).sort();
      if (el.type === TYPE.select) acc.selects.push(`${el.value}=${keys.join(",")}`);
      else {
        acc.plurals.push(`${el.value}=${keys.filter((k) => k.startsWith("=")).join(",")}`);
        if (!keys.includes("other")) acc.other.push(el.value);
      }
      for (const option of Object.values(el.options)) shapeOf(option.value, acc);
    } else if (el.type === TYPE.pound) {
      acc.pound = true;
    } else if (el.type === TYPE.tag) {
      acc.tags.push(el.value);
      shapeOf(el.children, acc);
    }
  }
  return acc;
}

/** The text a reader sees: literal branch text only (no argument names, keywords or tags). */
function literalText(elements: MessageFormatElement[]): string {
  return elements
    .map((el) => {
      if (el.type === TYPE.literal) return el.value;
      if (el.type === TYPE.tag) return literalText(el.children);
      if (el.type === TYPE.select || el.type === TYPE.plural) return Object.values(el.options).map((o) => literalText(o.value)).join(" ");
      return "";
    })
    .join(" ");
}

const words = (text: string) => new Set(text.toLowerCase().match(/[a-zà-ÿ]{4,}/g) ?? []);

function parsed(value: string): MessageFormatElement[] {
  return parse(value);
}

function resolveAll(ns: Ns, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "pt-BR", messages: ptMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

function Probe({ ns, keys, out }: { ns: Ns; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

afterEach(() => cleanup());

describe("AC1 key parity: each pt-BR namespace has exactly the English keys, in English order", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order, no extra keys, every value a non-empty string`, () => {
      const en = leaves(english[ns]).map(([k]) => k);
      const pt = leaves(portuguese[ns]);
      expect(pt.map(([k]) => k)).toEqual(en);
      const enMap = enLeaves(ns);
      for (const [key, value] of pt) {
        if (enMap.get(key) !== "") expect(value.trim(), `${ns}.${key}`).not.toBe("");
      }
    });
  }
});

describe("AC2 ICU structure: each value parses and keeps the English arguments, selects, plural =N keys, # and tags", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: args, select keys, plural =N, # and tags match English`, () => {
      const enMap = enLeaves(ns);
      for (const [key, value] of leaves(portuguese[ns])) {
        const source = enMap.get(key) ?? "";
        if (source.trim() === "") continue;
        const en = shapeOf(parsed(source));
        const pt = shapeOf(parsed(value));
        const where = `${ns}.${key}`;
        expect([...pt.args].sort(), where).toEqual([...en.args].sort());
        expect([...pt.selects].sort(), where).toEqual([...en.selects].sort());
        expect([...pt.plurals].sort(), where).toEqual([...en.plurals].sort());
        expect(pt.pound, where).toBe(en.pound);
        expect([...pt.tags].sort(), where).toEqual([...en.tags].sort());
        expect(pt.other, where).toEqual([]);
      }
    });
  }
});

/** Every plural option of a message, keyed "argument[option]", with whether its own text contains `#`. */
function poundBranches(elements: MessageFormatElement[], path = "", out = new Map<string, boolean>()): Map<string, boolean> {
  for (const el of elements) {
    if (el.type === TYPE.plural || el.type === TYPE.select) {
      for (const [option, branch] of Object.entries(el.options)) {
        const id = `${path}${el.value}[${option}]`;
        if (el.type === TYPE.plural) out.set(id, directlyHasPound(branch.value));
        poundBranches(branch.value, `${id}/`, out);
      }
    } else if (el.type === TYPE.tag) {
      poundBranches(el.children, path, out);
    }
  }
  return out;
}

/** True when `#` appears in these elements, outside any nested plural or select. */
function directlyHasPound(elements: MessageFormatElement[]): boolean {
  return elements.some((el) => el.type === TYPE.pound || (el.type === TYPE.tag && directlyHasPound(el.children)));
}

describe("AC2 plural '#': every English plural option that shows the count keeps it", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: each option with # in English has # in pt-BR`, () => {
      const enMap = enLeaves(ns);
      const problems: string[] = [];
      for (const [key, value] of leaves(portuguese[ns])) {
        const source = enMap.get(key) ?? "";
        if (source.trim() === "") continue;
        const enPounds = poundBranches(parsed(source));
        const ptPounds = poundBranches(parsed(value));
        for (const [id, hasPound] of enPounds) {
          if (hasPound && ptPounds.get(id) !== true) problems.push(`${ns}.${key}: ${id} lost #`);
        }
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("AC2 no English copies: a value equals English only on the justified list", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every value that equals its English source is on EQUAL_TO_ENGLISH_OK`, () => {
      const enMap = enLeaves(ns);
      const copies = leaves(portuguese[ns])
        .filter(([key, value]) => (enMap.get(key) ?? "") !== "" && value === enMap.get(key))
        .map(([key]) => `${ns}.${key}`)
        .filter((id) => !EQUAL_TO_ENGLISH_OK.has(id));
      expect(copies).toEqual([]);
    });
  }
});

describe("AC2 shared words: 4+ letter words shared with the English source are on SHARED_WORD_OK", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no unlisted shared word per key`, () => {
      const enMap = enLeaves(ns);
      const problems: string[] = [];
      for (const [key, value] of leaves(portuguese[ns])) {
        const source = enMap.get(key) ?? "";
        if (source.trim() === "") continue;
        const enWords = words(literalText(parsed(source)));
        for (const w of words(literalText(parsed(value)))) {
          if (enWords.has(w) && !sharedWordsAllowed(`${ns}.${key}`).has(w)) problems.push(`${ns}.${key}: "${w}"`);
        }
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("AC2 no TODO markers, no NCM, no European-Portuguese forms", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no TODO, FIXME or TBD; no NCM; no European-Portuguese word`, () => {
      const problems: string[] = [];
      for (const [key, value] of leaves(portuguese[ns])) {
        const where = `${ns}.${key}`;
        if (TODO.test(value)) problems.push(`${where}: TODO marker`);
        if (/\bNCM\b/.test(value)) problems.push(`${where}: NCM (use HS)`);
        const ep = value.match(EUROPEAN_PT);
        if (ep) problems.push(`${where}: European-Portuguese "${ep[0]}"`);
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("AC3 every key resolves through the real provider and useT with pt-BR text", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf resolves, no [i18n] warnings, no raw key, no ICU placeholder left`, () => {
      const pairs = leaves(portuguese[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      const enMap = enLeaves(ns);
      for (const [key, value] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        if (enMap.get(key) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(`${ns}.${key}`);
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        expect(value, key).not.toMatch(/^\s*$/);
      }
    });
  }
});

describe("AC3 a parties screen and an LC record render Brazilian Portuguese, with no English headings", () => {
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

  it("the parties list heading is Parceiros, not Parties", () => {
    render(
      <Providers>
        <Provide locale="pt-BR" messages={ptMessages}>
          <PartiesScreen />
        </Provide>
      </Providers>,
    );
    expect(screen.getAllByRole("heading", { name: "Parceiros" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "Parties" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/\{[A-Za-z_]\w*\}/);
  });

  it("the LC record shows the Brazilian register title Cartas de crédito (L/C), not Letters of credit", async () => {
    renderWithProviders(
      <Provide locale="pt-BR" messages={ptMessages}>
        <LcRecord id={LC_IDS.alNoor} />
      </Provide>,
    );
    expect((await screen.findAllByRole("link", { name: "Cartas de crédito (L/C)" })).length).toBeGreaterThan(0);
    const body = document.body.textContent ?? "";
    for (const text of ["Banco emissor", "Valor", "Saldo", "Utilizado"]) {
      expect(body, text).toContain(text);
    }
    expect(screen.getAllByRole("tab", { name: "Condições" }).length).toBeGreaterThan(0);
    for (const english of ["Letters of credit", "Issuing bank", "Balance", "Terms"]) {
      expect(screen.queryAllByText(english), english).toHaveLength(0);
    }
    expect(document.body.textContent).not.toContain("Letters of credit");
  });
});

describe("AC4 the loader registry ships every pt-BR namespace of part B", () => {
  it("LOADERS['pt-BR'] contains each of the nine trade namespaces", () => {
    // Containment, not an exact set: part A and part C also register pt-BR namespaces.
    const registered = Object.keys(LOADERS["pt-BR"] ?? {});
    for (const ns of NAMESPACES) expect(registered).toContain(ns);
  });
});
