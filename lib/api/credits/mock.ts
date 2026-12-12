/**
 * Mock handlers for the credits operations (backend #710). The page and ledger need `settings:manage`; the status,
 * sending a request and reading one answer any member. One open request at a time (409 `credit_request_open`); a workspace that is not
 * metered refuses requests (409 `credits_not_enabled`).
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { act, mockUuid, onMockReset, pageOf, problem, invalidField, requirePermission } from "@/lib/api/setup/mock-kit";
import { ledgerFor, overviewFor, USED, MONTHLY_GRANT, type CreditsScenario } from "./fixtures";
import type { Schema } from "@/lib/api/core/typed";

export type { CreditsScenario };

let scenario: CreditsScenario = "ok";
let requests: Schema<"CreditRequestRead">[] = [];

/** Switch the demo workspace's credit state (tests, e2e helpers). */
export function setCreditsScenario(next: CreditsScenario): void {
  scenario = next;
}
export function resetCreditsMock(): void {
  scenario = "ok";
  requests = [];
}
onMockReset(resetCreditsMock);

const open = (): Schema<"CreditRequestSummary"> | null => {
  const r = requests.find((x) => x.status === "open");
  return r ? { id: r.id, reference: r.reference, status: r.status, created_at: r.created_at } : null;
};

let registered = false;
/** Register the handlers once; `force` puts them back after a test replaced one. */
export function registerCreditMockOps(force = false): void {
  if (registered && !force) return;
  registered = true;
  defineMockOp("get_credit_status", () =>
    act(() => {
      const o = overviewFor(scenario, open());
      return { state: o.state, balance: o.balance, cycle_started_at: o.cycle_started_at, cycle_credited: o.cycle_credited, open_request: o.open_request, pauses_at_zero: o.pauses_at_zero, paused_reason: o.paused_reason };
    }),
  );
  defineMockOp("get_credits", () =>
    act(() => {
      requirePermission("settings:manage");
      return overviewFor(scenario, open());
    }),
  );
  defineMockOp("list_credit_ledger", ({ query }) =>
    act(() => {
      requirePermission("settings:manage");
      const kind = query?.kind;
      const rows = ledgerFor(scenario).filter((e) => !kind || e.kind === kind);
      return pageOf(rows, query?.cursor, query?.limit ?? 50);
    }),
  );
  defineMockOp("request_credits", ({ body }) =>
    act(() => {
      // Member-level on the backend (any member of the workspace can ask; the app-wide banners rely on it).
      const reason = (body?.reason ?? "").trim();
      if (!reason) throw invalidField("reason", "Tell us what you need the credits for.");
      if (reason.length > 500) throw invalidField("reason", "Use at most 500 characters.");
      if (scenario === "not_metered") throw problem(409, "Credits aren't switched on for this workspace yet.", { code: "credits_not_enabled" });
      if (open()) throw problem(409, "You already have a request waiting for review.", { code: "credit_request_open" });
      const id = mockUuid();
      const request: Schema<"CreditRequestRead"> = {
        id,
        reference: `CR-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`,
        status: "open",
        reason,
        balance_at_request: (MONTHLY_GRANT - USED[scenario]).toFixed(4),
        created_at: new Date().toISOString(),
        resolved_at: null,
        granted_amount: null,
        resolution_note: null,
      };
      requests = [request, ...requests];
      return request;
    }),
  );
  // Member-level on the backend (a tenant read): any member can see their workspace's request.
  defineMockOp("get_credit_request", ({ path }) =>
    act(() => {
      const r = requests.find((x) => x.id === path!.request_id);
      if (!r) throw problem(404, "Credit request not found.", { code: "credit_request_not_found" });
      return r;
    }),
  );
}
