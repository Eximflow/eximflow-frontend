import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, mockDocumentsApi, resetDocumentsMock, type GeneratedDocument } from "../index";
import { changedFieldLabel, changedFieldLabels, outOfDateMap, OUT_OF_DATE_VISIBLE, type FieldWords } from "../logic/staleness";

/** English words as the catalogue gives them (inline form: lower case; the first word of a top-level label is capitalised). */
const FIELDS: Record<string, string> = { consignee_lines: "consignee", lines: "lines", quantity: "quantity", marks: "marks", buyer: "buyer", name: "name" };
const words: FieldWords = {
  field: (s) => FIELDS[s] ?? null,
  line: (n) => `Line ${n}`,
  lineField: (n, f) => `Line ${n} · ${f}`,
  locale: "en",
};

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
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => {
  resetDocumentsMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("staleness (#229)", () => {
  it("ac1_out_of_date_map: asks the API for out_of_date=true (with the shipment) and maps flagged rows by document id", async () => {
    const flagged = { id: "g1", document_id: "d1", out_of_date: true } as GeneratedDocument;
    const fresh = { id: "g2", document_id: "d2", out_of_date: false } as GeneratedDocument;
    setApiMode("http");
    const calls = stub(200, { items: [flagged], next_cursor: null });
    const page = await documentsApi.generatedList({ shipment_id: "s1", out_of_date: true }, { limit: 200 });
    expect(calls[0].url.pathname).toBe("/api/v1/generated-documents");
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ shipment_id: "s1", out_of_date: "true", limit: "200" });
    const map = outOfDateMap([...page.items, fresh]);
    expect([...map.keys()]).toEqual(["d1"]);
    expect(map.has("d2")).toBe(false);
    expect(outOfDateMap(undefined).size).toBe(0);
  });

  it("ac2_changed_field_labels: paths become words, never values", () => {
    expect(changedFieldLabels(["master.consignee_lines.0", "master.lines.1.quantity", "master.lines"], words)).toEqual(["Consignee", "Line 2 · quantity", "Lines"]);
    // address lines lose their index, a second line of the same address is the same words once
    expect(changedFieldLabels(["master.consignee_lines.0", "master.consignee_lines.1"], words)).toEqual(["Consignee"]);
    // a line itself, nested leaves, and a leaf the catalogue doesn't know (underscores become spaces)
    expect(changedFieldLabel("master.lines.0", words)).toBe("Line 1");
    expect(changedFieldLabel("master.buyer.name", words)).toBe("Buyer · name");
    expect(changedFieldLabel("master.lines.2.hs_code", words)).toBe("Line 3 · hs code");
    expect(changedFieldLabel("master.incoterm_place", words)).toBe("Incoterm place");
    // paths without the master prefix still read
    expect(changedFieldLabel("doc_date", words)).toBe("Doc date");
    expect(OUT_OF_DATE_VISIBLE).toBe(6);
  });

  it("ac7_http_and_mock_agree: the filter, the flags and the reissue answer the same shapes in both modes", async () => {
    // mock mode: the seeded flagged documents, filtered
    setApiMode("mock");
    const flagged = await mockDocumentsApi.generatedList({ out_of_date: true }, {});
    expect(flagged.items.length).toBeGreaterThan(0);
    expect(flagged.items.every((g) => g.out_of_date && g.status === "issued" && g.changed_fields.length > 0 && typeof g.staleness_checked_at === "string")).toBe(true);
    const none = await mockDocumentsApi.generatedList({ out_of_date: false }, {});
    expect(none.items.some((g) => g.out_of_date)).toBe(false);
    const target = flagged.items[0];
    const ship = target.shipment_id!;
    expect((await mockDocumentsApi.generatedList({ out_of_date: true, shipment_id: ship }, {})).items.every((g) => g.shipment_id === ship)).toBe(true);

    // mock reissue: If-Match is required and checked, then a proposed version in the same lineage
    await expect(mockDocumentsApi.reissue(target.id, {}, {})).rejects.toMatchObject({ status: 428 });
    await expect(mockDocumentsApi.reissue(target.id, {}, { ifMatch: 'W/"9"' })).rejects.toMatchObject({ status: 412 });
    const res = await mockDocumentsApi.reissue(target.id, { doc_date: "2026-12-10" }, { ifMatch: `W/"${target.version}"`, idempotencyKey: "k1" });
    expect(res.generated_document).toMatchObject({ status: "proposed", lineage_id: target.lineage_id, out_of_date: false, doc_date: "2026-12-10", version: 1 });
    expect(res.dropped_overrides).toEqual([]);
    const again = await mockDocumentsApi.reissue(target.id, { doc_date: "2026-12-10" }, { ifMatch: `W/"${target.version}"`, idempotencyKey: "k1" });
    expect(again.generated_document.id).toBe(res.generated_document.id);
    // the old version is no longer a candidate: reissuing it again is refused
    await expect(mockDocumentsApi.reissue(target.id, {}, { ifMatch: `W/"${target.version}"` })).rejects.toMatchObject({ status: 409, code: "document_superseded" });
    // a draft isn't reissued
    await expect(mockDocumentsApi.reissue(res.generated_document.id, {}, { ifMatch: 'W/"1"' })).rejects.toMatchObject({ status: 409, code: "document_not_issued" });

    // http mode: the same call sends If-Match, Idempotency-Key and the date, and returns what the API sends
    setApiMode("http");
    const calls = stub(201, res);
    const out = await documentsApi.reissue("g1", { doc_date: "2026-12-10" }, { ifMatch: 'W/"3"', idempotencyKey: "idem-9" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { doc_date: "2026-12-10" } });
    expect(calls[0].url.pathname).toBe("/api/v1/generated-documents/g1/reissue");
    expect(calls[0].headers["If-Match"]).toBe('W/"3"');
    expect(calls[0].headers["Idempotency-Key"]).toBe("idem-9");
    expect(Object.keys(out).sort()).toEqual(Object.keys(res).sort());
    expect(Object.keys(out.generated_document).sort()).toEqual(Object.keys(res.generated_document).sort());
  });

  it("reissue drops the old version's changes by path, and ids an unknown document 404", async () => {
    setApiMode("mock");
    const ci = ids.generatedOf(ids.document("0421-ci"))!;
    const g = await documentsApi.generated(ci);
    const res = await mockDocumentsApi.reissue(g.id, {}, { ifMatch: `W/"${g.version}"` });
    expect(res.dropped_overrides).toEqual(["master.customer_po_number"]);
    await expect(mockDocumentsApi.reissue("nope", {}, { ifMatch: 'W/"1"' })).rejects.toMatchObject({ status: 404 });
  });
});
