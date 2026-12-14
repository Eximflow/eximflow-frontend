/**
 * #119 AC1/AC3: every key of the pt-BR part C catalogues (shipments, shipment-ops, documents, reports, ai, purser,
 * portals, print) has the same key set and order as English, the same ICU structure (arguments and their types, plural
 * and select labels, `#` use, rich-text tags), resolves through the real provider and useT with no "[i18n]" warning, no
 * raw key path and no unfilled placeholder. Values equal to English are allow-listed per key only when they are codes,
 * brands, units, keyboard keys or words that are the same in Brazilian Portuguese. The shipment record tabs and the print
 * gallery render in Brazilian Portuguese, and LOADERS["pt-BR"] registers every part C namespace.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { PrintDocument } from "@/components/print/print-document";
import { PrintGalleryScreen } from "@/components/print/print-gallery-screen";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { mockShipmentsApi, resetShipmentsMock } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { LOADERS } from "@/lib/i18n/loaders.gen";
import type { Messages } from "@/lib/i18n/messages";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import { findSample } from "@/lib/print/samples";
import enAi from "@/messages/en/ai.json";
import enDocuments from "@/messages/en/documents.json";
import enPortals from "@/messages/en/portals.json";
import enPrint from "@/messages/en/print.json";
import enPurser from "@/messages/en/purser.json";
import enReports from "@/messages/en/reports.json";
import enShipmentOps from "@/messages/en/shipment-ops.json";
import enShipments from "@/messages/en/shipments.json";
import ptAi from "@/messages/pt-BR/ai.json";
import ptDocuments from "@/messages/pt-BR/documents.json";
import ptPortals from "@/messages/pt-BR/portals.json";
import ptPrint from "@/messages/pt-BR/print.json";
import ptPurser from "@/messages/pt-BR/purser.json";
import ptReports from "@/messages/pt-BR/reports.json";
import ptShipmentOps from "@/messages/pt-BR/shipment-ops.json";
import ptShipments from "@/messages/pt-BR/shipments.json";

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

const portuguese: Record<PartNs, Tree> = {
  shipments: ptShipments,
  "shipment-ops": ptShipmentOps,
  documents: ptDocuments,
  reports: ptReports,
  ai: ptAi,
  purser: ptPurser,
  portals: ptPortals,
  print: ptPrint,
};

const NAMESPACES = Object.keys(english) as PartNs[];

/**
 * Keys whose pt-BR value is intentionally identical to English, each with the reason. Codes (ETD, ETA, FCL, LCL, HS,
 * VGM, IMO, BL, AWB, FOB, TEU, SWIFT, CSV, PDF, XLSX), brands and carriers, units, paper sizes, placeholders and format
 * strings, and words that Brazilian Portuguese spells the same. A key is listed here only when its value equals English.
 */
const IDENTICAL_OK: Record<string, string> = {
  "shipments.tracks.short.documents": "Docs is spelled the same in Brazilian Portuguese",
  "shipments.tracks.short.regulatory": "Reg. is spelled the same in Brazilian Portuguese",
  "shipments.mode.multimodal": "Multimodal is spelled the same in Brazilian Portuguese",
  "shipments.load.fcl": "code FCL kept as written",
  "shipments.load.lcl": "code LCL kept as written",
  "shipments.deadline.kind.cutoff": "Cut-off is spelled the same in Brazilian Portuguese",
  "shipments.route.etd": "code ETD kept as written",
  "shipments.route.eta": "code ETA kept as written",
  "shipments.record.facts.etd": "code ETD kept as written",
  "shipments.record.facts.eta": "code ETA kept as written",
  "shipments.record.actions.next": "placeholder or format string, no words to translate",
  "shipments.parties.incoterm": "Incoterm is spelled the same in Brazilian Portuguese",
  "shipments.parties.etd": "code ETD kept as written",
  "shipments.parties.eta": "code ETA kept as written",
  "shipments.cargo.inKg": "= {value} kg is spelled the same in Brazilian Portuguese",
  "shipments.cargo.col.no": "placeholder or format string, no words to translate",
  "shipments.cargo.col.volume": "Volume is spelled the same in Brazilian Portuguese",
  "shipments.cargo.totals.volume": "Volume is spelled the same in Brazilian Portuguese",
  "shipments.milestones.editTitle": "placeholder or format string, no words to translate",
  "shipments.trip.permitLabel.IN": "E-way bill is spelled the same in Brazilian Portuguese",
  "shipments.plan.cutoffs.title": "Cut-offs is spelled the same in Brazilian Portuguese",
  "shipments.customs.checklist": "Checklist is spelled the same in Brazilian Portuguese",
  "shipments.customs.checklistFile": "Checklist is spelled the same in Brazilian Portuguese",
  "shipments.freight.lane": "placeholder or format string, no words to translate",
  "shipments.money.col.total": "Total is spelled the same in Brazilian Portuguese",
  "shipments.money.kind.proforma": "Proforma is spelled the same in Brazilian Portuguese",
  "shipments.tasks.priority.normal": "Normal is spelled the same in Brazilian Portuguese",
  "shipments.messages.whatsapp": "WhatsApp is spelled the same in Brazilian Portuguese",
  "shipments.list.col.etd": "code ETD kept as written",
  "shipments.list.col.eta": "code ETA kept as written",
  "shipments.list.timeline.row": "placeholder or format string, no words to translate",
  "shipments.list.timeline.cutoff": "Cut-off is spelled the same in Brazilian Portuguese",
  "shipments.list.calendar.kind.cutoff": "Cut-off is spelled the same in Brazilian Portuguese",
  "shipments.splitMerge.field.incoterm": "Incoterm is spelled the same in Brazilian Portuguese",
  "shipment-ops.si.vgm": "code VGM kept as written",
  "shipment-ops.si.whatsapp": "WhatsApp is spelled the same in Brazilian Portuguese",
  "shipment-ops.si.hs": "code HS kept as written",
  "shipment-ops.si.paperVgm": "code VGM kept as written",
  "shipment-ops.cutoffs.title": "Cut-offs is spelled the same in Brazilian Portuguese",
  "shipment-ops.cutoffs.dialogTitle": "Cut-offs is spelled the same in Brazilian Portuguese",
  "shipment-ops.booking.etd": "code ETD kept as written",
  "shipment-ops.booking.eta": "code ETA kept as written",
  "shipment-ops.booking.imo": "code IMO kept as written",
  "shipment-ops.rollover.cutoff": "Cut-off is spelled the same in Brazilian Portuguese",
  "shipment-ops.td.bl": "code BL kept as written",
  "shipment-ops.td.awb": "code AWB kept as written",
  "shipment-ops.containers.reeferAt": "Reefer {temp} \u00b0C is spelled the same in Brazilian Portuguese",
  "shipment-ops.containers.volume": "Volume is spelled the same in Brazilian Portuguese",
  "shipment-ops.allocate.linePackages": "placeholder or format string, no words to translate",
  "shipment-ops.containerForm.reefer": "Reefer is spelled the same in Brazilian Portuguese",
  "shipment-ops.containerForm.numberPlaceholder": "ABCU 123456 5 is spelled the same in Brazilian Portuguese",
  "shipment-ops.packingList.state.final": "Final is spelled the same in Brazilian Portuguese",
  "shipment-ops.packingForm.m3": "Volume m\u00b3 is spelled the same in Brazilian Portuguese",
  "shipment-ops.packingForm.suggestion": "placeholder or format string, no words to translate",
  "shipment-ops.packingForm.col.m3": "m\u00b3 is spelled the same in Brazilian Portuguese",
  "shipment-ops.packingForm.volume": "Volume is spelled the same in Brazilian Portuguese",
  "shipment-ops.dgForm.final": "Final \u00b7 {number} is spelled the same in Brazilian Portuguese",
  "shipment-ops.dgForm.finalTitle": "Final is spelled the same in Brazilian Portuguese",
  "shipment-ops.dgForm.finalShort": "Final. is spelled the same in Brazilian Portuguese",
  "shipment-ops.dgForm.ems": "brand EmS kept as written",
  "shipment-ops.loadPlan.volume": "Volume is spelled the same in Brazilian Portuguese",
  "documents.editor.fields.incoterm": "Incoterm is spelled the same in Brazilian Portuguese",
  "documents.editor.fields.total": "Total is spelled the same in Brazilian Portuguese",
  "documents.editor.fields.swift": "code SWIFT kept as written",
  "documents.sets.screen.final": "Final is spelled the same in Brazilian Portuguese",
  "documents.courier.names.dhl": "brand DHL kept as written",
  "documents.courier.names.fedex": "brand FedEx kept as written",
  "documents.courier.names.ups": "brand UPS kept as written",
  "documents.courier.names.aramex": "brand Aramex kept as written",
  "documents.courier.names.tnt": "brand TNT kept as written",
  "documents.courier.names.bluedart": "brand Blue Dart kept as written",
  "documents.list.size.B": "{value} B is spelled the same in Brazilian Portuguese",
  "documents.list.size.KB": "{value} KB is spelled the same in Brazilian Portuguese",
  "documents.list.size.MB": "{value} MB is spelled the same in Brazilian Portuguese",
  "documents.list.size.GB": "{value} GB is spelled the same in Brazilian Portuguese",
  "documents.required.description": "placeholder or format string, no words to translate",
  "documents.dispatch.titleExisting": "placeholder or format string, no words to translate",
  "documents.versions.final": "Final is spelled the same in Brazilian Portuguese",
  "documents.versions.diffTitle": "v{from} \u2192 v{to} is spelled the same in Brazilian Portuguese",
  "documents.templates.copyName": "placeholder or format string, no words to translate",
  "documents.templates.sourceHint": "'{{ value }}', '{% for %}', '{% if %}' is spelled the same in Brazilian Portuguese",
  "documents.variants.layout": "Layout is spelled the same in Brazilian Portuguese",
  "documents.origin.row.issuedOn": "placeholder or format string, no words to translate",
  "documents.signatures.fingerprint": "SHA-256 {value} is spelled the same in Brazilian Portuguese",
  "reports.columns.shipment-register.etd": "code ETD kept as written",
  "reports.columns.shipment-register.eta": "code ETA kept as written",
  "reports.columns.pending-documents.etd": "code ETD kept as written",
  "reports.columns.ageing.total": "Total is spelled the same in Brazilian Portuguese",
  "reports.columns.ageing.total_base": "Total (base) is spelled the same in Brazilian Portuguese",
  "reports.columns.export-register.fob": "code FOB kept as written",
  "reports.columns.export-register.fob_base": "code FOB kept as written",
  "reports.columns.margin.etd": "code ETD kept as written",
  "reports.columns.freight.teu": "code TEU kept as written",
  "reports.columns.freight.etd": "code ETD kept as written",
  "reports.filters.shipment-register.etd": "code ETD kept as written",
  "reports.filters.margin.etd": "code ETD kept as written",
  "reports.filters.freight.etd": "code ETD kept as written",
  "reports.schemes.rodtep": "brand RoDTEP kept as written",
  "reports.schemes.rosctl": "RoSCTL is spelled the same in Brazilian Portuguese",
  "reports.licenceTypes.advance_authorisation": "Advance Authorisation is spelled the same in Brazilian Portuguese",
  "reports.licenceTypes.epcg": "EPCG is spelled the same in Brazilian Portuguese",
  "reports.viewer.total": "Total is spelled the same in Brazilian Portuguese",
  "reports.viewer.subtotal": "Subtotal is spelled the same in Brazilian Portuguese",
  "reports.viewer.rateItem": "1 {currency} = {rate} {base} is spelled the same in Brazilian Portuguese",
  "reports.export.format.xlsx": "Excel is spelled the same in Brazilian Portuguese",
  "reports.export.format.csv": "code CSV kept as written",
  "reports.export.format.pdf": "code PDF kept as written",
  "reports.packs.BD": "Bangladesh is spelled the same in Brazilian Portuguese",
  "reports.packs.LK": "Sri Lanka is spelled the same in Brazilian Portuguese",
  "reports.rates.manual": "Manual is spelled the same in Brazilian Portuguese",
  "ai.automationNames.purser": "Purser is spelled the same in Brazilian Portuguese",
  "ai.desks.nextStepsManual": "Checklist is spelled the same in Brazilian Portuguese",
  "ai.desks.modeSet": "placeholder or format string, no words to translate",
  "ai.desks.caseHeading": "placeholder or format string, no words to translate",
  "ai.approvals.moreRisks": "placeholder or format string, no words to translate",
  "ai.approvals.decidedByAt": "placeholder or format string, no words to translate",
  "ai.runs.prompt": "Prompt is spelled the same in Brazilian Portuguese",
  "ai.runs.totals.tokens": "Tokens is spelled the same in Brazilian Portuguese",
  "ai.runs.duration.ms": "{n} ms is spelled the same in Brazilian Portuguese",
  "ai.runs.duration.s": "{n} s is spelled the same in Brazilian Portuguese",
  "ai.runs.duration.min": "{m} min {s} s is spelled the same in Brazilian Portuguese",
  "ai.runs.tokens": "Tokens is spelled the same in Brazilian Portuguese",
  "ai.runs.callStatuses.succeeded": "OK is spelled the same in Brazilian Portuguese",
  "ai.channels.whatsapp": "WhatsApp is spelled the same in Brazilian Portuguese",
  "ai.channels.portal": "Portal is spelled the same in Brazilian Portuguese",
  "ai.readiness.minutesValue": "{ai} min vs {person} min is spelled the same in Brazilian Portuguese",
  "purser.page.title": "Purser is spelled the same in Brazilian Portuguese",
  "purser.voice.origin.web": "Web is spelled the same in Brazilian Portuguese",
  "purser.voice.origin.app": "App is spelled the same in Brazilian Portuguese",
  "purser.voice.origin.owner_whatsapp": "WhatsApp is spelled the same in Brazilian Portuguese",
  "purser.external.logStatus.ok": "OK is spelled the same in Brazilian Portuguese",
  "purser.external.ms": "{count} ms is spelled the same in Brazilian Portuguese",
  "purser.exceptions.eta": "code ETA kept as written",
  "purser.exceptions.etd": "code ETD kept as written",
  "purser.switches.group.assistant": "Purser is spelled the same in Brazilian Portuguese",
  "purser.usage.unit.minute": "{count} min is spelled the same in Brazilian Portuguese",
  "portals.portal.uploadKind.checklist": "Checklist is spelled the same in Brazilian Portuguese",
  "portals.portal.shipments.dates": "code ETA, ETD kept as written",
  "portals.portal.shipments.etd": "code ETD kept as written",
  "portals.portal.shipments.eta": "code ETA kept as written",
  "portals.portal.po.total": "Total is spelled the same in Brazilian Portuguese",
  "print.ui.gallery.count": "{count, plural, one {# layout} other {# layouts}} is spelled the same in Brazilian Portuguese",
  "print.ui.preview.zoom": "Zoom is spelled the same in Brazilian Portuguese",
  "print.ui.paperSize.A4": "A4 is spelled the same in Brazilian Portuguese",
  "print.doc.unit.kg": "kg is spelled the same in Brazilian Portuguese",
  "print.doc.label.incoterm": "Incoterm is spelled the same in Brazilian Portuguese",
  "print.doc.label.etd": "code ETD kept as written",
  "print.doc.label.eta": "code ETA kept as written",
  "print.doc.total.subtotal": "Subtotal is spelled the same in Brazilian Portuguese",
  "print.doc.total.total": "Total{incoterm} is spelled the same in Brazilian Portuguese",
  "print.doc.sign.placeDate": "placeholder or format string, no words to translate",
};

/**
 * Codes and brands the global word check looks for in values that differ from English. A pt-BR value that differs from
 * English and contains one of these, as a whole word in its literal text, must be listed in SHARED_WORD_KEYS.
 */
const SHARED_WORDS = ["AWB", "BL", "CY", "ETA", "ETD", "FCL", "FOB", "HS", "IGST", "IMO", "LCL", "PDF", "TEU", "VGM", "SWIFT", "CSV", "PRN", "LEO", "ARN", "RoDTEP", "EmS", "DHL", "FedEx", "UPS", "Aramex", "TNT", "Blue Dart", "CIF"];

/** Keys whose pt-BR value differs from English and keeps a code or brand from SHARED_WORDS, with the reason. */
const SHARED_WORD_KEYS: Record<string, string> = {
  "documents.fromSample.dropHint": "keeps the file format name PDF as written",
  "documents.fromSample.errors.sample_format_unsupported": "keeps the file format name PDF as written",
  "shipments.milestone.VGM_SUBMITTED": "keeps the code VGM as written",
  "shipments.cutoff.vgm": "keeps the code VGM as written",
  "shipments.cutoff.cy": "keeps the code CY as written",
  "shipments.parties.fcl": "keeps the code FCL as written",
  "shipments.cargo.col.hs": "keeps the code HS as written",
  "shipments.cargo.issue.hs_code_format": "keeps the code HS as written",
  "shipments.milestones.revisedEta": "keeps the code ETA as written",
  "shipments.duplicate.etd": "keeps the code ETD as written",
  "shipments.tracking.eta": "keeps the code ETA as written",
  "shipments.tracking.kind.eta_slip": "keeps the code ETA as written",
  "shipments.tracking.planner.newEta": "keeps the code ETA as written",
  "shipments.tracking.planner.manualBody": "keeps the code ETA as written",
  "shipments.create.etaBeforeEtd": "keeps the code ETD, ETA as written",
  "shipment-ops.cutoff.vgm": "keeps the code VGM as written",
  "shipment-ops.cutoff.cy": "keeps the code CY as written",
  "shipment-ops.cutoff.afterEtd": "keeps the code ETD as written",
  "shipment-ops.vgm.state.missing": "keeps the code VGM as written",
  "shipment-ops.vgm.state.declared": "keeps the code VGM as written",
  "shipment-ops.vgm.state.submitted": "keeps the code VGM as written",
  "shipment-ops.vgm.error.container_number_required": "keeps the code VGM as written",
  "shipment-ops.si.issue.vgm_missing": "keeps the code VGM as written",
  "shipment-ops.si.docTypes.AWB": "keeps the code AWB as written",
  "shipment-ops.si.approvalNote": "keeps the code PDF as written",
  "shipment-ops.errors.rollover_unchanged": "keeps the code ETD as written",
  "shipment-ops.cutoffs.afterEtdNote": "keeps the code ETD as written",
  "shipment-ops.booking.imoWarn": "keeps the code IMO as written",
  "shipment-ops.booking.etdAt": "keeps the code ETD as written",
  "shipment-ops.booking.etaAt": "keeps the code ETA as written",
  "shipment-ops.bookingForm.imo": "keeps the code IMO as written",
  "shipment-ops.bookingForm.error.imoFormat": "keeps the code IMO as written",
  "shipment-ops.bookingForm.error.etaBeforeEtd": "keeps the code ETD, ETA as written",
  "shipment-ops.rollover.newEtd": "keeps the code ETD as written",
  "shipment-ops.rollover.newEta": "keeps the code ETA as written",
  "shipment-ops.rollover.etaHint": "keeps the code ETD as written",
  "shipment-ops.rollover.shiftCutoffs": "keeps the code ETD as written",
  "shipment-ops.rollover.shiftHelp": "keeps the code ETD as written",
  "shipment-ops.rollover.shift": "keeps the code ETD as written",
  "shipment-ops.rollover.issue.rollover_unchanged": "keeps the code ETD as written",
  "shipment-ops.rollover.issue.etd_required": "keeps the code ETD as written",
  "shipment-ops.rollover.issue.imo_format": "keeps the code IMO as written",
  "shipment-ops.rollover.issue.eta_before_etd": "keeps the code ETD, ETA as written",
  "shipment-ops.td.recordDraft": "keeps the code BL as written",
  "shipment-ops.td.recordAwb": "keeps the code AWB as written",
  "shipment-ops.td.awbFormat": "keeps the code AWB as written",
  "shipment-ops.td.blForm": "keeps the code BL as written",
  "shipment-ops.td.checkDraft": "keeps the code BL as written",
  "shipment-ops.containers.tile.vgm": "keeps the code VGM as written",
  "shipment-ops.containers.countTeu": "keeps the code TEU as written",
  "shipment-ops.containers.lclNote": "keeps the code LCL as written",
  "shipment-ops.containers.numberNeeded": "keeps the code VGM as written",
  "shipment-ops.containers.declareVgm": "keeps the code VGM as written",
  "shipment-ops.vgmForm.title": "keeps the code VGM as written",
  "shipment-ops.vgmForm.method1Help": "keeps the code VGM as written",
  "shipment-ops.vgmForm.weighed": "keeps the code VGM as written",
  "shipment-ops.vgmForm.declareShort": "keeps the code VGM as written",
  "shipment-ops.vgmForm.declared": "keeps the code VGM as written",
  "shipment-ops.vgmForm.declaredSent": "keeps the code VGM as written",
  "shipment-ops.vgmForm.awaitingApproval": "keeps the code VGM as written",
  "shipment-ops.vgmForm.error.method1_requires_vgm": "keeps the code VGM as written",
  "shipment-ops.ai.readBlDraft": "keeps the code BL as written",
  "shipment-ops.ai.readAwbDraft": "keeps the code AWB as written",
  "shipment-ops.dgForm.lineIssue.ems_format": "keeps the code EmS as written",
  "documents.editor.fields.lineHs": "keeps the code HS as written",
  "documents.upload.problems.type": "keeps the code PDF as written",
  "documents.upload.description": "keeps the code BL as written",
  "documents.upload.dropHint": "keeps the code PDF as written",
  "documents.sets.status.merged": "keeps the code PDF as written",
  "documents.sets.screen.merged": "keeps the code PDF as written",
  "documents.sets.screen.mergedPages": "keeps the file format PDF in the merged page count",
  "documents.sets.screen.merge": "keeps the code PDF as written",
  "documents.sets.screen.order": "keeps the code PDF as written",
  "documents.sets.screen.mergedTitle": "keeps the code PDF as written",
  "documents.sets.screen.mergeToSee": "keeps the code PDF as written",
  "documents.sets.screen.sendDescription": "keeps the code PDF as written",
  "documents.sets.errors.set_not_merged": "keeps the code PDF as written",
  "documents.sets.errors.set_merge_failed": "keeps the code PDF as written",
  "documents.sets.errors.pdf_unavailable": "keeps the code PDF as written",
  "documents.generate.recordHint.shipment": "keeps the code VGM as written",
  "documents.variants.options.show_hs_codes": "keeps the code HS as written",
  "documents.designer.items.hs_code": "keeps the code HS as written",
  "documents.origin.fields.fileHint": "keeps the code PDF as written",
  "documents.signatures.sign.hint": "keeps the code PDF as written",
  "reports.reports.export-register.description": "keeps the code HS, FOB as written",
  "reports.columns.export-register.hs_code": "keeps the code HS as written",
  "reports.columns.freight.per_teu_base": "keeps the code TEU as written",
  "reports.filters.export-register.hs_code": "keeps the code HS as written",
  "reports.groupBy.shipment-register.etd_month": "keeps the code ETD as written",
  "reports.groupBy.export-register.hs_chapter": "keeps the code HS as written",
  "reports.groupBy.margin.etd_month": "keeps the code ETD as written",
  "reports.groupBy.freight.etd_month": "keeps the code ETD as written",
  "reports.status.sea_fcl": "keeps the code FCL as written",
  "reports.status.sea_lcl": "keeps the code LCL as written",
  "reports.export.errors.tooManyRowsForPdf": "keeps the code PDF as written",
  "reports.export.errors.tooManyColumnsForPdf": "keeps the code PDF as written",
  "reports.charts.shipment-register": "keeps the code ETD as written",
  "reports.charts.export-register": "keeps the code FOB as written",
  "reports.charts.freight": "keeps the code TEU as written",
  "purser.exceptions.newEta": "keeps the code ETA as written",
  "purser.usage.export": "keeps the code CSV as written",
  "portals.portal.uploadKind.bl_draft": "keeps the code BL as written",
  "portals.portal.issues.upload.file_type": "keeps the code PDF as written",
  "portals.portal.intro.forwarder": "keeps the code BL as written",
  "portals.portal.upload.limits": "keeps the code PDF as written",
  "portals.people.kindHelp.forwarder": "keeps the code BL as written",
  "print.ui.gallery.search": "keeps the code PRN as written",
  "print.ui.gallery.emptyBody": "keeps the code PRN as written",
  "print.ui.preview.print": "keeps the code PDF as written",
  "print.kinds.vgm": "keeps the code VGM as written",
  "print.doc.col.hs": "keeps the code HS as written",
  "print.doc.vgm.vgm": "keeps the code VGM as written",
  "print.doc.instr.protest-no": "keeps the code SWIFT as written",
  "print.doc.instr.advise-swift": "keeps the code SWIFT as written",
  "print.doc.scope.collect": "keeps the code LEO as written",
  "print.decl.in.lut": "keeps the code IGST, ARN as written",
  "print.decl.in.igst": "keeps the code IGST as written",
  "print.decl.in.rodtep": "keeps the code RoDTEP as written",
};

/**
 * Per-key exceptions to the European-Portuguese check. Only the two EU legal statements use the official EU wording,
 * which is written with the European terms the regulation uses (registado, artigo 146.º).
 */
const EUROPEAN_PT_OK: Record<string, string> = {
  "print.decl.eu.origin-rex": "official EU Portuguese text of the REX origin statement (registado, as the regulation words it)",
  "print.decl.eu.vat-export": "official EU Portuguese text of the VAT export statement (artigo 146.º of Directive 2006/112/CE)",
};

/** European Portuguese words and forms. A match on a word boundary is a finding unless the key is in EUROPEAN_PT_OK. */
const EUROPEAN_PT = /(?<!\p{L})(registado|registados|registada|registo|contatem|contacto|entreguem|ecrã|ecrãs|utilizador|utilizadores|ficheiro|ficheiros|equipa|actualizar|actualize|facto|guardar|telemóvel|Código SH|Romaneio de carga|146\.º|N\.º)(?!\p{L})/u;
const BANNED_CODES = /(?<!\p{L})(NCM|DU-E)(?!\p{L})/u;
const MARKERS = /TODO|FIXME|TBD/;

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}
/** The literal text a message shows to the reader: arguments, case labels and tags removed, tag contents kept. */
function literalText(msg: string): string {
  const out: string[] = [];
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.literal) out.push(el.value);
      else if (el.type === TYPE.tag) walk(el.children);
      else if (el.type === TYPE.select || el.type === TYPE.plural) for (const option of Object.values(el.options)) walk(option.value);
    }
  };
  walk(parse(msg, { ignoreTag: false }));
  return out.join(" ");
}

/**
 * The ICU structure of a message, read with the real parser: each argument with its type, each plural and select with
 * its option labels, the rich-text tags, and the `#` use per branch. A `#` is recorded with the chain of enclosing
 * branches (`count.one`, `count.other>gender.masc`), or "(top)" when it is outside every plural.
 */
function shape(msg: string): { args: string[]; options: string[]; pound: string[]; tags: string[] } {
  const args: string[] = [];
  const options: string[] = [];
  const tags: string[] = [];
  const pound = new Set<string>();
  const walk = (els: MessageFormatElement[], branch: string[]) => {
    for (const el of els) {
      if (el.type === TYPE.literal) continue;
      if (el.type === TYPE.pound) pound.add(branch.length ? branch.join(">") : "(top)");
      else if (el.type === TYPE.tag) {
        tags.push(el.value);
        walk(el.children, branch);
      } else if (el.type === TYPE.select || el.type === TYPE.plural) {
        args.push(`${el.value}:${TYPE[el.type]}`);
        for (const [label, option] of Object.entries(el.options)) {
          options.push(`${el.value}.${label}`);
          walk(option.value, [...branch, `${el.value}.${label}`]);
        }
      } else {
        args.push(`${el.value}:${TYPE[el.type]}`);
      }
    }
  };
  walk(parse(msg, { ignoreTag: false }), []);
  return { args: args.sort(), options: options.sort(), pound: [...pound].sort(), tags: [...new Set(tags)].sort() };
}

const hasWord = (text: string, word: string) => new RegExp(`(?<![A-Za-z])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z])`).test(text);

/** Sample values for the ICU arguments of an English message, so each message formats the way the screen formats it. */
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

const ptMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, portuguese[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "pt-BR"; messages: Messages; children?: ReactNode }>;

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
    render(createElement(Provide, { locale: "pt-BR", messages: ptMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));
afterEach(() => {
  cleanup();
  resetShipmentsMock();
});

describe("AC1 parity: the pt-BR part C catalogues match English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same keys in the same order`, () => {
      const en = leaves(english[ns]);
      const pt = leaves(portuguese[ns]);
      expect(pt.map(([k]) => k)).toEqual(en.map(([k]) => k));
      expect(pt.filter(([, v]) => v.trim() === ""), "empty values").toEqual([]);
    });
  }
});
describe("AC1 ICU structure per key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same arguments and types, plural and select labels, tags and # use per branch as English`, () => {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(portuguese[ns])) {
        const source = enMap.get(key) ?? "";
        const ptShape = shape(value);
        const enShape = shape(source);
        expect(ptShape.args, `${ns}.${key} arguments`).toEqual(enShape.args);
        expect(ptShape.options, `${ns}.${key} plural and select labels`).toEqual(enShape.options);
        expect(ptShape.pound, `${ns}.${key} # use per branch`).toEqual(enShape.pound);
        expect(ptShape.tags, `${ns}.${key} tags`).toEqual(enShape.tags);
      }
    });
  }
});

describe("AC2 identical-to-English values are allow-listed per key", () => {
  it("every value equal to English has a reason in IDENTICAL_OK, and every IDENTICAL_OK key is equal to English", () => {
    const equal: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(portuguese[ns])) {
        if (enMap.get(key) === value) equal.push(`${ns}.${key}`);
      }
    }
    expect(equal.filter((k) => !(k in IDENTICAL_OK))).toEqual([]);
    expect(Object.keys(IDENTICAL_OK).filter((k) => !equal.includes(k))).toEqual([]);
    expect(Object.entries(IDENTICAL_OK).filter(([, reason]) => reason.trim() === "")).toEqual([]);
  });

  it("every other value differs from English", () => {
    const same: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(portuguese[ns])) {
        if (enMap.get(key) === value && !(`${ns}.${key}` in IDENTICAL_OK)) same.push(`${ns}.${key}`);
      }
    }
    expect(same).toEqual([]);
  });
});

describe("AC2 shared words", () => {
  it("identifies the merged PDF and includes its cover in the page count", () => {
    expect(ptDocuments.sets.screen.mergedPages).toContain("PDF mesclado com capa");
  });

  it("a value that differs from English and has a code or brand in its literal text is listed with a reason naming it, and every listed key does", () => {
    const unlisted: string[] = [];
    const wrongListing: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(portuguese[ns])) {
        const full = `${ns}.${key}`;
        if (enMap.get(key) === value) continue;
        const text = literalText(value);
        const words = SHARED_WORDS.filter((w) => hasWord(text, w));
        const reason = SHARED_WORD_KEYS[full];
        if (words.length && reason === undefined) unlisted.push(full);
        if (reason !== undefined && !words.some((w) => hasWord(reason, w))) wrongListing.push(`${full}: ${reason}`);
      }
    }
    expect(unlisted).toEqual([]);
    expect(wrongListing).toEqual([]);
    const stale = Object.keys(SHARED_WORD_KEYS).filter((k) => {
      const [ns, ...rest] = k.split(".");
      const value = leaves(portuguese[ns as PartNs]).find(([p]) => p === rest.join("."))?.[1] ?? "";
      return !SHARED_WORDS.some((w) => hasWord(literalText(value), w)) || value === (leaves(english[ns as PartNs]).find(([p]) => p === rest.join("."))?.[1] ?? "");
    });
    expect(stale).toEqual([]);
  });
});

describe("AC2 bans", () => {
  it("no value contains TODO, FIXME or TBD", () => {
    const hits = NAMESPACES.flatMap((ns) => leaves(portuguese[ns]).filter(([, v]) => MARKERS.test(v)).map(([k]) => `${ns}.${k}`));
    expect(hits).toEqual([]);
  });

  it("no value uses European Portuguese words or forms, or the Brazilian NCM and DU-E codes, except the per-key EU legal exceptions", () => {
    const hits: string[] = [];
    for (const ns of NAMESPACES) {
      for (const [key, value] of leaves(portuguese[ns])) {
        const full = `${ns}.${key}`;
        if (BANNED_CODES.test(value)) hits.push(`${full}: ${value}`);
        if (EUROPEAN_PT.test(value) && !(full in EUROPEAN_PT_OK)) hits.push(`${full}: ${value}`);
      }
    }
    expect(hits).toEqual([]);
    const unused = Object.keys(EUROPEAN_PT_OK).filter((full) => {
      const [ns, ...rest] = full.split(".");
      const value = leaves(portuguese[ns as PartNs]).find(([p]) => p === rest.join("."))?.[1] ?? "";
      return !EUROPEAN_PT.test(value);
    });
    expect(unused).toEqual([]);
  });

  it('the AI namespace never says "agente" for AI (AI is "IA"); "agente de carga" is the freight forwarder', () => {
    const hits = leaves(portuguese.ai)
      .filter(([, v]) => /agente/i.test(v.replace(/agentes? de carga/gi, "")))
      .map(([k]) => `ai.${k}`);
    expect(hits).toEqual([]);
  });
});

describe("AC3 the commercial invoice prints in Brazilian Portuguese", () => {
  it("renders ci-in-sa-0047 with lang pt: Portuguese labels present, English labels absent", () => {
    const sample = findSample("commercial-invoice", "ci-in-sa-0047");
    if (!sample) throw new Error("sample ci-in-sa-0047 is missing");
    const { container } = render(<PrintDocument data={sample.data} lang="pt" paper="A4" id="ci-in-sa-0047" />);
    expect(container.querySelector("h1")).toHaveTextContent("Fatura comercial");
    const text = container.textContent ?? "";
    for (const label of ["Fatura comercial", "Descrição da mercadoria", "Código HS", "Condições de pagamento"]) expect(text, label).toContain(label);
    for (const english of ["Commercial invoice", "Description of goods", "Payment terms"]) expect(text, english).not.toContain(english);
  });
});

describe("AC3 every pt-BR part C key resolves through the real provider and useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf resolves to its Portuguese text with no [i18n] warnings, raw keys or placeholders`, () => {
      const pairs = leaves(portuguese[ns]);
      const { out, warnings } = resolveAll(ns, pairs.map(([k]) => k));
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

describe("AC3 the shipment record tabs render in Brazilian Portuguese", () => {
  it("renders the record with pt-BR messages, no [i18n] warnings and no English labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const detail = await mockShipmentsApi.get(shipmentId(2));
      const { container } = renderWithProviders(
        <Providers>
          <Provide locale="pt-BR" messages={ptMessages}>
            <ShipmentRecord routeKey={detail.ref}>
              <div />
            </ShipmentRecord>
          </Provide>
        </Providers>,
      );
      expect((await screen.findAllByText("Alterar situação")).length).toBeGreaterThan(0);
      const text = container.textContent ?? "";
      for (const label of ["Partes", "Carga", "Tarefas", "Mensagens", "Comprador"]) expect(text, label).toContain(label);
      for (const english of ["Change status", "Parties", "Tasks", "Messages", "Share", "Buyer"]) {
        expect(text, english).not.toContain(english);
      }
      expect(text).not.toMatch(/\b(record|kinds|print|ui|shipments)\.[a-zA-Z]+\.[a-zA-Z]+/);
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("AC3 the print gallery renders in Brazilian Portuguese", () => {
  it("the heading is Layouts de impressão, the commercial invoice card is Fatura comercial, and no English gallery label is left", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const Gallery = PrintGalleryScreen as unknown as ComponentType;
    try {
      const { container } = renderWithProviders(
        createElement(Provide, { locale: "pt-BR", messages: ptMessages }, createElement(Suspense, { fallback: null }, createElement(Gallery))),
      );
      expect(await screen.findByRole("heading", { level: 1, name: "Layouts de impressão" })).toBeTruthy();
      expect(screen.getAllByText("Fatura comercial").length).toBeGreaterThan(0);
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

describe("AC4 the pt-BR loaders register every part C namespace", () => {
  it("LOADERS['pt-BR'] contains each part C namespace", () => {
    const registered = Object.keys(LOADERS["pt-BR"] ?? {});
    for (const ns of NAMESPACES) expect(registered).toContain(ns);
  });
});
