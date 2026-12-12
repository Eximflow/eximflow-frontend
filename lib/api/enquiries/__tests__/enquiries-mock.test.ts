import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { callOp } from "@/lib/api/core/ops";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb } from "@/lib/api/sales/mock/db";
import { enquiriesApi } from "../mock";

const R = (n: number) => sid("r", n);

async function fails(p: Promise<unknown>): Promise<ApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
}

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
});
afterEach(() => setApiMode(null));

describe("enquiries mock: reads", () => {
  it("lists newest first, filters by status, customer and text", async () => {
    const all = await enquiriesApi.list({});
    expect(all.items.length).toBe(16); // #150: +2 lead enquiries
    expect(all.items[0].received_at >= all.items[1].received_at).toBe(true);
    expect("lines" in all.items[0]).toBe(false);

    const open = await enquiriesApi.list({ status: ["new", "analysing"] });
    expect(open.items.every((r) => r.status === "new" || r.status === "analysing")).toBe(true);

    const kenya = await enquiriesApi.list({ q: "savanna" });
    expect(kenya.items.map((r) => r.ref)).toEqual(["RFQ-26-0234"]);

    const paged = await enquiriesApi.list({ limit: 5 });
    expect(paged.items).toHaveLength(5);
    const next = await enquiriesApi.list({ limit: 5, cursor: paged.next_cursor });
    expect(next.items[0].id).not.toBe(paged.items[0].id);
  });

  it("boards by stage without totals and by customer with 'No customer' last", async () => {
    const byStage = await enquiriesApi.board({ group_by: "stage" });
    expect(byStage.groups.map((g) => g.key)).toEqual(["new", "analysing", "quoted", "won", "lost", "cancelled"]);
    expect(byStage.groups.find((g) => g.key === "new")!.count).toBe(5); // #150: +2 lead enquiries
    expect(byStage.groups.every((g) => g.totals.length === 0)).toBe(true);

    const byCustomer = await enquiriesApi.board({ group_by: "customer" });
    expect(byCustomer.groups.at(-1)!.label).toBe("No customer");
  });

  it("returns the record with its quotation revisions", async () => {
    const r = await enquiriesApi.get(R(3));
    expect(r.customer_name).toBe("Demo Casa Verde Distribuidora Ltda");
    expect(r.quotations.map((q) => [q.revision, q.status])).toEqual([
      [1, "superseded"],
      [2, "sent"],
    ]);
    const missing = await fails(enquiriesApi.get("nope"));
    expect(missing.kind).toBe("not_found");
  });
});

describe("enquiries mock: writes", () => {
  it("creates with a new reference and checks the buyer and the delivery window", async () => {
    const created = await enquiriesApi.create({
      customer_id: sid("c", 6),
      source_channel: "email",
      trade_direction: "export",
      lines: [{ description: "Brass valves", product_id: sid("p", 2), quantity: "1000", unit: "pcs" }],
    });
    expect(created.ref).toMatch(/^RFQ-\d\d-0245$/);
    expect(created.status).toBe("new");
    expect(created.lines[0].quantity).toBe("1000");

    const badBuyer = await fails(enquiriesApi.create({ customer_id: "unknown", source_channel: "manual", trade_direction: "export" }));
    expect(badBuyer.status).toBe(422);
    expect(badBuyer.code).toBe("customer_not_found");

    const badWindow = await fails(enquiriesApi.create({ source_channel: "manual", trade_direction: "export", delivery_from: "2027-02-01", delivery_to: "2027-01-01" }));
    expect(badWindow.status).toBe(409);
  });

  it("updates with If-Match: 412 on a stale version, 409 once won", async () => {
    const r = await enquiriesApi.get(R(11));
    const saved = await enquiriesApi.update(R(11), { incoterm: "FOB", incoterm_place: "Nhava Sheva" }, r.version);
    expect(saved.version).toBe(r.version + 1);
    expect(saved.incoterm).toBe("FOB");

    const stale = await fails(enquiriesApi.update(R(11), { notes: "x" }, r.version));
    expect(stale.status).toBe(412);

    const won = await enquiriesApi.get(R(2));
    const locked = await fails(enquiriesApi.update(R(2), { notes: "x" }, won.version));
    expect(locked.message).toBe("This requirement can't be changed once it is won.");
  });

  it("needs If-Match on PATCH through callOp (428)", async () => {
    const err = await fails(callOp("update_requirement", { path: { requirement_id: R(11) }, body: { notes: "x" } }));
    expect(err.kind).toBe("precondition_required");
  });

  it("archives only unquoted enquiries without live dependents, and restores", async () => {
    const quoted = await enquiriesApi.get(R(1));
    expect((await fails(enquiriesApi.archive(R(1), quoted.version))).message).toMatch(/Mark it lost or cancel it/);

    const analysing = await enquiriesApi.get(R(5)); // has draft QT-26-0125
    const deps = await fails(enquiriesApi.archive(R(5), analysing.version));
    expect(deps.kind).toBe("has_dependents");
    expect(deps.dependents[0]).toMatchObject({ subject_type: "quotation", refs: ["QT-26-0125"] });

    const fresh = await enquiriesApi.get(R(11));
    await enquiriesApi.archive(R(11), fresh.version);
    expect((await enquiriesApi.list({})).items.some((r) => r.id === R(11))).toBe(false);
    const archived = await enquiriesApi.get(R(11));
    expect(archived.archived_at).toBeTruthy();
    expect((await fails(enquiriesApi.update(R(11), { notes: "x" }, archived.version))).kind).toBe("archived");

    const restored = await enquiriesApi.restore(R(11));
    expect(restored.archived_at).toBeNull();
    expect((await fails(enquiriesApi.restore(R(11)))).status).toBe(400);
  });

  it("moves through the status table; lost needs a reason and can be reopened", async () => {
    expect((await fails(enquiriesApi.transition(R(4), { to: "lost" }))).message).toBe("Give a reason.");
    expect((await fails(enquiriesApi.transition(R(2), { to: "lost", reason: "x" }))).message).toBe("A requirement can't move from Won to Lost.");
    const lost = await enquiriesApi.transition(R(4), { to: "lost", reason: "Price too high" });
    expect(lost.status).toBe("lost");
    expect((await enquiriesApi.transition(R(4), { to: "new" })).status).toBe("new");
  });
});

describe("enquiries mock: AI analysis and quoting", () => {
  it("serves the analysis, 404 before the first run, and refuses when AI is off", async () => {
    const a = await enquiriesApi.analysis(R(4));
    expect(a.status).toBe("needs_review");
    expect(a.gap_labels).toEqual(["Packing", "Delivery window"]);
    expect((await fails(enquiriesApi.analysis(R(11)))).kind).toBe("not_found");

    const ran = await enquiriesApi.analyse(R(11));
    expect(ran.runs).toBe(1);
    expect(ran.gaps).toContain("incoterm");
    expect((await enquiriesApi.get(R(11))).status).toBe("analysing");

    resetSalesMock({ aiEnabled: false });
    expect((await fails(enquiriesApi.analyse(R(4)))).kind).toBe("ai_disabled");
  });

  it("drafts a quotation from the enquiry with last prices and costs", async () => {
    const q = await enquiriesApi.draftQuotation(R(4));
    expect(q.status).toBe("draft");
    expect(q.requirement_id).toBe(R(4));
    expect(q.currency).toBe("USD");
    expect(q.incoterm).toBe("CIF");
    expect(q.lines.map((l) => l.description)).toEqual(["Turmeric powder, 25 kg bag, Curcumin 3% min", "Cumin seed, machine cleaned"]);
    expect(q.lines.every((l) => l.unit_price && l.unit_cost)).toBe(true);
    // CIF without freight and insurance yet: an incomplete draft.
    expect(q.pricing_status).toBe("incomplete");
    expect(q.pricing_missing).toEqual(["freight", "insurance"]);
    expect(salesDb().analyses.get(R(4))?.quotation_id).toBe(q.id);
  });

  it("explains why it can't draft yet", async () => {
    expect((await fails(enquiriesApi.draftQuotation(R(13)))).message).toBe("Link the requirement to a customer before drafting a quotation.");
    const noQty = await fails(enquiriesApi.draftQuotation(R(11)));
    expect(noQty.message).toBe("Add the quantity and unit to line 2 before drafting a quotation.");
    expect((await fails(enquiriesApi.draftQuotation(R(2)))).message).toMatch(/once it is won/);
  });

  it("logs follow-ups and lists them newest first", async () => {
    const before = await enquiriesApi.followUps(R(1));
    expect(before.items).toHaveLength(1);
    await enquiriesApi.logFollowUp({
      subject_type: "requirement",
      subject_id: R(1),
      kind: "call",
      direction: "outbound",
      create_task: false,
      summary: "Agreed to hold the price for a week.",
      occurred_at: new Date().toISOString(),
      next_step_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const after = await enquiriesApi.followUps(R(1));
    expect(after.items).toHaveLength(2);
    expect(after.items[0].kind_label).toBe("Call");
  });

  it("serves generic callOp in mock mode (board via list_requirements)", async () => {
    const res = await callOp("list_requirements", { query: { group_by: "stage" } });
    expect("groups" in res).toBe(true);
  });
});

describe("enquiries http adapter", () => {
  let release: () => void;
  beforeEach(() => {
    setApiMode("http");
    release = setTokenSource(async () => "test-token");
  });
  afterEach(() => {
    release();
    vi.unstubAllGlobals();
  });

  it("calls the real paths with If-Match and Idempotency-Key", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ id: "x" }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    await enquiriesApi.update("req-1", { notes: "n" }, 7);
    expect(calls[0].url).toMatch(/\/api\/v1\/orders\/requirements\/req-1$/);
    expect(calls[0].init.method).toBe("PATCH");
    expect(new Headers(calls[0].init.headers).get("If-Match")).toBe('W/"7"');

    await enquiriesApi.transition("req-1", { to: "lost", reason: "Price" }, 8);
    expect(calls[1].url).toMatch(/\/orders\/requirements\/req-1\/transitions$/);

    await enquiriesApi.draftQuotation("req-1", undefined, { idempotencyKey: "k-1" });
    expect(new Headers(calls[2].init.headers).get("Idempotency-Key")).toBe("k-1");

    await enquiriesApi.board({ group_by: "customer", status: ["new", "quoted"] });
    expect(calls[3].url).toMatch(/group_by=customer/);
    expect(calls[3].url).toMatch(/status=new&status=quoted/);

    await enquiriesApi.followUps("req-1");
    expect(calls[4].url).toMatch(/\/interactions\?subject_type=requirement&subject_id=req-1/);
  });
});
