/**
 * Indonesian (id) part C: the eight id catalogues (shipments, shipment-ops, documents, reports, ai, purser, portals, print).
 * Each key matches English in key set and order, ICU structure, plural selectors with `#` per branch, and tags. No value is
 * empty or unfinished, and none says "agen". Every value equal to English is listed in IDENTICAL_OK with a reason; every
 * Latin word in an identical value is a listed code, unit, brand or loanword. A translated value may not keep an English
 * word from its own English source. Every key resolves through useT with no [i18n] warning, LOADERS.id has the eight
 * namespaces, and the shipment record header, the commercial invoice and the print gallery render in Indonesian.
 */
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { PrintGalleryScreen } from "@/components/print/print-gallery-screen";
import { PrintDocument } from "@/components/print/print-document";
import { findSample } from "@/lib/print/samples";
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

// The print layout reads its labels from the zh slot for lang="zh"; the id catalogue is mounted there so the commercial
// invoice renders in Indonesian (DOC_LANGS in lib/print/i18n.ts does not list id).
vi.mock("@/messages/zh-Hans/print.json", async () => await import("@/messages/id/print.json"));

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
const PART_C = [...NAMESPACES];

/**
 * Dotted keys (namespace-relative) whose Indonesian value equals English, each with the reason it is kept: a code, unit,
 * brand, file format, or a loanword in common Indonesian use. Any other identical value fails the test until it is added here.
 */
const IDENTICAL_OK: Record<string, string> = {
  "shipments.load.fcl": "code, unit, brand or file format kept as is",
  "shipments.load.lcl": "code, unit, brand or file format kept as is",
  "shipments.route.etd": "code, unit, brand or file format kept as is",
  "shipments.route.eta": "code, unit, brand or file format kept as is",
  "shipments.record.facts.etd": "code, unit, brand or file format kept as is",
  "shipments.record.facts.eta": "code, unit, brand or file format kept as is",
  "shipments.record.actions.next": "placeholders only",
  "shipments.parties.forwarder": "loanword in common Indonesian use",
  "shipments.parties.incoterm": "code, unit, brand or file format kept as is",
  "shipments.parties.etd": "code, unit, brand or file format kept as is",
  "shipments.parties.eta": "code, unit, brand or file format kept as is",
  "shipments.cargo.inKg": "code, unit, brand or file format kept as is",
  "shipments.cargo.col.no": "placeholders only",
  "shipments.cargo.col.volume": "loanword in common Indonesian use",
  "shipments.cargo.totals.volume": "loanword in common Indonesian use",
  "shipments.milestones.editTitle": "placeholders only",
  "shipments.trip.status": "loanword in common Indonesian use",
  "shipments.share.label": "loanword in common Indonesian use",
  "shipments.plan.digest.label": "loanword in common Indonesian use",
  "shipments.tracking.source.ai": "code, unit, brand or file format kept as is",
  "shipments.tracking.freeKind.demurrage": "loanword in common Indonesian use",
  "shipments.tracking.planner.recipient.quote_provider": "loanword in common Indonesian use",
  "shipments.freight.lane": "placeholders only",
  "shipments.freight.forwarder": "loanword in common Indonesian use",
  "shipments.freight.basisLabel.per_bl": "loanword in common Indonesian use",
  "shipments.money.col.status": "loanword in common Indonesian use",
  "shipments.tasks.priority.normal": "loanword in common Indonesian use",
  "shipments.messages.email": "loanword in common Indonesian use",
  "shipments.messages.whatsapp": "code, unit, brand or file format kept as is",
  "shipments.list.col.tracks": "loanword in common Indonesian use",
  "shipments.list.col.etd": "code, unit, brand or file format kept as is",
  "shipments.list.col.eta": "code, unit, brand or file format kept as is",
  "shipments.list.timeline.row": "placeholders only",
  "shipments.splitMerge.field.incoterm": "code, unit, brand or file format kept as is",
  "shipment-ops.si.paneForm": "loanword in common Indonesian use",
  "shipment-ops.si.vgm": "code, unit, brand or file format kept as is",
  "shipment-ops.si.email": "loanword in common Indonesian use",
  "shipment-ops.si.whatsapp": "code, unit, brand or file format kept as is",
  "shipment-ops.si.hs": "code, unit, brand or file format kept as is",
  "shipment-ops.si.paperVgm": "code, unit, brand or file format kept as is",
  "shipment-ops.booking.forwarder": "loanword in common Indonesian use",
  "shipment-ops.booking.etd": "code, unit, brand or file format kept as is",
  "shipment-ops.booking.eta": "code, unit, brand or file format kept as is",
  "shipment-ops.booking.imo": "code, unit, brand or file format kept as is",
  "shipment-ops.bookingForm.forwarder": "loanword in common Indonesian use",
  "shipment-ops.bookingForm.status": "loanword in common Indonesian use",
  "shipment-ops.td.bl": "code, unit, brand or file format kept as is",
  "shipment-ops.td.awb": "code, unit, brand or file format kept as is",
  "shipment-ops.containers.reeferAt": "code, unit, brand or file format kept as is",
  "shipment-ops.containers.volume": "loanword in common Indonesian use",
  "shipment-ops.allocation.status": "loanword in common Indonesian use",
  "shipment-ops.allocate.linePackages": "placeholders only",
  "shipment-ops.containerForm.numberPlaceholder": "code, unit, brand or file format kept as is",
  "shipment-ops.packingForm.m3": "loanword in common Indonesian use",
  "shipment-ops.packingForm.suggestion": "placeholders only",
  "shipment-ops.packingForm.col.batch": "loanword in common Indonesian use",
  "shipment-ops.packingForm.col.m3": "placeholders only",
  "shipment-ops.packingForm.volume": "loanword in common Indonesian use",
  "shipment-ops.dgForm.ems": "code, unit, brand or file format kept as is",
  "shipment-ops.loadPlan.volume": "loanword in common Indonesian use",
  "documents.editor.data": "loanword in common Indonesian use",
  "documents.editor.sectionsList.bank": "loanword in common Indonesian use",
  "documents.editor.fields.incoterm": "code, unit, brand or file format kept as is",
  "documents.editor.fields.bankName": "loanword in common Indonesian use",
  "documents.editor.fields.swift": "code, unit, brand or file format kept as is",
  "documents.upload.categories.internal": "loanword in common Indonesian use",
  "documents.sets.screen.channels.email": "loanword in common Indonesian use",
  "documents.sets.screen.sendResultStatus": "loanword in common Indonesian use",
  "documents.courier.names.dhl": "placeholders only",
  "documents.courier.names.fedex": "code, unit, brand or file format kept as is",
  "documents.courier.names.ups": "code, unit, brand or file format kept as is",
  "documents.courier.names.aramex": "code, unit, brand or file format kept as is",
  "documents.courier.names.tnt": "code, unit, brand or file format kept as is",
  "documents.courier.names.bluedart": "placeholders only",
  "documents.list.fields.status": "loanword in common Indonesian use",
  "documents.list.cols.status": "loanword in common Indonesian use",
  "documents.list.size.B": "placeholders only",
  "documents.list.size.KB": "code, unit, brand or file format kept as is",
  "documents.list.size.MB": "code, unit, brand or file format kept as is",
  "documents.list.size.GB": "code, unit, brand or file format kept as is",
  "documents.required.description": "placeholders only",
  "documents.dispatch.titleExisting": "placeholders only",
  "documents.viewer.tabs.data": "loanword in common Indonesian use",
  "documents.versions.diffTitle": "placeholders only",
  "documents.templates.copyName": "placeholders only",
  "documents.templates.brand.logo": "loanword in common Indonesian use",
  "documents.templates.sourceHint": "code, unit, brand or file format kept as is",
  "documents.origin.row.ref": "code, unit, brand or file format kept as is",
  "documents.origin.row.number": "code, unit, brand or file format kept as is",
  "documents.origin.row.issuedOn": "placeholders only",
  "documents.signatures.fingerprint": "code, unit, brand or file format kept as is",
  "documents.legalisation.kind.apostille": "loanword in common Indonesian use",
  "reports.columns.order-book.status": "loanword in common Indonesian use",
  "reports.columns.shipment-register.etd": "code, unit, brand or file format kept as is",
  "reports.columns.shipment-register.eta": "code, unit, brand or file format kept as is",
  "reports.columns.pending-documents.status": "loanword in common Indonesian use",
  "reports.columns.pending-documents.etd": "code, unit, brand or file format kept as is",
  "reports.columns.realisation.status": "loanword in common Indonesian use",
  "reports.columns.incentives.status": "loanword in common Indonesian use",
  "reports.columns.export-register.fob": "code, unit, brand or file format kept as is",
  "reports.columns.lc.status": "loanword in common Indonesian use",
  "reports.columns.margin.etd": "code, unit, brand or file format kept as is",
  "reports.columns.freight.forwarder": "loanword in common Indonesian use",
  "reports.columns.freight.teu": "code, unit, brand or file format kept as is",
  "reports.columns.freight.per_teu_base": "code or loanword kept as is",
  "reports.columns.freight.etd": "code, unit, brand or file format kept as is",
  "reports.columns.licences.status": "loanword in common Indonesian use",
  "reports.filters.order-book.status": "loanword in common Indonesian use",
  "reports.filters.shipment-register.etd": "code, unit, brand or file format kept as is",
  "reports.filters.pending-documents.status": "loanword in common Indonesian use",
  "reports.filters.realisation.status": "loanword in common Indonesian use",
  "reports.filters.incentives.status": "loanword in common Indonesian use",
  "reports.filters.lc.status": "loanword in common Indonesian use",
  "reports.filters.margin.etd": "code, unit, brand or file format kept as is",
  "reports.filters.freight.etd": "code, unit, brand or file format kept as is",
  "reports.filters.freight.forwarder": "loanword in common Indonesian use",
  "reports.filters.licences.status": "loanword in common Indonesian use",
  "reports.groupBy.pending-documents.status": "loanword in common Indonesian use",
  "reports.groupBy.realisation.status": "loanword in common Indonesian use",
  "reports.groupBy.incentives.status": "loanword in common Indonesian use",
  "reports.groupBy.lc.status": "loanword in common Indonesian use",
  "reports.groupBy.freight.forwarder": "loanword in common Indonesian use",
  "reports.groupBy.licences.status": "loanword in common Indonesian use",
  "reports.schemes.rodtep": "code, unit, brand or file format kept as is",
  "reports.schemes.rosctl": "code, unit, brand or file format kept as is",
  "reports.licenceTypes.advance_authorisation": "placeholders only",
  "reports.licenceTypes.epcg": "code, unit, brand or file format kept as is",
  "reports.viewer.subtotal": "loanword in common Indonesian use",
  "reports.viewer.rateItem": "placeholders only",
  "reports.export.format.xlsx": "code, unit, brand or file format kept as is",
  "reports.export.format.csv": "code, unit, brand or file format kept as is",
  "reports.export.format.pdf": "code, unit, brand or file format kept as is",
  "reports.schedule.cols.status": "loanword in common Indonesian use",
  "reports.packs.IN": "loanword in common Indonesian use",
  "reports.packs.BD": "loanword in common Indonesian use",
  "reports.packs.LK": "placeholders only",
  "reports.packs.PK": "loanword in common Indonesian use",
  "reports.packs.NG": "loanword in common Indonesian use",
  "reports.rates.bank": "loanword in common Indonesian use",
  "reports.rates.manual": "loanword in common Indonesian use",
  "ai.recipientClasses.other": "loanword in common Indonesian use",
  "ai.automationNames.purser": "code, unit, brand or file format kept as is",
  "ai.desks.modeSet": "placeholders only",
  "ai.desks.caseHeading": "placeholders only",
  "ai.approvals.moreRisks": "placeholders only",
  "ai.approvals.decidedByAt": "placeholders only",
  "ai.approvals.quotes.provider": "loanword in common Indonesian use",
  "ai.runs.model": "loanword in common Indonesian use",
  "ai.runs.prompt": "loanword in common Indonesian use",
  "ai.runs.filters.status": "loanword in common Indonesian use",
  "ai.runs.filters.mode": "loanword in common Indonesian use",
  "ai.runs.callStatuses.succeeded": "code, unit, brand or file format kept as is",
  "ai.channels.email": "loanword in common Indonesian use",
  "ai.channels.whatsapp": "code, unit, brand or file format kept as is",
  "ai.channels.portal": "loanword in common Indonesian use",
  "purser.page.title": "code, unit, brand or file format kept as is",
  "purser.voice.origin.web": "loanword in common Indonesian use",
  "purser.voice.origin.owner_whatsapp": "code, unit, brand or file format kept as is",
  "purser.voice.col.status": "loanword in common Indonesian use",
  "purser.regwatch.kind.parameter": "loanword in common Indonesian use",
  "purser.regwatch.sourceCol.kind": "loanword in common Indonesian use",
  "purser.regwatch.statusFilter": "loanword in common Indonesian use",
  "purser.external.logStatus.ok": "code, unit, brand or file format kept as is",
  "purser.external.role.forwarder": "loanword in common Indonesian use",
  "purser.external.role.freight_forwarder": "loanword in common Indonesian use",
  "purser.external.memberRole.admin": "loanword in common Indonesian use",
  "purser.exceptions.eta": "code, unit, brand or file format kept as is",
  "purser.exceptions.etd": "code, unit, brand or file format kept as is",
  "purser.switches.group.assistant": "code, unit, brand or file format kept as is",
  "portals.share.col.status": "loanword in common Indonesian use",
  "portals.portal.kind.forwarder": "loanword in common Indonesian use",
  "portals.portal.shipments.dates": "code, unit, brand or file format kept as is",
  "portals.portal.shipments.etd": "code, unit, brand or file format kept as is",
  "portals.portal.shipments.eta": "code, unit, brand or file format kept as is",
  "portals.portal.invoices.status": "loanword in common Indonesian use",
  "portals.people.email": "loanword in common Indonesian use",
  "portals.people.lang.hi": "loanword in common Indonesian use",
  "portals.people.status": "loanword in common Indonesian use",
  "print.ui.group.bank": "loanword in common Indonesian use",
  "print.ui.paperSize.A4": "placeholders only",
  "print.ui.paperSize.Letter": "code, unit, brand or file format kept as is",
  "print.doc.unit.kg": "code, unit, brand or file format kept as is",
  "print.doc.label.number": "code, unit, brand or file format kept as is",
  "print.doc.label.incoterm": "code, unit, brand or file format kept as is",
  "print.doc.label.etd": "code, unit, brand or file format kept as is",
  "print.doc.label.eta": "code, unit, brand or file format kept as is",
  "print.doc.col.batch": "loanword in common Indonesian use",
  "print.doc.col.cbm": "code, unit, brand or file format kept as is",
  "print.doc.total.subtotal": "loanword in common Indonesian use",
  "print.doc.bank.bank": "loanword in common Indonesian use",
  "print.doc.sign.placeDate": "placeholders only",
  "print.doc.vgm.vgm": "code, unit, brand or file format kept as is",
  "print.doc.boe.tenor": "loanword in common Indonesian use",
  "print.doc.dg.pg": "code, unit, brand or file format kept as is",
  "print.doc.coa.parameter": "loanword in common Indonesian use",
};

/** Latin codes, units, brands and abbreviations that Indonesian readers keep as they are (translation guide section 3). */
const SHARED_WORDS: Record<string, string> = {
  "FCL": "container load code",
  "LCL": "container load code",
  "ETD": "estimated departure code",
  "ETA": "estimated arrival code",
  "FOB": "Incoterm price code",
  "TEU": "container unit",
  "HS": "tariff code",
  "VGM": "verified gross mass code",
  "IMO": "IMO code",
  "BL": "bill of lading code",
  "AWB": "air waybill code",
  "CBM": "cubic metre code",
  "SWIFT": "bank code standard",
  "BIC": "bank code standard",
  "PDF": "file format",
  "CSV": "file format",
  "XLSX": "file format",
  "Excel": "spreadsheet product",
  "JPEG": "file format",
  "TIFF": "file format",
  "PNG": "file format",
  "WebM": "file format",
  "MP3": "file format",
  "WAV": "file format",
  "OGG": "file format",
  "AAC": "file format",
  "AMR": "file format",
  "kg": "unit of weight",
  "KB": "unit of size",
  "MB": "unit of size",
  "GB": "unit of size",
  "A4": "paper size",
  "Letter": "paper size",
  "DHL": "carrier brand",
  "FedEx": "carrier brand",
  "UPS": "carrier brand",
  "Aramex": "carrier brand",
  "TNT": "carrier brand",
  "Blue": "carrier brand",
  "Dart": "carrier brand",
  "Express": "carrier brand",
  "RoDTEP": "export scheme code",
  "RoSCTL": "export scheme code",
  "EPCG": "licence code",
  "EOU": "licence scheme code (EOU / SEZ schemes)",
  "SEZ": "licence scheme code (EOU / SEZ schemes)",
  "IGST": "tax code",
  "COFINS": "tax code",
  "ICMS": "tax code",
  "LUT": "export declaration code",
  "KRA": "tax authority code",
  "PIN": "tax number code",
  "IMDG": "dangerous goods code",
  "IATA": "air transport code",
  "SOLAS": "safety convention code",
  "ISPM": "wood packing standard",
  "IRM": "inward remittance code used by Indian banks",
  "EDPMS": "the Reserve Bank of India export data system, a code",
  "EmS": "dangerous goods code",
  "PG": "packing group code",
  "ABCU": "container number prefix",
  "SHA": "hash standard code (SHA-256)",
  "WhatsApp": "messaging app brand",
  "EximFlow": "product name",
  "Purser": "assistant name, kept as the product term",
  "Reefer": "container type term",
  "USD": "currency code",
  "OK": "status word",
  "https": "web protocol",
  "Shift": "keyboard key",
  "Enter": "keyboard key",
  "Esc": "keyboard key",
  "Alt": "keyboard key",
  "Delete": "keyboard key",
  "Drive": "Google Drive brand",
  "Rheinwerk": "publisher name",
  "ICC": "publisher abbreviation",
  "UCP": "ICC rule code",
  "URC": "ICC rule code",
  "DG": "dangerous goods code",
  "DGD": "dangerous goods declaration code",
  "SI": "shipping instruction code",
  "PO": "purchase order code",
  "LC": "letter of credit code",
  "UN": "UN number code",
  "CSC": "safe container code",
  "SDS": "safety data sheet code",
  "CMR": "road consignment note code",
  "CIM": "rail consignment code",
  "LR": "lorry receipt code",
  "REX": "registered exporter number code",
  "CY": "container yard code",
  "HC": "high cube code",
  "ft": "unit of length",
  "lb": "unit of weight",
  "mm": "unit of length",
  "ISO": "standard code",
  "VI": "roman numeral",
  "II": "roman numeral",
  "III": "roman numeral",
  "PRN": "print layout code",
  "ARN": "application reference code",
  "CAS": "chemical abstracts code",
  "ADR": "road dangerous goods code",
  "KYC": "know your customer code",
  "CoA": "certificate of analysis code",
  "MCP": "protocol code",
  "TRN": "tax number code",
  "MST": "tax number code",
  "IPI": "tax code",
  "PIS": "tax code",
  "EC": "European Community code",
  "MP": "MP3 abbreviation",
  "vs": "versus abbreviation",
  "Remission": "tax term",
  "Duties": "tax term",
  "Taxes": "tax term",
  "Exported": "export term",
  "Products": "export term",
  "SWIFT/BIC": "bank code standard",
  "SHA-256": "hash standard",
  "Ref": "reference abbreviation",
  "No": "number abbreviation (No.)",
  "Incoterm": "Incoterm term",
  "AI": "artificial intelligence abbreviation",
  "value": "template keyword",
  "for": "template keyword",
  "if": "template keyword",
};

/** Loanwords and proper nouns in common Indonesian use, kept as they are. */
const LOANWORDS: Record<string, string> = {
  "Status": "status in common Indonesian use",
  "Data": "data in common Indonesian use",
  "Bank": "bank in common Indonesian use",
  "Forwarder": "forwarder in common Indonesian trade use",
  "Volume": "volume in common Indonesian use",
  "Portal": "portal in common use",
  "Logo": "logo in common use",
  "Internal": "internal in common use",
  "Manual": "manual in common use",
  "Normal": "normal in common use",
  "Batch": "batch in common use",
  "Format": "format in common use",
  "Model": "model in common use",
  "Prompt": "prompt in common use",
  "Mode": "mode in common use",
  "Label": "label in common use",
  "Admin": "admin in common use",
  "Tenor": "tenor term in banking",
  "Subtotal": "subtotal in common use",
  "Parameter": "parameter in common use",
  "Demurrage": "demurrage trade term",
  "Apostille": "apostille term",
  "Hindi": "language name",
  "filter": "filter in common UI use",
  "audio": "audio in common use",
  "proforma": "proforma invoice term",
  "drawback": "drawback trade term",
  "status": "status in common Indonesian use",
  "data": "data",
  "bank": "bank",
  "email": "email",
  "portal": "portal",
  "manual": "manual",
  "volume": "volume",
  "mode": "mode",
  "model": "model",
  "format": "format",
  "margin": "margin",
  "label": "label",
  "final": "final",
  "default": "default",
  "editor": "editor",
  "panel": "panel",
  "item": "item",
  "total": "total",
  "valid": "valid",
  "server": "server",
  "digital": "digital",
  "transit": "transit",
  "terminal": "terminal",
  "transfer": "transfer",
  "logo": "logo",
  "audit": "audit",
  "cache": "cache",
  "prompt": "prompt",
  "web": "web",
  "normal": "normal",
  "memo": "memo",
  "domain": "domain",
  "tab": "tab",
  "set": "set",
  "per": "per",
  "lot": "lot",
  "widget": "widget",
  "detention": "detention, shipping term",
  "Detention": "detention, shipping term",
  "meter": "unit of length",
  "cess": "tax term",
  "Master": "bill of lading level",
  "House": "bill of lading level",
  "master": "bill of lading level",
  "house": "bill of lading level",
  "Median": "statistic",
  "median": "statistic",
  "digit": "digit",
  "Code": "code",
  "pdf": "file format",
  "Word": "file format",
  "Excel": "file format",
  "spreadsheet": "file format",
  "India": "country name",
  "Bangladesh": "country name",
  "Pakistan": "country name",
  "Nigeria": "country name",
  "Email": "email in common use",
  "Per": "per, Indonesian preposition",
  "Web": "web in common use",
  "admin": "admin in common use",
  "forwarder": "forwarder in common trade use",
  "Sri": "country name (Sri Lanka)",
  "Lanka": "country name (Sri Lanka)",
};

/** Multi-word terms kept as a unit; their words are not counted as English. */
const PHRASES: string[] = [
  "notify party",
  "bill of exchange",
  "shipping instructions",
  "packing list",
  "duty drawback",
  "sight",
  "usance",
  "per diem",
  "SOLAS VI/2",
  "PRN-04",
  "ICC Publication",
  "Remission of Duties and Taxes on Exported Products",
  "Uniform Customs and Practice for Documentary Credits",
  "Uniform Rules for Collections",
  "sea waybill",
  "lorry receipt",
  "let-export order",
  "pre-carriage",
  "on-carriage",
  "e-way",
  "Letter of Undertaking",
  "Advance Authorisation",
  "Sri Lanka",
  "Blue Dart",
  "DHL Express",
];

/** English words that a translation must never keep, even in a loanword sense. */
const DEFECT_WORDS: string[] = [
  "field",
  "booking",
  "bill",
  "freight",
  "net",
  "skill",
  "surel",
  "rekaman",
];

/** Words allowed in one key only. */
const KEYED_OK: Record<string, string[]> = {
  // India-only document name kept, TRANSLATION_GUIDE §7
  "documents.errors.shipping_bill_required": ["shipping", "bill"],
  // the file extension of the accepted Word file, shown as written
  "documents.fromSample.dropHint": ["docx"],
  "documents.fromSample.errors.sample_format_unsupported": ["docx"],
};

const ALLOWED = new Set([...Object.keys(SHARED_WORDS), ...Object.keys(LOANWORDS)].map((w) => w.toLowerCase()));
const PHRASE_RE = new RegExp(PHRASES.map((p) => `\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).join("|"), "g");

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** True when a branch shows the count itself (a # placeholder), not counting a nested plural's own #. */
function hasPound(elements: MessageFormatElement[]): boolean {
  return elements.some((el) => {
    if (el.type === TYPE.pound) return true;
    if (el.type === TYPE.tag) return hasPound(el.children);
    if (el.type === TYPE.select) return Object.values(el.options).some((o) => hasPound(o.value));
    return false;
  });
}

/** The ICU structure a translation must keep: arguments with their types, select case keys, exact plural selectors, tags. */
function structure(elements: MessageFormatElement[], out: string[] = []): string[] {
  for (const el of elements) {
    if (el.type === TYPE.argument) out.push(`argument ${el.value}`);
    else if (el.type === TYPE.number) out.push(`number ${el.value}`);
    else if (el.type === TYPE.date) out.push(`date ${el.value}`);
    else if (el.type === TYPE.time) out.push(`time ${el.value}`);
    else if (el.type === TYPE.select) {
      out.push(`select ${el.value}: ${Object.keys(el.options).sort().join(",")}`);
      for (const option of Object.values(el.options)) structure(option.value, out);
    } else if (el.type === TYPE.plural) {
      out.push(`plural ${el.value}: ${Object.keys(el.options).sort().join(",")}`);
      for (const option of Object.values(el.options)) structure(option.value, out);
    } else if (el.type === TYPE.tag) {
      out.push(`tag ${el.value}`);
      structure(el.children, out);
    }
  }
  return [...new Set(out)].sort();
}

/** Each plural's selectors, and for each branch whether it shows the # count, so a branch cannot drop its #. */
function pluralSig(elements: MessageFormatElement[], out: string[] = []): string[] {
  for (const el of elements) {
    if (el.type === TYPE.plural) {
      const branches = Object.keys(el.options).sort().map((k) => `${k}${hasPound(el.options[k].value) ? "#" : ""}`);
      out.push(`plural ${el.value}: ${branches.join(",")}`);
      for (const option of Object.values(el.options)) pluralSig(option.value, out);
    } else if (el.type === TYPE.select) {
      for (const option of Object.values(el.options)) pluralSig(option.value, out);
    } else if (el.type === TYPE.tag) pluralSig(el.children, out);
  }
  return out.sort();
}

/** The literal text a reader sees: no arguments, no case labels, all plural and select branches included. */
function literalText(elements: MessageFormatElement[], out: string[] = []): string[] {
  for (const el of elements) {
    if (el.type === TYPE.literal) out.push(el.value);
    else if (el.type === TYPE.plural || el.type === TYPE.select) for (const o of Object.values(el.options)) literalText(o.value, out);
    else if (el.type === TYPE.tag) literalText(el.children, out);
  }
  return out;
}

/** Latin words of 2 or more letters in the literal text, phrases removed first. */
function latinTokens(source: string): string[] {
  const text = literalText(parse(source)).join(" ").replace(PHRASE_RE, " ");
  return [...new Set(text.match(/[A-Za-z]{2,}(?:[/-][A-Za-z0-9]+)*/g) ?? [])];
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
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) values[m[1]] = (chunks: unknown) => chunks;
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
      expect(leaves(indonesian[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("(b) ICU structure matches English for every key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same arguments, select cases, plural selectors, # per plural branch, and tags`, () => {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(indonesian[ns])) {
        const source = enMap.get(key) ?? "";
        expect(structure(parse(value)), key).toEqual(structure(parse(source)));
        expect(pluralSig(parse(value)), `${key} plural branches and #`).toEqual(pluralSig(parse(source)));
      }
    });
  }
});

describe("(c) no unfinished values", () => {
  it("no value is empty or contains TODO, FIXME or TBD", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(indonesian[ns])) {
        if ((enMap.get(key) ?? "") !== "" && value.trim() === "") hits.push(`${ns}.${key}: empty`);
        if (/\b(TODO|FIXME|TBD)\b/.test(value)) hits.push(`${ns}.${key}: marker`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("(d) identical values are listed with a reason", () => {
  it("the keys whose value equals English are exactly the IDENTICAL_OK keys", () => {
    const identical: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(indonesian[ns])) {
        if (enMap.get(key) === value) identical.push(`${ns}.${key}`);
      }
    }
    expect(identical.filter((k) => !(k in IDENTICAL_OK))).toEqual([]);
    expect(Object.keys(IDENTICAL_OK).filter((k) => !identical.includes(k))).toEqual([]);
  });

  it("every IDENTICAL_OK entry has a reason, and its Latin words are listed codes or loanwords", () => {
    const hits: string[] = [];
    for (const [key, reason] of Object.entries(IDENTICAL_OK)) {
      if (!reason.trim()) hits.push(`${key}: no reason`);
      const [ns, ...rest] = key.split(".") as [PartNs, ...string[]];
      const value = String(rest.reduce<unknown>((o, k) => (o as Tree)?.[k], indonesian[ns] as Tree));
      for (const word of latinTokens(value)) if (!ALLOWED.has(word.toLowerCase())) hits.push(`${key}: ${word}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("(e) no English word is carried over from the English source", () => {
  it("a translated value keeps no Latin word of its English source that is not a listed code or loanword", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(indonesian[ns])) {
        const source = enMap.get(key) ?? "";
        if (source === value) continue;
        const englishWords = new Set(latinTokens(source));
        for (const word of latinTokens(value)) {
          if (englishWords.has(word) && !ALLOWED.has(word.toLowerCase()) && !KEYED_OK[`${ns}.${key}`]?.includes(word.toLowerCase())) hits.push(`${ns}.${key}: ${word}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("the word lists contain only real codes and loanwords, and no defect word", () => {
    const all = [...Object.keys(SHARED_WORDS), ...Object.keys(LOANWORDS)];
    expect(all.filter((w) => w.length < 2)).toEqual([]);
    expect(all.filter((w) => DEFECT_WORDS.includes(w.toLowerCase()))).toEqual([]);
  });
});

describe("(f) the AI is never called an agent in Indonesian", () => {
  it("no value uses the word agen", () => {
    const hits = NAMESPACES.flatMap((ns) => leaves(indonesian[ns]).filter(([, v]) => /\bagen\b/i.test(v)).map(([k]) => `${ns}.${k}`));
    expect(hits).toEqual([]);
  });
});

describe("(g) every key resolves through useT in id", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: resolves to its Indonesian text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(indonesian[ns]);
      const { out, warnings } = resolveAll(ns, pairs.map(([k]) => k));
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        if (value !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

describe("(h) the id loader covers part C", () => {
  it("LOADERS.id has a loader for each part-C namespace", () => {
    expect(Object.keys(LOADERS.id ?? {})).toEqual(expect.arrayContaining(PART_C));
  });
});

describe("(i) the shipment record renders in Indonesian", () => {
  it("shows the header action and tab labels in id, with no English left behind", async () => {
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

describe("(j) the commercial invoice renders in Indonesian", () => {
  it("renders ci-in-sa-0047 with the id print catalogue in the zh slot and no English labels", () => {
    const sample = findSample("commercial-invoice", "ci-in-sa-0047");
    if (!sample) throw new Error("sample ci-in-sa-0047 is missing");
    const { container } = render(<PrintDocument data={sample.data} lang="zh" paper="A4" id="ci-in-sa-0047" />);
    expect(container.querySelector("h1")).toHaveTextContent("Faktur komersial");
    const text = container.textContent ?? "";
    for (const indonesianText of ["Uraian barang", "Pelabuhan muat", "Berat bersih"]) {
      expect(text, indonesianText).toContain(indonesianText);
    }
    for (const english of ["Commercial invoice", "Description of goods", "Port of loading", "Net weight"]) {
      expect(text, english).not.toContain(english);
    }
  });
});

describe("(k) the print gallery renders in Indonesian", () => {
  it("shows the gallery title and subtitle in id, with no English left behind", () => {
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
