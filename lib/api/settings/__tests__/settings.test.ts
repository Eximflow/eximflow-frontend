import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/core";
import { resetSettingsMock, settingsApi } from "@/lib/api/settings";
import { COUNTRY_PACKS } from "@/lib/api/settings/fixtures";
import { previewNumber, yearToken } from "@/lib/api/settings/numbering";
import { companySchema, inviteSchema, limitAmountSchema, normaliseAmount, parsePorts, seriesSchema } from "@/lib/api/settings/validation";

const pack = (code: string) => COUNTRY_PACKS.find((p) => p.code === code)!;

describe("numbering preview", () => {
  const dec = new Date("2026-12-01T00:00:00Z");
  const mar = new Date("2027-03-15T00:00:00Z");

  it("builds the financial year from the pack's start month", () => {
    expect(yearToken("fy", dec, 4)).toBe("26-27");
    expect(yearToken("fy", mar, 4)).toBe("26-27");
    expect(yearToken("fy", new Date("2027-04-01T00:00:00Z"), 4)).toBe("27-28");
    expect(yearToken("fy", dec, 1)).toBe("2026");
  });

  it("previews the next number with padding and separator", () => {
    expect(previewNumber({ prefix: "PI", year_format: "fy", separator: "/", padding: 3, next_number: 89 }, dec, 4)).toBe("PI/26-27/089");
    expect(previewNumber({ prefix: "EXP", year_format: "none", separator: "-", padding: 4, next_number: 426 }, dec)).toBe("EXP-0426");
    expect(previewNumber({ prefix: "QT", year_format: "yy", separator: "-", padding: 3, next_number: 115 }, dec)).toBe("QT-26-115");
    expect(previewNumber({ prefix: "PO", year_format: "yyyy", separator: "-", padding: 2, next_number: 1234 }, dec)).toBe("PO-2026-1234");
  });

  it("refuses a next number at or below the last issued", () => {
    const r = seriesSchema.safeParse({ prefix: "PI", padding: "3", next_number: "88", last_used: 88 });
    expect(r.success).toBe(false);
    expect(seriesSchema.safeParse({ prefix: "PI", padding: "3", next_number: "89", last_used: 88 }).success).toBe(true);
    expect(seriesSchema.safeParse({ prefix: "P/I", padding: "3", next_number: "89", last_used: 88 }).success).toBe(false);
  });
});

describe("company validation follows the country pack", () => {
  const base = { legal_name: "Demo Exports Pvt Ltd", trading_name: "", address: "Guindy, Chennai 600032", main_ports: "inmaa, INNSA" };

  it("asks India for IEC + GSTIN and checks their format", () => {
    const s = companySchema(pack("IN"));
    const bad = s.safeParse({ ...base, country: "IN", tax_ids: { iec: "", gstin: "123", pan: "", ad_code: "" } });
    expect(bad.success).toBe(false);
    const paths = bad.error!.issues.map((i) => i.path.join("."));
    expect(paths).toContain("tax_ids.iec");
    expect(paths).toContain("tax_ids.gstin");
    const ok = s.safeParse({ ...base, country: "IN", tax_ids: { iec: "aabcm1234f", gstin: "27AABCM1234F1Z5", pan: "", ad_code: "" } });
    expect(ok.success).toBe(true);
    expect(ok.data?.main_ports).toEqual(["INMAA", "INNSA"]);
    expect(ok.data?.tax_ids.iec).toBe("AABCM1234F");
  });

  it("asks the UAE for a TRN and the US for an EIN instead", () => {
    expect(companySchema(pack("AE")).safeParse({ ...base, country: "AE", tax_ids: { trn: "100123456700003", trade_licence: "" } }).success).toBe(true);
    expect(companySchema(pack("US")).safeParse({ ...base, country: "US", tax_ids: { ein: "123456789" } }).success).toBe(false);
    expect(companySchema(pack("US")).safeParse({ ...base, country: "US", tax_ids: { ein: "12-3456789" } }).success).toBe(true);
  });

  it("rejects malformed ports", () => {
    expect(parsePorts("inmaa; INNSA  ,AEJEA")).toEqual(["INMAA", "INNSA", "AEJEA"]);
    const r = companySchema(pack("IN")).safeParse({ ...base, main_ports: "Chennai", country: "IN", tax_ids: { iec: "AABCM1234F", gstin: "27AABCM1234F1Z5", pan: "", ad_code: "" } });
    expect(r.success).toBe(false);
  });
});

describe("money inputs", () => {
  it("validates and normalises limit amounts as decimal strings", () => {
    expect(limitAmountSchema.safeParse("").success).toBe(true);
    expect(limitAmountSchema.safeParse("25,000.5").success).toBe(true);
    expect(limitAmountSchema.safeParse("12.345").success).toBe(false);
    expect(limitAmountSchema.safeParse("-5").success).toBe(false);
    expect(normaliseAmount("25,000.5")).toBe("25000.50");
    expect(normaliseAmount("007")).toBe("7.00");
  });
});

describe("settings mock adapter", () => {
  beforeEach(() => resetSettingsMock());

  it("invites a teammate, then refuses a duplicate", async () => {
    expect(inviteSchema.safeParse({ email: "nope", role: "ops" }).success).toBe(false);
    const u = await settingsApi.invite({ email: "Kiran@demo-exports.example", role: "docs" });
    expect(u.status).toBe("invited");
    expect(u.email).toBe("kiran@demo-exports.example");
    expect((await settingsApi.users()).items).toHaveLength(6);
    await expect(settingsApi.invite({ email: "kiran@demo-exports.example", role: "ops" })).rejects.toBeInstanceOf(ApiError);
  });

  it("changes a role but keeps at least one owner", async () => {
    const u = await settingsApi.updateRole("usr_rohan", "ops");
    expect(u.role).toBe("ops");
    await expect(settingsApi.updateRole("usr_priya", "viewer")).rejects.toMatchObject({ status: 422 });
  });

  it("pages the audit log with a cursor and logs changes", async () => {
    const first = await settingsApi.audit({ cursor: null });
    expect(first.items).toHaveLength(8);
    expect(first.next_cursor).toBe("8");
    const second = await settingsApi.audit({ cursor: first.next_cursor });
    expect(second.items[0].id).not.toBe(first.items[0].id);
    const ai = await settingsApi.audit({ cursor: null, actor: "ai" });
    expect(ai.items.every((a) => a.actor === "ai")).toBe(true);
    await settingsApi.updateTenant({ legal_name: "Demo Exports Private Limited" });
    expect((await settingsApi.audit({ cursor: null })).items[0].action).toBe("Updated company details");
    expect((await settingsApi.tenant()).legal_name).toBe("Demo Exports Private Limited");
  });

  it("saves approval limits and numbering series", async () => {
    const limits = await settingsApi.approvalLimits();
    const next = limits.map((l) => (l.role === "ops" ? { ...l, max_value: { amount: "120000.00", currency: "USD" } } : l));
    await settingsApi.saveApprovalLimits(next);
    expect((await settingsApi.approvalLimits()).find((l) => l.role === "ops")?.max_value?.amount).toBe("120000.00");
    const series = await settingsApi.numberingSeries();
    await settingsApi.saveNumberingSeries(series.map((s) => (s.id === "ser_pi" ? { ...s, next_number: 100 } : s)));
    expect((await settingsApi.numberingSeries()).find((s) => s.id === "ser_pi")?.next_number).toBe(100);
  });

  it("queues a data export", async () => {
    const r = await settingsApi.requestExport("everything");
    expect(r.status).toBe("queued");
    expect(r.email).toBe("priya@demo-exports.example");
  });
});
