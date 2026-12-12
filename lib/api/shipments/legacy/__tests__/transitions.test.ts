import { beforeEach, describe, expect, it } from "vitest";
import { shipmentBundles } from "../fixtures";
import { moveInList, transitionRefusal } from "../logic";
import { requiredDocuments, resetShipmentsMock, shipmentsApi } from "..";
import type { ShipmentSummary } from "../types";

const files = new Map(shipmentBundles().map((b) => [b.detail.ref, b.detail]));
const file = (ref: string) => files.get(ref)!;
const clear = { blocking_findings: 0, finding_document_id: null, leo: false, sailed: false };

describe("transition guards", () => {
  it("allows the next stage forward", () => {
    expect(transitionRefusal(file("EXP-0425"), "booking")).toBeNull(); // planning → booking
    expect(transitionRefusal(file("EXP-0421"), "docs")).toBeNull(); // booking → docs
    expect(transitionRefusal(file("EXP-0402"), "arrived")).toBeNull(); // at sea → arrived
  });

  it("refuses skips and backward moves as illegal (409)", () => {
    expect(transitionRefusal(file("EXP-0425"), "docs")).toEqual({ status: 409, detail: "Move one stage at a time: EXP-0425 goes to Booking next." });
    expect(transitionRefusal(file("EXP-0402"), "customs")).toEqual({ status: 409, detail: "Stages only move forward. EXP-0402 is already past Customs." });
  });

  it("refuses any move while document review has a blocking finding, pointing there (EXP-0409)", () => {
    const s = file("EXP-0409");
    expect(s.gates).toMatchObject({ blocking_findings: 1, finding_document_id: "doc-bl-0409", leo: true, sailed: false });
    const r = transitionRefusal(s, "at_sea");
    expect(r?.status).toBe(422);
    expect(r?.detail).toMatch(/blocking document mismatch.*Document review/);
  });

  it("needs LEO and a sailed event for customs → at sea", () => {
    const s = { ref: "EXP-T", stage: "customs" as const };
    expect(transitionRefusal({ ...s, gates: clear }, "at_sea")?.detail).toBe("EXP-T needs the let export order (LEO) from customs and a sailed event from the carrier before it can be at sea.");
    expect(transitionRefusal({ ...s, gates: { ...clear, leo: true } }, "at_sea")?.detail).toBe("EXP-T needs a sailed event from the carrier before it can be at sea.");
    expect(transitionRefusal({ ...s, gates: { ...clear, sailed: true } }, "at_sea")?.detail).toMatch(/needs the let export order \(LEO\) from customs before/);
    expect(transitionRefusal({ ...s, gates: { ...clear, leo: true, sailed: true } }, "at_sea")).toBeNull();
    // EXP-0412 is waiting for LEO in the fixtures
    expect(transitionRefusal(file("EXP-0412"), "at_sea")?.status).toBe(422);
  });
});

describe("moveInList", () => {
  const rows = [...files.values()] as ShipmentSummary[];
  const list = () => ({
    groups: [{ key: "all", label: "All", count: rows.length, items: rows }],
    total: rows.length,
    views: [{ key: "at_sea", label: "At sea", count: 14 }],
    facets: { cargo: [], ports: [], customers: [] },
    totals: { active: 38, attention: 9, at_sea: 14 },
  });

  it("moves the row to its new stage group with counts and sums worked out again", () => {
    const next = moveInList(list(), {}, "stage", "EXP-0425", "booking", "PK");
    const planning = next.groups.find((g) => g.key === "planning")!;
    const booking = next.groups.find((g) => g.key === "booking")!;
    expect(planning.items.some((r) => r.id === "EXP-0425")).toBe(false);
    expect(booking.items.find((r) => r.id === "EXP-0425")).toMatchObject({ stage: "booking", stage_label: "Booking" });
    expect(booking.count).toBe(booking.items.length);
    expect(next.total).toBe(38);
  });

  it("drops the row when the filters no longer match, and keeps at-sea counts right", () => {
    const next = moveInList(list(), { stage: "planning" }, "stage", "EXP-0425", "booking", "PK");
    expect(next.total).toBe(rows.filter((r) => r.stage === "planning").length - 1);
    const arrived = moveInList(list(), {}, "stage", "EXP-0402", "arrived", "PK");
    expect(arrived.totals.at_sea).toBe(13);
    expect(arrived.views.find((v) => v.key === "at_sea")!.count).toBe(13);
  });
});

describe("mock transitions endpoint", () => {
  beforeEach(() => resetShipmentsMock());

  it("moves a shipment forward and updates the list and the file", async () => {
    const s = await shipmentsApi.transition("EXP-0425", { to: "booking", reason: "test" });
    expect(s).toMatchObject({ stage: "booking", stage_label: "Booking" });
    const file = await shipmentsApi.get("EXP-0425");
    expect(file.stage).toBe("booking");
    expect(file.pills[0]).toEqual({ label: "Booking", tone: "info" });
    const list = await shipmentsApi.list({}, "stage");
    expect(list.groups.find((g) => g.key === "booking")!.items.some((r) => r.id === "EXP-0425")).toBe(true);
  });

  it("rejects refused moves with a problem the UI can show, and changes nothing", async () => {
    await expect(shipmentsApi.transition("EXP-0425", { to: "customs", reason: "test" })).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/one stage at a time/) });
    await expect(shipmentsApi.transition("EXP-0409", { to: "at_sea", reason: "test" })).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/Document review/) });
    await expect(shipmentsApi.transition("EXP-0412", { to: "at_sea", reason: "test" })).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/LEO/) });
    expect((await shipmentsApi.get("EXP-0409")).stage).toBe("customs");
  });
});

describe("new shipment", () => {
  beforeEach(() => resetShipmentsMock());

  it("counts the documents the rule packs will ask for on a lane", () => {
    const base = { cargo_class: "Textiles", dg: false, pod: "DEHAM", incoterm: "FOB", payment_terms: "LC at sight" };
    const plain = requiredDocuments(base);
    expect(plain.rule_pack).toBe("Textiles → EU");
    expect(plain.count).toBe(plain.names.length);
    expect(requiredDocuments({ ...base, dg: true }).count).toBe(plain.count + 2);
    expect(requiredDocuments({ ...base, incoterm: "CIF" }).names).toContain("Insurance certificate");
    expect(requiredDocuments({ ...base, payment_terms: "CAD" }).names).toContain("Bill of exchange");
  });

  it("creates a DG shipment whose document list matches the count shown in the form", async () => {
    const input = { customer: "Demo Nordtex GmbH", cargo: "Acetone, 40 drums", cargo_class: "Chemicals", pol: "INNSA", pod: "DEHAM", incoterm: "CIF", payment_terms: "CAD", dg: { un: "1090", class: "3" } };
    const s = await shipmentsApi.create(input);
    const file = await shipmentsApi.get(s.id);
    expect(file.dg_info).toMatchObject({ un: "1090", class: "3" });
    expect(file.docs.total).toBe(requiredDocuments({ ...input, dg: true }).count);
  });
});
