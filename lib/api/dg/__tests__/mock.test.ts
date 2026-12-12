import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagFor } from "@/lib/api/core/etag";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { shipmentContext } from "@/lib/api/shipment-ops/context";
import { cutoffsRead, resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { apiError } from "@/lib/api/shipment-ops/__tests__/helpers";
import { dgApi } from "../index";

const S = SHIPMENT_IDS;

beforeEach(() => {
  resetShipmentOps();
  setApiMode("mock");
});
afterEach(() => setApiMode(null));

describe("DG declaration mock", () => {
  it("reads lines from the product DG data with an emergency contact pre-filled", async () => {
    const d = await dgApi.get(S.s0418);
    expect(d).toMatchObject({ status: "draft", version: 1, emergency_contact_name: "Priya Kulkarni", place_of_signing: "Nhava Sheva", signatory_name: null });
    expect(d.lines).toEqual([expect.objectContaining({ un_number: "1173", proper_shipping_name: "ETHYL ACETATE", packages_count: 80 })]);
    expect((await apiError(dgApi.get(S.s0402))).code).toBe("no_dg_lines");
  });

  it("finalize refuses an incomplete declaration, then drafts the DGD with its approval", async () => {
    const err = await apiError(dgApi.finalize(S.s0418));
    expect(err.code).toBe("dg_declaration_incomplete");
    expect(err.problem.details?.missing).toEqual(["signatory_name"]);
    const saved = await dgApi.save(S.s0418, { signatory_name: "Priya Kulkarni", signatory_position: "Logistics manager" }, { ifMatch: etagFor(1) });
    expect(saved.data.version).toBe(2);
    const r = await dgApi.finalize(S.s0418);
    expect(r.declaration).toMatchObject({ status: "final" });
    expect(r.generated).toMatchObject({ document_type_code: "DGD", approval_status: "pending" });
    expect(cutoffsRead(S.s0418).find((c) => c.kind === "dg")?.done).toBe(true);
    expect((await apiError(dgApi.save(S.s0418, { additional_information: "x" }))).code).toBe("revision_reason_required");
    expect((await apiError(dgApi.save(S.s0418, { additional_information: "x", revision_reason: "no" }))).code).toBe("revision_reason_required");
    expect((await dgApi.save(S.s0418, { additional_information: "Segregated from foodstuffs", revision_reason: "Carrier asked" })).data.status).toBe("draft");
  });

  it("stale version (412), bad line fields (422), nothing to declare (404)", async () => {
    expect((await apiError(dgApi.save(S.s0418, {}, { ifMatch: etagFor(9) }))).kind).toBe("precondition_failed");
    const [line] = (await dgApi.get(S.s0418)).lines;
    expect((await apiError(dgApi.save(S.s0418, { lines: [{ line_id: line.line_id, technical_name: null, limited_quantity: false, net_quantity: "abc", net_quantity_unit: "KGM" }] }))).kind).toBe("validation");
    expect((await apiError(dgApi.finalize(S.s0402))).code).toBe("no_dg_lines");
  });

  it("serves a product's DG data", async () => {
    const productId = shipmentContext(S.s0418).lines[0].product_id!;
    expect((await dgApi.productDg(productId)).un_number).toBe("1173");
  });
});
