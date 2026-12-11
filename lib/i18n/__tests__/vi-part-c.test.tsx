/**
 * #110 AC1/AC3: every key of the vi part C catalogues (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) has the same key set, order and ICU structure as English (arguments, select and plural labels, `#` per branch,
 * rich-text tags), resolves through the real provider and useT with Vietnamese text (no "[i18n]" warning, no raw key path,
 * no unfilled placeholder), and the shipment record tabs and the print gallery render in Vietnamese.
 *
 * Values may equal English only when listed in IDENTICAL_OK (codes, brands, units and shared trade words). Values with no
 * diacritics must be listed in NO_DIACRITIC_OK or use only words that another vi value already uses.
 */
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { PrintGalleryScreen } from "@/components/print/print-gallery-screen";
import { Providers } from "@/components/ui/__tests__/helpers";
import { mockShipmentsApi } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { LOADERS } from "@/lib/i18n/loaders.gen";
import type { Messages } from "@/lib/i18n/messages";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import enAi from "@/messages/en/ai.json";
import enDocuments from "@/messages/en/documents.json";
import enPortals from "@/messages/en/portals.json";
import enPrint from "@/messages/en/print.json";
import enPurser from "@/messages/en/purser.json";
import enReports from "@/messages/en/reports.json";
import enShipmentOps from "@/messages/en/shipment-ops.json";
import enShipments from "@/messages/en/shipments.json";
import viAi from "@/messages/vi/ai.json";
import viDocuments from "@/messages/vi/documents.json";
import viPortals from "@/messages/vi/portals.json";
import viPrint from "@/messages/vi/print.json";
import viPurser from "@/messages/vi/purser.json";
import viReports from "@/messages/vi/reports.json";
import viShipmentOps from "@/messages/vi/shipment-ops.json";
import viShipments from "@/messages/vi/shipments.json";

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
const PART_C: PartNs[] = ["shipments", "shipment-ops", "documents", "reports", "ai", "purser", "portals", "print"];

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

const vietnamese: Record<PartNs, Tree> = {
  shipments: viShipments,
  "shipment-ops": viShipmentOps,
  documents: viDocuments,
  reports: viReports,
  ai: viAi,
  purser: viPurser,
  portals: viPortals,
  print: viPrint,
};

/**
 * Keys whose Vietnamese value is the same as English on purpose: codes (FCL, LCL, ETD, ETA, VGM, IMO, AWB, B/L, IMDG,
 * SWIFT/BIC, TEU, FOB, CBM, CSV, PDF, XLSX, PG, RoDTEP, RoSCTL, EPCG), brands and carriers (DHL, FedEx, UPS, Aramex,
 * TNT, Blue Dart), units (kg, m³, B to GB), shared trade words (Container, Pallet, Email, WhatsApp, Incoterm, Logo,
 * Apostille), country names that Vietnamese also uses unchanged, and format strings with no words to translate.
 */
const IDENTICAL_OK = new Set<string>([
  "shipments.load.fcl",
  "shipments.load.lcl",
  "shipments.route.etd",
  "shipments.route.eta",
  "shipments.record.facts.etd",
  "shipments.record.facts.eta",
  "shipments.record.actions.next",
  "shipments.parties.incoterm",
  "shipments.parties.etd",
  "shipments.parties.eta",
  "shipments.cargo.inKg",
  "shipments.cargo.col.no",
  "shipments.milestones.editTitle",
  "shipments.trip.permitLabel.IN",
  "shipments.tracking.source.ai",
  "shipments.tracking.subs.refType.container",
  "shipments.freight.lane",
  "shipments.messages.email",
  "shipments.messages.whatsapp",
  "shipments.list.col.etd",
  "shipments.list.col.eta",
  "shipments.list.timeline.row",
  "shipments.splitMerge.field.incoterm",
  "shipment-ops.si.vgm",
  "shipment-ops.si.email",
  "shipment-ops.si.whatsapp",
  "shipment-ops.si.paperVgm",
  "shipment-ops.booking.etd",
  "shipment-ops.booking.eta",
  "shipment-ops.booking.imo",
  "shipment-ops.td.awb",
  "shipment-ops.containers.noun",
  "shipment-ops.allocate.linePackages",
  "shipment-ops.containerForm.numberPlaceholder",
  "shipment-ops.packingForm.suggestion",
  "shipment-ops.packingForm.col.container",
  "shipment-ops.packingForm.col.pallet",
  "shipment-ops.packingForm.col.m3",
  "shipment-ops.dgForm.ems",
  "shipment-ops.labels.perPallet",
  "documents.editor.fields.incoterm",
  "documents.editor.fields.swift",
  "documents.sets.screen.channels.email",
  "documents.courier.names.dhl",
  "documents.courier.names.fedex",
  "documents.courier.names.ups",
  "documents.courier.names.aramex",
  "documents.courier.names.tnt",
  "documents.courier.names.bluedart",
  "documents.list.size.B",
  "documents.list.size.KB",
  "documents.list.size.MB",
  "documents.list.size.GB",
  "documents.required.description",
  "documents.dispatch.titleExisting",
  "documents.versions.diffTitle",
  "documents.templates.copyName",
  "documents.templates.brand.logo",
  "documents.templates.sourceHint",
  "documents.origin.row.issuedOn",
  "documents.signatures.fingerprint",
  "documents.legalisation.kind.apostille",
  "reports.columns.shipment-register.etd",
  "reports.columns.shipment-register.eta",
  "reports.columns.pending-documents.etd",
  "reports.columns.export-register.fob",
  "reports.columns.margin.etd",
  "reports.columns.freight.teu",
  "reports.columns.freight.etd",
  "reports.filters.shipment-register.etd",
  "reports.filters.margin.etd",
  "reports.filters.freight.etd",
  "reports.schemes.rodtep",
  "reports.schemes.rosctl",
  "reports.licenceTypes.epcg",
  "reports.viewer.rateItem",
  "reports.export.format.xlsx",
  "reports.export.format.csv",
  "reports.export.format.pdf",
  "reports.packs.BD",
  "reports.packs.LK",
  "reports.packs.PK",
  "reports.packs.NG",
  "ai.automationNames.purser",
  "ai.desks.modeSet",
  "ai.desks.caseHeading",
  "ai.approvals.moreRisks",
  "ai.approvals.decidedByAt",
  "ai.runs.duration.ms",
  "ai.runs.duration.s",
  "ai.channels.email",
  "ai.channels.whatsapp",
  "purser.page.title",
  "purser.voice.origin.web",
  "purser.voice.origin.owner_whatsapp",
  "purser.external.ms",
  "purser.exceptions.eta",
  "purser.exceptions.etd",
  "purser.switches.group.assistant",
  "portals.portal.shipments.dates",
  "portals.portal.shipments.etd",
  "portals.portal.shipments.eta",
  "portals.people.email",
  "print.ui.paperSize.A4",
  "print.ui.paperSize.Letter",
  "print.doc.unit.kg",
  "print.doc.label.incoterm",
  "print.doc.label.etd",
  "print.doc.label.eta",
  "print.doc.col.cbm",
  "print.doc.col.container",
  "print.doc.sign.placeDate",
  "print.doc.vgm.vgm",
  "print.doc.dg.pg",
]);

/**
 * Values with no diacritics whose words no other vi value uses: codes, brands, carrier names, scheme names, country
 * names with no Vietnamese form in the catalogue, and the ASCII forms of an ISO or ICC term.
 */
const NO_DIACRITIC_OK = new Set<string>([
  "shipments.trip.permitLabel.IN",
  "shipment-ops.containerForm.numberPlaceholder",
  "documents.editor.fields.swift",
  "documents.courier.names.dhl",
  "documents.courier.names.fedex",
  "documents.courier.names.ups",
  "documents.courier.names.aramex",
  "documents.courier.names.tnt",
  "documents.courier.names.bluedart",
  "documents.list.size.GB",
  "documents.signatures.fingerprint",
  "documents.legalisation.kind.apostille",
  "reports.schemes.rosctl",
  "reports.licenceTypes.epcg",
  "reports.schedule.daysShort.7",
  "reports.packs.BD",
  "reports.packs.LK",
  "reports.packs.PK",
  "reports.packs.NG",
  "print.doc.col.cbm",
  "documents.templates.sourceHint",
]);

/**
 * Keys where Vietnamese uses "container" or "email" to render a different English term or verb (reefer, detention,
 * demurrage, depot, release order, emailed). Each is a deliberate Vietnamese phrase, not an invented English term.
 */
const REVERSE_GLOSS_OK = new Set<string>([
  "shipments.tracking.freeKind.demurrage",
  "shipments.tracking.freeKind.combined",
  "shipments.freeTime.kind.origin_detention",
  "shipments.freight.perDiem",
  "shipment-ops.booking.depot",
  "shipment-ops.containers.reeferAt",
  "shipment-ops.containers.overweight",
  "shipment-ops.containerForm.numberHint",
  "shipment-ops.containerForm.reefer",
  "shipment-ops.containerForm.reeferMismatch",
  "shipment-ops.ai.readContainer",
  "reports.schedule.listMeta",
  "reports.dashboard.inUseTitle",
]);

/**
 * Shared terms that must stay identical in both languages: a global list checked in every value, and a per-key map for
 * the few keys that carry a term of their own. Each pair is checked both ways: English has the term => Vietnamese has
 * the Vietnamese form, and Vietnamese has the form => English has the term.
 */
const SHARED_GLOBAL: [string, string][] = [
  ["Container", "Container"],
  ["Pallet", "Pallet"],
  ["Email", "Email"],
  ["Excel", "Excel"],
  ["WhatsApp", "WhatsApp"],
  ["VGM", "VGM"],
  ["kg", "kg"],
  ["PDF", "PDF"],
  ["CSV", "CSV"],
  ["ETD", "ETD"],
  ["ETA", "ETA"],
  ["FCL", "FCL"],
  ["LCL", "LCL"],
  ["IMDG", "IMDG"],
  ["IATA", "IATA"],
  ["AWB", "AWB"],
];

const SHARED_PER_KEY: Record<string, [string, string][]> = {
  "shipments.record.tabs.containers": [["Container", "Container"]],
  "documents.templates.brand.logo": [["Logo", "Logo"]],
  "reports.export.format.xlsx": [["Excel", "Excel"]],
  "shipment-ops.td.bl": [["B/L", "B/L"]],
  "documents.dispatch.titleExisting": [["AWB", "AWB"]],
  "print.doc.dg.pg": [["PG", "PG"]],
};

/** Words Vietnamese must not add where English has no such word (the reverse direction of SHARED_GLOBAL). */
const NON_ENGLISH_FORMS = new Set<string>(["Container", "Pallet", "Email", "Excel", "WhatsApp"]);

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** The ICU structure of a message: arguments, select and plural arguments with their labels, `#` per branch, tags. */
function icuSignature(elements: MessageFormatElement[], inPlural?: string): string[] {
  const out: string[] = [];
  for (const el of elements) {
    if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
    if (el.type === TYPE.argument) out.push(`arg ${el.value}`);
    else if (el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) out.push(`arg ${el.value}:${el.type}`);
    else if (el.type === TYPE.tag) {
      out.push(`tag ${el.value}`);
      out.push(...icuSignature(el.children, inPlural));
    } else if (el.type === TYPE.select) {
      const labels = Object.keys(el.options).sort();
      out.push(`select ${el.value} [${labels.join(",")}]`);
      for (const label of labels) out.push(...icuSignature(el.options[label].value, inPlural));
    } else if (el.type === TYPE.plural) {
      const labels = Object.keys(el.options)
        .sort()
        .map((label) => `${label}${containsPound(el.options[label].value) ? "#" : ""}`);
      out.push(`plural ${el.value} offset=${el.offset} [${labels.join(",")}]`);
      for (const label of Object.keys(el.options)) out.push(...icuSignature(el.options[label].value, el.value));
    }
  }
  return out;
}

/** True when a `#` belongs to this branch: it is not inside a nested plural, which has its own argument. */
function containsPound(elements: MessageFormatElement[]): boolean {
  return elements.some((el) => {
    if (el.type === TYPE.pound) return true;
    if (el.type === TYPE.tag) return containsPound(el.children);
    if (el.type === TYPE.select) return Object.values(el.options).some((o) => containsPound(o.value));
    return false;
  });
}

/** Literal text a reader sees: arguments, labels and tags removed. */
function literalText(elements: MessageFormatElement[]): string {
  return elements
    .map((el) => {
      if (el.type === TYPE.literal) return el.value;
      if (el.type === TYPE.tag) return literalText(el.children);
      if (el.type === TYPE.select || el.type === TYPE.plural) {
        return Object.values(el.options)
          .map((o) => literalText(o.value))
          .join(" ");
      }
      return " ";
    })
    .join("");
}

function parseMessage(value: string): MessageFormatElement[] {
  return parse(value, { ignoreTag: false });
}

/** Latin words in a value that are not part of the vi diacritic check. */
function wordsOf(text: string): string[] {
  return text.match(/[\p{L}]+/gu)?.map((w) => w.toLowerCase()) ?? [];
}

/** Sample values for the ICU arguments of an English message, so each Vietnamese message formats as the screen does. */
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

const viMessages = Object.fromEntries(PART_C.map((ns) => [ns, vietnamese[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "vi"; messages: Messages; children?: ReactNode }>;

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
    render(createElement(Provide, { locale: "vi", messages: viMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** Whole-word, case-insensitive match that treats letters and digits as word characters; `plural` also takes "s"/"es". */
function hasTerm(text: string, term: string, plural = false) {
  const suffix = plural ? "(?:e?s)?" : "";
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(term)}${suffix}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

/** Message text with arguments removed, so a placeholder name such as {containers} is not read as a word. */
function visibleText(value: string): string {
  return value.replace(/\{[^{}]*\}/g, " ");
}

afterEach(() => cleanup());

const flat = Object.fromEntries(PART_C.map((ns) => [ns, leaves(vietnamese[ns])]));
const enFlat = Object.fromEntries(PART_C.map((ns) => [ns, new Map(leaves(english[ns]))]));

describe("AC2 parity: the vi part C catalogues match English", () => {
  it("LOADERS.vi contains every part C namespace", () => {
    const loaded = Object.keys(LOADERS.vi);
    for (const ns of PART_C) expect(loaded, ns).toContain(ns);
  });

  for (const ns of PART_C) {
    it(`${ns}: same keys in the same order`, () => {
      const en = leaves(english[ns]).map(([k]) => k);
      const vi = flat[ns].map(([k]) => k);
      expect(vi).toEqual(en);
    });

    it(`${ns}: same ICU arguments, select and plural labels, # per branch and tags per key`, () => {
      for (const [key, value] of flat[ns]) {
        const source = enFlat[ns].get(key) ?? "";
        expect(() => parseMessage(value), key).not.toThrow();
        expect(icuSignature(parseMessage(value)), key).toEqual(icuSignature(parseMessage(source)));
      }
    });
  }
});

describe("AC2 identical values and differences", () => {
  it("IDENTICAL_OK lists exactly the keys whose value equals English", () => {
    const same: string[] = [];
    for (const ns of PART_C) {
      for (const [key, value] of flat[ns]) {
        if (enFlat[ns].get(key) === value) same.push(`${ns}.${key}`);
      }
    }
    expect(same.filter((k) => !IDENTICAL_OK.has(k))).toEqual([]);
    const allKeys = new Set(PART_C.flatMap((ns) => flat[ns].map(([k]) => `${ns}.${k}`)));
    expect([...IDENTICAL_OK].filter((k) => !allKeys.has(k) || !same.includes(k))).toEqual([]);
  });
});

describe("AC2 shared words", () => {
  it("English shared terms (and plurals) keep their Vietnamese form, globally and per key", () => {
    const problems: string[] = [];
    for (const ns of PART_C) {
      for (const [key, value] of flat[ns]) {
        const en = visibleText(enFlat[ns].get(key) ?? "");
        const vi = visibleText(value);
        const full = `${ns}.${key}`;
        for (const [enTerm, viTerm] of [...SHARED_GLOBAL, ...(SHARED_PER_KEY[full] ?? [])]) {
          if (hasTerm(en, enTerm, true) && !hasTerm(vi, viTerm)) problems.push(`${full}: missing ${viTerm} (en has ${enTerm})`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("Vietnamese adds a shared form only where English has the term, unless the key is a listed gloss", () => {
    const problems: string[] = [];
    for (const ns of PART_C) {
      for (const [key, value] of flat[ns]) {
        const full = `${ns}.${key}`;
        const en = visibleText(enFlat[ns].get(key) ?? "");
        const vi = visibleText(value);
        for (const form of NON_ENGLISH_FORMS) {
          if (hasTerm(vi, form) && !hasTerm(en, form, true) && !REVERSE_GLOSS_OK.has(full)) problems.push(`${full}: ${form}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("AC2 diacritics", () => {
  it("a value without diacritics is in NO_DIACRITIC_OK or uses only words other vi values use", () => {
    const problems: string[] = [];
    const wordsByKey = new Map<string, string[]>();
    for (const ns of PART_C) {
      for (const [key, value] of flat[ns]) {
        wordsByKey.set(`${ns}.${key}`, wordsOf(literalText(parseMessage(value))));
      }
    }
    for (const ns of PART_C) {
      for (const [key, value] of flat[ns]) {
        const full = `${ns}.${key}`;
        if (/^[\x00-\x7F]*$/.test(value) === false) continue;
        if (!literalText(parseMessage(value)).trim() || NO_DIACRITIC_OK.has(full)) continue;
        const elsewhere = new Set<string>();
        for (const [other, words] of wordsByKey) {
          if (other !== full) words.forEach((w) => elsewhere.add(w));
        }
        const own = wordsByKey.get(full) ?? [];
        if (!own.every((w) => elsewhere.has(w))) problems.push(`${full}: ${value}`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("AC2 no unfinished markers", () => {
  it("no value contains TODO, FIXME or TBD", () => {
    const hits = PART_C.flatMap((ns) => flat[ns].filter(([, v]) => /TODO|FIXME|TBD/.test(v)).map(([k]) => `${ns}.${k}`));
    expect(hits).toEqual([]);
  });
});

describe("AC1 every vi part C key resolves through useT", () => {
  for (const ns of PART_C) {
    it(`${ns}: every leaf key resolves to its Vietnamese text, no [i18n] warnings, no raw keys`, () => {
      const pairs = flat[ns];
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        if (enFlat[ns].get(key) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

function renderWithClient(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("AC3 the shipment record tabs render in Vietnamese", () => {
  it("renders the record with vi messages, no [i18n] warnings and no English labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const detail = await mockShipmentsApi.get(shipmentId(2));
      const { container } = render(
        <Providers>
          <Provide locale="vi" messages={viMessages}>
            <ShipmentRecord routeKey={detail.ref}>
              <div />
            </ShipmentRecord>
          </Provide>
        </Providers>,
      );
      expect((await screen.findAllByText("Đổi trạng thái")).length).toBeGreaterThan(0);
      const tabs = screen.getByRole("navigation", { name: "Các phần của lô hàng" });
      for (const label of ["Kế hoạch", "Bên liên quan", "Hàng hóa", "Chứng từ", "Công việc", "Tin nhắn", "Thu ngoại tệ"]) {
        expect(tabs.textContent, label).toContain(label);
      }
      const text = container.textContent ?? "";
      for (const english of ["Change status", "Sales order", "Parties", "Buyer", "Tasks", "Messages", "Realisation", "Shipment sections"]) {
        expect(text, english).not.toContain(english);
      }
      expect(text).not.toMatch(/\b(record|kinds|print|ui|shipments)\.[a-zA-Z]+\.[a-zA-Z]+/);
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("AC3 the print gallery renders in Vietnamese", () => {
  it("renders the gallery title, search and kind names from the vi print catalogue", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = renderWithClient(
        <Provide locale="vi" messages={viMessages}>
          <PrintGalleryScreen />
        </Provide>,
      );
      expect(screen.getByRole("heading", { name: "Bố cục in" })).toBeInTheDocument();
      expect(screen.getByPlaceholderText("Tìm bố cục hoặc mã PRN")).toBeInTheDocument();
      expect(container.textContent).toContain("Hóa đơn thương mại");
      expect(container.textContent).toContain("Hóa đơn proforma (PI)");
      const text = container.textContent ?? "";
      for (const english of ["Print layouts", "Commercial invoice", "Search layouts", "Proforma invoice"]) {
        expect(text, english).not.toContain(english);
      }
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});
