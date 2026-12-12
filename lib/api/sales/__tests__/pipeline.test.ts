import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { setApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { sid } from "../fixtures/directory";
import { resetSalesMock, salesDb } from "../mock/db";
import { columnTone, pipelineApi, pipelineView } from "../pipeline";
import { latestRevision, nextStep, salesChain, SALES_ROUTES } from "../conversions";
import { invalidateForEvent, registerSalesStream, salesKeysFor } from "../stream";
import { keysForEvent, subscribeMockStream, type StreamEvent } from "@/lib/api/stream";
import { quotationsApi } from "@/lib/api/quotations/mock";
import { moveInBoard, patchEverywhere } from "../query";

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
});
afterEach(() => setApiMode(null));

describe("pipeline (SAL-01)", () => {
  it("counts and values open stages in the base currency", async () => {
    const p = await pipelineApi.get();
    expect(p.base_currency).toBe("USD");
    expect(p.groups.map((g) => [g.kind, g.count])).toEqual([
      ["requirement", 11], // #150: +2 lead enquiries
      ["quotation", 7],
      ["sales_order", 8],
    ]);
    const sent = p.groups[1].stages.find((s) => s.status === "sent")!;
    expect(sent.totals.map((t) => t.currency)).toEqual(["EUR", "USD"]);
    expect(Number(sent.value_base)).toBeGreaterThan(Number(sent.totals.find((t) => t.currency === "USD")!.amount));
    expect(p.groups[0].value_base).toBeNull();
    expect(p.fx.map((f) => f.currency)).toEqual(expect.arrayContaining(["EUR", "GBP", "JPY", "AUD"]));
  });

  it("includes closed stages on request and filters by buyer", async () => {
    const all = await pipelineApi.get({ include_closed: true });
    expect(all.groups[1].stages.map((s) => s.status)).toEqual(["draft", "sent", "accepted", "rejected", "expired"]);
    const one = await callOp("get_sales_pipeline", { query: { customer_id: sid("c", 2) } });
    expect(one.groups[2].count).toBe(1);
  });

  it("builds the board columns, conversion rates and the FX note", async () => {
    const v = pipelineView(await pipelineApi.get({ include_closed: true }));
    expect(v.columns.find((c) => c.kind === "quotation" && c.status === "accepted")?.closed).toBe(true);
    expect(v.conversion.enquiryToWon).toBe(0.75); // 3 won, 1 lost
    expect(v.conversion.quotationAccepted).toBe(0.6); // 3 accepted, 1 rejected, 1 expired
    expect(v.fxNote).toBeNull();
    salesDb().settings.baseCurrency = "INR";
    const inr = pipelineView(await pipelineApi.get());
    expect(inr.base).toBe("INR");
    expect(columnTone({ kind: "quotation", status: "draft" })).toBe("warn");
  });
});

describe("conversions along the chain", () => {
  it("lists the chain around a record with routes", () => {
    const so = salesDb().salesOrders.get(sid("so", 1));
    const q = salesDb().quotations.get(sid("q", 2));
    const r = salesDb().requirements.get(sid("r", 2));
    const chain = salesChain({ requirement: r, quotation: q, salesOrder: so, current: "sales_order" });
    expect(chain.map((c) => [c.kind, c.ref])).toEqual([
      ["requirement", "RFQ-26-0232"],
      ["quotation", "QT-26-0104"],
      ["sales_order", "SO-26-0042"],
      ["proforma", "PI-26-0071"],
      ["purchase_order", "PO-26-0311"],
    ]);
    expect(chain[2]).toMatchObject({ current: true, href: SALES_ROUTES.order(so.id) });
    expect(latestRevision([{ id: "a", revision: 1, status: "superseded", total_amount: null, created_at: "" }, { id: "b", revision: 2, status: "sent", total_amount: null, created_at: "" }])?.id).toBe("b");
  });

  it("names the next step for each record", () => {
    const q = (n: number) => salesDb().quotations.get(sid("q", n));
    expect(nextStep({ kind: "quotation", q: q(5) }).label).toBe("Approve & send");
    expect(nextStep({ kind: "quotation", q: q(11) }).label).toBe("Finish pricing");
    expect(nextStep({ kind: "quotation", q: q(1) }).kind).toBe("convert");
    expect(nextStep({ kind: "quotation", q: q(9) }).kind).toBe("revise");
    const so = (n: number) => salesDb().salesOrders.get(sid("so", n));
    expect(nextStep({ kind: "sales_order", so: so(5) }).label).toBe("Issue proforma");
    expect(nextStep({ kind: "sales_order", so: so(8) }).kind).toBe("create_purchase_orders");
    expect(nextStep({ kind: "sales_order", so: so(1) }).kind).toBe("create_shipment");
    expect(nextStep({ kind: "requirement", r: { status: "new", quotations: [] } }).label).toBe("Analyse with AI");
  });
});

describe("live updates and cache helpers", () => {
  it("maps sales events to query keys", async () => {
    expect(salesKeysFor("quotation", "q1")).toEqual([["orders"], ["quotations"], ["audit", "quotation", "q1"], ["interactions", "quotation", "q1"]]);
    expect(salesKeysFor("shipment")).toEqual([]);
    const qc = new QueryClient();
    qc.setQueryData(["orders", "get_quotation", { path: { quotation_id: "q1" } }], { id: "q1" });
    await invalidateForEvent(qc, { subject_type: "quotation", subject_id: "q1" });
    expect(qc.getQueryState(["orders", "get_quotation", { path: { quotation_id: "q1" } }])?.isInvalidated).toBe(true);
  });

  it("registers with the stream registry and announces mock writes", async () => {
    registerSalesStream();
    expect(keysForEvent({ id: "1", type: "quotation.updated", subject_type: "quotation", subject_id: "q1", payload: {} })).toEqual(
      expect.arrayContaining([["orders"], ["quotations"], ["audit", "quotation", "q1"]]),
    );
    const seen: StreamEvent[] = [];
    const stop = subscribeMockStream((e) => seen.push(e));
    const q = await quotationsApi.get(sid("q", 5));
    await quotationsApi.update(sid("q", 5), { notes: "x" }, q.version);
    await quotationsApi.accept(sid("q", 1), null);
    stop();
    expect(seen.map((e) => [e.type, e.subject_id])).toEqual([
      ["quotation.updated", sid("q", 5)],
      ["quotation.status_changed", sid("q", 1)],
      ["sales_order.created", expect.any(String)],
    ]);
  });

  it("moves a card between stage columns and patches cached rows", () => {
    const b = {
      group_by: "stage",
      groups: [
        { key: "draft", label: "Draft", count: 1, totals: [], items: [{ id: "a", status: "draft" }] },
        { key: "sent", label: "Sent", count: 0, totals: [], items: [] },
      ],
    };
    const moved = moveInBoard(b, "a", "sent");
    expect(moved.groups.map((g) => [g.key, g.count, g.items.map((i) => i.status)])).toEqual([
      ["draft", 0, []],
      ["sent", 1, ["sent"]],
    ]);
    const qc = new QueryClient();
    qc.setQueryData(["orders", "x", "infinite"], { pages: [{ items: [{ id: "a", status: "draft" }] }], pageParams: [null] });
    patchEverywhere<{ id: string; status: string }>(qc, ["orders"], "a", (r) => ({ ...r, status: "sent" }));
    expect((qc.getQueryData(["orders", "x", "infinite"]) as { pages: { items: { status: string }[] }[] }).pages[0].items[0].status).toBe("sent");
  });
});
