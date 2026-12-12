import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, etagFor, setApiMode } from "@/lib/api/core";
import { riskApi, resetRiskMock, setRiskMockActor } from "@/lib/api/risk";
import { POLICY_IDS } from "@/lib/api/risk/mock/fixtures";
import { claimsApi, resetClaimsMock } from "../index";
import { claimsSeed } from "../mock/fixtures";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected the call to fail");
}

const ref = (r: string) => claimsSeed().find((c) => c.ref === r)!.id;

beforeEach(() => {
  resetRiskMock();
  resetClaimsMock();
  setRiskMockActor(null);
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setRiskMockActor(null);
});

describe("claims mock", () => {
  it("lists newest first without archived ones; filters; boards by status with per-currency totals", async () => {
    const page = await claimsApi.list({});
    expect(page.items.some((c) => c.ref === "CLM-2025-0107")).toBe(false);
    expect(page.items[0]).not.toHaveProperty("events");
    expect((await claimsApi.list({ direction: "filed", open: true })).items.every((c) => c.direction === "filed" && !["settled", "rejected", "withdrawn"].includes(c.status))).toBe(true);
    expect((await claimsApi.list({ q: "viscosity" })).items.map((c) => c.ref)).toEqual(["CLM-2026-0028"]);
    expect((await claimsApi.list({ status: ["settled", "withdrawn"] })).items.length).toBe(4);
    const board = await claimsApi.board("status", {});
    expect(board.groups[0].key).toBe("draft");
    expect(board.groups.find((g) => g.key === "settled")!.totals.length).toBeGreaterThan(1);
    setRiskMockActor("demo_ops");
    expect((await fails(claimsApi.list({ include_archived: true }))).kind).toBe("forbidden");
  });

  it("derives recovered, net, base equivalent and time bar", async () => {
    const c = await claimsApi.get(ref("CLM-2026-0015"));
    expect(c.recovered).toEqual({ amount: "4000.00", currency: "USD" });
    expect(c.net).toEqual({ amount: "2400.00", currency: "USD" });
    expect(c.claimed_base).toEqual({ amount: "538368.00", currency: "INR" });
    const carrier = await claimsApi.get(ref("CLM-2026-0019"));
    expect(carrier.time_bar).not.toBeNull();
  });

  it("creates a draft (idempotent), validates, checks the policy kind", async () => {
    const body = { kind: "quality" as const, direction: "received" as const, title: "Caking in 6 bags", counterparty: { party_id: null, name: "Demo Savanna Agro Supplies Ltd", country: "KE", role: "buyer" as const }, claimed: { amount: "720", currency: "USD" }, incident_date: "2026-11-30" };
    const a = await claimsApi.create(body, { idempotencyKey: "c-1" });
    const b = await claimsApi.create(body, { idempotencyKey: "c-1" });
    expect(a.id).toBe(b.id);
    expect(a).toMatchObject({ status: "draft", version: 1, claimed: { amount: "720.00", currency: "USD" } });
    expect((await fails(claimsApi.create({ ...body, title: "" }))).fieldErrors.title).toBeDefined();
    const wrong = await fails(claimsApi.create({ ...body, kind: "credit_insurance", direction: "filed", policy_id: POLICY_IDS.open }));
    expect(wrong.code).toBe("policy_kind_mismatch");
    setRiskMockActor("demo_viewer");
    expect((await fails(claimsApi.create(body))).kind).toBe("forbidden");
  });

  it("walks draft → lodged with evidence; refuses lodging without it; 412 on stale", async () => {
    const draft = await claimsApi.get(ref("CLM-2026-0033"));
    const noEvidence = await fails(claimsApi.transition(draft.id, { to: "lodged" }, { ifMatch: etagFor(draft.version) }));
    expect(noEvidence.kind).toBe("validation");
    expect(noEvidence.fieldErrors.evidence).toBeDefined();
    const withFile = await claimsApi.addEvidence(draft.id, { kind: "photo", file: { name: "pallet7.jpg", size: 900_000, type: "image/jpeg" } });
    expect(withFile.evidence_count).toBe(1);
    expect((await fails(claimsApi.transition(draft.id, { to: "lodged" }, { ifMatch: etagFor(draft.version) }))).kind).toBe("precondition_failed");
    const lodged = await claimsApi.transition(draft.id, { to: "lodged" }, { ifMatch: etagFor(withFile.version) });
    expect(lodged.status).toBe("lodged");
    expect(lodged.events.at(-1)).toMatchObject({ from: "draft", to: "lodged" });
    expect((await fails(claimsApi.removeEvidence(draft.id, lodged.evidence[0].id))).code).toBe("evidence_locked");
    expect((await fails(claimsApi.transition(draft.id, { to: "agreed" }, { ifMatch: etagFor(lodged.version) }))).code).toBe("not_allowed");
  });

  it("evidence limits", async () => {
    const id = ref("CLM-2026-0033");
    expect((await fails(claimsApi.addEvidence(id, { kind: "photo", file: { name: "big.jpg", size: 40 * 1024 * 1024, type: "image/jpeg" } }))).fieldErrors.file).toBe("Files are up to 25 MB.");
    expect((await fails(claimsApi.addEvidence(id, { kind: "other", file: { name: "a.exe", size: 10, type: "application/x-msdownload" } }))).kind).toBe("validation");
  });

  it("agrees and settles by credit note (creates the note); archiving then answers has_dependents", async () => {
    const id = ref("CLM-2026-0029");
    let c = await claimsApi.get(id);
    c = await claimsApi.update(id, { agreed: { amount: "1800.00", currency: "USD" } }, { ifMatch: etagFor(c.version) });
    c = await claimsApi.transition(id, { to: "agreed" }, { ifMatch: etagFor(c.version) });
    expect((await fails(claimsApi.settle(id, { method: "credit_note", amount: c.agreed!, settled_on: "2026-01-01" }, { ifMatch: etagFor(c.version) }))).fieldErrors.method).toBeDefined();
    setRiskMockActor("demo_ops");
    expect((await fails(claimsApi.settle(id, { method: "insurer_payment", amount: c.agreed!, settled_on: c.created_at.slice(0, 10) }, { ifMatch: etagFor(c.version) }))).kind).toBe("forbidden");
    setRiskMockActor("demo_finance");
    const today = new Date().toISOString().slice(0, 10);
    const settled = await claimsApi.settle(id, { method: "insurer_payment", amount: c.agreed!, settled_on: today, reference: "HMI pay 7781" }, { ifMatch: etagFor(c.version) });
    expect(settled).toMatchObject({ status: "settled", settled: { amount: "1800.00", currency: "USD" } });
    expect(settled.net).toEqual({ amount: "500.00", currency: "USD" });
    setRiskMockActor(null);
    expect((await fails(claimsApi.update(id, { title: "x" }, { ifMatch: etagFor(settled.version) }))).code).toBe("not_editable");

    const mekong = await claimsApi.get(ref("CLM-2026-0024"));
    const dep = await fails(claimsApi.archive(mekong.id, { ifMatch: etagFor(mekong.version) }));
    expect(dep.kind).toBe("has_dependents");
    expect(dep.dependents[0].refs).toEqual(["CN-2026-0041"]);
    const open = await claimsApi.get(ref("CLM-2026-0031"));
    expect((await fails(claimsApi.archive(open.id, { ifMatch: etagFor(open.version) }))).code).toBe("withdraw_first");
  });

  it("a refund waits for a second finance person; the proposer can't approve it", async () => {
    const id = ref("CLM-2026-0028");
    const c = await claimsApi.get(id);
    expect(c.settlement?.approval.status).toBe("pending");
    setRiskMockActor("demo_finance");
    const same = await fails(claimsApi.decideSettlement(id, { decision: "approve" }, { ifMatch: etagFor(c.version) }));
    expect(same.code).toBe("same_person");
    setRiskMockActor(null);
    expect((await fails(claimsApi.transition(id, { to: "negotiating" }, { ifMatch: etagFor(c.version) }))).code).toBe("settlement_pending");
    const done = await claimsApi.decideSettlement(id, { decision: "approve" }, { ifMatch: etagFor(c.version) });
    expect(done).toMatchObject({ status: "settled", settlement: { approval: { status: "approved", by_name: "Asha Mehta" } } });
  });

  it("rejecting a pending payout clears it, keeps the claim agreed", async () => {
    const id = ref("CLM-2026-0028");
    const c = await claimsApi.get(id);
    expect((await fails(claimsApi.decideSettlement(id, { decision: "reject", reason: "no" }, { ifMatch: etagFor(c.version) }))).kind).toBe("validation");
    const r = await claimsApi.decideSettlement(id, { decision: "reject", reason: "Offer a credit note on the next order instead." }, { ifMatch: etagFor(c.version) });
    expect(r).toMatchObject({ status: "agreed", settlement: null });
  });

  it("records recoveries up to what was paid", async () => {
    const id = ref("CLM-2026-0015");
    expect((await fails(claimsApi.addRecovery(id, { source: "insurer", from_name: "X", amount: { amount: "2500", currency: "USD" }, received_on: "2026-11-01" }))).code).toBe("over_recovery");
    const r = await claimsApi.addRecovery(id, { source: "insurer", from_name: "Demo Harbour", amount: { amount: "2400", currency: "USD" }, received_on: "2026-11-01" }, { idempotencyKey: "r1" });
    expect(r.net).toEqual({ amount: "0.00", currency: "USD" });
  });

  it("an open claim on a policy blocks archiving the policy", async () => {
    const p = await riskApi.getPolicy(POLICY_IDS.credit);
    expect(p.open_claims_count).toBe(1);
    const err = await fails(riskApi.archivePolicy(p.id, { ifMatch: etagFor(p.version) }));
    expect(err.dependents.map((d) => d.subject_type)).toContain("claim");
  });
});
