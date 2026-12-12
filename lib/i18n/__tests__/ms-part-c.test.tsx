/**
 * #116 (Malay part C): the eight Malay namespaces (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) have the same keys in the same order as English; every value parses with @formatjs/icu-messageformat-parser
 * and has the same ICU structure as English (typed arguments, select options, plural =N branches, # per branch, tags);
 * values identical to English are exactly the AC2 list, each with its reason; shared codes and brands stay on both
 * sides and loanwords stay where they are listed with a reason, checked on literal text only; no Indonesian forms, no
 * "ejen" outside "Ejen kastam", and no TODO/FIXME/TBD; every key resolves through the real provider with no "[i18n]"
 * warning; the shipment record tabs, the print gallery and the commercial invoice render in Malay; and LOADERS.ms
 * registers every part C namespace. Production code under lib/print is not changed (ms is not in DOC_LANGS).
 */

vi.mock("@/lib/permissions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/permissions")>()),
  usePermission: () => true,
}));

// The print layout reads its labels from the zh slot for lang="zh"; the ms catalogue is mounted there so the commercial
// invoice renders in Malay (DOC_LANGS in lib/print/i18n.ts does not list ms yet).
vi.mock("@/messages/zh-Hans/print.json", async () => await import("@/messages/ms/print.json"));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/shipments/EXP-0418/plan",
  useParams: () => ({ id: shipmentId(2) }),
  useServerInsertedHTML: () => {},
}));

import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { cleanup, render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrintDocument } from "@/components/print/print-document";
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
import msAi from "@/messages/ms/ai.json";
import msDocuments from "@/messages/ms/documents.json";
import msPortals from "@/messages/ms/portals.json";
import msPrint from "@/messages/ms/print.json";
import msPurser from "@/messages/ms/purser.json";
import msReports from "@/messages/ms/reports.json";
import msShipmentOps from "@/messages/ms/shipment-ops.json";
import msShipments from "@/messages/ms/shipments.json";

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

const malay: Record<PartCNs, Tree> = {
  shipments: msShipments,
  "shipment-ops": msShipmentOps,
  documents: msDocuments,
  reports: msReports,
  ai: msAi,
  purser: msPurser,
  portals: msPortals,
  print: msPrint,
};

const NAMESPACES = Object.keys(english) as PartCNs[];

/**
 * AC2: every Malay value that is identical to its English value, with the reason it is kept. A reason names the
 * category (code, unit, brand, scheme, format string, or a Malay loanword) and the word. The test fails if a key here
 * is no longer identical, if an identical key is missing from this map, or if a reason is empty.
 */
const AC2_IDENTICAL: Record<string, string> = {
  "shipments.direction.import": "import, a Malay loanword",
  "shipments.load.fcl": "code FCL: full container load, a shipping code",
  "shipments.load.lcl": "code LCL: less-than-container load, a shipping code",
  "shipments.route.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "shipments.route.eta": "code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "shipments.record.facts.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "shipments.record.facts.eta": "code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "shipments.record.actions.next": "format string: placeholders, digits and punctuation only ({label})",
  "shipments.parties.incoterm": "Incoterm, the trade term name used as-is",
  "shipments.parties.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "shipments.parties.eta": "code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "shipments.cargo.inKg": "kilogram, a unit",
  "shipments.cargo.col.no": "format string: placeholders, digits and punctuation only (#)",
  "shipments.cargo.col.unit": "unit, a Malay loanword",
  "shipments.milestones.editTitle": "format string: placeholders, digits and punctuation only ({milestone})",
  "shipments.trip.status": "status, a Malay loanword",
  "shipments.share.label": "label, a Malay loanword",
  "shipments.plan.digest.label": "status, a Malay loanword",
  "shipments.tracking.source.ai": "AI, the abbreviation for artificial intelligence, kept as the product's short label",
  "shipments.freight.lane": "format string: placeholders, digits and punctuation only ({lane} · {count} × {equipment})",
  "shipments.freight.transit": "transit, a Malay loanword",
  "shipments.money.col.status": "status, a Malay loanword",
  "shipments.money.kind.proforma": "proforma, a Malay loanword",
  "shipments.messages.whatsapp": "WhatsApp, a brand name",
  "shipments.list.col.tracks": "status, a Malay loanword",
  "shipments.list.col.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "shipments.list.col.eta": "code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "shipments.list.timeline.row": "format string: placeholders, digits and punctuation only ({ref}, {phase})",
  "shipments.splitMerge.field.incoterm": "Incoterm, the trade term name used as-is",
  "shipment-ops.si.paneForm": "data, a Malay loanword",
  "shipment-ops.si.vgm": "code VGM: verified gross mass, a shipping code",
  "shipment-ops.si.whatsapp": "WhatsApp, a brand name",
  "shipment-ops.si.hs": "code HS: Harmonized System code, a customs code",
  "shipment-ops.si.paperVgm": "code VGM: verified gross mass, a shipping code",
  "shipment-ops.booking.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "shipment-ops.booking.eta": "code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "shipment-ops.booking.imo": "code IMO: IMO number, a vessel identifier code",
  "shipment-ops.bookingForm.status": "status, a Malay loanword",
  "shipment-ops.td.bl": "code BL: bill of lading, a shipping abbreviation",
  "shipment-ops.td.awb": "code AWB: air waybill, a shipping abbreviation",
  "shipment-ops.allocation.status": "status, a Malay loanword",
  "shipment-ops.allocate.linePackages": "format string: placeholders, digits and punctuation only ({count} {type})",
  "shipment-ops.containerForm.unit": "unit, a Malay loanword",
  "shipment-ops.containerForm.numberPlaceholder": "code ABCU: container owner prefix example",
  "shipment-ops.vgmForm.unit": "unit, a Malay loanword",
  "shipment-ops.packingForm.suggestion": "format string: placeholders, digits and punctuation only ({packages} × {name})",
  "shipment-ops.packingForm.col.qtyUnit": "unit, a Malay loanword",
  "shipment-ops.packingForm.col.m3": "m³, a unit (cubic metre)",
  "shipment-ops.dgForm.ems": "code EmS: EmS, the dangerous-goods emergency schedule code",
  "shipment-ops.dgForm.unit": "unit, a Malay loanword",
  "documents.editor.data": "data, a Malay loanword",
  "documents.editor.sectionsList.bank": "bank, a Malay loanword",
  "documents.editor.fields.incoterm": "Incoterm, the trade term name used as-is",
  "documents.editor.fields.bankName": "bank, a Malay loanword",
  "documents.editor.fields.swift": "code SWIFT: SWIFT, a bank network name; code BIC: BIC, a bank identifier code",
  "documents.sets.screen.sendResultStatus": "status, a Malay loanword",
  "documents.courier.names.dhl": "DHL, a carrier brand; part of the DHL Express brand",
  "documents.courier.names.fedex": "FedEx, a carrier brand",
  "documents.courier.names.ups": "UPS, a carrier brand",
  "documents.courier.names.aramex": "Aramex, a carrier brand",
  "documents.courier.names.tnt": "TNT, a carrier brand",
  "documents.courier.names.bluedart": "part of the Blue Dart brand",
  "documents.list.fields.status": "status, a Malay loanword",
  "documents.list.cols.status": "status, a Malay loanword",
  "documents.list.size.B": "byte, a unit",
  "documents.list.size.KB": "kilobyte, a unit",
  "documents.list.size.MB": "megabyte, a unit",
  "documents.list.size.GB": "gigabyte, a unit",
  "documents.required.description": "format string: placeholders, digits and punctuation only ({ref} · {party})",
  "documents.dispatch.titleExisting": "format string: placeholders, digits and punctuation only ({courier} · {awb})",
  "documents.viewer.tabs.data": "data, a Malay loanword",
  "documents.versions.diffTitle": "version labels: the letter v and arrow symbols, a format string",
  "documents.templates.copyName": "format string: placeholders, digits and punctuation only ({type} ({language}))",
  "documents.templates.brand.logo": "Logo, a Malay word used as-is",
  "documents.templates.sourceHint": "format string: placeholders, digits and punctuation only ('{{ value }}', '{% for %}', '{% if %}')",
  "documents.origin.row.number": "No., the abbreviation for number, used as-is",
  "documents.origin.row.issuedOn": "format string: placeholders, digits and punctuation only ({date})",
  "documents.signatures.fingerprint": "code SHA-256: SHA-256, a hash algorithm name",
  "documents.legalisation.kind.apostille": "Apostille, the Hague Convention term used unchanged (citation needed, AC4)",
  "reports.columns.order-book.status": "status, a Malay loanword",
  "reports.columns.shipment-register.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "reports.columns.shipment-register.eta": "code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "reports.columns.pending-documents.status": "status, a Malay loanword",
  "reports.columns.pending-documents.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "reports.columns.realisation.status": "status, a Malay loanword",
  "reports.columns.incentives.status": "status, a Malay loanword",
  "reports.columns.export-register.fob": "code FOB: free on board, a trade term code",
  "reports.columns.lc.status": "status, a Malay loanword",
  "reports.columns.margin.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "reports.columns.freight.teu": "code TEU: twenty-foot equivalent unit, a container code",
  "reports.columns.freight.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "reports.columns.licences.status": "status, a Malay loanword",
  "reports.filters.order-book.status": "status, a Malay loanword",
  "reports.filters.shipment-register.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "reports.filters.pending-documents.status": "status, a Malay loanword",
  "reports.filters.realisation.status": "status, a Malay loanword",
  "reports.filters.incentives.status": "status, a Malay loanword",
  "reports.filters.lc.status": "status, a Malay loanword",
  "reports.filters.margin.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "reports.filters.freight.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "reports.filters.licences.status": "status, a Malay loanword",
  "reports.groupBy.pending-documents.status": "status, a Malay loanword",
  "reports.groupBy.realisation.status": "status, a Malay loanword",
  "reports.groupBy.incentives.status": "status, a Malay loanword",
  "reports.groupBy.lc.status": "status, a Malay loanword",
  "reports.groupBy.licences.status": "status, a Malay loanword",
  "reports.schemes.rodtep": "code RoDTEP: RoDTEP, a scheme name",
  "reports.schemes.rosctl": "code RoSCTL: RoSCTL, a scheme name",
  "reports.licenceTypes.advance_authorisation": "Advance, part of the scheme name; Authorisation, part of the scheme name",
  "reports.licenceTypes.epcg": "code EPCG: EPCG, a licence scheme code",
  "reports.columns.sales.unit": "unit, a Malay loanword",
  "reports.viewer.rateItem": "format string: placeholders, digits and punctuation only (1 {currency} = {rate} {base})",
  "reports.export.format.xlsx": "Excel, a file format name",
  "reports.export.format.csv": "CSV, a file format name",
  "reports.export.format.pdf": "PDF, a file format name",
  "reports.schedule.cols.status": "status, a Malay loanword",
  "reports.packs.IN": "India, a country name",
  "reports.packs.BD": "Bangladesh, a country name",
  "reports.packs.LK": "Sri Lanka, a country name",
  "reports.packs.PK": "Pakistan, a country name",
  "reports.packs.NG": "Nigeria, a country name",
  "reports.rates.bank": "bank, a Malay loanword",
  "reports.rates.manual": "manual, a Malay loanword",
  "ai.automationNames.purser": "Purser, the product name",
  "ai.desks.modeSet": "format string: placeholders, digits and punctuation only ({desk}: {mode}.)",
  "ai.desks.caseHeading": "format string: placeholders, digits and punctuation only ({ref} · {desk})",
  "ai.approvals.moreRisks": "format string: placeholders, digits and punctuation only (+{count})",
  "ai.approvals.decidedByAt": "format string: placeholders, digits and punctuation only ({name} · {time})",
  "ai.approvals.quotes.transit": "transit, a Malay loanword",
  "ai.runs.model": "model, a Malay loanword",
  "ai.runs.filters.status": "status, a Malay loanword",
  "ai.runs.duration.ms": "millisecond, a unit",
  "ai.runs.duration.s": "second, a unit",
  "ai.runs.duration.min": "minute, a unit; second, a unit",
  "ai.runs.callStatuses.succeeded": "OK, a standard status word",
  "ai.channels.whatsapp": "WhatsApp, a brand name",
  "ai.channels.portal": "portal, a Malay loanword",
  "purser.page.title": "Purser, the product name",
  "purser.composer.counter": "format string: placeholders, digits and punctuation only ({count} / 4,000)",
  "purser.voice.origin.web": "web, a Malay word",
  "purser.voice.origin.owner_whatsapp": "WhatsApp, a brand name",
  "purser.voice.col.status": "status, a Malay loanword",
  "purser.regwatch.kind.parameter": "parameter, a Malay loanword",
  "purser.regwatch.sourceCol.kind": "format, a Malay loanword",
  "purser.regwatch.statusFilter": "status, a Malay loanword",
  "purser.external.logStatus.ok": "OK, a standard status word",
  "purser.external.ms": "millisecond, a unit",
  "purser.exceptions.eta": "code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "purser.exceptions.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "purser.switches.group.assistant": "Purser, the product name",
  "purser.usage.unit.minute": "minute, a unit",
  "portals.share.col.status": "status, a Malay loanword",
  "portals.portal.shipments.dates": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents; code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "portals.portal.shipments.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "portals.portal.shipments.eta": "code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "portals.portal.invoices.status": "status, a Malay loanword",
  "portals.people.lang.hi": "Hindi, the language name",
  "portals.people.status": "status, a Malay loanword",
  "print.ui.group.bank": "bank, a Malay loanword",
  "print.ui.paperSize.A4": "A4, a paper size",
  "print.ui.paperSize.Letter": "Letter, a paper size",
  "print.doc.unit.kg": "kilogram, a unit",
  "print.doc.label.number": "No., the abbreviation for number, used as-is",
  "print.doc.label.incoterm": "Incoterm, the trade term name used as-is",
  "print.doc.label.etd": "code ETD: estimated time of departure, a shipping abbreviation used as-is in Malay trade documents",
  "print.doc.label.eta": "code ETA: estimated time of arrival, a shipping abbreviation used as-is in Malay trade documents",
  "print.doc.col.cbm": "code CBM: cubic metre, a unit code",
  "print.doc.bank.bank": "bank, a Malay loanword",
  "print.doc.sign.placeDate": "format string: placeholders, digits and punctuation only ({place}, {date})",
  "print.doc.vgm.vgm": "code VGM: verified gross mass, a shipping code; kilogram, a unit",
  "print.doc.dg.pg": "code PG: packing group code for dangerous goods",
  "print.doc.coa.parameter": "parameter, a Malay loanword",
  "print.doc.coa.unit": "unit, a Malay loanword",
};

/**
 * Shared codes and brands. Each is kept on both sides: if the English literal text uses it, the Malay literal text uses
 * it too, and if the Malay literal text uses it, the English literal text does too (case-sensitive, whole word).
 */
const SHARED_WORDS = [
  "ETD", "ETA", "FCL", "LCL", "VGM", "IMO", "HS", "BL", "CSV", "XLSX", "kg", "WhatsApp", "DHL", "FedEx",
  "UPS", "Aramex", "TNT", "Purser", "EPCG", "RoDTEP", "RoSCTL", "SWIFT",
];

/**
 * Per-key exceptions to SHARED_WORDS. Malay uses the code AWB where English says "waybill", so these keys skip the AWB
 * check. The keys are listed so the exception cannot spread to other keys.
 */
const SHARED_CODE_EXCEPTIONS: Record<string, string[]> = {
  "documents.courier.problems.check_digit": ["AWB"],
  "documents.dispatch.awb": ["AWB"],
};

/**
 * Malay loanwords kept per key, as { word: reason }. Each word must appear in the English literal text and in the Malay
 * literal text of that key (case-insensitive, whole word). The list is not global: a loanword counts only where it is
 * listed.
 */
const SHARED_BY_KEY: Record<string, Record<string, string>> = {
  "shipments.tracks.open": { "Status": "status, a Malay loanword" },
  "shipments.tracks.lanesLabel": { "Status": "status, a Malay loanword" },
  "shipments.milestone.IMPORT_CLEARED": { "Import": "import, a Malay loanword" },
  "shipments.milestone.DOCS_TO_BANK": { "Bank": "bank, a Malay loanword" },
  "shipments.direction.import": { "Import": "import, a Malay loanword" },
  "shipments.record.actions.changeStatus": { "Status": "status, a Malay loanword" },
  "shipments.record.shortcuts.status": { "Status": "status, a Malay loanword" },
  "shipments.record.palette.status": { "Status": "status, a Malay loanword" },
  "shipments.record.palette.keywords": { "Status": "status, a Malay loanword" },
  "shipments.dialogs.status.title": { "Status": "status, a Malay loanword" },
  "shipments.dialogs.status.description": { "Status": "status, a Malay loanword" },
  "shipments.dialogs.status.pick": { "Status": "status, a Malay loanword" },
  "shipments.cargo.weightUnit": { "Unit": "unit, a Malay loanword" },
  "shipments.cargo.volumeUnit": { "Unit": "unit, a Malay loanword" },
  "shipments.cargo.col.unit": { "Unit": "unit, a Malay loanword" },
  "reports.columns.sales.unit": { "Unit": "unit, a Malay loanword" },
  "shipments.cargo.totals.unconverted": { "Unit": "unit, a Malay loanword" },
  "shipments.cargo.issue.unit_required": { "Unit": "unit, a Malay loanword" },
  "shipments.milestones.removeBody": { "Status": "status, a Malay loanword" },
  "shipments.trip.status": { "Status": "status, a Malay loanword" },
  "shipments.share.scopeShipmentHint": { "Status": "status, a Malay loanword" },
  "shipments.share.label": { "Label": "label, a Malay loanword" },
  "shipments.plan.digest.label": { "Status": "status, a Malay loanword" },
  "shipments.documents.provider.bank": { "Bank": "bank, a Malay loanword" },
  "shipments.freight.transit": { "Transit": "transit, a Malay loanword" },
  "shipments.money.col.status": { "Status": "status, a Malay loanword" },
  "shipments.money.kind.proforma": { "Proforma": "proforma, a Malay loanword" },
  "shipments.money.costs": { "Margin": "margin, a Malay loanword" },
  "shipments.money.category.bank_charges": { "Bank": "bank, a Malay loanword" },
  "shipments.money.marginCosted": { "Margin": "margin, a Malay loanword" },
  "shipments.money.marginActual": { "Margin": "margin, a Malay loanword" },
  "shipments.money.importNote": { "Status": "status, a Malay loanword" },
  "shipments.compliance.importTitle": { "Import": "import, a Malay loanword" },
  "shipments.compliance.importBody": { "Import": "import, a Malay loanword" },
  "shipments.history.status": { "Status": "status, a Malay loanword" },
  "shipments.history.noChanges": { "Status": "status, a Malay loanword" },
  "shipments.list.filter.tracks": { "Status": "status, a Malay loanword" },
  "shipments.list.col.tracks": { "Status": "status, a Malay loanword" },
  "shipments.list.empty.body": { "Import": "import, a Malay loanword" },
  "shipments.list.board.computed": { "Status": "status, a Malay loanword" },
  "shipments.create.blankDescription": { "Import": "import, a Malay loanword" },
  "shipment-ops.transportDocument.releaseMethod.bank_presentation": { "Bank": "bank, a Malay loanword" },
  "shipment-ops.si.paneForm": { "Data": "data, a Malay loanword" },
  "shipment-ops.si.edited": { "Data": "data, a Malay loanword" },
  "shipment-ops.si.reset": { "Data": "data, a Malay loanword" },
  "shipment-ops.si.docCurrent": { "Data": "data, a Malay loanword" },
  "shipment-ops.booking.changeStatus": { "Status": "status, a Malay loanword" },
  "shipment-ops.bookingForm.status": { "Status": "status, a Malay loanword" },
  "shipment-ops.allocation.status": { "Status": "status, a Malay loanword" },
  "shipment-ops.containerForm.unit": { "Unit": "unit, a Malay loanword" },
  "shipment-ops.vgmForm.unit": { "Unit": "unit, a Malay loanword" },
  "shipment-ops.packingForm.col.qtyUnit": { "Unit": "unit, a Malay loanword" },
  "shipment-ops.packingForm.col.wUnit": { "Unit": "unit, a Malay loanword" },
  "shipment-ops.packingForm.col.vUnit": { "Unit": "unit, a Malay loanword" },
  "shipment-ops.packingForm.issue.weight_needs_unit": { "Unit": "unit, a Malay loanword" },
  "shipment-ops.packingForm.issue.weight_unit_not_mass": { "Unit": "unit, a Malay loanword" },
  "shipment-ops.packingForm.issue.dimension_unit_not_length": { "Unit": "unit, a Malay loanword" },
  "shipment-ops.dgForm.unit": { "Unit": "unit, a Malay loanword" },
  "shipment-ops.dgForm.sdsResult": { "Data": "data, a Malay loanword" },
  "shipment-ops.dgForm.noDgBody": { "Data": "data, a Malay loanword" },
  "shipment-ops.dgForm.sdsHelp": { "Data": "data, a Malay loanword" },
  "shipment-ops.labels.description": { "Label": "label, a Malay loanword" },
  "shipment-ops.labels.per": { "Label": "label, a Malay loanword" },
  "shipment-ops.labels.pageSize": { "Label": "label, a Malay loanword" },
  "shipment-ops.labels.previewLabel": { "Label": "label, a Malay loanword" },
  "documents.reasons.validator_failed": { "Format": "format, a Malay loanword" },
  "documents.guards.not_finalized": { "Data": "data, a Malay loanword" },
  "documents.editor.locked.bank": { "Bank": "bank, a Malay loanword" },
  "documents.editor.backToMaster": { "Data": "data, a Malay loanword" },
  "documents.editor.data": { "Data": "data, a Malay loanword" },
  "documents.editor.saveShortcut": { "Data": "data, a Malay loanword" },
  "documents.editor.backToMasterReason": { "Data": "data, a Malay loanword" },
  "documents.editor.changed": { "Data": "data, a Malay loanword" },
  "documents.editor.was": { "Data": "data, a Malay loanword" },
  "documents.editor.conflictTitle": { "Data": "data, a Malay loanword" },
  "documents.editor.noChanges": { "Data": "data, a Malay loanword" },
  "documents.editor.sectionsList.bank": { "Bank": "bank, a Malay loanword" },
  "documents.editor.fields.piNumber": { "Proforma": "proforma, a Malay loanword" },
  "documents.editor.fields.lcBank": { "Bank": "bank, a Malay loanword" },
  "documents.editor.fields.bankName": { "Bank": "bank, a Malay loanword" },
  "documents.sets.purpose.bank_presentation": { "Bank": "bank, a Malay loanword" },
  "documents.sets.screen.recipientPlaceholder": { "Bank": "bank, a Malay loanword" },
  "documents.sets.screen.bankOrder": { "Bank": "bank, a Malay loanword" },
  "documents.sets.screen.channels.portal": { "Portal": "portal, a Malay loanword" },
  "documents.sets.screen.sendResultStatus": { "Status": "status, a Malay loanword" },
  "documents.sets.errors.set_has_drafts": { "Bank": "bank, a Malay loanword" },
  "documents.courier.problems.illegal_move": { "Status": "status, a Malay loanword" },
  "documents.list.fields.status": { "Status": "status, a Malay loanword" },
  "documents.list.cols.status": { "Status": "status, a Malay loanword" },
  "documents.list.actions.editData": { "Data": "data, a Malay loanword" },
  "documents.generate.recordHint.sales_order": { "Proforma": "proforma, a Malay loanword" },
  "documents.required.providers.bank": { "Bank": "bank, a Malay loanword" },
  "documents.viewer.tabs.data": { "Data": "data, a Malay loanword" },
  "documents.viewer.editData": { "Data": "data, a Malay loanword" },
  "documents.viewer.generatedChanges": { "Data": "data, a Malay loanword" },
  "documents.viewer.generatedMaster": { "Data": "data, a Malay loanword" },
  "documents.fields.autoAccepted": { "Format": "format, a Malay loanword" },
  "documents.findings.dismissPlaceholder": { "Bank": "bank, a Malay loanword" },
  "documents.versions.overrides": { "Data": "data, a Malay loanword" },
  "documents.versions.byData": { "Data": "data, a Malay loanword" },
  "documents.revise.description": { "Data": "data, a Malay loanword" },
  "documents.revise.note": { "Data": "data, a Malay loanword" },
  "documents.templates.variantHint": { "Bank": "bank, a Malay loanword" },
  "documents.templates.letterheadHint": { "Logo": "logo, a Malay loanword" },
  "documents.templates.brand.logo": { "Logo": "logo, a Malay loanword" },
  "documents.templates.brand.logoAlt": { "Logo": "logo, a Malay loanword" },
  "documents.templates.logoSaved": { "Logo": "logo, a Malay loanword" },
  "documents.templates.previewTitle": { "Data": "data, a Malay loanword" },
  "documents.variants.previewNote": { "Data": "data, a Malay loanword" },
  "documents.designer.itemLabel": { "Label": "label, a Malay loanword" },
  "documents.designer.goodsNote": { "Bank": "bank, a Malay loanword" },
  "documents.designer.fields.itemsHint": { "Label": "label, a Malay loanword" },
  "documents.designer.items.pi": { "Proforma": "proforma, a Malay loanword" },
  "documents.origin.emptyHint": { "Bank": "bank, a Malay loanword" },
  "documents.origin.errors.certificate_transition_invalid": { "Status": "status, a Malay loanword" },
  "documents.legalisation.errors.step_dates_invalid": { "Status": "status, a Malay loanword" },
  "reports.reports.shipment-register.description": { "Status": "status, a Malay loanword" },
  "reports.reports.incentives.description": { "Status": "status, a Malay loanword" },
  "reports.reports.margin.title": { "Margin": "margin, a Malay loanword" },
  "reports.reports.margin.description": { "Margin": "margin, a Malay loanword" },
  "reports.reports.freight.description": { "Transit": "transit, a Malay loanword" },
  "reports.reports.licences.description": { "Import": "import, a Malay loanword" },
  "reports.columns.order-book.status": { "Status": "status, a Malay loanword" },
  "reports.columns.pending-documents.status": { "Status": "status, a Malay loanword" },
  "reports.columns.realisation.status": { "Status": "status, a Malay loanword" },
  "reports.columns.incentives.status": { "Status": "status, a Malay loanword" },
  "reports.columns.lc.bank": { "Bank": "bank, a Malay loanword" },
  "reports.columns.lc.status": { "Status": "status, a Malay loanword" },
  "reports.columns.margin.costed_margin": { "Margin": "margin, a Malay loanword" },
  "reports.columns.margin.actual_margin": { "Margin": "margin, a Malay loanword" },
  "reports.columns.freight.transit_days": { "Transit": "transit, a Malay loanword" },
  "reports.columns.licences.status": { "Status": "status, a Malay loanword" },
  "reports.filters.order-book.status": { "Status": "status, a Malay loanword" },
  "reports.filters.pending-documents.status": { "Status": "status, a Malay loanword" },
  "reports.filters.realisation.status": { "Status": "status, a Malay loanword" },
  "reports.filters.incentives.status": { "Status": "status, a Malay loanword" },
  "reports.filters.lc.status": { "Status": "status, a Malay loanword" },
  "reports.filters.margin.below_costed": { "Margin": "margin, a Malay loanword" },
  "reports.filters.licences.status": { "Status": "status, a Malay loanword" },
  "reports.groupBy.pending-documents.status": { "Status": "status, a Malay loanword" },
  "reports.groupBy.realisation.status": { "Status": "status, a Malay loanword" },
  "reports.groupBy.incentives.status": { "Status": "status, a Malay loanword" },
  "reports.groupBy.lc.bank": { "Bank": "bank, a Malay loanword" },
  "reports.groupBy.lc.status": { "Status": "status, a Malay loanword" },
  "reports.groupBy.licences.status": { "Status": "status, a Malay loanword" },
  "reports.export.errors.formatNotAllowed": { "Format": "format, a Malay loanword" },
  "reports.schedule.errors.formatNotAllowed": { "Format": "format, a Malay loanword" },
  "reports.schedule.cols.status": { "Status": "status, a Malay loanword" },
  "reports.charts.pending-documents": { "Status": "status, a Malay loanword" },
  "reports.charts.incentives": { "Status": "status, a Malay loanword" },
  "reports.charts.margin": { "Margin": "margin, a Malay loanword" },
  "reports.rates.bank": { "Bank": "bank, a Malay loanword" },
  "reports.rates.manual": { "Manual": "manual, a Malay loanword" },
  "ai.actions.change_bank_details": { "Bank": "bank, a Malay loanword" },
  "ai.actions.delete_data": { "Data": "data, a Malay loanword" },
  "ai.actions.submit_lc_application": { "Bank": "bank, a Malay loanword" },
  "ai.automations.manualWay": { "Manual": "manual, a Malay loanword" },
  "ai.automations.pauseAllBody": { "Manual": "manual, a Malay loanword" },
  "ai.automations.pausedToast": { "Manual": "manual, a Malay loanword" },
  "ai.desks.noModel": { "Model": "model, a Malay loanword" },
  "ai.risks.bank_detail_change": { "Bank": "bank, a Malay loanword" },
  "ai.risks.payee_unverified": { "Bank": "bank, a Malay loanword" },
  "ai.risks.bank_details_to_non_bank": { "Bank": "bank, a Malay loanword" },
  "ai.approvals.approve.bankDetails": { "Bank": "bank, a Malay loanword" },
  "ai.approvals.quotes.transit": { "Transit": "transit, a Malay loanword" },
  "ai.runs.calls": { "Model": "model, a Malay loanword" },
  "ai.runs.provenance": { "Model": "model, a Malay loanword" },
  "ai.runs.outcomes.wrote_data": { "Data": "data, a Malay loanword" },
  "ai.runs.model": { "Model": "model, a Malay loanword" },
  "ai.runs.filters.status": { "Status": "status, a Malay loanword" },
  "ai.runs.tiers.decide": { "Model": "model, a Malay loanword" },
  "ai.runs.tiers.fast": { "Model": "model, a Malay loanword" },
  "ai.runs.tiers.frontier": { "Model": "model, a Malay loanword" },
  "ai.runs.noCalls": { "Model": "model, a Malay loanword" },
  "ai.runs.noPrompts": { "Model": "model, a Malay loanword" },
  "ai.autonomy.limits.budgetHint": { "Model": "model, a Malay loanword" },
  "ai.memory.statusFilter": { "Status": "status, a Malay loanword" },
  "ai.common.noData": { "Data": "data, a Malay loanword" },
  "ai.common.manualWay": { "Manual": "manual, a Malay loanword" },
  "ai.channels.portal": { "Portal": "portal, a Malay loanword" },
  "purser.prompts.quoteMargin": { "Margin": "margin, a Malay loanword" },
  "purser.voice.col.status": { "Status": "status, a Malay loanword" },
  "purser.regwatch.kind.parameter": { "Parameter": "parameter, a Malay loanword" },
  "purser.regwatch.sourceCol.kind": { "Format": "format, a Malay loanword" },
  "purser.regwatch.statusFilter": { "Status": "status, a Malay loanword" },
  "purser.external.connectHint": { "Status": "status, a Malay loanword" },
  "purser.external.a2aSkill.shipment_status": { "Status": "status, a Malay loanword" },
  "purser.external.assistantsIntro": { "Status": "status, a Malay loanword" },
  "purser.switches.subtitle": { "Manual": "manual, a Malay loanword" },
  "purser.switches.connectedHint": { "Manual": "manual, a Malay loanword" },
  "purser.switches.workspaceOff": { "Manual": "manual, a Malay loanword" },
  "purser.usage.paused": { "Manual": "manual, a Malay loanword" },
  "portals.share.public.title": { "Status": "status, a Malay loanword" },
  "portals.share.empty": { "Bank": "bank, a Malay loanword" },
  "portals.share.col.status": { "Status": "status, a Malay loanword" },
  "portals.portal.title": { "Portal": "portal, a Malay loanword" },
  "portals.portal.ended": { "Portal": "portal, a Malay loanword" },
  "portals.portal.subtitle": { "Portal": "portal, a Malay loanword" },
  "portals.portal.viewAs": { "Portal": "portal, a Malay loanword" },
  "portals.portal.navLabel": { "Portal": "portal, a Malay loanword" },
  "portals.portal.invoices.status": { "Status": "status, a Malay loanword" },
  "portals.milestone.IMPORT_CLEARED": { "Import": "import, a Malay loanword" },
  "portals.milestone.DOCS_TO_BANK": { "Bank": "bank, a Malay loanword" },
  "portals.people.subtitle": { "Portal": "portal, a Malay loanword" },
  "portals.people.noun": { "Portal": "portal, a Malay loanword" },
  "portals.people.inviteHelp": { "Portal": "portal, a Malay loanword" },
  "portals.people.language": { "Portal": "portal, a Malay loanword" },
  "portals.people.languageHelp": { "Portal": "portal, a Malay loanword" },
  "portals.people.status": { "Status": "status, a Malay loanword" },
  "portals.people.uploads.filter": { "Status": "status, a Malay loanword" },
  "print.ui.group.bank": { "Bank": "bank, a Malay loanword" },
  "print.kinds.proforma-invoice": { "Proforma": "proforma, a Malay loanword" },
  "print.kinds.bank-covering-letter": { "Bank": "bank, a Malay loanword" },
  "print.kinds.certificate-of-origin": { "Data": "data, a Malay loanword" },
  "print.kinds.bank-letter": { "Bank": "bank, a Malay loanword" },
  "print.doc.label.bankDetails": { "Bank": "bank, a Malay loanword" },
  "print.doc.bank.bank": { "Bank": "bank, a Malay loanword" },
  "print.doc.bank.intermediary": { "Bank": "bank, a Malay loanword" },
  "print.doc.bank.advisingBank": { "Bank": "bank, a Malay loanword" },
  "print.doc.note.proforma": { "Import": "import, a Malay loanword", "Proforma": "proforma, a Malay loanword" },
  "print.doc.cover.bodyCollection": { "Bank": "bank, a Malay loanword" },
  "print.doc.cover.collectingBank": { "Bank": "bank, a Malay loanword" },
  "print.doc.cert.issuingBank": { "Bank": "bank, a Malay loanword" },
  "print.doc.bankLetter.write-off.enclosures": { "Bank": "bank, a Malay loanword" },
  "print.doc.bankLetter.lc-amendment.body": { "Bank": "bank, a Malay loanword" },
  "print.doc.coo.note": { "Data": "data, a Malay loanword" },
  "print.doc.nonhaz.statement3": { "Data": "data, a Malay loanword" },
  "print.doc.coa.parameter": { "Parameter": "parameter, a Malay loanword" },
  "print.doc.coa.unit": { "Unit": "unit, a Malay loanword" },
  "print.doc.customs.subtitle": { "Import": "import, a Malay loanword" },
  "print.doc.customs.transport": { "Import": "import, a Malay loanword" },
};

/** Indonesian forms that Malay text must not use (Malay: sila, pautan, muat turun, muat naik, boleh, awak). */
const INDONESIAN_ISMS = /\b(silakan|tautan|unduh|diunduh|unggah|diunggah|mengunggah|kamu|bisa|udah|nggak|gak|agen|anda sekalian)\b/i;

/** Placeholder words that must never reach a value. */
const PLACEHOLDER = /TODO|FIXME|TBD/;

/** A whole-word match with letters as the only word characters. */
const wholeWord = (w: string) => new RegExp(`(^|[^A-Za-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z])`);
const wholeWordI = (w: string) => new RegExp(wholeWord(w).source, "i");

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

function parseOrThrow(message: string): MessageFormatElement[] {
  return parse(message, { ignoreTag: false });
}

/**
 * The literal text of a parsed message: TYPE.literal nodes only, including tag children and every plural and select
 * branch body. Arguments, numbers, dates and # placeholders are not literal text, so shared-word checks ignore them.
 */
function literalText(els: MessageFormatElement[]): string {
  return els
    .map((el) => {
      if (el.type === TYPE.literal) return el.value;
      if (el.type === TYPE.tag) return literalText(el.children);
      if (el.type === TYPE.select || el.type === TYPE.plural) {
        return Object.values(el.options)
          .map((branch) => literalText(branch.value))
          .join(" ");
      }
      return "";
    })
    .join("");
}

/**
 * The ICU structure of a message as sorted signature lines, read from the parser's AST: every argument, number, date,
 * time, tag, select and plural with its option keys, and the number of # placeholders in each plural branch. Sorting
 * lets a translation reorder arguments without changing the structure.
 */
function signature(els: MessageFormatElement[], path = ""): string[] {
  const out: string[] = [];
  for (const el of els) {
    if (el.type === TYPE.argument) out.push(`arg:${el.value}`);
    else if (el.type === TYPE.number) out.push(`number:${el.value}`);
    else if (el.type === TYPE.date) out.push(`date:${el.value}`);
    else if (el.type === TYPE.time) out.push(`time:${el.value}`);
    else if (el.type === TYPE.tag) {
      out.push(`tag:${el.value}`);
      out.push(...signature(el.children, path));
    } else if (el.type === TYPE.select) {
      out.push(`select:${el.value}[${Object.keys(el.options).sort().join(",")}]`);
      for (const [opt, branch] of Object.entries(el.options)) out.push(...signature(branch.value, `${path}${el.value}=${opt}/`));
    } else if (el.type === TYPE.plural) {
      out.push(`plural:${el.value}[${Object.keys(el.options).sort().join(",")}]`);
      for (const [opt, branch] of Object.entries(el.options)) {
        out.push(`pounds:${el.value}=${opt}:${countPounds(branch.value)}`);
        out.push(...signature(branch.value, `${path}${el.value}=${opt}/`));
      }
    }
  }
  return out.sort();
}

/** # placeholders in a plural branch, not counting those of a nested plural (they belong to it). */
function countPounds(els: MessageFormatElement[]): number {
  return els.reduce((n, el) => {
    if (el.type === TYPE.pound) return n + 1;
    if (el.type === TYPE.tag) return n + countPounds(el.children);
    if (el.type === TYPE.select) return n + Object.values(el.options).reduce((m, b) => m + countPounds(b.value), 0);
    return n;
  }, 0);
}

const msMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, malay[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "ms"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Malay message formats the way the screen formats
 * it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant, and every other
 * argument gets a short placeholder.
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
    render(createElement(Provide, { locale: "ms", messages: msMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("the Malay part C catalogues have the same keys in the same order as English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order`, () => {
      expect(leaves(malay[ns]).map(([k]) => k)).toEqual(leaves(english[ns]).map(([k]) => k));
    });
  }
});

describe("every Malay value parses and has the English ICU structure", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: parses, same arguments, select options, =N branches, # per branch and tags`, () => {
      const problems: string[] = [];
      for (const [key, en] of leaves(english[ns])) {
        const ms = valueOf(malay[ns], key) ?? "";
        let enSig: string[];
        let msSig: string[];
        try {
          enSig = signature(parseOrThrow(en));
        } catch (e) {
          problems.push(`${key}: English does not parse (${(e as Error).message})`);
          continue;
        }
        try {
          msSig = signature(parseOrThrow(ms));
        } catch (e) {
          problems.push(`${key}: Malay does not parse (${(e as Error).message})`);
          continue;
        }
        if (enSig.join("|") !== msSig.join("|")) {
          problems.push(`${key}: en [${enSig.join(", ")}] vs ms [${msSig.join(", ")}]`);
        }
      }
      expect(problems).toEqual([]);
    });
  }
});

describe("every non-empty Malay value is Malay, a code or an identical AC2 value", () => {
  it("keeps English's intentionally empty keys empty", () => {
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value === "") expect(valueOf(malay[ns], key), `${ns}.${key}`).toBe("");
      }
    }
  });

  it("values identical to English are exactly the AC2 map, and every AC2 entry has a reason", () => {
    const identical: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        if (value !== "" && valueOf(malay[ns], key) === value) identical.push(`${ns}.${key}`);
      }
    }
    expect(identical.filter((k) => !(k in AC2_IDENTICAL))).toEqual([]);
    expect(Object.keys(AC2_IDENTICAL).filter((k) => !identical.includes(k))).toEqual([]);
    expect(Object.entries(AC2_IDENTICAL).filter(([, reason]) => reason.trim() === "" || /TODO|FIXME|TBD/.test(reason))).toEqual([]);
  });

  it("every other non-empty value differs from English", () => {
    const same: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(english[ns])) {
        const ms = valueOf(malay[ns], key) ?? "";
        if (value !== "" && ms === value && !(`${ns}.${key}` in AC2_IDENTICAL)) same.push(`${ns}.${key}`);
      }
    }
    expect(same).toEqual([]);
  });
});

describe("shared words stay on both sides, checked on literal text only", () => {
  it("a shared code or brand is in the Malay literal text exactly when it is in the English literal text", () => {
    const problems: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, en] of leaves(english[ns])) {
        const ms = valueOf(malay[ns], key) ?? "";
        const enLit = literalText(parseOrThrow(en));
        const msLit = literalText(parseOrThrow(ms));
        const skip = SHARED_CODE_EXCEPTIONS[`${ns}.${key}`] ?? [];
        for (const word of SHARED_WORDS.filter((w) => !skip.includes(w))) {
          const inEn = wholeWord(word).test(enLit);
          const inMs = wholeWord(word).test(msLit);
          if (inEn !== inMs) problems.push(`${ns}.${key}: "${word}" en=${inEn} ms=${inMs}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("each per-key loanword is in both the English and the Malay literal text of that key", () => {
    const problems: string[] = [];
    for (const [path, words] of Object.entries(SHARED_BY_KEY)) {
      const [ns, ...rest] = path.split(".");
      const key = rest.join(".");
      const enLit = literalText(parseOrThrow(valueOf(english[ns as PartCNs], key) ?? ""));
      const msLit = literalText(parseOrThrow(valueOf(malay[ns as PartCNs], key) ?? ""));
      for (const [word, reason] of Object.entries(words)) {
        if (!reason.trim()) problems.push(`${path}: "${word}" has no reason`);
        if (!wholeWordI(word).test(enLit)) problems.push(`${path}: "${word}" not in English literal text`);
        if (!wholeWordI(word).test(msLit)) problems.push(`${path}: "${word}" not in Malay literal text`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("bans: placeholders, Indonesian forms, and the word ejen", () => {
  it("contains no TODO, FIXME or TBD in any value", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(malay[ns])) if (PLACEHOLDER.test(value)) hits.push(`${ns}.${key}`);
    }
    expect(hits).toEqual([]);
  });

  it("uses no Indonesian form", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(malay[ns])) if (INDONESIAN_ISMS.test(value)) hits.push(`${ns}.${key}: ${value}`);
    }
    expect(hits).toEqual([]);
  });

  it("uses ejen only in 'Ejen kastam' (AI is never an ejen)", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(malay[ns])) {
        if (/ejen/i.test(value.replace(/ejen kastam/gi, ""))) hits.push(`${ns}.${key}: ${value}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("every Malay part C key renders through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Malay text, no [i18n] warnings, no raw keys, no English render`, () => {
      const pairs = leaves(malay[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        const source = valueOf(english[ns], key) ?? "";
        const ms = valueOf(malay[ns], key) ?? "";
        expect(rendered, key).toBeTypeOf("string");
        if (source !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        if (source !== "" && ms === source) expect(`${ns}.${key}` in AC2_IDENTICAL, key).toBe(true);
      }
    });
  }
});

describe("LOADERS.ms registers every part C namespace", () => {
  it("contains each of the eight namespaces (containment, not an exact set)", () => {
    const registered = Object.keys(LOADERS.ms ?? {});
    for (const ns of NAMESPACES) expect(registered, ns).toContain(ns);
  });
});

// The shipment record and the print gallery read the ids and mock API below; keep them in one place.
function shipmentId2() {
  return shipmentId(2);
}

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));

describe("the shipment record renders its tabs in Malay", () => {
  afterEach(() => {
    setApiMode(null);
    setCurrentDemo(null);
    resetShipmentsMock();
  });

  it("tab labels are Malay, no English tab label is left, and no [i18n] warning", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    const detail = await mockShipmentsApi.get(shipmentId2());
    const { ShipmentRecord } = await import("@/components/shipments/record/shipment-record");
    const Record = ShipmentRecord as unknown as ComponentType<{ routeKey: string; children?: ReactNode }>;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = renderWithProviders(
        createElement(
          Provide,
          { locale: "ms", messages: msMessages },
          createElement(Suspense, { fallback: null }, createElement(Record, { routeKey: detail.ref }, createElement("div", null, "child"))),
        ),
      );
      expect(await screen.findByRole("navigation", { name: "Bahagian penghantaran" })).toBeTruthy();
      for (const label of ["Rakan niaga", "Kargo", "Dokumen", "Kastam"]) {
        expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      }
      const text = container.textContent ?? "";
      for (const english of ["Parties", "Cargo", "Documents", "Customs", "Tasks"]) {
        expect(text).not.toMatch(new RegExp(`\\b${english}\\b`));
      }
      const i18nWarnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]") && /shipments|shipment-ops/.test(m));
      expect(i18nWarnings).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("the print gallery renders in Malay", () => {
  it("the heading is Reka letak cetakan, the commercial invoice card is Invois komersial, and no English gallery label is left", async () => {
    setApiMode("mock");
    const { PrintGalleryScreen } = await import("@/components/print/print-gallery-screen");
    const Gallery = PrintGalleryScreen as unknown as ComponentType;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = renderWithProviders(createElement(Provide, { locale: "ms", messages: msMessages }, createElement(Suspense, { fallback: null }, createElement(Gallery))));
      expect(await screen.findByRole("heading", { level: 1, name: "Reka letak cetakan" })).toBeTruthy();
      expect(screen.getAllByText("Invois komersial").length).toBeGreaterThan(0);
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

describe("AC3 the commercial invoice renders in Malay", () => {
  it("renders ci-in-sa-0047 with the ms print catalogue in the zh slot, with the Malay literals and no English labels", () => {
    const sample = findSample("commercial-invoice", "ci-in-sa-0047");
    if (!sample) throw new Error("sample ci-in-sa-0047 is missing");
    const { container } = render(<PrintDocument data={sample.data} lang="zh" paper="A4" id="ci-in-sa-0047" />);
    expect(container.querySelector("h1")).toHaveTextContent("Invois komersial");
    const text = container.textContent ?? "";
    // The commercial invoice layout shows buyer, consignee and notify parties (it has no shipper cell).
    for (const malayLabel of ["Pembeli", "Penerima", "Pihak untuk dimaklumkan", "Pelabuhan muat"]) {
      expect(text, malayLabel).toContain(malayLabel);
    }
    for (const english of ["Commercial invoice", "Shipper", "Consignee", "Notify party", "Marks and numbers"]) {
      expect(text, english).not.toContain(english);
    }
  });
});

describe("the commercial invoice print key paths resolve in Malay", () => {
  it("merges the ms print catalogue over English and resolves the invoice key paths", () => {
    const merged = mergeMessages(PRINT_CATALOGUES.en, msPrint as unknown as Messages);
    const t = createTranslator({ locale: "ms", messages: merged, onError: () => {}, getMessageFallback: ({ key }) => key }) as unknown as (key: string) => string;
    expect(t("doc.label.shipper")).toBe("Pengirim");
    expect(t("doc.label.consignee")).toBe("Penerima");
    expect(t("kinds.commercial-invoice")).toBe("Invois komersial");
    expect(findSample("commercial-invoice", "ci-in-sa-0047")).toBeDefined();
  });
});
