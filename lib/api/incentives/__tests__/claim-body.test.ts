import { describe, expect, it } from "vitest";
import { claimUpdateBody, type ClaimForm } from "../logic";

const claim = { status: "eligible", claimed_amount: "1234.50", declaration_data: { rodtep_claimed: true } } as const;
const form = (o: Partial<ClaimForm> = {}): ClaimForm => ({
  status: "eligible",
  claimed: "1234.50",
  received: "",
  scrip: "",
  deadline: null,
  declRef: "4821937",
  declDate: "2026-12-08",
  notes: "",
  facts: { rodtep_claimed: true },
  ...o,
});

describe("claimUpdateBody (#254)", () => {
  it("ac2_omits_unchanged_amount: a status or notes change sends no claimed_amount key", () => {
    const status = claimUpdateBody(claim, form({ status: "claimed" }));
    expect(status).toMatchObject({ status: "claimed", received_amount: null });
    expect("claimed_amount" in status).toBe(false);
    expect("claimed_amount" in claimUpdateBody(claim, form({ notes: "chased the broker" }))).toBe(false);
    // the same number written with other trailing zeros is not a change
    expect("claimed_amount" in claimUpdateBody(claim, form({ claimed: "1234.5" }))).toBe(false);
  });

  it("ac2_sends_changed_and_cleared: an edited amount is sent; clearing it sends null", () => {
    expect(claimUpdateBody(claim, form({ claimed: "1300.00" })).claimed_amount).toBe("1300.00");
    const cleared = claimUpdateBody(claim, form({ claimed: "" }));
    expect("claimed_amount" in cleared).toBe(true);
    expect(cleared.claimed_amount).toBeNull();
    // a claim with no amount: typing one is a change, leaving it empty is not
    expect(claimUpdateBody({ ...claim, claimed_amount: null }, form({ claimed: "50.00" })).claimed_amount).toBe("50.00");
    expect("claimed_amount" in claimUpdateBody({ ...claim, claimed_amount: null }, form({ claimed: "" }))).toBe(false);
  });

  it("sends the facts only when they changed", () => {
    expect("declaration_data" in claimUpdateBody(claim, form())).toBe(false);
    expect(claimUpdateBody(claim, form({ facts: { rodtep_claimed: false } })).declaration_data).toEqual({ rodtep_claimed: false });
  });
});
