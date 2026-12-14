import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, etagFor, setApiMode } from "@/lib/api/core";
import { documentsApi } from "../index";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function stub(status = 200, body: unknown = {}, contentType = "application/json") {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const raw = init.body;
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: raw instanceof FormData ? raw : raw ? JSON.parse(raw as string) : undefined });
      const text = typeof body === "string" ? body : JSON.stringify(body);
      return new Response(status === 204 ? null : text, { status, headers: { "Content-Type": contentType } });
    }),
  );
  return calls;
}

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("documents http adapter", () => {
  it("requests signed page URLs so the image tag does not need a bearer header", async () => {
    const signed = "https://storage.example/page.png?signature=synthetic";
    const calls = stub(200, { id: "d1", pages: [{ image_url: signed }] });
    const detail = await documentsApi.get("d1");
    expect(calls[0].url.pathname).toBe("/api/v1/documents/d1");
    expect(calls[0].url.searchParams.get("signed_pages")).toBe("true");
    expect(detail.pages[0].image_url).toBe(signed);
    expect(calls).toHaveLength(1);
  });

  it("lists with the contract's filters, cursor and limit", async () => {
    const calls = stub(200, { items: [], next_cursor: null });
    await documentsApi.list({ shipment_id: "s1", status: "in_review", include_superseded: true }, { cursor: "50", limit: 25 });
    expect(calls[0].url.pathname).toBe("/api/v1/documents");
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ shipment_id: "s1", status: "in_review", include_superseded: "true", cursor: "50", limit: "25" });
    await documentsApi.discrepancies({ shipment_id: "s1", status: ["open", "fixed"] });
    expect(calls[1].url.search).toBe("?shipment_id=s1&status=open&status=fixed");
  });

  it("uploads multipart with the metadata and an Idempotency-Key", async () => {
    const calls = stub(201, { id: "d1" });
    await documentsApi.upload({ file: new File(["x"], "bl.pdf", { type: "application/pdf" }), document_type_code: "BL_DRAFT", shipment_id: "s1", doc_number: null }, { idempotencyKey: "idem-1" });
    expect(calls[0]).toMatchObject({ method: "POST" });
    expect(calls[0].url.pathname).toBe("/api/v1/documents");
    const form = calls[0].body as FormData;
    expect(form.get("document_type_code")).toBe("BL_DRAFT");
    expect(form.get("shipment_id")).toBe("s1");
    expect(form.has("doc_number")).toBe(false);
    expect((form.get("file") as File).name).toBe("bl.pdf");
    expect(calls[0].headers["Idempotency-Key"]).toBe("idem-1");
  });

  it("sends If-Match on versioned writes", async () => {
    const calls = stub(200, {});
    await documentsApi.update("d1", { doc_number: "X" }, { ifMatch: etagFor(3) });
    expect(calls[0]).toMatchObject({ method: "PATCH", body: { doc_number: "X" } });
    expect(calls[0].headers["If-Match"]).toBe('W/"3"');
    await documentsApi.updateData("d1", { overrides: { "master.notify_lines": ["x"] }, reason: "r" }, { ifMatch: etagFor(2) });
    expect(calls[1].url.pathname).toBe("/api/v1/documents/d1/data");
    expect(calls[1]).toMatchObject({ method: "PUT", body: { overrides: { "master.notify_lines": ["x"] }, reason: "r" } });
    await documentsApi.confirmField("d1", "goods.hs_code", 2, { ifMatch: etagFor(1) });
    expect(calls[2].url.pathname).toBe("/api/v1/documents/d1/fields/goods.hs_code/confirm");
    expect(calls[2].url.search).toBe("?row_index=2");
    expect(calls[2].headers["If-Match"]).toBe('W/"1"');
  });

  it("calls the editor, check and requirement endpoints by their paths", async () => {
    const calls = stub(200, {});
    await documentsApi.finalize("d1");
    await documentsApi.revise("d1", "Typo", { idempotencyKey: "k" });
    await documentsApi.diff("d1", "d0");
    await documentsApi.runShipmentCheck("s1");
    await documentsApi.requestCorrection("x1", { recipient_party_id: "p", recipient_contact_ids: [] });
    await documentsApi.waiveRequirement("s1", "COO", "Not needed");
    await documentsApi.unwaiveRequirement("s1", "COO");
    expect(calls.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`)).toEqual([
      "POST /api/v1/documents/d1/finalize",
      "POST /api/v1/documents/d1/revise",
      "GET /api/v1/documents/d1/diff?against=d0",
      "POST /api/v1/shipments/s1/check-runs",
      "POST /api/v1/discrepancies/x1/request-correction",
      "POST /api/v1/shipments/s1/requirements/COO/waive",
      "DELETE /api/v1/shipments/s1/requirements/COO/waive",
    ]);
    expect(calls[1].body).toEqual({ reason: "Typo" });
  });

  it("reads HTML previews as text (not JSON) with auth headers, and errors as problems", async () => {
    stub(200, "<html><body>PI</body></html>", "text/html");
    expect(await documentsApi.preview({ type: "PI", sales_order_id: "so1" })).toBe("<html><body>PI</body></html>");
    vi.unstubAllGlobals();
    const calls = stub(409, { title: "Conflict", status: 409, detail: "Resolve the blocking findings first.", details: { code: "blocking_discrepancy" } });
    const err = await documentsApi.generatedHtml("g1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("blocking_discrepancy");
    expect(calls[0].url.pathname).toBe("/api/v1/generated-documents/g1/html");
    expect(calls[0].headers.Accept).toBe("text/html");
  });

  it("downloads exports as a file", async () => {
    const calls = stub(200, "binary", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const blob = await documentsApi.exportGenerated("g1", "xlsx");
    expect(blob.size).toBe(6);
    expect(calls[0].url.search).toBe("?format=xlsx");
  });

  it("calls the P1 endpoints that aren't in openapi.json at their expected paths (MOCK)", async () => {
    const calls = stub(200, {});
    await documentsApi.documentSets("s1");
    await documentsApi.mergeDocumentSet("set1");
    await documentsApi.createDispatch({ shipment_id: "s1", courier: "dhl", awb: "1", recipient_name: "B", recipient_country: "PE", contents: [] }, { idempotencyKey: "k" });
    await documentsApi.updateVariant("CI", "v1", { locale: "pt-BR" }, { ifMatch: etagFor(2) });
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      "GET /api/v1/document-sets",
      "POST /api/v1/document-sets/set1/merge",
      "POST /api/v1/courier-dispatches",
      "PATCH /api/v1/templates/CI/variants/v1",
    ]);
    expect(calls[3].headers["If-Match"]).toBe('W/"2"');
  });

  it("AC1 get_shipment_consistency calls the generated operation", async () => {
    const calls = stub(200, { shipment_id: "s1", rows: [], columns: [] });
    const out = await documentsApi.consistency("s1");
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(["GET /api/v1/shipments/s1/consistency"]);
    expect(out.shipment_id).toBe("s1");
  });

  it("builds page image URLs", () => {
    expect(documentsApi.pageImageUrl("d 1", 2)).toBe("/api/v1/documents/d%201/pages/2.png");
  });
});
