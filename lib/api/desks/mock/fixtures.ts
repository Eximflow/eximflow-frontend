/**
 * Synthetic desk cases and turns: what each desk is working on for Demo Exports' shipments, invoices and
 * enquiries worldwide. Plan items link to the approvals mock, so approving there moves the plan here.
 */
import { DAY, HOUR, MIN, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import type { DeskKey } from "@/lib/api/autonomy/catalogue";
import { fixtureId } from "@/lib/api/autonomy/mock/actor";
import { APPROVAL_IDS as A, BANK_CHASE_INVOICE_ID, INVOICE_IDS, OTHER_SUBJECT_IDS, SHIPMENT_IDS } from "@/lib/api/approvals/mock/fixtures";
import type { CandidateKind, CaseLink, DeskCase, DeskTurn, OpenItem, OpenItemState, TurnSelection } from "../types";

let itemSeq = 0;
function item(code: string, title: string, state: OpenItemState, o: Partial<OpenItem> & { dueIn?: number; next?: [CandidateKind, string] } = {}): OpenItem {
  itemSeq += 1;
  const { dueIn, next, ...rest } = o;
  return {
    id: fixtureId(0xde, itemSeq),
    code,
    title,
    state,
    due_at: dueIn === undefined ? null : fromNow(dueIn),
    depends_on: [],
    approval_id: null,
    task_id: null,
    scheduled_for: null,
    done_at: state === "done" ? fromNow(-6 * HOUR) : null,
    next_action: next ? { kind: next[0], label: next[1] } : null,
    proposed_by_desk: false,
    decided_by_name: null,
    ...rest,
  };
}

/** "30 Nov 2026" for a day offset from today, as the desk words a payment date (#367). */
const paidOn = (offsetDays: number) => new Date(`${dayFromNow(offsetDays)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const link = (subject_type: string, subject_id: string, ref: string, role: string): CaseLink => ({ subject_type, subject_id, ref, role });

interface CaseSeed {
  desk: DeskKey;
  subjectType: string;
  subjectId: string;
  ref: string;
  label: string;
  items: OpenItem[];
  links?: CaseLink[];
  status?: DeskCase["status"];
  spent?: string;
  turnsToday?: number;
  nextWakeIn?: number | null;
  ageDays?: number;
  pausedBy?: string;
}

function seeds(): CaseSeed[] {
  itemSeq = 0;
  const priya = DEMO_IDENTITIES.demo_ops.name;
  const asha = DEMO_IDENTITIES.demo_owner.name;
  return [
    {
      desk: "documentation", subjectType: "shipment", subjectId: SHIPMENT_IDS["EXP-0418"], ref: "EXP-0418", label: "Cumin seeds to Demo Noor Foodstuff Trading, Jebel Ali (LC at sight)",
      links: [link("sales_order", fixtureId(0xd6, 112), "SO-26-0112", "sales_order"), link("letter_of_credit", OTHER_SUBJECT_IDS["LC-26-0012"], "LC-26-0012", "letter_of_credit")],
      items: [
        item("invoice_final", "Commercial invoice finalized", "done", { proposed_by_desk: true, decided_by_name: priya }),
        item("bl_draft_check", "Draft BL differs from the LC in 3 fields", "waiting_for_you", { approval_id: A.blCorrection, dueIn: 5 * HOUR, next: ["propose_approval", "Request BL corrections from Demo BlueWave Logistics"] }),
        item("bl_final", "Final BL from Demo BlueWave Logistics", "scheduled", { dueIn: 2 * DAY, scheduled_for: fromNow(26 * HOUR), next: ["wait", "Chase if not received by tomorrow 18:00"] }),
        item("lc_presentation", "Present documents to Harbour Trade Bank within 21 days of shipment", "open", { dueIn: 19 * DAY, next: ["start_job", "Run the LC presentation check"] }),
      ],
      spent: "0.21", turnsToday: 3, nextWakeIn: 26 * HOUR, ageDays: 12,
    },
    {
      desk: "documentation", subjectType: "shipment", subjectId: SHIPMENT_IDS["EXP-0419"], ref: "EXP-0419", label: "Avocados from Demo Nairobi Fresh Produce, 2 × 40' reefer",
      items: [
        item("coo_check", "Certificate of origin: carton count corrected", "done", { proposed_by_desk: true, decided_by_name: priya }),
        item("phyto_missing", "Phytosanitary certificate not received; loading Thursday", "waiting_for_you", { approval_id: A.phyto, dueIn: 30 * HOUR, next: ["propose_approval", "Chase Mombasa Agro Inspect"] }),
        item("docs_pack", "Send the document pack to the buyer's bank", "blocked", { dueIn: 4 * DAY, next: ["wait", "Waits for the phytosanitary certificate"] }),
      ],
      spent: "0.12", turnsToday: 1, nextWakeIn: 6 * HOUR, ageDays: 8,
    },
    {
      desk: "documentation", subjectType: "shipment", subjectId: SHIPMENT_IDS["EXP-0427"], ref: "EXP-0427", label: "Black pepper to Osaka Kitchen Trading, Kobe",
      items: [
        item("pl_finalize", "Packing list v2 ready to finalize", "waiting_for_you", { approval_id: A.finalizePl, dueIn: 30 * HOUR, next: ["propose_approval", "Finalize packing list v2"] }),
        item("invoice_hs", "Commercial invoice HS code checked", "in_progress", { next: ["start_job", "Document check is running"] }),
      ],
      spent: "0.07", turnsToday: 2, nextWakeIn: 2 * HOUR, ageDays: 4,
    },
    {
      desk: "logistics", subjectType: "shipment", subjectId: SHIPMENT_IDS["EXP-0422"], ref: "EXP-0422", label: "Cashew kernels to Gulf Line Agencies, Jebel Ali",
      items: [
        item("booking_confirmed", "Booking confirmed with Gulf Line Agencies", "done", { proposed_by_desk: false, decided_by_name: asha }),
        item("vgm_missing", "VGM not submitted; terminal cut-off in 20 h", "waiting_for_you", { approval_id: A.vgmWhatsapp, dueIn: 20 * HOUR, next: ["propose_approval", "Chase the VGM on WhatsApp"] }),
        item("si_due", "Shipping instructions due in 3 days", "waiting_for_you", { approval_id: A.siGulf, dueIn: 3 * DAY, next: ["propose_approval", "Submit the SI"] }),
      ],
      spent: "0.18", turnsToday: 4, nextWakeIn: 3 * HOUR, ageDays: 9,
    },
    {
      desk: "logistics", subjectType: "shipment", subjectId: SHIPMENT_IDS["EXP-0425"], ref: "EXP-0425", label: "Turmeric to Demo Lakeshore Gourmet, Savannah",
      items: [
        item("freight_quotes", "Three freight quotes in; choose one", "waiting_for_you", { approval_id: A.freightQuote, dueIn: 2 * DAY, next: ["propose_approval", "Book Demo BlueWave Logistics"] }),
        item("cargo_ready", "Cargo-ready date from the packer", "scheduled", { scheduled_for: fromNow(20 * HOUR), next: ["wait", "Ask the packer tomorrow morning"] }),
      ],
      spent: "0.09", turnsToday: 1, nextWakeIn: 20 * HOUR, ageDays: 5,
    },
    {
      desk: "logistics", subjectType: "shipment", subjectId: SHIPMENT_IDS["EXP-0431"], ref: "EXP-0431", label: "Cumin to Demo Paulista Importadora, Santos",
      items: [
        item("eta_slip", "ETA moved 3 days (vessel delayed in Colombo)", "waiting_for_you", { approval_id: A.etaPaulista, next: ["propose_approval", "Tell the buyer"] }),
        item("lc_expiry_check", "LC expiry still covers the new arrival", "done", { proposed_by_desk: true, decided_by_name: null }),
      ],
      spent: "0.05", turnsToday: 1, nextWakeIn: 12 * HOUR, ageDays: 15,
    },
    {
      desk: "logistics", subjectType: "purchase_order", subjectId: OTHER_SUBJECT_IDS["PO-26-0033"], ref: "PO-26-0033", label: "Black pepper from Ho Chi Minh Spice Co.",
      items: [item("cargo_ready_supplier", "No cargo-ready date 10 days before booking", "waiting_for_you", { approval_id: A.cargoReady, dueIn: 40 * HOUR, next: ["propose_approval", "Ask the supplier"] })],
      spent: "0.03", turnsToday: 0, nextWakeIn: 40 * HOUR, ageDays: 3,
    },
    {
      desk: "logistics", subjectType: "shipment", subjectId: SHIPMENT_IDS["EXP-0409"], ref: "EXP-0409", label: "Chemicals to Demo Chemie Handel, Hamburg",
      status: "paused", pausedBy: asha,
      items: [item("reefer_plug", "Reefer plug-in confirmation at the terminal", "open", { next: ["propose_approval", "Ask Hamburg Süd Agency Services"] })],
      spent: "0.50", turnsToday: 0, nextWakeIn: null, ageDays: 20,
    },
    {
      desk: "collections", subjectType: "invoice", subjectId: INVOICE_IDS["INV-26-0091"], ref: "INV-26-0091", label: "USD 48,200.00 from Demo Noor Foodstuff Trading, 5 days overdue",
      links: [link("shipment", SHIPMENT_IDS["EXP-0402"], "EXP-0402", "shipment")],
      items: [
        item("overdue_rung1", "Invoice 5 days overdue: first reminder", "waiting_for_you", { approval_id: A.paymentReminder, dueIn: 3 * DAY, next: ["propose_approval", "Send the first reminder"] }),
        item("overdue_rung2", "Second reminder if unpaid in 7 days", "scheduled", { scheduled_for: fromNow(7 * DAY), depends_on: [], next: ["wait", "Wait 7 days"] }),
      ],
      spent: "0.04", turnsToday: 1, nextWakeIn: 7 * DAY, ageDays: 5,
    },
    {
      desk: "collections", subjectType: "invoice", subjectId: INVOICE_IDS["INV-26-0084"], ref: "INV-26-0084", label: "USD 26,450.00 from Demo Paulista Importadora, 18 days overdue",
      items: [
        item("dispute_open", "Dispute open about short shipment: reminders on hold", "blocked", { next: ["ask_person", "Ask finance when the dispute is settled"] }),
      ],
      spent: "0.11", turnsToday: 0, nextWakeIn: 2 * DAY, ageDays: 18,
    },
    // --- #367 waiting on the bank: the payment arrived, its inward remittance message did not
    {
      desk: "collections", subjectType: "invoice", subjectId: BANK_CHASE_INVOICE_ID, ref: "INV-2026-0144", label: "USD 18,900.00 received against INV-2026-0144",
      items: [
        item("bank_advice_missing:00000000-0000-4000-8005-000000005004:1", `Inward remittance message (IRM) not received yet for USD 18,900.00 paid on ${paidOn(-1)} against INV-2026-0144`, "waiting_for_you", { approval_id: A.bankAdvice, dueIn: 3 * DAY, waiting_on: "bank", next: ["propose_approval", "Ask the bank for it"] }),
      ],
      spent: "0.02", turnsToday: 1, nextWakeIn: 3 * DAY, ageDays: 2,
    },
    // --- end #367
    {
      desk: "sales", subjectType: "requirement", subjectId: OTHER_SUBJECT_IDS["ENQ-26-0144"], ref: "ENQ-26-0144", label: "Enquiry from Demo Andes Foods, Callao: cumin and black pepper",
      items: [
        item("rfq_missing_info", "Quantity, port and Incoterm not stated", "open", { dueIn: 3 * DAY, next: ["propose_approval", "Would ask the buyer (shadow mode: nothing sent)"] }),
        item("quote_draft", "Draft the quotation", "blocked", { next: ["start_job", "Waits for the buyer's answer"] }),
      ],
      spent: "0.02", turnsToday: 1, nextWakeIn: 3 * DAY, ageDays: 1,
    },
  ];
}

export function caseFixtures(): DeskCase[] {
  return seeds().map((s) => {
    const id = fixtureId(0xdc, Number.parseInt(s.subjectId.slice(-4), 16));
    return {
      id,
      desk: s.desk,
      subject_type: s.subjectType,
      subject_id: s.subjectId,
      subject_ref: s.ref,
      subject_label: s.label,
      status: s.status ?? "active",
      open_items: s.items,
      links: s.links ?? [],
      next_wake_at: s.nextWakeIn === null || s.nextWakeIn === undefined ? null : fromNow(s.nextWakeIn),
      budget_usd_month: "0.50",
      spent_usd_month: s.spent ?? "0.00",
      turns_today: s.turnsToday ?? 0,
      last_turn_at: fromNow(-((s.turnsToday ?? 0) > 0 ? 40 : 600) * MIN),
      paused_at: s.status === "paused" ? fromNow(-2 * DAY) : null,
      paused_by_name: s.pausedBy ?? null,
      created_at: fromNow(-(s.ageDays ?? 3) * DAY),
      updated_at: fromNow(-40 * MIN),
      version: 3,
    };
  });
}

let turnSeq = 0;
export function turnFixtures(cases: readonly DeskCase[]): DeskTurn[] {
  turnSeq = 0;
  const out: DeskTurn[] = [];
  for (const c of cases) {
    const relevant = c.open_items.filter((i) => i.state !== "open");
    relevant.forEach((it, i) => {
      turnSeq += 1;
      const started = fromNow(-(i * 5 + 1) * HOUR - turnSeq * MIN);
      const kind: CandidateKind = it.next_action?.kind ?? (it.state === "done" ? "submit_command" : "wait");
      const result: TurnSelection["result"] = it.approval_id ? "proposed" : kind === "wait" ? "waited" : kind === "start_job" ? "started" : kind === "ask_person" ? "asked" : "submitted";
      const usedModel = c.open_items.length > 2 && i === 0;
      out.push({
        id: fixtureId(0xd7, turnSeq),
        case_id: c.id,
        desk: c.desk,
        subject_ref: c.subject_ref,
        trigger: i === 0 ? { kind: "event", label: it.title } : { kind: "timer", label: "Scheduled check" },
        status: "completed",
        mode: c.desk === "sales" ? "shadow" : "on",
        started_at: started,
        finished_at: new Date(Date.parse(started) + 3_400 + turnSeq * 97).toISOString(),
        items_count: c.open_items.length,
        selections: [{ candidate_id: `${c.id.slice(-6)}:${it.code}`, kind, label: it.next_action?.label ?? it.title, reason_code: it.state === "done" ? "deadline_first" : "next_due", defer_until: it.scheduled_for, result, approval_id: it.approval_id }],
        note: usedModel ? "Chose the item with the earliest cut-off; the others can wait a day." : null,
        used_model: usedModel,
        ai_run_id: usedModel ? fixtureId(0xe2, turnSeq) : null,
        cost_usd: usedModel ? "0.0061" : "0.0000",
      });
    });
  }
  // One stale turn: someone changed the shipment during the turn, so it re-planned.
  const c = cases[0];
  if (c) {
    turnSeq += 1;
    out.push({
      id: fixtureId(0xd7, turnSeq), case_id: c.id, desk: c.desk, subject_ref: c.subject_ref, trigger: { kind: "event", label: "Shipment changed by Priya Nair" }, status: "stale", mode: "on",
      started_at: fromNow(-9 * HOUR), finished_at: fromNow(-9 * HOUR + 2_000), items_count: c.open_items.length, selections: [], note: null, used_model: false, ai_run_id: null, cost_usd: "0.0000",
    });
  }
  return out;
}
