/**
 * #85 AC1/AC3: every key of the ja part C catalogues (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) has the same key set and ICU arguments as English, resolves through the real provider and useT with Japanese
 * text (no "[i18n]" warning, no raw key path, no empty string, no unfilled placeholder), and the shipment record header
 * and the commercial invoice render in Japanese. Values with no Japanese script are allow-listed only when they are
 * codes, brands, units or format strings (docs/i18n/TRANSLATION_GUIDE.md §3).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { PrintDocument } from "@/components/print/print-document";
import { findSample } from "@/lib/print/samples";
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
import jaAi from "@/messages/ja/ai.json";
import jaDocuments from "@/messages/ja/documents.json";
import jaPortals from "@/messages/ja/portals.json";
import jaPrint from "@/messages/ja/print.json";
import jaPurser from "@/messages/ja/purser.json";
import jaReports from "@/messages/ja/reports.json";
import jaShipmentOps from "@/messages/ja/shipment-ops.json";
import jaShipments from "@/messages/ja/shipments.json";

vi.mock("@/lib/permissions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/permissions")>()),
  usePermission: () => true,
}));

// The print layout reads its labels from the zh slot for lang="zh"; the ja catalogue is mounted there so the
// commercial invoice renders in Japanese (DOC_LANGS in lib/print/i18n.ts does not list ja yet).
vi.mock("@/messages/zh-Hans/print.json", async () => await import("@/messages/ja/print.json"));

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

const japanese: Record<PartNs, Tree> = {
  shipments: jaShipments,
  "shipment-ops": jaShipmentOps,
  documents: jaDocuments,
  reports: jaReports,
  ai: jaAi,
  purser: jaPurser,
  portals: jaPortals,
  print: jaPrint,
};

/**
 * Keys whose Japanese value is intentionally Latin-only reviewed in #85: codes (VGM, HS, IMO, B/L, AWB, FCL, LCL, ETD,
 * ETA, SWIFT/BIC, CBM, FOB, TEU, CSV, PDF, XLSX), brands and carrier names, units (kg, m³, B to GB), paper sizes and
 * pure placeholders or format strings. Every other rendered value must contain Japanese script.
 */
const ALLOWED_NON_JA = new Set<string>([
  "shipments.load.fcl",
  "shipments.load.lcl",
  "shipments.route.etd",
  "shipments.route.eta",
  "shipments.record.facts.etd",
  "shipments.record.facts.eta",
  "shipments.record.actions.next",
  "shipments.parties.etd",
  "shipments.parties.eta",
  "shipments.cargo.inKg",
  "shipments.cargo.col.no",
  "shipments.milestones.editTitle",
  "shipments.tracking.source.ai",
  "shipments.tracking.position",
  "shipments.freight.lane",
  "shipments.messages.whatsapp",
  "shipments.list.col.etd",
  "shipments.list.col.eta",
  "shipments.list.timeline.row",
  "shipment-ops.si.vgm",
  "shipment-ops.si.whatsapp",
  "shipment-ops.si.hs",
  "shipment-ops.si.paperVgm",
  "shipment-ops.booking.etd",
  "shipment-ops.booking.eta",
  "shipment-ops.booking.imo",
  "shipment-ops.td.bl",
  "shipment-ops.td.awb",
  "shipment-ops.allocate.linePackages",
  "shipment-ops.containerForm.numberPlaceholder",
  "shipment-ops.packingForm.suggestion",
  "shipment-ops.packingForm.col.m3",
  "shipment-ops.dgForm.ems",
  "documents.editor.fields.swift",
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
  "documents.thresholds.range",
  "documents.templates.copyName",
  "documents.templates.sourceHint",
  "documents.origin.row.issuedOn",
  "documents.signatures.fingerprint",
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
  "reports.chart.of",
  "reports.packs.EU",
  "ai.automationNames.purser",
  "ai.desks.modeSet",
  "ai.desks.caseHeading",
  "ai.approvals.decidedByAt",
  "ai.channels.whatsapp",
  "purser.page.title",
  "purser.composer.counter",
  "purser.voice.origin.web",
  "purser.voice.origin.owner_whatsapp",
  "purser.exceptions.eta",
  "purser.exceptions.etd",
  "purser.switches.group.assistant",
  "portals.portal.shipments.dates",
  "portals.portal.shipments.etd",
  "portals.portal.shipments.eta",
  "portals.common.poweredBy",
  "print.ui.paperSize.A4",
  "print.ui.paperSize.Letter",
  "print.doc.unit.kg",
  "print.doc.label.etd",
  "print.doc.label.eta",
  "print.doc.col.cbm",
  "print.doc.sign.placeDate",
  "print.doc.vgm.vgm",
]);

const NAMESPACES = Object.keys(english) as PartNs[];
const JA_SCRIPT = /[぀-ヿ一-鿿]/;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/**
 * ICU argument names a message uses at its top level. Text inside plural, select and tag bodies is skipped, so a case
 * label such as `one {Filters}` is not an argument.
 */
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
 * A small ICU MessageFormat reader for the parts this test checks. It walks the message once and returns the labels
 * of every plural and select block (`=0`, `one`, `other`, `email` ...), whether the message uses `#`, and the literal
 * text that is shown to the reader (arguments, case labels and tags removed).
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

/** Words allowed in one key only. */
const KEYED_LATIN_WORDS: Record<string, string[]> = {
  // India-only document name kept, TRANSLATION_GUIDE §7
  "documents.errors.shipping_bill_required": ["Shipping"],
  // the file extensions of the accepted Word and Excel files, shown as written
  "documents.fromSample.dropHint": ["docx", "xlsx"],
  "documents.fromSample.errors.sample_format_unsupported": ["docx", "xlsx"],
};

/** Latin words of 4 letters or more that a Japanese value may show: codes, brands, keyboard keys and expansions. */
const ALLOWED_LATIN_WORDS = new Set<string>([
  "Purser",
  "EximFlow",
  "WhatsApp",
  "IMDG",
  "IATA",
  "SOLAS",
  "ISPM",
  "EDPMS",
  "SWIFT",
  "IGST",
  "COFINS",
  "ICMS",
  "RoDTEP",
  "RoSCTL",
  "EPCG",
  "ABCU",
  "Excel",
  "Word",
  "JPEG",
  "TIFF",
  "WebM",
  "https",
  "Express",
  "FedEx",
  "Aramex",
  "Blue",
  "Dart",
  "Rheinwerk",
  "Powered",
  "Letter",
  "Bill",
  "Undertaking",
  "Remission",
  "Duties",
  "Taxes",
  "Exported",
  "Products",
  "Advance",
  "Authorisation",
  "zero",
  "rated",
  "standard",
  "bank",
  "Enter",
  "Shift",
  "Delete"
]);

const jaMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, japanese[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ja"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Japanese message can be formatted the way the screen
 * formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant, and every
 * other argument gets a short placeholder.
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
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) {
    values[m[1]] = (chunks: unknown) => chunks;
  }
  return values;
}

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
    render(createElement(Provide, { locale: "ja", messages: jaMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC2 parity: the ja part C catalogues match English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same keys in the same order, same ICU arguments, selectors, case keys and # use per key`, () => {
      const en = leaves(english[ns]);
      const ja = leaves(japanese[ns]);
      expect(ja.map(([k]) => k)).toEqual(en.map(([k]) => k));
      const enMap = new Map(en);
      for (const [key, value] of ja) {
        const source = enMap.get(key) ?? "";
        expect(icuArgs(value), key).toEqual(icuArgs(source));
        const jaParsed = icuParse(value);
        const enParsed = icuParse(source);
        expect(jaParsed.labels, `${key} selectors and case keys`).toEqual(enParsed.labels);
        expect(jaParsed.hash, `${key} # use`).toBe(enParsed.hash);
        if (source.includes("<")) {
          expect(value.match(/<\/?[A-Za-z_][\w-]*>/g)?.sort(), key).toEqual(source.match(/<\/?[A-Za-z_][\w-]*>/g)?.sort());
        }
      }
    });
  }
});

describe("AC2 no unfinished markers", () => {
  it("no value contains TODO, FIXME or TBD", () => {
    const hits = NAMESPACES.flatMap((ns) => leaves(japanese[ns]).filter(([, v]) => /TODO|FIXME|TBD/.test(v)).map(([k]) => `${ns}.${k}`));
    expect(hits).toEqual([]);
  });
});

describe("AC2 Latin words", () => {
  it("every Latin word of 4 or more letters in a rendered ja value is a listed code, brand or key name", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(japanese[ns])) {
        for (const word of icuParse(value).literal.match(/[A-Za-z]{4,}/g) ?? []) {
          if (!ALLOWED_LATIN_WORDS.has(word) && !KEYED_LATIN_WORDS[`${ns}.${key}`]?.includes(word)) hits.push(`${ns}.${key}: ${word}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("AC1 every ja part C key renders Japanese through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Japanese text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(japanese[ns]);
      const enPairs = new Map(leaves(english[ns]));
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        if (enPairs.get(key) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        if (enPairs.get(key) !== "" && !ALLOWED_NON_JA.has(`${ns}.${key}`)) expect(rendered, key).toMatch(JA_SCRIPT);
      }
    });
  }
});

describe("AC2 script allow-list", () => {
  it("every Latin-only value is allow-listed, and every allow-listed key is Latin-only in ja", () => {
    const latinOnly: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(japanese[ns])) {
        if (enMap.get(key) && !JA_SCRIPT.test(value)) latinOnly.push(`${ns}.${key}`);
      }
    }
    expect(latinOnly.filter((k) => !ALLOWED_NON_JA.has(k))).toEqual([]);
    const allKeys = new Set(NAMESPACES.flatMap((ns) => leaves(japanese[ns]).map(([k]) => `${ns}.${k}`)));
    expect([...ALLOWED_NON_JA].filter((k) => !allKeys.has(k) || !latinOnly.includes(k))).toEqual([]);
  });
});

describe("AC3 the shipment record header renders Japanese", () => {
  it("renders the header with ja messages, no [i18n] warnings and no raw keys", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const detail = await mockShipmentsApi.get(shipmentId(2));
      const { container } = render(
        <Providers>
          <Provide locale="ja" messages={jaMessages}>
            <ShipmentRecord routeKey={detail.ref}>
              <div />
            </ShipmentRecord>
          </Provide>
        </Providers>,
      );
      expect((await screen.findAllByText("ステータスを変更")).length).toBeGreaterThan(0);
      expect(container.textContent).toMatch(JA_SCRIPT);
      expect(container.textContent).not.toContain("Change status");
      for (const label of ["買主", "取引先", "貨物", "タスク", "メッセージ"]) expect(container.textContent, label).toContain(label);
      for (const english of ["Change status", "Sales order", "Parties", "Buyer", "Tasks", "Messages", "Share", "Status"]) {
        expect(container.textContent, english).not.toContain(english);
      }
      expect(container.textContent).not.toMatch(/\b(record|kinds|print|ui|shipments)\.[a-zA-Z]+\.[a-zA-Z]+/);
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("AC3 the commercial invoice renders in Japanese", () => {
  it("renders ci-in-sa-0047 with the ja print catalogue in the zh slot and no English labels", () => {
    const sample = findSample("commercial-invoice", "ci-in-sa-0047");
    if (!sample) throw new Error("sample ci-in-sa-0047 is missing");
    const { container } = render(<PrintDocument data={sample.data} lang="zh" paper="A4" id="ci-in-sa-0047" />);
    expect(container.querySelector("h1")).toHaveTextContent("コマーシャルインボイス");
    const text = container.textContent ?? "";
    expect(text).toMatch(JA_SCRIPT);
    for (const english of ["Commercial invoice", "Shipper", "Consignee", "Notify party", "Bill of lading", "Marks and numbers"]) {
      expect(text, english).not.toContain(english);
    }
  });
});
