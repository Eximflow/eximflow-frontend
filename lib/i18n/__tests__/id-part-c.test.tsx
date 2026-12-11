/**
 * Indonesian (id) part C: every key of the eight id catalogues (shipments, shipment-ops, documents, reports, ai, purser,
 * portals, print) matches English in key set and order, ICU arguments, selector branches and # use; no value is empty or
 * unfinished and none says "agen"; every value equal to English is listed in IDENTICAL_OK and every word in such a value is
 * justified in SHARED_WORDS; every key resolves through useT with no [i18n] warning; and the shipment record header, its
 * tabs and the print gallery render in Indonesian with no English labels left.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { PrintGalleryScreen } from "@/components/print/print-gallery-screen";
import { mockShipmentsApi } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import enAi from "@/messages/en/ai.json";
import enDocuments from "@/messages/en/documents.json";
import enPortals from "@/messages/en/portals.json";
import enPrint from "@/messages/en/print.json";
import enPurser from "@/messages/en/purser.json";
import enReports from "@/messages/en/reports.json";
import enShipmentOps from "@/messages/en/shipment-ops.json";
import enShipments from "@/messages/en/shipments.json";
import idAi from "@/messages/id/ai.json";
import idDocuments from "@/messages/id/documents.json";
import idPortals from "@/messages/id/portals.json";
import idPrint from "@/messages/id/print.json";
import idPurser from "@/messages/id/purser.json";
import idReports from "@/messages/id/reports.json";
import idShipmentOps from "@/messages/id/shipment-ops.json";
import idShipments from "@/messages/id/shipments.json";

vi.mock("@/lib/permissions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/permissions")>()),
  usePermission: () => true,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/shipments",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type PartNs = "shipments" | "shipment-ops" | "documents" | "reports" | "ai" | "purser" | "portals" | "print";

const english: Record<PartNs, Tree> = {
  shipments: enShipments,
  "shipment-ops": enShipmentOps,
  documents: enDocuments,
  reports: enReports,
  ai: enAi,
  purser: enPurser,
  portals: enPortals,
  print: enPrint,
};

const indonesian: Record<PartNs, Tree> = {
  shipments: idShipments,
  "shipment-ops": idShipmentOps,
  documents: idDocuments,
  reports: idReports,
  ai: idAi,
  purser: idPurser,
  portals: idPortals,
  print: idPrint,
};

const NAMESPACES = Object.keys(english) as PartNs[];

/**
 * Dotted keys (namespace-relative) whose Indonesian value is identical to English. Each is a code, unit, brand, country
 * name or shared interface or trade word that Indonesian readers use unchanged; the words are justified in SHARED_WORDS.
 * Any new identical value fails the test until it is added here with its reason.
 */
const IDENTICAL_OK = new Set<string>([
  "shipments.load.fcl",
  "shipments.load.lcl",
  "shipments.route.etd",
  "shipments.route.eta",
  "shipments.record.facts.etd",
  "shipments.record.facts.eta",
  "shipments.record.actions.next",
  "shipments.parties.forwarder",
  "shipments.parties.incoterm",
  "shipments.parties.etd",
  "shipments.parties.eta",
  "shipments.cargo.inKg",
  "shipments.cargo.col.no",
  "shipments.cargo.col.volume",
  "shipments.cargo.totals.volume",
  "shipments.milestones.editTitle",
  "shipments.trip.status",
  "shipments.trip.permitLabel.IN",
  "shipments.share.label",
  "shipments.plan.digest.label",
  "shipments.tracking.source.ai",
  "shipments.tracking.freeKind.demurrage",
  "shipments.tracking.planner.recipient.quote_provider",
  "shipments.freight.lane",
  "shipments.freight.forwarder",
  "shipments.freight.transit",
  "shipments.freight.basisLabel.per_bl",
  "shipments.money.col.status",
  "shipments.tasks.priority.normal",
  "shipments.messages.whatsapp",
  "shipments.list.col.tracks",
  "shipments.list.col.etd",
  "shipments.list.col.eta",
  "shipments.list.timeline.row",
  "shipments.splitMerge.field.incoterm",
  "shipment-ops.si.paneForm",
  "shipment-ops.si.vgm",
  "shipment-ops.si.whatsapp",
  "shipment-ops.si.hs",
  "shipment-ops.si.paperVgm",
  "shipment-ops.booking.forwarder",
  "shipment-ops.booking.etd",
  "shipment-ops.booking.eta",
  "shipment-ops.booking.imo",
  "shipment-ops.bookingForm.forwarder",
  "shipment-ops.bookingForm.status",
  "shipment-ops.td.bl",
  "shipment-ops.td.awb",
  "shipment-ops.containers.reeferAt",
  "shipment-ops.containers.volume",
  "shipment-ops.allocation.status",
  "shipment-ops.allocate.linePackages",
  "shipment-ops.containerForm.reefer",
  "shipment-ops.containerForm.numberPlaceholder",
  "shipment-ops.packingForm.m3",
  "shipment-ops.packingForm.suggestion",
  "shipment-ops.packingForm.col.batch",
  "shipment-ops.packingForm.col.m3",
  "shipment-ops.packingForm.volume",
  "shipment-ops.dgForm.ems",
  "shipment-ops.loadPlan.volume",
  "documents.editor.data",
  "documents.editor.sectionsList.bank",
  "documents.editor.fields.incoterm",
  "documents.editor.fields.bankName",
  "documents.editor.fields.swift",
  "documents.upload.categories.internal",
  "documents.sets.screen.sendResultStatus",
  "documents.courier.names.dhl",
  "documents.courier.names.fedex",
  "documents.courier.names.ups",
  "documents.courier.names.aramex",
  "documents.courier.names.tnt",
  "documents.courier.names.bluedart",
  "documents.list.fields.status",
  "documents.list.cols.status",
  "documents.list.size.B",
  "documents.list.size.KB",
  "documents.list.size.MB",
  "documents.list.size.GB",
  "documents.required.description",
  "documents.required.stages.booking",
  "documents.dispatch.titleExisting",
  "documents.viewer.tabs.data",
  "documents.versions.diffTitle",
  "documents.consistency.field",
  "documents.templates.copyName",
  "documents.templates.brand.logo",
  "documents.templates.sourceHint",
  "documents.origin.row.ref",
  "documents.origin.row.number",
  "documents.origin.row.issuedOn",
  "documents.signatures.fingerprint",
  "documents.legalisation.kind.apostille",
  "reports.columns.order-book.status",
  "reports.columns.shipment-register.etd",
  "reports.columns.shipment-register.eta",
  "reports.columns.pending-documents.status",
  "reports.columns.pending-documents.etd",
  "reports.columns.realisation.status",
  "reports.columns.incentives.status",
  "reports.columns.export-register.fob",
  "reports.columns.lc.status",
  "reports.columns.margin.etd",
  "reports.columns.freight.forwarder",
  "reports.columns.freight.teu",
  "reports.columns.freight.per_teu_base",
  "reports.columns.freight.etd",
  "reports.columns.licences.status",
  "reports.filters.order-book.status",
  "reports.filters.shipment-register.etd",
  "reports.filters.pending-documents.status",
  "reports.filters.realisation.status",
  "reports.filters.incentives.status",
  "reports.filters.lc.status",
  "reports.filters.margin.etd",
  "reports.filters.freight.etd",
  "reports.filters.freight.forwarder",
  "reports.filters.licences.status",
  "reports.groupBy.pending-documents.status",
  "reports.groupBy.realisation.status",
  "reports.groupBy.incentives.status",
  "reports.groupBy.lc.status",
  "reports.groupBy.freight.forwarder",
  "reports.groupBy.licences.status",
  "reports.schemes.rodtep",
  "reports.schemes.rosctl",
  "reports.licenceTypes.epcg",
  "reports.viewer.subtotal",
  "reports.viewer.rateItem",
  "reports.export.format.xlsx",
  "reports.export.format.csv",
  "reports.export.format.pdf",
  "reports.schedule.cols.status",
  "reports.packs.IN",
  "reports.packs.BD",
  "reports.packs.LK",
  "reports.packs.PK",
  "reports.packs.NG",
  "reports.rates.bank",
  "reports.rates.manual",
  "ai.recipientClasses.other",
  "ai.automationNames.purser",
  "ai.desks.modeSet",
  "ai.desks.caseHeading",
  "ai.approvals.moreRisks",
  "ai.approvals.decidedByAt",
  "ai.approvals.quotes.provider",
  "ai.approvals.quotes.transit",
  "ai.runs.model",
  "ai.runs.prompt",
  "ai.runs.filters.status",
  "ai.runs.filters.mode",
  "ai.runs.callStatuses.succeeded",
  "ai.channels.whatsapp",
  "ai.channels.portal",
  "purser.page.title",
  "purser.history.skill",
  "purser.history.withSkill",
  "purser.voice.origin.web",
  "purser.voice.origin.owner_whatsapp",
  "purser.voice.col.status",
  "purser.regwatch.kind.parameter",
  "purser.regwatch.sourceCol.kind",
  "purser.regwatch.statusFilter",
  "purser.external.logStatus.ok",
  "purser.external.role.forwarder",
  "purser.external.role.freight_forwarder",
  "purser.external.memberRole.admin",
  "purser.exceptions.eta",
  "purser.exceptions.etd",
  "purser.switches.group.assistant",
  "purser.skillPicker.using",
  "portals.share.col.status",
  "portals.portal.kind.forwarder",
  "portals.portal.shipments.dates",
  "portals.portal.shipments.etd",
  "portals.portal.shipments.eta",
  "portals.portal.invoices.status",
  "portals.people.role.freight_forwarder",
  "portals.people.lang.hi",
  "portals.people.status",
  "print.ui.group.bank",
  "print.ui.paperSize.A4",
  "print.ui.paperSize.Letter",
  "print.doc.unit.kg",
  "print.doc.label.number",
  "print.doc.label.incoterm",
  "print.doc.label.etd",
  "print.doc.label.eta",
  "print.doc.col.batch",
  "print.doc.col.cbm",
  "print.doc.total.subtotal",
  "print.doc.bank.bank",
  "print.doc.sign.placeDate",
  "print.doc.vgm.vgm",
  "print.doc.boe.tenor",
  "print.doc.dg.pg",
  "print.doc.coa.parameter",
  "print.doc.labels.net",
]);

/**
 * Every Latin word that appears in an identical value, with the reason it is kept. A word not listed here fails the test.
 */
const SHARED_WORDS: Record<string, string> = {
  "A": "shared business or interface word in common use in Indonesian trade software",
  "ABCU": "code or abbreviation kept Latin (translation guide section 3)",
  "AI": "shared business or interface word in common use in Indonesian trade software",
  "AWB": "code or abbreviation kept Latin (translation guide section 3)",
  "Apostille": "product, brand, carrier or file-type name",
  "Aramex": "product, brand, carrier or file-type name",
  "B": "unit or format symbol",
  "B/L": "code or abbreviation kept Latin (translation guide section 3)",
  "BL": "code or abbreviation kept Latin (translation guide section 3)",
  "Bangladesh": "country or language name, kept as the proper noun",
  "Bank": "shared business or interface word in common use in Indonesian trade software",
  "Batch": "shared business or interface word in common use in Indonesian trade software",
  "Blue": "product, brand, carrier or file-type name",
  "C": "unit or format symbol",
  "CBM": "code or abbreviation kept Latin (translation guide section 3)",
  "CSV": "product, brand, carrier or file-type name",
  "DHL": "product, brand, carrier or file-type name",
  "Dart": "product, brand, carrier or file-type name",
  "Data": "shared business or interface word in common use in Indonesian trade software",
  "Demurrage": "shared business or interface word in common use in Indonesian trade software",
  "E-way": "code or abbreviation kept Latin (translation guide section 3)",
  "EPCG": "code or abbreviation kept Latin (translation guide section 3)",
  "ETA": "code or abbreviation kept Latin (translation guide section 3)",
  "ETD": "code or abbreviation kept Latin (translation guide section 3)",
  "EmS": "code or abbreviation kept Latin (translation guide section 3)",
  "Excel": "product, brand, carrier or file-type name",
  "Express": "product, brand, carrier or file-type name",
  "FCL": "code or abbreviation kept Latin (translation guide section 3)",
  "FOB": "code or abbreviation kept Latin (translation guide section 3)",
  "FedEx": "product, brand, carrier or file-type name",
  "Field": "shared business or interface word in common use in Indonesian trade software",
  "Format": "shared business or interface word in common use in Indonesian trade software",
  "Forwarder": "shared business or interface word in common use in Indonesian trade software",
  "GB": "unit or format symbol",
  "HS": "code or abbreviation kept Latin (translation guide section 3)",
  "Hindi": "country or language name, kept as the proper noun",
  "IMO": "code or abbreviation kept Latin (translation guide section 3)",
  "Incoterm": "shared business or interface word in common use in Indonesian trade software",
  "India": "country or language name, kept as the proper noun",
  "Internal": "shared business or interface word in common use in Indonesian trade software",
  "KB": "unit or format symbol",
  "LCL": "code or abbreviation kept Latin (translation guide section 3)",
  "Label": "shared business or interface word in common use in Indonesian trade software",
  "Lanka": "country or language name, kept as the proper noun",
  "Letter": "unit or format symbol",
  "Logo": "product, brand, carrier or file-type name",
  "MB": "unit or format symbol",
  "Manual": "shared business or interface word in common use in Indonesian trade software",
  "Mode": "shared business or interface word in common use in Indonesian trade software",
  "Model": "shared business or interface word in common use in Indonesian trade software",
  "Net": "shared business or interface word in common use in Indonesian trade software",
  "Nigeria": "country or language name, kept as the proper noun",
  "No": "code or abbreviation kept Latin (translation guide section 3)",
  "Normal": "shared business or interface word in common use in Indonesian trade software",
  "OK": "code or abbreviation kept Latin (translation guide section 3)",
  "PDF": "product, brand, carrier or file-type name",
  "PG": "code or abbreviation kept Latin (translation guide section 3)",
  "Pakistan": "country or language name, kept as the proper noun",
  "Parameter": "shared business or interface word in common use in Indonesian trade software",
  "Per": "shared business or interface word in common use in Indonesian trade software",
  "Portal": "product, brand, carrier or file-type name",
  "Prompt": "shared business or interface word in common use in Indonesian trade software",
  "Purser": "product, brand, carrier or file-type name",
  "Reefer": "shared business or interface word in common use in Indonesian trade software",
  "Ref": "code or abbreviation kept Latin (translation guide section 3)",
  "RoDTEP": "code or abbreviation kept Latin (translation guide section 3)",
  "RoSCTL": "code or abbreviation kept Latin (translation guide section 3)",
  "SHA-": "shared business or interface word in common use in Indonesian trade software",
  "SWIFT/BIC": "code or abbreviation kept Latin (translation guide section 3)",
  "Skill": "product, brand, carrier or file-type name",
  "Sri": "country or language name, kept as the proper noun",
  "Status": "shared business or interface word in common use in Indonesian trade software",
  "Subtotal": "shared business or interface word in common use in Indonesian trade software",
  "TEU": "code or abbreviation kept Latin (translation guide section 3)",
  "TNT": "product, brand, carrier or file-type name",
  "Tenor": "shared business or interface word in common use in Indonesian trade software",
  "Transit": "shared business or interface word in common use in Indonesian trade software",
  "UPS": "product, brand, carrier or file-type name",
  "VGM": "code or abbreviation kept Latin (translation guide section 3)",
  "Volume": "shared business or interface word in common use in Indonesian trade software",
  "Web": "product, brand, carrier or file-type name",
  "WhatsApp": "product, brand, carrier or file-type name",
  "admin": "shared business or interface word in common use in Indonesian trade software",
  "bill": "shared business or interface word in common use in Indonesian trade software",
  "booking": "shared business or interface word in common use in Indonesian trade software",
  "forwarder": "shared business or interface word in common use in Indonesian trade software",
  "freight": "shared business or interface word in common use in Indonesian trade software",
  "kg": "unit or format symbol",
  "m": "unit or format symbol",
  "v": "unit or format symbol",
};

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** ICU argument names used at the top level of a message. */
function icuArgs(source: string): string[] {
  const names = new Set<string>();
  let depth = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") {
      if (depth === 0) {
        const m = /^\{\s*([A-Za-z_]\w*)\s*[,}]/.exec(source.slice(i));
        if (m) names.add(m[1]);
      }
      depth++;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
    }
  }
  return [...names].sort();
}

/**
 * A small ICU MessageFormat reader: returns the labels of every plural and select block (`=0`, `one`, `other`, ...),
 * whether the message uses `#`, and the literal text the reader sees (arguments and labels removed).
 */
function icuParse(msg: string): { labels: string[]; hash: boolean; literal: string } {
  const labels: string[] = [];
  const literal: string[] = [];
  let i = 0;
  const skipWs = () => {
    while (i < msg.length && /\s/.test(msg[i])) i++;
  };
  const parseContent = (): void => {
    while (i < msg.length) {
      const ch = msg[i];
      if (ch === "{") {
        i++;
        parseArg();
        continue;
      }
      if (ch === "}") {
        i++;
        return;
      }
      literal.push(ch);
      i++;
    }
  };
  const parseArg = (): void => {
    const head = /^\s*[A-Za-z_]\w*\s*(?:,\s*(plural|selectordinal|select)\s*,)?/.exec(msg.slice(i));
    if (!head) {
      const close = msg.indexOf("}", i);
      i = close < 0 ? msg.length : close + 1;
      return;
    }
    i += head[0].length;
    if (!head[1]) {
      const close = msg.indexOf("}", i);
      i = close < 0 ? msg.length : close + 1;
      return;
    }
    while (i < msg.length) {
      skipWs();
      if (msg[i] === "}") {
        i++;
        return;
      }
      const label = /^(=\d+|[A-Za-z_][\w-]*)\s*\{/.exec(msg.slice(i));
      if (!label) {
        i++;
        continue;
      }
      labels.push(label[1]);
      i += label[0].length;
      parseContent();
    }
  };
  while (i < msg.length) {
    if (msg[i] === "{") {
      i++;
      parseArg();
    } else {
      literal.push(msg[i]);
      i++;
    }
  }
  return { labels: labels.sort(), hash: msg.includes("#"), literal: literal.join("").replace(/<\/?[A-Za-z_][\w-]*>/g, " ") };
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
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) {
    values[m[1]] = (chunks: unknown) => chunks;
  }
  return values;
}

const idMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, indonesian[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "id"; messages: Messages; children?: ReactNode }>;

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: PartNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: PartNs, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "id", messages: idMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("(a) parity: the id part C catalogues match English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same keys in the same order`, () => {
      const en = leaves(english[ns]);
      const id = leaves(indonesian[ns]);
      expect(id.map(([k]) => k)).toEqual(en.map(([k]) => k));
    });
  }
});

describe("(b) ICU structure matches English per key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same ICU arguments, plural and select labels, case keys, tags and # use`, () => {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(indonesian[ns])) {
        const source = enMap.get(key) ?? "";
        expect(icuArgs(value), key).toEqual(icuArgs(source));
        const idParsed = icuParse(value);
        const enParsed = icuParse(source);
        expect(idParsed.labels, `${key} selectors and case keys`).toEqual(enParsed.labels);
        expect(idParsed.hash, `${key} # use`).toBe(enParsed.hash);
        if (source.includes("<")) {
          expect(value.match(/<\/?[A-Za-z_][\w-]*>/g)?.sort(), key).toEqual(source.match(/<\/?[A-Za-z_][\w-]*>/g)?.sort());
        }
      }
    });
  }
});

describe("(c) no unfinished values", () => {
  it("no value is empty, contains TODO, FIXME or TBD", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(indonesian[ns])) {
        const en = new Map(leaves(english[ns])).get(key) ?? "";
        if (en !== "" && value.trim() === "") hits.push(`${ns}.${key}: empty`);
        if (/\b(TODO|FIXME|TBD)\b/.test(value)) hits.push(`${ns}.${key}: marker`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("(d) identical values are listed and justified", () => {
  it("the keys whose value equals English are exactly IDENTICAL_OK", () => {
    const identical: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(indonesian[ns])) {
        if (enMap.get(key) === value) identical.push(`${ns}.${key}`);
      }
    }
    expect(identical.filter((k) => !IDENTICAL_OK.has(k))).toEqual([]);
    expect([...IDENTICAL_OK].filter((k) => !identical.includes(k))).toEqual([]);
  });

  it("every Latin word in an identical value has a reason in SHARED_WORDS", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(indonesian[ns])) {
        if (enMap.get(key) !== value) continue;
        const words = value.replace(/\{[^}]*\}/g, " ").match(/[A-Za-z][A-Za-z/-]*/g) ?? [];
        for (const w of words) if (!(w in SHARED_WORDS)) hits.push(`${ns}.${key}: ${w}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("(e) the AI is never called an agent in Indonesian", () => {
  it("no value uses the word agen", () => {
    const hits = NAMESPACES.flatMap((ns) => leaves(indonesian[ns]).filter(([, v]) => /\bagen\b/i.test(v)).map(([k]) => `${ns}.${k}`));
    expect(hits).toEqual([]);
  });
});

describe("(f) every key resolves through useT in id", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: resolves to its Indonesian text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(indonesian[ns]);
      const enPairs = new Map(leaves(english[ns]));
      const { out, warnings } = resolveAll(ns, pairs.map(([k]) => k));
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        if (value !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        expect(enPairs.has(key), key).toBe(true);
      }
    });
  }
});

describe("(g) the shipment record renders in Indonesian", () => {
  it("shows the header actions and tab labels in id, with no English left behind", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const detail = await mockShipmentsApi.get(shipmentId(2));
      const { container } = render(
        <Providers>
          <Provide locale="id" messages={idMessages}>
            <ShipmentRecord routeKey={detail.ref}>
              <div />
            </ShipmentRecord>
          </Provide>
        </Providers>,
      );
      expect((await screen.findAllByText("Ubah status")).length).toBeGreaterThan(0);
      for (const label of ["Rencana", "Mitra", "Kargo", "Dokumen", "Pesan", "Riwayat"]) {
        expect(container.textContent, label).toContain(label);
      }
      for (const english of ["Change status", "Sales order", "Parties", "Tasks", "Messages", "Cargo", "Documents"]) {
        expect(container.textContent, english).not.toContain(english);
      }
      expect(container.textContent).not.toMatch(/\b(shipments|shipment-ops)\.[a-zA-Z]+\.[a-zA-Z]+/);
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("(h) the print gallery renders in Indonesian", () => {
  it("shows the gallery title, subtitle and a document name in id, with no English left behind", () => {
    const { container } = render(
      <Providers>
        <Provide locale="id" messages={idMessages}>
          <PrintGalleryScreen />
        </Provide>
      </Providers>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Tata letak cetak" })).toBeInTheDocument();
    expect(container.textContent).toContain("Dua puluh dokumen perdagangan");
    expect(container.textContent).toContain("Faktur komersial");
    for (const english of ["Print layouts", "Twenty trade documents", "Commercial invoice", "Search layouts"]) {
      expect(container.textContent, english).not.toContain(english);
    }
  });
});
