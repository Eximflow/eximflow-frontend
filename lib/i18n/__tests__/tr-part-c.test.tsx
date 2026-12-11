/**
 * #124 (Turkish part C): the eight Turkish namespaces (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) have the same keys in the same order as English, their ICU structure matches English (typed arguments,
 * plural =N branches, select options), no value carries a TODO/FIXME/TBD placeholder, the AI namespace never says
 * "ajan" or "temsilci" (Rule 1: the assistant is "YZ"), every value identical to English is one of the listed shared
 * keys with a reason, every key resolves through the real provider with no "[i18n]" warning, the shipment record
 * renders its tabs in Turkish, the print gallery renders in Turkish, the print labels resolve once the tr print
 * catalogue is merged over English, and LOADERS.tr contains every part-C namespace.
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
import trAi from "@/messages/tr/ai.json";
import trDocuments from "@/messages/tr/documents.json";
import trPortals from "@/messages/tr/portals.json";
import trPrint from "@/messages/tr/print.json";
import trPurser from "@/messages/tr/purser.json";
import trReports from "@/messages/tr/reports.json";
import trShipmentOps from "@/messages/tr/shipment-ops.json";
import trShipments from "@/messages/tr/shipments.json";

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

const turkish: Record<PartCNs, Tree> = {
  shipments: trShipments,
  "shipment-ops": trShipmentOps,
  documents: trDocuments,
  reports: trReports,
  ai: trAi,
  purser: trPurser,
  portals: trPortals,
  print: trPrint,
};

const NAMESPACES = Object.keys(english) as PartCNs[];

/**
 * Values identical to English are allowed only when they are a trade code, a unit, a brand, a file format, a proper
 * noun, a placeholder, or a word the Turkish trade uses unchanged. Each key is listed once, under its reason. The
 * test checks this list both ways against the real catalogues.
 */
const SHARED_KEYS: Record<string, string[]> = {
  "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)": [
    "shipments.load.fcl", "shipments.load.lcl", "shipments.route.etd", "shipments.route.eta", "shipments.record.facts.etd",
    "shipments.record.facts.eta", "shipments.parties.etd", "shipments.parties.eta", "shipments.list.col.etd",
    "shipments.list.col.eta", "shipments.cargo.col.no", "shipment-ops.booking.etd", "shipment-ops.booking.eta",
    "shipment-ops.booking.imo", "shipment-ops.td.bl", "shipment-ops.td.awb", "shipment-ops.si.vgm", "shipment-ops.si.hs",
    "shipment-ops.si.paperVgm", "shipment-ops.dgForm.ems", "documents.origin.row.ref", "documents.origin.row.number",
    "documents.editor.fields.swift", "reports.columns.shipment-register.etd", "reports.columns.shipment-register.eta",
    "reports.columns.pending-documents.etd", "reports.columns.export-register.fob", "reports.columns.margin.etd",
    "reports.columns.freight.teu", "reports.columns.freight.etd", "reports.filters.shipment-register.etd",
    "reports.filters.margin.etd", "reports.filters.freight.etd", "portals.portal.shipments.etd",
    "portals.portal.shipments.eta", "purser.exceptions.etd", "purser.exceptions.eta",
    "print.doc.label.number", "print.doc.label.etd", "print.doc.label.eta", "print.doc.col.cbm", "print.doc.vgm.vgm",
    "print.doc.dg.un", "print.doc.dg.pg",
  ],
  "code or scheme name (RoDTEP, RoSCTL, EPCG, E-way bill, SHA-256 fingerprint)": [
    "reports.schemes.rodtep", "reports.schemes.rosctl", "reports.licenceTypes.epcg", "shipments.trip.permitLabel.IN",
    "documents.signatures.fingerprint",
  ],
  "unit, number format or currency-style value": [
    "shipments.cargo.inKg", "shipment-ops.packingForm.netKg", "shipment-ops.packingForm.col.netKg", "shipment-ops.packingForm.col.m3",
    "shipment-ops.containers.reeferAt", "documents.list.size.B", "documents.list.size.KB", "documents.list.size.MB",
    "documents.list.size.GB", "reports.viewer.rateItem", "ai.runs.duration.ms", "purser.external.ms", "ai.approvals.moreRisks",
    "print.ui.paperSize.A4", "print.ui.paperSize.Letter", "print.doc.unit.kg", "print.doc.col.netKg",
    "print.doc.sign.placeDate",
  ],
  "file format": ["reports.export.format.xlsx", "reports.export.format.csv", "reports.export.format.pdf"],
  "placeholder or template syntax (no words to translate)": [
    "shipments.record.actions.next", "shipments.milestones.editTitle", "shipments.freight.lane",
    "shipment-ops.allocate.linePackages", "shipment-ops.packingForm.suggestion", "documents.required.description",
    "documents.dispatch.titleExisting", "documents.versions.diffTitle", "documents.templates.copyName",
    "documents.templates.sourceHint", "documents.origin.row.issuedOn", "ai.desks.modeSet", "ai.desks.caseHeading",
    "ai.approvals.decidedByAt", "portals.portal.shipments.dates", "shipment-ops.containerForm.numberPlaceholder",
    "shipments.list.timeline.row",
  ],
  "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)": [
    "shipments.messages.whatsapp", "shipment-ops.si.whatsapp", "ai.channels.whatsapp", "purser.voice.origin.owner_whatsapp",
    "ai.automationNames.purser", "purser.page.title", "purser.switches.group.assistant", "documents.courier.names.dhl",
    "documents.courier.names.fedex", "documents.courier.names.ups", "documents.courier.names.aramex",
    "documents.courier.names.tnt", "documents.courier.names.bluedart",
  ],
  "proper noun (country)": ["reports.packs.LK", "reports.packs.PK"],
  "Turkish word spelled the same (glossary keeps it)": [
    "shipments.record.tabs.plan", "ai.desks.plan", "shipments.milestones.milestone", "portals.portal.milestone.which",
    "shipments.freight.transit", "ai.approvals.quotes.transit", "shipments.money.kind.proforma", "shipments.tasks.priority.normal",
    "shipments.list.filter.risk", "shipments.list.group.risk", "shipments.list.col.risk", "shipments.cargo.totals.net",
    "shipment-ops.packingList.net", "print.doc.labels.net", "shipments.splitMerge.field.incoterm",
    "shipments.parties.incoterm", "documents.editor.fields.incoterm", "print.doc.label.incoterm", "documents.origin.fields.form",
    "documents.templates.brand.logo", "shipment-ops.containerForm.reefer", "ai.runs.model", "ai.channels.portal",
    "purser.voice.origin.web",
  ],
};

const SHARED_KEY_SET = new Set(Object.values(SHARED_KEYS).flat());

/**
 * Latin tokens (two letters or more) that a shared value may contain. Anything else in an identical value fails the
 * check. Placeholders and HTML-like tags are removed before the tokens are read.
 */
const SHARED_TOKENS = new Set([
  "ETD", "ETA", "FCL", "LCL", "VGM", "HS", "IMO", "BL", "AWB", "EmS", "CBM", "FOB", "TEU", "UN", "PG", "SWIFT", "BIC",
  "SHA", "ABCU", "No", "Ref", "kg", "ms", "Net", "Form", "Logo", "Reefer", "Milestone", "Transit", "Normal", "Proforma",
  "Risk", "Model", "Portal", "Web", "Plan", "Incoterm", "Letter", "A4", "PDF", "CSV", "Excel", "XLSX", "WhatsApp", "Purser",
  "RoDTEP", "RoSCTL", "EPCG", "DHL", "Express", "FedEx", "UPS", "Aramex", "TNT", "Blue", "Dart", "Sri", "Lanka",
  "Pakistan", "way", "bill", "KB", "MB", "GB", "no",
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

const trMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, turkish[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "tr"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Turkish message can be formatted the way the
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
    render(createElement(Provide, { locale: "tr", messages: trMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("the Turkish part C catalogues have the same keys in the same order as English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order`, () => {
      expect(leaves(turkish[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("ICU structure matches English (parsed from the brace nesting)", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same typed arguments, same select options, and every English =N branch exists in Turkish`, () => {
      const problems: string[] = [];
      for (const [key, en] of leaves(english[ns])) {
        const tr = valueOf(turkish[ns], key) ?? "";
        const enArgs = flatten(parseIcu(en).args);
        const trArgs = flatten(parseIcu(tr).args);
        const trByName = new Map(trArgs.map((a) => [`${a.name}:${a.type}`, a]));
        for (const a of enArgs) {
          if (a.type === "simple") continue;
          const match = trByName.get(`${a.name}:${a.type}`);
          if (!match) {
            problems.push(`${key}: argument ${a.name} (${a.type}) missing in Turkish`);
            continue;
          }
          if (a.type === "select" && a.selectors.join() !== match.selectors.join()) {
            problems.push(`${key}: select ${a.name} options ${a.selectors.join()} vs ${match.selectors.join()}`);
          }
          if (a.type === "plural") {
            for (const sel of a.selectors.filter((s) => /^=\d+$/.test(s))) {
              if (!match.selectors.includes(sel)) problems.push(`${key}: ${a.name} ${sel} missing in Turkish`);
            }
            if (!match.selectors.includes("other")) problems.push(`${key}: ${a.name} has no other branch in Turkish`);
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }

  it("every Turkish message formats with the English argument set, with no ICU error", () => {
    for (const ns of NAMESPACES) {
      const errors: string[] = [];
      const t = createTranslator({
        locale: "tr",
        messages: turkish[ns] as unknown as Messages,
        onError: (e) => errors.push(e.message),
        getMessageFallback: ({ key }) => key,
      }) as unknown as (key: string, values?: Record<string, unknown>) => string;
      for (const [key] of leaves(turkish[ns])) {
        const source = valueOf(english[ns], key) ?? "";
        if (source === "") continue;
        t(key, sampleValues(source));
      }
      expect(errors, ns).toEqual([]);
    }
  });
});

describe("the Turkish values are Turkish, with shared values limited to the listed keys", () => {
  it("every shared key has a reason and is listed once", () => {
    const all = Object.values(SHARED_KEYS).flat();
    expect(all.length).toBe(new Set(all).size);
    for (const [reason, keys] of Object.entries(SHARED_KEYS)) {
      expect(reason.length, reason).toBeGreaterThan(0);
      expect(keys.length, reason).toBeGreaterThan(0);
    }
  });

  it("values identical to English are exactly the listed shared keys, both ways", () => {
    const identical: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value !== "" && valueOf(turkish[ns], key) === value) identical.push(`${ns}.${key}`);
      }
    }
    expect(identical.filter((k) => !SHARED_KEY_SET.has(k))).toEqual([]);
    expect([...SHARED_KEY_SET].filter((k) => !identical.includes(k))).toEqual([]);
  });

  it("every shared value uses only the shared Latin tokens, or is format-only", () => {
    const offenders: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(turkish[ns])) {
        if (!SHARED_KEY_SET.has(`${ns}.${key}`)) continue;
        if (isFormatOnly(value)) continue;
        const tokens = value.replace(/\{[^}]*\}|<[^>]*>/g, "").match(/[A-Za-z]{2,}/g) ?? [];
        if (!tokens.every((t) => SHARED_TOKENS.has(t))) offenders.push(`${ns}.${key}: ${value}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value === "") expect(valueOf(turkish[ns], key), `${ns}.${key}`).toBe("");
      }
    }
  });
});

describe("no placeholder text left in any Turkish value", () => {
  it("contains no TODO, FIXME or TBD in any value", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(turkish[ns])) if (/TODO|FIXME|TBD/.test(value)) hits.push(`${ns}.${key}`);
    }
    expect(hits).toEqual([]);
  });

  it("the AI namespace never says ajan or temsilci (the assistant is YZ)", () => {
    const hits = leaves(turkish.ai).filter(([, value]) => /ajan|temsilci|agent/i.test(value)).map(([k]) => k);
    expect(hits).toEqual([]);
  });
});

describe("every Turkish part C key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Turkish text, no [i18n] warnings, no raw keys, no English render`, () => {
      const pairs = leaves(turkish[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        const source = valueOf(english[ns], key) ?? "";
        const tr = valueOf(turkish[ns], key) ?? "";
        expect(rendered, key).toBeTypeOf("string");
        if (source !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        // An English render is only allowed for the listed shared keys.
        if (source !== "" && tr === source) expect(SHARED_KEY_SET.has(`${ns}.${key}`), key).toBe(true);
      }
    });
  }
});

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));

describe("the shipment record renders its tabs in Turkish", () => {
  afterEach(() => {
    setApiMode(null);
    setCurrentDemo(null);
    resetShipmentsMock();
  });

  it("tab labels are Turkish, no English tab label is left, and no [i18n] warning", async () => {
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
          { locale: "tr", messages: trMessages },
          createElement(Suspense, { fallback: null }, createElement(Record, { routeKey: detail.ref }, createElement("div", null, "child"))),
        ),
      );
      expect(await screen.findByRole("navigation", { name: "Sevkiyat bölümleri" })).toBeTruthy();
      for (const label of ["Yük", "Belgeler", "Gümrük"]) {
        expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      }
      const text = container.textContent ?? "";
      for (const english of ["Cargo", "Documents", "Customs", "Tasks"]) {
        expect(text).not.toContain(english);
      }
      const i18nWarnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]") && /shipments|shipment-ops/.test(m));
      expect(i18nWarnings).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("the print gallery renders in Turkish", () => {
  it("the heading is Yazdırma düzenleri, the commercial invoice card is Ticari fatura, and no English gallery label is left", async () => {
    setApiMode("mock");
    const { PrintGalleryScreen } = await import("@/components/print/print-gallery-screen");
    const Gallery = PrintGalleryScreen as unknown as ComponentType;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = renderWithProviders(createElement(Provide, { locale: "tr", messages: trMessages }, createElement(Suspense, { fallback: null }, createElement(Gallery))));
      expect(await screen.findByRole("heading", { level: 1, name: "Yazdırma düzenleri" })).toBeTruthy();
      expect(screen.getByPlaceholderText("Düzenlerde ya da PRN kimliklerinde ara")).toBeTruthy();
      expect(screen.getAllByText("Ticari fatura").length).toBeGreaterThan(0);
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

describe("the commercial invoice print labels resolve in Turkish", () => {
  it("merges the tr print catalogue over English and resolves the invoice key paths", () => {
    const merged = mergeMessages(PRINT_CATALOGUES.en, trPrint as unknown as Messages);
    const t = createTranslator({ locale: "tr", messages: merged, onError: () => {}, getMessageFallback: ({ key }) => key }) as unknown as (key: string) => string;
    expect(t("doc.label.shipper")).toBe("Gönderici");
    expect(t("doc.label.consignee")).toBe("Alıcı");
    expect(t("kinds.commercial-invoice")).toBe("Ticari fatura");
    // The sample the print gallery opens for a commercial invoice exists, so the layout has data to lay out.
    expect(findSample("commercial-invoice", "ci-in-sa-0047")).toBeDefined();
  });
});

describe("LOADERS.tr registers every part C namespace", () => {
  it("contains each of the eight namespaces", () => {
    const registered = Object.keys(LOADERS.tr ?? {});
    for (const ns of NAMESPACES) expect(registered).toContain(ns);
  });
});
