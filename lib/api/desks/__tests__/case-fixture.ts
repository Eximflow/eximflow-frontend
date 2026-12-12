import type { components } from "@/lib/api/schema";

type Read = components["schemas"]["DeskCaseRead"];
type Item = components["schemas"]["DeskPlanItemRead"];

export const ID = "9b1e0000-0000-4000-8000-000000000001";
export const planItem = (o: Partial<Item>): Item => ({
  key: "si_due", title: "Shipping instructions due", deadline: null, depends_on: [], priority: 10, waiting_on: null, provenance: "deterministic", provenance_label: "Worked out from your records",
  state: "open", state_label: "Open", approval_id: null, task_id: null, scheduled_for: null, done_at: null, next_action: null, proposed_by_desk: false, decided_by_name: null, ...o,
});
export const caseRead = (o: Partial<Read> = {}): Read => ({
  id: ID, desk: "logistics", desk_name: "Logistics desk", subject_type: "shipment", subject_id: "5c0a0000-0000-4000-8000-000000000001", subject_ref: "EXP-0418", subject_label: null,
  status: "active", status_label: "Active", ai_enabled: true,
  open_items: [planItem({ state: "waiting_for_you", approval_id: "c2d8", next_action: { candidate_id: "si_due:propose_approval:3fa1b2c4d5e6", kind: "propose_approval", label: "Send the SI" } })],
  done_items: [planItem({ key: "booking", title: "Booking confirmed", state: "done", done_at: "2026-12-03T08:14:02Z", decided_by_name: "Priya Shah", proposed_by_desk: true })],
  links: [
    { subject_type: "sales_order", subject_id: "a41f0000-0000-4000-8000-000000000001", role: "linked", ref: "SO-0012", label: "PI-2026-044" },
    { subject_type: "letter_of_credit", subject_id: "e9c30000-0000-4000-8000-000000000001", role: "linked", ref: null, label: null },
  ],
  next_wake_at: null, last_turn_id: null, last_turn_at: null, last_turn_status: null, last_turn_status_label: null, turn_count: 31, turns_today: 4, turns_per_day: 12,
  budget_usd_month: "5.00", spent_usd_month: "1.20", paused_at: null, paused_by: null, paused_by_name: null, pause_reason: null, closed_at: null,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-03T00:00:00Z", version: 7, ...o,
});

