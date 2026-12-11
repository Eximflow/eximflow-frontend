import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACTION_TYPES, NEVER_AUTOMATIC, type ActionType } from "../catalogue";
import { cellLock, neverAutomaticList } from "../logic/matrix";
import { policyViolation } from "../logic/policy";

/**
 * Checked-in copy of the backend's NEVER_AUTOMATIC (eximflow-backend app/core/approval_constants.py, dev origin/dev at 2026-12-11).
 * The OpenAPI contract does not expose this set (only the ActionType enum), so it cannot be generated.
 * Keep in sync: any backend change to NEVER_AUTOMATIC needs a frontend ticket that updates this list and
 * catalogue.ts together; the contract-sync PR checks it (see the ticket's Decisions).
 */
const BACKEND_NEVER_AUTOMATIC = [
  "move_money",
  "change_bank_details",
  "government_filing",
  "accept_lc_amendment",
  "change_buyer_commitment",
  "delete_data",
  "confirm_memory",
  "adopt_rule",
  "submit_lc_application",
  "accept_lc_discrepancies",
  "submit_booking_request",
  "verify_agent_endpoint",
  "approve_report_schedule",
] as const satisfies readonly ActionType[];

describe("NEVER_AUTOMATIC", () => {
  it("equals the backend's NEVER_AUTOMATIC (approval_constants.py)", () => {
    expect([...NEVER_AUTOMATIC].sort()).toEqual([...BACKEND_NEVER_AUTOMATIC].sort());
    expect(new Set(BACKEND_NEVER_AUTOMATIC).size).toBe(BACKEND_NEVER_AUTOMATIC.length);
  });

  it("names only action types the generated contract has", () => {
    const schema = JSON.parse(readFileSync("contracts/openapi.json", "utf8"));
    const contractActions: string[] = schema.components.schemas.ActionType.enum;
    for (const action of BACKEND_NEVER_AUTOMATIC) {
      expect(contractActions).toContain(action);
      expect(ACTION_TYPES).toContain(action);
    }
    expect(new Set(neverAutomaticList()).size).toBe(neverAutomaticList().length);
  });

  it("locks submit_lc_application for every policy level", () => {
    expect(policyViolation("submit_lc_application", "bank", "act_then_tell")).toBe("never_automatic");
    expect(policyViolation("submit_lc_application", "bank", "ask_if_unsure")).toBe("never_automatic");
    expect(cellLock("submit_lc_application", "bank")).toBe("never_automatic");
    expect(neverAutomaticList()).toContain("submit_lc_application");
  });
});
