import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setTenantId, setTokenSource } from "@/lib/auth/token";
import { createAiDraft } from "@/lib/api/ai-drafts";
import { requestAiDraft } from "@/lib/api/sales/ai-drafts";
import { emptyGridRow } from "@/lib/api/quotations/logic";
import { quotationCurrent } from "@/components/sales/quotations/draft-adapter";
import { editorStateFrom, type QRow } from "@/components/sales/quotations/quote-editor";
import { computeOutcome, createFormDraft, draftRequestBody, isFilled, lookupPath, skipFilled, toUiDraft, useDraftOutcome } from "../form-drafts";
import { mockDraftOutcomes, resetDraftMock } from "../mock";

const DRAFT_ID = "11111111-1111-4111-8111-111111111111";

function stubFetch(status = 200, body: unknown = {}) {
  const calls: { url: string; init: RequestInit; json: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init, json: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("http mode", () => {
  let release: () => void;
  beforeEach(() => {
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  });
  afterEach(() => {
    setApiMode(null);
    setTenantId(null);
    release();
    vi.unstubAllGlobals();
  });

  it("sends_filled_values_in_current", async () => {
    const calls = stubFetch(200, {});
    const state = editorStateFrom({
      id: "q1", customer_id: "c1", requirement_id: "r1", currency: "EUR", incoterm: "CIF", incoterm_place: null, payment_terms: null, valid_until: null, notes: null,
      freight_amount: null, insurance_amount: null, insurance_rate_pct: null, insurance_cover_pct: null, discount_pct: null, discount_amount: null, lines: [],
    } as never);
    const row = (over: Partial<QRow>) => ({ ...emptyGridRow(), id: "x", ...over }) as QRow;
    state.rows = [row({ description: "Guar gum powder", quantity: "18", unit: "MT" }), emptyGridRow() as QRow, row({ description: "Salt", quantity: "2", unit: "MT", unit_price: "5", price_source: "price_list", price_source_ref: "PL-1" })];
    const current = quotationCurrent({ customer_id: "c1", requirement_id: "r1" }, state, false);
    await createFormDraft("quotation", { kind: "text", text: "Please quote" }, current, { type: "quotation", id: "q1" });
    expect(calls[0].url).toMatch(/\/ai\/drafts$/);
    expect(new Headers(calls[0].init.headers).get("Idempotency-Key")).toBeNull();
    const body = calls[0].json as { kind: string; source: unknown; subject: unknown; current: { currency: string; customer_id: string; lines: Record<string, unknown>[] } };
    expect(body.kind).toBe("quotation");
    expect(body.source).toEqual({ text: "Please quote" });
    expect(body.subject).toEqual({ type: "quotation", id: "q1" });
    expect(body.current.currency).toBe("EUR");
    expect(body.current.customer_id).toBe("c1");
    expect(body.current.lines).toHaveLength(2);
    expect(body.current.lines[0]).toMatchObject({ quantity: "18", unit: "MT" });
    expect(body.current.lines[0]).not.toHaveProperty("price_source");
    expect(body.current.lines[1]).toMatchObject({ unit_price: "5", price_source: "price_list" });
  });

  it("an enquiry is a requirement subject with no source; undefined keys are dropped", () => {
    expect(draftRequestBody("quotation", { kind: "enquiry", requirementId: "r1" }, { a: undefined, b: "x" }, { type: "quotation", id: "q" })).toEqual({ kind: "quotation", subject: { type: "requirement", id: "r1" }, current: { b: "x" } });
    expect(draftRequestBody("party", { kind: "document", documentId: "d1" }, {})).toEqual({ kind: "party", source: { document_id: "d1" }, current: {} });
  });

  it("legacy_http_rejects_without_fetch", async () => {
    const calls = stubFetch();
    const a = await createAiDraft("quotation", {}).catch((e) => e);
    const b = await requestAiDraft({ kind: "quotation", subject: { type: "quotation", id: "q" } }).catch((e) => e);
    for (const e of [a, b]) {
      expect(e.status).toBe(501);
      expect(e.code).toBe("draft_kind_unavailable");
    }
    expect(calls).toHaveLength(0);
  });

  it("one_outcome_per_draft", async () => {
    const calls = stubFetch(204);
    const { result, unmount } = renderHook(() => useDraftOutcome());
    result.current.track(DRAFT_ID, { legal_name: "A" });
    result.current.track("22222222-2222-4222-8222-222222222222", { name: "B" });
    result.current.saved({ legal_name: "A", name: "B" });
    result.current.saved({ legal_name: "A" });
    result.current.discarded();
    unmount();
    await tick();
    await tick();
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.json && (c.json as { status: string }).status === "saved")).toBe(true);
    expect(calls[0].url).toContain(`/ai/drafts/${DRAFT_ID}/outcome`);
  });

  it("close and unmount post discarded for applied drafts; nothing applied discards at once; errors are swallowed", async () => {
    const calls = stubFetch(409, { title: "x", status: 409, details: { code: "draft_already_decided" } });
    const { result, unmount } = renderHook(() => useDraftOutcome());
    result.current.track(DRAFT_ID, {});
    result.current.track("22222222-2222-4222-8222-222222222222", { name: "B" });
    result.current.discarded();
    result.current.track("33333333-3333-4333-8333-333333333333", { name: "C" });
    unmount();
    await tick();
    await tick();
    expect(calls.map((c) => c.json)).toEqual([
      { status: "discarded", kept: [], changed: [] },
      { status: "discarded", kept: [], changed: [] },
      { status: "discarded", kept: [], changed: [] },
    ]);
  });
});

describe("helpers", () => {
  it("lookupPath and isFilled follow the backend's rules", () => {
    const v = { a: [{ b: "x" }], s: "  ", n: 0, f: false, l: [], o: {}, z: null };
    expect(lookupPath(v, "a.0.b")).toBe("x");
    expect(lookupPath(v, "a.1.b")).toBeUndefined();
    expect(["a.0.b", "n", "f"].every((p) => isFilled(v, p))).toBe(true);
    expect(["s", "l", "o", "z", "missing", "a.3"].some((p) => isFilled(v, p))).toBe(false);
  });

  it("apply_skips_paths_filled_meanwhile", () => {
    const fields = [{ path: "legal_name" }, { path: "country" }, { path: "lines.0.quantity" }];
    expect(skipFilled(fields, { legal_name: "Typed", country: "", lines: [{ quantity: "3" }] })).toEqual([{ path: "country" }]);
  });

  it("outcome_kept_changed_rules", () => {
    const applied = { legal_name: "Demo Harbor Imports Inc.", "lines.0.quantity": "18.400", website: "a.example", "tax_ids.0.value": "X" };
    const saved = { legal_name: "Demo Harbor Imports, Inc.", lines: [{ quantity: "18.4" }], website: " a.example " };
    expect(computeOutcome(applied, saved)).toEqual({ kept: ["lines.0.quantity", "website"], changed: ["legal_name", "tax_ids.0.value"] });
    expect(computeOutcome({ p: "1" }, { p: "2" }, () => true)).toEqual({ kept: ["p"], changed: [] });
  });

  it("maps evidence: only a document keeps its place in the file", () => {
    const ev = (kind: "document" | "text") => ({ kind, message_id: null, document_id: "d1", record_type: null, record_id: null, page: 2, bbox: null, quote: "q", source_label: "S", verified: true });
    const ui = toUiDraft({ draft_id: DRAFT_ID, kind: "party", fields: [{ path: "p", label: "P", value: "v", display: null, confidence: 0.9, reasoning: null, from_source: false, evidence: [ev("document"), ev("text")] }], missing: [{ path: "m", label: "M", reason: "not_stated" }], run: { id: "r", model: "m", prompt_version: "v" } });
    expect(ui.fields[0].evidence[0]).toMatchObject({ document_id: "d1", page: 2 });
    expect(ui.fields[0].evidence[1]).toEqual({ source_label: "S", quote: "q" });
    expect(ui.fields[0].display).toBeUndefined();
    expect(ui.missing[0].reason).toBe("not_stated");
  });
});

describe("mock mode", () => {
  beforeEach(() => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    resetDraftMock();
  });
  afterEach(() => {
    resetMockGates();
    setCurrentDemo(null);
    setApiMode(null);
  });
  const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as { status: number; code?: string });

  it("mock_ops_match_backend_rules", async () => {
    // The kinds (FE #259 sales_order and purchase_order, FE #260 product, company_profile and registration, FE #365 credit_note and price_list, FE #261 shipment_booking, packing_list, product_dg and party_document_requirements, FE #485 cost_sheet and counter_offer), the source rules and the filled-path rule.
    const kinds = await callOp("list_ai_draft_kinds");
    expect(kinds.map((k) => k.kind)).toEqual(["quotation", "party", "contact", "message", "sales_order", "purchase_order", "product", "company_profile", "registration", "credit_note", "price_list", "shipment_booking", "packing_list", "product_dg", "party_document_requirements", "cost_sheet", "counter_offer"]);
    expect(await err(createFormDraft("quotation", { kind: "text", text: "x" }, {}, null).then(() => callOp("create_ai_draft", { body: { kind: "quotation" } })))).toMatchObject({ status: 422, code: "draft_source_required" });
    expect(await err(callOp("create_ai_draft", { body: { kind: "quotation", subject: { type: "quotation", id: DRAFT_ID } } }))).toMatchObject({ status: 422, code: "draft_source_required" });
    expect(await err(callOp("create_ai_draft", { body: { kind: "party", source: { text: "a", document_id: "d" } } }))).toMatchObject({ status: 422 });
    expect(await err(callOp("create_ai_draft", { body: { kind: "party", source: { text: "a" }, subject: { type: "shipment", id: DRAFT_ID } } }))).toMatchObject({ status: 422, code: "draft_subject_unsupported" });
    const d = await createFormDraft("party", { kind: "text", text: "Demo Harbor" }, { country: "GB", legal_name: "  " });
    expect(d.fields.map((f) => f.path)).not.toContain("country");
    expect(d.fields.map((f) => f.path)).toContain("legal_name");
    expect(d.fields.every((f) => f.evidence.length >= 1 && typeof f.value === "string")).toBe(true);
    const q = await createFormDraft("quotation", { kind: "enquiry", requirementId: "req_1" }, { lines: [{ quantity: "5" }] });
    expect(q.fields.map((f) => f.path)).not.toContain("lines.0.quantity");
    expect(q.missing[0]).toMatchObject({ path: "lines.0.unit_price", reason: "no_list_price" });

    // Outcome: 404, 422, 204, then 409.
    const out = (id: string, body: object) => callOp("record_ai_draft_outcome", { path: { draft_id: id }, body: body as never });
    expect(await err(out(DRAFT_ID, { status: "discarded" }))).toMatchObject({ status: 404, code: "ai_draft_not_found" });
    expect(await err(out(d.draft_id, { status: "discarded", kept: ["legal_name"] }))).toMatchObject({ status: 422, code: "draft_outcome_invalid" });
    expect(await err(out(d.draft_id, { status: "saved", kept: ["legal_name"], changed: ["legal_name"] }))).toMatchObject({ status: 422, code: "draft_outcome_invalid" });
    expect(await err(out(d.draft_id, { status: "saved", kept: d.fields.map((f) => f.path), changed: ["extra"] }))).toMatchObject({ status: 422 });
    expect(await out(d.draft_id, { status: "saved", kept: ["legal_name"], changed: ["website"] })).toBeUndefined();
    expect(await err(out(d.draft_id, { status: "discarded" }))).toMatchObject({ status: 409, code: "draft_already_decided" });
    expect(mockDraftOutcomes()).toHaveLength(1);
  });

  it("refuses with the AI switch off (409) and without trade:write (403)", async () => {
    setMockWorkspaceAi(false);
    expect(await err(createFormDraft("contact", { kind: "text", text: "x" }, {}))).toMatchObject({ status: 409, code: "ai_feature_disabled" });
    setMockWorkspaceAi(true);
    setCurrentDemo("demo_viewer");
    expect(await err(callOp("list_ai_draft_kinds"))).toMatchObject({ status: 403 });
  });
});
