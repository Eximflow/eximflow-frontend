/**
 * #109 AC1–AC4: the nine Vietnamese part-B catalogues (parties, products, purchasing, sales, money, proceeds, customs,
 * lc, risk) match the English keys and order, keep every ICU argument, select case, tag, exact `=N` case and `#`
 * (read from the parser AST), never leave a TODO/FIXME/TBD, resolve through the real I18nProvider and useT with no
 * "[i18n]" warning, and the parties list and the LC record render in Vietnamese through the real screens.
 *
 * Allow-lists are explicit and checked both ways: a value equal to English, a Latin word shared with the English
 * source, or a value without a Vietnamese diacritic must appear on its list, and a listed entry must still need it.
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
import viCatalogue from "@/messages/vi";
import viCustoms from "@/messages/vi/customs.json";
import viLc from "@/messages/vi/lc.json";
import viMoney from "@/messages/vi/money.json";
import viParties from "@/messages/vi/parties.json";
import viProceeds from "@/messages/vi/proceeds.json";
import viProducts from "@/messages/vi/products.json";
import viPurchasing from "@/messages/vi/purchasing.json";
import viRisk from "@/messages/vi/risk.json";
import viSales from "@/messages/vi/sales.json";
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
type PartBNs = "parties" | "products" | "purchasing" | "sales" | "money" | "proceeds" | "customs" | "lc" | "risk";
const PART_B: PartBNs[] = ["parties", "products", "purchasing", "sales", "money", "proceeds", "customs", "lc", "risk"];

const english: Record<PartBNs, Tree> = {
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

const vietnamese: Record<PartBNs, Tree> = {
  parties: viParties,
  products: viProducts,
  purchasing: viPurchasing,
  sales: viSales,
  money: viMoney,
  proceeds: viProceeds,
  customs: viCustoms,
  lc: viLc,
  risk: viRisk,
};

/** Keys whose Vietnamese value is identical to English. Each is a code, unit, brand, trade term or placeholder-only text. */
const IDENTICAL_ALLOW: Record<string, string> = {
  "proceeds.igstCheck.gstin": "GSTIN, the Indian tax registration number name, kept with its value",
  "proceeds.igstCheck.diff.returnValue": "GSTR-1, the Indian return form name used as a column head",
  "proceeds.igstCheck.diff.ourValue": "EximFlow, the product name used as a column head",
  "parties.channels.email": "loanword email, the catalogue wording for the channel",
  "parties.contacts.fields.email": "loanword email, the catalogue wording for the channel",
  "purchasing.send.email": "loanword email, the catalogue wording for the channel",
  "sales.source.email": "loanword email, the catalogue wording for the channel",
  "sales.send.email": "loanword email, the catalogue wording for the channel",
  "sales.followUp.kinds.email": "loanword email, the catalogue wording for the channel",
  "sales.response.channels.email": "loanword email, the catalogue wording for the channel",
  "sales.lead.field.email": "loanword email, the catalogue wording for the channel",
  "customs.via.email": "loanword email, the catalogue wording for the channel",
  "parties.channels.whatsapp": "trade term, product or brand name kept Latin",
  "parties.bank.fields.iban": "code, abbreviation or unit symbol kept Latin",
  "parties.bank.fields.swift": "code, abbreviation or unit symbol kept Latin",
  "parties.contacts.fields.whatsapp": "trade term, product or brand name kept Latin",
  "parties.documentRules.legalisation.apostille": "trade term, product or brand name kept Latin",
  "parties.list.moreRoles": "placeholders and punctuation only",
  "parties.keyFacts.incoterm": "trade term, product or brand name kept Latin",
  "parties.commission.fields.namePlaceholder": "code, abbreviation or unit symbol kept Latin",
  "products.units.KGM": "code, abbreviation or unit symbol kept Latin",
  "products.units.GRM": "code, abbreviation or unit symbol kept Latin",
  "products.units.LBR": "code, abbreviation or unit symbol kept Latin",
  "products.units.CMT": "code, abbreviation or unit symbol kept Latin",
  "products.units.MMT": "code, abbreviation or unit symbol kept Latin",
  "products.units.MTR": "code, abbreviation or unit symbol kept Latin",
  "products.units.INH": "code, abbreviation or unit symbol kept Latin",
  "products.units.FOT": "code, abbreviation or unit symbol kept Latin",
  "products.fields.sku": "code, abbreviation or unit symbol kept Latin",
  "products.fields.dg": "code, abbreviation or unit symbol kept Latin",
  "products.list.dgPill": "code, abbreviation or unit symbol kept Latin",
  "products.packing.inner": "placeholders and punctuation only",
  "products.packing.cbm": "code, abbreviation or unit symbol kept Latin",
  "products.dgTab.ems": "trade term, product or brand name kept Latin",
  "products.dgTab.unPrefix": "code, abbreviation or unit symbol kept Latin",
  "products.prices.range": "placeholders and punctuation only",
  "products.prices.incoterm": "trade term, product or brand name kept Latin",
  "products.specs.between": "placeholders and punctuation only",
  "products.specs.atLeast": "placeholders and punctuation only",
  "products.specs.atMost": "placeholders and punctuation only",
  "products.specs.methodPlaceholder": "code, abbreviation or unit symbol kept Latin",
  "products.certs.kinds.halal": "trade term, product or brand name kept Latin",
  "products.certs.kinds.kosher": "trade term, product or brand name kept Latin",
  "products.certs.kinds.gmp": "code, abbreviation or unit symbol kept Latin",
  "products.certs.kinds.reach": "code, abbreviation or unit symbol kept Latin",
  "products.certs.kinds.iso": "code, abbreviation or unit symbol kept Latin",
  "products.pl.incoterm": "trade term, product or brand name kept Latin",
  "products.pl.placePlaceholder": "trade term, product or brand name kept Latin",
  "products.bulk.sku": "code, abbreviation or unit symbol kept Latin",
  "products.origin.rules.CTH": "code, abbreviation or unit symbol kept Latin",
  "products.origin.rules.CTSH": "code, abbreviation or unit symbol kept Latin",
  "products.origin.rules.CC": "code, abbreviation or unit symbol kept Latin",
  "products.origin.rules.RVC": "code, abbreviation or unit symbol kept Latin",
  "products.origin.rules.WO": "code, abbreviation or unit symbol kept Latin",
  "products.origin.screen.subtitle": "placeholders and punctuation only",
  "products.origin.result.rvcOnly": "placeholders and punctuation only",
  "products.origin.result.deMinimis": "trade term, product or brand name kept Latin",
  "products.origin.result.inputLine": "placeholders and punctuation only",
  "products.origin.findings.de_minimis": "trade term, product or brand name kept Latin",
  "products.exportControl.listLine": "placeholders and punctuation only",
  "purchasing.movement.qc": "code, abbreviation or unit symbol kept Latin",
  "purchasing.terms.incoterm": "trade term, product or brand name kept Latin",
  "purchasing.docs.version": "code, abbreviation or unit symbol kept Latin",
  "purchasing.stock.sku": "code, abbreviation or unit symbol kept Latin",
  "purchasing.stock.qc": "code, abbreviation or unit symbol kept Latin",
  "purchasing.lot.qcTab": "code, abbreviation or unit symbol kept Latin",
  "purchasing.inspect.agencyPlaceholder": "trade term, product or brand name kept Latin",
  "purchasing.send.whatsapp": "trade term, product or brand name kept Latin",
  "purchasing.rfq.ref": "code, abbreviation or unit symbol kept Latin",
  "purchasing.jobWork.transition.title": "placeholders and punctuation only",
  "purchasing.jobWork.issue.lotOption": "placeholders and punctuation only",
  "sales.source.whatsapp": "trade term, product or brand name kept Latin",
  "sales.fields.incoterm": "trade term, product or brand name kept Latin",
  "sales.send.whatsapp": "trade term, product or brand name kept Latin",
  "sales.analysis.fields.incoterm": "trade term, product or brand name kept Latin",
  "sales.chain.proforma": "code, abbreviation or unit symbol kept Latin",
  "sales.chain.purchase_order": "code, abbreviation or unit symbol kept Latin",
  "sales.cols.ai": "code, abbreviation or unit symbol kept Latin",
  "sales.followUp.kinds.whatsapp": "trade term, product or brand name kept Latin",
  "sales.order.etd": "code, abbreviation or unit symbol kept Latin",
  "sales.order.eta": "code, abbreviation or unit symbol kept Latin",
  "sales.costing.pack.rate": "placeholders and punctuation only",
  "sales.response.channels.whatsapp": "trade term, product or brand name kept Latin",
  "sales.proforma.bank.option": "placeholders and punctuation only",
  "sales.proforma.bank.iban": "code, abbreviation or unit symbol kept Latin",
  "sales.proforma.bank.swift": "code, abbreviation or unit symbol kept Latin",
  "sales.exportControl.dialog.subtitle": "placeholders and punctuation only",
  "money.receipt.adviceReference": "placeholders and punctuation only",
  "money.receipt.rateHint": "code, abbreviation or unit symbol kept Latin",
  "money.receipt.evidence": "placeholders and punctuation only",
  "money.forward.rateHint": "code, abbreviation or unit symbol kept Latin",
  "proceeds.incentive.updateTitle": "placeholders and punctuation only",
  "proceeds.licence.schemes.advance_authorisation": "code, abbreviation or unit symbol kept Latin",
  "proceeds.licence.schemes.epcg": "code, abbreviation or unit symbol kept Latin",
  "customs.flags.rodtep_claimed": "code, abbreviation or unit symbol kept Latin",
  "customs.flags.igst_status": "code, abbreviation or unit symbol kept Latin",
  "customs.flags.igstValue.lut": "code, abbreviation or unit symbol kept Latin",
  "customs.form.titleEdit": "placeholders and punctuation only",
  "customs.facts.igst_status": "code, abbreviation or unit symbol kept Latin",
  "lc.create.pastePlaceholder": "code, abbreviation or unit symbol kept Latin",
  "lc.bank.register.columns.lc": "code, abbreviation or unit symbol kept Latin",
  "lc.bank.route.dp": "code, abbreviation or unit symbol kept Latin",
  "lc.bank.route.da": "code, abbreviation or unit symbol kept Latin",
  "lc.record.ended": "placeholders and punctuation only",
  "lc.guarantees.rules.urdg_758": "code, abbreviation or unit symbol kept Latin",
  "lc.guarantees.rules.isp98": "code, abbreviation or unit symbol kept Latin",
  "lc.guarantees.rules.ucp600": "code, abbreviation or unit symbol kept Latin",
  "risk.insurance.clause.icc_a": "trade term, product or brand name kept Latin",
  "risk.insurance.clause.icc_b": "trade term, product or brand name kept Latin",
  "risk.insurance.clause.icc_c": "trade term, product or brand name kept Latin",
  "risk.insurance.pct": "placeholders and punctuation only",
  "risk.insurance.declaration.incoterm": "trade term, product or brand name kept Latin",
  "risk.insurance.declaration.timesUplift": "code, abbreviation or unit symbol kept Latin",
  "risk.claims.history.moved": "placeholders and punctuation only",
};

/**
 * Latin tokens that may appear in Vietnamese values and that English also uses, allowed everywhere: Incoterms and
 * trade and document codes, certificate and regulation codes, units, product, brand and messaging names, file
 * formats, and the loanwords Vietnamese trade users already write (email, container, pallet, tab, proforma, checklist).
 */
const SHARED_ALLOW = new Set<string>(
  [
    "IBAN", "SWIFT", "BIC", "IFSC", "CNPJ", "WhatsApp", "Purser", "EximFlow", "Incoterm", "Incoterms", "SGS", "ICC",
    "CIF", "CIP", "FOB", "FCA", "CFR", "EXW", "DAP", "DDP", "PDF", "CSV", "PNG", "JPEG", "TIFF", "USD", "EUR", "ISO",
    "SKU", "UCP", "ISP", "URDG", "ISPM", "REACH", "GMP", "ASTM", "HDPE", "IMDG", "CAS", "CBM", "CIM", "CMR", "CTH",
    "CTSH", "ECE", "EEI", "EGM", "ETA", "ETD", "EODC", "FBN", "FIRA", "IRM", "GCC", "ICS", "KYC", "LEO", "LUT", "MRN",
    "PCFC", "RVC", "RoDTEP", "SDS", "SECO", "THC", "WCO", "IGST", "CSL", "Halal", "Kosher", "UTR", "RFQ", "EmS", "UN",
    "email", "container", "pallet", "Excel", "tab", "Tab", "proforma", "checklist",
    // IGST refund check (#355): the Indian return, tax registration, portal and file format names
    "GSTR", "GSTIN", "GST", "JSON",
    // refund account status (#366): the Indian customs portal name
    "ICEGATE",
  ].map((w) => w.toLowerCase()),
);

/**
 * Per-key allowance for the remaining Latin words that English also uses (product, place, keyboard and sample-text
 * words, and scheme names). Each entry must still be needed: the word has to occur in that key's Vietnamese text and
 * in its English source (the test below checks both ways).
 */
const SHARED_PER_KEY: Record<string, string[]> = {
  "customs.register.paletteKeywords": ["shipping", "bill"],
  "lc.create.pastePlaceholder": ["NUMBER", "PLACE", "SIGNED", "COMMERCIAL", "INVOICE"],
  "lc.read.errors.blocked": ["virus"],
  "lc.scrutiny.keys.spoken": ["Command", "Control"],
  "parties.bank.methods.video_call": ["video"],
  "parties.contacts.emptyBody": ["logistics"],
  "parties.documentRules.legalisation.apostille": ["Apostille"],
  "parties.fields.incotermPlaceHint": ["Hamburg"],
  "proceeds.compliance.kind.scrip_expiry": ["Scrip"],
  "proceeds.incentive.scrip": ["scrip", "scroll"],
  "proceeds.licence.schemes.advance_authorisation": ["Advance", "Authorisation"],
  "proceeds.licence.schemes.epcg": ["EPCG"],
  "proceeds.scrip.add": ["scrip"],
  "proceeds.scrip.addConfirm": ["scrip"],
  "proceeds.scrip.number": ["scrip"],
  "proceeds.scrip.transferred_toast": ["scrip"],
  "proceeds.scrip.utilised_toast": ["scrip"],
  "products.origin.findings.de_minimis": ["minimis"],
  "products.origin.result.deMinimis": ["minimis"],
  "products.pl.placePlaceholder": ["Hamburg"],
  "purchasing.create.saveHint": ["Enter"],
  "purchasing.inspect.agencyPlaceholder": ["Intertek", "Bureau", "Veritas"],
  "purchasing.jobWork.form.processPlaceholder": ["navy"],
  "risk.claims.evidence.badType": ["Word"],
  "risk.claims.evidence.limits": ["Word"],
  "sales.enquiry.namedPlaceHint": ["Hamburg"],
  "sales.palette.newEnquiryKw": ["inquiry"],
  "sales.returns.emptyBody": ["menu"],
};

/** Values with no Vietnamese diacritic that are allowed (the rest must use words the catalogue uses elsewhere). */
const NO_DIACRITIC_ALLOW: Record<string, string> = {
  "products.packing.dims": "dimension notation (length × width × height), like the English L × W × H it replaces",
};

const DIACRITIC = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;
const LATIN_RUN = /[A-Za-z]{3,}/g;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** Whether a branch uses `#` itself (not inside a nested plural). */
function ownPound(els: MessageFormatElement[]): boolean {
  return els.some((el) => {
    if (el.type === TYPE.pound) return true;
    if (el.type === TYPE.tag) return ownPound(el.children);
    if (el.type === TYPE.select) return Object.values(el.options).some((b) => ownPound(b.value));
    return false;
  });
}

/** For each plural argument and option, whether that branch uses `#` itself. */
function pluralPounds(source: string): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.plural) {
        for (const [option, branch] of Object.entries(el.options)) out[`${el.value}|${option}`] = ownPound(branch.value);
        for (const branch of Object.values(el.options)) walk(branch.value);
      } else if (el.type === TYPE.select) for (const b of Object.values(el.options)) walk(b.value);
      else if (el.type === TYPE.tag) walk(el.children);
    }
  };
  walk(parse(source, { ignoreTag: false }));
  return out;
}

/** Parser-level facts about one message: argument names, select cases, plural arguments, exact =N cases, tags, `#`, literal text. */
type Facts = { args: string[]; selects: string[]; plurals: string[]; exact: string[]; tags: string[]; pound: boolean; literal: string };

function factsOf(source: string): Facts {
  const facts: Facts = { args: [], selects: [], plurals: [], exact: [], tags: [], pound: false, literal: "" };
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.literal) facts.literal += el.value;
      else if (el.type === TYPE.pound) facts.pound = true;
      else if (el.type === TYPE.argument || el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) facts.args.push(el.value);
      else if (el.type === TYPE.select) {
        facts.args.push(el.value);
        for (const [option, branch] of Object.entries(el.options)) {
          facts.selects.push(`${el.value}=${option}`);
          walk(branch.value);
        }
      } else if (el.type === TYPE.plural) {
        facts.args.push(el.value);
        facts.plurals.push(el.value);
        // Plural categories differ by language, so only `other` and exact =N cases are compared.
        if (!Object.keys(el.options).includes("other")) facts.plurals.push(`${el.value}:NO-OTHER`);
        for (const [option, branch] of Object.entries(el.options)) {
          if (/^=\d+$/.test(option)) facts.exact.push(`${el.value}${option}`);
          walk(branch.value);
        }
      } else if (el.type === TYPE.tag) {
        facts.tags.push(el.value);
        walk(el.children);
      }
    }
  };
  walk(parse(source, { ignoreTag: false }));
  return facts;
}

const uniqueSorted = (list: string[]) => [...new Set(list)].sort();

/** Sample values for the arguments of an English message, so each Vietnamese message formats the way the screen does. */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const name of factsOf(source).args) values[name] = "X";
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

const viMessages = Object.fromEntries(PART_B.map((ns) => [ns, vietnamese[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "vi"; messages: Messages; children?: ReactNode }>;

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: PartBNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: PartBNs, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "vi", messages: viMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

const enLeaves = new Map<string, string>();
for (const ns of PART_B) for (const [k, v] of leaves(english[ns])) enLeaves.set(`${ns}.${k}`, v);
const viLeaves = new Map<string, string>();
for (const ns of PART_B) for (const [k, v] of leaves(vietnamese[ns])) viLeaves.set(`${ns}.${k}`, v);

describe("AC1 the Vietnamese part-B catalogues match the English keys, arguments, selects, tags and order", () => {
  for (const ns of PART_B) {
    it(`${ns}: same leaf keys in the same order, same ICU arguments, selects, tags, exact cases and # (parser AST)`, () => {
      const en = leaves(english[ns]);
      const vi = leaves(vietnamese[ns]);
      expect(vi.map(([k]) => k)).toEqual(en.map(([k]) => k));
      for (const [key, source] of en) {
        const e = factsOf(source);
        const v = factsOf(vi.find(([k]) => k === key)?.[1] ?? "");
        expect(uniqueSorted(v.args), `${key} args`).toEqual(uniqueSorted(e.args));
        expect(uniqueSorted(v.selects), `${key} selects`).toEqual(uniqueSorted(e.selects));
        expect(uniqueSorted(v.tags), `${key} tags`).toEqual(uniqueSorted(e.tags));
        expect(uniqueSorted(v.exact), `${key} exact =N cases`).toEqual(uniqueSorted(e.exact));
        expect(v.plurals.filter((p) => p.endsWith(":NO-OTHER")), `${key} plural needs other`).toEqual([]);
        expect(v.pound, `${key} # presence`).toBe(e.pound);
        // Each plural argument's `other` (and every exact =N case both languages keep) uses # exactly when English does.
        const ep = pluralPounds(source);
        const vp = pluralPounds(vi.find(([k]) => k === key)?.[1] ?? "");
        for (const option of Object.keys(ep)) {
          if (option.endsWith("|other") || option in vp) expect(vp[option], `${key} # in ${option}`).toBe(ep[option]);
        }
      }
    });
  }
});

describe("AC2 identical values, shared Latin words, diacritics and banned words", () => {
  it("a value equal to English is allow-listed, and every allow-listed key is still identical", () => {
    const identical = [...viLeaves].filter(([k, v]) => v === enLeaves.get(k)).map(([k]) => k);
    expect(identical.filter((k) => !(k in IDENTICAL_ALLOW))).toEqual([]);
    expect(Object.keys(IDENTICAL_ALLOW).filter((k) => !identical.includes(k))).toEqual([]);
    for (const reason of Object.values(IDENTICAL_ALLOW)) expect(reason.length).toBeGreaterThan(10);
  });

  it("every Latin word of three or more letters shared with the English value is on SHARED_ALLOW or its key's entry", () => {
    const offenders: string[] = [];
    for (const [key, value] of viLeaves) {
      const englishWords = new Set((enLeaves.get(key)?.match(/[A-Za-z]{3,}/g) ?? []).map((w) => w.toLowerCase()));
      const perKey = new Set((SHARED_PER_KEY[key] ?? []).map((w) => w.toLowerCase()));
      for (const word of factsOf(value).literal.match(LATIN_RUN) ?? []) {
        const w = word.toLowerCase();
        if (englishWords.has(w) && !SHARED_ALLOW.has(w) && !perKey.has(w)) offenders.push(`${key}: ${word}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("every per-key shared-word entry is still needed (the word is in the Vietnamese value and the English source)", () => {
    const stale: string[] = [];
    for (const [key, words] of Object.entries(SHARED_PER_KEY)) {
      const vi = (viLeaves.get(key) ?? "").toLowerCase();
      const en = (enLeaves.get(key) ?? "").toLowerCase();
      if (!viLeaves.has(key)) stale.push(`${key}: no such key`);
      for (const word of words) {
        const w = word.toLowerCase();
        if (!new RegExp(`(?<![a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z])`).test(vi)) stale.push(`${key}: ${word} not in Vietnamese`);
        if (!en.includes(w)) stale.push(`${key}: ${word} not in English`);
        if (SHARED_ALLOW.has(w)) stale.push(`${key}: ${word} is already global`);
      }
    }
    expect(stale).toEqual([]);
  });

  it("every value without a Vietnamese diacritic is allow-listed or uses only words the catalogue uses elsewhere", () => {
    const wordKeys = new Map<string, number>();
    for (const value of viLeaves.values()) {
      for (const word of new Set((factsOf(value).literal.match(/[\p{L}]+/gu) ?? []).map((w) => w.toLowerCase()))) {
        wordKeys.set(word, (wordKeys.get(word) ?? 0) + 1);
      }
    }
    const offenders: string[] = [];
    for (const [key, value] of viLeaves) {
      if (value === enLeaves.get(key) || DIACRITIC.test(value) || key in NO_DIACRITIC_ALLOW) continue;
      const words = (factsOf(value).literal.match(/[\p{L}]+/gu) ?? []).map((w) => w.toLowerCase());
      if (words.some((w) => (wordKeys.get(w) ?? 0) < 2)) offenders.push(`${key}: ${value}`);
    }
    expect(offenders).toEqual([]);
    for (const key of Object.keys(NO_DIACRITIC_ALLOW)) expect(DIACRITIC.test(viLeaves.get(key) ?? "")).toBe(false);
  });

  it("no value contains TODO, FIXME or TBD, and no value is empty where English has text", () => {
    const hits: string[] = [];
    for (const [key, value] of viLeaves) {
      if (/\b(TODO|FIXME|TBD)\b/i.test(value)) hits.push(key);
      if (value === "" && (enLeaves.get(key) ?? "") !== "") hits.push(`${key}: empty`);
    }
    expect(hits).toEqual([]);
  });
});

describe("AC3 every Vietnamese part-B key renders through useT", () => {
  for (const ns of PART_B) {
    it(`${ns}: every leaf key resolves, no [i18n] warnings, no raw keys, no ICU placeholders left`, () => {
      const pairs = leaves(vietnamese[ns]);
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
    });
  }
});

describe("AC4 loaders: the Vietnamese lazy loaders include every part-B namespace (containment, other parts add more)", () => {
  it("LOADERS.vi has a loader for each part-B namespace", () => {
    for (const ns of PART_B) expect(Object.keys(LOADERS.vi ?? {})).toContain(ns);
  });
});

/** The real screens under the Vietnamese provider, with the mock API the screen tests use. */
function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryClientProvider,
      { client },
      createElement(ToastProvider, null, createElement(Provide, { locale: "vi", messages: viCatalogue as unknown as Messages }, children)),
    );
  };
}

describe("AC3 the parties list and the LC record render in Vietnamese", () => {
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

  it("the parties list shows Đối tác and no English Parties label", async () => {
    render(createElement(PartiesScreen), { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getAllByText("Đối tác").length).toBeGreaterThan(0));
    expect(screen.queryAllByText(enParties.list.title)).toHaveLength(0);
    expect(tradeWarnings()).toEqual([]);
  });

  it("the LC record shows its Vietnamese documents tab and no English tab label or raw lc. keys", async () => {
    render(createElement(LcRecord, { id: LC_IDS.alNoor }), { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getAllByText(viLc.tabs.documents).length).toBeGreaterThan(0));
    expect(screen.getAllByText("Chứng từ yêu cầu").length).toBeGreaterThan(0);
    expect(screen.queryAllByText(enLc.tabs.documents)).toHaveLength(0);
    const text = document.body.textContent ?? "";
    for (const fact of ["Số tiền", "Số dư", "Đã sử dụng", "Ngân hàng phát hành", "Thư tín dụng"]) expect(text, fact).toContain(fact);
    for (const english of ["Amount", "Balance", "Issuing bank"]) expect(text, english).not.toContain(english);
    expect(text).not.toMatch(/\blc\.[a-zA-Z]/);
    expect(tradeWarnings()).toEqual([]);
  });
});
