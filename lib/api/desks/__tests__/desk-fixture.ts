/** A `DeskSummaryRead` row for desk tests. */
export const summary = (o: Record<string, unknown> = {}) => ({
  key: "logistics", name: "Logistics desk", feature_key: "logistics_desk", available: true, mode: "on", mode_label: "On",
  open_cases: 3, paused_cases: 1, waiting_for_you: 2, scheduled: 4, in_progress: 1, done_7d: 9, cases_over_budget: 0, spent_usd_month: "1.50",
  last_turn_at: "2026-12-08T09:00:00Z", accuracy: null, jobs: ["booking_followup"], action_types: ["request_amendment"], ...o,
});
