import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { callOp } from "@/lib/api/core/ops";
import { DOCUMENTS_MOCK_IDS, resetDocumentsMock, settleMockExtractions } from "@/lib/api/documents";
import "@/lib/api/documents/adapter";
import { setCurrentDemo } from "@/lib/auth/demo";
import "../adapter";
import { applyDeclarationPrefill, documentName, lineSourceOf, proposalChangeCount, proposeDeclaration, sourceOf } from "../declaration-proposal";
import { mockRememberUpload as rememberUpload } from "../declaration-proposal-mock";
import { DECLARATION_IDS } from "../fixtures";
import { sid } from "../directory";
import { formFrom } from "../logic";
import { resetCustomsDb } from "../mock";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}

/** `docs`: the documents demo's id for a shipment ref; `customs`: link a customs shipment to a file that went up unlinked. */
async function upload(shipment: { docs?: string; customs?: string } | null, type = "EXPORT_DECL"): Promise<string> {
  const form = new FormData();
  form.set("file", new File(["%PDF-1.4 synthetic"], "SB 4821937.pdf", { type: "application/pdf" }));
  form.set("document_type_code", type);
  if (shipment?.docs) form.set("shipment_id", DOCUMENTS_MOCK_IDS.shipment(shipment.docs));
  const id = (await callOp("upload_document", { form })).id;
  if (shipment?.customs) rememberUpload(id, shipment.customs);
  return id;
}

beforeEach(() => {
  resetCustomsDb();
  resetDocumentsMock();
  setCurrentDemo(null);
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("declaration proposal (#253)", () => {
  it("ac7_http_calls_op", async () => {
    setApiMode("http");
    const read = { document_id: "d1", shipment_id: "s1", country: "IN", type_code: "SHIPPING_BILL", action: "update", existing_declaration_id: "x", existing_version: 3, create: null, update: {}, sources: [], not_read: [], issues: [], mismatches: [], notes: [] };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(read), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await proposeDeclaration("0193d5")).toEqual(read);
    const [input, init] = (fetchMock.mock.calls as unknown[][])[0]! as [string | Request, RequestInit | undefined];
    const url = typeof input === "string" ? input : input.url;
    expect(url).toContain("/api/v1/customs-declarations/proposals");
    expect((init?.method ?? "GET").toUpperCase()).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ document_id: "0193d5" });
  });

  it("ac7_mock_matches_schema", async () => {
    // EXP-0431 has no declaration yet: a create proposal with a quantity mismatch and the IGST invoice-number tag
    const id = await upload({ customs: sid("sh", 2) });
    settleMockExtractions();
    const p = await proposeDeclaration(id);
    expect(p).toMatchObject({ document_id: id, shipment_id: sid("sh", 2), country: "IN", type_code: "SHIPPING_BILL", action: "create", existing_declaration_id: null, existing_version: null, update: null });
    expect(p.create).toMatchObject({ shipment_id: sid("sh", 2), type_code: "SHIPPING_BILL", number: "4821937", currency: "USD", value: "12400.00", base_value: "1034780.00" });
    expect(p.create?.lines).toHaveLength(1);
    expect(p.not_read).toEqual(["data.lut_arn"]);
    expect(p.mismatches.map((m) => [m.field_key, m.row_ref, m.result, m.blocks_igst_refund])).toEqual([["invoice.quantity", "line:1", "blocking", false], ["invoice.number", null, "blocking", true], ["invoice.item", "row:1", "check", false]]);
    expect(p.mismatches[0]!.label).toBe("Item 1: Quantity");
    expect(p.notes).toHaveLength(1);
    expect(sourceOf(p.sources, "number")).toMatchObject({ status: "needs_review", quote: "SB No. 4821937", page: 1 });
    // item paths are 1-based: lines.<line_no>.<field>
    expect(lineSourceOf(p.sources, 1, "quantity")?.value_text).toBe("950");
    expect(lineSourceOf(p.sources, 0, "quantity")).toBeUndefined();

    // EXP-0412: an update of the draft already there, carrying its version
    const id2 = await upload({ customs: sid("sh", 7) });
    settleMockExtractions();
    const u = await proposeDeclaration(id2);
    expect(u).toMatchObject({ action: "update", existing_declaration_id: DECLARATION_IDS.sb0412, create: null });
    expect(typeof u.existing_version).toBe("number");
    expect(proposalChangeCount(u)).toBe(6);
    expect(u.update).not.toHaveProperty("base_value");
    expect(proposalChangeCount({ update: {} })).toBe(0);
    // the proposal seeds the form without losing what the draft already has
    const form = applyDeclarationPrefill(formFrom(null, { type_code: "SHIPPING_BILL" }), u.update!);
    expect(form).toMatchObject({ number: "4821937", exchange_rate: "83.45" });
    // a new rate without a base value: the form works the base value out again
    expect(applyDeclarationPrefill(formFrom(null, { type_code: "SHIPPING_BILL", base_value: "100.00" }), u.update!).base_value).toBe("");
    expect(applyDeclarationPrefill(formFrom(null, { type_code: "SHIPPING_BILL", base_value: "100.00" }), { number: "1" }).base_value).toBe("100.00");
    expect(applyDeclarationPrefill(formFrom(null, { type_code: "SHIPPING_BILL" }), { value: "1.00", base_value: "83.00" }).base_value).toBe("83.00");
    expect(form.data).toMatchObject({ iec: "AAACM4471K" });
  });

  it("names the document from the pack's own name", () => {
    expect(documentName("Shipping bill")).toBe("shipping bill");
    expect(documentName("EEI")).toBe("EEI");
  });

  it("proposes an update of the oldest declaration that isn't cancelled, in any status", async () => {
    // EXP-0409 has a filed shipping bill: the proposal updates that one
    const id = await upload({ docs: "EXP-0409" });
    settleMockExtractions();
    expect(await proposeDeclaration(id)).toMatchObject({ action: "update", existing_declaration_id: DECLARATION_IDS.sb0409 });
    // a cleared one keeps its number and date
    const cleared = await upload({ docs: "EXP-0421" });
    settleMockExtractions();
    const u = await proposeDeclaration(cleared);
    expect(u.action).toBe("update");
    expect(u.update).not.toHaveProperty("number");
    expect(u.notes.join(" ")).toMatch(/cleared/);
  });

  it("answers with the API's error codes", async () => {
    const reading = await upload({ docs: "EXP-0418" });
    const err = await fails(proposeDeclaration(reading));
    expect([err.status, err.code]).toEqual([409, "document_reading"]);
    settleMockExtractions();
    const ci = await upload({ docs: "EXP-0418" }, "CI");
    const loose = await upload(null);
    const us = await upload({ customs: sid("sh", 13) });
    settleMockExtractions();
    expect((await fails(proposeDeclaration(ci))).code).toBe("document_not_export_declaration");
    expect((await fails(proposeDeclaration(loose))).code).toBe("document_without_shipment");
    expect((await fails(proposeDeclaration(us))).code).toBe("no_export_declaration_type");
    expect((await fails(proposeDeclaration("00000000-0000-4000-8000-000000000000"))).status).toBe(404);
  });
});
