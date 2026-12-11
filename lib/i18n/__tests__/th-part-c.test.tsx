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

/** Latin words that Thai trade text keeps everywhere: codes, document formats, keyboard keys and brand names. */
const GLOBAL_LATIN = new Set<string>([
  "AI", "Purser", "EximFlow", "ETD", "ETA", "VGM", "PDF", "pdf", "SI", "WhatsApp", "L/C", "HS", "B/L", "BL", "AWB",
  "Waybill", "IMO", "IMDG", "DGD", "UN", "TEU", "CBM", "FOB", "FCL", "LCL", "Incoterm", "Proforma", "ISO", "CSC",
  "SDS", "SWIFT", "SOLAS", "USD", "A4", "Letter", "PNG", "JPEG", "TIFF", "Excel", "Word", "CSV", "MP3", "M4A", "WebM",
  "WAV", "AAC", "AMR", "OGG", "MP4", "https", "MB", "KB", "GB", "B", "v", "Alt", "Enter", "Esc", "Shift", "Delete",
  "DHL", "Express", "FedEx", "UPS", "Aramex", "TNT", "Blue", "Dart", "Drive",
]);

/** Latin words allowed in one key's literal Thai text, each with the reason it stays. */
const LATIN_OK: [key: string, words: string[], reason: string][] = [
  ["shipments.trip.noteLabel.IN", ["LR"], "LR is the Indian lorry receipt code"],
  ["shipments.trip.noteLabel.CMR", ["CMR"], "CMR is the road consignment note code"],
  ["shipments.trip.permitLabel.IN", ["E-way", "bill"], "E-way bill is the Indian permit name"],
  ["shipments.compliance.dest.openKyc", ["KYC"], "KYC is the know-your-customer check code"],
  ["shipment-ops.cutoff.cy", ["CY"], "CY is the container yard code"],
  ["shipment-ops.container.number.category", ["U", "J", "Z"], "ISO 6346 container category letters"],
  ["shipment-ops.container.type.type_format", ["G1", "R1"], "G1 and R1 are ISO 6346 container type codes"],
  ["shipment-ops.containers.reeferAt", ["C"], "C is the Celsius unit symbol"],
  ["shipment-ops.containerForm.tempRange", ["C"], "C is the Celsius unit symbol"],
  ["documents.legalisation.kind.apostille", ["Apostille"], "Apostille is the Hague Convention term, kept in its Latin form"],
  ["shipment-ops.containerForm.typeHint", ["G1", "HC"], "G1 and HC are ISO 6346 container type codes"],
  ["shipment-ops.containerForm.numberPlaceholder", ["ABCU"], "example container number in its ISO format"],
  ["shipment-ops.packingForm.renumber", ["n"], "n is the last package number in the sequence 1 to n"],
  ["shipment-ops.dgForm.ems", ["EmS"], "EmS is the IMDG emergency schedule code"],
  ["shipment-ops.dgForm.lineIssue.packing_group_value", ["I", "II", "III"], "UN packing group numerals"],
  ["shipment-ops.dgForm.lineIssue.ems_format", ["EmS", "F-E", "S-D"], "IMDG EmS code format"],
  ["shipment-ops.dgForm.lineIssue.nos_technical_name", ["N.O.S."], "not otherwise specified, the IMDG abbreviation"],
  ["shipment-ops.labels.sizeThermal", ["x"], "x separates the label's dimensions"],
  ["documents.editor.fields.swift", ["SWIFT/BIC"], "SWIFT/BIC is the bank identifier code name"],
  ["documents.list.uploadKeywords", ["pdf"], "search keyword that matches the file type"],
  ["documents.dispatch.awbHint.ups", ["Z"], "UPS tracking numbers start with 1Z"],
  ["documents.review.keysHint", ["J/K", "E"], "keyboard shortcut letters"],
  ["documents.templates.variantHint", ["standard"], "the stored variant name standard, quoted"],
  ["documents.templates.sourceHint", ["value", "for", "if"], "template syntax quoted as typed"],
  ["documents.designer.canvasKeys", ["Z"], "the ⌘Z undo shortcut"],
  ["documents.signatures.fingerprint", ["SHA-256"], "hash algorithm name"],
  ["reports.schemes.rodtep", ["RoDTEP"], "RoDTEP is the Indian export incentive scheme name"],
  ["reports.schemes.rosctl", ["RoSCTL"], "RoSCTL is the Indian export incentive scheme name"],
  ["reports.licenceTypes.advance_authorisation", ["Advance", "Authorisation"], "Advance Authorisation is the licence name"],
  ["reports.licenceTypes.epcg", ["EPCG"], "EPCG is the Indian export licence scheme name"],
  ["purser.external.serverUrlHint", ["MCP"], "MCP is the protocol name"],
  ["portals.share.recipientPlaceholder", ["Rheinwerk"], "example recipient name carried from the English placeholder"],
  ["print.ui.gallery.search", ["PRN"], "PRN is the layout code prefix"],
  ["print.ui.gallery.emptyBody", ["invoice", "PRN-04"], "example document name and layout code the search matches"],
  ["print.ui.preview.shortcuts", ["P"], "keyboard shortcut letter"],
  ["print.doc.nonhaz.cas", ["CAS"], "CAS is the Chemical Abstracts Service number label"],
  ["print.doc.nonhaz.statement1", ["IATA", "ADR"], "IATA and ADR are the regulatory bodies named in the statement"],
  ["print.doc.vgm.subtitle", ["VI"], "VI is the SOLAS chapter number"],
  ["print.doc.vgm.statement", ["VI"], "VI is the SOLAS chapter number"],
  ["print.decl.in.igst", ["IGST"], "IGST is the Indian goods and services tax term"],
  ["print.decl.eu.vat-export", ["EC"], "EC is the EU VAT export statement term"],
  ["print.decl.ae.zero-rated", ["TRN"], "TRN is the UAE tax registration number"],
  ["print.decl.br.export-exempt", ["IPI", "PIS", "COFINS", "ICMS"], "Brazilian tax names as printed on the declaration"],
  ["print.decl.ke.zero-rated", ["PIN", "KRA"], "Kenyan tax PIN and KRA name"],
];

/** Keys whose Thai value is only a Latin trade code, though English differs, with the reason. */
const LATIN_CODE_ONLY = new Map<string, string>([
  ["reports.columns.lc.lc", "the L/C column header is the letter-of-credit code used in Thai trade documents"],
]);

const same = (why: string, keys: string[]): [string, string][] => keys.map((k) => [k, why]);

/** Keys whose Thai value is the same as English, with the reason it is right. */
const IDENTICAL_OK = new Map<string, string>([
  ...same("Latin trade code printed unchanged in Thai trade usage", [
    "shipments.load.fcl", "shipments.load.lcl", "shipments.route.etd", "shipments.route.eta", "shipments.record.facts.etd",
    "shipments.record.facts.eta", "shipments.parties.incoterm", "shipments.parties.etd", "shipments.parties.eta",
    "shipments.splitMerge.field.incoterm", "shipments.list.col.etd", "shipments.list.col.eta", "shipment-ops.booking.etd",
    "shipment-ops.booking.eta", "shipment-ops.td.bl", "shipment-ops.td.awb", "shipment-ops.si.vgm", "shipment-ops.si.paperVgm",
    "shipment-ops.si.hs", "shipment-ops.booking.imo", "documents.editor.fields.incoterm", "reports.columns.shipment-register.etd",
    "reports.columns.shipment-register.eta", "reports.columns.pending-documents.etd", "reports.columns.margin.etd",
    "reports.columns.freight.etd", "reports.columns.freight.teu", "reports.filters.shipment-register.etd",
    "reports.filters.margin.etd", "reports.filters.freight.etd", "purser.exceptions.eta", "purser.exceptions.etd",
    "portals.portal.shipments.etd", "portals.portal.shipments.eta", "portals.portal.shipments.dates", "print.doc.label.incoterm",
    "print.doc.label.etd", "print.doc.label.eta", "print.doc.col.cbm",
  ]),
  ...same("brand, product or file format name, unchanged", [
    "shipments.messages.whatsapp", "shipment-ops.si.whatsapp", "ai.channels.whatsapp", "purser.voice.origin.owner_whatsapp",
    "shipments.tracking.source.ai", "ai.automationNames.purser", "purser.page.title", "purser.switches.group.assistant",
    "reports.export.format.xlsx", "reports.export.format.csv", "reports.export.format.pdf", "documents.courier.names.dhl",
    "documents.courier.names.fedex", "documents.courier.names.ups", "documents.courier.names.aramex",
    "documents.courier.names.tnt", "documents.courier.names.bluedart", "print.ui.paperSize.A4", "print.ui.paperSize.Letter",
    "documents.legalisation.kind.apostille", "shipments.trip.permitLabel.IN", "documents.signatures.fingerprint",
  ]),
  ...same("Indian export scheme or licence name, kept in its official Latin form", [
    "reports.columns.export-register.fob", "reports.licenceTypes.advance_authorisation", "reports.licenceTypes.epcg",
    "reports.schemes.rodtep", "reports.schemes.rosctl",
  ]),
  ...same("ICU placeholders only, with no words to translate", [
    "shipments.record.actions.next", "shipments.milestones.editTitle", "shipments.freight.lane", "shipments.cargo.col.no",
    "shipment-ops.allocate.linePackages", "shipment-ops.packingForm.suggestion", "shipment-ops.dgForm.ems",
    "documents.list.size.B", "documents.list.size.KB", "documents.list.size.MB", "documents.list.size.GB",
    "documents.required.description", "documents.dispatch.titleExisting", "documents.versions.diffTitle",
    "documents.templates.copyName", "documents.templates.sourceHint", "documents.origin.row.issuedOn", "reports.viewer.rateItem",
    "ai.desks.caseHeading", "ai.approvals.moreRisks", "ai.approvals.decidedByAt", "purser.composer.counter",
    "shipment-ops.containerForm.numberPlaceholder", "documents.editor.fields.swift",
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
          if (GLOBAL_LATIN.has(w) || own.has(w)) continue;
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

  it("the print layout gallery shows its Thai title and search, and no English title", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = render(
        <Providers>
          <Provide locale="th" messages={thMessages}>
            <PrintGalleryScreen />
          </Provide>
        </Providers>,
      );
      expect(await screen.findByRole("heading", { name: "รูปแบบการพิมพ์" })).toBeInTheDocument();
      expect(screen.getByPlaceholderText(at(thai.print, "ui.gallery.search"))).toBeInTheDocument();
      expect(container.textContent).toContain("บัญชีราคาสินค้า");
      expect(screen.queryByRole("heading", { name: at(english.print, "ui.gallery.title") })).toBeNull();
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
  it("no first-person or third-person pronouns, polite sentence particles, or AI described as an agent", () => {
    const banned = /ฉัน|ดิฉัน|ผม|เขา|พวกเขา|ของเขา|ของฉัน|ครับ|ค่ะ|เอเจนต์/;
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(thai[ns])) {
        if (banned.test(value)) hits.push(`${ns}.${key}`);
        if (value.includes("AI") && value.includes("ตัวแทน")) hits.push(`${ns}.${key} (AI as ตัวแทน)`);
      }
    }
    expect(hits).toEqual([]);
  });
});
