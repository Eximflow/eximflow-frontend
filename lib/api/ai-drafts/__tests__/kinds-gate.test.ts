import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { callOp, defineMockOp, mockResponse, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me";
import { mockMe } from "@/lib/api/me/mock";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import { DRAFT_PERMISSIONS, useAiDraftKinds, useDraftKindAvailable } from "../form-drafts";
import { DRAFT_KIND_PERMISSION, resetDraftMock } from "../mock";

/** Backend #879: a role may draft a kind when it holds the permission that saves the kind's form. */
function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  return Wrapper;
}

let kindRequests = 0;
/** Count the requests for the list, and answer the way the backend does for `permissions`. */
function asRole(permissions: string[]) {
  defineMockOp("me", () => mockResponse({ ...mockMe(), permissions } as never));
  defineMockOp("list_ai_draft_kinds", () => {
    kindRequests += 1;
    return mockResponse(
      (Object.keys(DRAFT_KIND_PERMISSION) as (keyof typeof DRAFT_KIND_PERMISSION)[])
        .filter((k) => permissions.includes(DRAFT_KIND_PERMISSION[k]))
        .map((kind) => ({ kind, label: kind, fields: [] })),
    );
  });
}

beforeEach(() => {
  kindRequests = 0;
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  resetDraftMock();
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
});

const kindsFor = async (who: DemoSubject) => {
  setCurrentDemo(who);
  return (await callOp("list_ai_draft_kinds")).map((k) => k.kind);
};

describe("which kinds the mock lists (the backend's per-kind permission map)", () => {
  it("lists only the kinds the role may draft", async () => {
    expect(await kindsFor("demo_finance")).toEqual(["credit_note"]);
    const sales = await kindsFor("demo_sales");
    expect(sales).toContain("quotation");
    expect(sales).toContain("price_list");
    expect(sales).not.toContain("credit_note");
    expect(sales).not.toContain("registration");
    expect(sales).not.toContain("company_profile");
    expect(await kindsFor("demo_owner")).toEqual(expect.arrayContaining(["credit_note", "price_list", "registration", "company_profile", "quotation"]));
    // Admin keeps settings:manage but not finance:write.
    const admin = await kindsFor("demo_admin");
    expect(admin).toContain("registration");
    expect(admin).not.toContain("credit_note");
  });

  it("refuses a role with no drafting permission (403) and a kind outside the role (403 draft_kind_forbidden)", async () => {
    setCurrentDemo("demo_viewer");
    await expect(callOp("list_ai_draft_kinds")).rejects.toMatchObject({ status: 403 });
    setCurrentDemo("demo_sales");
    await expect(callOp("create_ai_draft", { body: { kind: "credit_note", source: { text: "x" } } })).rejects.toMatchObject({ status: 403, code: "draft_kind_forbidden", message: "Your role can't fill this form." });
    await expect(callOp("create_ai_draft", { body: { kind: "registration", source: { text: "x" } } })).rejects.toMatchObject({ status: 403, code: "draft_kind_forbidden" });
    await expect(callOp("create_ai_draft", { body: { kind: "company_profile", source: { text: "x" } } })).rejects.toMatchObject({ status: 403, code: "draft_kind_forbidden" });
    setCurrentDemo("demo_finance");
    await expect(callOp("create_ai_draft", { body: { kind: "quotation", source: { text: "x" } } })).rejects.toMatchObject({ status: 403, code: "draft_kind_forbidden" });
    expect((await callOp("create_ai_draft", { body: { kind: "credit_note", source: { text: "Credit note 1,240.50" } } })).kind).toBe("credit_note");
  });

  it("answers an outcome for a kind the role may not draft with 403 draft_kind_forbidden", async () => {
    setCurrentDemo("demo_owner");
    const d = await callOp("create_ai_draft", { body: { kind: "credit_note", source: { text: "Credit note 1,240.50" } } });
    setCurrentDemo("demo_sales");
    await expect(callOp("record_ai_draft_outcome", { path: { draft_id: d.draft_id }, body: { status: "discarded", kept: [], changed: [] } })).rejects.toMatchObject({ status: 403, code: "draft_kind_forbidden" });
  });

  it("marks an amount read from the source and never offers it pre-ticked", async () => {
    const d = await callOp("create_ai_draft", { body: { kind: "credit_note", source: { text: "Credit note 1,240.50" } } });
    const amount = d.fields.find((f) => f.path === "amount")!;
    expect(amount.from_source).toBe(true);
    expect(amount.confidence).toBeLessThan(0.9);
    expect(d.fields.find((f) => f.path === "reason")!.from_source).toBe(false);
  });
});

describe("useAiDraftKinds / useDraftKindAvailable (AC-K1..K3)", () => {
  it("AC-K1: finance:write without trade:write asks for the list and gets credit_note, not quotation", async () => {
    asRole(["finance:read", "finance:write"]);
    const { result } = renderHook(() => ({ credit: useDraftKindAvailable("credit_note"), quote: useDraftKindAvailable("quotation") }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.credit).toBe(true));
    expect(result.current.quote).toBe(false);
    expect(kindRequests).toBe(1);
  });

  it("AC-K2: master:write alone sees price_list and not credit_note", async () => {
    asRole(["master:read", "master:write"]);
    const { result } = renderHook(() => ({ price: useDraftKindAvailable("price_list"), credit: useDraftKindAvailable("credit_note"), product: useDraftKindAvailable("product") }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.price).toBe(true));
    expect(result.current.product).toBe(true);
    expect(result.current.credit).toBe(false);
  });

  it("AC-K3: none of the four permissions sends no kinds request and shows nothing", async () => {
    asRole(["master:read", "trade:read", "finance:read"]);
    const { result } = renderHook(() => ({ kinds: useAiDraftKinds(), credit: useDraftKindAvailable("credit_note"), price: useDraftKindAvailable("price_list") }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.kinds.fetchStatus).toBe("idle"));
    await new Promise((r) => setTimeout(r, 30));
    expect(kindRequests).toBe(0);
    expect(result.current.credit).toBe(false);
    expect(result.current.price).toBe(false);
  });

  it("AC-K5: settings:manage is what lists registration and company_profile", async () => {
    asRole(["trade:write", "master:write"]);
    const sales = renderHook(() => ({ reg: useDraftKindAvailable("registration"), profile: useDraftKindAvailable("company_profile"), quote: useDraftKindAvailable("quotation") }), { wrapper: wrapper() });
    await waitFor(() => expect(sales.result.current.quote).toBe(true));
    expect(sales.result.current.reg).toBe(false);
    expect(sales.result.current.profile).toBe(false);
    asRole(["settings:manage"]);
    const admin = renderHook(() => ({ reg: useDraftKindAvailable("registration"), profile: useDraftKindAvailable("company_profile"), quote: useDraftKindAvailable("quotation") }), { wrapper: wrapper() });
    await waitFor(() => expect(admin.result.current.reg).toBe(true));
    expect(admin.result.current.profile).toBe(true);
    expect(admin.result.current.quote).toBe(false);
  });

  it("asks only for the four drafting permissions", () => {
    expect([...DRAFT_PERMISSIONS].sort()).toEqual(["finance:write", "master:write", "settings:manage", "trade:write"]);
  });
});
