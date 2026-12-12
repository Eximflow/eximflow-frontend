// Legacy (pre-F0) Operations fixtures, kept for components/operations until stage 2 rebuilds HOM-01. Synthetic demo data only (CLAUDE.md rule 10). Times are relative to now.
import { DAY, HOUR, MIN, fromNow } from "@/lib/api/core/mock";
import type { OperationsSummary, OperationsView, ShipmentRow } from "./types";

export function summaryFixture(): OperationsSummary {
  return {
    overnight: { tasks_done: 46, decisions_pending: 5 },
    next_cutoff: { what: "DG declaration cut-off", shipment_ref: "EXP-0418", shipment_id: "EXP-0418", carrier: "Hapag-Lloyd", at: fromNow(14 * HOUR + 10 * MIN + 22_000) },
    upcoming_cutoffs: [
      { what: "SI", shipment_ref: "EXP-0418", shipment_id: "EXP-0418", at: fromNow(18 * HOUR + 42 * MIN) },
      { what: "VGM", shipment_ref: "EXP-0418", shipment_id: "EXP-0418", at: fromNow(26 * HOUR) },
      { what: "Gate-in", shipment_ref: "EXP-0409", shipment_id: "EXP-0409", at: fromNow(44 * HOUR) },
    ],
    documents: { ready_pct: 84, blocking: 4, awaited: 7, verified: 212 },
    money: {
      in_motion: { amount: "1840000.0000", currency: "USD" },
      this_week: { amount: "212000.0000", currency: "USD" },
      weekly_trend: [38, 52, 44, 61, 57, 72, 66, 80, 74, 88, 83, 96],
      overdue_count: 3,
      overdue: { amount: "186000.0000", currency: "USD" },
      incentives_due: { amount: "420000.0000", currency: "INR" },
    },
    ai: {
      automations_on: 6,
      recent: [
        { text: "Filed 3 VGM slips to EXP-0418 containers", at: fromNow(-1 * HOUR - 23 * MIN) },
        { text: "Sent routine SI reminder to forwarder", at: fromNow(-1 * HOUR - 45 * MIN) },
        { text: "Matched FIRA for EXP-0362 · $64,200", at: fromNow(-2 * HOUR - 6 * MIN) },
      ],
    },
    views: [
      { key: "attention", label: "Needs attention", count: 9 },
      { key: "cutoff_48h", label: "Cut-off ≤ 48h", count: 4 },
      { key: "at_sea", label: "At sea", count: 14 },
      { key: "awaiting_payment", label: "Awaiting payment", count: 7 },
      { key: "all", label: "All", count: 38 },
    ],
  };
}

type Raw = [string, string, string, string, string, string, number, ShipmentRow["stage"], string, ShipmentRow["stage_tone"], string, number, ShipmentRow["next_deadline"]["tone"], ShipmentRow["doc_pips"], number, number, string, string];

const RAW: Raw[] = [
  ["EXP-0418", "Demo Chemie Handel GmbH", "Ethyl acetate, 80 drums", "Chemicals · DG 3", "INNSA", "DEHAM", 0.1, "booked", "Booked", "info", "DG declaration", 14 * HOUR + 10 * MIN, "block", [2, 2, 2, 1, 0, 0], 9, 14, "Forwarder", "PK"],
  ["EXP-0421", "Demo Auto Parts LLC", "Forged crankshafts", "Engineering", "INMUN", "USSAV", 0.05, "booking", "Booking", "warn", "Booking confirmation", 28 * HOUR, "warn", [2, 2, 1, 0, 0, 0], 6, 12, "Carrier", "AR"],
  ["EXP-0415", "Demo Hanseatic Pharma Trading", "Paracetamol API, 12 MT", "Pharma", "INNSA", "NLRTM", 0, "docs_pending", "Docs pending", "warn", "COA + CoO from supplier", 33 * HOUR, "warn", [2, 2, 2, 2, 1, 0], 11, 15, "Supplier", "PK"],
  ["EXP-0409", "Demo Textile Co.", "Combed cotton yarn 30s", "Textiles", "INMAA", "KRPUS", 0, "mismatch", "Mismatch", "block", "BL draft approval", 2 * DAY, "block", [2, 2, 2, 3, 1, 0], 10, 13, "Us", "NS"],
  ["EXP-0402", "Demo Al Safa Foodstuff", "Whole cumin, 18 MT", "Spices · phyto", "INMUN", "AEJEA", 0.62, "at_sea", "At sea", "ok", "ETA Jebel Ali", 4 * DAY, "neutral", [2, 2, 2, 2, 2, 1], 12, 13, "—", "AR"],
  ["EXP-0397", "Demo Porto Santos Bombas", "Centrifugal pumps", "Engineering", "INNSA", "BRSSZ", 0.34, "at_sea", "At sea", "ok", "Docs to bank (CAD)", 2 * DAY, "warn", [2, 2, 2, 2, 2, 0], 13, 14, "Us", "PK"],
  ["EXP-0391", "Antwerp Polymers NV", "PVC resin, 4 × 40′", "Chemicals", "INPAV", "BEANR", 0.88, "arriving", "Arriving", "ok", "ETA Antwerp", 1 * DAY, "neutral", [2, 2, 2, 2, 2, 2], 14, 14, "—", "NS"],
  ["EXP-0384", "Jeddah Home Décor", "Glazed ceramic tiles", "Building materials", "INMUN", "SAJED", 1, "delivered", "Delivered", "neutral", "Balance payment", -3 * DAY, "block", [2, 2, 2, 2, 2, 2], 12, 12, "Customer", "AR"],
];

export function rowsFixture(): ShipmentRow[] {
  return RAW.map((r) => ({
    id: r[0],
    ref: r[0],
    customer: r[1],
    cargo: r[2],
    cargo_tag: r[3],
    pol: r[4],
    pod: r[5],
    progress: r[6],
    stage: r[7],
    stage_label: r[8],
    stage_tone: r[9],
    next_deadline: { label: r[10], at: fromNow(r[11]), tone: r[12] },
    doc_pips: r[13],
    docs_done: r[14],
    docs_total: r[15],
    waiting_on: r[16],
    owner_initials: r[17],
  }));
}

const VIEW_FILTER: Record<OperationsView, (r: ShipmentRow) => boolean> = {
  attention: (r) => r.next_deadline.tone === "block" || r.next_deadline.tone === "warn",
  cutoff_48h: (r) => ["booking", "booked", "docs_pending", "mismatch"].includes(r.stage) && Date.parse(r.next_deadline.at) - Date.now() <= 2 * DAY,
  at_sea: (r) => r.stage === "at_sea" || r.stage === "arriving",
  awaiting_payment: (r) => r.stage === "delivered" || r.waiting_on === "Customer",
  all: () => true,
};

export function rowsForView(view: OperationsView): ShipmentRow[] {
  return rowsFixture().filter(VIEW_FILTER[view]);
}
