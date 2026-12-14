import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { MOCK_WORKSPACE, sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb } from "@/lib/api/sales/mock/db";
import { applyDraft, requestAiDraft } from "@/lib/api/sales/ai-drafts";
import { forgetQueuedContacts, quotationsApi } from "../mock";
import { MessageStillQueuedError } from "../http";
import { takeSalesOutboxItem } from "@/lib/api/sales/outbox";
import { ATTACHMENT_KEYS } from "@/lib/api/documents/__tests__/attachment-keys";
import { listGenerated } from "@/lib/api/documents/mock/state";

const Q = (n: number) => sid("q", n);

async function fails(p: Promise<unknown>): Promise<ApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
}

const version = async (id: string) => (await quotationsApi.get(id)).version;

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
});
afterEach(() => setApiMode(null));

describe("quotations mock: reads", () => {
  it("keeps superseded revisions out of lists unless asked for", async () => {
    const live = await quotationsApi.list({});
    expect(live.items.some((q) => q.status === "superseded")).toBe(false);
    expect(live.items).toHaveLength(12);
    const old = await quotationsApi.list({ status: ["superseded"] });
    expect(old.items.map((q) => q.ref)).toEqual(["QT-26-0121"]);
    expect("lines" in live.items[0]).toBe(false);
  });

  it("boards by stage with per-currency totals", async () => {
    const b = await quotationsApi.board({ group_by: "stage" });
    const sent = b.groups.find((g) => g.key === "sent")!;
    expect(sent.count).toBe(3);
    expect(sent.totals.map((t) => t.currency)).toEqual(["EUR", "USD"]);
    expect(b.groups.find((g) => g.key === "superseded")).toBeUndefined();
  });

  it("shows revisions, responses and the margin gate on the record", async () => {
    const r2 = await quotationsApi.get(Q(4));
    expect(r2.revisions.map((r) => [r.revision, r.status])).toEqual([
      [1, "superseded"],
      [2, "sent"],
    ]);
    expect((await quotationsApi.get(Q(3))).responses[0].outcome).toBe("countered");

    const below = await quotationsApi.get(Q(7));
    expect(below.margin_approval).toMatchObject({ status: "requested", below_floor: true, required: true, floor_pct: "12" });
    expect(Number(below.margin_pct)).toBeLessThan(12);
  });

  it("hides costs and margins from roles that can't see them", async () => {
    resetSalesMock({ costsVisible: false });
    const q = await quotationsApi.get(Q(1));
    expect(q.costs_visible).toBe(false);
    expect(q.margin_pct).toBeNull();
    expect(q.lines.every((l) => l.unit_cost === null && l.supplier_id === null)).toBe(true);
    expect(q.margin_approval?.floor_pct).toBeNull();
  });
});

describe("quotations mock: editing and sending", () => {
  it("creates a priced draft with the buyer's terms and a 30-day validity", async () => {
    const q = await quotationsApi.create({
      customer_id: sid("c", 4),
      currency: "USD",
      incoterm: "FOB",
      incoterm_place: "Nhava Sheva",
      trade_direction: "export",
      insurance_cover_pct: "110",
      lines: [{ product_id: sid("p", 4), description: "Turmeric", quantity: "1000", unit: "kg", unit_price: "2.60", unit_cost: "1.95", discount_pct: "0" }],
    });
    expect(q).toMatchObject({ status: "draft", revision: 1, payment_terms: "50% advance, 50% before shipment", pricing_status: "complete", total_amount: "2600.00", margin_pct: "25.00" });
    expect(q.ref).toMatch(/^QT-\d\d-0129$/);
    expect(q.valid_until! > new Date().toISOString().slice(0, 10)).toBe(true);
  });

  it("edits only drafts, with If-Match, and reprices", async () => {
    const v = await version(Q(5));
    const saved = await quotationsApi.update(Q(5), { freight_amount: "2000.00" }, v);
    expect(saved.freight_amount).toBe("2000.00");
    expect(saved.version).toBe(v + 1);
    expect((await fails(quotationsApi.update(Q(5), { notes: "x" }, v))).status).toBe(412);
    expect((await fails(quotationsApi.update(Q(1), { notes: "x" }, await version(Q(1))))).message).toBe("This quotation can't be changed once it is sent.");
    expect((await fails(quotationsApi.update(Q(5), { freight_amount: "-1" }, saved.version))).code).toBe("negative_amount");
  });

  it("refuses a first message to a never-contacted buyer contact until confirmed, leaving the quotation a draft", async () => {
    const v = await version(Q(5));
    const input = { channel: "email" as const, contact_ids: [sid("cc", 5)], subject: "Quotation" };
    const err = await fails(quotationsApi.send(Q(5), v, input));
    expect(err.status).toBe(409);
    expect(err.code).toBe("first_contact_unconfirmed");
    expect((await quotationsApi.get(Q(5))).status).toBe("draft");
    const sent = await quotationsApi.send(Q(5), v, { ...input, confirm_first_contact: true });
    expect(sent.quotation.status).toBe("sent");
  });

  it("a contact is known once a message to them was queued, and a first contact again after the undo (no reset)", async () => {
    const input = { channel: "email" as const, contact_ids: [sid("cc", 5)], subject: "Quotation" };
    const sent = await quotationsApi.send(Q(5), await version(Q(5)), { ...input, confirm_first_contact: true });
    // A second quotation to the same contact is not a first contact (it is refused for its own reasons).
    expect((await fails(quotationsApi.send(Q(7), await version(Q(7)), input))).code).not.toBe("first_contact_unconfirmed");
    forgetQueuedContacts(sent.message!.outbox_item_id!);
    expect((await fails(quotationsApi.send(Q(7), await version(Q(7)), input))).code).toBe("first_contact_unconfirmed");
  });

  it("sends a complete draft: status, document, enquiry quoted, message scheduled with undo", async () => {
    const res = await quotationsApi.send(Q(5), await version(Q(5)), { channel: "email", contact_ids: [sid("cc", 5)], subject: "Quotation", confirm_first_contact: true });
    expect(res.quotation.status).toBe("sent");
    expect(res.quotation.sent_at).toBeTruthy();
    expect(res.quotation.document?.document_type_code).toBe("QUOTATION");
    expect(res.message).toMatchObject({ status: "scheduled", channel: "email", subject_type: "quotation" });
    expect(Date.parse(res.message!.undo_until!)).toBeGreaterThan(Date.now());
    expect(res.message!.contacts[0].name).toBe("Nguyen Thi Lan");
    expect(salesDb().requirements.get(sid("r", 5)).status).toBe("quoted");
    // Undo of this message is answered by sales itself, once, whichever module registered the shared undo mock.
    expect(takeSalesOutboxItem(res.message!.outbox_item_id!)).toBe(true);
    expect(takeSalesOutboxItem(res.message!.outbox_item_id!)).toBe(false);
    expect(takeSalesOutboxItem("someone-elses-item")).toBe(false);
  });

  it("refuses to send incomplete pricing, a margin below the floor, or a past validity", async () => {
    const incomplete = await fails(quotationsApi.send(Q(11), await version(Q(11)), null));
    expect(incomplete.message).toBe("Finish the pricing before sending. Still missing: the price on line 2, insurance.");

    const margin = await fails(quotationsApi.send(Q(7), await version(Q(7)), null));
    expect(margin.code).toBe("below_margin_floor");

    const q13 = await quotationsApi.get(Q(13));
    const dated = await quotationsApi.update(Q(13), { valid_until: "2020-01-01" }, q13.version);
    expect((await fails(quotationsApi.send(Q(13), dated.version, null))).message).toBe("The validity date has already passed. Choose a later date.");
  });

  it("routes accept/supersede to their actions and needs a reason to reject", async () => {
    expect((await fails(quotationsApi.transition(Q(1), { to: "accepted" }))).message).toBe("Use Accept to do that.");
    expect((await fails(quotationsApi.transition(Q(1), { to: "superseded" }))).message).toBe("Use Revise to do that.");
    expect((await fails(quotationsApi.transition(Q(1), { to: "rejected" }))).message).toBe("Give a reason.");
    const rejected = await quotationsApi.reject(Q(1), { reason: "Buyer chose a local supplier" });
    expect(rejected).toMatchObject({ status: "rejected", decision_reason: "Buyer chose a local supplier" });
  });
});

describe("quotations mock: margin approval (QUO-07)", () => {
  it("lets the owner approve a requested margin, which then clears sending", async () => {
    const approved = await quotationsApi.decideMargin(Q(7), { decision: "approved", note: "Strategic account" });
    expect(approved.margin_approval).toMatchObject({ status: "approved", required: false, below_floor: true });
    const sent = await quotationsApi.send(Q(7), approved.version, null);
    expect(sent.quotation.status).toBe("sent");
  });

  it("refuses self-approval and decisions on margins above the floor", async () => {
    resetSalesMock({ role: "sales", me: MOCK_WORKSPACE.colleague });
    expect((await fails(quotationsApi.decideMargin(Q(7), { decision: "approved" }))).code).toBe("margin_self");
    resetSalesMock();
    expect((await fails(quotationsApi.decideMargin(Q(5), { decision: "requested" }))).code).toBe("margin_not_below_floor");
    expect((await fails(quotationsApi.decideMargin(Q(2), { decision: "requested" }))).code).toBe("margin_status");
    resetSalesMock({ role: "viewer" });
    expect((await fails(quotationsApi.decideMargin(Q(7), { decision: "approved" }))).kind).toBe("forbidden");
  });
});

describe("quotations mock: revisions, responses, archive", () => {
  it("revises into a new draft, keeps the old one read-only, and undoes on archive", async () => {
    const r3 = await quotationsApi.revise(Q(4), { reason: "Freight went up" });
    expect(r3).toMatchObject({ ref: "QT-26-0121", revision: 3, status: "draft", supersedes_id: Q(4), revision_reason: "Freight went up" });
    expect((await quotationsApi.get(Q(4))).status).toBe("superseded");
    const v = await quotationsApi.versions(Q(4));
    expect(v.versions.map((x) => [x.revision, x.status, x.requested])).toEqual([
      [1, "superseded", false],
      [2, "superseded", true],
      [3, "draft", false],
    ]);

    await quotationsApi.archive(r3.id, r3.version);
    expect((await quotationsApi.get(Q(4))).status).toBe("sent");
    const restored = await quotationsApi.restore(r3.id);
    expect(restored.archived_at).toBeNull();
    expect((await quotationsApi.get(Q(4))).status).toBe("superseded");

    expect((await fails(quotationsApi.revise(Q(5), null))).message).toBe("Only a sent, rejected or expired quotation can be revised.");
  });

  it("records a counter-offer and revises from it", async () => {
    const q = await quotationsApi.get(Q(1));
    const bad = await fails(quotationsApi.recordResponse(Q(1), { lines: [{ line_id: q.lines[0].id, decision: "counter" }] }));
    expect(bad.code).toBe("response_counter_needs");
    const resp = await quotationsApi.recordResponse(Q(1), {
      channel: "email",
      lines: [
        { line_id: q.lines[0].id, decision: "counter", counter_unit_price: "2.6500" },
        { line_id: q.lines[1].id, decision: "accepted" },
      ],
    });
    expect(resp.outcome).toBe("mixed");
    const r2 = await quotationsApi.revise(Q(1), { response_id: resp.id, reason: "Counter-offer" });
    expect(r2.lines[0].unit_price).toBe("2.6500");
    expect(r2.lines[0].price_source_ref).toBe("Buyer's counter-offer on QT-26-0118");
    expect(r2.lines[1].unit_price).toBe(q.lines[1].unit_price);
    expect((await fails(quotationsApi.recordResponse(Q(5), { lines: [] }))).code).toBe("response_needs_sent");
  });

  it("archives drafts only", async () => {
    expect((await fails(quotationsApi.archive(Q(2), await version(Q(2))))).code).toBe("not_a_draft");
    await quotationsApi.archive(Q(13), await version(Q(13)));
    expect((await quotationsApi.list({})).items.some((q) => q.id === Q(13))).toBe(false);
  });
});

describe("quotations mock: convert to sales order (QUO-09)", () => {
  it("creates the sales order with the PO, advance and PI, and wins the enquiry", async () => {
    const res = await quotationsApi.accept(Q(1), { customer_po_number: "RH-PO-5521", customer_po_date: "2026-12-01", payment_method: "mixed", advance_pct: "30", issue_pi: true }, await version(Q(1)));
    expect(res.quotation.status).toBe("accepted");
    const so = res.sales_order;
    expect(so).toMatchObject({ status: "pi_issued", quotation_id: Q(1), customer_po_number: "RH-PO-5521", advance_pct: "30", currency: "EUR" });
    expect(so.pi_number).toMatch(/^PI-\d\d-0079$/);
    expect(so.total_amount).toBe((await quotationsApi.get(Q(1))).total_amount);
    expect(so.lines.map((l) => l.quotation_line_id)).toEqual((await quotationsApi.get(Q(1))).lines.map((l) => l.id));
    expect(salesDb().requirements.get(sid("r", 1)).status).toBe("won");
  });

  it("refuses expired, unsent or unpriced conversions", async () => {
    expect((await fails(quotationsApi.accept(Q(9), null))).message).toBe("A quotation can't move from Expired to Accepted.");
    expect((await fails(quotationsApi.accept(Q(5), null))).message).toBe("A quotation can't move from Draft to Accepted.");
    expect((await fails(quotationsApi.accept(Q(12), { advance_pct: "10", advance_amount: "100", issue_pi: false }))).code).toBe("advance_both");
  });
});

describe("quotations mock: cost sheet (QUO-03)", () => {
  it("prefills before the first save and needs the sheet's If-Match", async () => {
    const blank = await quotationsApi.costSheet(Q(5));
    expect(blank).toMatchObject({ exists: false, version: 0, result: null });
    expect(blank.lines[0].unit_cost).toBe(salesDb().quotations.get(Q(5)).lines[0].unit_cost);
    const body = { apply_to_quotation: false, lines: blank.lines.map((l) => ({ quotation_line_id: l.quotation_line_id, unit_cost: l.unit_cost, packing_cost: "0" })), margin_pct: "20", elements: [{ code: "main_freight" as const, basis: "per_lot" as const, amount: "1850" }] };
    expect((await fails(quotationsApi.saveCostSheet(Q(5), body, 3))).status).toBe(412);
    const saved = await quotationsApi.saveCostSheet(Q(5), body, 0);
    expect(saved).toMatchObject({ exists: true, version: 1, margin_pct: "20" });
    expect(saved.result?.ladder.find((t) => t.incoterm === "DAP")?.selected).toBe(true);
  });

  it("applies the ladder to a draft: prices, costs and the freight charge", async () => {
    const blank = await quotationsApi.costSheet(Q(5));
    await quotationsApi.saveCostSheet(Q(5), { apply_to_quotation: true, margin_pct: "20", lines: blank.lines.map((l) => ({ quotation_line_id: l.quotation_line_id, unit_cost: "6.20", packing_cost: "0" })), elements: [{ code: "main_freight", basis: "per_lot", amount: "1850" }] }, 0);
    const q = await quotationsApi.get(Q(5));
    expect(q.lines[0].cost_source_ref).toBe("Cost sheet");
    expect(q.freight_amount).toBe("1850.00");
    // 20% of the DAP price is 21.56% of the goods value: freight is pass-through on the quotation.
    expect(q.margin_pct).toBe("21.56");
    expect((await fails(quotationsApi.saveCostSheet(Q(1), { apply_to_quotation: true, margin_pct: "10", lines: [] }, 2))).code).toBe("apply_needs_draft");
  });

  it("calculates a ladder statelessly and returns 422 on bad input", async () => {
    const r = await quotationsApi.calculate({ currency: "USD", margin_pct: "10", lines: [{ quantity: "100", unit: "pcs", unit_cost: "9", packing_cost: "0" }] });
    expect(r.ladder.find((t) => t.incoterm === "EXW")!.price_total).toBe("1000.00");
    expect((await fails(quotationsApi.calculate({ currency: "USD", lines: [{ quantity: "1", unit: "pcs", unit_cost: "0", packing_cost: "0" }] }))).code).toBe("margin_required");
  });
});

describe("Draft with AI (MOCK POST /ai/drafts)", () => {
  it("fills missing prices and insurance as ghost values, saving nothing", async () => {
    const before = await quotationsApi.get(Q(11));
    const draft = await requestAiDraft({ kind: "quotation", subject: { type: "quotation", id: Q(11) } });
    expect(draft.fields.map((f) => f.path)).toEqual(["lines.1.unit_price", "insurance_rate_pct"]);
    expect((await quotationsApi.get(Q(11))).version).toBe(before.version);

    const body = { lines: before.lines.map((l) => ({ ...l })), insurance_rate_pct: null };
    const merged = applyDraft(body, draft as never, ["lines.1.unit_price"]);
    expect(merged.lines[1].unit_price).toBe(draft.fields[0].value);
    expect(merged.insurance_rate_pct).toBeNull();
    expect(applyDraft(body, draft as never, "all").insurance_rate_pct).toBe("0.15");
  });

  it("is refused when AI is off", async () => {
    resetSalesMock({ aiEnabled: false });
    expect((await fails(requestAiDraft({ kind: "quotation", subject: { type: "quotation", id: Q(11) } }))).kind).toBe("ai_disabled");
  });
});

describe("quotations http adapter", () => {
  let release: () => void;
  beforeEach(() => {
    setApiMode("http");
    release = setTokenSource(async () => "t");
  });
  afterEach(() => {
    release();
    vi.unstubAllGlobals();
  });

  it("queues the issued attachment before transitioning with If-Match", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        const body = url.includes("/messages") ? { id: "m1", status: "scheduled" } : { id: "q1", version: 4, customer_id: "c1", document: { document_id: "d1", status: "issued" } };
        return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const res = await quotationsApi.send("q1", 4, { channel: "email", contact_ids: ["k1"] }, { idempotencyKey: "idem-1" });
    // The message first (so a refusal leaves the quotation alone), then the transition.
    expect(calls[0].url).toMatch(/\/orders\/quotations\/q1$/);
    expect(calls[1].url).toMatch(/\/api\/v1\/messages$/);
    expect(JSON.parse(String(calls[1].init.body))).toMatchObject({ party_id: "c1", subject_type: "quotation", subject_id: "q1", document_ids: ["d1"], contact_ids: ["k1"], confirm_first_contact: false });
    expect(new Headers(calls[1].init.headers).get("Idempotency-Key")).toBe("idem-1");
    expect(calls[2].url).toMatch(/\/orders\/quotations\/q1\/transitions$/);
    expect(new Headers(calls[2].init.headers).get("If-Match")).toBe('W/"4"');
    expect(JSON.parse(String(calls[2].init.body))).toEqual({ to: "sent" });
    expect(res.message).toMatchObject({ id: "m1" });
  });

  it("never queues a quotation without a successfully issued PDF", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith("/finalize")) return Response.json({ title: "Blocked", status: 409 }, { status: 409 });
      if (url.endsWith("/generate")) return Response.json({ document_id: "pdf", status: "proposed" });
      return Response.json({ id: "q1", version: 4, customer_id: "c1", document: null });
    }));
    const message = { channel: "email" as const, contact_ids: ["k1"] };
    await expect(quotationsApi.send("q1", 3, message)).rejects.toMatchObject({ status: 412 });
    expect(calls).toHaveLength(1);
    await expect(quotationsApi.send("q1", 4, message)).rejects.toMatchObject({ status: 409 });
    expect(calls.map((url) => url.split("/").pop())).toEqual(["q1", "q1", "generate", "finalize"]);
  });

  it("http: a refused message (409 first_contact_unconfirmed) never marks the quotation sent", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        return url.includes("/messages")
          ? new Response(JSON.stringify({ title: "Conflict", status: 409, detail: "First message", details: { code: "first_contact_unconfirmed" } }), { status: 409, headers: { "Content-Type": "application/problem+json" } })
          : new Response(JSON.stringify({ id: "q1", version: 4, customer_id: "c1", document: { document_id: "d1", status: "issued" } }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const err = await quotationsApi.send("q1", 4, { channel: "email", contact_ids: ["k1"] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("first_contact_unconfirmed");
    expect(calls.some((u) => u.includes("/transitions"))).toBe(false);
  });

  it("http: when the call-back fails the message is still queued: the key is kept and the error says so", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/messages")) return new Response(JSON.stringify({ id: "m1", outbox_item_id: "o1" }), { status: 200, headers: { "Content-Type": "application/json" } });
        if (url.includes("/transitions")) return new Response(JSON.stringify({ title: "Conflict", status: 409, detail: "Finish the pricing" }), { status: 409, headers: { "Content-Type": "application/problem+json" } });
        if (url.includes("/undo")) return new Response(JSON.stringify({ title: "Conflict", status: 409, detail: "Too late" }), { status: 409, headers: { "Content-Type": "application/problem+json" } });
        return new Response(JSON.stringify({ id: "q1", version: 4, customer_id: "c1", document: { document_id: "d1", status: "issued" } }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const calledBack = vi.fn();
    const err = await quotationsApi.send("q1", 4, { channel: "email", contact_ids: ["k1"] }, { idempotencyKey: "idem-1", onMessageCalledBack: calledBack }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MessageStillQueuedError);
    expect((err as MessageStillQueuedError).outboxItemId).toBe("o1");
    expect(calledBack).not.toHaveBeenCalled();
  });

  it("http: if the transition is refused after the message was queued, the message is called back", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.includes("/messages")) return new Response(JSON.stringify({ id: "m1", outbox_item_id: "o1" }), { status: 200, headers: { "Content-Type": "application/json" } });
        if (url.includes("/transitions")) return new Response(JSON.stringify({ title: "Conflict", status: 409, detail: "Finish the pricing" }), { status: 409, headers: { "Content-Type": "application/problem+json" } });
        if (url.includes("/undo")) return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
        return new Response(JSON.stringify({ id: "q1", version: 4, customer_id: "c1", document: { document_id: "d1", status: "issued" } }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const calledBack = vi.fn();
    await expect(quotationsApi.send("q1", 4, { channel: "email", contact_ids: ["k1"] }, { idempotencyKey: "idem-1", onMessageCalledBack: calledBack })).rejects.toBeInstanceOf(ApiError);
    expect(calls.some((u) => u.includes("/outbox/o1/undo"))).toBe(true);
    // The key is released, so a retry doesn't replay the stored 201 for the cancelled item.
    expect(calledBack).toHaveBeenCalledTimes(1);
  });

  it("uses the cost sheet's own version for If-Match", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    await quotationsApi.saveCostSheet("q1", { apply_to_quotation: false, lines: [] }, 0);
    expect(calls[0].init.method).toBe("PUT");
    expect(new Headers(calls[0].init.headers).get("If-Match")).toBe('W/"0"');
  });
});

describe("quotations mock: send-time out-of-date attachments (#551)", () => {
  it("flags an attached document that is issued, current and out of date in the documents mock", async () => {
    const stale = listGenerated({ out_of_date: true }, null, 200).items.find((g) => g.status === "issued")!;
    const fresh = listGenerated({ out_of_date: false }, null, 200).items.find((g) => g.status === "issued")!;
    const input = { channel: "email" as const, contact_ids: [sid("cc", 5)], subject: "Quotation", confirm_first_contact: true, document_ids: [stale.document_id, fresh.document_id] };
    const res = await quotationsApi.send(Q(5), await version(Q(5)), input);
    expect(res.message!.attachments.map((a) => [a.document_id, a.out_of_date])).toEqual([
      [stale.document_id, true],
      [fresh.document_id, false],
    ]);
    expect(Object.keys(res.message!.attachments[0]).sort()).toEqual(ATTACHMENT_KEYS);
  });

  it("the quotation's own document is not out of date unless the documents mock says so", async () => {
    const res = await quotationsApi.send(Q(5), await version(Q(5)), { channel: "email", contact_ids: [sid("cc", 5)], subject: "Quotation", confirm_first_contact: true });
    expect(res.message!.attachments.length).toBeGreaterThan(0);
    expect(res.message!.attachments.every((a) => a.out_of_date === false)).toBe(true);
  });
});
