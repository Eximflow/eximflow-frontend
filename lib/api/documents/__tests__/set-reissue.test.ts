import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { etagFor, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ATTACHMENT_KEYS } from "./attachment-keys";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, resetDocumentsMock, type DocumentSet } from "../index";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function stub(status: number, body: unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined });
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" } });
    }),
  );
  return calls;
}

const ITEM_KEYS = ["changed_fields", "copies", "doc_number", "document_id", "document_type_code", "final", "originals", "out_of_date", "page_count", "position"];
const SET_ID = () => ids.set("0415-buyer");

beforeEach(() => {
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("reissue the out-of-date documents of a set (DOC-10)", () => {
  it("ac2_reissue_call: POST /document-sets/{id}/reissue with the set's If-Match and an Idempotency-Key, and the body is passed through", async () => {
    setApiMode("http");
    const body = { document_set: { id: "set1", status: "draft", version: 6, items: [] }, reissued: [{ previous_document_id: "a1", document_id: "b2", generated_document_id: "d7" }], unchanged: [] };
    const calls = stub(200, body);
    const res = await documentsApi.reissueDocumentSet("set1", { ifMatch: etagFor(5), idempotencyKey: "key-9" });
    expect(`${calls[0].method} ${calls[0].url.pathname}`).toBe("POST /api/v1/document-sets/set1/reissue");
    expect(calls[0].headers["If-Match"]).toBe('W/"5"');
    expect(calls[0].headers["Idempotency-Key"]).toBe("key-9");
    expect(calls[0].body).toBeUndefined();
    expect(res).toEqual(body);
  });

  it("ac2_reissue_call: a refusal arrives as its code with the failing document's id", async () => {
    setApiMode("http");
    stub(422, { type: "about:blank", title: "Validation failed", status: 422, code: "reissue_not_supported", details: { document_id: "doc-7" } });
    const err = await documentsApi.reissueDocumentSet("set1", { ifMatch: etagFor(1) }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "reissue_not_supported", problem: { details: { document_id: "doc-7" } } });
  });

  it("ac5_http_and_mock_agree: mock mode serves the flags and the reissue in the contract's shape, and http passes the same body through", async () => {
    setApiMode("mock");
    const before = await documentsApi.documentSet(SET_ID());
    expect(before.items.map((i) => [i.document_type_code, i.out_of_date])).toEqual([["CI", true], ["PL", true], ["SI", false]]);
    expect(before.items[0].changed_fields ?? []).not.toEqual([]);
    expect(before.items[2].changed_fields).toEqual([]);
    expect(Object.keys(before.items[0]).sort()).toEqual(ITEM_KEYS);

    const res = await documentsApi.reissueDocumentSet(SET_ID(), { ifMatch: etagFor(before.version), idempotencyKey: "k1" });
    expect(Object.keys(res).sort()).toEqual(["document_set", "reissued", "unchanged"]);
    expect(Object.keys(res.reissued[0]).sort()).toEqual(["document_id", "generated_document_id", "previous_document_id"]);
    expect(res.reissued.map((r) => r.previous_document_id)).toEqual(before.items.slice(0, 2).map((i) => i.document_id));
    const after = res.document_set;
    expect(after.status).toBe("draft");
    expect(after.version).toBe(before.version + 1);
    // same positions, originals and copies; the two flagged items are swapped for new, not-yet-final versions; the third stays
    expect(after.items.map((i) => [i.position, i.document_type_code, i.originals, i.copies])).toEqual(before.items.map((i) => [i.position, i.document_type_code, i.originals, i.copies]));
    expect(after.items.map((i) => i.document_id)).toEqual([res.reissued[0].document_id, res.reissued[1].document_id, before.items[2].document_id]);
    expect(after.items.slice(0, 2).every((i) => !i.final && !i.out_of_date && i.changed_fields?.length === 0)).toBe(true);
    // `unchanged` is the backend's "redraft came out identical" list: the mock always makes a new version
    expect(res.unchanged).toEqual([]);
    for (const i of after.items) expect(Object.keys(i).sort()).toEqual(ITEM_KEYS);
    // the stored set is the one the call answered with
    expect(await documentsApi.documentSet(SET_ID())).toEqual(after);

    // http: the same body comes back unchanged
    setApiMode("http");
    stub(200, res);
    expect(await documentsApi.reissueDocumentSet(SET_ID(), { ifMatch: etagFor(after.version) })).toEqual(res);
  });

  it("ac5_http_and_mock_agree: the mock checks in the backend's order: 404, 412, 409 nothing_out_of_date, then the item", async () => {
    setApiMode("mock");
    const fails = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as { status: number; code?: string });
    expect((await fails(documentsApi.reissueDocumentSet("no-such-set", { ifMatch: etagFor(1) })))?.status).toBe(404);
    const set = await documentsApi.documentSet(SET_ID());
    expect((await fails(documentsApi.reissueDocumentSet(SET_ID(), { ifMatch: etagFor(set.version + 5) })))?.status).toBe(412);
    expect((await fails(documentsApi.reissueDocumentSet(SET_ID(), {})))?.status).toBe(428);
    const done = await documentsApi.reissueDocumentSet(SET_ID(), { ifMatch: etagFor(set.version) });
    // a stale version still wins over "nothing out of date"
    expect((await fails(documentsApi.reissueDocumentSet(SET_ID(), { ifMatch: etagFor(set.version) })))?.status).toBe(412);
    expect(await fails(documentsApi.reissueDocumentSet(SET_ID(), { ifMatch: etagFor(done.document_set.version) }))).toMatchObject({ status: 409, code: "nothing_out_of_date" });
  });

  it("ac5_http_and_mock_agree: one Idempotency-Key redrafts once", async () => {
    setApiMode("mock");
    const set = await documentsApi.documentSet(SET_ID());
    const a = await documentsApi.reissueDocumentSet(SET_ID(), { ifMatch: etagFor(set.version), idempotencyKey: "same" });
    const b = await documentsApi.reissueDocumentSet(SET_ID(), { ifMatch: etagFor(set.version), idempotencyKey: "same" });
    expect(b).toEqual(a);
    const list = await documentsApi.documentSets(null);
    expect((list.items as DocumentSet[]).find((s) => s.id === SET_ID())?.version).toBe(set.version + 1);
  });

  it("ac1_flags_follow_backend: an item is out of date only for an issued, current document that is out of date, and changed_fields is [] otherwise (BE #1045)", async () => {
    setApiMode("mock");
    const sets = (await documentsApi.documentSets(null)).items as DocumentSet[];
    const gens = (await documentsApi.generatedList({}, { limit: 200 })).items;
    let flagged = 0;
    for (const set of sets) {
      for (const it of set.items) {
        const g = gens.find((x) => x.document_id === it.document_id);
        const current = g ? (await documentsApi.get(it.document_id)).is_current : false;
        const due = !!g && g.status === "issued" && g.out_of_date && current;
        expect(it.out_of_date, `${set.name} / ${it.doc_number}`).toBe(due);
        expect(it.changed_fields ?? [], `${set.name} / ${it.doc_number}`).toEqual(due ? g!.changed_fields : []);
        if (due) flagged += 1;
      }
    }
    // the seeded stale documents sit in more than the one reissue demo set (0409-lc and 0402-lc badge them too)
    expect(flagged).toBeGreaterThan(2);
  });

  it("ac1_flags_follow_backend: create and update answer with the derived flags, like every read", async () => {
    setApiMode("mock");
    const set = await documentsApi.documentSet(SET_ID());
    const updated = await documentsApi.updateDocumentSet(SET_ID(), { note: "touched" }, { ifMatch: etagFor(set.version) });
    expect(updated.items.map((i) => i.out_of_date)).toEqual([true, true, false]);
    expect(updated.items[0].changed_fields ?? []).not.toEqual([]);
    const made = await documentsApi.createDocumentSet({ name: "Again", shipment_id: set.shipment_id, purpose: "buyer", items: [{ document_id: set.items[0].document_id, originals: 1 }] });
    expect(made.items[0]).toMatchObject({ out_of_date: true });
  });

  it("ac1_flags_follow_backend: after a reissue the old versions are superseded and the new drafts are not flagged, whatever their stale history", async () => {
    setApiMode("mock");
    const set = await documentsApi.documentSet(SET_ID());
    const old = set.items.slice(0, 2).map((i) => i.document_id);
    const { document_set: after } = await documentsApi.reissueDocumentSet(SET_ID(), { ifMatch: etagFor(set.version) });
    const gens = (await documentsApi.generatedList({}, { limit: 200 })).items;
    // the old versions are no longer current (the backend would read them as not out of date) and the set no longer names them
    for (const id of old) expect((await documentsApi.get(id)).is_current).toBe(false);
    expect(after.items.map((i) => i.document_id)).not.toEqual(expect.arrayContaining(old));
    expect(after.items.every((i) => !i.out_of_date && (i.changed_fields ?? []).length === 0)).toBe(true);
    expect(gens.filter((g) => after.items.some((i) => i.document_id === g.document_id)).every((g) => g.status !== "issued" || !g.out_of_date)).toBe(true);
  });
});

describe("send-time out of date for a document set (#551)", () => {
  it("a merged file carries the out-of-date items in the approval payload and flags the attachment", async () => {
    setApiMode("mock");
    const set = await documentsApi.documentSet(SET_ID());
    const merged = await documentsApi.mergeDocumentSet(SET_ID());
    expect(merged.merged_document_id).toBeTruthy();
    const out = await documentsApi.sendDocumentSet(SET_ID(), { recipient_party_id: set.recipient_party_id!, recipient_contact_ids: ["c1"] });
    const stale = set.items.filter((i) => i.out_of_date).map((i) => i.document_id);
    expect(stale.length).toBeGreaterThan(0);
    expect(Object.keys(out.attachments[0]).sort()).toEqual(ATTACHMENT_KEYS);
    expect(out.attachments[0]).toMatchObject({ document_id: merged.merged_document_id, out_of_date: true });
    expect([...((out as unknown as { approval: { payload: { out_of_date_document_ids: string[] } } }).approval.payload.out_of_date_document_ids)].sort()).toEqual([merged.merged_document_id!, ...stale].sort());
  });
});
