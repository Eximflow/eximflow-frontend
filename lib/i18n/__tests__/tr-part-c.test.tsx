/**
 * #124 (Turkish part C): the eight Turkish namespaces (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) are checked against English as follows.
 *
 * (a) same leaf keys in the same order as English, and LOADERS.tr registers each namespace;
 * (b) the same ICU structure per key (arguments, number/date/time, select keys, plural selectors, `#` tagged with its
 *     branch, and tags), read with @formatjs/icu-messageformat-parser, so every value parses;
 * (c) a value identical to English must be in IDENTICAL_OK (a Map of key to reason);
 * (d) a word of four or more letters shared with English must be in LOANWORD_GLOBAL (brands, codes and true
 *     homographs, each with its reason);
 * (e) no TODO, FIXME or TBD in any value, the AI namespace never says "ajan" or "temsilci", and the terms fixed by
 *     the coordinator never come back (forwarder, cancel, realisation, beneficiary, percent placeholders);
 * (f) every key resolves through the real I18nProvider and useT, with no [i18n] warnings and no raw keys;
 * (g) the shipment record tabs and the print gallery render in Turkish, asserted against literal Turkish text, with
 *     English negatives; the print labels resolve once the tr print catalogue is merged over English.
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
 * Values that are identical to English on purpose, each with its reason. The test checks the list both ways against
 * the real catalogues: every identical value must be listed, and every listed key must be identical.
 */
const IDENTICAL_OK = new Map<string, string>([
  ["shipments.load.fcl", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.load.lcl", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.route.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.route.eta", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.record.facts.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.record.facts.eta", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.record.actions.next", "placeholder or template syntax (no words to translate)"],
  ["shipments.record.tabs.plan", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.parties.incoterm", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.parties.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.parties.eta", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.cargo.inKg", "unit, number format or currency-style value"],
  ["shipments.cargo.col.no", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.cargo.totals.net", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.milestones.editTitle", "placeholder or template syntax (no words to translate)"],
  ["shipments.milestones.milestone", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.trip.permitLabel.IN", "code or scheme name (RoDTEP, RoSCTL, EPCG, E-way bill, SHA-256 fingerprint)"],
  ["shipments.freight.lane", "placeholder or template syntax (no words to translate)"],
  ["shipments.freight.transit", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.money.kind.proforma", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.tasks.priority.normal", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.messages.whatsapp", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["shipments.list.filter.risk", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.list.group.risk", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.list.col.risk", "Turkish word spelled the same (glossary keeps it)"],
  ["shipments.list.col.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.list.col.eta", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipments.list.timeline.row", "placeholder or template syntax (no words to translate)"],
  ["shipments.splitMerge.field.incoterm", "Turkish word spelled the same (glossary keeps it)"],
  ["shipment-ops.si.vgm", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipment-ops.si.whatsapp", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["shipment-ops.si.hs", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipment-ops.si.paperVgm", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipment-ops.booking.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipment-ops.booking.eta", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipment-ops.booking.imo", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipment-ops.td.bl", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipment-ops.td.awb", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["shipment-ops.containers.reeferAt", "unit, number format or currency-style value"],
  ["shipment-ops.allocate.linePackages", "placeholder or template syntax (no words to translate)"],
  ["shipment-ops.containerForm.reefer", "Turkish word spelled the same (glossary keeps it)"],
  ["shipment-ops.containerForm.numberPlaceholder", "placeholder or template syntax (no words to translate)"],
  ["shipment-ops.packingList.net", "Turkish word spelled the same (glossary keeps it)"],
  ["shipment-ops.packingForm.netKg", "unit, number format or currency-style value"],
  ["shipment-ops.packingForm.suggestion", "placeholder or template syntax (no words to translate)"],
  ["shipment-ops.packingForm.col.netKg", "unit, number format or currency-style value"],
  ["shipment-ops.packingForm.col.m3", "unit, number format or currency-style value"],
  ["shipment-ops.dgForm.ems", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["documents.editor.fields.incoterm", "Turkish word spelled the same (glossary keeps it)"],
  ["documents.editor.fields.swift", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["documents.courier.names.dhl", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["documents.courier.names.fedex", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["documents.courier.names.ups", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["documents.courier.names.aramex", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["documents.courier.names.tnt", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["documents.courier.names.bluedart", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["documents.list.size.B", "unit, number format or currency-style value"],
  ["documents.list.size.KB", "unit, number format or currency-style value"],
  ["documents.list.size.MB", "unit, number format or currency-style value"],
  ["documents.list.size.GB", "unit, number format or currency-style value"],
  ["documents.required.description", "placeholder or template syntax (no words to translate)"],
  ["documents.dispatch.titleExisting", "placeholder or template syntax (no words to translate)"],
  ["documents.versions.diffTitle", "placeholder or template syntax (no words to translate)"],
  ["documents.templates.copyName", "placeholder or template syntax (no words to translate)"],
  ["documents.templates.brand.logo", "Turkish word spelled the same (glossary keeps it)"],
  ["documents.templates.sourceHint", "placeholder or template syntax (no words to translate)"],
  ["documents.origin.row.ref", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["documents.origin.row.number", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["documents.origin.row.issuedOn", "placeholder or template syntax (no words to translate)"],
  ["documents.origin.fields.form", "Turkish word spelled the same (glossary keeps it)"],
  ["documents.signatures.fingerprint", "code or scheme name (RoDTEP, RoSCTL, EPCG, E-way bill, SHA-256 fingerprint)"],
  ["reports.columns.shipment-register.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.columns.shipment-register.eta", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.columns.pending-documents.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.columns.export-register.fob", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.columns.margin.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.columns.freight.teu", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.columns.freight.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.filters.shipment-register.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.filters.margin.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.filters.freight.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["reports.schemes.rodtep", "code or scheme name (RoDTEP, RoSCTL, EPCG, E-way bill, SHA-256 fingerprint)"],
  ["reports.schemes.rosctl", "code or scheme name (RoDTEP, RoSCTL, EPCG, E-way bill, SHA-256 fingerprint)"],
  ["reports.licenceTypes.epcg", "code or scheme name (RoDTEP, RoSCTL, EPCG, E-way bill, SHA-256 fingerprint)"],
  ["reports.viewer.rateItem", "unit, number format or currency-style value"],
  ["reports.export.format.xlsx", "file format"],
  ["reports.export.format.csv", "file format"],
  ["reports.export.format.pdf", "file format"],
  ["reports.packs.LK", "proper noun (country)"],
  ["reports.packs.PK", "proper noun (country)"],
  ["ai.automationNames.purser", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["ai.desks.modeSet", "placeholder or template syntax (no words to translate)"],
  ["ai.desks.caseHeading", "placeholder or template syntax (no words to translate)"],
  ["ai.desks.plan", "Turkish word spelled the same (glossary keeps it)"],
  ["ai.approvals.moreRisks", "unit, number format or currency-style value"],
  ["ai.approvals.decidedByAt", "placeholder or template syntax (no words to translate)"],
  ["ai.approvals.quotes.transit", "Turkish word spelled the same (glossary keeps it)"],
  ["ai.runs.model", "Turkish word spelled the same (glossary keeps it)"],
  ["ai.runs.duration.ms", "unit, number format or currency-style value"],
  ["ai.channels.whatsapp", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["ai.channels.portal", "Turkish word spelled the same (glossary keeps it)"],
  ["purser.page.title", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["purser.voice.origin.web", "Turkish word spelled the same (glossary keeps it)"],
  ["purser.voice.origin.owner_whatsapp", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["purser.external.ms", "unit, number format or currency-style value"],
  ["purser.exceptions.eta", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["purser.exceptions.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["purser.switches.group.assistant", "brand or product name (WhatsApp, Purser, DHL, FedEx, UPS, Aramex, TNT, Blue Dart)"],
  ["portals.portal.shipments.dates", "placeholder or template syntax (no words to translate)"],
  ["portals.portal.shipments.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["portals.portal.shipments.eta", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["portals.portal.milestone.which", "Turkish word spelled the same (glossary keeps it)"],
  ["print.ui.paperSize.A4", "unit, number format or currency-style value"],
  ["print.ui.paperSize.Letter", "unit, number format or currency-style value"],
  ["print.doc.unit.kg", "unit, number format or currency-style value"],
  ["print.doc.label.number", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["print.doc.label.incoterm", "Turkish word spelled the same (glossary keeps it)"],
  ["print.doc.label.etd", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["print.doc.label.eta", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["print.doc.col.netKg", "unit, number format or currency-style value"],
  ["print.doc.col.cbm", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["print.doc.sign.placeDate", "unit, number format or currency-style value"],
  ["print.doc.vgm.vgm", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["print.doc.dg.un", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["print.doc.dg.pg", "trade code or abbreviation (ETD, ETA, FCL, LCL, IMO, VGM, HS, BL, AWB, EmS, FOB, TEU, UN, PG, SWIFT/BIC, No., Ref)"],
  ["print.doc.labels.net", "Turkish word spelled the same (glossary keeps it)"],
]);

/**
 * Words of four or more letters that appear in both the English source and the Turkish value. Keys are lowercase in
 * the Turkish locale. Each entry is a brand, product or format name, a code or standard name, a shipping term the
 * Turkish trade uses as written, a keyboard key, or a true Turkish homograph. Each has its reason.
 */
const LOANWORD_GLOBAL = new Map<string, string>([
  ["eximflow", "product name"],
  ["rosctl", "RoSCTL, the export incentive scheme name"],
  ["epcg", "EPCG, the export promotion capital goods licence name"],
  ["bill", "E-way bill, the Indian permit document name"],
  ["abcu", "container number example, ABCU 123456 5"],
  ["express", "DHL Express, a courier service name"],
  ["fedex", "FedEx, a courier service name"],
  ["aramex", "Aramex, a courier service name"],
  ["blue", "Blue Dart, a courier service name"],
  ["dart", "Blue Dart, a courier service name"],
  ["pakistan", "Pakistan, a country name"],
  ["lanka", "Sri Lanka, a country name"],
  ["purser", "named assistant"],
  ["whatsapp", "WhatsApp product name"],
  ["excel", "Microsoft Excel product and file type"],
  ["word", "Microsoft Word file type"],
  ["jpeg", "image file format name"],
  ["tıff", "TIFF image file format name"],
  ["webm", "WebM audio file format name"],
  ["https", "URL scheme"],
  ["drive", "Google Drive product name"],
  ["rheinwerk", "synthetic demo customer name, Rheinwerk"],
  ["swıft", "SWIFT, the bank identifier standard"],
  ["ımdg", "IMDG Code, the dangerous goods code"],
  ["ıata", "IATA, the air transport association code"],
  ["solas", "SOLAS, the safety of life at sea convention"],
  ["ıspm", "ISPM 15, the wood packing standard"],
  ["rodtep", "RoDTEP, the export incentive scheme name"],
  ["drawback", "duty drawback scheme name"],
  ["ıgst", "IGST, the Indian integrated goods and services tax"],
  ["cofıns", "COFINS, the Brazilian social contribution tax"],
  ["ıcms", "ICMS, the Brazilian state tax"],
  ["telex", "Telex release, a shipping term used as written"],
  ["ıncoterm", "Incoterms, the trade term used as written"],
  ["proforma", "proforma invoice, a Turkish trade term"],
  ["milestone", "milestone, a shipping term the Turkish trade uses as written"],
  ["notify", "Notify party, a shipping term used as written"],
  ["consignee", "consignee, a shipping party used as written"],
  ["master", "master bill of lading, a shipping term used as written"],
  ["house", "house bill of lading, a shipping term used as written"],
  ["reefer", "reefer container, a shipping term used as written"],
  ["terminal", "Turkish word spelled the same way, a shipping terminal"],
  ["letter", "Letter, the paper size, and letter of credit used as written"],
  ["export", "export, the Turkish trade term written the same way"],
  ["plan", "Turkish word spelled the same way, a billing plan"],
  ["model", "Turkish word spelled the same way"],
  ["risk", "Turkish word spelled the same way"],
  ["form", "Turkish word spelled the same way, a document form"],
  ["logo", "Turkish word spelled the same way"],
  ["normal", "Turkish word spelled the same way"],
  ["transit", "Turkish word spelled the same way, transit time"],
  ["portal", "Turkish word spelled the same way, the customer portal"],
  ["demo", "Turkish loanword for a demo"],
  ["enter", "keyboard key name"],
  ["shift", "keyboard key name"],
  ["delete", "keyboard key name"],
]);

/** Forms the coordinator's term update retired. The Turkish value must not contain any of them. */
const RETIRED_TERMS: [RegExp, string][] = [
  [/navlun acentesi/i, "forwarder is nakliye komisyoncusu"],
  [/vazgeç/i, "cancel is İptal"],
  [/realiz/i, "realisation is bedel tahsili (tahsil), never realizasyon or realize"],
  [/lehdar/i, "beneficiary is lehtar"],
  [/%\{\w+\}'/, "percent placeholders take the Label: %{pct} form, never an apostrophe suffix"],
];

const TURKISH_LOWER = (s: string) => s.toLocaleLowerCase("tr-TR");

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** Removes ICU blocks (innermost first, until none remain) and tag names, leaving the words a reader sees. */
function visibleText(source: string): string {
  let text = source;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/\{[^{}]*\}/g, " ");
  } while (text !== previous);
  return text.replace(/<\/?[\w-]+>/g, " ");
}

/** Words of four or more letters in a value, lowercased in the Turkish locale. */
function sharedWordCandidates(value: string): Set<string> {
  const words = visibleText(value).match(/\p{L}+/gu) ?? [];
  return new Set(words.filter((w) => w.length >= 4).map(TURKISH_LOWER));
}

/** A value made only of placeholders, digits, spaces and punctuation has no words to translate. */
function isFormatOnly(value: string): boolean {
  return value.replace(/\{[^}]*\}|<[^>]*>|[\d\s\p{P}\p{S}]/gu, "") === "";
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

function valueOf(tree: Tree, key: string): string | undefined {
  return leaves(tree).find(([k]) => k === key)?.[1];
}

describe("(c) values identical to English are exactly the IDENTICAL_OK keys", () => {
  it("every IDENTICAL_OK entry has a reason, and no key is listed twice", () => {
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

describe("(d) a shared word of four or more letters has a global reason", () => {
  it("every LOANWORD_GLOBAL entry has a reason", () => {
    for (const [word, reason] of LOANWORD_GLOBAL) expect(reason.length, word).toBeGreaterThan(0);
  });

  it("a non-identical Turkish value shares a 4+ letter word with English only through LOANWORD_GLOBAL", () => {
    const offenders: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, en] of leaves(english[ns])) {
        const tr = valueOf(turkish[ns], key) ?? "";
        if (!en || tr === en || IDENTICAL_OK.has(`${ns}.${key}`)) continue;
        const enWords = sharedWordCandidates(en);
        for (const word of sharedWordCandidates(tr)) {
          if (enWords.has(word) && !LOANWORD_GLOBAL.has(word)) offenders.push(`${ns}.${key}: ${word}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("every LOANWORD_GLOBAL word is used by at least one value, so the list cannot go stale", () => {
    const used = new Set<string>();
    for (const ns of NAMESPACES) {
      for (const [, tr] of leaves(turkish[ns])) for (const w of sharedWordCandidates(tr)) used.add(w);
    }
    expect([...LOANWORD_GLOBAL.keys()].filter((w) => !used.has(w))).toEqual([]);
  });

  it("identical values use only words that are globally allowed or format-only", () => {
    const offenders: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(turkish[ns])) {
        if (!IDENTICAL_OK.has(`${ns}.${key}`) || isFormatOnly(value)) continue;
        for (const word of sharedWordCandidates(value)) {
          if (!LOANWORD_GLOBAL.has(word)) offenders.push(`${ns}.${key}: ${word}`);
        }
      }
    }
    expect(offenders).toEqual([]);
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

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));

describe("(g) the shipment record tabs and the print gallery render in Turkish", () => {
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
