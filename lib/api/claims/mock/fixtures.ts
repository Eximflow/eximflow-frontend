/**
 * Synthetic claims across Demo's trades: buyer claims from Brazil, Vietnam, the US, the UAE, Germany and
 * Indonesia; claims we filed with a marine insurer, a credit insurer, a carrier and a Chinese supplier. Every
 * state of the machine appears (draft → settled, rejected, withdrawn, a payout waiting for approval, archived).
 * Amounts are exact decimal strings; dates are relative to today.
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { convert, money, zero } from "@/lib/api/risk/decimal";
import { POLICY_IDS } from "@/lib/api/risk/mock/fixtures";
import { PARTIES, SHIPMENTS } from "@/lib/api/risk/mock/world";
import type { ClaimDetail, ClaimEvidence, ClaimEvent, ClaimStatus } from "../types";

const owner = DEMO_IDENTITIES.demo_owner;
const ops = DEMO_IDENTITIES.demo_ops;
const sales = DEMO_IDENTITIES.demo_sales;
const finance = DEMO_IDENTITIES.demo_finance;

/** Rates to the workspace base currency (INR), as the FX table would give them. */
export const FX_TO_BASE: Record<string, string> = { USD: "84.1200", EUR: "91.3000", AED: "22.9000", CNY: "11.6200", INR: "1" };
export const BASE_CURRENCY = "INR";

const cid = (n: number) => `0190f0d4-6000-7000-9000-${String(n).padStart(12, "0")}`;
let ev = 0;
const evidence = (kind: ClaimEvidence["kind"], file_name: string, agoDays: number, by = ops.name, size = 480_000, note: string | null = null): ClaimEvidence => {
  ev += 1;
  const type = file_name.endsWith(".pdf") ? "application/pdf" : file_name.endsWith(".xlsx") ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "image/jpeg";
  return { id: `0190f0d4-6100-7000-9000-${String(ev).padStart(12, "0")}`, kind, file_name, size_bytes: size, content_type: type, note, uploaded_at: fromNow(-agoDays * DAY), uploaded_by_name: by };
};

const step = (agoDays: number, by: string | null, from: ClaimStatus | null, to: ClaimStatus | null, kind: ClaimEvent["kind"] = "status", text: string | null = null): ClaimEvent => ({ at: fromNow(-agoDays * DAY), by_name: by, kind, from, to, text });

type Seed = Omit<ClaimDetail, "recovered" | "net" | "claimed_base" | "fx_rate" | "evidence_count" | "settlement_pending" | "time_bar" | "version" | "created_at" | "updated_at" | "archived_at"> & {
  ageDays: number;
  version?: number;
  archived?: boolean;
};

export function claimsSeed(): Seed[] {
  ev = 0;
  const [s412, s418, s399, , s388, s405] = SHIPMENTS;
  const usd = (a: string) => money(a, "USD");
  const eur = (a: string) => money(a, "EUR");
  return [
    {
      id: cid(1), ref: "CLM-2026-0031", kind: "quality", direction: "received", status: "surveying", ageDays: 5,
      title: "Moisture above spec in 40 drums", counterparty: { party_id: PARTIES.verde.id, name: PARTIES.verde.name, country: "BR", role: "buyer" }, buyer_name: PARTIES.verde.name,
      shipment_id: s399.id, shipment_ref: s399.ref, sales_order_ref: s399.sales_order_ref, invoice_ref: s399.invoice_ref, policy_id: null, policy_no: null,
      claimed: usd("8640.00"), assessed: null, agreed: null, settled: null,
      incident_date: dayFromNow(-5), discovered_on: dayFromNow(-4), notified_on: dayFromNow(-4), due_date: null,
      owner_id: sales.userId, owner_name: sales.name,
      description: "Buyer's incoming QC found 0.9 % moisture against a 0.5 % maximum in 40 of 160 drums of lot 26-0918. Buyer holds the drums in quarantine at Santos.",
      quantity_affected: { value: "40", unit: "drum" }, root_cause: null, corrective_action: null,
      survey: { surveyor: "Lumen Survey do Brasil Ltda", appointed_on: dayFromNow(-3), inspected_on: null, location: "Santos bonded warehouse", report_evidence_id: null, assessed_loss: null, findings: null },
      settlement: null, recoveries: [], rejection_reason: null, withdrawal_reason: null,
      evidence: [evidence("correspondence", "VC-7781 complaint email.pdf", 4, sales.name, 96_000), evidence("lab_report", "Verde Campo QC report lot 26-0918.pdf", 4, sales.name, 1_240_000), evidence("photo", "Drum labels quarantine 01.jpg", 4, sales.name)],
      events: [step(4, sales.name, null, "draft", "created"), step(4, sales.name, "draft", "lodged"), step(3, sales.name, "lodged", "surveying", "status", "Joint survey appointed with the buyer.")],
    },
    {
      id: cid(2), ref: "CLM-2026-0024", kind: "quantity", direction: "received", status: "settled", ageDays: 34,
      title: "12 bags short on delivery", counterparty: { party_id: PARTIES.mekong.id, name: PARTIES.mekong.name, country: "VN", role: "buyer" }, buyer_name: PARTIES.mekong.name,
      shipment_id: s388.id, shipment_ref: s388.ref, sales_order_ref: s388.sales_order_ref, invoice_ref: s388.invoice_ref, policy_id: null, policy_no: null,
      claimed: usd("1980.00"), assessed: usd("1980.00"), agreed: usd("1980.00"), settled: usd("1980.00"),
      incident_date: dayFromNow(-37), discovered_on: dayFromNow(-36), notified_on: dayFromNow(-35), due_date: null,
      owner_id: sales.userId, owner_name: sales.name,
      description: "Delivery receipt shows 288 bags against 300 on the packing list. Seal intact; stuffing tally at Mundra shows 288.",
      quantity_affected: { value: "12", unit: "bag" }, root_cause: "packing", corrective_action: "Stuffing tally checked against the packing list before sealing; second person signs the tally.",
      survey: null,
      settlement: { method: "credit_note", amount: usd("1980.00"), settled_on: dayFromNow(-20), reference: "CN-2026-0041", credit_note_id: "0190f0d4-6200-7000-9000-000000000041", credit_note_ref: "CN-2026-0041", note: "Adjusted against the next invoice.", proposed_by_name: finance.name, proposed_at: fromNow(-20 * DAY), approval: { status: "not_needed", by_name: null, at: null, reason: null } },
      recoveries: [], rejection_reason: null, withdrawal_reason: null,
      evidence: [evidence("delivery_receipt", "MTM delivery receipt 288 bags.pdf", 35), evidence("packing_list", "PL EXP-2026-0388.pdf", 35)],
      events: [step(35, sales.name, null, "draft", "created"), step(35, sales.name, "draft", "lodged"), step(30, sales.name, "lodged", "negotiating"), step(24, owner.name, "negotiating", "agreed"), step(20, finance.name, "agreed", "settled", "settlement", "Credit note CN-2026-0041.")],
    },
    {
      id: cid(3), ref: "CLM-2026-0029", kind: "transit_damage", direction: "filed", status: "negotiating", ageDays: 3,
      title: "Two drums punctured at Chicago", counterparty: { party_id: PARTIES.harbourline.id, name: PARTIES.harbourline.name, country: "GB", role: "insurer" }, buyer_name: PARTIES.lakeshore.name,
      shipment_id: s405.id, shipment_ref: s405.ref, sales_order_ref: s405.sales_order_ref, invoice_ref: s405.invoice_ref, policy_id: POLICY_IDS.open, policy_no: "HMI/MOC/26/00417",
      claimed: usd("2450.00"), assessed: usd("2300.00"), agreed: null, settled: null,
      incident_date: dayFromNow(-3), discovered_on: dayFromNow(-3), notified_on: dayFromNow(-2), due_date: null,
      owner_id: ops.userId, owner_name: ops.name,
      description: "Airline handling damage noted on the air waybill at ORD; buyer accepted the rest of the lot.",
      quantity_affected: { value: "2", unit: "drum" }, root_cause: "handling_in_transit", corrective_action: null,
      survey: { surveyor: "Great Lakes Cargo Surveyors", appointed_on: dayFromNow(-2), inspected_on: dayFromNow(-2), location: "ORD cargo terminal 2", report_evidence_id: "0190f0d4-6100-7000-9000-000000000009", assessed_loss: usd("2300.00"), findings: "Forklift tine damage to two drums; contents lost. Packing adequate." },
      settlement: null, recoveries: [], rejection_reason: null, withdrawal_reason: null,
      evidence: [evidence("photo", "ORD drum damage 1.jpg", 3), evidence("photo", "ORD drum damage 2.jpg", 3), evidence("bill_of_lading", "AWB 312-4471 0952 with exceptions.pdf", 3), evidence("survey_report", "GLCS survey report 26-1188.pdf", 2, ops.name, 2_100_000)],
      events: [step(3, ops.name, null, "draft", "created"), step(2, ops.name, "draft", "lodged"), step(2, ops.name, "lodged", "surveying"), step(1, ops.name, "surveying", "negotiating", "status", "Surveyor assessed USD 2,300.")],
    },
    {
      id: cid(4), ref: "CLM-2026-0027", kind: "credit_insurance", direction: "filed", status: "lodged", ageDays: 30,
      title: "Overdue invoice INV-2026-0298 (protracted default)", counterparty: { party_id: PARTIES.northstar.id, name: PARTIES.northstar.name, country: "FR", role: "insurer" }, buyer_name: PARTIES.savanna.name,
      shipment_id: null, shipment_ref: null, sales_order_ref: "SO-2026-0204", invoice_ref: "INV-2026-0298", policy_id: POLICY_IDS.credit, policy_no: "NCA-CR-2026-3381",
      claimed: usd("38500.00"), assessed: null, agreed: null, settled: null,
      incident_date: dayFromNow(-95), discovered_on: dayFromNow(-95), notified_on: dayFromNow(-31), due_date: dayFromNow(-95),
      owner_id: finance.userId, owner_name: finance.name,
      description: "Buyer has not paid since the due date despite three reminders; part payment promised and missed twice.",
      quantity_affected: null, root_cause: "protracted_default", corrective_action: "Buyer moved to advance payment until the balance is cleared.",
      survey: null, settlement: null, recoveries: [], rejection_reason: null, withdrawal_reason: null,
      evidence: [evidence("invoice", "INV-2026-0298.pdf", 31, finance.name), evidence("correspondence", "Reminder history Savanna Agro.pdf", 31, finance.name)],
      events: [step(31, finance.name, null, "draft", "created"), step(31, finance.name, "draft", "lodged", "status", "Threatened loss notified to the insurer.")],
    },
    {
      id: cid(5), ref: "CLM-2026-0033", kind: "quality", direction: "received", status: "draft", ageDays: 0.3,
      title: "Granule colour variation in 3 pallets", counterparty: { party_id: PARTIES.noor.id, name: PARTIES.noor.name, country: "AE", role: "buyer" }, buyer_name: PARTIES.noor.name,
      shipment_id: s418.id, shipment_ref: s418.ref, sales_order_ref: s418.sales_order_ref, invoice_ref: s418.invoice_ref, policy_id: null, policy_no: null,
      claimed: money("46200.00", "AED"), assessed: null, agreed: null, settled: null,
      incident_date: dayFromNow(-1), discovered_on: dayFromNow(-1), notified_on: dayFromNow(0), due_date: null,
      owner_id: sales.userId, owner_name: sales.name,
      description: "Buyer reports yellowish granules in pallets 7–9 of the pre-shipment sample lot. Waiting for photos.",
      quantity_affected: { value: "3", unit: "pallet" }, root_cause: null, corrective_action: null,
      survey: null, settlement: null, recoveries: [], rejection_reason: null, withdrawal_reason: null,
      evidence: [],
      events: [step(0.3, sales.name, null, "draft", "created")],
    },
    {
      id: cid(6), ref: "CLM-2026-0028", kind: "quality", direction: "received", status: "agreed", ageDays: 12,
      title: "Viscosity out of range in pilot lot", counterparty: { party_id: PARTIES.lakeshore.id, name: PARTIES.lakeshore.name, country: "US", role: "buyer" }, buyer_name: PARTIES.lakeshore.name,
      shipment_id: s405.id, shipment_ref: s405.ref, sales_order_ref: s405.sales_order_ref, invoice_ref: s405.invoice_ref, policy_id: null, policy_no: null,
      claimed: usd("12750.00"), assessed: usd("12750.00"), agreed: usd("11900.00"), settled: null,
      incident_date: dayFromNow(-3), discovered_on: dayFromNow(-3), notified_on: dayFromNow(-3), due_date: null,
      owner_id: sales.userId, owner_name: sales.name,
      description: "Pilot lot viscosity 2 100 cP against 1 500–1 800 cP spec. Buyer can't use it; return costs more than the goods.",
      quantity_affected: { value: "850", unit: "kg" }, root_cause: "production", corrective_action: "Viscosity checked at 25 °C before release; COA template shows the test temperature.",
      survey: null,
      settlement: { method: "refund", amount: usd("11900.00"), settled_on: dayFromNow(0), reference: null, credit_note_id: null, credit_note_ref: null, note: "Buyer prepaid; refund to their account on file.", proposed_by_name: finance.name, proposed_at: fromNow(-2 * 3_600_000), approval: { status: "pending", by_name: null, at: null, reason: null } },
      recoveries: [], rejection_reason: null, withdrawal_reason: null,
      evidence: [evidence("lab_report", "Lakeshore viscosity test.pdf", 3, sales.name), evidence("correspondence", "LC-44120 claim letter.pdf", 3, sales.name)],
      events: [step(3, sales.name, null, "draft", "created"), step(3, sales.name, "draft", "lodged"), step(2, sales.name, "lodged", "negotiating"), step(1, owner.name, "negotiating", "agreed", "status", "Agreed USD 11,900 (buyer keeps the lot for trials)."), step(0.1, finance.name, null, null, "settlement", "Refund proposed; waiting for a second approval.")],
    },
    {
      id: cid(7), ref: "CLM-2026-0019", kind: "transit_damage", direction: "filed", status: "rejected", ageDays: 70,
      title: "Container wall breach, cargo wet", counterparty: { party_id: PARTIES.oceanic.id, name: PARTIES.oceanic.name, country: "DK", role: "carrier" }, buyer_name: PARTIES.verde.name,
      shipment_id: s399.id, shipment_ref: s399.ref, sales_order_ref: s399.sales_order_ref, invoice_ref: s399.invoice_ref, policy_id: null, policy_no: null,
      claimed: usd("4100.00"), assessed: usd("3880.00"), agreed: null, settled: null,
      incident_date: dayFromNow(-72), discovered_on: dayFromNow(-72), notified_on: dayFromNow(-71), due_date: null,
      owner_id: ops.userId, owner_name: ops.name,
      description: "Hole in the side wall of OCLU 300871 6 found at destination; 14 drums wet.",
      quantity_affected: { value: "14", unit: "drum" }, root_cause: "carrier", corrective_action: null,
      survey: { surveyor: "Lumen Survey do Brasil Ltda", appointed_on: dayFromNow(-70), inspected_on: dayFromNow(-69), location: "Santos terminal", report_evidence_id: null, assessed_loss: usd("3880.00"), findings: "Pre-existing wall damage, patched poorly." },
      settlement: null, recoveries: [], rejection_reason: "Carrier says the container was accepted without remarks at gate-in; we dispute: the EIR shows the patch.", withdrawal_reason: null,
      evidence: [evidence("photo", "Container wall hole.jpg", 71), evidence("bill_of_lading", "BL OCL-NSA-88213.pdf", 71)],
      events: [step(71, ops.name, null, "draft", "created"), step(71, ops.name, "draft", "lodged"), step(40, null, "lodged", "rejected", "status", "Rejected by the carrier.")],
    },
    {
      id: cid(8), ref: "CLM-2026-0022", kind: "quantity", direction: "received", status: "withdrawn", ageDays: 40,
      title: "Net weight difference on 2 containers", counterparty: { party_id: PARTIES.rhein.id, name: PARTIES.rhein.name, country: "DE", role: "buyer" }, buyer_name: PARTIES.rhein.name,
      shipment_id: s412.id, shipment_ref: s412.ref, sales_order_ref: s412.sales_order_ref, invoice_ref: s412.invoice_ref, policy_id: null, policy_no: null,
      claimed: eur("3215.00"), assessed: null, agreed: null, settled: null,
      incident_date: dayFromNow(-40), discovered_on: dayFromNow(-40), notified_on: dayFromNow(-39), due_date: null,
      owner_id: sales.userId, owner_name: sales.name,
      description: "Buyer's weighbridge showed 410 kg less than the invoice.",
      quantity_affected: { value: "410", unit: "kg" }, root_cause: null, corrective_action: null,
      survey: null, settlement: null, recoveries: [], rejection_reason: null, withdrawal_reason: "Buyer re-weighed on a calibrated scale and found the weights matched the VGM.",
      evidence: [evidence("correspondence", "RW weighbridge note.pdf", 39, sales.name)],
      events: [step(39, sales.name, null, "draft", "created"), step(39, sales.name, "draft", "lodged"), step(33, sales.name, "lodged", "withdrawn", "status", "Buyer withdrew.")],
    },
    {
      id: cid(9), ref: "CLM-2026-0018", kind: "quality", direction: "filed", status: "settled", ageDays: 80,
      title: "Off-colour intermediate from supplier lot JH-2608", counterparty: { party_id: PARTIES.jiangsu.id, name: PARTIES.jiangsu.name, country: "CN", role: "supplier" }, buyer_name: null,
      shipment_id: null, shipment_ref: null, sales_order_ref: null, invoice_ref: "PO-2026-0144", policy_id: null, policy_no: null,
      claimed: money("58000.00", "CNY"), assessed: money("58000.00", "CNY"), agreed: money("52000.00", "CNY"), settled: money("52000.00", "CNY"),
      incident_date: dayFromNow(-80), discovered_on: dayFromNow(-79), notified_on: dayFromNow(-78), due_date: null,
      owner_id: owner.userId, owner_name: owner.name,
      description: "Colour index 4 against 2 maximum; lot reworked at our cost.",
      quantity_affected: { value: "2000", unit: "kg" }, root_cause: "raw_material", corrective_action: "Supplier adds colour index to its COA; we test before release.",
      survey: null,
      settlement: { method: "supplier_credit", amount: money("52000.00", "CNY"), settled_on: dayFromNow(-50), reference: "JH credit memo 2026-071", credit_note_id: null, credit_note_ref: null, note: null, proposed_by_name: owner.name, proposed_at: fromNow(-50 * DAY), approval: { status: "not_needed", by_name: null, at: null, reason: null } },
      recoveries: [], rejection_reason: null, withdrawal_reason: null,
      evidence: [evidence("lab_report", "Colour index test JH-2608.pdf", 79, owner.name)],
      events: [step(79, owner.name, null, "draft", "created"), step(78, owner.name, "draft", "lodged"), step(60, owner.name, "lodged", "negotiating"), step(55, owner.name, "negotiating", "agreed"), step(50, owner.name, "agreed", "settled", "settlement")],
    },
    {
      id: cid(10), ref: "CLM-2026-0015", kind: "quality", direction: "received", status: "settled", ageDays: 95,
      title: "Resin gel time too short", counterparty: { party_id: PARTIES.sunda.id, name: PARTIES.sunda.name, country: "ID", role: "buyer" }, buyer_name: PARTIES.sunda.name,
      shipment_id: null, shipment_ref: "EXP-2026-0301", sales_order_ref: "SO-2026-0188", invoice_ref: "INV-2026-0262", policy_id: null, policy_no: null,
      claimed: usd("6400.00"), assessed: usd("6400.00"), agreed: usd("6400.00"), settled: usd("6400.00"),
      incident_date: dayFromNow(-95), discovered_on: dayFromNow(-94), notified_on: dayFromNow(-94), due_date: null,
      owner_id: sales.userId, owner_name: sales.name,
      description: "Gel time 6 min against 9–12 min; the supplier's raw material was the cause.",
      quantity_affected: { value: "1200", unit: "kg" }, root_cause: "raw_material", corrective_action: "Incoming test of the accelerator from the supplier.",
      survey: null,
      settlement: { method: "credit_note", amount: usd("6400.00"), settled_on: dayFromNow(-70), reference: "CN-2026-0029", credit_note_id: "0190f0d4-6200-7000-9000-000000000029", credit_note_ref: "CN-2026-0029", note: null, proposed_by_name: finance.name, proposed_at: fromNow(-70 * DAY), approval: { status: "not_needed", by_name: null, at: null, reason: null } },
      recoveries: [{ id: "0190f0d4-6300-7000-9000-000000000001", source: "supplier", from_name: PARTIES.gujarat.name, amount: usd("4000.00"), received_on: dayFromNow(-40), reference: "SI debit note DN-0912" }],
      rejection_reason: null, withdrawal_reason: null,
      evidence: [evidence("lab_report", "Gel time test Sunda.pdf", 94, sales.name)],
      events: [step(94, sales.name, null, "draft", "created"), step(94, sales.name, "draft", "lodged"), step(80, sales.name, "lodged", "agreed"), step(70, finance.name, "agreed", "settled", "settlement"), step(40, finance.name, null, null, "recovery", "USD 4,000 recovered from the supplier.")],
    },
    {
      id: cid(11), ref: "CLM-2026-0034", kind: "transit_damage", direction: "filed", status: "draft", ageDays: 1,
      title: "Heavy-weather damage reported en route", counterparty: { party_id: PARTIES.harbourline.id, name: PARTIES.harbourline.name, country: "GB", role: "insurer" }, buyer_name: PARTIES.rhein.name,
      shipment_id: s412.id, shipment_ref: s412.ref, sales_order_ref: s412.sales_order_ref, invoice_ref: s412.invoice_ref, policy_id: null, policy_no: null,
      claimed: eur("9600.00"), assessed: null, agreed: null, settled: null,
      incident_date: dayFromNow(-2), discovered_on: dayFromNow(-1), notified_on: null, due_date: null,
      owner_id: ops.userId, owner_name: ops.name,
      description: "Carrier's notice of a heavy-weather event in the Bay of Biscay; stack collapse reported on bay 22. Extent unknown until discharge.",
      quantity_affected: null, root_cause: "weather", corrective_action: null,
      survey: null, settlement: null, recoveries: [], rejection_reason: null, withdrawal_reason: null,
      evidence: [evidence("correspondence", "Oceanic heavy weather notice.pdf", 1)],
      events: [step(1, ops.name, null, "draft", "created")],
    },
    {
      id: cid(12), ref: "CLM-2025-0107", kind: "quality", direction: "received", status: "settled", ageDays: 330, archived: true,
      title: "Label misprint on export cartons", counterparty: { party_id: PARTIES.rhein.id, name: PARTIES.rhein.name, country: "DE", role: "buyer" }, buyer_name: PARTIES.rhein.name,
      shipment_id: null, shipment_ref: "EXP-2025-0188", sales_order_ref: null, invoice_ref: "INV-2025-0231", policy_id: null, policy_no: null,
      claimed: eur("640.00"), assessed: eur("640.00"), agreed: eur("640.00"), settled: eur("640.00"),
      incident_date: dayFromNow(-330), discovered_on: dayFromNow(-330), notified_on: dayFromNow(-329), due_date: null,
      owner_id: sales.userId, owner_name: sales.name, description: null, quantity_affected: null, root_cause: "documentation", corrective_action: null,
      survey: null,
      settlement: { method: "discount_next_order", amount: eur("640.00"), settled_on: dayFromNow(-300), reference: null, credit_note_id: null, credit_note_ref: null, note: null, proposed_by_name: finance.name, proposed_at: fromNow(-300 * DAY), approval: { status: "not_needed", by_name: null, at: null, reason: null } },
      recoveries: [], rejection_reason: null, withdrawal_reason: null, evidence: [], events: [step(330, sales.name, null, "draft", "created")],
    },
  ];
}

export { convert, zero };
