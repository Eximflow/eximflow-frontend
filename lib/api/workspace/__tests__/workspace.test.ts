import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockHome, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import {
  canCancelDeletion,
  checkBrandFile,
  companyGaps,
  exportDownloadable,
  fiscalYearLabel,
  fiscalYearRange,
  formatAddress,
  graceDaysLeft,
  signatoryErrors,
  tenantPatch,
  validateCompanyForm,
  withDefaultSignatory,
  workspaceMock as m,
} from "@/lib/api/workspace";

beforeEach(() => resetSetupMocks());
afterEach(() => vi.useRealTimers());

describe("workspace logic", () => {
  it("labels fiscal years per start month", () => {
    expect(fiscalYearLabel("2026-12-02", 4)).toBe("2026-27");
    expect(fiscalYearLabel("2027-03-31", 4)).toBe("2026-27");
    expect(fiscalYearLabel("2026-12-02", 1)).toBe("2026");
    expect(fiscalYearLabel("2026-06-30", 7)).toBe("2025-26");
    expect(fiscalYearRange("2026-12-02", 4)).toEqual({ from: "2026-04-01", to: "2027-03-31" });
  });
  it("checks signatories and the company form", () => {
    expect(signatoryErrors([{ name: "A", designation: "Director", is_default: false }])).toMatch(/exactly one/);
    expect(signatoryErrors(withDefaultSignatory([{ name: "A", designation: "D" }, { name: "B", designation: "E", is_default: true }], 0))).toBeNull();
    const e = validateCompanyForm({ timezone: "Mars/Olympus", registered_address: { line1: "", city: "Dubai", country: "AE" }, trade_roles: [] });
    expect(Object.keys(e).sort()).toEqual(["registered_address.line1", "timezone", "trade_roles"]);
    expect(validateCompanyForm({ timezone: "America/Sao_Paulo" })).toEqual({});
  });
  it("finds profile gaps, formats addresses, builds minimal patches", async () => {
    const t = await m.get();
    expect(companyGaps(t)).toEqual([]);
    expect(companyGaps({ ...t, legal_name: null, has_logo: false })).toEqual(["legal_name", "logo"]);
    expect(formatAddress(t.registered_address)).toBe("Unit 402, Trade Centre, Bandra Kurla Complex, Mumbai, Maharashtra, 400051, IN");
    expect(tenantPatch(t, { name: "Meridian Exports", timezone: "Asia/Dubai" })).toEqual({ timezone: "Asia/Dubai" });
  });
  it("checks brand files", () => {
    expect(checkBrandFile("logo", { size: 10, type: "image/gif" })).toMatch(/PNG or JPEG/);
    expect(checkBrandFile("logo", { size: 600 * 1024, type: "image/png" })).toMatch(/512 KB/);
    expect(checkBrandFile("letterhead", { size: 600 * 1024, type: "image/png" })).toBeNull();
  });
});

describe("workspace mock adapter", () => {
  it("updates the company and keeps home facts in sync", async () => {
    const t = await m.update({ base_currency: "aed", country: "AE", timezone: "Asia/Dubai", fiscal_year_start_month: 1 });
    expect(t).toMatchObject({ base_currency: "AED", country: "AE", timezone: "Asia/Dubai" });
    expect(mockHome()).toMatchObject({ country: "AE", base_currency: "AED", fiscal_year_start_month: 1 });
  });
  it("rejects bad zones and signatories, and needs settings:manage", async () => {
    expect((await fails(m.update({ timezone: "Nowhere/City" }))).fieldErrors.timezone).toMatch(/time zone/);
    expect((await fails(m.update({ signatories: [{ name: "A", designation: "B", is_default: false }] }))).status).toBe(422);
    setMockActor({ role: "sales" });
    expect((await fails(m.update({ name: "X" }))).status).toBe(403);
  });
  it("uploads brand images with type and size checks", async () => {
    const png = new Blob([new Uint8Array(1000)], { type: "image/png" });
    expect((await m.putBrandImage("letterhead", png)).kind).toBe("letterhead");
    expect((await m.get()).has_letterhead).toBe(true);
    expect((await fails(m.putBrandImage("logo", new Blob(["x"], { type: "text/plain" })))).status).toBe(415);
    expect((await fails(m.putBrandImage("logo", new Blob([new Uint8Array(600 * 1024)], { type: "image/png" })))).status).toBe(413);
  });
  it("prepares one workspace export at a time, then offers the download", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-02T10:00:00Z"), toFake: ["Date"] });
    const r = await m.requestExport();
    expect(r.status).toBe("queued");
    expect((await fails(m.requestExport())).code).toBe("export_running");
    vi.setSystemTime(Date.parse("2026-12-02T10:00:10Z"));
    const ready = await m.dataRequest(r.id);
    expect(ready.status).toBe("ready");
    expect(exportDownloadable(ready)).toBe(true);
    setMockActor({ role: "admin" });
    expect((await fails(m.dataRequests())).status).toBe(403);
  });
  it("schedules deletion after typed confirmation and cancels in the grace period", async () => {
    expect(await m.deletionRequest()).toBeNull();
    expect((await fails(m.requestDeletion("meridian exports"))).code).toBe("confirmation_mismatch");
    const d = await m.requestDeletion("Meridian Exports");
    expect(d.status).toBe("scheduled");
    expect(graceDaysLeft(d)).toBe(30);
    expect(canCancelDeletion(d)).toBe(true);
    expect((await fails(m.requestDeletion("Meridian Exports"))).code).toBe("delete_already_scheduled");
    expect((await m.cancelDeletion()).status).toBe("cancelled");
    expect(await m.deletionRequest()).toBeNull();
    expect((await fails(m.cancelDeletion())).status).toBe(404);
  });
});

it("repairs an unset home country even when the saved address and currency are already correct", async () => {
  const tenant = await m.get();
  const address = { country: "IN", city: "Mumbai", line1: "Example Road" };
  const before = { ...tenant, country: "ZZ", registered_address: address, base_currency: "INR" };
  expect(tenantPatch(before, { country: address.country, registered_address: address, base_currency: "INR" })).toEqual({ country: "IN" });
});
