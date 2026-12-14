/**
 * #115 AC1-AC9: the nine Malay trade namespaces (parties, products, purchasing, sales, money, proceeds, customs, lc,
 * risk) have the same keys in the same order as English; every ICU message parses with the English arguments, select
 * options and plural branches (checked per branch); no value is empty, a TODO, a raw key or an Indonesian-only word;
 * a value equal to English appears only in the pinned per-key table below; no Malay value shares a long English word
 * unless it is a loanword; every key renders through the real provider and useT with no "[i18n]" warning; LOADERS.ms
 * registers every part-B namespace; and the parties screen and the LC record render Malay with no English label left.
 */
import { parse, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { LOADERS } from "@/lib/i18n/loaders.gen";
import type { Messages } from "@/lib/i18n/messages";
import { I18nProvider, useT } from "@/lib/i18n/provider";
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

vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermission: () => true, usePermissions: () => ({ permissions: ["settings:manage", "tenant:read", "trade:write", "finance:write"], role: "owner", ready: true }) };
});

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));
afterEach(() => cleanup());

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
 * Values equal to English, pinned per key (`namespace.key`). Each is a code, unit, brand, standard, scheme name,
 * placeholder-only template or loanword that is the standard term in Malaysian trade usage (docs/i18n/TRANSLATION_GUIDE.md).
 * Any other Malay value equal to its English source fails, and so does a pinned pair whose value has changed.
 */
const IDENTICAL: Record<string, string> = {
  "parties.roles.bank": "Bank",
  "parties.channels.whatsapp": "WhatsApp",
  "parties.channels.portal": "Portal",
  "parties.bank.fields.label": "Label",
  "parties.bank.fields.bankName": "Bank",
  "parties.bank.fields.iban": "IBAN",
  "parties.bank.fields.swift": "SWIFT / BIC",
  "parties.contacts.fields.whatsapp": "WhatsApp",
  "parties.documentRules.legalisation.apostille": "Apostille",
  "parties.documentRules.providers.bank": "Bank",
  "parties.documentRules.when.hs": "HS {list}",
  "parties.documentRules.fields.incoterms": "Incoterms",
  "parties.documentRules.modes.multimodal": "Multimodal",
  "parties.credit.sources.bank": "Bank",
  "parties.list.moreRoles": "+{count}",
  "parties.filters.status": "Status",
  "parties.groups.status": "Status",
  "parties.columns.status": "Status",
  "parties.keyFacts.incoterm": "Incoterm",
  "parties.tabs.bank": "Bank",
  "parties.commission.fields.namePlaceholder": "GCC 2027",
  "parties.commission.fields.status": "Status",
  "products.dg.packingGroup": "PG {pg}",
  "products.units.KGM": "kg",
  "products.units.GRM": "g",
  "products.units.LBR": "lb",
  "products.units.CMT": "cm",
  "products.units.MMT": "mm",
  "products.units.MTR": "m",
  "products.units.INH": "in",
  "products.units.FOT": "ft",
  "products.units.unit": "Unit",
  "products.fields.sku": "SKU",
  "products.fields.dg": "DG",
  "products.fields.unitShort": "Unit",
  "products.list.dgPill": "DG",
  "products.packing.inner": "{count} × {type}",
  "products.packing.cbm": "CBM",
  "products.packing.weightUnit": "Unit",
  "products.packing.dimensionUnit": "Unit",
  "products.dgTab.ems": "EmS",
  "products.dgTab.unPrefix": "UN",
  "products.prices.range": "{min} – {max}",
  "products.prices.incoterm": "Incoterm",
  "products.prices.status": "Status",
  "products.specs.between": "{min} – {max}{unit}",
  "products.specs.atLeast": "≥ {min}{unit}",
  "products.specs.atMost": "≤ {max}{unit}",
  "products.specs.parameter": "Parameter",
  "products.specs.unit": "Unit",
  "products.specs.min": "Minimum",
  "products.specs.methodPlaceholder": "ASTM D1209",
  "products.certs.kinds.halal": "Halal",
  "products.certs.kinds.kosher": "Kosher",
  "products.certs.kinds.gmp": "GMP",
  "products.certs.kinds.reach": "REACH",
  "products.certs.kinds.iso": "ISO",
  "products.suppliers.moqValue": "MOQ {moq} {unit}",
  "products.pl.status": "Status",
  "products.pl.incoterm": "Incoterm",
  "products.pl.placePlaceholder": "Hamburg",
  "products.grid.unit": "Unit",
  "products.grid.moq": "MOQ",
  "products.bulk.sku": "SKU",
  "products.origin.rules.CTH": "CTH",
  "products.origin.rules.CTSH": "CTSH",
  "products.origin.rules.CC": "CC",
  "products.origin.rules.RVC": "RVC",
  "products.origin.rules.WO": "WO",
  "products.origin.basis.EXW": "Ex works (EXW)",
  "products.origin.basis.FOB": "Free on board (FOB)",
  "products.origin.screen.subtitle": "{sku} · {name}",
  "products.origin.grid.description": "Input",
  "products.origin.result.rvcOnly": "{pct} %",
  "products.origin.result.deMinimis": "De minimis",
  "products.origin.result.inputLine": "{n}. {description}",
  "products.origin.findings.de_minimis": "De minimis",
  "products.exportControl.listLine": "{list} ({version})",
  "products.bom.colUnit": "Unit",
  "purchasing.movement.qc": "QC",
  "purchasing.list.status": "Status",
  "purchasing.list.byStatus": "Status",
  "purchasing.lines.unit": "Unit",
  "purchasing.terms.incoterm": "Incoterm",
  "purchasing.bills.status": "Status",
  "purchasing.docs.version": "v{v}",
  "purchasing.grnList.status": "Status",
  "purchasing.stock.sku": "SKU",
  "purchasing.stock.lot": "Lot",
  "purchasing.stock.status": "Status",
  "purchasing.lot.noun": "lot",
  "purchasing.lot.nounTitle": "Lot",
  "purchasing.inspect.lot": "Lot",
  "purchasing.lot.batch": "Batch {batch}",
  "purchasing.lot.qcTab": "QC",
  "purchasing.inspect.agencyPlaceholder": "SGS, Intertek, Bureau Veritas…",
  "purchasing.coaScreen.batch": "Batch",
  "purchasing.coaScreen.parameter": "Parameter",
  "purchasing.send.whatsapp": "WhatsApp",
  "purchasing.rfq.ref": "RFQ",
  "purchasing.rfq.status": "Status",
  "purchasing.jobWork.columns.status": "Status",
  "purchasing.jobWork.filters.status": "Status",
  "purchasing.jobWork.form.outputUnit": "Unit",
  "purchasing.jobWork.transition.title": "{action}: {ref}",
  "purchasing.jobWork.issues.lot": "Lot",
  "purchasing.jobWork.issue.lotOption": "{ref} · {product}",
  "purchasing.jobWork.issue.unit": "Unit",
  "purchasing.jobWork.receipts.batch": "Batch",
  "purchasing.jobWork.receipts.lot": "Lot",
  "purchasing.jobWork.receive.unit": "Unit",
  "purchasing.jobWork.receive.batch": "Batch",
  "purchasing.jobWork.bills.status": "Status",
  "sales.source.whatsapp": "WhatsApp",
  "sales.fields.unit": "Unit",
  "sales.fields.incoterm": "Incoterm",
  "sales.fields.margin": "Margin",
  "sales.margin.label": "Margin",
  "sales.send.whatsapp": "WhatsApp",
  "sales.analysis.fields.incoterm": "Incoterm",
  "sales.chain.proforma": "PI",
  "sales.chain.purchase_order": "PO",
  "sales.cols.ai": "AI",
  "sales.cols.status": "Status",
  "sales.enquiry.unit": "Unit",
  "sales.followUp.minutes": "min",
  "sales.followUp.kinds.whatsapp": "WhatsApp",
  "sales.order.etd": "ETD",
  "sales.order.eta": "ETA",
  "sales.order.modes.multimodal": "Multimodal",
  "sales.order.providers.bank": "Bank",
  "sales.costing.pack.rate": "{rate}%",
  "sales.response.channels.whatsapp": "WhatsApp",
  "sales.proforma.data": "Data",
  "sales.proforma.bank.option": "{label} · {currency} · {bank}",
  "sales.proforma.bank.bankName": "Bank",
  "sales.proforma.bank.iban": "IBAN",
  "sales.proforma.bank.swift": "SWIFT/BIC",
  "sales.exportControl.dialog.subtitle": "{regime} · {code}",
  "sales.returns.cols.status": "Status",
  "money.nav.margin": "Margin",
  "money.invoice.kindShort.proforma": "Proforma",
  "money.invoice.statusLabel": "Status",
  "money.receipt.adviceReference": "{label}",
  "money.receipt.statusLabel": "Status",
  "money.receipt.rateHint": "1 {from} = ? {to}",
  "money.receipt.evidence": "“{quote}”",
  "money.ageing.source.bank": "Bank",
  "money.forward.bank": "Bank",
  "money.forward.rateHint": "1 {base} = ? {quote}",
  "money.forward.statusLabel": "Status",
  "money.costs.vendor": "Vendor",
  "money.margin.margin": "Margin",
  "money.margin.summary.title": "Margin",
  "money.licences.create.itemUnit": "Unit",
  "money.supplierBills.statusLabel": "Status",
  "money.commissions.statusLabel": "Status",
  "proceeds.realisation.statusLabel": "Status",
  "proceeds.request.statusLabel": "Status",
  "proceeds.request.bank": "Bank",
  "proceeds.incentive.statusLabel": "Status",
  "proceeds.incentive.updateTitle": "{programme} · {ref}",
  "proceeds.scrip.statusLabel": "Status",
  "proceeds.licence.schemes.advance_authorisation": "Advance Authorisation",
  "proceeds.licence.schemes.epcg": "EPCG",
  "proceeds.licence.statusLabel": "Status",
  "proceeds.compliance.agenda": "Agenda",
  "customs.register.columns.status": "Status",
  "customs.flags.rodtep_claimed": "RoDTEP",
  "customs.flags.igst_status": "IGST: {value}",
  "customs.flags.igstValue.lut": "LUT",
  "customs.form.titleEdit": "{name} {number}",
  "customs.form.line.unit": "Unit",
  "customs.via.portal": "Portal",
  "customs.direction.import": "Import",
  "customs.facts.igst_status": "IGST",
  "lc.register.columns.status": "Status",
  "lc.create.pastePlaceholder": ":20:LC-NUMBER\n:31D:261231PLACE\n:32B:USD100000,00\n:46A:+SIGNED COMMERCIAL INVOICE…",
  "lc.scrutiny.decision.ok": "OK",
  "lc.bank.register.columns.bank": "Bank",
  "lc.bank.register.columns.status": "Status",
  "lc.bank.route.dp": "D/P",
  "lc.bank.route.da": "D/A",
  "lc.facilities.bank": "Bank",
  "lc.record.ended": "{status}. {reason}",
  "lc.guarantees.columns.status": "Status",
  "lc.guarantees.rules.urdg_758": "URDG 758",
  "lc.guarantees.rules.isp98": "ISP98",
  "lc.guarantees.rules.ucp600": "UCP 600",
  "risk.screening.listShort.uk_sl": "UK",
  "risk.screening.listShort.eu_fsf": "EU",
  "risk.screening.listShort.au_dfat": "Australia",
  "risk.screening.listShort.ch_seco": "Switzerland",
  "risk.insurance.clause.icc_a": "ICC (A)",
  "risk.insurance.clause.icc_b": "ICC (B)",
  "risk.insurance.clause.icc_c": "ICC (C)",
  "risk.insurance.fields.premium": "Premium",
  "risk.insurance.pct": "{value}%",
  "risk.insurance.mode.multimodal": "Multimodal",
  "risk.insurance.form.limitStatus": "Status",
  "risk.insurance.declaration.incoterm": "Incoterm",
  "risk.insurance.declaration.timesUplift": "CIF/CIP × (1 + {pct}%)",
  "risk.claims.col.status": "Status",
  "risk.claims.details.qtyUnit": "Unit",
  "risk.claims.history.moved": "{from} → {to}",
  "risk.exportLicences.kind.global": "Global",
  "risk.exportLicences.statusLabel": "Status",
  // IGST refund check (#355): the GSTIN label, the status column head, and the two source column heads (a form name and the product name)
  "proceeds.igstCheck.gstin": "GSTIN {gstin}",
  "proceeds.igstCheck.col.status": "Status",
  "proceeds.igstCheck.diff.returnValue": "GSTR-1",
  "proceeds.igstCheck.diff.ourValue": "EximFlow",
};

/**
 * Keys whose Malay and English render the same text for the sampled count although the Malay has no plural: Malay uses
 * "parameter" for one and many, and the same word is the standard term.
 */
const SAME_RENDERING = new Set(["products.specs.parameterCount"]);

/** Long English words that Malay may keep because they are loanwords in Malaysian trade usage. */
const LOANWORDS = new Set([
  "advance", "agenda", "apostille", "authorisation", "bank", "batch", "broker", "catch", "charge", "cnpj", "command",
  "control", "data", "debit", "default", "digit", "discharge", "domain", "editor", "email", "enquiry", "enter",
  "eodc", "excel", "eximflow", "fira", "format", "global", "halal", "hamburg", "hdpe", "iban", "ifsc", "igst", "imdg",
  "import", "incoterm", "incoterms", "input", "inquiry", "invoice", "ispm", "item", "jpeg", "label", "limit",
  "margin", "menu", "mesh", "minimum", "multimodal", "online", "option", "parameter", "pcfc", "phone", "portal",
  "premium", "proforma", "purser", "quantity", "quote", "reach", "receipt", "record", "report", "rodtep", "schedule",
  "seco", "service", "spot", "standard", "standby", "status", "swift", "terminal", "tiff", "total", "tracking",
  "transit", "unit", "vendor", "video", "virus", "whatsapp", "word",
  // IGST refund check (#355): the names of the Indian return, the tax registration and the file format
  "gstr", "gstin", "json",
  // refund account status (#366): the Indian customs portal name
  "icegate",
]);

/** ICU keywords and branch names, which are structure rather than words. */
const ICU_KEYWORDS = new Set(["plural", "select", "selectordinal", "number", "date", "time", "other", "zero", "one", "two", "few", "many"]);

/** Indonesian-only wording that Malaysian Malay does not use (TRANSLATION_GUIDE.md, Malaysian register). Whole words only. */
const INDONESIANISMS = [
  "silakan", "kamu", "bisa", "unduh", "unggah", "tautan", "faktur", "kuitansi", "ponsel", "handphone", "mengupdate",
  "kantor", "anda sekalian", "udah", "gimana", "aja", "nggak", "tidak bisa", "mengunduh", "mengunggah", "memperbarui",
  "diperbarui", "pembaruan", "dikirimkan", "dikirim ulang", "gratis", "pengaturan", "akun", "nomor", "pemasok",
  "rekening", "tanggal", "biaya", "asuransi", "klaim", "lisensi", "sertifikat", "perusahaan", "ekspor", "impor",
  "berhasil",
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

/**
 * The ICU signature of a message, checked per branch: each argument, each select option and each plural branch is a
 * separate entry, so a `#` or an argument that appears in one branch only fails against English.
 */
function icuSignature(source: string): string[] {
  const out: string[] = [];
  const walk = (els: MessageFormatElement[], path: string) => {
    for (const el of els) {
      if (el.type === 0) continue; // literal text
      if (el.type === 1 || el.type === 2 || el.type === 3 || el.type === 4) out.push(`${path}arg:${el.value}:${el.type}`);
      else if (el.type === 5 || el.type === 6) {
        out.push(`${path}${el.type === 5 ? "select" : "plural"}:${el.value}`);
        for (const [option, branch] of Object.entries(el.options)) walk(branch.value, `${path}${el.value}[${option}]/`);
      } else if (el.type === 7) out.push(`${path}pound`);
      else if (el.type === 8) out.push(`${path}tag:${el.value}`);
    }
  };
  walk(parse(source, { requiresOtherClause: false }) as MessageFormatElement[], "");
  return out.sort();
}

const msMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, malay[ns]])) as unknown as Messages;
const enMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, english[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: string; messages: Messages; children?: ReactNode }>;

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

/** Renders every key of one namespace through the real provider for the given locale. */
function resolveAll(locale: "ms" | "en", ns: Ns, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const messages = locale === "ms" ? msMessages : enMessages;
    render(createElement(Provide, { locale, messages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

describe("#115 AC1 key parity with English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en`, () => {
      expect(leaves(malay[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("#115 AC2 ICU messages parse and keep their arguments, per branch", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every value parses and matches the English signature in each branch`, () => {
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
    it(`${ns}: no empty value, no TODO/FIXME/TBD, no raw key, no [i18n] marker`, () => {
      for (const [key, value] of leaves(malay[ns])) {
        expect(value.trim(), key).not.toBe("");
        expect(value, key).not.toMatch(/\b(TODO|FIXME|TBD)\b/);
        expect(value, key).not.toBe(`${ns}.${key}`);
        expect(value, key).not.toContain("[i18n]");
      }
    });
  }
});

describe("#115 AC4 English is left only on the pinned per-key table", () => {
  it("every Malay value equal to English is pinned to that key, with the same value", () => {
    const untranslated: string[] = [];
    const identical = new Set<string>();
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(malay[ns])) {
        if (enMap.get(key) !== value) continue;
        identical.add(`${ns}.${key}`);
        if (IDENTICAL[`${ns}.${key}`] !== value) untranslated.push(`${ns}.${key} = ${value}`);
      }
    }
    expect(untranslated).toEqual([]);
    // A pinned pair that is no longer identical is stale and must be removed from the table.
    expect(Object.keys(IDENTICAL).filter((k) => !identical.has(k))).toEqual([]);
  });
});

describe("#115 AC5 no long English word is left in a Malay value", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no shared word of 4+ letters with English outside the loanword list`, () => {
      const enMap = new Map(leaves(english[ns]));
      const words = (s: string) =>
        new Set((s.replace(/\{[^}]*\}/g, " ").toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !ICU_KEYWORDS.has(w)));
      const offenders: string[] = [];
      for (const [key, value] of leaves(malay[ns])) {
        if (enMap.get(key) === value) continue;
        const en = words(enMap.get(key) ?? "");
        for (const w of words(value)) if (en.has(w) && !LOANWORDS.has(w)) offenders.push(`${key}: ${w}`);
      }
      expect(offenders).toEqual([]);
    });
  }
});

describe("#115 AC6 Malaysian Malay, not Indonesian, and no forbidden English words", () => {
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

describe("#115 AC7 the nine namespaces are registered in LOADERS.ms", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: LOADERS.ms has a loader`, () => {
      expect(LOADERS.ms?.[ns], ns).toBeTypeOf("function");
    });
  }
});

describe("#115 AC8 every key renders Malay through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: resolves to its Malay text, no [i18n] warning, no raw key, and differs from English unless pinned`, () => {
      const keys = leaves(malay[ns]).map(([k]) => k);
      const ms = resolveAll("ms", ns, keys);
      const en = resolveAll("en", ns, keys);
      expect(ms.warnings).toEqual([]);
      for (const key of keys) {
        const rendered = ms.out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(`${ns}.${key}`);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        if (rendered === en.out.get(key)) expect(`${ns}.${key}` in IDENTICAL || SAME_RENDERING.has(`${ns}.${key}`), key).toBe(true);
      }
    });
  }
});

describe("#115 AC9 the parties screen and the LC record render Malay", () => {
  it("the parties list title is Rakan niaga and no English title is left", async () => {
    const { PartiesScreen } = await import("@/components/parties/parties-screen");
    const { container } = renderWithProviders(
      createElement(Provide, { locale: "ms", messages: msMessages }, createElement(Suspense, { fallback: null }, createElement(PartiesScreen))),
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Rakan niaga" })).toBeTruthy();
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\bparties\b/i);
    expect(text).not.toMatch(/\[i18n\]|\{[A-Za-z_]\w*\}/);
  });

  it("the LC record header is surat kredit and its party section is Rakan niaga", async () => {
    const { LcRecord } = await import("@/components/lc/lc-record");
    const { container } = renderWithProviders(
      createElement(Provide, { locale: "ms", messages: msMessages }, createElement(Suspense, { fallback: null }, createElement(LcRecord, { id: LC_IDS.alNoor }))),
    );
    expect(await screen.findByText("Surat kredit", { exact: true })).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 2, name: "Rakan niaga" })).toBeTruthy();
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/letter of credit/i);
    expect(text).not.toMatch(/\bparties\b/i);
    expect(text).not.toMatch(/\[i18n\]|\{[A-Za-z_]\w*\}/);
  });
});
