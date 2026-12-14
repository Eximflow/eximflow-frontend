/**
 * #110 AC1/AC3: every key of the vi part C catalogues (shipments, shipment-ops, documents, reports, ai, purser, portals,
 * print) has the same key set and order as English and the same ICU structure (arguments, select and plural labels,
 * `#` per branch, rich-text tags). Each key resolves through the real provider and useT with Vietnamese text (no
 * "[i18n]" warning, no raw key path, no unfilled placeholder). The shipment record tabs, the commercial invoice print
 * layout and the print gallery render in Vietnamese.
 *
 * Exceptions are explicit maps from key to a reason: a value may equal English (IDENTICAL_OK), a value may have no
 * diacritics (NO_DIACRITIC_OK), and Vietnamese may name a container, pallet or email where English does not
 * (REVERSE_GLOSS_OK). Shared terms are listed per key in SHARED_PER_KEY.
 */
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrintDocument } from "@/components/print/print-document";
import { PrintGalleryScreen } from "@/components/print/print-gallery-screen";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { Providers } from "@/components/ui/__tests__/helpers";
import { mockShipmentsApi } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { findSample } from "@/lib/print/samples";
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

// The print layout reads its labels from the zh slot for lang="zh"; the vi catalogue is mounted there so the
// commercial invoice renders in Vietnamese (DOC_LANGS in lib/print/i18n.ts does not list vi).
vi.mock("@/messages/zh-Hans/print.json", async () => await import("@/messages/vi/print.json"));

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

/** Keys whose Vietnamese value equals English, with the reason. Keys are `namespace.path`. */
const IDENTICAL_OK = new Map<string, string>([
  ["shipments.load.fcl", "identical to English, code or abbreviation: FCL"],
  ["shipments.load.lcl", "identical to English, code or abbreviation: LCL"],
  ["shipments.route.etd", "identical to English, code or abbreviation: ETD"],
  ["shipments.route.eta", "identical to English, code or abbreviation: ETA"],
  ["shipments.record.facts.etd", "identical to English, code or abbreviation: ETD"],
  ["shipments.record.facts.eta", "identical to English, code or abbreviation: ETA"],
  ["shipments.record.actions.next", "identical to English, format string with placeholders only: {label}"],
  ["shipments.parties.incoterm", "identical to English, shared word spelled the same in Vietnamese: Incoterm"],
  ["shipments.parties.etd", "identical to English, code or abbreviation: ETD"],
  ["shipments.parties.eta", "identical to English, code or abbreviation: ETA"],
  ["shipments.cargo.inKg", "identical to English, format string with placeholders only: = {value} kg"],
  ["shipments.cargo.col.no", "identical to English, code or abbreviation: #"],
  ["shipments.milestones.editTitle", "identical to English, format string with placeholders only: {milestone}"],
  ["shipments.trip.permitLabel.IN", "identical to English, shared word spelled the same in Vietnamese: E-way bill"],
  ["shipments.tracking.source.ai", "identical to English, code or abbreviation: AI"],
  ["shipments.tracking.subs.refType.container", "identical to English, shared word spelled the same in Vietnamese: Container"],
  ["shipments.freight.lane", "identical to English, format string with placeholders only: {lane} · {count} × {equipment}"],
  ["shipments.messages.email", "identical to English, shared word spelled the same in Vietnamese: Email"],
  ["shipments.messages.whatsapp", "identical to English, shared word spelled the same in Vietnamese: WhatsApp"],
  ["shipments.list.col.etd", "identical to English, code or abbreviation: ETD"],
  ["shipments.list.col.eta", "identical to English, code or abbreviation: ETA"],
  ["shipments.list.timeline.row", "identical to English, format string with placeholders only: {ref}, {phase}"],
  ["shipments.splitMerge.field.incoterm", "identical to English, shared word spelled the same in Vietnamese: Incoterm"],
  ["shipment-ops.si.vgm", "identical to English, shared word spelled the same in Vietnamese: VGM {vgm}"],
  ["shipment-ops.si.email", "identical to English, shared word spelled the same in Vietnamese: Email"],
  ["shipment-ops.si.whatsapp", "identical to English, shared word spelled the same in Vietnamese: WhatsApp"],
  ["shipment-ops.si.paperVgm", "identical to English, shared word spelled the same in Vietnamese: VGM {vgm} {unit}"],
  ["shipment-ops.booking.etd", "identical to English, code or abbreviation: ETD"],
  ["shipment-ops.booking.eta", "identical to English, code or abbreviation: ETA"],
  ["shipment-ops.booking.imo", "identical to English, shared word spelled the same in Vietnamese: IMO {imo}"],
  ["shipment-ops.td.awb", "identical to English, code or abbreviation: AWB"],
  ["shipment-ops.containers.noun", "identical to English, shared word spelled the same in Vietnamese: container"],
  ["shipment-ops.allocate.linePackages", "identical to English, format string with placeholders only: {count} {type}"],
  ["shipment-ops.containerForm.numberPlaceholder", "identical to English, code or abbreviation: ABCU 123456 5"],
  ["shipment-ops.packingForm.suggestion", "identical to English, format string with placeholders only: {packages} × {name}"],
  ["shipment-ops.packingForm.col.container", "identical to English, shared word spelled the same in Vietnamese: Container"],
  ["shipment-ops.packingForm.col.pallet", "identical to English, shared word spelled the same in Vietnamese: Pallet"],
  ["shipment-ops.packingForm.col.m3", "identical to English, shared word spelled the same in Vietnamese: m³"],
  ["shipment-ops.dgForm.ems", "identical to English, shared word spelled the same in Vietnamese: EmS"],
  ["shipment-ops.labels.perPallet", "identical to English, shared word spelled the same in Vietnamese: Pallet"],
  ["documents.editor.fields.incoterm", "identical to English, shared word spelled the same in Vietnamese: Incoterm"],
  ["documents.editor.fields.swift", "identical to English, code or abbreviation: SWIFT/BIC"],
  ["documents.sets.screen.channels.email", "identical to English, shared word spelled the same in Vietnamese: Email"],
  ["documents.courier.names.dhl", "identical to English, shared word spelled the same in Vietnamese: DHL Express"],
  ["documents.courier.names.fedex", "identical to English, shared word spelled the same in Vietnamese: FedEx"],
  ["documents.courier.names.ups", "identical to English, code or abbreviation: UPS"],
  ["documents.courier.names.aramex", "identical to English, shared word spelled the same in Vietnamese: Aramex"],
  ["documents.courier.names.tnt", "identical to English, code or abbreviation: TNT"],
  ["documents.courier.names.bluedart", "identical to English, shared word spelled the same in Vietnamese: Blue Dart"],
  ["documents.list.size.B", "identical to English, format string with placeholders only: {value} B"],
  ["documents.list.size.KB", "identical to English, format string with placeholders only: {value} KB"],
  ["documents.list.size.MB", "identical to English, format string with placeholders only: {value} MB"],
  ["documents.list.size.GB", "identical to English, format string with placeholders only: {value} GB"],
  ["documents.required.description", "identical to English, format string with placeholders only: {ref} · {party}"],
  ["documents.dispatch.titleExisting", "identical to English, format string with placeholders only: {courier} · {awb}"],
  ["documents.versions.diffTitle", "identical to English, format string with placeholders only: v{from} → v{to}"],
  ["documents.templates.copyName", "identical to English, format string with placeholders only: {type} ({language})"],
  ["documents.templates.brand.logo", "identical to English, shared word spelled the same in Vietnamese: Logo"],
  ["documents.templates.sourceHint", "identical to English, format string with placeholders only: '{{ value }}', '{% for %}', '{% if %}'"],
  ["documents.origin.row.issuedOn", "identical to English, format string with placeholders only: {date}"],
  ["documents.signatures.fingerprint", "identical to English, shared word spelled the same in Vietnamese: SHA-256 {value}"],
  ["documents.legalisation.kind.apostille", "identical to English, shared word spelled the same in Vietnamese: Apostille"],
  ["reports.columns.shipment-register.etd", "identical to English, code or abbreviation: ETD"],
  ["reports.columns.shipment-register.eta", "identical to English, code or abbreviation: ETA"],
  ["reports.columns.pending-documents.etd", "identical to English, code or abbreviation: ETD"],
  ["reports.columns.export-register.fob", "identical to English, code or abbreviation: FOB"],
  ["reports.columns.margin.etd", "identical to English, code or abbreviation: ETD"],
  ["reports.columns.freight.teu", "identical to English, code or abbreviation: TEU"],
  ["reports.columns.freight.etd", "identical to English, code or abbreviation: ETD"],
  ["reports.filters.shipment-register.etd", "identical to English, code or abbreviation: ETD"],
  ["reports.filters.margin.etd", "identical to English, code or abbreviation: ETD"],
  ["reports.filters.freight.etd", "identical to English, code or abbreviation: ETD"],
  ["reports.schemes.rodtep", "identical to English, shared word spelled the same in Vietnamese: RoDTEP"],
  ["reports.schemes.rosctl", "identical to English, shared word spelled the same in Vietnamese: RoSCTL"],
  ["reports.licenceTypes.epcg", "identical to English, code or abbreviation: EPCG"],
  ["reports.viewer.rateItem", "identical to English, format string with placeholders only: 1 {currency} = {rate} {base}"],
  ["reports.export.format.xlsx", "identical to English, shared word spelled the same in Vietnamese: Excel"],
  ["reports.export.format.csv", "identical to English, code or abbreviation: CSV"],
  ["reports.export.format.pdf", "identical to English, code or abbreviation: PDF"],
  ["reports.packs.BD", "identical to English, shared word spelled the same in Vietnamese: Bangladesh"],
  ["reports.packs.LK", "identical to English, shared word spelled the same in Vietnamese: Sri Lanka"],
  ["reports.packs.PK", "identical to English, shared word spelled the same in Vietnamese: Pakistan"],
  ["reports.packs.NG", "identical to English, shared word spelled the same in Vietnamese: Nigeria"],
  ["ai.automationNames.purser", "identical to English, shared word spelled the same in Vietnamese: Purser"],
  ["ai.desks.modeSet", "identical to English, format string with placeholders only: {desk}: {mode}."],
  ["ai.desks.caseHeading", "identical to English, format string with placeholders only: {ref} · {desk}"],
  ["ai.approvals.moreRisks", "identical to English, format string with placeholders only: +{count}"],
  ["ai.approvals.decidedByAt", "identical to English, format string with placeholders only: {name} · {time}"],
  ["ai.runs.duration.ms", "identical to English, format string with placeholders only: {n} ms"],
  ["ai.runs.duration.s", "identical to English, format string with placeholders only: {n} s"],
  ["ai.channels.email", "identical to English, shared word spelled the same in Vietnamese: Email"],
  ["ai.channels.whatsapp", "identical to English, shared word spelled the same in Vietnamese: WhatsApp"],
  ["purser.page.title", "identical to English, shared word spelled the same in Vietnamese: Purser"],
  ["purser.voice.origin.web", "identical to English, shared word spelled the same in Vietnamese: Web"],
  ["purser.voice.origin.owner_whatsapp", "identical to English, shared word spelled the same in Vietnamese: WhatsApp"],
  ["purser.external.ms", "identical to English, format string with placeholders only: {count} ms"],
  ["purser.exceptions.eta", "identical to English, code or abbreviation: ETA"],
  ["purser.exceptions.etd", "identical to English, code or abbreviation: ETD"],
  ["purser.switches.group.assistant", "identical to English, shared word spelled the same in Vietnamese: Purser"],
  ["portals.portal.shipments.dates", "identical to English, shared word spelled the same in Vietnamese: ETD → ETA"],
  ["portals.portal.shipments.etd", "identical to English, shared word spelled the same in Vietnamese: ETD {date}"],
  ["portals.portal.shipments.eta", "identical to English, shared word spelled the same in Vietnamese: ETA {date}"],
  ["portals.people.email", "identical to English, shared word spelled the same in Vietnamese: Email"],
  ["print.ui.paperSize.A4", "identical to English, code or abbreviation: A4"],
  ["print.ui.paperSize.Letter", "identical to English, shared word spelled the same in Vietnamese: Letter"],
  ["print.doc.unit.kg", "identical to English, shared word spelled the same in Vietnamese: kg"],
  ["print.doc.label.incoterm", "identical to English, shared word spelled the same in Vietnamese: Incoterm"],
  ["print.doc.label.etd", "identical to English, code or abbreviation: ETD"],
  ["print.doc.label.eta", "identical to English, code or abbreviation: ETA"],
  ["print.doc.col.cbm", "identical to English, code or abbreviation: CBM"],
  ["print.doc.col.container", "identical to English, shared word spelled the same in Vietnamese: Container"],
  ["print.doc.sign.placeDate", "identical to English, format string with placeholders only: {place}, {date}"],
  ["print.doc.vgm.vgm", "identical to English, shared word spelled the same in Vietnamese: VGM kg"],
  ["print.doc.dg.pg", "identical to English, code or abbreviation: PG"],
]);

/** Keys whose whole Vietnamese value is ASCII, with the reason it has no diacritics. */
const NO_DIACRITIC_OK = new Map<string, string>([
  ["shipments.record.actions.print", "no diacritics, English: Print"],
  ["documents.fromSample.panel.page", "no diacritics, English: Page {page}"],
  ["shipments.record.tabs.containers", "no diacritics, English: Containers"],
  ["shipments.share.done", "no diacritics, English: Done"],
  ["shipments.documents.rules", "no diacritics, English: From {source}"],
  ["shipments.tracking.state.done", "no diacritics, English: done"],
  ["shipments.freight.basisLabel.per_container", "no diacritics, English: Per container"],
  ["shipments.tasks.priority.high", "no diacritics, English: High"],
  ["shipments.splitMerge.child.container", "no diacritics, English: containers"],
  ["shipment-ops.si.pane", "no diacritics, English: View"],
  ["shipment-ops.rollover.to", "no diacritics, English: To"],
  ["shipment-ops.rollover.after", "no diacritics, English: After"],
  ["shipment-ops.td.bl", "no diacritics, English: BL"],
  ["shipment-ops.containers.title", "no diacritics, English: Containers"],
  ["shipment-ops.containers.tile.containers", "no diacritics, English: Containers"],
  ["shipment-ops.containers.boxes", "no diacritics, English: Containers"],
  ["shipment-ops.containers.count", "no diacritics, English: {count, plural, one {# container} other {# containers}}"],
  ["shipment-ops.allocate.done", "no diacritics, English: Done"],
  ["shipment-ops.vgmForm.title", "no diacritics, English: VGM for {number}"],
  ["shipment-ops.packingForm.col.l", "no diacritics, English: L"],
  ["shipment-ops.packingForm.col.w", "no diacritics, English: W"],
  ["shipment-ops.packingForm.col.h", "no diacritics, English: H"],
  ["shipment-ops.dgForm.containers", "no diacritics, English: Containers"],
  ["documents.board.done", "no diacritics, English: Done"],
  ["documents.fieldGroups.equipment", "no diacritics, English: Containers"],
  ["documents.sets.screen.sendResultClose", "no diacritics, English: Done"],
  ["documents.viewer.pages", "no diacritics, English: {count, plural, one {# page} other {# pages}}"],
  ["documents.viewer.panePages", "no diacritics, English: Pages"],
  ["documents.review.done", "no diacritics, English: Done"],
  ["documents.designer.pane.page", "no diacritics, English: Page"],
  ["documents.designer.pane.pageSettings", "no diacritics, English: Page"],
  ["documents.designer.page", "no diacritics, English: Page"],
  ["documents.designer.showItem", "no diacritics, English: Print {item}"],
  ["documents.designer.columns.two", "no diacritics, English: Two"],
  ["documents.designer.summary.title", "no diacritics, English: The page"],
  ["documents.origin.actions.view", "no diacritics, English: View"],
  ["documents.legalisation.step.doneOnText", "no diacritics, English: Done {date}"],
  ["reports.columns.shipment-register.containers", "no diacritics, English: Containers"],
  ["reports.columns.lc.lc", "no diacritics, English: LC"],
  ["reports.columns.margin.revenue_base", "no diacritics, English: Revenue"],
  ["reports.viewer.inTime", "no diacritics, English: in {when}"],
  ["reports.viewer.print", "no diacritics, English: Print"],
  ["reports.viewer.trackState.done", "no diacritics, English: done"],
  ["reports.schedule.daysShort.1", "no diacritics, English: Mon"],
  ["reports.schedule.daysShort.2", "no diacritics, English: Tue"],
  ["reports.schedule.daysShort.3", "no diacritics, English: Wed"],
  ["reports.schedule.daysShort.4", "no diacritics, English: Thu"],
  ["reports.schedule.daysShort.5", "no diacritics, English: Fri"],
  ["reports.schedule.daysShort.6", "no diacritics, English: Sat"],
  ["reports.schedule.daysShort.7", "no diacritics, English: Sun"],
  ["reports.dashboard.done", "no diacritics, English: Done"],
  ["reports.dashboard.groupBy", "no diacritics, English: By"],
  ["reports.dashboard.byTitle", "no diacritics, English: {report} by {by}"],
  ["ai.desks.itemStates.done", "no diacritics, English: Done"],
  ["ai.approvals.tray.done", "no diacritics, English: Done"],
  ["ai.runs.totals.tokens", "no diacritics, English: Tokens"],
  ["ai.runs.tokens", "no diacritics, English: Tokens"],
  ["purser.composer.counter", "no diacritics, English: {count} / 4,000"],
  ["purser.regwatch.views", "no diacritics, English: View"],
  ["purser.external.toolKind.write", "no diacritics, English: Write"],
  ["purser.usage.unit.page", "no diacritics, English: {count, plural, one {# page} other {# pages}}"],
  ["purser.usage.unit.container_month", "no diacritics, English: {count, plural, one {# container} other {# containers}}"],
  ["portals.share.public.containers", "no diacritics, English: Containers"],
  ["portals.share.done", "no diacritics, English: Done"],
  ["portals.portal.requestState.done", "no diacritics, English: Done"],
  ["print.ui.preview.printShort", "no diacritics, English: Print"],
  ["print.ui.preview.pages", "no diacritics, English: {count, plural, one {# page} other {# pages}}"],
  ["print.doc.label.containers", "no diacritics, English: Containers"],
]);

/**
 * Keys where Vietnamese names a container, pallet or email for an English term that has no such word (a reefer,
 * detention, demurrage or depot phrase, or the verb "emailed"). Each reason quotes the English source.
 */
const REVERSE_GLOSS_OK = new Map<string, string>([
  ["shipments.tracking.freeKind.demurrage", "Vietnamese names a container, pallet or email where English says: Demurrage"],
  ["shipments.tracking.freeKind.combined", "Vietnamese names a container, pallet or email where English says: Demurrage and detention"],
  ["shipments.freeTime.kind.origin_detention", "Vietnamese names a container, pallet or email where English says: Detention at origin"],
  ["shipments.freeTime.kind.demurrage", "Vietnamese names a container, pallet or email where English says: Demurrage at destination"],
  ["shipments.freight.perDiem", "Vietnamese names a container, pallet or email where English says: Assumed per diem"],
  ["shipment-ops.booking.depot", "Vietnamese names a container, pallet or email where English says: Empty pick-up depot"],
  ["shipment-ops.containers.reeferAt", "Vietnamese names a container, pallet or email where English says: Reefer {temp} °C"],
  ["shipment-ops.containers.overweight", "Vietnamese names a container, pallet or email where English says: Heavier than this type usually carries. Check the CSC plate."],
  ["shipment-ops.containerForm.numberHint", "Vietnamese names a container, pallet or email where English says: 4 letters and 7 digits, as on the doors."],
  ["shipment-ops.containerForm.reefer", "Vietnamese names a container, pallet or email where English says: Reefer"],
  ["shipment-ops.containerForm.reeferMismatch", "Vietnamese names a container, pallet or email where English says: This size/type isn't a reefer. Check the type."],
  ["shipment-ops.ai.readContainer", "Vietnamese names a container, pallet or email where English says: Read release order"],
  ["reports.schedule.listMeta", "Vietnamese names a container, pallet or email where English says: Reports and dashboards emailed on a schedule"],
  ["reports.dashboard.inUseTitle", "Vietnamese names a container, pallet or email where English says: Still emailed on a schedule"],
]);

/** Codes, brands and units that keep the same Latin form in every value that uses them. */
const SHARED_GLOBAL: [string, string][] = [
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

/**
 * Per-key shared terms (Container, Pallet, Email). Each key whose English names one of these must list it here, and the
 * Vietnamese value must keep the same word. Reason says why the word is shared rather than translated.
 */
const SHARED_PER_KEY = new Map<string, { terms: [string, string][]; reason: string }>([
  ["shipments.milestone.EMPTY_PICKUP", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.milestone.STUFFED", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.record.tabs.containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.parties.fcl", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.cargo.packed", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.cargo.openContainers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.planning.issue.line_has_contents", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.trip.containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.tracking.source.email", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["shipments.tracking.kind.rolled_container", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.tracking.subs.needRef", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.tracking.subs.refType.container", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.freeTime.totalLabel", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.freight.enterDescription", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.freight.basisLabel.per_container", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipments.messages.description", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["shipments.messages.email", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["shipments.splitMerge.child.container", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgm.method.method_1", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgm.error.vgm_tare_required", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgm.error.vgm_not_above_tare", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgm.error.vgm_exceeds_max_gross", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgm.error.container_number_required", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.container.number.required", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.container.number.format", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.container.number.container_exists", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.container.overAllocated", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.packingCheck.container_contents_mismatch", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.packingCheck.package_unallocated", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.si.issue.containers_missing", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.si.issue.container_unnumbered", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.si.issue.seals_missing", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.si.issue.vgm_missing", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.si.cargo", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.si.editCargo", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.si.email", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["shipment-ops.si.noEmail", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["shipment-ops.si.noContactFor", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["shipment-ops.errors.subject_archived", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.errors.container_not_found", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.shortcuts.addContainer", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.shortcuts.allocate", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.title", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.loading", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.loadFailed", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.summary", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.tile.containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.countTeu", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.unnumbered", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.boxes", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.count", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.add", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.emptyTitle", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.emptyBody", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.actions", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.edit", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.remove", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.removed", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.noun", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containers.unnumberedOne", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.allocate.title", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.allocate.body", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.allocate.fill", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.allocate.proposalBody", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.allocate.nothingToFill", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.allocate.moveFrom", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.allocate.help", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containerForm.titleAdd", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containerForm.titleEdit", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containerForm.add", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containerForm.save", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containerForm.saved", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containerForm.number", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containerForm.seal.too_many_seals", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.containerForm.tareHint", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgmForm.method1Help", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgmForm.method2Help", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgmForm.cargoFromContents", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgmForm.packingHint", { terms: [["Pallet", "Pallet"]], reason: "shared trade word, same spelling in Vietnamese (English: Pallet)" }],
  ["shipment-ops.vgmForm.tare", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgmForm.tareHint", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.vgmForm.editContainer", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.packingForm.newBody", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.packingForm.col.container", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.packingForm.col.pallet", { terms: [["Pallet", "Pallet"]], reason: "shared trade word, same spelling in Vietnamese (English: Pallet)" }],
  ["shipment-ops.dgForm.containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.dgForm.packingCertificate", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.dgForm.packingCertificateHint", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.dgForm.lineIssue.no_container", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.closed.body", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.labels.description", { terms: [["Pallet", "Pallet"]], reason: "shared trade word, same spelling in Vietnamese (English: Pallet)" }],
  ["shipment-ops.labels.perPallet", { terms: [["Pallet", "Pallet"]], reason: "shared trade word, same spelling in Vietnamese (English: Pallet)" }],
  ["shipment-ops.loadPlan.emptyBody", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.loadPlan.numberNeeded", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.loadPlan.typicalHint", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.loadPlan.lines", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.loadPlan.noLines", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.loadPlan.warning.dg_mixed_classes", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["shipment-ops.loadPlan.warning.unassigned_packages", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["documents.fieldGroups.equipment", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["documents.sets.screen.channels.email", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["documents.sets.errors.channel_unavailable", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["documents.required.waivePlaceholder", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["documents.designer.blocks.packing.hint", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["documents.designer.items.containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["documents.outOfDate.fields.containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["reports.reports.freight.description", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["reports.columns.shipment-register.containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["reports.status.sea_fcl", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["reports.status.sea_lcl", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["reports.schedule.addRecipient", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["reports.schedule.needsApproval", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["reports.schedule.errors.emailInvalid", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["reports.schedule.noneBody", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["reports.schedule.recipientsHint", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["reports.dashboard.inUse", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["ai.channels.email", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["purser.external.acknowledge", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["purser.external.scopeHelp.read_external_content", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["purser.external.externalBody", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["purser.external.aiOff", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["purser.external.footer", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["purser.exceptions.kind.rolled_container", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["purser.exceptions.emptyBody", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["purser.switches.extended.external_agents.manual", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["purser.usage.distinctContainers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["purser.usage.meter.tracked_containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["purser.usage.unit.container_month", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["portals.share.fields.email", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.share.public.containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["portals.share.issues.email_invalid", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.portal.issues.account.email_invalid", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.portal.signedOutBody", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.portal.notInvited", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.portal.signInAgain", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.portal.signIn.body", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.portal.signIn.unavailable", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.milestone.EMPTY_PICKUP", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["portals.milestone.STUFFED", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["portals.people.inviteHelp", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.people.email", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["portals.people.languageHelp", { terms: [["Email", "Email"]], reason: "shared trade word, same spelling in Vietnamese (English: Email)" }],
  ["print.doc.label.containers", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["print.doc.col.container", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["print.doc.vgm.method1Detail", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["print.doc.vgm.method2Detail", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["print.doc.dg.packingCertificate", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
  ["print.doc.dg.packingText", { terms: [["Container", "Container"]], reason: "shared trade word, same spelling in Vietnamese (English: Container)" }],
]);

/** Writing rule: no value may contain an unfinished marker. */
const UNFINISHED = /TODO|FIXME|TBD/;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** The ICU structure of a message: arguments, select and plural arguments with their labels, `#` per branch, tags. */
function icuSignature(elements: MessageFormatElement[], depth = 0): string[] {
  const out: string[] = [];
  for (const el of elements) {
    if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
    if (el.type === TYPE.argument) out.push(`arg ${el.value}`);
    else if (el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) out.push(`arg ${el.value}:${el.type}`);
    else if (el.type === TYPE.tag) {
      out.push(`tag ${el.value}`);
      out.push(...icuSignature(el.children, depth + 1));
    } else if (el.type === TYPE.select) {
      const labels = Object.keys(el.options).sort();
      out.push(`select ${el.value} [${labels.join(",")}]`);
      for (const label of labels) out.push(...icuSignature(el.options[label].value, depth + 1));
    } else if (el.type === TYPE.plural) {
      const labels = Object.keys(el.options)
        .sort()
        .map((label) => `${label}${containsPound(el.options[label].value) ? "#" : ""}`);
      out.push(`plural ${el.value} offset=${el.offset} [${labels.join(",")}]`);
      for (const label of Object.keys(el.options)) out.push(...icuSignature(el.options[label].value, depth + 1));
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

/** Literal text a reader sees, from the ICU tree: arguments removed, every plural and select branch body kept. */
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

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** Whole-word, case-insensitive match; `plural` also takes "s" or "es". */
function hasTerm(text: string, term: string, plural = false) {
  const suffix = plural ? "(?:e?s)?" : "";
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(term)}${suffix}(?![\\p{L}\\p{N}])`, "iu").test(text);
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

function renderWithClient(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

afterEach(() => cleanup());

const flat = Object.fromEntries(PART_C.map((ns) => [ns, leaves(vietnamese[ns])])) as Record<PartNs, [string, string][]>;
const enFlat = Object.fromEntries(PART_C.map((ns) => [ns, new Map(leaves(english[ns]))])) as Record<PartNs, Map<string, string>>;
const allVi = PART_C.flatMap((ns) => flat[ns].map(([k, v]) => ({ id: `${ns}.${k}`, ns, key: k, value: v, en: enFlat[ns].get(k) ?? "" })));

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
        // Argument order may differ between languages; the set of arguments, labels, # and tags must not.
        expect(icuSignature(parseMessage(value)).sort(), key).toEqual(icuSignature(parseMessage(source)).sort());
      }
    });
  }
});

describe("AC2 identical values", () => {
  it("IDENTICAL_OK lists exactly the keys whose value equals English, each with a reason", () => {
    const same = allVi.filter((r) => r.value === r.en).map((r) => r.id);
    expect(same.filter((k) => !IDENTICAL_OK.has(k))).toEqual([]);
    const known = new Set(allVi.map((r) => r.id));
    expect([...IDENTICAL_OK.keys()].filter((k) => !known.has(k) || !same.includes(k))).toEqual([]);
    for (const [k, reason] of IDENTICAL_OK) expect(reason.trim(), k).not.toBe("");
  });
});

describe("AC2 diacritics", () => {
  it("identifies the merged PDF and includes its cover in the page count", () => {
    expect(viDocuments.sets.screen.mergedPages).toContain("PDF đã ghép gồm trang bìa");
  });

  it("every all-ASCII value is in NO_DIACRITIC_OK with a reason, and every listed key is all-ASCII", () => {
    const ascii = allVi.filter((r) => /^[\x00-\x7F]*$/.test(r.value) && literalText(parseMessage(r.value)).trim() && r.value !== r.en);
    expect(ascii.map((r) => r.id).filter((k) => !NO_DIACRITIC_OK.has(k))).toEqual([]);
    const asciiIds = new Set(ascii.map((r) => r.id));
    expect([...NO_DIACRITIC_OK.keys()].filter((k) => !asciiIds.has(k))).toEqual([]);
    for (const [k, reason] of NO_DIACRITIC_OK) expect(reason.trim(), k).not.toBe("");
  });
});

describe("AC2 shared words", () => {
  it("global codes and brands keep their Latin form wherever English uses them", () => {
    const problems: string[] = [];
    for (const r of allVi) {
      const en = literalText(parseMessage(r.en));
      const vi = literalText(parseMessage(r.value));
      for (const [enTerm, viTerm] of SHARED_GLOBAL) {
        if (hasTerm(en, enTerm, true) && !hasTerm(vi, viTerm)) problems.push(`${r.id}: missing ${viTerm}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("every key whose English names Container, Pallet or Email is listed in SHARED_PER_KEY", () => {
    const missing = allVi
      .filter((r) => ["Container", "Pallet", "Email"].some((t) => hasTerm(literalText(parseMessage(r.en)), t, true)))
      .map((r) => r.id)
      .filter((id) => !SHARED_PER_KEY.has(id));
    expect(missing).toEqual([]);
  });

  it("each SHARED_PER_KEY entry keeps its term in Vietnamese, and has a reason", () => {
    const problems: string[] = [];
    const byId = new Map(allVi.map((r) => [r.id, r]));
    for (const [id, { terms, reason }] of SHARED_PER_KEY) {
      const r = byId.get(id);
      if (!r) {
        problems.push(`${id}: unknown key`);
        continue;
      }
      if (!reason.trim()) problems.push(`${id}: empty reason`);
      const vi = literalText(parseMessage(r.value));
      const en = literalText(parseMessage(r.en));
      for (const [enTerm, viTerm] of terms) {
        if (!hasTerm(en, enTerm, true)) problems.push(`${id}: en lacks ${enTerm}`);
        if (!hasTerm(vi, viTerm)) problems.push(`${id}: vi lacks ${viTerm}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("Vietnamese names a container, pallet or email only where English does, or the key is listed in REVERSE_GLOSS_OK", () => {
    const problems: string[] = [];
    for (const r of allVi) {
      const vi = literalText(parseMessage(r.value));
      const en = literalText(parseMessage(r.en));
      const adds = ["Container", "Pallet", "Email"].some((t) => hasTerm(vi, t) && !hasTerm(en, t, true));
      if (adds && !REVERSE_GLOSS_OK.has(r.id)) problems.push(r.id);
    }
    expect(problems).toEqual([]);
    for (const [k, reason] of REVERSE_GLOSS_OK) expect(reason.trim(), k).not.toBe("");
  });
});

describe("AC2 proforma wording", () => {
  it("a proforma invoice value never says Tạm tính (the subtotal word is used on other documents only)", () => {
    const hits = allVi
      .filter((r) => /proforma/i.test(r.en))
      .filter((r) => /tạm tính/i.test(r.value))
      .map((r) => r.id);
    expect(hits).toEqual([]);
  });
});

describe("AC2 no unfinished markers", () => {
  it("no value contains TODO, FIXME or TBD", () => {
    expect(allVi.filter((r) => UNFINISHED.test(r.value)).map((r) => r.id)).toEqual([]);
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

describe("AC3 the commercial invoice renders in Vietnamese", () => {
  it("renders ci-in-sa-0047 with the vi print catalogue in the zh slot, with Vietnamese labels and English negatives", () => {
    const sample = findSample("commercial-invoice", "ci-in-sa-0047");
    if (!sample) throw new Error("sample ci-in-sa-0047 is missing");
    const { container } = render(<PrintDocument data={sample.data} lang="zh" paper="A4" id="ci-in-sa-0047" />);
    const text = container.textContent ?? "";
    expect(container.querySelector("h1")).toHaveTextContent("Hóa đơn thương mại");
    for (const literal of ["Hóa đơn thương mại", "Người nhận hàng", "Tạm tính", "Mã HS"]) {
      expect(text, literal).toContain(literal);
    }
    for (const english of ["Commercial invoice", "Consignee", "Subtotal", "HS code", "Shipper", "Notify party", "Marks and numbers"]) {
      expect(text, english).not.toContain(english);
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
