import { beforeEach, describe, expect, it } from "vitest";
import { callOp, etagOf } from "@/lib/api/core";
import { setApiMode } from "@/lib/api/core/config";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { ENTITY_HK, ENTITY_IN } from "@/lib/api/entities/fixtures";
import { LOCATION_HAM, LOCATION_HQ, LOCATION_OLD, LOCATION_PLANT } from "../fixtures";
import { validateLocationForm } from "../logic";
import "../mock";

beforeEach(() => {
  resetSetupMocks();
  setApiMode("mock");
});

const base = { kind: "warehouse" as const, code: "BHW-1", name: "Bhiwandi warehouse", line1: "Gala 12, Sonale", city: "Bhiwandi", region: "MH", postal_code: "421302", country: "IN", timezone: "Asia/Kolkata" };

describe("locations (mock ops agree with the contract)", () => {
  it("ac1_lists_with_filters", async () => {
    const all = await callOp("list_locations", {});
    expect(all.items.map((l) => l.id)).not.toContain(LOCATION_OLD);
    expect(all.items[0]?.kind).toBe("head_office");
    expect((await callOp("list_locations", { query: { kind: "warehouse" } })).items.every((l) => l.kind === "warehouse")).toBe(true);
    expect((await callOp("list_locations", { query: { country: "DE" } })).items).toHaveLength(1);
    expect((await callOp("list_locations", { query: { entity_id: ENTITY_HK } })).items).toHaveLength(2);
    expect((await callOp("list_locations", { query: { q: "ankle" } })).items.map((l) => l.id)).toEqual([LOCATION_PLANT]);
    expect((await callOp("list_locations", { query: { include_archived: true } })).items.map((l) => l.id)).toContain(LOCATION_OLD);
  });
  it("ac2_create_and_edit_send_structured_fields", async () => {
    const created = await callOp("create_location", { body: { ...base, entity_id: ENTITY_IN } });
    expect(created).toMatchObject({ code: "BHW-1", line1: "Gala 12, Sonale", entity_id: ENTITY_IN, kind_label: "Warehouse" });
    const saved = await callOp("update_location", { path: { location_id: created.id }, body: { city: "Thane", phone: "+912255500100" }, ifMatch: etagOf(created) });
    expect(saved).toMatchObject({ city: "Thane", phone: "+912255500100", name: "Bhiwandi warehouse", version: 2 });
    expect((await fails(callOp("update_location", { path: { location_id: created.id }, body: { city: "Pune" }, ifMatch: etagOf(created) }))).kind).toBe("precondition_failed");
    expect((await fails(callOp("create_location", { body: { ...base, name: " " } }))).kind).toBe("validation");
    expect((await fails(callOp("create_location", { body: { ...base, phone: "+91 22 5550 0100" } }))).kind).toBe("validation");
    expect((await fails(callOp("create_location", { body: { ...base, email: "not-an-email" } }))).kind).toBe("validation");
    const cur = await callOp("get_location", { path: { location_id: created.id } });
    expect((await fails(callOp("update_location", { path: { location_id: created.id }, body: { timezone: null }, ifMatch: etagOf(cur) }))).kind).toBe("validation");
  });
  it("ac2_archive_refuses_a_site_in_use_with_has_dependents", async () => {
    const plant = await callOp("get_location", { path: { location_id: LOCATION_PLANT } });
    const err = await fails(callOp("delete_location", { path: { location_id: LOCATION_PLANT }, ifMatch: etagOf(plant) }));
    expect(err.kind).toBe("has_dependents");
    expect(err.dependents.map((d) => d.subject_type)).toEqual(["shipment", "registration"]);
    // HQ has a live GSTIN pointing at it: refused too.
    const hq = await callOp("get_location", { path: { location_id: LOCATION_HQ } });
    expect((await fails(callOp("delete_location", { path: { location_id: LOCATION_HQ }, ifMatch: etagOf(hq) }))).dependents[0]?.subject_type).toBe("registration");
    // A site with no registrations or open work archives.
    const ham = await callOp("get_location", { path: { location_id: LOCATION_HAM } });
    await callOp("delete_location", { path: { location_id: LOCATION_HAM }, ifMatch: etagOf(ham) });
    expect((await callOp("list_locations", {})).items.map((l) => l.id)).not.toContain(LOCATION_HAM);
  });
  it("ac3_detail_carries_registrations", async () => {
    const d = await callOp("get_location", { path: { location_id: LOCATION_PLANT } });
    expect(d.registrations?.map((r) => r.type_code)).toEqual(["GSTIN", "FACTORY"]);
  });
  it("form checks", () => {
    expect(Object.keys(validateLocationForm({}))).toEqual(["name", "code", "kind", "line1", "city", "country"]);
    expect(Object.keys(validateLocationForm({ ...base, phone: "12", email: "x", timezone: " " }))).toEqual(["phone", "email", "timezone"]);
    expect(validateLocationForm({ ...base })).toEqual({});
  });
});
