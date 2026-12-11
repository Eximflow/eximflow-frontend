import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { etagFor, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, resetDocumentsMock } from "../index";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function stub(status = 200, body: unknown = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined });
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

const line = (c: Call) => `${c.method} ${c.url.pathname}`;

/** The fields `DocumentSetRead` / `CourierDispatchRead` / `OutboundMessageRead` carry in the contract. */
const SET_KEYS = ["approval_id", "archived_at", "created_at", "id", "items", "lc_id", "merged_at", "merged_document_id", "name", "note", "purpose", "recipient_name", "recipient_party_id", "shipment_id", "shipment_ref", "status", "updated_at", "version"];
const ITEM_KEYS = ["changed_fields", "copies", "doc_number", "document_id", "document_type_code", "final", "originals", "out_of_date", "page_count", "position"];
const DISPATCH_KEYS = ["archived_at", "awb", "contents", "courier", "courier_name", "created_at", "delivered_at", "document_set_id", "id", "note", "recipient_country", "recipient_name", "recipient_party_id", "sent_at", "shipment_id", "shipment_ref", "status", "tracking_url", "updated_at", "version"];
const OUTBOUND_KEYS = ["approval_id", "attachments", "body", "channel", "contacts", "created_at", "error", "id", "outbox_item_id", "party_id", "party_name", "send_at", "sent_at", "sent_by", "status", "status_label", "subject", "subject_id", "subject_type", "template_id", "thread_id", "undo_until", "whatsapp_template_name"];

beforeEach(() => {
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo(null);
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("document sets and courier dispatches on the real API", () => {
  it("ac1_operations_and_headers: sets list, open, create, edit, merge, send and archive", async () => {
    setApiMode("http");
    const reads = stub(200, { items: [], next_cursor: null });
    await documentsApi.documentSets("ship1");
    stub(200, {});
    const one = stub(200, {});
    await documentsApi.documentSet("set1");
    const created = stub(201, {});
    await documentsApi.createDocumentSet({ name: "LC set", shipment_id: "ship1", purpose: "bank_presentation", items: [{ document_id: "d1", originals: 3 }] }, { idempotencyKey: "key-1" });
    const edited = stub(200, {});
    await documentsApi.updateDocumentSet("set1", { items: [{ document_id: "d2" }, { document_id: "d1" }] }, { ifMatch: etagFor(4) });
    const merged = stub(200, {});
    await documentsApi.mergeDocumentSet("set1", { ifMatch: etagFor(5) });
    const sent = stub(202, {});
    await documentsApi.sendDocumentSet("set1", { recipient_party_id: "p1", recipient_contact_ids: ["c1"], channel: "email", note: "Originals follow" }, { idempotencyKey: "key-2" });
    const gone = stub(204);
    await documentsApi.archiveDocumentSet("set1", { ifMatch: etagFor(6) });

    expect(line(reads[0])).toBe("GET /api/v1/document-sets");
    expect(reads[0].url.searchParams.get("shipment_id")).toBe("ship1");
    expect(line(one[0])).toBe("GET /api/v1/document-sets/set1");
    expect(line(created[0])).toBe("POST /api/v1/document-sets");
    expect(created[0].headers["Idempotency-Key"]).toBe("key-1");
    expect(created[0].body).toMatchObject({ name: "LC set", purpose: "bank_presentation" });
    expect(line(edited[0])).toBe("PATCH /api/v1/document-sets/set1");
    expect(edited[0].headers["If-Match"]).toBe('W/"4"');
    expect((edited[0].body as { items: unknown[] }).items).toHaveLength(2);
    expect(line(merged[0])).toBe("POST /api/v1/document-sets/set1/merge");
    expect(merged[0].headers["If-Match"]).toBe('W/"5"');
    expect(line(sent[0])).toBe("POST /api/v1/document-sets/set1/send");
    expect(sent[0].headers["Idempotency-Key"]).toBe("key-2");
    expect(sent[0].body).toEqual({ recipient_party_id: "p1", recipient_contact_ids: ["c1"], channel: "email", note: "Originals follow" });
    expect(line(gone[0])).toBe("DELETE /api/v1/document-sets/set1");
    expect(gone[0].headers["If-Match"]).toBe('W/"6"');
  });

  it("ac1_operations_and_headers: dispatches list, open, create, update (status) and archive", async () => {
    setApiMode("http");
    const list = stub(200, { items: [], next_cursor: null });
    await documentsApi.dispatches("ship1");
    const one = stub(200, {});
    await documentsApi.dispatch("dp1");
    const created = stub(201, {});
    await documentsApi.createDispatch({ shipment_id: "ship1", courier: "dhl", awb: "4812037767", recipient_country: "PE", contents: [{ document_id: "d1", label: "Invoice", originals: 3, copies: 0 }] }, { idempotencyKey: "key-3" });
    const moved = stub(200, {});
    await documentsApi.updateDispatch("dp1", { status: "sent" }, { ifMatch: etagFor(1) });
    const gone = stub(204);
    await documentsApi.archiveDispatch("dp1", { ifMatch: etagFor(2) });

    expect(line(list[0])).toBe("GET /api/v1/courier-dispatches");
    expect(list[0].url.searchParams.get("shipment_id")).toBe("ship1");
    expect(line(one[0])).toBe("GET /api/v1/courier-dispatches/dp1");
    expect(line(created[0])).toBe("POST /api/v1/courier-dispatches");
    expect(created[0].headers["Idempotency-Key"]).toBe("key-3");
    expect(line(moved[0])).toBe("PATCH /api/v1/courier-dispatches/dp1");
    expect(moved[0].headers["If-Match"]).toBe('W/"1"');
    expect(moved[0].body).toEqual({ status: "sent" });
    expect(line(gone[0])).toBe("DELETE /api/v1/courier-dispatches/dp1");
    expect(gone[0].headers["If-Match"]).toBe('W/"2"');
  });

  it("ac5_mock_shapes: mock mode returns the contract's fields for sets, dispatches and the send result", async () => {
    setApiMode("mock");
    const sets = await documentsApi.documentSets(null);
    expect(sets.items.length).toBeGreaterThan(0);
    expect(Object.keys(sets.items[0]).sort()).toEqual(SET_KEYS);
    expect(Object.keys(sets.items[0].items[0]).sort()).toEqual(ITEM_KEYS);

    const set = await documentsApi.createDocumentSet({ name: "Originals to Savanna", shipment_id: ids.shipment("EXP-0421"), purpose: "buyer", recipient_party_id: ids.party("savanna"), items: [{ document_id: ids.document("0421-ci"), originals: 2 }] });
    expect(Object.keys(set).sort()).toEqual(SET_KEYS);
    const merged = await documentsApi.mergeDocumentSet(set.id, { ifMatch: etagFor(set.version) });
    expect(merged.status).toBe("merged");
    const result = await documentsApi.sendDocumentSet(set.id, { recipient_party_id: ids.party("savanna"), recipient_contact_ids: ["c1"] });
    expect(Object.keys(result)).toEqual(expect.arrayContaining(OUTBOUND_KEYS));
    expect(result.approval_id).toBeTruthy();
    expect(result.status_label).toBeTruthy();
    const portal = await documentsApi.sendDocumentSet(set.id, { recipient_party_id: ids.party("savanna"), recipient_contact_ids: ["c1"], channel: "portal" }).catch((e: { code?: string }) => e);
    expect((portal as { code?: string }).code).toBe("channel_unavailable");

    const dispatches = await documentsApi.dispatches(null);
    expect(dispatches.items.length).toBeGreaterThan(0);
    expect(Object.keys(dispatches.items[0]).sort()).toEqual(DISPATCH_KEYS);
    expect(Object.keys(dispatches.items[0].contents[0]).sort()).toEqual(["copies", "document_id", "label", "originals"]);
    const made = await documentsApi.createDispatch({ shipment_id: ids.shipment("EXP-0430"), courier: "other", awb: "ABC-1234", recipient_name: "Andes", recipient_country: "PE", contents: [{ document_id: null, label: "Covering letter", originals: 1, copies: 0 }] }).catch((e: { code?: string }) => e);
    expect((made as { code?: string }).code).toBe("courier_name_required");
  });
});
