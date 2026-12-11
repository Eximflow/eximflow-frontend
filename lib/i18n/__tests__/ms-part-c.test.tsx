/**
 * #116 (Malay part C): the eight Malay namespaces (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) have the same keys in the same order as English; every value parses with @formatjs/icu-messageformat-parser
 * and has the same ICU structure as English (typed arguments, select options, plural =N branches, # per branch, tags);
 * values identical to English are exactly the AC2 list; shared words (codes, brands, true Malay loanwords) are kept on
 * both sides; no Indonesian-isms, no "ejen" outside "Ejen kastam", and no TODO/FIXME/TBD; every key resolves through the
 * real provider with no "[i18n]" warning; the shipment record tabs and the print gallery render in Malay; and LOADERS.ms
 * registers every part C namespace. Production code under lib/print is not changed (ms is not in DOC_LANGS).
 */
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { cleanup, render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockShipmentsApi, resetShipmentsMock } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { setCurrentDemo } from "@/lib/auth/demo";
import { LOADERS } from "@/lib/i18n/loaders.gen";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import { mergeMessages, PRINT_CATALOGUES } from "@/lib/print/i18n";
import { findSample } from "@/lib/print/samples";
import enAi from "@/messages/en/ai.json";
import enDocuments from "@/messages/en/documents.json";
import enPortals from "@/messages/en/portals.json";
import enPrint from "@/messages/en/print.json";
import enPurser from "@/messages/en/purser.json";
import enReports from "@/messages/en/reports.json";
import enShipmentOps from "@/messages/en/shipment-ops.json";
import enShipments from "@/messages/en/shipments.json";
import msAi from "@/messages/ms/ai.json";
import msDocuments from "@/messages/ms/documents.json";
import msPortals from "@/messages/ms/portals.json";
import msPrint from "@/messages/ms/print.json";
import msPurser from "@/messages/ms/purser.json";
import msReports from "@/messages/ms/reports.json";
import msShipmentOps from "@/messages/ms/shipment-ops.json";
import msShipments from "@/messages/ms/shipments.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/shipments/EXP-0418/plan",
  useParams: () => ({ id: shipmentId(2) }),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type PartCNs = "shipments" | "shipment-ops" | "documents" | "reports" | "ai" | "purser" | "portals" | "print";

const english: Record<PartCNs, Tree> = {
  shipments: enShipments,
  "shipment-ops": enShipmentOps,
  documents: enDocuments,
  reports: enReports,
  ai: enAi,
  purser: enPurser,
  portals: enPortals,
  print: enPrint,
};

const malay: Record<PartCNs, Tree> = {
  shipments: msShipments,
  "shipment-ops": msShipmentOps,
  documents: msDocuments,
  reports: msReports,
  ai: msAi,
  purser: msPurser,
  portals: msPortals,
  print: msPrint,
};

const NAMESPACES = Object.keys(english) as PartCNs[];

/**
 * AC2: the only Malay values that are identical to English. Each is a code, unit, brand, scheme or pack name, a format
 * or example string, or a word that is the same in Malay and English (a loanword such as status, bank, unit, data,
 * margin, or a shipping abbreviation such as ETD, FCL or VGM). The test fails if a key here is no longer identical, or
 * if an identical key is missing from this list. Justifications are in the PR (.scratch/PR.md).
 */
const AC2_IDENTICAL = new Set([
  "shipments.tracks.short.ops", "shipments.direction.import", "shipments.load.fcl", "shipments.load.lcl",
  "shipments.route.etd", "shipments.route.eta", "shipments.record.facts.etd", "shipments.record.facts.eta",
  "shipments.record.actions.next", "shipments.parties.incoterm", "shipments.parties.etd", "shipments.parties.eta",
  "shipments.cargo.inKg", "shipments.cargo.col.no", "shipments.cargo.col.unit", "shipments.milestones.editTitle",
  "shipments.trip.status", "shipments.share.label", "shipments.plan.digest.label", "shipments.tracking.source.ai",
  "shipments.freight.lane", "shipments.freight.transit", "shipments.money.col.status", "shipments.money.kind.proforma",
  "shipments.messages.whatsapp", "shipments.list.col.tracks", "shipments.list.col.etd", "shipments.list.col.eta",
  "shipments.list.timeline.row", "shipments.splitMerge.field.incoterm", "shipment-ops.si.paneForm",
  "shipment-ops.si.vgm", "shipment-ops.si.whatsapp", "shipment-ops.si.hs", "shipment-ops.si.paperVgm",
  "shipment-ops.booking.etd", "shipment-ops.booking.eta", "shipment-ops.booking.imo",
  "shipment-ops.bookingForm.status", "shipment-ops.td.bl", "shipment-ops.td.awb", "shipment-ops.containers.reeferAt",
  "shipment-ops.allocation.status", "shipment-ops.allocate.linePackages", "shipment-ops.containerForm.unit",
  "shipment-ops.containerForm.reefer", "shipment-ops.containerForm.numberPlaceholder", "shipment-ops.vgmForm.unit",
  "shipment-ops.packingForm.suggestion", "shipment-ops.packingForm.col.qtyUnit", "shipment-ops.packingForm.col.m3",
  "shipment-ops.dgForm.ems", "shipment-ops.dgForm.unit", "documents.editor.data", "documents.editor.sectionsList.bank",
  "documents.editor.fields.incoterm", "documents.editor.fields.bankName", "documents.editor.fields.swift",
  "documents.sets.screen.sendResultStatus", "documents.courier.names.dhl", "documents.courier.names.fedex",
  "documents.courier.names.ups", "documents.courier.names.aramex", "documents.courier.names.tnt",
  "documents.courier.names.bluedart", "documents.list.fields.status", "documents.list.cols.status",
  "documents.list.size.B", "documents.list.size.KB", "documents.list.size.MB", "documents.list.size.GB",
  "documents.required.description", "documents.dispatch.titleExisting", "documents.viewer.tabs.data",
  "documents.versions.diffTitle", "documents.templates.copyName", "documents.templates.brand.logo",
  "documents.templates.sourceHint", "documents.origin.row.number", "documents.origin.row.issuedOn",
  "documents.signatures.fingerprint", "documents.legalisation.kind.apostille", "reports.columns.order-book.status",
  "reports.columns.shipment-register.etd", "reports.columns.shipment-register.eta",
  "reports.columns.pending-documents.status", "reports.columns.pending-documents.etd",
  "reports.columns.realisation.status", "reports.columns.incentives.status", "reports.columns.export-register.fob",
  "reports.columns.lc.status", "reports.columns.margin.etd", "reports.columns.freight.teu",
  "reports.columns.freight.etd", "reports.columns.licences.status", "reports.filters.order-book.status",
  "reports.filters.shipment-register.etd", "reports.filters.pending-documents.status",
  "reports.filters.realisation.status", "reports.filters.incentives.status", "reports.filters.lc.status",
  "reports.filters.margin.etd", "reports.filters.freight.etd", "reports.filters.licences.status",
  "reports.groupBy.pending-documents.status", "reports.groupBy.realisation.status",
  "reports.groupBy.incentives.status", "reports.groupBy.lc.status", "reports.groupBy.licences.status",
  "reports.schemes.rodtep", "reports.schemes.rosctl", "reports.licenceTypes.epcg", "reports.viewer.rateItem",
  "reports.export.format.xlsx", "reports.export.format.csv", "reports.export.format.pdf",
  "reports.schedule.cols.status", "reports.packs.IN", "reports.packs.BD", "reports.packs.LK", "reports.packs.PK",
  "reports.packs.NG", "reports.rates.bank", "reports.rates.manual", "ai.automationNames.purser", "ai.desks.modeSet",
  "ai.desks.caseHeading", "ai.approvals.moreRisks", "ai.approvals.decidedByAt", "ai.approvals.quotes.transit",
  "ai.runs.model", "ai.runs.prompt", "ai.runs.filters.status", "ai.runs.duration.ms", "ai.runs.duration.s",
  "ai.runs.duration.min", "ai.runs.callStatuses.succeeded", "ai.channels.whatsapp", "ai.channels.portal",
  "purser.page.title", "purser.composer.counter", "purser.voice.origin.web", "purser.voice.origin.owner_whatsapp",
  "purser.voice.col.status", "purser.regwatch.kind.parameter", "purser.regwatch.sourceCol.kind",
  "purser.regwatch.statusFilter", "purser.external.logStatus.ok", "purser.external.ms", "purser.exceptions.eta",
  "purser.exceptions.etd", "purser.switches.group.assistant", "purser.usage.unit.minute", "portals.share.col.status",
  "portals.portal.shipments.dates", "portals.portal.shipments.etd", "portals.portal.shipments.eta",
  "portals.portal.invoices.status", "portals.people.lang.hi", "portals.people.status", "print.ui.group.bank",
  "print.ui.paperSize.A4", "print.ui.paperSize.Letter", "print.doc.unit.kg", "print.doc.label.number",
  "print.doc.label.incoterm", "print.doc.label.etd", "print.doc.label.eta", "print.doc.col.cbm", "print.doc.bank.bank",
  "print.doc.sign.placeDate", "print.doc.vgm.vgm", "print.doc.dg.pg", "print.doc.ins.insurer",
  "print.doc.coa.parameter", "print.doc.coa.unit",
]);

/**
 * Shared codes and brands: a global list. A code is kept on both sides: if English uses it in a value, the Malay value
 * uses it too, and if the Malay value uses it, the English value does too (case-insensitive, whole word).
 */
const SHARED_WORDS = [
  "ETD", "ETA", "FCL", "LCL", "VGM", "IMO", "HS", "BL", "AWB", "CSV", "XLSX", "kg", "WhatsApp", "DHL", "FedEx",
  "UPS", "Aramex", "TNT", "Purser", "EPCG", "RoDTEP", "RoSCTL", "SWIFT",
];

/**
 * True Malay loanwords. They may stay in Malay, and each must appear in at least one Malay value. Keys that depend on
 * one of them are checked on both sides in SHARED_BY_KEY.
 */
const LOANWORDS = ["status", "bank", "unit", "data", "margin"];

/** Per-key shared words: each word must appear in the Malay value and in the English value of that key. */
const SHARED_BY_KEY: Record<string, string[]> = {
  "shipments.load.fcl": ["FCL"],
  "shipments.load.lcl": ["LCL"],
  "shipments.money.col.status": ["status"],
  "shipment-ops.si.vgm": ["VGM"],
  "shipment-ops.booking.imo": ["IMO"],
  "shipment-ops.td.bl": ["BL"],
  "shipment-ops.td.awb": ["AWB"],
  "documents.courier.names.dhl": ["DHL"],
  "documents.list.size.KB": ["KB"],
  "documents.editor.fields.swift": ["SWIFT"],
  "documents.editor.fields.bankName": ["bank"],
  "reports.schemes.rodtep": ["RoDTEP"],
  "reports.schemes.rosctl": ["RoSCTL"],
  "reports.licenceTypes.epcg": ["EPCG"],
  "reports.columns.margin.costed_margin": ["margin"],
  "print.doc.unit.kg": ["kg"],
  "print.doc.dg.pg": ["PG"],
};

/** Indonesian forms that Malay text must not use (Malay: sila, pautan, muat turun, muat naik, boleh, awak, saya is shared). */
const INDONESIAN_ISMS = /\b(silakan|tautan|unduh|diunduh|unggah|diunggah|mengunggah|kamu|bisa|udah|nggak|gak|agen|anda sekalian)\b/i;

/** Placeholder words that must never reach a value. */
const PLACEHOLDER = /TODO|FIXME|TBD/;

/** A whole-word match with letters as the only word characters; codes match case-sensitively, loanwords without case. */
const WHOLE_WORD = (w: string, flags = "") =>
  new RegExp(`(^|[^A-Za-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z])`, flags);

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

function valueOf(tree: Tree, key: string): string | undefined {
  return leaves(tree).find(([k]) => k === key)?.[1];
}

/**
 * The ICU structure of a message as sorted signature lines, read from the parser's AST: every argument, number, date,
 * time, tag, select and plural with its option keys, and the number of # placeholders in each plural branch. Sorting
 * lets a translation reorder arguments without changing the structure.
 */
function signature(els: MessageFormatElement[], path = ""): string[] {
  const out: string[] = [];
  for (const el of els) {
    if (el.type === TYPE.argument) out.push(`arg:${el.value}`);
    else if (el.type === TYPE.number) out.push(`number:${el.value}`);
    else if (el.type === TYPE.date) out.push(`date:${el.value}`);
    else if (el.type === TYPE.time) out.push(`time:${el.value}`);
    else if (el.type === TYPE.tag) {
      out.push(`tag:${el.value}`);
      out.push(...signature(el.children, path));
    } else if (el.type === TYPE.select) {
      out.push(`select:${el.value}[${Object.keys(el.options).sort().join(",")}]`);
      for (const [opt, branch] of Object.entries(el.options)) out.push(...signature(branch.value, `${path}${el.value}=${opt}/`));
    } else if (el.type === TYPE.plural) {
      out.push(`plural:${el.value}[${Object.keys(el.options).sort().join(",")}]`);
      for (const [opt, branch] of Object.entries(el.options)) {
        out.push(`pounds:${el.value}=${opt}:${countPounds(branch.value)}`);
        out.push(...signature(branch.value, `${path}${el.value}=${opt}/`));
      }
    }
  }
  return out.sort();
}

/** # placeholders in a plural branch, not counting those of a nested plural (they belong to it). */
function countPounds(els: MessageFormatElement[]): number {
  return els.reduce((n, el) => {
    if (el.type === TYPE.pound) return n + 1;
    if (el.type === TYPE.tag) return n + countPounds(el.children);
    if (el.type === TYPE.select) return n + Object.values(el.options).reduce((m, b) => m + countPounds(b.value), 0);
    return n;
  }, 0);
}

function parseOrThrow(message: string): MessageFormatElement[] {
  return parse(message, { ignoreTag: false });
}

const msMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, malay[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ms"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Malay message formats the way the screen formats
 * it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant, and every other
 * argument gets a short placeholder.
 */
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
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: PartCNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = valueOf(english[ns], key) ?? "";
    out.set(key, t(key, sampleValues(source)));
  }
  return null;
}

function resolveAll(ns: PartCNs, keys: string[]) {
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

describe("the Malay part C catalogues have the same keys in the same order as English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order`, () => {
      expect(leaves(malay[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("every Malay value parses and has the English ICU structure", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: parses, same arguments, select options, =N branches, # per branch and tags`, () => {
      const problems: string[] = [];
      for (const [key, en] of leaves(english[ns])) {
        const ms = valueOf(malay[ns], key) ?? "";
        let enSig: string[];
        let msSig: string[];
        try {
          enSig = signature(parseOrThrow(en));
        } catch (e) {
          problems.push(`${key}: English does not parse (${(e as Error).message})`);
          continue;
        }
        try {
          msSig = signature(parseOrThrow(ms));
        } catch (e) {
          problems.push(`${key}: Malay does not parse (${(e as Error).message})`);
          continue;
        }
        if (enSig.join("|") !== msSig.join("|")) {
          problems.push(`${key}: en [${enSig.join(", ")}] vs ms [${msSig.join(", ")}]`);
        }
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("every non-empty Malay value is Malay, a code or an identical AC2 value", () => {
  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value === "") expect(valueOf(malay[ns], key), `${ns}.${key}`).toBe("");
      }
    }
  });

  it("values identical to English are exactly the AC2 list", () => {
    const identical: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value !== "" && valueOf(malay[ns], key) === value) identical.push(`${ns}.${key}`);
      }
    }
    expect(identical.filter((k) => !AC2_IDENTICAL.has(k))).toEqual([]);
    expect([...AC2_IDENTICAL].filter((k) => !identical.includes(k))).toEqual([]);
  });

  it("every other non-empty value differs from English", () => {
    const same: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        const ms = valueOf(malay[ns], key) ?? "";
        if (value !== "" && ms === value && !AC2_IDENTICAL.has(`${ns}.${key}`)) same.push(`${ns}.${key}`);
      }
    }
    expect(same).toEqual([]);
  });
});

describe("shared words stay on both sides (codes, brands, loanwords)", () => {
  it("a global shared word is in a Malay value exactly when it is in the English value", () => {
    const problems: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, en] of leaves(english[ns])) {
        const ms = valueOf(malay[ns], key) ?? "";
        for (const word of SHARED_WORDS) {
          const inEn = WHOLE_WORD(word).test(en);
          const inMs = WHOLE_WORD(word).test(ms);
          if (inEn !== inMs) problems.push(`${ns}.${key}: "${word}" en=${inEn} ms=${inMs}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("each per-key shared word is in both the English and the Malay value of that key", () => {
    const problems: string[] = [];
    for (const [path, words] of Object.entries(SHARED_BY_KEY)) {
      const [ns, ...rest] = path.split(".");
      const key = rest.join(".");
      const en = valueOf(english[ns as PartCNs], key) ?? "";
      const ms = valueOf(malay[ns as PartCNs], key) ?? "";
      for (const word of words) {
        if (!WHOLE_WORD(word, "i").test(en)) problems.push(`${path}: "${word}" not in English`);
        if (!WHOLE_WORD(word, "i").test(ms)) problems.push(`${path}: "${word}" not in Malay`);
      }
    }
    expect(problems).toEqual([]);
  });
});

it("the loanword list is not vacuous: each loanword appears in some Malay value", () => {
  const all = NAMESPACES.flatMap((ns) => leaves(malay[ns]).map(([, v]) => v)).join("\n");
  for (const word of LOANWORDS) expect(WHOLE_WORD(word, "i").test(all), word).toBe(true);
});

describe("bans: placeholders, Indonesian forms, and the word ejen", () => {
  it("contains no TODO, FIXME or TBD in any value", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(malay[ns])) if (PLACEHOLDER.test(value)) hits.push(`${ns}.${key}`);
    }
    expect(hits).toEqual([]);
  });

  it("uses no Indonesian form", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(malay[ns])) if (INDONESIAN_ISMS.test(value)) hits.push(`${ns}.${key}: ${value}`);
    }
    expect(hits).toEqual([]);
  });

  it("uses ejen only in 'Ejen kastam' (AI is never an ejen)", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(malay[ns])) {
        if (/ejen/i.test(value.replace(/ejen kastam/gi, ""))) hits.push(`${ns}.${key}: ${value}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("every Malay part C key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Malay text, no [i18n] warnings, no raw keys, no English render`, () => {
      const pairs = leaves(malay[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        const source = valueOf(english[ns], key) ?? "";
        const ms = valueOf(malay[ns], key) ?? "";
        expect(rendered, key).toBeTypeOf("string");
        if (source !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        if (source !== "" && ms === source) expect(AC2_IDENTICAL.has(`${ns}.${key}`), key).toBe(true);
      }
    });
  }
});

describe("LOADERS.ms registers every part C namespace", () => {
  it("contains each of the eight namespaces (containment, not an exact set)", () => {
    const registered = Object.keys(LOADERS.ms ?? {});
    for (const ns of NAMESPACES) expect(registered, ns).toContain(ns);
  });
});

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));

describe("the shipment record renders its tabs in Malay", () => {
  afterEach(() => {
    setApiMode(null);
    setCurrentDemo(null);
    resetShipmentsMock();
  });

  it("tab labels are Malay, no English tab label is left, and no [i18n] warning", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    const detail = await mockShipmentsApi.get(shipmentId(2));
    const { ShipmentRecord } = await import("@/components/shipments/record/shipment-record");
    const Record = ShipmentRecord as unknown as ComponentType<{ routeKey: string; children?: ReactNode }>;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = renderWithProviders(
        createElement(
          Provide,
          { locale: "ms", messages: msMessages },
          createElement(Suspense, { fallback: null }, createElement(Record, { routeKey: detail.ref }, createElement("div", null, "child"))),
        ),
      );
      expect(await screen.findByRole("navigation", { name: "Bahagian penghantaran" })).toBeTruthy();
      for (const label of ["Rakan niaga", "Kargo", "Dokumen", "Kastam"]) {
        expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      }
      const text = container.textContent ?? "";
      for (const english of ["Parties", "Cargo", "Documents", "Customs", "Tasks"]) {
        expect(text).not.toMatch(new RegExp(`\\b${english}\\b`));
      }
      const i18nWarnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]") && /shipments|shipment-ops/.test(m));
      expect(i18nWarnings).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("the print gallery renders in Malay", () => {
  it("the heading is Reka letak cetakan, the commercial invoice card is Invois komersial, and no English gallery label is left", async () => {
    setApiMode("mock");
    const { PrintGalleryScreen } = await import("@/components/print/print-gallery-screen");
    const Gallery = PrintGalleryScreen as unknown as ComponentType;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = renderWithProviders(createElement(Provide, { locale: "ms", messages: msMessages }, createElement(Suspense, { fallback: null }, createElement(Gallery))));
      expect(await screen.findByRole("heading", { level: 1, name: "Reka letak cetakan" })).toBeTruthy();
      expect(screen.getAllByText("Invois komersial").length).toBeGreaterThan(0);
      const text = container.textContent ?? "";
      expect(text).not.toContain("Commercial invoice");
      expect(text).not.toContain("Print layouts");
      const i18nWarnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]") && /print/.test(m));
      expect(i18nWarnings).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("the commercial invoice print key paths resolve in Malay", () => {
  it("merges the ms print catalogue over English and resolves the invoice key paths", () => {
    const merged = mergeMessages(PRINT_CATALOGUES.en, msPrint as unknown as Messages);
    const t = createTranslator({ locale: "ms", messages: merged, onError: () => {}, getMessageFallback: ({ key }) => key }) as unknown as (key: string) => string;
    expect(t("doc.label.shipper")).toBe("Pengirim");
    expect(t("doc.label.consignee")).toBe("Penerima");
    expect(t("kinds.commercial-invoice")).toBe("Invois komersial");
    expect(findSample("commercial-invoice", "ci-in-sa-0047")).toBeDefined();
  });
});
