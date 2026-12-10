import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import type { Schema } from "@/lib/api/core/typed";
import { paymentsApi } from "../adapters";

// #79: shipment-cost (service) bills on the generated operations, against a stubbed backend (every request recorded).

type Req = { method: string; path: string; query: URLSearchParams; body: Record<string, unknown> | undefined; headers: Headers };
let requests: Req[] = [];
let respond: (r: Req) => Response | undefined = () => undefined;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

const line = (id: string, over: Partial<Schema<"VendorBillLineRead">> = {}): Schema<"VendorBillLineRead"> => ({
  id,
  line_no: 1,
  description: "Ocean freight",
  cost_category: "freight",
  purchase_order_line_id: null,
  product_id: null,
  quantity: "1.0000",
  unit: "C62",
  unit_price: "3400.0000",
  line_amount: "3400.0000",
  tax_amount: "0.0000",
  expected_amount: null,
  po_quantity: null,
  match_status: "not_applicable",
  match_status_label: "Not applicable",
  issues: [],
  allocations: [],
  ...over,
});
const alloc = (id: string, shipment_id: string, ref: string, amount: string): Schema<"VendorBillAllocationRead"> => ({
  id,
  amount,
  created_at: "2026-12-10T04:00:00Z",
  created_by: null,
  note: null,
  sales_order_id: null,
  shipment_id,
  shipment_ref: ref,
  subject_type: "shipment",
});

const detail = (over: Partial<Schema<"VendorBillDetail">> = {}): Schema<"VendorBillDetail"> =>
  ({
    id: "b1",
    ref: "VB/26/0001",
    kind: "service",
    supplier_id: "s1",
    supplier_name: "Seaways Forwarding",
    supplier_bill_number: "SW-26-1187",
    purchase_order_id: null,
    bill_date: "2026-12-05",
    due_date: null,
    currency: "USD",
    minor_units: 2,
    status: "draft",
    status_label: "Draft",
    status_reason: null,
    match_type: "none",
    match_status: "not_applicable",
    match_status_label: "Not applicable",
    matched_at: "2026-12-05T04:00:00Z",
    issues: [],
    subtotal_amount: "3680.0000",
    freight_amount: "0.0000",
    other_charges_amount: "0.0000",
    tax_amount: "50.4000",
    total_amount: "3730.4000",
    stated_total_amount: null,
    settled_amount: "0.0000",
    outstanding_amount: "3730.4000",
    allocated_amount: "3680.0000",
    unallocated_amount: "50.4000",
    approval_note: null,
    approved_at: null,
    approved_by: null,
    notes: null,
    archived_at: null,
    version: 3,
    created_at: "2026-12-10T04:00:00Z",
    updated_at: "2026-12-10T04:00:00Z",
    lines: [
      line("l1", { allocations: [alloc("a1", "ship-418", "EXP-0418", "1700.0000"), alloc("a2", "ship-419", "EXP-0419", "1700.0000")] }),
      line("l2", { line_no: 2, description: "Terminal handling", cost_category: "port", line_amount: "280.0000", unit_price: "280.0000", tax_amount: "50.4000", allocations: [alloc("a3", "ship-418", "EXP-0418", "280.0000")] }),
    ],
    ...over,
  }) as Schema<"VendorBillDetail">;

beforeEach(() => {
  requests = [];
  respond = () => undefined;
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const r: Req = { method: init.method ?? "GET", path: url.pathname.replace(/^.*\/api\/v1/, ""), query: url.searchParams, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) };
      requests.push(r);
      return respond(r) ?? json({ title: "Not found", status: 404 }, 404);
    }),
  );
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("ac2 create a forwarder bill with two lines and allocations to two shipments", () => {
  it("sends the service body with decimal strings and an Idempotency-Key", async () => {
    respond = (r) => (r.method === "POST" && r.path === "/vendor-bills" ? json(detail(), 201) : undefined);
    const bill = await paymentsApi.createVendorBill(
      {
        vendor_id: "s1",
        bill_no: "SW-26-1187",
        bill_date: "2026-12-05",
        currency: "USD",
        lines: [
          { category: "freight", description: "Ocean freight", amount: "3400.00", allocations: [{ shipment_id: "ship-418", amount: "1700.00" }, { shipment_id: "ship-419", amount: "1700.00" }] },
          { category: "bank", description: "Terminal handling", amount: "280.00", tax_amount: "50.40", allocations: [{ shipment_id: "ship-418", amount: "280.00" }] },
        ],
      },
      { idempotencyKey: "key-1" },
    );
    const post = requests.find((r) => r.method === "POST")!;
    expect(post.headers.get("idempotency-key")).toBe("key-1");
    expect(post.body).toEqual({
      kind: "service",
      supplier_id: "s1",
      supplier_bill_number: "SW-26-1187",
      bill_date: "2026-12-05",
      due_date: null,
      currency: "USD",
      notes: null,
      lines: [
        { cost_category: "freight", description: "Ocean freight", amount: "3400.00", tax_amount: "0", allocations: [{ shipment_id: "ship-418", amount: "1700.00" }, { shipment_id: "ship-419", amount: "1700.00" }] },
        { cost_category: "bank_charges", description: "Terminal handling", amount: "280.00", tax_amount: "50.40", allocations: [{ shipment_id: "ship-418", amount: "280.00" }] },
      ],
    });
    // The read maps to the screen's bill: allocated 3,680.00 and unallocated 50.40 (tax is never allocated).
    expect(bill).toMatchObject({ allocated_amount: "3680", unallocated_amount: "50.4", api_status: "draft" });
    expect(bill.lines[0].allocations?.map((a) => a.shipment_ref)).toEqual(["EXP-0418", "EXP-0419"]);
  });

  it("an allocation above its line is the backend's allocation_exceeds_line, with the line number", async () => {
    respond = () =>
      json(
        { title: "Unprocessable", status: 422, detail: "Line 2: the allocations add up to 300.00, more than the line's 280.00.", details: { code: "allocation_exceeds_line", line: 2, allocated: "300.00", line_amount: "280.00" } },
        422,
      );
    const err = await paymentsApi.createVendorBill({ vendor_id: "s1", bill_no: "X", bill_date: "2026-12-05", currency: "USD", lines: [{ category: "freight", description: "x", amount: "280.00", allocations: [{ shipment_id: "ship-418", amount: "300.00" }] }] }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 422, code: "allocation_exceeds_line", problem: { details: { line: 2 } } });
  });
});

describe("ac3 editing allocations", () => {
  it("replaces only the changed line's allocations with PUT and If-Match, then moves on with the new version", async () => {
    respond = (r) => {
      if (r.method === "GET" && r.path === "/vendor-bills/b1") return json(detail());
      if (r.method === "PUT" && r.path === "/vendor-bills/b1/lines/l1/allocations") return json(detail({ version: 4 }));
      if (r.method === "PUT" && r.path === "/vendor-bills/b1/lines/l2/allocations") return json(detail({ version: 5 }));
      return undefined;
    };
    const bill = await paymentsApi.updateVendorBill(
      "b1",
      {
        lines: [
          { id: "l1", category: "freight", description: "Ocean freight", amount: "3400", allocations: [{ shipment_id: "ship-418", amount: "1700" }, { shipment_id: "ship-419", amount: "1700" }] },
          { id: "l2", category: "port", description: "Terminal handling", amount: "280", tax_amount: "50.4", allocations: [{ shipment_id: "ship-419", amount: "280" }] },
        ],
      },
      3,
    );
    const puts = requests.filter((r) => r.method === "PUT");
    // l1 is unchanged (1,700.00 equals 1700): not sent.
    expect(puts.map((r) => r.path)).toEqual(["/vendor-bills/b1/lines/l2/allocations"]);
    expect(puts[0].headers.get("if-match")).toBe('W/"3"');
    expect(puts[0].body).toEqual({ allocations: [{ shipment_id: "ship-419", amount: "280" }] });
    expect(bill.version).toBe(5);
    expect(requests.some((r) => r.method === "PATCH")).toBe(false);
  });

  it("a 412 reaches the caller as the standard changed-by-someone-else error", async () => {
    respond = (r) => (r.method === "GET" ? json(detail()) : json({ title: "Precondition failed", status: 412, detail: "Changed." }, 412));
    const err = await paymentsApi.updateVendorBill("b1", { lines: [{ id: "l2", category: "port", description: "x", amount: "280", allocations: [] }] }, 3).catch((e: unknown) => e);
    expect(err).toMatchObject({ kind: "precondition_failed", status: 412 });
  });

  it("header edits go to PATCH update_vendor_bill with If-Match, only the fields that changed", async () => {
    respond = (r) => (r.method === "GET" ? json(detail()) : r.method === "PATCH" ? json(detail({ notes: "Checked", version: 4 })) : undefined);
    await paymentsApi.updateVendorBill("b1", { bill_no: "SW-26-1187", bill_date: "2026-12-05", notes: "Checked" }, 3);
    const patch = requests.find((r) => r.method === "PATCH")!;
    expect(patch.headers.get("if-match")).toBe('W/"3"');
    expect(patch.body).toEqual({ notes: "Checked" });
  });
});

describe("approve, cancel and archive", () => {
  it("transition_vendor_bill carries the target, the reason and If-Match", async () => {
    respond = (r) => (r.path === "/vendor-bills/b1/transitions" ? json(detail({ status: "approved", status_label: "Approved", version: 4 })) : undefined);
    const bill = await paymentsApi.transitionVendorBill("b1", { to: "cancelled", reason: "Billed twice" }, 3);
    const post = requests[0];
    expect(post.body).toEqual({ to: "cancelled", reason: "Billed twice" });
    expect(post.headers.get("if-match")).toBe('W/"3"');
    expect(bill.api_status).toBe("approved");
  });

  it("archiving deletes the draft with If-Match and answers the bill marked archived", async () => {
    respond = (r) => (r.method === "GET" ? json(detail()) : r.method === "DELETE" ? new Response(null, { status: 204 }) : undefined);
    const bill = await paymentsApi.archiveVendorBill("b1", 3);
    expect(requests.find((r) => r.method === "DELETE")!.headers.get("if-match")).toBe('W/"3"');
    expect(bill.archived_at).toBeTruthy();
  });
});

describe("ac1 the shipment-costs list", () => {
  it("asks for service bills with the shipment, category and status filters", async () => {
    respond = () => json({ items: [detail()], next_cursor: null });
    const page = await paymentsApi.vendorBills({ kind: "service", shipment_id: "ship-418", category: "bank", status: ["unpaid"] });
    expect(page.items[0].listed_shipment_id).toBe("ship-418");
    const q = requests[0].query;
    expect(q.get("kind")).toBe("service");
    expect(q.get("shipment_id")).toBe("ship-418");
    expect(q.get("cost_category")).toBe("bank_charges");
    expect(q.getAll("status")).toEqual(["draft", "approved"]);
  });
});
