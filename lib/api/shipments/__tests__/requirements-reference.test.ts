import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { mockShipmentsApi, resetShipmentsMock } from "..";
import { shipmentId } from "../mock/ids";
import { destinationRequirementsFor } from "../mock/fixtures";
import { shipmentMockRecord } from "..";
import { blockingStage, destinationGroups, isDestinationRequirementOpen, mockRecordReference } from "../requirements-reference";

const S = shipmentId(1);
beforeEach(() => {
  resetShipmentsMock();
  shipmentMockRecord(S).requirements.push(...destinationRequirementsFor("EG", new Date().toISOString()));
});

describe("destination requirements", () => {
  it("groups the list by kind and leaves documents out", async () => {
    const r = await mockShipmentsApi.requirements(S);
    const g = destinationGroups(r.documents);
    expect(g.reference.map((d) => d.document_type_code)).toEqual(["REF_ACID"]);
    expect(blockingStage(g.reference[0])).toBe("docs");
  });

  it("rejects an invalid value with the server message and records a valid one", async () => {
    await expect(mockRecordReference(S, "REF_ACID", "abc")).rejects.toMatchObject({ status: 422 });
    const r = await mockRecordReference(S, "REF_ACID", " 1234567890123456789 ");
    const d = r.documents.find((x) => x.document_type_code === "REF_ACID")!;
    expect(d.status).toBe("received");
    expect(d.reference_value).toBe("1234567890123456789");
    expect(blockingStage(d)).toBeNull();
  });

  it("refuses a requirement that is not a reference", async () => {
    await expect(mockRecordReference(S, "CI", "x")).rejects.toMatchObject({ code: "requirement_not_reference" });
  });

  it("recognises the 409 destination_requirement_open refusal", () => {
    const e = new ApiError({ title: "Conflict", status: 409, detail: "open", details: { code: "destination_requirement_open" } });
    expect(isDestinationRequirementOpen(e)).toBe(true);
    expect(isDestinationRequirementOpen(new Error("x"))).toBe(false);
  });
});
