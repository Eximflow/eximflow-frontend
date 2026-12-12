"use client";

/**
 * Mock "Draft with AI" fixtures for the risk forms (POST /ai/drafts in http mode, `// MOCK:` in lib/api/ai-drafts):
 * a claim from a buyer's complaint email, a survey from a surveyor's report, and an insurance declaration from a
 * shipment. Synthetic text and evidence; nothing is saved by a draft.
 */
import { registerDraftFixture } from "@/lib/api/ai-drafts";
import { PARTIES, SHIPMENTS } from "@/lib/api/risk/mock/world";

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const ev = (source_label: string, quote: string, document_id: string, page = 1, bbox?: [number, number, number, number]) => ({ document_id, page, bbox, quote, source_label });

let registered = false;

export function registerRiskDraftFixtures(): void {
  if (registered) return;
  registered = true;
  const s418 = SHIPMENTS.find((s) => s.ref === "EXP-2026-0418") ?? SHIPMENTS[0];
  const noor = PARTIES.noor;

  registerDraftFixture("claim", () => ({
    fields: [
      { path: "title", label: "Title", value: "Moisture above spec on 4 drums", confidence: 0.93, evidence: [ev("Email from Demo Noor, today", "four drums show moisture at 0.42%, above the 0.30% in our spec", "msg_noor_claim")], reasoning: "The buyer's email names the defect and how many drums are affected." },
      { path: "kind", label: "Kind", value: "quality", display: "Quality", confidence: 0.96, evidence: [ev("Email from Demo Noor, today", "moisture … above the spec", "msg_noor_claim")] },
      { path: "direction", label: "Direction", value: "received", display: "Against us", confidence: 0.98, evidence: [ev("Email from Demo Noor, today", "we hereby claim", "msg_noor_claim")] },
      { path: "counterparty_id", label: "Counterparty", value: noor.id, display: noor.name, confidence: 0.97, evidence: [ev("Email header", "From: quality@alnoor-polymers.example", "msg_noor_claim")] },
      { path: "shipment_id", label: "Shipment", value: s418.id, display: s418.ref, confidence: 0.9, evidence: [ev("Email from Demo Noor, today", `ref. our PO ${s418.buyer_po_ref}`, "msg_noor_claim")], reasoning: "Their PO number matches this shipment." },
      { path: "claimed", label: "Amount claimed", value: "4820.00", display: "4,820.00 USD", confidence: 0.84, evidence: [ev("Email from Demo Noor, today", "USD 4,820 for the affected quantity", "msg_noor_claim")] },
      { path: "incident_date", label: "Loss happened", value: daysAgo(3), confidence: 0.72, evidence: [ev("Email from Demo Noor, today", "found on unloading on Saturday", "msg_noor_claim")], reasoning: "“Saturday” read as the most recent one. Check this." },
      { path: "description", label: "Description", value: "Buyer reports moisture at 0.42% on 4 of 80 drums (spec 0.30%) found at unloading. Lab report attached to their email.", confidence: 0.88, evidence: [ev("Email from Demo Noor, today", "Lab report attached", "msg_noor_claim")] },
    ],
    missing: [{ path: "notified_on", label: "Notified on" }],
  }));

  registerDraftFixture("claim_survey", () => ({
    fields: [
      { path: "surveyor", label: "Surveyor", value: "Demo Lakeside Marine Surveyors LLC", confidence: 0.97, evidence: [ev("Survey report, p. 1", "Demo Lakeside Marine Surveyors LLC, Savannah GA", "doc_survey_0029", 1, [0.1, 0.08, 0.6, 0.12])] },
      { path: "inspected_on", label: "Inspected on", value: daysAgo(2), confidence: 0.94, evidence: [ev("Survey report, p. 1", "Date of inspection", "doc_survey_0029", 1, [0.1, 0.2, 0.5, 0.24])] },
      { path: "location", label: "Location", value: "Consignee warehouse, Atlanta GA", confidence: 0.9, evidence: [ev("Survey report, p. 1", "Place of survey: consignee's warehouse", "doc_survey_0029")] },
      { path: "assessed_loss", label: "Assessed loss", value: "2300.00", display: "2,300.00 USD", confidence: 0.86, evidence: [ev("Survey report, p. 3", "Loss assessed at USD 2,300.00", "doc_survey_0029", 3, [0.1, 0.62, 0.7, 0.66])] },
      { path: "findings", label: "Findings", value: "3 cartons crushed at a corner, consistent with handling at the airport of transit; contents of 2 cartons unusable.", confidence: 0.82, evidence: [ev("Survey report, p. 2", "damage consistent with handling", "doc_survey_0029", 2)] },
    ],
    missing: [],
  }));

  registerDraftFixture("insurance_declaration", () => ({
    fields: [
      { path: "goods_description", label: "Goods", value: s418.goods, confidence: 0.95, evidence: [ev(`Shipment ${s418.ref}`, s418.goods, "shp_" + s418.ref)] },
      { path: "incoterm", label: "Incoterm", value: s418.incoterm, confidence: 0.97, evidence: [ev(`Sales order ${s418.sales_order_ref}`, `Incoterm ${s418.incoterm}`, "so_" + s418.sales_order_ref)] },
      { path: "invoice_value", label: "Invoice value", value: "38650.00", display: "38,650.00 USD", confidence: 0.92, evidence: [ev(`Invoice ${s418.invoice_ref}`, "Total USD 38,650.00", "inv_" + s418.invoice_ref, 1, [0.55, 0.78, 0.9, 0.82])] },
      { path: "departure_date", label: "Departure", value: s418.etd > today() ? s418.etd : today(), confidence: 0.88, evidence: [ev("Booking confirmation", "ETD", "doc_booking")] },
    ],
    missing: [],
  }));
}
