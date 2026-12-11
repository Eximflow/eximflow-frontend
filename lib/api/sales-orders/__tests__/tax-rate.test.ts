import { beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb, salesOrderDetail } from "@/lib/api/sales/mock/db";
import { salesOrdersApi } from "../mock";
import { amendBody, amendLinesFrom, taxRateText, validateAmend } from "../logic";

const so = (n: number) => salesOrderDetail(salesDb().salesOrders.get(sid("so", n)));

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
});

describe("tax rate on sales order lines", () => {
  it("amend_lines_from_carries_rate: every line's rate rides into the amend lines, blank stays null", () => {
    const order = so(2);
    const lines = amendLinesFrom(order);
    expect(lines).toHaveLength(order.lines.length);
    lines.forEach((l, i) => expect(l.tax_rate_pct).toBe(order.lines[i].tax_rate_pct ?? null));
    expect(lines.some((l) => l.tax_rate_pct === "18.0000")).toBe(true);
    const bare = { ...order, lines: order.lines.map((l) => ({ ...l, tax_rate_pct: undefined })) };
    expect(amendLinesFrom(bare).every((l) => l.tax_rate_pct === null)).toBe(true);
  });

  it("amend_body_detects_rate_change: a rate alone is a change; the same rate in another form is not; null to 0 is", () => {
    const order = so(2);
    const lines = amendLinesFrom(order);
    expect(amendBody(order, { header: {}, lines }, "r")).toBeNull();
    const same = lines.map((l) => (l.tax_rate_pct === "18.0000" ? { ...l, tax_rate_pct: "18" } : l));
    expect(amendBody(order, { header: {}, lines: same }, "r")).toBeNull();

    const changed = lines.map((l, i) => (i === 0 ? { ...l, tax_rate_pct: "12" } : l));
    const body = amendBody(order, { header: {}, lines: changed }, "Rate fixed");
    expect(body?.changes.lines).toHaveLength(lines.length);
    expect(body?.changes.lines?.[0].tax_rate_pct).toBe("12");
    // Unchanged lines keep theirs.
    lines.slice(1).forEach((l, i) => expect(body?.changes.lines?.[i + 1].tax_rate_pct).toBe(l.tax_rate_pct));

    const cleared = lines.map((l, i) => (i === 0 ? { ...l, tax_rate_pct: null } : l));
    expect(amendBody(order, { header: {}, lines: cleared }, "r")).not.toBeNull();
    // Not stated (null) to a stated zero is a change.
    const unstated = { ...order, lines: order.lines.map((l, i) => (i === 0 ? { ...l, tax_rate_pct: null } : l)) };
    const nullToZero = lines.map((l, i) => (i === 0 ? { ...l, tax_rate_pct: "0" } : l));
    expect(amendBody(unstated, { header: {}, lines: nullToZero }, "r")).not.toBeNull();
    expect(amendBody(unstated, { header: {}, lines: lines.map((l, i) => (i === 0 ? { ...l, tax_rate_pct: null } : l)) }, "r")).toBeNull();
  });

  it("the mock keeps rates through an amendment and stores a changed one", async () => {
    const order = so(2);
    const lines = amendLinesFrom(order).map((l, i) => (i === 0 ? { ...l, tax_rate_pct: "12" } : l));
    const body = amendBody(order, { header: {}, lines }, "Rate fixed")!;
    const saved = await salesOrdersApi.amend(order.id, body, order.version);
    expect(saved.lines[0].tax_rate_pct).toBe("12.0000");
    saved.lines.slice(1).forEach((l, i) => expect(l.tax_rate_pct ?? null).toBe(order.lines[i + 1].tax_rate_pct ?? null));
  });

  it("mock: an amend that leaves the rate out keeps the stored one, null clears it, an out-of-range rate is a 422", async () => {
    const order = so(2);
    const first = amendLinesFrom(order)[0];
    expect(first.tax_rate_pct).toBe("18.0000");
    const { tax_rate_pct: _omit, ...withoutRate } = first;
    void _omit;
    const rest = amendLinesFrom(order).slice(1);
    const kept = await salesOrdersApi.amend(order.id, { reason: "Qty", changes: { lines: [{ ...withoutRate, quantity: String(Number(first.quantity) + 1) } as never, ...rest] } }, order.version);
    expect(kept.lines[0].tax_rate_pct).toBe("18.0000");
    const o2 = so(2);
    const cleared = await salesOrdersApi.amend(o2.id, { reason: "Clear", changes: { lines: amendLinesFrom(o2).map((l, i) => (i === 0 ? { ...l, tax_rate_pct: null } : l)) } }, o2.version);
    expect(cleared.lines[0].tax_rate_pct).toBeNull();
    const o3 = so(2);
    await expect(salesOrdersApi.amend(o3.id, { reason: "Bad", changes: { lines: amendLinesFrom(o3).map((l, i) => (i === 0 ? { ...l, tax_rate_pct: "150" } : l)) } }, o3.version)).rejects.toMatchObject({ status: 422 });
  });

  it("validateAmend: a rate over 100 (or with 5 decimals) is refused on existing and new lines", () => {
    const order = so(2);
    const lines = amendLinesFrom(order);
    const bad = amendBody(order, { header: {}, lines: [{ ...lines[0], tax_rate_pct: "150" }, ...lines.slice(1), { ...lines[0], id: null, tax_rate_pct: "1.23456" }] }, "r");
    const errors = validateAmend(order, undefined, bad);
    expect(errors["lines.0.tax_rate_pct"]).toBeTruthy();
    expect(errors[`lines.${lines.length}.tax_rate_pct`]).toBeTruthy();
    const ok = amendBody(order, { header: {}, lines: [{ ...lines[0], tax_rate_pct: "12.5" }, ...lines.slice(1)] }, "r");
    expect(validateAmend(order, undefined, ok)["lines.0.tax_rate_pct"]).toBeUndefined();
  });

  it("shows blank as not stated and trims zeros", () => {
    expect(taxRateText("18.0000")).toBe("18%");
    expect(taxRateText("5.5000")).toBe("5.5%");
    expect(taxRateText("0.0000")).toBe("0%");
    expect(taxRateText(null)).toBeNull();
  });
});
