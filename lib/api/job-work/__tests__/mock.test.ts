import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { isApiError } from "@/lib/api/core/errors";
import { paymentsApi } from "@/lib/api/payments";
import { setMockPermissions } from "@/lib/api/products/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { lotId, whId } from "@/lib/api/stock/fixtures";
import { jobWorkApi, searchJobWorkers } from "../api";
import { registerJobWorkMockOps, resetJobWorkMock } from "../mock";

const ids = { draft: "0000007a-0000-7000-8000-000000000001", partly: "0000007a-0000-7000-8000-000000000002", issued: "0000007a-0000-7000-8000-000000000003" };

beforeEach(() => {
  setCurrentDemo("demo_owner");
  setApiMode("mock");
  registerJobWorkMockOps();
});
afterEach(() => {
  setMockPermissions(null);
  setCurrentDemo(null);
  setApiMode(null);
  resetJobWorkMock();
});

const failure = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

describe("mock matches the API rules", () => {
  it("ac2: the seeded order shows the example balance: 5,000 sent, 3.8% loss against 3% allowed is a warn", async () => {
    const o = await jobWorkApi.get(ids.partly);
    expect(o.status).toBe("partly_received");
    expect(o.balance).toMatchObject({ sent: "5000", unit: "KGM", loss: "190", loss_pct: "3.8000", result: "warn", received_output: "4750" });
    expect(o.issues[0]).toMatchObject({ open_quantity: "0", scrap_quantity: "60", consumed_quantity: "4750" });
    expect(o.sales_order_ref).toBe("SO-26-0038");
    expect(o.bills.map((b) => b.supplier_bill_number)).toEqual(["KS-0462"]);
  });

  it("JOB-002: linked processing bills resolve in shipment costs, including the detail", async () => {
    const order = await jobWorkApi.get(ids.partly);
    const [linked] = order.bills;
    const { items } = await paymentsApi.vendorBills({ kind: "service" });
    expect(items.find((b) => b.id === linked.id)?.bill_no).toBe(linked.supplier_bill_number);
    expect(await paymentsApi.vendorBill(linked.id)).toMatchObject({ bill_no: linked.supplier_bill_number, vendor_id: order.job_worker_id });
    expect(items.some((b) => b.id === "vb_mock_1")).toBe(false);
  });

  it("ac1: creating an order and issuing from a lot works; more than the lot has free names the free quantity", async () => {
    const o = await jobWorkApi.create({ job_worker_id: (await jobWorkApi.get(ids.partly)).job_worker_id, process: "Cleaning", output_product_id: (await jobWorkApi.get(ids.partly)).output_product_id, output_quantity: "100", output_unit: "KGM", allowed_loss_pct: "2" });
    expect(o).toMatchObject({ status: "draft", version: 1 });
    expect(o.ref).toMatch(/^JW-26-\d{4}$/);
    const lot = lotId(2);
    const err = await failure(jobWorkApi.issue(o.id, { product_id: o.output_product_id, quantity: "9000", unit: "KGM", goods_class: "input", issued_on: "2020-01-01", lot_id: lot }, o.version));
    expect(isApiError(err) && err.code).toBe("lot_insufficient");
    expect(isApiError(err) && err.problem.details).toMatchObject({ lot: "BP550-2610", available: "6000", unit: "KGM" });
    const issued = await jobWorkApi.issue(o.id, { product_id: o.output_product_id, quantity: "4000", unit: "KGM", goods_class: "input", issued_on: "2020-01-01", lot_id: lot }, o.version);
    expect(issued.status).toBe("issued");
    expect(issued.version).toBe(2);
    expect(issued.issues[0].lot_ref).toBe("BP550-2610");
    const again = await failure(jobWorkApi.issue(o.id, { product_id: o.output_product_id, quantity: "2500", unit: "KGM", goods_class: "input", issued_on: "2020-01-01", lot_id: lot }, issued.version));
    expect(isApiError(again) && again.problem.details).toMatchObject({ available: "2000" });
  });

  it("ac2: receiving output and scrap creates the receipt, settles the issue and completes the order", async () => {
    const before = await jobWorkApi.get(ids.issued);
    const issue = before.issues[0];
    const done = await jobWorkApi.receive(
      ids.issued,
      {
        received_on: "2020-01-01",
        lines: [
          { kind: "output", product_id: before.output_product_id, quantity: "4800", unit: "MTR", consumptions: [{ issue_id: issue.id, quantity: "4800", unit: "MTR", loss_quantity: "50" }] },
          { kind: "scrap", product_id: issue.product_id, quantity: "50", unit: "MTR", consumptions: [{ issue_id: issue.id, quantity: "50", unit: "MTR", loss_quantity: "0" }] },
        ],
      },
      before.version,
    );
    expect(done.status).toBe("completed");
    expect(done.receipts).toHaveLength(1);
    expect(done.balance).toMatchObject({ loss: "50", open: "0", result: "ok" });
    expect(done.receipts[0].lines[0].lot_id).not.toBeNull();
  });

  it("refuses to settle more than is open on an issue", async () => {
    const o = await jobWorkApi.get(ids.issued);
    const err = await failure(jobWorkApi.receive(o.id, { received_on: "2020-01-01", lines: [{ kind: "output", product_id: o.output_product_id, quantity: "1", unit: "MTR", consumptions: [{ issue_id: o.issues[0].id, quantity: "5000", unit: "MTR" }] }] }, o.version));
    expect(isApiError(err) && err.code).toBe("issue_balance_exceeded");
    expect(isApiError(err) && err.problem.details).toMatchObject({ open: "4900", unit: "MTR" });
  });

  it("ac4: only a draft can be edited (409), a stale version is a 412, a missing one a 428", async () => {
    const draft = await jobWorkApi.get(ids.draft);
    const locked = await failure(jobWorkApi.update(ids.issued, { process: "x" }, 1));
    expect(isApiError(locked) && locked.code).toBe("not_editable");
    const stale = await failure(jobWorkApi.update(draft.id, { process: "x" }, 9));
    expect(isApiError(stale) && stale.status).toBe(412);
    const saved = await jobWorkApi.update(draft.id, { process: "Reactive dyeing, black" }, draft.version);
    expect(saved).toMatchObject({ process: "Reactive dyeing, black", version: draft.version + 1 });
  });

  it("ac4: transitions follow the machine; issuing needs material, cancelling needs a reason and no open material", async () => {
    const draft = await jobWorkApi.get(ids.draft);
    expect(draft.allowed_transitions).toEqual(["cancelled", "issued"]);
    const none = await failure(jobWorkApi.transition(draft.id, "issued", null, draft.version));
    expect(isApiError(none) && none.code).toBe("transition_not_allowed");
    const bad = await failure(jobWorkApi.transition(draft.id, "completed", null, draft.version));
    expect(isApiError(bad) && bad.problem.details).toMatchObject({ status: "draft", to: "completed" });
    const open = await jobWorkApi.get(ids.issued);
    const stillOut = await failure(jobWorkApi.transition(open.id, "cancelled", "Changed plan", open.version));
    expect(isApiError(stillOut) && stillOut.problem.details).toHaveProperty("open", "4900 MTR");
    const noReason = await failure(jobWorkApi.transition(draft.id, "cancelled", "  ", draft.version));
    expect(isApiError(noReason) && noReason.code).toBe("reason_required");
    const cancelled = await jobWorkApi.transition(draft.id, "cancelled", "Buyer cancelled", draft.version);
    expect(cancelled).toMatchObject({ status: "cancelled", status_reason: "Buyer cancelled", allowed_transitions: [] });
  });

  it("ac3: a service bill from the job worker links and unlinks; a goods bill and another supplier's bill are refused", async () => {
    const o = await jobWorkApi.get(ids.issued);
    const linked = await jobWorkApi.linkBill(o.id, "vb_mock_5", o.version);
    expect(linked.bills.map((b) => b.supplier_bill_number)).toEqual(["CW-2307"]);
    const goods = await failure(jobWorkApi.linkBill(o.id, "vb_mock_2", linked.version));
    expect(isApiError(goods) && goods.code).toBe("bill_not_service");
    const wrong = await failure(jobWorkApi.linkBill(o.id, "vb_mock_4", linked.version));
    expect(isApiError(wrong) && wrong.code).toBe("bill_supplier_mismatch");
    const gone = await jobWorkApi.unlinkBill(o.id, "vb_mock_5", linked.version);
    expect(gone.bills).toEqual([]);
  });

  it("filters by status and job worker; a role without costs sees no charge or bills", async () => {
    const page = await jobWorkApi.page({ status: "draft" });
    expect(page.items.map((o) => o.ref)).toEqual(["JW-26-0001"]);
    setMockPermissions(["trade:read"]);
    const o = await jobWorkApi.get(ids.partly);
    expect(o).toMatchObject({ costs_visible: false, charge_amount: null, bills: [] });
    const denied = await failure(jobWorkApi.issue(o.id, { product_id: o.output_product_id, quantity: "1", unit: "KGM", goods_class: "input", issued_on: "2020-01-01" }, o.version));
    expect(isApiError(denied) && denied.status).toBe(403);
  });

  it("ac2: a zero material used is a 422 on the consumption's quantity, loss may be zero", async () => {
    const before = await jobWorkApi.get(ids.issued);
    const issue = before.issues[0];
    const line = (quantity: string) => ({ kind: "output" as const, product_id: before.output_product_id, quantity: "10", unit: "MTR", consumptions: [{ issue_id: issue.id, quantity, unit: "MTR", loss_quantity: "0" }] });
    const err = await failure(jobWorkApi.receive(ids.issued, { received_on: "2020-01-01", lines: [line("0")] }, before.version));
    expect(isApiError(err) && err.status).toBe(422);
    expect(isApiError(err) && Object.keys(err.fieldErrors)).toEqual(["lines.0.consumptions.0.quantity"]);
    const ok = await jobWorkApi.receive(ids.issued, { received_on: "2020-01-01", lines: [line("10")] }, before.version);
    expect(ok.receipts.length).toBe(1);
  });

  it("ac2: location_required unless a location is given or the material left from a lot; output, stocked scrap and returned-from-lot make lots", async () => {
    const base = await jobWorkApi.get(ids.partly);
    const o = await jobWorkApi.create({ job_worker_id: base.job_worker_id, process: "Cleaning", output_product_id: base.output_product_id, output_quantity: "100", output_unit: "KGM", allowed_loss_pct: "5" });
    const loose = await jobWorkApi.issue(o.id, { product_id: o.output_product_id, quantity: "100", unit: "KGM", goods_class: "input", issued_on: "2020-01-01" }, o.version);
    const issue = loose.issues[0];
    const out = { kind: "output" as const, product_id: o.output_product_id, quantity: "40", unit: "KGM", consumptions: [{ issue_id: issue.id, quantity: "40", unit: "KGM", loss_quantity: "0" }] };
    const refused = await failure(jobWorkApi.receive(o.id, { received_on: "2020-01-01", lines: [out] }, loose.version));
    expect(isApiError(refused) && refused.code).toBe("location_required");
    const done = await jobWorkApi.receive(o.id, { received_on: "2020-01-01", location_id: whId(1), lines: [out, { ...out, kind: "scrap", quantity: "5", consumptions: [{ ...out.consumptions[0], quantity: "5" }] }, { ...out, kind: "returned_material", quantity: "10", consumptions: [{ ...out.consumptions[0], quantity: "10" }] }] }, loose.version);
    const [outLine, scrapLine, returnedLine] = done.receipts[0].lines;
    expect(outLine.lot_id).toBeTruthy();
    expect(scrapLine.lot_id).toBeTruthy();
    // Returned material only becomes stock again when it left from a lot; this issue was not from a lot.
    expect(returnedLine.lot_id).toBeNull();
    expect(done.receipts[0].location_id).toBe(whId(1));
    // A lot-sourced issue needs no location: the lot's own warehouse is used.
    const fromLot = await jobWorkApi.get(ids.issued);
    const viaLot = await jobWorkApi.receive(ids.issued, { received_on: "2020-01-01", lines: [{ ...out, product_id: fromLot.output_product_id, unit: "MTR", consumptions: [{ issue_id: fromLot.issues[0].id, quantity: "10", unit: "MTR", loss_quantity: "0" }] }] }, fromLot.version);
    expect(viaLot.receipts[0].location_id).toBeTruthy();
  });

  it("filters job workers by name for the list filter", async () => {
    const all = await searchJobWorkers("");
    expect(all.length).toBeGreaterThan(0);
    const some = await searchJobWorkers(all[0].label.slice(0, 4));
    expect(some.some((x) => x.value === all[0].value)).toBe(true);
  });
});
