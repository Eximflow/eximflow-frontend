import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn();
vi.mock("@/lib/api/core/http", () => ({ request: (...a: unknown[]) => request(...a) }));

import { paymentsHttp } from "../http";

const row = {
  id: "b1",
  ref: "VB-1",
  kind: "service",
  supplier_id: "s1",
  supplier_bill_number: "SB-1",
  purchase_order_id: null,
  bill_date: "2026-12-05",
  due_date: null,
  currency: "USD",
  minor_units: 2,
  status: "approved",
  status_label: "Approved",
  status_reason: null,
  match_type: "none",
  match_status: "not_applicable",
  match_status_label: "n/a",
  matched_at: "2026-12-05T04:00:00Z",
  issues: [],
  subtotal_amount: "10.0000",
  freight_amount: "0.0000",
  other_charges_amount: "0.0000",
  tax_amount: "0.0000",
  total_amount: "10.0000",
  stated_total_amount: null,
  settled_amount: "0.0000",
  outstanding_amount: "10.0000",
  allocated_amount: "0.0000",
  unallocated_amount: "10.0000",
  approval_note: null,
  approved_at: null,
  approved_by: null,
  notes: null,
  archived_at: null,
  version: 1,
  created_at: "2026-12-10T04:00:00Z",
  updated_at: "2026-12-10T04:00:00Z",
};

describe("payments http vendor bills", () => {
  beforeEach(() => request.mockReset());

  it("a disputed-only filter matches nothing without asking the backend (an empty status list would match everything)", async () => {
    const page = await paymentsHttp.vendorBills({ status: ["disputed"] });
    expect(page.items).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });

  it("tags list rows with the cost category the list was filtered by", async () => {
    request.mockResolvedValue({ items: [row], next_cursor: null });
    const page = await paymentsHttp.vendorBills({ category: "bank" });
    expect(request.mock.calls[0][1].query).toMatchObject({ cost_category: "bank_charges", kind: "service" });
    expect(page.items[0].listed_category).toBe("bank");
    const all = await paymentsHttp.vendorBills({});
    expect(all.items[0].listed_category).toBeNull();
    expect(request.mock.calls[1][1].query.kind).toBeUndefined();
  });
});
