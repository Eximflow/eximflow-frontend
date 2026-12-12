/**
 * Synthetic credits data for the platform console mock (OPS-03 / OPS-04): the top-up requests and credit accounts of
 * the three invented workspaces in `fixtures.ts`, and the rate card. Relative times, `.example` emails.
 */
import { DAY, HOUR, fromNow } from "@/lib/api/core/mock";
import { OPS_WORKSPACES } from "./fixtures";
import type { Meter, OpsCreditAccount, OpsCreditEntry, OpsCreditRates, OpsCreditRequest } from "./types";

const entryId = (n: number) => `0190f0d4-7c1a-7000-c000-${String(n).padStart(12, "0")}`;
const requestId = (n: number) => `0190f0d4-7c1a-7000-d000-${String(n).padStart(12, "0")}`;

function refOf(index: number) {
  const w = OPS_WORKSPACES[index]!;
  return { tenant_id: w.workspace_id, name: w.name, slug: w.slug, country: w.country };
}

export function creditRequestFixtures(): OpsCreditRequest[] {
  const base = { resolved_at: null, resolved_by_label: null, resolution_note: null, granted_amount: null, version: 1 };
  return [
    { ...base, id: requestId(1), workspace: refOf(0), reference: "CR-0193D4A1", status: "open", reason: "Importing last year's invoices this week", balance_at_request: "0", balance_now: "0", created_at: fromNow(-2 * HOUR), requested_by_email: "owner@demo-exports.example" },
    { ...base, id: requestId(2), workspace: refOf(1), reference: "CR-0193D4B7", status: "open", reason: "Month-end close needs the document reader", balance_at_request: "3.5", balance_now: "3.5", created_at: fromNow(-5 * HOUR), requested_by_email: "finance@nordhafen.example" },
    { ...base, id: requestId(3), workspace: refOf(0), reference: "CR-0193C001", status: "granted", reason: "Onboarding a second team", balance_at_request: "0", balance_now: "212.5", created_at: fromNow(-3 * DAY), requested_by_email: "owner@demo-exports.example", resolved_at: fromNow(-3 * DAY + HOUR), resolved_by_label: "operator", resolution_note: "Welcome aboard.", granted_amount: "1000", version: 2 },
    { ...base, id: requestId(4), workspace: refOf(1), reference: "CR-0193C002", status: "declined", reason: "Testing", balance_at_request: "0", balance_now: "0", created_at: fromNow(-6 * DAY), requested_by_email: "intern@nordhafen.example", resolved_at: fromNow(-6 * DAY + 2 * HOUR), resolved_by_label: "operator", resolution_note: "Please use the monthly credits first.", version: 2 },
  ];
}

const entry = (n: number, e: Partial<OpsCreditEntry> & Pick<OpsCreditEntry, "kind" | "amount" | "balance_after" | "created_at">): OpsCreditEntry => ({
  id: entryId(n),
  unfunded: "0",
  meter: null,
  quantity: null,
  feature: null,
  reason: null,
  actor_label: null,
  ...e,
});

export function creditAccountFixtures(): OpsCreditAccount[] {
  return [
    {
      workspace: refOf(0),
      state: "exhausted",
      balance: "0",
      cycle_started_at: fromNow(-12 * DAY),
      cycle_credited: "1500",
      used_this_cycle: "1500",
      entries: [
        entry(3, { kind: "usage", amount: "-42.5", balance_after: "0", created_at: fromNow(-2 * HOUR), meter: "document_pages_read", quantity: "85", unfunded: "0", actor_label: "system" }),
        entry(2, { kind: "usage", amount: "-120", balance_after: "42.5", created_at: fromNow(-1 * DAY), meter: "messages_analysed", quantity: "120", actor_label: "system" }),
        entry(1, { kind: "grant", amount: "1500", balance_after: "1500", created_at: fromNow(-12 * DAY), reason: "Monthly credits", actor_label: "system" }),
      ],
    },
    {
      workspace: refOf(1),
      state: "low",
      balance: "3.5",
      cycle_started_at: fromNow(-20 * DAY),
      cycle_credited: "1500",
      used_this_cycle: "1496.5",
      entries: [
        entry(12, { kind: "usage", amount: "-6", balance_after: "3.5", created_at: fromNow(-3 * HOUR), meter: "ai_drafts", quantity: "30", actor_label: "system" }),
        entry(11, { kind: "grant", amount: "1500", balance_after: "1500", created_at: fromNow(-20 * DAY), reason: "Monthly credits", actor_label: "system" }),
      ],
    },
    {
      workspace: refOf(2),
      state: "ok",
      balance: "480",
      cycle_started_at: fromNow(-5 * DAY),
      cycle_credited: "1500",
      used_this_cycle: "1020",
      entries: [entry(21, { kind: "grant", amount: "1500", balance_after: "1500", created_at: fromNow(-5 * DAY), reason: "Monthly credits", actor_label: "system" })],
    },
  ];
}

const METERS: readonly [Meter, string][] = [
  ["document_pages_read", "1"],
  ["messages_analysed", "0.1"],
  ["ai_drafts", "2"],
  ["autonomous_actions", "1"],
  ["assistant_questions", "0.5"],
  ["voice_minutes", "5"],
  ["ai_managed_records", "0.25"],
  ["external_agent_calls", "0.5"],
  ["tracked_containers", "3"],
];

/** The rate card: nine meters, effective from the start of the product, plus one superseded rate. */
export function creditRateFixtures(): OpsCreditRates {
  const effective = fromNow(-30 * DAY);
  const current = METERS.map(([meter, credits_per_unit]) => ({ meter, credits_per_unit, effective_from: effective, note: null }));
  return { current, history: [{ meter: "ai_drafts", credits_per_unit: "1.5", effective_from: fromNow(-90 * DAY), note: "Launch rate" }] };
}
