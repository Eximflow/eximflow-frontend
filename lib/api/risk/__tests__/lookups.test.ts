import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { claimsApi, resetClaimsMock } from "@/lib/api/claims";
import { searchParties, searchShipments, shipmentDocumentOptions, worldPartyOption, worldShipmentOption } from "../lookups";

beforeEach(() => {
  setApiMode("mock");
  resetClaimsMock();
});
afterEach(() => setApiMode(null));

describe("risk lookups (mock world)", () => {
  it("filters parties by role and text", async () => {
    const brokers = await searchParties("", "customs_broker");
    expect(brokers.map((p) => p.name)).toEqual(["Portline Customs Services LLP", "Demo Creekside Clearing Agency LLC"]);
    const found = await searchParties("baltica");
    expect(found).toHaveLength(1);
    expect(found[0].country).toBe("EE");
  });

  it("finds shipments by ref or buyer and carries what the forms prefill", async () => {
    const [s] = await searchShipments("0418");
    expect(s.ref).toBe("EXP-2026-0418");
    expect(s.buyer_name).toBe("Demo Noor Polymers Trading LLC");
    expect(s.sales_order_ref).toMatch(/^SO-/);
    expect((await searchShipments("Mekong")).map((x) => x.ref)).toEqual(["EXP-2026-0388"]);
    expect(worldShipmentOption(s.id)?.ref).toBe("EXP-2026-0418");
    expect(worldPartyOption("nope")).toBeNull();
  });

  it("marks commercial and draft documents so a share link can refuse them", async () => {
    const [s] = await searchShipments("0421");
    const docs = await shipmentDocumentOptions(s.id);
    expect(docs.some((d) => d.commercial)).toBe(true);
    expect(docs.some((d) => d.status === "draft")).toBe(true);
  });
});

describe("claims list rows", () => {
  it("flag a payout waiting for a second approval", async () => {
    const page = await claimsApi.list({}, { limit: 50 });
    const pending = page.items.filter((c) => c.settlement_pending).map((c) => c.ref);
    expect(pending).toEqual(["CLM-2026-0028"]);
  });
});
