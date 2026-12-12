import { describe, expect, it } from "vitest";
import { partyById, partyHasRole, SUPPLIERS } from "../parties";
import { mockProductsApi } from "../mock";
import { fixtureId } from "../mock-kit";

describe("parties the mocks accept", () => {
  it("knows its own fixture parties", () => {
    expect(partyById(SUPPLIERS[0].id)?.name).toBe("Demo Narmada Solvents Pvt Ltd");
    expect(partyHasRole(partyById(SUPPLIERS[0].id), "supplier")).toBe(true);
  });

  it("falls back to the parties the shared pickers offer, with their roles", () => {
    const p = partyById("pty_mekong");
    expect(p).toMatchObject({ name: "Mekong Textile", country: "VN" });
    expect(partyHasRole(p, "supplier")).toBe(true);
    expect(partyHasRole(p, "buyer")).toBe(false);
    expect(partyHasRole(partyById("pty_rheinfeld"), "buyer")).toBe(true);
    expect(partyById("pty_nobody")).toBeUndefined();
    expect(partyById(null)).toBeUndefined();
  });

  it("approves a picker supplier on a product; refuses a buyer", async () => {
    const ipa = fixtureId(0x11, 1);
    const link = await mockProductsApi.addSupplier(ipa, { supplier_id: "pty_andes", last_price: "90", last_price_currency: "USD", approval_status: "approved", preferred: false });
    expect(link).toMatchObject({ supplier_name: "Demo Andes Minerales", approval_status: "approved" });
    await expect(mockProductsApi.addSupplier(ipa, { supplier_id: "pty_rheinfeld", approval_status: "pending", preferred: false })).rejects.toBeTruthy();
  });
});
