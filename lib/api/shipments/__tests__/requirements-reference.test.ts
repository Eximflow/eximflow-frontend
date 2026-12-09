import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { mockShipmentsApi, resetShipmentsMock } from "..";
import { shipmentId } from "../mock/ids";
import { blockingStage, destinationGroups, isDestinationRequirementOpen, mockRecordReference } from "../requirements-reference";

const S = shipmentId(21); // EXP-0429 goes to Alexandria
beforeEach(() => resetShipmentsMock());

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

  it("refuses a stage move past a blocking open requirement with 409 destination_requirement_open, and allows it once recorded", async () => {
    await expect((async () => mockShipmentsApi.transition(S, { track: "ops", to: "cargo_ready" }, {}))()).rejects.toMatchObject({ status: 409, code: "destination_requirement_open" });
    await mockRecordReference(S, "REF_ACID", "1234567890123456789");
    // Recorded: the destination check no longer refuses (another guard, such as the booking, may still).
    const after = await (async () => mockShipmentsApi.transition(S, { track: "ops", to: "cargo_ready" }, {}))().catch((e: ApiError) => e);
    expect((after as ApiError).code).not.toBe("destination_requirement_open");
  });
});
