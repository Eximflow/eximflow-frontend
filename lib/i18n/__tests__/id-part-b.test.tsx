/**
 * #112 AC1-AC3: the nine Indonesian trade catalogues (part B: parties, products, purchasing, sales, money, proceeds,
 * customs, lc, risk) (a) have exactly the English keys, in the same order; (b) keep every ICU argument, select option,
 * tag, exact plural selector (=N), plural argument and `#` that English has, read from the parser AST; (c) have no value
 * equal to English except on the justified allow-list below; (d) share no 4+ letter lowercase word with the English
 * source of the same key except loanwords and codes on the allow-list; (e) contain no TODO, FIXME or TBD; (f) resolve
 * every key through the real I18nProvider and useT with no "[i18n]" warning; (g) render the parties list and the LC
 * record in Indonesian with literal Indonesian assertions and English negatives; (h) are loaded by LOADERS.id.
 */
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PartiesScreen } from "@/components/parties/parties-screen";
import { LcRecord } from "@/components/lc/lc-record";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { resetTradeFinanceDb } from "@/lib/api/lc";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { resetPurchasingMock } from "@/lib/api/purchasing";
import { setCurrentDemo } from "@/lib/auth/demo";
import { LOADERS } from "@/lib/i18n/loaders.gen";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import idCatalogue from "@/messages/id";
import idCustoms from "@/messages/id/customs.json";
import idLc from "@/messages/id/lc.json";
import idMoney from "@/messages/id/money.json";
import idParties from "@/messages/id/parties.json";
import idProceeds from "@/messages/id/proceeds.json";
import idProducts from "@/messages/id/products.json";
import idPurchasing from "@/messages/id/purchasing.json";
import idRisk from "@/messages/id/risk.json";
import idSales from "@/messages/id/sales.json";
import enCustoms from "@/messages/en/customs.json";
import enLc from "@/messages/en/lc.json";
import enMoney from "@/messages/en/money.json";
import enParties from "@/messages/en/parties.json";
import enProceeds from "@/messages/en/proceeds.json";
import enProducts from "@/messages/en/products.json";
import enPurchasing from "@/messages/en/purchasing.json";
import enRisk from "@/messages/en/risk.json";
import enSales from "@/messages/en/sales.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/parties",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type TradeNs = "parties" | "products" | "purchasing" | "sales" | "money" | "proceeds" | "customs" | "lc" | "risk";

const PART_B = ["parties", "products", "purchasing", "sales", "money", "proceeds", "customs", "lc", "risk"] as const;

const english: Record<TradeNs, Tree> = {
  parties: enParties,
  products: enProducts,
  purchasing: enPurchasing,
  sales: enSales,
  money: enMoney,
  proceeds: enProceeds,
  customs: enCustoms,
  lc: enLc,
  risk: enRisk,
};

const indonesian: Record<TradeNs, Tree> = {
  parties: idParties,
  products: idProducts,
  purchasing: idPurchasing,
  sales: idSales,
  money: idMoney,
  proceeds: idProceeds,
  customs: idCustoms,
  lc: idLc,
  risk: idRisk,
};

/**
 * Values that are the same in Indonesian as in English on purpose. Each group says why the word is kept (see also
 * docs/i18n/TRANSLATION_GUIDE.md §3). Anything else identical to English fails AC2 below.
 */
const SAME_AS_ENGLISH_ALLOWED = new Set<string>([
  // Standard Indonesian business words that read the same (status, total, margin, bank, data, and so on)
  "Status", "Total", "Subtotal", "Bank", "Margin", "Proforma", "Agenda", "Final", "Internal", "Data", "Volume",
  "Parameter", "Minimum", "Vendor", "Input", "Lot", "lot", "Batch", "Marketplace", "Halal", "Kosher", "Hamburg", "De minimis",
  "Australia", "Advance Authorisation", "OK", "Freight forwarder", "D/P", "D/A",
  // Channels and tools named by their own brand or product word
  "Email", "WhatsApp", "Portal", "Incoterm", "Incoterms",
  // Codes, identifiers and abbreviations kept as in English (TRANSLATION_GUIDE §3)
  "SKU", "DG", "EmS", "UN", "CBM", "ETA", "ETD", "PI", "PO", "AI", "QC", "Ref", "RFQ", "MOQ", "CTH", "CTSH", "CC", "RVC",
  "WO", "GMP", "REACH", "ISO", "LC", "IBAN", "SWIFT / BIC", "SWIFT/BIC", "ASTM D1209", "EPCG", "RoDTEP", "IGST", "LUT",
  "URDG 758", "ISP98", "UCP 600", "US CSL", "ICC (A)", "ICC (B)", "ICC (C)", "ICC (Air)", "GCC 2027", "SGS, Intertek, Bureau Veritas…",
  // Units of measure and symbols
  "kg", "g", "lb", "cm", "mm", "m", "in", "ft", "+{count}", "%",
  // Format-only strings: placeholders, symbols and separators with no Indonesian word to translate
  "{count} × {type}", "{min} – {max}", "{min} – {max}{unit}", "≥ {min}{unit}", "≤ {max}{unit}", "PG {pg}", "HS {list}",
  "MOQ {moq} {unit}", "MOQ", "{sku} · {name}", "{pct} %", "{n}. {description}", "{list} ({version})", "v{v}",
  "{amount} per {unit}", "{action}: {ref}", "{ref} · {product}", "Batch {batch}", "{programme} · {ref}", "{label}",
  "{label} · {currency} · {bank}", "{regime} · {code}", "Marketplace · {name}", "Total {incoterm}", "Total {amount}",
  "Total {currency}", "per {unit}", "{rate}%", "{value}%", "spot {rate}", "1 {from} = ? {to}", "1 {base} = ? {quote}",
  "“{quote}”", "{status}. {reason}", "IGST: {value}", "IGST", "{name} {number}", "{from} → {to}", "CIF/CIP × (1 + {pct}%)",
  // The IGST refund check (#355): the GSTIN label, the pack's own name for the document, and the two column heads that name a source
  "GSTIN {gstin}", "Shipping bill", "Shipping bill {number}", "GSTR-1", "EximFlow",
]);

/**
 * True loanwords that may be shared with the English value of any key (a word both languages use unchanged in business
 * software). Any other 4+ letter word shared with the English value of the same key must be listed for that key in
 * SHARED_WORD_BY_KEY below, with a reason in the PR. A pasted English term (e.g. "letter of credit") therefore fails.
 */
const GLOBAL_LOANWORDS = new Set<string>(["status", "total", "bank", "margin", "data", "email", "whatsapp", "incoterm", "swift", "iban", "eximflow", "purser", "excel", "gstr", "gstin", "igst", "json", "icegate"]); // icegate: #366, the Indian customs portal name

/**
 * Per-key exceptions: the 4+ letter words an Indonesian value keeps from its English source for that key. Each is a
 * code, an authority or glossary term kept in English (docs/i18n/TRANSLATION_GUIDE.md §3, §7), a product or scheme name, or a
 * word that is standard Indonesian. Keys not listed here must not share any such word with English.
 */
const SHARED_WORD_BY_KEY: Record<string, string[]> = {
  "customs.facts.drawback_claimed": ["drawback"],
  "customs.facts.igst_status": ["igst"],
  "customs.facts.rodtep_claimed": ["rodtep"],
  "customs.flags.drawback_claimed": ["drawback"],
  "customs.flags.igst_status": ["igst"],
  "customs.sbImport.holdsIgst": ["igst"],
  "customs.flags.rodtep_claimed": ["rodtep"],
  "customs.register.paletteKeywords": ["shipping", "bill"],
  "customs.via.portal": ["portal"],
  "lc.bank.acceptance.refusals.acceptance_not_applicable": ["usance", "tenor"],
  "lc.bank.acceptance.suggested": ["tenor"],
  "lc.bank.create.tenor": ["tenor"],
  "lc.bank.discrepancy.status.waiver_sought": ["waiver"],
  "lc.bank.record.atSight": ["sight"],
  "lc.docType.DRAFT": ["draft"],
  "lc.docType.HALAL": ["halal"],
  "lc.facilities.emptyBody": ["packing", "credit", "pcfc"],
  "lc.facilities.tenor": ["tenor"],
  "lc.guarantees.create.description": ["standby"],
  "lc.guarantees.instrument.standby_lc": ["standby"],
  "lc.guarantees.register.empty.body": ["standby"],
  "lc.guarantees.rules.urdg_758": ["urdg"],
  "lc.read.errors.blocked": ["virus"],
  "lc.read.errors.unsupported": ["jpeg", "tiff"],
  "lc.scrutiny.ai.transhipWhy": ["transhipment"],
  "lc.scrutiny.flags.transhipment_prohibited": ["transhipment"],
  "lc.scrutiny.keys.spoken": ["command", "control"],
  "lc.scrutiny.nothingHere": ["filter"],
  "lc.terms.fields.reimbursing_bank": ["reimbursing"],
  "lc.terms.fields.transhipment": ["transhipment"],
  "lc.terms.fields.transhipment_text": ["transhipment"],
  "money.costs.category.port": ["terminal"],
  "money.costs.dialogDescription": ["vendor"],
  "money.costs.emptyBody": ["forwarder"],
  "money.costs.emptyTitle": ["vendor"],
  "money.costs.new": ["vendor"],
  "money.costs.noun": ["vendor"],
  "money.costs.one": ["vendor"],
  "money.costs.subtotal": ["subtotal"],
  "money.costs.title": ["vendor"],
  "money.costs.vendor": ["vendor"],
  "money.forward.bookTitle": ["forward"],
  "money.forward.cancelSpotHint": ["spot"],
  "money.forward.emptyBody": ["forward"],
  "money.forward.emptyTitle": ["forward"],
  "money.forward.newRate": ["forward"],
  "money.forward.noun": ["forward"],
  "money.forward.one": ["forward"],
  "money.forward.previewGainLoss": ["spot"],
  "money.forward.rate": ["forward"],
  "money.forward.spot": ["spot"],
  "money.forward.spotRate": ["spot"],
  "money.forward.title": ["forward"],
  "money.invoice.debitNote": ["debit"],
  "money.invoice.finalizeBody": ["debit"],
  "money.invoice.kind.proforma": ["proforma"],
  "money.invoice.kindShort.proforma": ["proforma"],
  "money.invoice.lockedNote": ["debit"],
  "money.invoice.noNotes": ["debit"],
  "money.invoice.piNumber": ["proforma"],
  "money.invoice.plusDebit": ["debit"],
  "money.nav.costs": ["vendor"],
  "money.nav.forwards": ["forward"],
  "money.note.cancelBody": ["debit"],
  "money.note.debit": ["debit"],
  "money.note.description": ["debit"],
  "money.note.issueKind": ["debit"],
  "money.receipt.forwardTitle": ["forward"],
  "money.rules.forward_closed": ["forward"],
  "money.rules.forward_matured": ["roll", "over"],
  "money.rules.forward_not_found": ["forward"],
  "money.rules.fx_contract_currencies": ["forward"],
  "money.rules.invoice_has_notes": ["debit"],
  "money.rules.invoice_locked": ["debit"],
  "money.rules.order_not_invoiceable": ["proforma"],
  "money.rules.remittance_needs_target": ["shipping", "bill"],
  "money.rules.request_needs_declarations": ["shipping", "bill"],
  "money.rules.scrip_exceeds_balance": ["scrip"],
  "money.rules.scrip_expired": ["scrip"],
  "money.rules.scrip_not_found": ["scrip"],
  "money.rules.vendor_bill_duplicate": ["vendor"],
  "money.rules.vendor_bill_not_found": ["vendor"],
  "money.scrip.noClaims": ["scrip"],
  "money.scrip.reasonHint": ["scrip"],
  "money.scrip.transferredDiscount": ["scrip"],
  "money.supplierBills.hiddenBody": ["admin"],
  "money.taxTreatment.doc.SWB": ["waybill"],
  "money.taxTreatment.eInvoice.description": ["portal"],
  "money.taxTreatment.eInvoice.qr": ["payload"],
  "money.taxTreatment.effect.reverse_charge": ["reverse", "charge"],
  "money.taxTreatment.problems.buyer_id_invalid": ["valid"],
  "parties.addresses.fields.line2": ["unit"],
  "parties.bank.fields.label": ["label"],
  "parties.bank.fields.routing": ["routing"],
  "parties.bank.fields.routingType": ["routing"],
  "parties.bank.issues.iban_bban_format": ["format"],
  "parties.bank.issues.ifsc_invalid": ["ifsc"],
  "parties.bank.issues.routing_type_invalid": ["routing"],
  "parties.bank.methods.video_call": ["video"],
  "parties.channels.portal": ["portal"],
  "parties.commission.basis.fixed_per_unit": ["unit"],
  "parties.commission.earned.invoice_finalised": ["final"],
  "parties.commission.noAccess": ["admin"],
  "parties.contacts.issues.email_invalid": ["valid"],
  "parties.documentRules.fields.incoterms": ["incoterms"],
  "parties.documentRules.legalisation.apostille": ["apostille"],
  "parties.documentRules.payments.lc_sight": ["sight"],
  "parties.documentRules.payments.lc_usance": ["usance"],
  "parties.documentRules.payments.open_account": ["open", "account"],
  "parties.documentRules.providers.forwarder": ["forwarder"],
  "parties.documentTypes.DRAFT": ["draft"],
  "parties.documentTypes.FUMIG": ["ispm"],
  "parties.documentTypes.HALAL": ["halal"],
  "parties.documentTypes.PI": ["proforma"],
  "parties.documentTypes.REACH_CONF": ["reach"],
  "parties.fields.incotermPlaceHint": ["hamburg"],
  "parties.fields.rolesHelp": ["forwarder"],
  "parties.issues.email_domain_invalid": ["domain"],
  "parties.list.search": ["domain"],
  "parties.merge.duplicateReasons.same_email_domain": ["domain"],
  "parties.palette.addKeywords": ["forwarder"],
  "parties.roles.freight_forwarder": ["freight", "forwarder"],
  "parties.roles.notify_party": ["notify", "party"],
  "parties.taxIds.anyHelp": ["cnpj"],
  "parties.taxIds.issues.tax_id_checksum": ["digit"],
  "parties.taxIds.warningChecksum": ["digit"],
  "proceeds.compliance.agenda": ["agenda"],
  "proceeds.compliance.kind.scrip_expiry": ["scrip"],
  "proceeds.filing.fira_number": ["fira"],
  "proceeds.filing.shipping_bill_date": ["shipping", "bill"],
  "proceeds.filing.shipping_bill_number": ["shipping", "bill"],
  "proceeds.incentive.source.declaration": ["shipping", "bill"], // India-specific document name kept (TRANSLATION_GUIDE §7)
  "proceeds.incentive.source.replaceHint": ["shipping", "bill"], // India-specific document name kept (TRANSLATION_GUIDE §7)
  "proceeds.incentive.fields.drawback_claimed": ["drawback"],
  "proceeds.incentive.fields.drawback_sr_no": ["drawback"],
  "proceeds.incentive.fields.rodtep_claimed": ["rodtep"],
  "proceeds.incentive.scrip": ["scrip", "scroll"],
  "proceeds.licence.item": ["item"],
  "proceeds.licence.schemes.advance_authorisation": ["advance", "authorisation"],
  "proceeds.licence.schemes.epcg": ["epcg"],
  "proceeds.licence.status.closed": ["eodc"],
  "proceeds.licence.status.eodc_applied": ["eodc"],
  "proceeds.scrip.add": ["scrip"],
  "proceeds.scrip.addConfirm": ["scrip"],
  "proceeds.scrip.billOfEntry": ["bill", "entry"],
  "proceeds.scrip.number": ["scrip"],
  "proceeds.scrip.transferred_toast": ["scrip"],
  "proceeds.scrip.utilised_toast": ["scrip"],
  "products.bulk.serverDiffers": ["server"],
  "products.candidate.below_moq": ["minimum"],
  "products.certs.kinds.halal": ["halal"],
  "products.certs.kinds.kosher": ["kosher"],
  "products.certs.kinds.reach": ["reach"],
  "products.certs.subtitle": ["halal", "reach"],
  "products.details.attributesHint": ["mesh"],
  "products.dgTab.class": ["imdg"],
  "products.dgTab.emptyBody": ["imdg"],
  "products.errors.cas_check_digit": ["digit"],
  "products.errors.limit_required": ["minimum"],
  "products.errors.limits_order": ["minimum"],
  "products.errors.nothing_matched": ["filter"],
  "products.errors.parameter_duplicate": ["parameter"],
  "products.errors.parameter_required": ["parameter"],
  "products.errors.spec_empty": ["parameter"],
  "products.errors.volume_too_small": ["volume"],
  "products.fields.hsHint": ["digit"],
  "products.origin.errors.description_required": ["input"],
  "products.origin.errors.origin_input_currency_mismatch": ["input"],
  "products.origin.findings.de_minimis": ["minimis"],
  "products.origin.grid.description": ["input"],
  "products.origin.grid.hint": ["input"],
  "products.origin.result.deMinimis": ["minimis"],
  "products.origin.result.rvc": ["regional"],
  "products.origin.result.rvcLabel": ["regional"],
  "products.origin.result.shiftBad": ["input"],
  "products.origin.result.shiftOk": ["input"],
  "products.origin.rules.CTSH": ["ctsh"],
  "products.packing.namePlaceholder": ["hdpe"],
  "products.packing.volume": ["volume"],
  "products.packing.volumeHint": ["volume"],
  "products.pl.newHint": ["editor"],
  "products.pl.placePlaceholder": ["hamburg"],
  "products.plan.subtitle": ["volume"],
  "products.plan.volume": ["volume"],
  "products.specs.add": ["parameter"],
  "products.specs.addTitle": ["parameter"],
  "products.specs.create": ["parameter"],
  "products.specs.editTitle": ["parameter"],
  "products.specs.methodPlaceholder": ["astm"],
  "products.specs.min": ["minimum"],
  "products.specs.parameter": ["parameter"],
  "products.specs.parameterCount": ["parameter"],
  "products.specs.removeConfirm": ["parameter"],
  "products.specs.removeParam": ["parameter"],
  "products.specs.save": ["parameter"],
  "products.suppliers.moq": ["minimum"],
  "purchasing.advance.methodBankTransfer": ["transfer"],
  "purchasing.coaScreen.batch": ["batch"],
  "purchasing.coaScreen.cantGenerate": ["parameter"],
  "purchasing.coaScreen.parameter": ["parameter"],
  "purchasing.create.saveHint": ["enter"],
  "purchasing.grn.batchNo": ["batch"],
  "purchasing.inspect.agencyPlaceholder": ["intertek", "bureau", "veritas"],
  "purchasing.jobWork.errors.currency_invalid": ["valid"],
  "purchasing.jobWork.receipts.batch": ["batch"],
  "purchasing.jobWork.receive.batch": ["batch"],
  "purchasing.lines.subtotal": ["subtotal"],
  "purchasing.lot.batch": ["batch"],
  "purchasing.stock.search": ["batch"],
  "risk.claims.evidence.badType": ["spreadsheet", "word"],
  "risk.claims.evidence.limits": ["word"],
  "risk.claims.issues.transition.surveyor_required": ["surveyor"],
  "risk.claims.kind.transit_damage": ["transit"],
  "risk.claims.rootCause.handling_in_transit": ["transit"],
  "risk.claims.subtitle": ["transit"],
  "risk.claims.survey.help": ["surveyor"],
  "risk.claims.survey.surveyor": ["surveyor"],
  "risk.exportLicences.kind.global": ["global"],
  "risk.insurance.declaration.cifFormula": ["uplift"],
  "risk.insurance.declaration.empty": ["open", "cover"],
  "risk.insurance.declaration.minApplied": ["minimum"],
  "risk.insurance.declaration.policy": ["open", "cover"],
  "risk.insurance.empty": ["open", "cover"],
  "risk.insurance.fields.deductible": ["deductible"],
  "risk.insurance.fields.uplift": ["uplift"],
  "risk.insurance.form.broker": ["broker"],
  "risk.insurance.form.minPremium": ["minimum"],
  "risk.insurance.form.upliftHelp": ["incoterms", "minimum"],
  "risk.insurance.issues.declaration.policy_not_open": ["open", "cover"],
  "risk.insurance.issues.declaration.uplift_out_of_range": ["uplift"],
  "risk.insurance.issues.policy.uplift_out_of_range": ["uplift"],
  "risk.insurance.kind.marine_open": ["open", "cover"],
  "risk.insurance.readOnly": ["admin"],
  "risk.screening.listShort.au_dfat": ["australia"],
  "risk.screening.lists.ch_seco": ["swiss", "seco"],
  "sales.actions.issueProforma": ["proforma"],
  "sales.actions.sendProforma": ["proforma"],
  "sales.analysis.fields.target_price": ["target"],
  "sales.convert.createWithPi": ["proforma"],
  "sales.convert.doneWithPi": ["proforma"],
  "sales.convert.issuePi": ["proforma"],
  "sales.costing.codes.destination_terminal": ["terminal"],
  "sales.costing.codes.origin_terminal": ["terminal"],
  "sales.costing.targetIncoterm": ["target"],
  "sales.costing.targetMargin": ["target"],
  "sales.costing.targetMarginHint": ["target"],
  "sales.costing.targetPrice": ["target"],
  "sales.empty.pipeline": ["portal"],
  "sales.enquiry.indicativeHint": ["target"],
  "sales.enquiry.namedPlaceHint": ["hamburg"],
  "sales.enquiry.owner.loadedOnly": ["filter"],
  "sales.exportControl.decision.catchAll": ["catch"],
  "sales.exportControl.dialog.catchAllIntro": ["catch"],
  "sales.fields.subtotal": ["subtotal"],
  "sales.fields.targetPrice": ["target"],
  "sales.fields.transhipment": ["transhipment"],
  "sales.followUp.directions.internal": ["internal"],
  "sales.lead.marketplaceName": ["marketplace"],
  "sales.order.amendPiNote": ["proforma"],
  "sales.order.amendedWithPi": ["proforma"],
  "sales.order.piIssued": ["proforma"],
  "sales.order.providers.forwarder": ["forwarder"],
  "sales.palette.newEnquiryKw": ["enquiry", "inquiry"],
  "sales.palette.newQuotationKw": ["quote"],
  "sales.paymentMethod.lc_sight": ["sight"],
  "sales.paymentMethod.lc_usance": ["usance"],
  "sales.payments.invoicesDescription": ["proforma"],
  "sales.preview.backToEditor": ["editor"],
  "sales.preview.proformaTitle": ["proforma"],
  "sales.proforma.amendNote": ["proforma"],
  "sales.proforma.amendTitle": ["proforma"],
  "sales.proforma.amended": ["proforma"],
  "sales.proforma.bank.hint": ["proforma"],
  "sales.proforma.bank.routingPlain": ["routing"],
  "sales.proforma.defaultBody": ["proforma"],
  "sales.proforma.defaultSubject": ["proforma"],
  "sales.proforma.final": ["final"],
  "sales.proforma.issueFirst": ["proforma"],
  "sales.proforma.notes": ["proforma"],
  "sales.proforma.save": ["proforma"],
  "sales.proforma.saved": ["proforma"],
  "sales.proforma.sendTitle": ["proforma"],
  "sales.response.channels.portal": ["portal"],
  "sales.returns.emptyBody": ["menu"],
  "sales.source.marketplace": ["marketplace"],
  "sales.source.portal": ["portal"],
  "sales.titles.proforma": ["proforma"],
  "sales.titles.proformaPreview": ["proforma"],
  // IGST refund check (#355): the pack's own document name 'shipping bill' stays English in id (TRANSLATION_GUIDE §3)
  "proceeds.igstCheck.noun": ["shipping"],
  "proceeds.igstCheck.noUploadHint": ["shipping"],
  "proceeds.igstCheck.col.shippingBill": ["bill", "shipping"],
  "proceeds.igstCheck.emptyTitle": ["shipping"],
  "proceeds.igstCheck.panelTitle": ["bill", "shipping"],
  "proceeds.igstCheck.field.declarationNumber": ["bill", "shipping"],
  "proceeds.igstCheck.field.declarationDate": ["bill", "shipping"],
  "proceeds.igstCheck.noDiffs.mismatch": ["bill", "shipping"],
  "proceeds.igstCheck.noDiffs.missing_from_return": ["bill", "shipping"],
  "proceeds.igstCheck.noDiffs.not_in_records": ["bill", "shipping"],
  "proceeds.igstCheck.noDiffs.no_return_uploaded": ["bill", "shipping"],
  // IGST refund check (#355): 'portal GST' is the tax portal's name, written as the id catalogue writes portal
  "proceeds.igstCheck.dropHint": ["portal"],
  "proceeds.igstCheck.error.format": ["portal"],
};

const TODO_MARKER = /\b(TODO|FIXME|TBD)\b/i;

const LATIN_WORD = /[a-z]{4,}/g;

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/** Parser-level facts about one message. */
type Facts = {
  args: string[];
  selects: string[];
  plurals: { arg: string; exact: string[]; other: boolean; branches: Record<string, boolean> }[];
  tags: string[];
  literal: string;
};

function hasPound(els: MessageFormatElement[]): boolean {
  return els.some((el) => {
    if (el.type === TYPE.pound) return true;
    if (el.type === TYPE.select) return Object.values(el.options).some((b) => hasPound(b.value));
    if (el.type === TYPE.plural) return Object.values(el.options).some((b) => hasPound(b.value));
    if (el.type === TYPE.tag) return hasPound(el.children);
    return false;
  });
}

function factsOf(source: string): Facts {
  const facts: Facts = { args: [], selects: [], plurals: [], tags: [], literal: "" };
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.literal) facts.literal += el.value;
      else if (el.type === TYPE.argument) facts.args.push(el.value);
      else if (el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) facts.args.push(el.value);
      else if (el.type === TYPE.select) {
        facts.args.push(el.value);
        for (const [option, branch] of Object.entries(el.options)) {
          facts.selects.push(`${el.value}=${option}`);
          walk(branch.value);
        }
      } else if (el.type === TYPE.plural) {
        facts.args.push(el.value);
        facts.plurals.push({
          arg: el.value,
          exact: Object.keys(el.options).filter((k) => k.startsWith("=")).sort(),
          other: Object.keys(el.options).includes("other"),
          branches: Object.fromEntries(Object.entries(el.options).map(([name, b]) => [name, hasPound(b.value)])),
        });
        for (const branch of Object.values(el.options)) walk(branch.value);
      } else if (el.type === TYPE.tag) {
        facts.tags.push(el.value);
        walk(el.children);
      }
    }
  };
  walk(parse(source, { ignoreTag: false }));
  return facts;
}

/** Sample values for the arguments of an English message, so each Indonesian message formats the way the screen does. */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const name of factsOf(source).args) values[name] = "X";
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.plural || el.type === TYPE.number) values[el.value] = 1;
      if (el.type === TYPE.date || el.type === TYPE.time) values[el.value] = new Date("2026-01-01T00:00:00Z");
      if (el.type === TYPE.select) values[el.value] = "other";
      if (el.type === TYPE.select || el.type === TYPE.plural) for (const b of Object.values(el.options)) walk(b.value);
      if (el.type === TYPE.tag) walk(el.children);
    }
  };
  walk(parse(source, { ignoreTag: false }));
  return values;
}

const idMessages = Object.fromEntries(
  (Object.keys(indonesian) as TradeNs[]).map((ns) => [ns, indonesian[ns]]),
) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "id"; messages: Messages; children?: ReactNode }>;

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: TradeNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: TradeNs, keys: string[]) {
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

describe("AC1 (a)(b) the id trade catalogues match the English keys, order, arguments, selects, tags and plurals", () => {
  for (const ns of PART_B) {
    it(`${ns}: same leaf keys in the same order, same argument names, select options and tags, exact plural selectors and #`, () => {
      const en = leaves(english[ns]);
      const id = leaves(indonesian[ns]);
      expect(id.map(([k]) => k), "keys and order").toEqual(en.map(([k]) => k));
      const idMap = new Map(id);
      for (const [key, source] of en) {
        const e = factsOf(source);
        const i = factsOf(idMap.get(key) ?? "");
        expect([...new Set(i.args)].sort(), `${key} args`).toEqual([...new Set(e.args)].sort());
        expect([...new Set(i.selects)].sort(), `${key} select options`).toEqual([...new Set(e.selects)].sort());
        expect([...new Set(i.tags)].sort(), `${key} tags`).toEqual([...new Set(e.tags)].sort());
        expect(i.plurals.map((p) => p.arg).sort(), `${key} plural arguments`).toEqual(e.plurals.map((p) => p.arg).sort());
        for (const p of i.plurals) expect(p.other, `${key} plural ${p.arg} needs other`).toBe(true);
        e.plurals.forEach((ep, n) => {
          // match the n-th plural of this argument in English with the n-th plural of the same argument in Indonesian
          const ordinal = e.plurals.slice(0, n).filter((p) => p.arg === ep.arg).length;
          const ip = i.plurals.filter((p) => p.arg === ep.arg)[ordinal];
          expect(ip?.exact ?? [], `${key} plural ${ep.arg} exact =N selectors`).toEqual(ep.exact);
          for (const [branch, pound] of Object.entries(ep.branches)) {
            if (!pound) continue;
            // Indonesian has one plural form: an English category branch (one, few, ...) maps to the id's "other" branch.
            const target = branch.startsWith("=") ? branch : "other";
            expect(ip?.branches[target], `${key} plural ${ep.arg} branch ${branch} keeps #`).toBe(true);
          }
        });
      }
    });
  }
});

describe("AC2 (c) no value equals English unless it is on the allow-list", () => {
  it("every identical value is on SAME_AS_ENGLISH_ALLOWED", () => {
    const offenders: string[] = [];
    for (const ns of PART_B) {
      const idMap = new Map(leaves(indonesian[ns]));
      for (const [key, source] of leaves(english[ns])) {
        const value = idMap.get(key);
        if (value === source && !SAME_AS_ENGLISH_ALLOWED.has(value)) offenders.push(`${ns}.${key}: ${JSON.stringify(value)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

/** The 4+ letter words an Indonesian value shares with its English source that the key does not allow. */
function sharedWordOffenders(key: string, enSource: string, idValue: string): string[] {
  const englishWords = new Set(factsOf(enSource).literal.toLowerCase().match(LATIN_WORD) ?? []);
  const allowed = new Set([...GLOBAL_LOANWORDS, ...(SHARED_WORD_BY_KEY[key] ?? [])]);
  const idWords = factsOf(idValue).literal.toLowerCase().match(LATIN_WORD) ?? [];
  return [...new Set(idWords)].filter((w) => englishWords.has(w) && !allowed.has(w)).sort();
}

describe("AC4 (d) no English word is copied per key", () => {
  it("every 4+ letter word shared with the English value of the same key is a global loanword or listed for that key", () => {
    const offenders: string[] = [];
    for (const ns of PART_B) {
      const idMap = new Map(leaves(indonesian[ns]));
      for (const [key, source] of leaves(english[ns])) {
        const id = `${ns}.${key}`;
        for (const w of sharedWordOffenders(id, source, idMap.get(key) ?? "")) offenders.push(`${id}: ${w}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("a pasted English term fails: an Indonesian value that keeps 'letter of credit' is an offender", () => {
    expect(sharedWordOffenders("lc.register.new", "Add letter of credit", "Tambah letter of credit")).toEqual(["credit", "letter"]);
  });

  it("the old ENS value fails: 'Entry summary declaration (ENS, ICS2)' shares entry, summary and declaration with English", () => {
    const old = sharedWordOffenders("parties.documentTypes.ENS", "Entry summary declaration (ICS2)", "Entry summary declaration (ENS, ICS2)");
    expect(old).toEqual(["declaration", "entry", "summary"]);
  });

  it("the new ENS value passes", () => {
    expect(sharedWordOffenders("parties.documentTypes.ENS", "Entry summary declaration (ICS2)", "Deklarasi ringkas kedatangan (ENS, ICS2)")).toEqual([]);
  });
});

describe("AC5 (e) no TODO, FIXME or TBD marker in any value", () => {
  it("no id value contains TODO, FIXME or TBD", () => {
    const hits: string[] = [];
    for (const ns of PART_B) {
      for (const [key, value] of leaves(indonesian[ns])) if (TODO_MARKER.test(value)) hits.push(`${ns}.${key}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("AC6 (f) every id trade key resolves through the real provider and useT", () => {
  for (const ns of PART_B) {
    it(`${ns}: every leaf key resolves, no [i18n] warnings, no raw keys, no ICU placeholders left`, () => {
      const pairs = leaves(indonesian[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        expect(value.length, key).toBeGreaterThan(0);
      }
    });
  }
});

/** The real screens under the id provider, with the mock API the screen tests use. */
function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryClientProvider,
      { client },
      createElement(ToastProvider, null, createElement(Provide, { locale: "id", messages: idCatalogue as unknown as Messages }, children)),
    );
  };
}

describe("AC3 (g) the parties list and the LC record render in Indonesian", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    resetTradeFinanceDb();
    resetPurchasingMock();
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    setApiMode(null);
    setCurrentDemo(null);
  });

  const tradeWarnings = () =>
    warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]") && /\bparties\b|\blc\b/.test(m));

  it("the parties list shows the Indonesian title Mitra and no English Parties title", async () => {
    const Wrapper = makeWrapper();
    render(createElement(PartiesScreen), { wrapper: Wrapper });
    await waitFor(() => expect(screen.getAllByText("Mitra").length).toBeGreaterThan(0));
    expect(screen.queryAllByText("Parties")).toHaveLength(0);
    expect(screen.queryAllByText(enParties.list.title)).toHaveLength(0);
    expect(tradeWarnings()).toEqual([]);
  });

  it("the LC record shows the Indonesian documents tab and no English tab label or raw lc. keys", async () => {
    const Wrapper = makeWrapper();
    render(createElement(LcRecord, { id: LC_IDS.alNoor }), { wrapper: Wrapper });
    await waitFor(() => expect(screen.getAllByText("Dokumen yang diperlukan").length).toBeGreaterThan(0));
    expect(screen.queryAllByText("Required documents")).toHaveLength(0);
    expect(document.body.textContent ?? "").not.toMatch(/\blc\.[a-zA-Z]/);
    expect(tradeWarnings()).toEqual([]);
  });

  it("the LC record shows Bank penerbit on the terms tab and Saldo on the utilisation tab, not the English labels", async () => {
    const Wrapper = makeWrapper();
    render(createElement(LcRecord, { id: LC_IDS.alNoor }), { wrapper: Wrapper });
    await waitFor(() => expect(screen.getAllByRole("tab", { name: /Ketentuan/ }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("tab", { name: /Ketentuan/ }));
    // Field labels render as "<label> · <clause tag>", so the label text is matched as a substring.
    await waitFor(() => expect(screen.getAllByText(/Bank penerbit/).length).toBeGreaterThan(0));
    expect(screen.queryAllByText(/Issuing bank/)).toHaveLength(0);
    fireEvent.click(screen.getByRole("tab", { name: /Pemanfaatan/ }));
    await waitFor(() => expect(screen.getAllByText(/Saldo/).length).toBeGreaterThan(0));
    expect(screen.queryAllByText(new RegExp("^" + enLc.utilisation.balance + "$"))).toHaveLength(0);
  });
});

describe("AC7 (h) LOADERS.id contains each part-B namespace (containment, not an exact set)", () => {
  it("every part-B namespace has a lazy loader for id", () => {
    const loaders = LOADERS.id ?? {};
    for (const ns of PART_B) expect(Object.keys(loaders), ns).toContain(ns);
  });
});
