import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { PARTY, docId, sid, uid } from "@/lib/api/customs/directory";
import { todayIso } from "@/lib/api/customs/mock-support";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { lcMock } from "@/lib/api/lc/mock";
import { resetTradeFinanceDb } from "@/lib/api/lc/mock-db";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SUBMISSION_IDS } from "../fixtures";
import { bankSubmissionsMock as api } from "../mock";
import type { BankSubmissionCreateInput } from "../types";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}

const TODAY = todayIso();
const USD = uid("acct:harbour:usd");

function lcBill(o: Partial<BankSubmissionCreateInput> = {}): BankSubmissionCreateInput {
  return { route: "lc", lc_id: LC_IDS.alNoor, bank_id: PARTY["harbour-bank"], credit_account_id: USD, currency: "USD", amount: "10000.00", shipment_ids: [sid("sh", 2)], documents: [], ...o };
}

beforeEach(() => {
  resetTradeFinanceDb();
  setCurrentDemo(null);
});
afterEach(() => setCurrentDemo(null));

describe("bank submissions: reads", () => {
  it("lists with names, refs, counts and the overdue filter", async () => {
    const all = await api.list({});
    expect(all.items).toHaveLength(9);
    const overdue = await api.list({ overdue: true });
    expect(overdue.items.map((s) => s.ref)).toEqual(["BS-26-0004"]);
    expect(overdue.items[0]).toMatchObject({ overdue: true, drawee_name: "Demo Teintures SAS", bank_name: "Demo Harbour Bank Ltd, Fort branch, Mumbai" });
    expect(overdue.items[0].days_to_maturity).toBe(-12);
    expect((await api.list({ lc_id: LC_IDS.alNoor })).items.map((s) => s.ref).sort()).toEqual(["BS-26-0011", "BS-26-0015"]);
    expect((await api.list({ route: "dp" })).items.map((s) => s.ref).sort()).toEqual(["BS-26-0009", "BS-26-0013"]);
  });

  it("reads a bill with its documents, discrepancies and moves", async () => {
    const s = await api.get(SUBMISSION_IDS.alNoor);
    expect(s).toMatchObject({ lc_number: "GPB/ILC/26/04417", open_discrepancies: 1, transitions: ["settled", "refused"] });
    expect(s.documents!.map((d) => d.document_type_code)).toEqual(["CI", "BL", "PL", "COO", "DRAFT"]);
    expect(s.shipments).toEqual([{ shipment_id: sid("sh", 1), ref: "EXP-0418" }]);
    expect(s.warnings).toEqual([]);
  });
});

describe("bank submissions: create (BNK-02)", () => {
  it("creates a draft under an LC within its balance", async () => {
    const s = await api.create(lcBill({ documents: [{ document_id: docId(1, "CI"), originals: 3 }] }));
    expect(s).toMatchObject({ status: "draft", ref: "BS-26-0017", transitions: ["submitted", "cancelled"] });
    // A draft isn't drawn yet.
    expect((await lcMock.get(LC_IDS.alNoor)).balance).toBe("72708.75");
  });

  it("refuses bills that don't fit the LC", async () => {
    expect((await fails(api.create(lcBill({ amount: "72708.76" })))).problem.details).toMatchObject({ code: "lc_amount_exceeded", available: "72708.75" });
    expect((await fails(api.create(lcBill({ currency: "EUR" })))).code).toBe("lc_currency");
    expect((await fails(api.create(lcBill({ lc_id: LC_IDS.alNoorOld })))).code).toBe("lc_closed");
    expect((await fails(api.create(lcBill({ lc_id: null })))).code).toBe("lc_required");
  });

  it("checks the parties, account, shipments and documents", async () => {
    expect((await fails(api.create(lcBill({ bank_id: PARTY["mundra-cha"] })))).code).toBe("bank_role");
    expect((await fails(api.create(lcBill({ bank_id: uid("nobody") })))).code).toBe("bank_not_found");
    expect((await fails(api.create(lcBill({ credit_account_id: uid("acct:old") })))).code).toBe("account_not_found");
    expect((await fails(api.create(lcBill({ shipment_ids: [sid("sh", 16)] })))).code).toBe("shipment_not_found");
    expect((await fails(api.create(lcBill({ documents: [{ document_id: docId(1, "CI") }, { document_id: docId(1, "CI") }] })))).code).toBe("document_twice");
    expect((await fails(api.create(lcBill({ documents: [{ document_id: uid("nodoc") }] })))).code).toBe("document_not_found");
  });
});

describe("bank submissions: moves", () => {
  it("submits with a date and the bank's reference, which draws on the LC", async () => {
    const draft = await api.get(SUBMISSION_IDS.alNoorDraft);
    expect((await fails(api.transition(draft.id, { to: "submitted" }, draft.version))).code).toBe("date_required");
    const sub = await api.transition(draft.id, { to: "submitted", date: TODAY, reference: "FBN/MUM/26/004431" }, draft.version);
    expect(sub).toMatchObject({ status: "submitted", submitted_on: TODAY, bank_reference: "FBN/MUM/26/004431" });
    expect((await lcMock.get(LC_IDS.alNoor)).balance).toBe("9483.75");
  });

  it("won't settle while a discrepancy is open, then settles short", async () => {
    const s = await api.get(SUBMISSION_IDS.alNoor);
    expect((await fails(api.transition(s.id, { to: "settled", date: TODAY }, s.version))).code).toBe("open_discrepancies");
    const d = s.discrepancies![0];
    await api.updateDiscrepancy(s.id, d.id, { status: "waived", resolution_note: "Applicant waived." }, d.version);
    const settled = await api.transition(s.id, { to: "settled", date: TODAY, amount: "126375.00" }, s.version);
    expect(settled).toMatchObject({ status: "settled", settled_amount: "126375.00", transitions: [] });
    expect((await lcMock.utilisation(LC_IDS.alNoor)).settled_amount).toBe("126375.00");
  });

  it("refuses with a reason only, never to accepted, never from a terminal status", async () => {
    const s = await api.get(SUBMISSION_IDS.savannah);
    expect((await fails(api.transition(s.id, { to: "refused" }, s.version))).code).toBe("reason_required");
    const refused = await api.transition(s.id, { to: "refused", reason: "Buyer didn't take up the documents." }, s.version);
    expect(refused.status_reason).toBe("Buyer didn't take up the documents.");
    expect((await fails(api.transition(s.id, { to: "settled", date: TODAY }, refused.version))).code).toBe("illegal_transition");
    expect((await fails(api.transition(s.id, { to: "settled", date: "2099-01-01" }, refused.version))).kind).toBe("conflict");
    expect((await fails(api.transition(s.id, { to: "cancelled", reason: "x" }, s.version))).kind).toBe("precondition_failed");
  });

  it("accepts usance bills only, with maturity", async () => {
    const lyon = await api.get(SUBMISSION_IDS.lyon);
    const accepted = await api.accept(lyon.id, { date: TODAY, maturity: "2027-01-30", ref: "BDR-ACC-1" }, lyon.version);
    expect(accepted).toMatchObject({ status: "accepted", maturity_date: "2027-01-30", acceptance_ref: "BDR-ACC-1", overdue: false });
    const savannah = await api.get(SUBMISSION_IDS.savannah);
    expect((await fails(api.accept(savannah.id, { date: TODAY, maturity: TODAY }, savannah.version))).code).toBe("acceptance_not_applicable");
  });
});

describe("bank submissions: edits and discrepancies", () => {
  it("locks the terms once with the bank", async () => {
    const s = await api.get(SUBMISSION_IDS.lyon);
    const err = await fails(api.update(s.id, { amount: "1.00", notes: "x" }, s.version));
    expect(err.problem.details).toMatchObject({ code: "submission_locked", fields: ["amount"] });
    const ok = await api.update(s.id, { notes: "Chased the collecting bank." }, s.version);
    expect(ok.notes).toBe("Chased the collecting bank.");
    expect(ok.version).toBe(s.version + 1);
  });

  it("drafts take every term, and an LC draft's amount is checked again", async () => {
    const d = await api.get(SUBMISSION_IDS.alNoorDraft);
    expect((await fails(api.update(d.id, { amount: "80000.00" }, d.version))).code).toBe("lc_amount_exceeded");
    const ok = await api.update(d.id, { amount: "63000.00", shipment_ids: [sid("sh", 2)] }, d.version);
    expect(ok.amount).toBe("63000.00");
    expect((await fails(api.update(d.id, { bank_id: null }, ok.version))).code).toBe("field_required");
  });

  it("records discrepancies once presented and resolves them", async () => {
    expect((await fails(api.addDiscrepancy(SUBMISSION_IDS.alNoorDraft, { description: "x", raised_on: TODAY }))).code).toBe("not_presented");
    const lyon = await api.get(SUBMISSION_IDS.lyon);
    expect((await fails(api.addDiscrepancy(lyon.id, { description: "x", raised_on: "2000-01-01" }))).code).toBe("discrepancy_before_submission");
    expect((await fails(api.addDiscrepancy(lyon.id, { description: "x", raised_on: TODAY, fee_amount: "50" }))).code).toBe("fee_currency");
    const d = await api.addDiscrepancy(lyon.id, { description: "Invoice unsigned", document_type_code: "CI", raised_on: TODAY, fee_amount: "50", fee_currency: "EUR" });
    expect(d).toMatchObject({ status: "open", fee_amount: "50", version: 1 });
    const sought = await api.updateDiscrepancy(lyon.id, d.id, { status: "waiver_sought" }, 1);
    expect(sought.resolved_on).toBeNull();
    const corrected = await api.updateDiscrepancy(lyon.id, d.id, { status: "corrected", resolution_note: "Signed invoice sent" }, sought.version);
    expect(corrected).toMatchObject({ status: "corrected", resolved_on: TODAY });
    expect((await fails(api.updateDiscrepancy(lyon.id, d.id, { resolution_note: "again" }, corrected.version))).code).toBe("discrepancy_resolved");
    expect((await fails(api.updateDiscrepancy(lyon.id, d.id, { resolution_note: "x" }, 1))).kind).toBe("precondition_failed");
  });
});

describe("bank submissions: permissions", () => {
  it("finance can write bills; a viewer can't", async () => {
    setCurrentDemo("demo_finance");
    expect((await api.create(lcBill())).status).toBe("draft");
    setCurrentDemo("demo_viewer");
    expect((await fails(api.create(lcBill()))).kind).toBe("forbidden");
  });
});

describe("bank facilities (MOCK endpoints)", () => {
  it("lists facilities with drawn, available and drawdown status", async () => {
    const { items } = await api.facilities();
    const pcfc = items.find((f) => f.kind === "pre_shipment_fc")!;
    expect(pcfc).toMatchObject({ limit_amount: "500000.00", drawn_amount: "255000.00", available_amount: "245000.00", utilised_pct: "51.00" });
    expect(pcfc.drawdowns.map((d) => d.status).sort()).toEqual(["outstanding", "outstanding", "overdue", "repaid"]);
  });

  it("draws within the limit, repays, and archives only when clear", async () => {
    setCurrentDemo("demo_finance");
    const { items } = await api.facilities();
    const fbd = items.find((f) => f.kind === "bill_discounting")!;
    expect((await fails(api.addDrawdown(fbd.id, { amount: "152000.01", drawn_on: TODAY }))).code).toBe("facility_limit_exceeded");
    const after = await api.addDrawdown(fbd.id, { amount: "52000.00", drawn_on: TODAY, reference: "BS-26-0012" });
    expect(after.available_amount).toBe("100000.00");
    expect(after.drawdowns[0].due_on).not.toBeNull();
    expect((await fails(api.archiveFacility(fbd.id, after.version))).code).toBe("facility_has_outstanding");
    let f = after;
    for (const d of after.drawdowns.filter((x) => !x.repaid_on)) f = await api.repayDrawdown(fbd.id, d.id, { repaid_on: TODAY });
    await api.archiveFacility(fbd.id, f.version);
    expect((await api.facilities()).items.some((x) => x.id === fbd.id)).toBe(false);
    setCurrentDemo("demo_ops");
    expect((await fails(api.createFacility({ bank_id: PARTY["harbour-bank"], kind: "overdraft", name: "OD", currency: "INR", limit_amount: "100" }))).kind).toBe("forbidden");
  });
});

describe("bank facilities: mock keeps the server's other rules", () => {
  it("refuses a due date before the draw date even with allow_excess, and locks the currency once drawn", async () => {
    setCurrentDemo("demo_finance");
    const { items } = await api.facilities();
    const f = items.find((x) => x.kind === "pre_shipment_fc")!;
    expect((await fails(api.addDrawdown(f.id, { amount: "900000", drawn_on: TODAY, due_on: "2000-01-01", allow_excess: true }))).code).toBe("due_before_drawn");
    expect((await fails(api.updateFacility(f.id, { currency: "EUR" }, f.version))).code).toBe("currency_locked");
  });
});

