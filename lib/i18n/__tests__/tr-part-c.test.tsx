/**
 * #124 (Turkish part C): the eight Turkish namespaces (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) are checked against English as follows.
 *
 * (a) same leaf keys in the same order as English, and LOADERS.tr registers each namespace;
 * (b) the same ICU structure per key, read with @formatjs/icu-messageformat-parser, so every value parses;
 * (c) a value identical to English must be in IDENTICAL_OK (a Map of key to a reason for that value);
 * (d) every word of four or more letters that a Turkish value shares with its English value must be in
 *     LOANWORD_GLOBAL (codes, brands, file formats and true homographs) or in LOANWORD_KEYED for that key, and every
 *     allowance must still be used;
 * (e) no TODO, FIXME or TBD in any value, the AI namespace never says "ajan" or "temsilci", and the terms fixed by
 *     the coordinator never come back (forwarder, cancel, realisation, beneficiary, percent placeholders);
 * (f) every key resolves through the real I18nProvider and useT, with no [i18n] warnings and no raw keys;
 * (g) the shipment record tabs and the print gallery render in Turkish; the commercial invoice renders in Turkish in
 *     the zh slot of PrintDocument, with English negatives.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { createTranslator } from "next-intl";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { PrintDocument } from "@/components/print/print-document";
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

// The print layout reads its labels from the zh slot for lang="zh"; the tr print catalogue is mounted there so the
// commercial invoice renders in Turkish (DOC_LANGS in lib/print/i18n.ts does not list tr yet).
vi.mock("@/messages/zh-Hans/print.json", async () => await import("@/messages/tr/print.json"));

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
 * Values identical to English on purpose, each with the reason for that value. The test checks the list both ways
 * against the real catalogues: every identical value must be listed, and every listed key must be identical.
 */
const IDENTICAL_OK = new Map<string, string>([
  ["shipments.load.fcl", "full container load, a shipping abbreviation"],
  ["shipments.load.lcl", "less than container load, a shipping abbreviation"],
  ["shipments.route.etd", "estimated time of departure, a shipping abbreviation"],
  ["shipments.route.eta", "estimated time of arrival, a shipping abbreviation"],
  ["shipments.record.facts.etd", "estimated time of departure, a shipping abbreviation"],
  ["shipments.record.facts.eta", "estimated time of arrival, a shipping abbreviation"],
  ["shipments.record.actions.next", "argument only"],
  ["shipments.record.tabs.plan", "Turkish word spelled the same way, the plan tab"],
  ["shipments.parties.incoterm", "Incoterms trade term, used as written in Turkish trade"],
  ["shipments.parties.etd", "estimated time of departure, a shipping abbreviation"],
  ["shipments.parties.eta", "estimated time of arrival, a shipping abbreviation"],
  ["shipments.cargo.inKg", "unit kilograms with a numeric argument"],
  ["shipments.cargo.col.no", "hash sign, the count column header in the cargo table"],
  ["shipments.cargo.totals.net", "net, a Turkish trade word spelled the same way"],
  ["shipments.milestones.editTitle", "argument only, the label is supplied by the caller"],
  ["shipments.trip.permitLabel.IN", "Indian permit document name"],
  ["shipments.freight.lane", "arguments only"],
  ["shipments.freight.transit", "Turkish word spelled the same way, transit time"],
  ["shipments.money.kind.proforma", "proforma invoice, a Turkish trade term"],
  ["shipments.tasks.priority.normal", "Turkish word spelled the same way, a priority label"],
  ["shipments.messages.whatsapp", "WhatsApp product name"],
  ["shipments.list.filter.risk", "Turkish word spelled the same way"],
  ["shipments.list.group.risk", "Turkish word spelled the same way"],
  ["shipments.list.col.risk", "Turkish word spelled the same way"],
  ["shipments.list.col.etd", "estimated time of departure, a shipping abbreviation"],
  ["shipments.list.col.eta", "estimated time of arrival, a shipping abbreviation"],
  ["shipments.list.timeline.row", "arguments only"],
  ["shipments.splitMerge.field.incoterm", "Incoterms trade term, used as written in Turkish trade"],
  ["shipment-ops.si.vgm", "verified gross mass abbreviation with an argument"],
  ["shipment-ops.si.whatsapp", "WhatsApp product name"],
  ["shipment-ops.si.hs", "HS code abbreviation with a code argument"],
  ["shipment-ops.si.paperVgm", "verified gross mass abbreviation with arguments"],
  ["shipment-ops.booking.etd", "estimated time of departure, a shipping abbreviation"],
  ["shipment-ops.booking.eta", "estimated time of arrival, a shipping abbreviation"],
  ["shipment-ops.booking.imo", "IMO number abbreviation with an argument"],
  ["shipment-ops.td.bl", "bill of lading, the shipping document abbreviation"],
  ["shipment-ops.td.awb", "air waybill, the air freight document abbreviation"],
  ["shipment-ops.allocate.linePackages", "arguments only"],
  ["shipment-ops.containerForm.numberPlaceholder", "container number example in the ISO format"],
  ["shipment-ops.packingList.net", "net, a Turkish trade word spelled the same way"],
  ["shipment-ops.packingForm.netKg", "net weight in kilograms, a unit label"],
  ["shipment-ops.packingForm.suggestion", "arguments only"],
  ["shipment-ops.packingForm.col.netKg", "net weight in kilograms, a unit label"],
  ["shipment-ops.packingForm.col.m3", "cubic metres, a unit"],
  ["shipment-ops.dgForm.ems", "emergency schedule code, the IMDG reference"],
  ["documents.editor.fields.incoterm", "Incoterms trade term, used as written in Turkish trade"],
  ["documents.editor.fields.swift", "bank identifier standard name"],
  ["documents.courier.names.dhl", "DHL Express courier name"],
  ["documents.courier.names.fedex", "FedEx courier name"],
  ["documents.courier.names.ups", "UPS courier name"],
  ["documents.courier.names.aramex", "Aramex courier name"],
  ["documents.courier.names.tnt", "TNT courier name"],
  ["documents.courier.names.bluedart", "Blue Dart courier name"],
  ["documents.list.size.B", "file size unit with a value argument"],
  ["documents.list.size.KB", "file size unit with a value argument"],
  ["documents.list.size.MB", "file size unit with a value argument"],
  ["documents.list.size.GB", "file size unit with a value argument"],
  ["documents.required.description", "arguments only"],
  ["documents.dispatch.titleExisting", "courier name and waybill number arguments"],
  ["documents.versions.diffTitle", "version numbers with arguments"],
  ["documents.templates.copyName", "arguments only"],
  ["documents.templates.brand.logo", "Turkish word spelled the same way"],
  ["documents.templates.sourceHint", "template syntax examples, code shown as written"],
  ["documents.origin.row.ref", "reference abbreviation with an argument"],
  ["documents.origin.row.number", "number abbreviation with an argument"],
  ["documents.origin.row.issuedOn", "date argument only"],
  ["documents.origin.fields.form", "Turkish word spelled the same way, a document form"],
  ["documents.signatures.fingerprint", "hash algorithm name with a value argument"],
  ["reports.columns.shipment-register.etd", "estimated time of departure, a shipping abbreviation"],
  ["reports.columns.shipment-register.eta", "estimated time of arrival, a shipping abbreviation"],
  ["reports.columns.pending-documents.etd", "estimated time of departure, a shipping abbreviation"],
  ["reports.columns.export-register.fob", "free on board, a trade term abbreviation"],
  ["reports.columns.margin.etd", "estimated time of departure, a shipping abbreviation"],
  ["reports.columns.freight.teu", "twenty-foot equivalent unit, a container measure"],
  ["reports.columns.freight.etd", "estimated time of departure, a shipping abbreviation"],
  ["reports.filters.shipment-register.etd", "estimated time of departure, a shipping abbreviation"],
  ["reports.filters.margin.etd", "estimated time of departure, a shipping abbreviation"],
  ["reports.filters.freight.etd", "estimated time of departure, a shipping abbreviation"],
  ["reports.schemes.rodtep", "RoDTEP export incentive scheme name"],
  ["reports.schemes.rosctl", "RoSCTL export incentive scheme name"],
  ["reports.licenceTypes.advance_authorisation", "Indian export scheme name, used as written"],
  ["reports.licenceTypes.epcg", "EPCG export promotion licence name"],
  ["reports.viewer.rateItem", "FX rate with currency codes as arguments"],
  ["reports.export.format.xlsx", "Microsoft Excel file format name"],
  ["reports.export.format.csv", "file format name"],
  ["reports.export.format.pdf", "file format name"],
  ["reports.packs.LK", "country name, the same in Turkish"],
  ["reports.packs.PK", "country name, the same in Turkish"],
  ["ai.automationNames.purser", "named assistant"],
  ["ai.desks.modeSet", "arguments only"],
  ["ai.desks.caseHeading", "arguments only"],
  ["ai.desks.plan", "Turkish word spelled the same way, the plan tab"],
  ["ai.approvals.moreRisks", "a count with a plus sign, no words to translate"],
  ["ai.approvals.decidedByAt", "arguments only"],
  ["ai.approvals.quotes.transit", "Turkish word spelled the same way, transit time"],
  ["ai.runs.model", "Turkish word spelled the same way"],
  ["ai.runs.duration.ms", "milliseconds with a number argument"],
  ["ai.channels.whatsapp", "WhatsApp product name"],
  ["ai.channels.portal", "Turkish word spelled the same way, the customer portal"],
  ["purser.page.title", "named assistant"],
  ["purser.voice.origin.web", "Turkish word spelled the same way, the web channel"],
  ["purser.voice.origin.owner_whatsapp", "WhatsApp product name"],
  ["purser.external.ms", "milliseconds with a count argument"],
  ["purser.exceptions.eta", "estimated time of arrival, a shipping abbreviation"],
  ["purser.exceptions.etd", "estimated time of departure, a shipping abbreviation"],
  ["purser.switches.group.assistant", "named assistant"],
  ["portals.portal.shipments.dates", "ETD and ETA abbreviations joined by an arrow"],
  ["portals.portal.shipments.etd", "ETD abbreviation with a date argument"],
  ["portals.portal.shipments.eta", "ETA abbreviation with a date argument"],
  ["print.ui.paperSize.A4", "ISO paper size name, used as written"],
  ["print.ui.paperSize.Letter", "US Letter paper size name"],
  ["print.doc.unit.kg", "kilograms, a unit"],
  ["print.doc.label.number", "number abbreviation, used as written"],
  ["print.doc.label.incoterm", "Incoterms trade term, used as written in Turkish trade"],
  ["print.doc.label.etd", "estimated time of departure, a shipping abbreviation"],
  ["print.doc.label.eta", "estimated time of arrival, a shipping abbreviation"],
  ["print.doc.col.netKg", "net weight in kilograms, a unit label"],
  ["print.doc.col.cbm", "cubic metres, the volume abbreviation"],
  ["print.doc.sign.placeDate", "placeholder-only date line, no words to translate"],
  ["print.doc.vgm.vgm", "verified gross mass in kilograms, a unit label"],
  ["print.doc.dg.un", "UN number abbreviation"],
  ["print.doc.dg.pg", "packing group, an IMDG code"],
  ["print.doc.labels.net", "net, a Turkish trade word spelled the same way"],
]);

/** Words of four or more letters that are allowed in any key: codes, brands, file formats and true homographs. */
const LOANWORD_GLOBAL = new Map<string, string>([
  ["eximflow", "product name"],
  ["rosctl", "RoSCTL, the export incentive scheme name"],
  ["epcg", "EPCG, the export promotion capital goods licence name"],
  ["rodtep", "RoDTEP, the export incentive scheme name"],
  ["drawback", "duty drawback scheme name"],
  ["ıgst", "IGST, the Indian integrated goods and services tax"],
  ["ıcms", "ICMS, the Brazilian state tax"],
  ["cofıns", "COFINS, the Brazilian social contribution tax"],
  ["ımdg", "IMDG Code, the dangerous goods code"],
  ["ıata", "IATA, the air transport association code"],
  ["swıft", "SWIFT, the bank identifier standard"],
  ["solas", "SOLAS, the safety of life at sea convention"],
  ["ıspm", "ISPM 15, the wood packing standard"],
  ["edpms", "EDPMS, the Reserve Bank of India export data system code"],
  ["ıncoterm", "Incoterms, the trade term used as written"],
  ["abcu", "container number example, ABCU 123456 5"],
  ["whatsapp", "WhatsApp product name"],
  ["purser", "Purser, the named assistant"],
  ["aramex", "Aramex, a courier service name"],
  ["fedex", "FedEx, a courier service name"],
  ["express", "DHL Express, a courier service name"],
  ["blue", "Blue Dart, a courier service name"],
  ["dart", "Blue Dart, a courier service name"],
  ["pakistan", "Pakistan, a country name"],
  ["lanka", "Sri Lanka, a country name"],
  ["excel", "Microsoft Excel product and file format"],
  ["word", "Microsoft Word file format"],
  ["jpeg", "image file format name"],
  ["tıff", "TIFF image file format name"],
  ["webm", "WebM file format name"],
  ["https", "URL scheme"],
  ["drive", "Google Drive product name"],
  ["rheinwerk", "synthetic demo customer name, Rheinwerk"],
  ["enter", "keyboard key name"],
  ["shift", "keyboard key name"],
  ["delete", "keyboard key name"],
  ["plan", "Turkish word spelled the same way, a billing plan"],
  ["model", "Turkish word spelled the same way"],
  ["risk", "Turkish word spelled the same way"],
  ["form", "Turkish word spelled the same way, a document form"],
  ["logo", "Turkish word spelled the same way"],
  ["normal", "Turkish word spelled the same way"],
  ["transit", "Turkish word spelled the same way, transit time"],
  ["portal", "Turkish word spelled the same way, the customer portal"],
  ["terminal", "Turkish word spelled the same way, a shipping terminal"],
  ["proforma", "proforma invoice, a Turkish trade term"],
]);

/**
 * Words of four or more letters allowed in one key only: shipping terms and names used as written, and words that
 * are spelled the same in English. Each word has its reason. Keys are `namespace.path`.
 */
const LOANWORD_KEYED = new Map<string, Map<string, string>>([
  ["ai.accuracy.synthetic", new Map<string, string>([["demo", "demo, the Turkish loanword for a demo"]])],
  ["documents.designer.blocks.parties.hint", new Map<string, string>([["notify", "Notify party, a shipping term used as written"]])],
  ["documents.designer.items.notify", new Map<string, string>([["notify", "Notify party, a shipping term used as written"]])],
  ["documents.editor.fields.notify", new Map<string, string>([["notify", "Notify party, a shipping term used as written"]])],
  ["documents.errors.shipping_bill_required", new Map<string, string>([["shipping", "India-only document name kept, TRANSLATION_GUIDE §7"], ["bill", "India-only document name kept, TRANSLATION_GUIDE §7"]])],
  ["documents.templates.sourceHint", new Map<string, string>([["value", "value, the template variable name shown as code"]])],
  ["documents.fromSample.dropHint", new Map<string, string>([["docx", "file extension of the accepted Word file, shown as written"], ["xlsx", "file extension of the accepted Excel file, shown as written"]])],
  ["documents.fromSample.errors.sample_format_unsupported", new Map<string, string>([["docx", "file extension of the accepted Word file, shown as written"], ["xlsx", "file extension of the accepted Excel file, shown as written"]])],
  ["print.doc.label.notify", new Map<string, string>([["notify", "Notify party, a shipping term used as written"]])],
  ["print.doc.scope.collect", new Map<string, string>([["export", "export, a trade term spelled the same way in Turkish"]])],
  ["print.doc.si.bl.seaway", new Map<string, string>([["waybill", "sea waybill, a shipping document term used as written"]])],
  ["print.doc.si.bl.telex", new Map<string, string>([["telex", "Telex release, a shipping term used as written"]])],
  ["print.ui.gallery.subtitle", new Map<string, string>([["letter", "letter, as in letter of credit or the Letter paper size"]])],
  ["print.ui.paperSize.Letter", new Map<string, string>([["letter", "letter, as in letter of credit or the Letter paper size"]])],
  ["reports.licenceTypes.advance_authorisation", new Map<string, string>([["advance", "Advance, as in the Advance Authorisation scheme name"], ["authorisation", "Authorisation, as in the Advance Authorisation scheme name"]])],
  ["shipment-ops.containerForm.reefer", new Map<string, string>([["reefer", "reefer container, a shipping term used as written"]])],
  ["shipment-ops.containerForm.reeferMismatch", new Map<string, string>([["reefer", "reefer container, a shipping term used as written"]])],
  ["shipment-ops.containers.reeferAt", new Map<string, string>([["reefer", "reefer container, a shipping term used as written"]])],
  ["shipment-ops.si.issue.notify_required", new Map<string, string>([["notify", "Notify party, a shipping term used as written"]])],
  ["shipment-ops.si.notify", new Map<string, string>([["notify", "Notify party, a shipping term used as written"]])],
  ["shipment-ops.td.levelHouse", new Map<string, string>([["house", "house bill of lading, a shipping term used as written"]])],
  ["shipment-ops.td.levelMaster", new Map<string, string>([["master", "master bill of lading, a shipping term used as written"]])],
  ["shipment-ops.transportDocument.blForm.sea_waybill", new Map<string, string>([["waybill", "sea waybill, a shipping document term used as written"]])],
  ["shipment-ops.transportDocument.releaseMethod.sea_waybill", new Map<string, string>([["waybill", "sea waybill, a shipping document term used as written"]])],
  ["shipment-ops.transportDocument.releaseMethod.telex_release", new Map<string, string>([["telex", "Telex release, a shipping term used as written"]])],
  ["shipments.duplicate.partiesHint", new Map<string, string>([["notify", "Notify party, a shipping term used as written"]])],
  ["shipments.parties.notify", new Map<string, string>([["notify", "Notify party, a shipping term used as written"]])],
  ["shipments.parties.notifyText", new Map<string, string>([["notify", "Notify party, a shipping term used as written"]])],
  ["shipments.splitMerge.field.consignee", new Map<string, string>([["consignee", "consignee, a shipping party used as written"]])],
  ["shipments.trip.permitLabel.IN", new Map<string, string>([["bill", "bill, as in bill of lading or E-way bill, a document name used as written"]])],
]);

/** Forms the coordinator's term update retired. The Turkish value must not contain any of them. */
const RETIRED_TERMS: [RegExp, string][] = [
  [/navlun acente/i, "forwarder is nakliye komisyoncusu"],
  [/vazgeç/i, "cancel is İptal"],
  [/realiz/i, "realisation is bedel tahsili (tahsil), never realizasyon or realize"],
  [/lehdar/i, "beneficiary is lehtar"],
  [/%\{\w+\}'/, "percent placeholders take the Label: %{pct} form, never an apostrophe suffix"],
  [/\{\w+\} ?%/, "a placeholder is never glued to % (write Label: %{pct})"],
];

const TURKISH_LOWER = (s: string) => s.toLocaleLowerCase("tr-TR");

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

/** Literal text of an ICU message, including the text inside select, plural and tag branches. Arguments are skipped. */
function literalText(nodes: MessageFormatElement[]): string[] {
  return nodes.flatMap((el): string[] => {
    switch (el.type) {
      case TYPE.literal:
        return [el.value];
      case TYPE.select:
      case TYPE.plural:
        return Object.values(el.options).flatMap((option) => literalText(option.value));
      case TYPE.tag:
        return literalText(el.children);
      default:
        return [];
    }
  });
}

/** Words of four or more letters in the literal text of a message, lowercased in the Turkish locale. */
function literalWords(message: string): Set<string> {
  const words = literalText(parse(message)).join(" ").match(/\p{L}+/gu) ?? [];
  return new Set(words.filter((w) => w.length >= 4).map(TURKISH_LOWER));
}

/** Every 4+ letter word a Turkish value shares with its English value, as [key, word, identical]. */
function sharedPairs(): [string, string, boolean][] {
  const pairs: [string, string, boolean][] = [];
  for (const ns of NAMESPACES) {
    for (const [key, en] of leaves(english[ns])) {
      const tr = valueOf(turkish[ns], key) ?? "";
      if (!en) continue;
      const enWords = literalWords(en);
      for (const word of literalWords(tr)) {
        if (enWords.has(word)) pairs.push([`${ns}.${key}`, word, tr === en]);
      }
    }
  }
  return pairs;
}

/**
 * ICU structure of a message as a sorted list of structural elements: each argument, number, date and time with its
 * name, each select and plural with its selectors, each `#` tagged with the branch it sits in, and each tag with its
 * children. Literal text is not part of the structure.
 */
function structure(nodes: MessageFormatElement[], branch = "root"): string[] {
  return nodes.flatMap((el): string[] => {
    switch (el.type) {
      case TYPE.literal:
        return [];
      case TYPE.argument:
        return [`argument:${el.value}@${branch}`];
      case TYPE.number:
        return [`number:${el.value}@${branch}`];
      case TYPE.date:
        return [`date:${el.value}@${branch}`];
      case TYPE.time:
        return [`time:${el.value}@${branch}`];
      case TYPE.pound:
        return [`#@${branch}`];
      case TYPE.select: {
        const keys = Object.keys(el.options).sort();
        return [
          `select:${el.value}:${keys.join(",")}@${branch}`,
          ...keys.flatMap((k) => structure(el.options[k].value, `${branch}/${el.value}=${k}`)),
        ];
      }
      case TYPE.plural: {
        const keys = Object.keys(el.options).sort();
        const offset = el.offset ? `:offset=${el.offset}` : "";
        return [
          `plural:${el.value}:${keys.join(",")}${offset}@${branch}`,
          ...keys.flatMap((k) => structure(el.options[k].value, `${branch}/${el.value}=${k}`)),
        ];
      }
      case TYPE.tag:
        return [`tag:${el.value}@${branch}`, ...structure(el.children, `${branch}/<${el.value}>`)];
      default:
        return [];
    }
  });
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
  // Rich-text tags take a formatter, not a value: pass each one through unchanged.
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) {
    values[m[1]] = (chunks: unknown) => chunks;
  }
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: PartCNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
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

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));
afterEach(() => cleanup());

describe("(a) the Turkish part C catalogues match English's keys and order", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as English`, () => {
      expect(leaves(turkish[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }

  it("LOADERS.tr registers a loader for each part C namespace", () => {
    expect(Object.keys(LOADERS.tr ?? {})).toEqual(expect.arrayContaining(NAMESPACES));
  });
});

describe("(b) ICU structure matches English, read with @formatjs/icu-messageformat-parser", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every value parses and has the same structure as English, key by key`, () => {
      const problems: string[] = [];
      for (const [key, en] of leaves(english[ns])) {
        const tr = valueOf(turkish[ns], key) ?? "";
        let enStructure: string[];
        let trStructure: string[];
        try {
          enStructure = structure(parse(en));
        } catch (e) {
          problems.push(`${key}: English does not parse (${(e as Error).message})`);
          continue;
        }
        try {
          trStructure = structure(parse(tr));
        } catch (e) {
          problems.push(`${key}: Turkish does not parse (${(e as Error).message})`);
          continue;
        }
        if (JSON.stringify([...enStructure].sort()) !== JSON.stringify([...trStructure].sort())) {
          problems.push(`${key}: structure differs (en ${enStructure.join(" | ")} vs tr ${trStructure.join(" | ")})`);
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

describe("(c) values identical to English are exactly the IDENTICAL_OK keys", () => {
  it("every IDENTICAL_OK entry has a reason", () => {
    for (const [key, reason] of IDENTICAL_OK) expect(reason.length, key).toBeGreaterThan(0);
  });

  it("values identical to English are exactly the IDENTICAL_OK keys, both ways", () => {
    const identical: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value !== "" && valueOf(turkish[ns], key) === value) identical.push(`${ns}.${key}`);
      }
    }
    expect(identical.filter((k) => !IDENTICAL_OK.has(k))).toEqual([]);
    expect([...IDENTICAL_OK.keys()].filter((k) => !identical.includes(k))).toEqual([]);
  });

  it("English's intentionally empty keys stay empty", () => {
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value === "") expect(valueOf(turkish[ns], key), `${ns}.${key}`).toBe("");
      }
    }
  });
});

describe("(d) a shared word of four or more letters is allowed globally or for its key", () => {
  it("every LOANWORD_GLOBAL and LOANWORD_KEYED entry has a reason", () => {
    for (const [word, reason] of LOANWORD_GLOBAL) expect(reason.length, word).toBeGreaterThan(0);
    for (const [key, words] of LOANWORD_KEYED) {
      for (const [word, reason] of words) expect(reason.length, `${key}: ${word}`).toBeGreaterThan(0);
    }
  });

  it("every shared word in a Turkish value is in LOANWORD_GLOBAL or allowed for its key", () => {
    const offenders = sharedPairs()
      .filter(([key, word]) => !LOANWORD_GLOBAL.has(word) && !LOANWORD_KEYED.get(key)?.has(word))
      .map(([key, word]) => `${key}: ${word}`);
    expect(offenders).toEqual([]);
  });

  it("every allowance is used by a value, so the lists cannot go stale", () => {
    const pairs = sharedPairs();
    const usedWords = new Set(pairs.map(([, word]) => word));
    expect([...LOANWORD_GLOBAL.keys()].filter((w) => !usedWords.has(w))).toEqual([]);
    const stale: string[] = [];
    for (const [key, words] of LOANWORD_KEYED) {
      for (const word of words.keys()) {
        if (!pairs.some(([k, w]) => k === key && w === word)) stale.push(`${key}: ${word}`);
      }
    }
    expect(stale).toEqual([]);
  });
});

describe("(e) no placeholder text, and the coordinator's retired terms do not come back", () => {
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

  it("no retired term appears in any Turkish value", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(turkish[ns])) {
        for (const [pattern, why] of RETIRED_TERMS) {
          if (pattern.test(value)) hits.push(`${ns}.${key}: ${why}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("(f) every Turkish part C key renders through useT", () => {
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
        // An English render is only allowed for the IDENTICAL_OK keys.
        if (source !== "" && tr === source) expect(IDENTICAL_OK.has(`${ns}.${key}`), key).toBe(true);
      }
    });
  }
});

describe("(g) the shipment record tabs and the print gallery render in Turkish", () => {
  afterEach(() => {
    setApiMode("mock");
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

  it("the print gallery heading is Yazdırma düzenleri, the invoice card is Ticari fatura, and no English label is left", async () => {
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

  it("the commercial invoice print labels resolve in Turkish once the tr print catalogue is merged over English", () => {
    const merged = mergeMessages(PRINT_CATALOGUES.en, trPrint as unknown as Messages);
    const t = createTranslator({ locale: "tr", messages: merged, onError: () => {}, getMessageFallback: ({ key }) => key }) as unknown as (key: string) => string;
    expect(t("doc.label.shipper")).toBe("Gönderici");
    expect(t("doc.label.consignee")).toBe("Alıcı");
    expect(t("kinds.commercial-invoice")).toBe("Ticari fatura");
    // The sample the print gallery opens for a commercial invoice exists, so the layout has data to lay out.
    expect(findSample("commercial-invoice", "ci-in-sa-0047")).toBeDefined();
  });
});

describe("AC3 the commercial invoice renders in Turkish", () => {
  it("renders ci-in-sa-0047 with the tr print catalogue in the zh slot and no English labels", () => {
    const sample = findSample("commercial-invoice", "ci-in-sa-0047");
    if (!sample) throw new Error("sample ci-in-sa-0047 is missing");
    const { container } = render(<PrintDocument data={sample.data} lang="zh" paper="A4" id="ci-in-sa-0047" />);
    expect(container.querySelector("h1")).toHaveTextContent("Ticari fatura");
    const text = container.textContent ?? "";
    // This layout prints the exporter block without a "Gönderici" label, so the buyer and notify labels carry the check.
    expect(text).toContain("Alıcı");
    expect(text).toContain("Notify (ihbar tarafı)");
    for (const english of ["Commercial invoice", "Shipper", "Consignee", "Notify party", "Bill of lading", "Marks and numbers"]) {
      expect(text, english).not.toContain(english);
    }
  });
});
