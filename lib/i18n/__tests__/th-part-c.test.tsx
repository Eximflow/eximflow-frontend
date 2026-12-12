/**
 * #103 (Thai part C): the Thai catalogues for shipments, shipment-ops, documents, reports, ai, purser, portals and print.
 *
 * (a) exact key parity and key order with English; (b) ICU structure (arguments, select and plural branches, `#`,
 * tags) equal to English, parsed with @formatjs/icu-messageformat-parser; (c) the only values equal to English are the
 * listed IDENTICAL_OK keys, each with a reason; (d) no unexplained Latin words in literal Thai text, using a global
 * allow-list, per-key reasons and a gloss exemption for parentheses of up to three words; (e) no TODO, FIXME or TBD
 * in any value; (f) every key resolves through the real I18nProvider and useT with Thai text and no "[i18n]" warning;
 * (g) a shipment record tab set and the print layout gallery render in Thai; (h) LOADERS.th lists every part-C namespace.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { PrintGalleryScreen } from "@/components/print/print-gallery-screen";
import { mockShipmentsApi } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { LOADERS } from "@/lib/i18n/loaders.gen";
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
import thAi from "@/messages/th/ai.json";
import thDocuments from "@/messages/th/documents.json";
import thPortals from "@/messages/th/portals.json";
import thPrint from "@/messages/th/print.json";
import thPurser from "@/messages/th/purser.json";
import thReports from "@/messages/th/reports.json";
import thShipmentOps from "@/messages/th/shipment-ops.json";
import thShipments from "@/messages/th/shipments.json";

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
const NAMESPACES = ["shipments", "shipment-ops", "documents", "reports", "ai", "purser", "portals", "print"] as const;
type PartNs = (typeof NAMESPACES)[number];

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

const thai: Record<PartNs, Tree> = {
  shipments: thShipments,
  "shipment-ops": thShipmentOps,
  documents: thDocuments,
  reports: thReports,
  ai: thAi,
  purser: thPurser,
  portals: thPortals,
  print: thPrint,
};

/** Latin codes, keyboard keys and file-format or unit names that Thai trade text keeps everywhere. */
const GLOBAL_LATIN = new Set<string>([
  "AI",
  "REX",
  "ETD",
  "ETA",
  "VGM",
  "PDF",
  "pdf",
  "SI",
  "HS",
  "B/L",
  "L/C",
  "LC",
  "AWB",
  "IMO",
  "IMDG",
  "DGD",
  "UN",
  "TEU",
  "CBM",
  "FOB",
  "FCL",
  "LCL",
  "ISO",
  "CSC",
  "SDS",
  "SWIFT",
  "SOLAS",
  "USD",
  "PNG",
  "JPEG",
  "TIFF",
  "CSV",
  "MP3",
  "M4A",
  "WebM",
  "WAV",
  "AAC",
  "AMR",
  "OGG",
  "MP4",
  "https",
  "MB",
  "KB",
  "GB",
  "B",
  "v",
  "Alt",
  "Enter",
  "Esc",
  "Shift",
  "Delete",
  "CAS",
  "IATA",
  "ADR",
  "IGST",
  "EC",
  "TRN",
  "PIN",
  "KRA",
  "IPI",
  "PIS",
  "COFINS",
  "ICMS",
  "RoDTEP",
  "RoSCTL",
  "EPCG",
  "EOU",
  "SEZ",
  "MCP",
  "KYC",
  "CMR",
  "CY",
  "LR",
  "G1",
  "R1",
  "HC",
  "EmS",
  "F-E",
  "S-D",
  "N.O.S.",
  "SHA-256",
  "PRN",
  "VI",
  "ARN",
  "ABCU",
]);

/** Product, assistant and carrier brand names, printed as their owners spell them. */
const BRANDS = new Set<string>(["EximFlow", "Purser", "WhatsApp", "DHL", "FedEx", "UPS", "Aramex", "TNT"]);

/** Latin words allowed in one key's literal Thai text, each with the reason it stays. */
const LATIN_OK: [key: string, words: string[], reason: string][] = [
  ["shipments.trip.permitLabel.IN", ["E-way", "bill"], "E-way bill is the Indian permit name"],
  ["shipments.parties.incoterm", ["Incoterm"], "Incoterm is the Latin trade term name"],
  ["shipments.splitMerge.field.incoterm", ["Incoterm"], "Incoterm is the Latin trade term name"],
  ["shipment-ops.td.conflict.freight_terms", ["Incoterm"], "Incoterm is the Latin trade term name"],
  ["shipment-ops.container.number.category", ["U", "J", "Z"], "ISO 6346 container category letters"],
  ["shipment-ops.containers.reeferAt", ["C"], "C is the Celsius unit symbol"],
  ["shipment-ops.containerForm.tempRange", ["C"], "C is the Celsius unit symbol"],
  ["shipment-ops.containerForm.numberPlaceholder", ["ABCU"], "example container owner prefix in its ISO format"],
  ["shipment-ops.packingForm.renumber", ["n"], "n is the last package number in the sequence 1 to n"],
  ["shipment-ops.packingForm.newBody", ["Excel"], "Excel is the spreadsheet name the paste hint refers to"],
  ["shipment-ops.packingForm.newBodySuggestions", ["Excel"], "Excel is the spreadsheet name the paste hint refers to"],
  ["shipment-ops.dgForm.lineIssue.packing_group_value", ["I", "II", "III"], "UN packing group roman numerals"],
  ["shipment-ops.labels.sizeA4", ["A4"], "A4 is the paper size name"],
  ["shipment-ops.labels.perPage", ["A4"], "A4 is the paper size name"],
  ["shipment-ops.labels.sizeThermal", ["x"], "x separates the label's dimensions"],
  ["documents.editor.export.docx", ["Word"], "Word is the file format name"],
  ["documents.editor.export.xlsx", ["Excel"], "Excel is the file format name"],
  ["documents.generate.purpose.options.irm_realisation", ["IRM"], "IRM is the Indian inward remittance code"],
  ["documents.generate.purpose.options.edpms_closure", ["EDPMS"], "EDPMS is the Reserve Bank of India export data system code"],
  ["documents.errors.packing_material_required", ["ISPM"], "ISPM 15 is the wood packing standard"],
  ["documents.editor.fields.incoterm", ["Incoterm"], "Incoterm is the Latin trade term name"],
  ["documents.editor.fields.incotermPlace", ["Incoterm"], "Incoterm is the Latin trade term name"],
  ["documents.editor.fields.swift", ["SWIFT/BIC"], "SWIFT/BIC is the bank identifier code name"],
  ["documents.upload.source.drive", ["Drive"], "Drive is the Google Drive product name"],
  ["documents.courier.names.dhl", ["Express"], "Express is part of the DHL Express brand name"],
  ["documents.courier.names.bluedart", ["Blue", "Dart"], "Blue Dart is the courier brand name"],
  ["documents.courier.problems.check_digit", ["Waybill"], "Waybill is the courier's document name"],
  ["documents.dispatch.awb", ["Waybill"], "Waybill is the courier's document name"],
  ["documents.dispatch.awbHint.ups", ["Z"], "UPS tracking numbers start with 1Z"],
  ["documents.review.keysHint", ["J/K", "E"], "keyboard shortcut letters"],
  ["documents.templates.variantHint", ["standard"], "the stored variant name standard, quoted"],
  ["documents.fromSample.dropHint", ["Word", "Excel"], "Word and Excel are the product names of the accepted file formats"],
  ["documents.fromSample.errors.sample_format_unsupported", ["Word", "Excel"], "Word and Excel are the product names of the accepted file formats"],
  ["documents.templates.brand.letterheadHint", ["A4"], "A4 is the paper size name"],
  ["documents.templates.sourceHint", ["value", "for", "if"], "template syntax quoted as typed"],
  ["documents.designer.canvasKeys", ["Z"], "the ⌘Z undo shortcut"],
  ["documents.legalisation.kind.apostille", ["Apostille"], "Apostille is the Hague Convention term, kept in its Latin form"],
  ["reports.licenceTypes.advance_authorisation", ["Advance", "Authorisation"], "Advance Authorisation is the licence name"],
  ["reports.export.format.xlsx", ["Excel"], "Excel is the file format name"],
  ["reports.export.errors.tooManyRowsForPdf", ["Excel"], "Excel is the file format name the message points to"],
  ["reports.export.errors.tooManyColumnsForPdf", ["Excel"], "Excel is the file format name the message points to"],
  ["portals.share.recipientPlaceholder", ["Rheinwerk"], "example recipient name carried from the English placeholder"],
  ["portals.portal.issues.upload.file_type", ["Word"], "Word is the file format name"],
  ["portals.portal.upload.limits", ["Word"], "Word is the file format name"],
  ["print.ui.gallery.subtitle", ["A4", "Letter"], "A4 and Letter are paper size names"],
  ["print.ui.gallery.emptyBody", ["invoice", "PRN-04"], "example document name and layout code the search matches"],
  ["print.ui.preview.shortcuts", ["P"], "keyboard shortcut letter"],
  ["print.ui.paperSize.A4", ["A4"], "A4 is the paper size name"],
  ["print.ui.paperSize.Letter", ["Letter"], "Letter is the paper size name"],
  ["print.doc.label.incoterm", ["Incoterm"], "Incoterm is the Latin trade term name"],
  ["print.decl.in.lut", ["Letter", "of", "Undertaking"], "the Letter of Undertaking name, printed in English beside the Thai term"],
];

/** Keys whose Thai value is only a Latin trade code, though English differs, with the reason. */
const LATIN_CODE_ONLY = new Map<string, string>([
  ["reports.columns.lc.lc", "the L/C column header is the letter-of-credit code used in Thai trade documents"],
  ["shipment-ops.td.bl", "B/L is the bill-of-lading code used in Thai trade documents"],
]);

const same = (why: string, keys: string[]): [string, string][] => keys.map((k) => [k, why]);

/** Keys whose Thai value is the same as English, with the reason it is right. */
const IDENTICAL_OK = new Map<string, string>([
  ...same("Latin trade code printed unchanged in Thai trade usage", [
    "shipments.load.fcl", "shipments.load.lcl", "shipments.route.etd", "shipments.route.eta", "shipments.record.facts.etd",
    "shipments.record.facts.eta", "shipments.parties.etd", "shipments.parties.eta", "shipments.list.col.etd",
    "shipments.list.col.eta", "shipment-ops.booking.etd", "shipment-ops.booking.eta", "shipment-ops.td.awb",
    "shipment-ops.si.vgm", "shipment-ops.si.paperVgm", "shipment-ops.si.hs", "shipment-ops.booking.imo",
    "reports.columns.shipment-register.etd", "reports.columns.shipment-register.eta", "reports.columns.pending-documents.etd",
    "reports.columns.margin.etd", "reports.columns.freight.etd", "reports.columns.freight.teu", "reports.columns.export-register.fob",
    "reports.filters.shipment-register.etd", "reports.filters.margin.etd", "reports.filters.freight.etd", "purser.exceptions.eta",
    "purser.exceptions.etd", "portals.portal.shipments.etd", "portals.portal.shipments.eta", "portals.portal.shipments.dates",
    "print.doc.label.etd", "print.doc.label.eta", "print.doc.col.cbm",
  ]),
  ...same("Incoterm, the Latin trade term printed unchanged", [
    "shipments.parties.incoterm", "shipments.splitMerge.field.incoterm", "documents.editor.fields.incoterm", "print.doc.label.incoterm",
  ]),
  ...same("Latin bank identifier name, printed unchanged", ["documents.editor.fields.swift"]),
  ...same("IMDG emergency schedule code, printed unchanged", ["shipment-ops.dgForm.ems"]),
  ...same("official Latin name used in Thai legal and trade usage", [
    "documents.legalisation.kind.apostille", "shipments.trip.permitLabel.IN",
  ]),
  ...same("product, assistant or carrier brand name, printed as its owner spells it", [
    "shipments.messages.whatsapp", "shipment-ops.si.whatsapp", "ai.channels.whatsapp", "purser.voice.origin.owner_whatsapp",
    "shipments.tracking.source.ai", "ai.automationNames.purser", "purser.page.title", "purser.switches.group.assistant",
    "documents.courier.names.dhl", "documents.courier.names.fedex", "documents.courier.names.ups",
    "documents.courier.names.aramex", "documents.courier.names.tnt", "documents.courier.names.bluedart",
  ]),
  ...same("file format name, unchanged", ["reports.export.format.xlsx", "reports.export.format.csv", "reports.export.format.pdf"]),
  ...same("paper size name, unchanged", ["print.ui.paperSize.A4", "print.ui.paperSize.Letter"]),
  ...same("Indian export scheme or licence name, kept in its official Latin form", [
    "reports.schemes.rodtep", "reports.schemes.rosctl", "reports.licenceTypes.advance_authorisation", "reports.licenceTypes.epcg",
  ]),
  ...same("example container number, shown in its ISO format", ["shipment-ops.containerForm.numberPlaceholder"]),
  ...same("hash algorithm name, printed with its placeholder", ["documents.signatures.fingerprint"]),
  ...same("ICU placeholders and quoted template syntax only, with no words to translate", [
    "shipments.record.actions.next", "shipments.milestones.editTitle", "shipments.freight.lane", "shipments.cargo.col.no",
    "shipment-ops.allocate.linePackages", "shipment-ops.packingForm.suggestion", "documents.list.size.B",
    "documents.list.size.KB", "documents.list.size.MB", "documents.list.size.GB", "documents.required.description",
    "documents.dispatch.titleExisting", "documents.versions.diffTitle", "documents.templates.copyName",
    "documents.templates.sourceHint", "documents.origin.row.issuedOn", "reports.viewer.rateItem", "ai.desks.caseHeading",
    "ai.approvals.moreRisks", "ai.approvals.decidedByAt", "purser.composer.counter",
  ]),
]);

/** The value at a dotted path of a catalogue tree. */
function at(tree: Tree, path: string): string {
  return String(path.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], tree));
}

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** The nested key order of a tree, so parity covers nesting as well as leaves. */
function skeleton(tree: Tree): unknown {
  return Object.entries(tree).map(([k, v]) => [k, v && typeof v === "object" ? skeleton(v as Tree) : null]);
}

/** Structure of an ICU message: argument, plural and select kinds with their branch keys, `#` and tags; literal text is ignored. */
function shape(nodes: MessageFormatElement[]): string {
  return nodes
    .filter((n) => n.type !== TYPE.literal)
    .map((n) => {
      if (n.type === TYPE.pound) return "#";
      if (n.type === TYPE.argument) return `a(${n.value})`;
      if (n.type === TYPE.tag) return `t(${n.value}:${shape(n.children)})`;
      if (n.type === TYPE.number || n.type === TYPE.date || n.type === TYPE.time) return `${n.type}(${n.value})`;
      if (n.type === TYPE.plural || n.type === TYPE.select) {
        const branches = Object.keys(n.options)
          .sort()
          .map((k) => `${k}[${shape(n.options[k].value)}]`)
          .join(",");
        return `${n.type}(${n.value}){${branches}}`;
      }
      return "?";
    })
    .join(";");
}

/** Literal text of a parsed message, with tag names, plural and select branches included and arguments dropped. */
function literalText(nodes: MessageFormatElement[]): string {
  return nodes
    .map((n) => {
      if (n.type === TYPE.literal) return n.value;
      if (n.type === TYPE.tag) return literalText(n.children);
      if (n.type === TYPE.plural || n.type === TYPE.select) return Object.values(n.options).map((o) => literalText(o.value)).join(" ");
      return "";
    })
    .join("");
}

/** Latin words in a value's literal text, after the gloss exemption (a parenthesis of up to three words). */
function latinWords(value: string): string[] {
  const parsed = parse(value, { ignoreTag: false });
  const stripped = literalText(parsed).replace(/\(([^()]*)\)/g, (m, inner: string) =>
    /[A-Za-z]/.test(inner) && inner.trim().split(/\s+/).length <= 3 ? " " : m,
  );
  const runs = stripped.match(/[A-Za-z][A-Za-z0-9./&'-]*(?:\s+[A-Za-z][A-Za-z0-9./&'-]*)*/g) ?? [];
  return runs.flatMap((r) => r.split(/\s+/)).filter(Boolean);
}

const thMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, thai[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "th"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Thai message formats the way the screen formats it:
 * plural and number arguments get 1, select arguments get "other", dates get a fixed instant, and other arguments get a
 * short placeholder.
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

/** Three print labels read through the real useT path, so the literal Thai values are checked directly. */
function PrintLabels() {
  const t = useT("print");
  return createElement(
    "div",
    null,
    createElement("span", null, t("doc.label.consignee")),
    createElement("span", null, t("doc.label.shipper")),
    createElement("span", null, t("kinds.commercial-invoice")),
  );
}

function resolveAll(ns: PartNs, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "th", messages: thMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("(a) key parity and order with English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same keys in the same order at every level`, () => {
      expect(skeleton(thai[ns])).toEqual(skeleton(english[ns]));
      expect(leaves(thai[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("(b) ICU structure matches English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every value parses and keeps the English arguments, select and plural branches, # and tags`, () => {
      const enLeaves = new Map(leaves(english[ns]));
      for (const [key, th] of leaves(thai[ns])) {
        const en = enLeaves.get(key) ?? "";
        expect(() => parse(th, { ignoreTag: false }), key).not.toThrow();
        if (en === "") continue;
        expect(shape(parse(th, { ignoreTag: false })), key).toBe(shape(parse(en, { ignoreTag: false })));
      }
    });
  }
});

describe("(c) only the listed keys keep English text", () => {
  it("the values equal to English are exactly IDENTICAL_OK, and each listed key has a reason", () => {
    const identical: string[] = [];
    for (const ns of NAMESPACES) {
      const enLeaves = new Map(leaves(english[ns]));
      for (const [key, th] of leaves(thai[ns])) {
        const en = enLeaves.get(key);
        if (en !== undefined && en !== "" && en === th) identical.push(`${ns}.${key}`);
      }
    }
    expect(identical.sort()).toEqual([...IDENTICAL_OK.keys()].sort());
    for (const [key, why] of IDENTICAL_OK) expect(why.trim(), key).not.toBe("");
  });
});

describe("(d) Latin words in literal Thai text are explained", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every Latin word is a global code, a listed per-key word, or inside a short gloss`, () => {
      const allowed = new Map(LATIN_OK.map(([key, words]) => [key, new Set(words)]));
      const problems: string[] = [];
      for (const [key, th] of leaves(thai[ns])) {
        const full = `${ns}.${key}`;
        const own = allowed.get(full) ?? new Set<string>();
        for (const w of latinWords(th)) {
          if (GLOBAL_LATIN.has(w) || BRANDS.has(w) || own.has(w)) continue;
          problems.push(`${full}: "${w}"`);
        }
      }
      expect(problems).toEqual([]);
    });
  }

  it("each per-key Latin exemption is still present in its value (no stale entries) and has a reason", () => {
    const stale: string[] = [];
    for (const [key, words, reason] of LATIN_OK) {
      expect(reason.trim(), key).not.toBe("");
      const [ns, ...rest] = key.split(".");
      const th = rest.reduce<unknown>((o, k) => (o as Tree)?.[k], thai[ns as PartNs] as Tree);
      const found = new Set(latinWords(String(th)));
      for (const w of words) if (!found.has(w)) stale.push(`${key}: "${w}"`);
    }
    expect(stale).toEqual([]);
  });
});

describe("(e) no placeholder markers", () => {
  it("no TODO, FIXME or TBD in any Thai value or file", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.join(process.cwd(), "messages", "th");
    const banned = /\b(TODO|FIXME|TBD)\b/i;
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      const file = path.join(dir, `${ns}.json`);
      if (banned.test(fs.readFileSync(file, "utf8"))) hits.push(file);
      for (const [key, value] of leaves(thai[ns])) if (banned.test(value)) hits.push(`${ns}.${key}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("(f) every key resolves through the real provider and useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every key renders Thai text, no raw key, no [i18n] warning`, () => {
      const pairs = leaves(thai[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      const enPairs = new Map(leaves(english[ns]));
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        if (enPairs.get(key) !== "") expect(rendered, key).not.toBe("");
        const englishHasWords = /[A-Za-z]/.test(literalText(parse(enPairs.get(key) ?? "", { ignoreTag: false })));
        if (englishHasWords && !IDENTICAL_OK.has(`${ns}.${key}`) && !LATIN_CODE_ONLY.has(`${ns}.${key}`)) expect(rendered, key).toMatch(/[฀-๿]/);
      }
      expect([...enPairs.keys()].filter((k) => !keys.includes(k))).toEqual([]);
    });
  }
});

describe("(g) real renders in Thai", () => {
  it("the shipment record shows its Thai tab set and no English tab labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const detail = await mockShipmentsApi.get(shipmentId(2));
      render(
        <Providers>
          <Provide locale="th" messages={thMessages}>
            <ShipmentRecord routeKey={detail.ref}>
              <div />
            </ShipmentRecord>
          </Provide>
        </Providers>,
      );
      expect(await screen.findByRole("navigation", { name: "ส่วนของการจัดส่ง" })).toBeInTheDocument();
      for (const label of ["คู่ค้า", "สินค้า", "เอกสาร", "ประวัติ"]) {
        expect((await screen.findAllByText(label)).length, label).toBeGreaterThan(0);
      }
      for (const english of ["Parties", "Cargo", "Documents", "History"]) {
        expect(screen.queryByText(english), english).toBeNull();
      }
      expect(screen.queryByRole("navigation", { name: at(english.shipments, "record.tabs.label") })).toBeNull();
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });

  it("the print layout gallery shows its Thai title and search, and no English title or search", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = render(
        <Providers>
          <Provide locale="th" messages={thMessages}>
            <PrintGalleryScreen />
          </Provide>
        </Providers>,
      );
      expect(await screen.findByRole("heading", { name: "เค้าโครงการพิมพ์" })).toBeInTheDocument();
      expect(screen.getByPlaceholderText("ค้นหาเค้าโครงหรือรหัส PRN")).toBeInTheDocument();
      expect(container.textContent).toContain("บัญชีราคาสินค้า");
      expect(screen.queryByRole("heading", { name: "Print layouts" })).toBeNull();
      expect(screen.queryByText("Commercial invoice")).toBeNull();
      expect(screen.queryByPlaceholderText("Search layouts or PRN ids")).toBeNull();
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });

  it("useT returns the literal Thai labels for the consignee, shipper and commercial invoice", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      render(
        <Provide locale="th" messages={thMessages}>
          <PrintLabels />
        </Provide>,
      );
      expect(screen.getByText("ผู้รับสินค้า")).toBeInTheDocument();
      expect(screen.getByText("ผู้ส่งสินค้า")).toBeInTheDocument();
      expect(screen.getByText("บัญชีราคาสินค้า")).toBeInTheDocument();
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("(h) LOADERS.th contains every part-C namespace", () => {
  it("lists each namespace (containment, not an exact set)", () => {
    const loaders = Object.keys(LOADERS.th ?? {});
    for (const ns of NAMESPACES) expect(loaders, ns).toContain(ns);
  });
});

describe("wording rules", () => {
  it("no first-person or third-person pronouns, polite sentence particles, ของมัน, bare ตัวแทน, or AI described as an agent", () => {
    const banned = /ฉัน|ดิฉัน|ผม|เขา|พวกเขา|ของเขา|ของฉัน|ของมัน|ครับ|ค่ะ|เอเจนต์/;
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(thai[ns])) {
        if (banned.test(value)) hits.push(`${ns}.${key}`);
        if (value.includes("AI") && value.includes("ตัวแทน")) hits.push(`${ns}.${key} (AI as ตัวแทน)`);
        if (value.replaceAll("ตัวแทนออกของ", "").includes("ตัวแทน")) hits.push(`${ns}.${key} (bare ตัวแทน)`);
      }
    }
    expect(hits).toEqual([]);
  });
});
