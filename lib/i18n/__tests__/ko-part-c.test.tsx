/**
 * #100 (Korean part C): the eight Korean namespaces (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) have the same keys in the same order as English, their ICU structure matches English (typed arguments,
 * plural =N branches, select options), every non-empty value is Korean unless it is a code, unit, brand or scheme name,
 * no value carries a TODO/FIXME/TBD placeholder, every key resolves through the real provider with no "[i18n]"
 * warning, values identical to English are exactly the listed AC2 keys, the shipment record renders its tabs in
 * Korean, the print gallery renders in Korean, and the commercial invoice labels resolve once the ko print catalogue
 * is merged over English (ko is not in lib/print/i18n.ts DOC_LANGS yet, so the print layout itself is a follow-up).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockShipmentsApi, resetShipmentsMock } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { setCurrentDemo } from "@/lib/auth/demo";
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
import koAi from "@/messages/ko/ai.json";
import koDocuments from "@/messages/ko/documents.json";
import koPortals from "@/messages/ko/portals.json";
import koPrint from "@/messages/ko/print.json";
import koPurser from "@/messages/ko/purser.json";
import koReports from "@/messages/ko/reports.json";
import koShipmentOps from "@/messages/ko/shipment-ops.json";
import koShipments from "@/messages/ko/shipments.json";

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

const korean: Record<PartCNs, Tree> = {
  shipments: koShipments,
  "shipment-ops": koShipmentOps,
  documents: koDocuments,
  reports: koReports,
  ai: koAi,
  purser: koPurser,
  portals: koPortals,
  print: koPrint,
};

const NAMESPACES = Object.keys(english) as PartCNs[];

const HANGUL = /[가-힣]/;

/**
 * AC2: the only Korean values that are identical to English. Each is a code, unit, brand, scheme name or a pure
 * format/placeholder string. The test below fails if a key appears here that is no longer identical, or if an
 * identical key is missing from this list.
 */
const AC2_IDENTICAL = new Set([
  "shipments.load.fcl", "shipments.load.lcl", "shipments.route.etd", "shipments.route.eta", "shipments.record.facts.etd",
  "shipments.record.facts.eta", "shipments.record.actions.next", "shipments.parties.etd", "shipments.parties.eta",
  "shipments.cargo.inKg", "shipments.cargo.col.no", "shipments.milestones.editTitle", "shipments.tracking.source.ai",
  "shipments.messages.whatsapp", "shipments.list.col.etd", "shipments.list.col.eta", "shipments.list.timeline.row",
  "shipment-ops.si.vgm", "shipment-ops.si.whatsapp", "shipment-ops.si.hs", "shipment-ops.si.paperVgm", "shipment-ops.booking.etd",
  "shipment-ops.booking.eta", "shipment-ops.booking.imo", "shipment-ops.td.awb", "shipment-ops.containerForm.numberPlaceholder",
  "shipment-ops.packingForm.suggestion", "shipment-ops.packingForm.col.l", "shipment-ops.packingForm.col.w",
  "shipment-ops.packingForm.col.h", "shipment-ops.packingForm.col.m3", "shipment-ops.dgForm.ems",
  "documents.editor.fields.swift", "documents.courier.names.dhl", "documents.courier.names.fedex", "documents.courier.names.ups",
  "documents.courier.names.aramex", "documents.courier.names.tnt", "documents.courier.names.bluedart", "documents.list.size.B",
  "documents.list.size.KB", "documents.list.size.MB", "documents.list.size.GB", "documents.required.description",
  "documents.dispatch.titleExisting", "documents.versions.diffTitle", "documents.templates.copyName",
  "documents.templates.sourceHint", "documents.origin.row.issuedOn", "documents.signatures.fingerprint",
  "reports.columns.shipment-register.etd", "reports.columns.shipment-register.eta", "reports.columns.pending-documents.etd",
  "reports.columns.export-register.fob", "reports.columns.margin.etd", "reports.columns.freight.teu", "reports.columns.freight.etd",
  "reports.filters.shipment-register.etd", "reports.filters.margin.etd", "reports.filters.freight.etd", "reports.schemes.rodtep",
  "reports.schemes.rosctl", "reports.licenceTypes.epcg", "reports.viewer.rateItem", "reports.export.format.xlsx",
  "reports.export.format.csv", "reports.export.format.pdf", "ai.automationNames.purser", "ai.desks.modeSet",
  "ai.desks.caseHeading", "ai.approvals.moreRisks", "ai.approvals.decidedByAt", "ai.runs.duration.ms", "ai.channels.whatsapp",
  "purser.page.title", "purser.composer.counter", "purser.voice.origin.owner_whatsapp", "purser.external.ms",
  "purser.exceptions.eta", "purser.exceptions.etd", "purser.switches.group.assistant", "portals.portal.shipments.dates",
  "portals.portal.shipments.etd", "portals.portal.shipments.eta", "print.ui.paperSize.A4", "print.ui.paperSize.Letter",
  "print.doc.unit.kg", "print.doc.label.etd", "print.doc.label.eta", "print.doc.col.cbm", "print.doc.sign.placeDate",
  "print.doc.vgm.vgm",
]);

/**
 * Latin tokens (two letters or more) that may stand in a Korean value: codes, units, brands, scheme names, forms and
 * format examples (docs/i18n/TRANSLATION_GUIDE.md). Tokens are read outside {...} and <...>. Anything else without
 * Hangul fails the check below.
 */
const LATIN_TOKENS = new Set([
  // shipping and trade codes
  "ETD", "ETA", "FCL", "LCL", "VGM", "HS", "IMO", "IMDG", "ADR", "IATA", "SOLAS", "BL", "AWB", "EmS", "CBM", "TEU", "FOB",
  "ABCU", "LEO", "Telex", "release", "Code", "SWIFT", "BIC", "ICC", "UCP", "AI", "PO", "LC", "SKU", "ISO", "GST",
  // units and sizes
  "kg", "ms", "KB", "MB", "GB", "A4", "Letter",
  // file formats
  "PDF", "CSV", "Excel", "XLSX",
  // product and brand names
  "WhatsApp", "Purser", "EPCG", "RoDTEP", "RoSCTL", "DHL", "Express", "FedEx", "UPS", "Aramex", "TNT", "Blue", "Dart",
  // keyboard and format examples
  "SHA", "IN",
]);

/** A value made only of placeholders, digits, spaces and punctuation has no words to translate. */
function isFormatOnly(value: string): boolean {
  return value.replace(/\{[^}]*\}|<[^>]*>|[\d\s\p{P}\p{S}]/gu, "") === "";
}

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
 * A structural read of an ICU message: every argument with its type, and for plural and select arguments the selector
 * list with each branch's own arguments. It follows the brace nesting, so =N branches are read from the branch
 * structure rather than by searching the text.
 */
type IcuArg = { name: string; type: string; selectors: string[]; branches: Record<string, IcuArg[]> };

function parseIcu(s: string, pos = 0, nested = false): { args: IcuArg[]; end: number } {
  const args: IcuArg[] = [];
  let i = pos;
  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      // ICU apostrophe quoting: a quote before a brace, hash or pipe quotes the text up to the next quote.
      if (/[{}#|]/.test(s[i + 1] ?? "")) {
        const j = s.indexOf("'", i + 1);
        i = j === -1 ? s.length : j + 1;
      } else i++;
      continue;
    }
    if (c === "}") {
      if (nested) return { args, end: i };
      i++;
      continue;
    }
    if (c !== "{") {
      i++;
      continue;
    }
    const head = /^\{\s*([A-Za-z_]\w*)\s*(?:,\s*(\w+)\s*)?/.exec(s.slice(i));
    if (!head) {
      i++;
      continue;
    }
    const [whole, name, type = "simple"] = head;
    let j = i + whole.length;
    if (type === "plural" || type === "select" || type === "selectordinal") {
      const arg: IcuArg = { name, type, selectors: [], branches: {} };
      j = s.indexOf(",", i + whole.length - 1) + 1 || j;
      // Skip to the first selector (after "plural,").
      while (j < s.length) {
        while (/\s/.test(s[j] ?? "")) j++;
        if (s[j] === "}") {
          j++;
          break;
        }
        const sel = /^[^\s{}]+/.exec(s.slice(j));
        if (!sel) break;
        j += sel[0].length;
        while (/\s/.test(s[j] ?? "")) j++;
        if (s[j] !== "{") break;
        const sub = parseIcu(s, j + 1, true);
        arg.selectors.push(sel[0]);
        arg.branches[sel[0]] = sub.args;
        j = sub.end + 1;
      }
      args.push(arg);
      i = j;
      continue;
    }
    // A simple or typed argument: read its nested content to the matching brace, then move on.
    const sub = parseIcu(s, i + whole.length, true);
    args.push({ name, type, selectors: [], branches: {} });
    i = sub.end + 1;
  }
  return { args, end: i };
}

function flatten(args: IcuArg[]): IcuArg[] {
  return args.flatMap((a) => [a, ...Object.values(a.branches).flatMap((b) => flatten(b))]);
}

const koMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, korean[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ko"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Korean message can be formatted the way the
 * screen formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant,
 * and every other argument gets a short placeholder.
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
    render(createElement(Provide, { locale: "ko", messages: koMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("the Korean part C catalogues have the same keys in the same order as English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order`, () => {
      expect(leaves(korean[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("ICU structure matches English (parsed from the brace nesting)", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same typed arguments, same select options, and every English =N branch exists in Korean`, () => {
      const problems: string[] = [];
      for (const [key, en] of leaves(english[ns])) {
        const ko = valueOf(korean[ns], key) ?? "";
        const enArgs = flatten(parseIcu(en).args);
        const koArgs = flatten(parseIcu(ko).args);
        const koByName = new Map(koArgs.map((a) => [`${a.name}:${a.type}`, a]));
        for (const a of enArgs) {
          if (a.type === "simple") continue;
          const match = koByName.get(`${a.name}:${a.type}`);
          if (!match) {
            problems.push(`${key}: argument ${a.name} (${a.type}) missing in Korean`);
            continue;
          }
          if (a.type === "select" && a.selectors.join() !== match.selectors.join()) {
            problems.push(`${key}: select ${a.name} options ${a.selectors.join()} vs ${match.selectors.join()}`);
          }
          if (a.type === "plural") {
            for (const sel of a.selectors.filter((s) => /^=\d+$/.test(s))) {
              if (!match.selectors.includes(sel)) problems.push(`${key}: ${a.name} ${sel} missing in Korean`);
            }
            if (!match.selectors.includes("other")) problems.push(`${key}: ${a.name} has no other branch in Korean`);
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }

  it("every Korean message formats with the English argument set, with no ICU error", () => {
    for (const ns of NAMESPACES) {
      const errors: string[] = [];
      const t = createTranslator({
        locale: "ko",
        messages: korean[ns] as unknown as Messages,
        onError: (e) => errors.push(e.message),
        getMessageFallback: ({ key }) => key,
      }) as unknown as (key: string, values?: Record<string, unknown>) => string;
      for (const [key] of leaves(korean[ns])) {
        const source = valueOf(english[ns], key) ?? "";
        if (source === "") continue;
        t(key, sampleValues(source));
      }
      expect(errors, ns).toEqual([]);
    }
  });
});

describe("every non-empty Korean value is Korean unless it is a code, unit, brand or format", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: each value contains Hangul, or is format-only, or uses only allow-listed Latin tokens`, () => {
      const offenders = leaves(korean[ns])
        .filter(([, value]) => value !== "")
        .filter(([, value]) => !HANGUL.test(value) && !isFormatOnly(value))
        .filter(([, value]) => {
          const tokens = value.replace(/\{[^}]*\}|<[^>]*>/g, "").match(/[A-Za-z]{2,}/g) ?? [];
          return !tokens.every((t) => LATIN_TOKENS.has(t));
        })
        .map(([key, value]) => `${key}: ${value}`);
      expect(offenders).toEqual([]);
    });
  }

  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value === "") expect(valueOf(korean[ns], key), `${ns}.${key}`).toBe("");
      }
    }
  });

  it("values identical to English are exactly the AC2 list", () => {
    const identical: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value !== "" && valueOf(korean[ns], key) === value) identical.push(`${ns}.${key}`);
      }
    }
    expect(identical.filter((k) => !AC2_IDENTICAL.has(k))).toEqual([]);
    expect([...AC2_IDENTICAL].filter((k) => !identical.includes(k))).toEqual([]);
  });
});

describe("no placeholder text left in any Korean value", () => {
  it("contains no TODO, FIXME or TBD in any value", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(korean[ns])) if (/TODO|FIXME|TBD/.test(value)) hits.push(`${ns}.${key}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("every Korean part C key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Korean text, no [i18n] warnings, no raw keys, no English render`, () => {
      const pairs = leaves(korean[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        const source = valueOf(english[ns], key) ?? "";
        const ko = valueOf(korean[ns], key) ?? "";
        expect(rendered, key).toBeTypeOf("string");
        if (source !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        // An English render is only allowed for the AC2 identical keys.
        if (source !== "" && ko === source) expect(AC2_IDENTICAL.has(`${ns}.${key}`), key).toBe(true);
      }
    });
  }
});

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));

describe("the shipment record renders its tabs in Korean", () => {
  afterEach(() => {
    setApiMode(null);
    setCurrentDemo(null);
    resetShipmentsMock();
  });

  it("tab labels are Korean, no English tab label is left, and no [i18n] warning", async () => {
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
          { locale: "ko", messages: koMessages },
          createElement(Suspense, { fallback: null }, createElement(Record, { routeKey: detail.ref }, createElement("div", null, "child"))),
        ),
      );
      expect(await screen.findByRole("navigation", { name: "선적 섹션" })).toBeTruthy();
      for (const label of ["화물", "문서", "통관"]) {
        expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      }
      const text = container.textContent ?? "";
      for (const english of ["Plan", "Cargo", "Documents", "Customs", "Tasks"]) {
        expect(text).not.toContain(english);
      }
      const i18nWarnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]") && /shipments|shipment-ops/.test(m));
      expect(i18nWarnings).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("the print gallery renders in Korean", () => {
  it("the heading is 인쇄 양식, the commercial invoice card is 상업송장, and no English gallery label is left", async () => {
    setApiMode("mock");
    const { PrintGalleryScreen } = await import("@/components/print/print-gallery-screen");
    const Gallery = PrintGalleryScreen as unknown as ComponentType;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = renderWithProviders(createElement(Provide, { locale: "ko", messages: koMessages }, createElement(Suspense, { fallback: null }, createElement(Gallery))));
      expect(await screen.findByRole("heading", { level: 1, name: "인쇄 양식" })).toBeTruthy();
      expect(screen.getAllByText("상업송장").length).toBeGreaterThan(0);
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

describe("the commercial invoice print key paths resolve in Korean", () => {
  it("merges the ko print catalogue over English and resolves the invoice key paths", () => {
    const merged = mergeMessages(PRINT_CATALOGUES.en, koPrint as unknown as Messages);
    const t = createTranslator({ locale: "ko", messages: merged, onError: () => {}, getMessageFallback: ({ key }) => key }) as unknown as (key: string) => string;
    expect(t("doc.label.shipper")).toBe("송하인");
    expect(t("doc.label.consignee")).toBe("수하인");
    expect(t("kinds.commercial-invoice")).toBe("상업송장");
    // The sample the print gallery opens for a commercial invoice exists, so the layout has data to lay out.
    expect(findSample("commercial-invoice", "ci-in-sa-0047")).toBeDefined();
  });
});
