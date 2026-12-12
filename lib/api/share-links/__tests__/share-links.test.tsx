import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError, setApiMode } from "@/lib/api/core";
import { setRiskMockActor } from "@/lib/api/risk";
import { shipmentDocuments } from "@/lib/api/risk/mock/records";
import { SHIPMENTS } from "@/lib/api/risk/mock/world";
import { expiryFromPreset, linkStatus, newToken, progressPct, timeline, validateShareLink, visibleDocuments, latestMilestone } from "../logic";
import { DEMO_SHARE_TOKENS, resetShareLinksMock, shareLinksApi, usePublicShare, useRevokeShareLink, useShareLinks } from "../index";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected the call to fail");
}

const NOW = Date.parse("2026-12-02T10:00:00Z");
const DAY = 86_400_000;

describe("share-link rules", () => {
  const docs = [
    { id: "d1", shipment_id: "s1", status: "issued", commercial: false },
    { id: "d2", shipment_id: "s1", status: "draft", commercial: false },
    { id: "d3", shipment_id: "s1", status: "approved", commercial: true },
    { id: "d4", shipment_id: "s2", status: "issued", commercial: false },
  ];
  const base = { subject_type: "shipment" as const, shipment_id: "s1", recipient_name: "Buyer logistics", expires_at: new Date(NOW + 7 * DAY).toISOString() };

  it("expiry between an hour and 90 days; recipient; email", () => {
    expect(validateShareLink(base, docs, NOW)).toEqual([]);
    const codes = (o: object) => validateShareLink({ ...base, ...o }, docs, NOW).map((i) => i.code);
    expect(codes({ expires_at: new Date(NOW + 30 * 60_000).toISOString() })).toEqual(["expiry_too_soon"]);
    expect(codes({ expires_at: new Date(NOW + 120 * DAY).toISOString() })).toEqual(["expiry_too_far"]);
    expect(codes({ recipient_name: " ", recipient_email: "nope" })).toEqual(["recipient_required", "email_invalid"]);
  });

  it("document sets: at least one, from this shipment, final, commercial only when allowed", () => {
    const set = { ...base, subject_type: "document_set" as const };
    expect(validateShareLink({ ...set, document_ids: [] }, docs, NOW).map((i) => i.code)).toEqual(["documents_required"]);
    expect(validateShareLink({ ...set, document_ids: ["d4", "d2", "d3"] }, docs, NOW).map((i) => i.code)).toEqual(["document_not_in_shipment", "document_not_final", "commercial_not_allowed"]);
    expect(validateShareLink({ ...set, document_ids: ["d1", "d3"], show_commercial: true }, docs, NOW)).toEqual([]);
  });

  it("visible documents and status", () => {
    expect(visibleDocuments(docs.filter((d) => d.shipment_id === "s1"), { subject_type: "shipment", document_ids: [], show_commercial: false }).map((d) => d.id)).toEqual(["d1"]);
    expect(visibleDocuments(docs, { subject_type: "document_set", document_ids: ["d3"], show_commercial: true }).map((d) => d.id)).toEqual(["d3"]);
    expect(linkStatus({ revoked_at: null, expires_at: new Date(NOW + 1).toISOString() }, NOW)).toBe("active");
    expect(linkStatus({ revoked_at: null, expires_at: new Date(NOW - 1).toISOString() }, NOW)).toBe("expired");
    expect(linkStatus({ revoked_at: "x", expires_at: new Date(NOW + DAY).toISOString() }, NOW)).toBe("revoked");
    expect(expiryFromPreset(7, NOW)).toBe("2026-12-09T10:59:59.000Z");
    expect(newToken()).toMatch(/^[A-Za-z2-9]{32}$/);
  });

  it("timeline: done, current, upcoming, late", () => {
    const steps = timeline(
      [
        { code: "GATE_IN", planned_at: "2026-11-20T00:00:00Z", actual_at: "2026-11-20T05:00:00Z", location: null },
        { code: "SAILED", planned_at: "2026-11-22T00:00:00Z", actual_at: "2026-11-24T00:00:00Z", location: null },
        { code: "ARRIVED", planned_at: "2026-11-30T00:00:00Z", actual_at: null, location: null },
        { code: "DELIVERED", planned_at: "2026-12-10T00:00:00Z", actual_at: null, location: null },
      ],
      NOW,
    );
    expect(steps.map((s) => [s.state, s.late])).toEqual([["done", false], ["done", true], ["current", true], ["upcoming", false]]);
    expect(progressPct(steps)).toBe(50);
    expect(latestMilestone(steps)?.code).toBe("SAILED");
  });
});

describe("share-links mock", () => {
  beforeEach(() => {
    resetShareLinksMock();
    setRiskMockActor(null);
    setApiMode("mock");
  });
  afterEach(() => {
    setApiMode(null);
    setRiskMockActor(null);
  });

  it("the public view hides drafts and commercial documents, counts views, and never returns the token", async () => {
    const view = await shareLinksApi.publicView(DEMO_SHARE_TOKENS.shipment);
    expect(view.workspace.name).toBe("Demo Exports");
    expect(view.shipment.invoice_value).toBeNull();
    expect(view.documents.map((d) => d.type_label)).not.toContain("Commercial invoice");
    expect(view.shipment.milestones.map((m) => m.code)).not.toContain("PAYMENT_RECEIVED");
    const list = await shareLinksApi.list({ shipment_id: SHIPMENTS[0].id });
    expect(list.items[0].view_count).toBe(8);
    expect(list.items[0]).not.toHaveProperty("token");
    const priced = await shareLinksApi.publicView(DEMO_SHARE_TOKENS.commercial);
    expect(priced.shipment.invoice_value).toEqual({ amount: "18600.00", currency: "USD" });
    const set = await shareLinksApi.publicView(DEMO_SHARE_TOKENS.documentSet);
    expect(set.documents.map((d) => d.type_label).sort()).toEqual(["Certificate of analysis", "Packing list"]);
  });

  it("expired and revoked links answer 410 with a code; unknown tokens 404", async () => {
    expect((await fails(shareLinksApi.publicView(DEMO_SHARE_TOKENS.expired)))).toMatchObject({ status: 410, code: "share_expired" });
    expect((await fails(shareLinksApi.publicView(DEMO_SHARE_TOKENS.revoked)))).toMatchObject({ status: 410, code: "share_revoked" });
    expect((await fails(shareLinksApi.publicView("nope"))).kind).toBe("not_found");
  });

  it("creates a link (token once), revokes it, refuses twice; permissions", async () => {
    const s = SHIPMENTS[1];
    const coa = shipmentDocuments(s.id).find((d) => d.type_code === "certificate_of_analysis")!;
    const created = await shareLinksApi.create({ subject_type: "document_set", shipment_id: s.id, document_ids: [coa.id], recipient_name: "Demo Noor QA", expires_at: new Date(Date.now() + 3 * DAY).toISOString() }, { idempotencyKey: "s1" });
    expect(created.token).toHaveLength(32);
    expect(created.url).toContain(`/s/${created.token}`);
    expect(created.token_hint).toBe(created.token.slice(-4));
    const view = await shareLinksApi.publicView(created.token);
    expect(view.documents).toHaveLength(1);
    await shareLinksApi.revoke(created.id);
    expect((await fails(shareLinksApi.revoke(created.id))).code).toBe("already_revoked");
    expect((await fails(shareLinksApi.publicView(created.token))).code).toBe("share_revoked");
    setRiskMockActor("demo_viewer");
    expect((await fails(shareLinksApi.create({ subject_type: "shipment", shipment_id: s.id, recipient_name: "x", expires_at: new Date(Date.now() + DAY).toISOString() }))).kind).toBe("forbidden");
  });

  it("refuses drafts in a document set and unknown shipments", async () => {
    const s = SHIPMENTS[3];
    const draft = shipmentDocuments(s.id).find((d) => d.status === "draft")!;
    const err = await fails(shareLinksApi.create({ subject_type: "document_set", shipment_id: s.id, document_ids: [draft.id], recipient_name: "x", expires_at: new Date(Date.now() + DAY).toISOString() }));
    expect(err.fieldErrors["document_ids.0"]).toBe("Only final documents can be shared, not drafts.");
    expect((await fails(shareLinksApi.create({ subject_type: "shipment", shipment_id: "nope", recipient_name: "x", expires_at: new Date(Date.now() + DAY).toISOString() }))).kind).toBe("not_found");
  });

  it("downloads: short-lived URL; refused when downloads are off or the document isn't on the link", async () => {
    const view = await shareLinksApi.publicView(DEMO_SHARE_TOKENS.shipment);
    const dl = await shareLinksApi.publicDownload(DEMO_SHARE_TOKENS.shipment, view.documents[0].id);
    expect(new Date(dl.expires_at).getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000 + 1000);
    const invoice = shipmentDocuments(SHIPMENTS[0].id).find((d) => d.type_code === "commercial_invoice")!;
    expect((await fails(shareLinksApi.publicDownload(DEMO_SHARE_TOKENS.shipment, invoice.id))).kind).toBe("not_found");
  });

  it("hooks: public page reports why it's gone; revoke is optimistic", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => usePublicShare(DEMO_SHARE_TOKENS.expired), { wrapper });
    await waitFor(() => expect(result.current.gone).toBe("expired"));
    const links = renderHook(() => ({ list: useShareLinks({ shipment_id: SHIPMENTS[0].id }), revoke: useRevokeShareLink() }), { wrapper });
    await waitFor(() => expect(links.result.current.list.items).toHaveLength(1));
    await act(async () => {
      await links.result.current.revoke.mutateAsync(links.result.current.list.items[0].id);
    });
    await waitFor(() => expect(links.result.current.list.items[0].status).toBe("revoked"));
  });
});

describe("share-links http adapter", () => {
  beforeEach(() => setApiMode("http"));
  afterEach(() => {
    setApiMode(null);
    vi.unstubAllGlobals();
  });

  it("planned paths; public read by token", async () => {
    const calls: { url: URL; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), init });
      return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    await shareLinksApi.create({ subject_type: "shipment", shipment_id: "s1", recipient_name: "x", expires_at: "2026-12-09T00:00:00Z" }, { idempotencyKey: "k" });
    expect(calls[0].url.pathname).toBe("/api/v1/share-links");
    expect((calls[0].init.headers as Record<string, string>)["Idempotency-Key"]).toBe("k");
    await shareLinksApi.revoke("l1");
    expect(calls[1]).toMatchObject({ init: { method: "DELETE" } });
    await shareLinksApi.publicView("tok/en");
    expect(calls[2].url.pathname).toBe("/api/v1/public/shares/tok%2Fen");
  });
});
