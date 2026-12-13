import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setApiMode } from "@/lib/api/core/config";
import { PARTY } from "@/lib/api/customs/directory";
import { guaranteesMock as api, resetGuaranteeDb } from "../mock";
import { LINK_DIRECTORY, OWN_PARTY } from "../fixtures";
import type { BankGuarantee, BankGuaranteeCreate } from "../types";

beforeEach(() => {
  setApiMode("mock");
  resetGuaranteeDb();
});

const base = (): BankGuaranteeCreate => ({
  direction: "issued",
  instrument: "guarantee",
  purpose: "advance_payment",
  rules: "none",
  amount: "30000",
  currency: "USD",
  issue_date: "2026-12-01",
  expiry_date: "2027-03-31",
  applicant_id: OWN_PARTY.id,
  beneficiary_id: PARTY["savannah"]!,
  issuing_bank_id: PARTY["harbour-bank"]!,
});

async function code(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return (e as ApiError).code;
  }
  return undefined;
}

async function active(): Promise<BankGuarantee> {
  const g = await api.create(base());
  return api.transition(g.id, { to: "active" }, g.version);
}

describe("guarantees mock follows the backend's rules", () => {
  it("lists schema-shaped rows and filters by direction, status and expiry", async () => {
    const all = await api.list({});
    expect(all.items.length).toBeGreaterThan(4);
    expect(all.items[0]).toMatchObject({ current_amount: expect.any(String), days_to_expiry: expect.any(Number), events: expect.any(Array) });
    expect((await api.list({ direction: "received" })).items.every((g) => g.direction === "received")).toBe(true);
    const soon = await api.list({ expiring_within_days: 30 });
    expect(soon.items.length).toBeGreaterThan(0);
    expect(soon.items.every((g) => (g.status === "active" || g.status === "reduced") && g.days_to_expiry >= 0 && g.days_to_expiry <= 30)).toBe(true);
  });

  it("the expiring filter leaves out a guarantee that is already past its expiry", async () => {
    const g = await api.create({ ...base(), issue_date: "2020-01-01", expiry_date: "2020-06-30" });
    await api.transition(g.id, { to: "active" }, g.version);
    expect((await api.list({})).items.find((x) => x.id === g.id)!.days_to_expiry).toBeLessThan(0);
    expect((await api.list({ expiring_within_days: 30 })).items.some((x) => x.id === g.id)).toBe(false);
  });

  it("keeps our reference empty when none is given", async () => {
    expect((await api.create(base())).our_ref).toBeNull();
    expect((await api.create({ ...base(), our_ref: "BG-MINE" })).our_ref).toBe("BG-MINE");
  });

  it("creates a draft; linked_record_invalid for two links or an unknown one", async () => {
    const g = await api.create({ ...base(), lc_id: LINK_DIRECTORY.lc_id[0]!.id });
    expect(g.status).toBe("draft");
    expect(g.linked).toMatchObject({ type: "lc" });
    expect(await code(api.create({ ...base(), lc_id: LINK_DIRECTORY.lc_id[0]!.id, sales_order_id: LINK_DIRECTORY.sales_order_id[0]!.id }))).toBe("linked_record_invalid");
    expect(await code(api.create({ ...base(), purchase_order_id: "00000000-0000-4000-8000-000000000000" }))).toBe("linked_record_invalid");
  });

  it("a paid claim draws down the current amount, and later claims and reductions are checked against it", async () => {
    const g = await active();
    const c = await api.addEvent(g.id, { kind: "claim", on_date: "2027-01-10", amount: "10000", result: "paid" }, g.version);
    expect(c.status).toBe("claimed");
    expect(c.current_amount).toBe("20000.00");
    expect(await code(api.addEvent(g.id, { kind: "claim", on_date: "2027-01-11", amount: "25000", result: "paid" }, c.version))).toBe("claim_exceeds_amount");
    expect(await code(api.addEvent(g.id, { kind: "reduction", on_date: "2027-01-12", amount: "25000" }, c.version))).toBe("event_not_allowed");
    const d = await active();
    const r = await api.addEvent(d.id, { kind: "reduction", on_date: "2027-01-05", amount: "25000" }, d.version);
    const p = await api.addEvent(d.id, { kind: "claim", on_date: "2027-01-10", amount: "5000", result: "paid" }, r.version);
    expect(p.current_amount).toBe("20000.00");
    expect(await code(api.addEvent(d.id, { kind: "claim", on_date: "2027-01-11", amount: "21000", result: "pending" }, p.version))).toBe("claim_exceeds_amount");
  });

  it("validates dates and parties like the API", async () => {
    expect(await code(api.create({ ...base(), claim_period_end: "2026-11-01" }))).toBe("claim_period_before_issue");
    expect(await code(api.create({ ...base(), expiry_date: "2026-11-01" }))).toBe("expiry_before_issue");
    expect(await code(api.create({ ...base(), issuing_bank_id: PARTY["savannah"]! }))).toBe("party_role_mismatch");
  });

  it("reduction lowers the current amount; a higher one is reduction_not_lower", async () => {
    const g = await active();
    const r = await api.addEvent(g.id, { kind: "reduction", on_date: "2027-01-15", amount: "15000" }, g.version);
    expect(r.current_amount).toBe("15000.00");
    expect(r.status).toBe("reduced");
    expect(await code(api.addEvent(g.id, { kind: "reduction", on_date: "2027-01-16", amount: "20000" }, r.version))).toBe("reduction_not_lower");
  });

  it("claims need a result and stay within the amount; extensions move the expiry later", async () => {
    const g = await active();
    expect(await code(api.addEvent(g.id, { kind: "claim", on_date: "2026-12-10", amount: "100" }, g.version))).toBe("result_required");
    expect(await code(api.addEvent(g.id, { kind: "claim", on_date: "2026-12-10", amount: "99999", result: "paid" }, g.version))).toBe("claim_exceeds_amount");
    expect(await code(api.addEvent(g.id, { kind: "extension", on_date: "2027-03-01" }, g.version))).toBe("extension_not_later");
    const e = await api.addEvent(g.id, { kind: "extension", on_date: "2027-06-30" }, g.version);
    expect(e.expiry_date).toBe("2027-06-30");
  });

  it("transitions: cancel needs a reason, a stale ETag is 412, a bad move is transition_not_allowed", async () => {
    const g = await api.create(base());
    expect(await code(api.transition(g.id, { to: "cancelled" }, g.version))).toBe("reason_required");
    expect(await code(api.transition(g.id, { to: "released" }, g.version))).toBe("transition_not_allowed");
    await expect(api.transition(g.id, { to: "active" }, g.version + 5)).rejects.toMatchObject({ status: 412 });
    const c = await api.transition(g.id, { to: "cancelled", reason: "Not needed" }, g.version);
    expect(c).toMatchObject({ status: "cancelled", status_reason: "Not needed" });
  });

  it("amount, currency and issue date are locked once active", async () => {
    const g = await active();
    expect(await code(api.update(g.id, { amount: "1" }, g.version))).toBe("field_locked");
    expect((await api.update(g.id, { bank_ref: "HB/1" }, g.version)).bank_ref).toBe("HB/1");
  });
});

it("preserves a seeded guarantee deep link across two reloads", async () => {
  const record = (await api.list({})).items.find((g) => g.our_ref === "BG-ADV-0007")!;
  for (let i = 0; i < 2; i++) {
    resetGuaranteeDb();
    expect((await api.get(record.id)).our_ref).toBe(record.our_ref);
  }
});
