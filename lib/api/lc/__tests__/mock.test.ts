import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError, ConflictError } from "@/lib/api/core/errors";
import { callOp } from "@/lib/api/core/ops";
import { SHIPMENT_BY_REF, sid } from "@/lib/api/customs/directory";
import { setCurrentDemo } from "@/lib/auth/demo";
import { subscribeMockStream } from "@/lib/api/stream/mock";
import type { StreamEvent } from "@/lib/api/stream/types";
import { lettersOfCreditApi } from "../adapter";
import { LC_IDS, isoDay, mt700Text } from "../fixtures";
import { lcMock } from "../mock";
import { db, resetTradeFinanceDb } from "../mock-db";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}

const NEW_MT700 = [":20:KEB-26-77001", ":31C:261201", ":31D:270301KENYA", ":32B:USD50000,", ":43P:NOT ALLOWED", ":43T:NOT ALLOWED", ":44C:270201", ":46A:+COMMERCIAL INVOICE IN 3 ORIGINALS\n+INSPECTION CERTIFICATE COUNTERSIGNED BY APPLICANT", ":47A:+SHIPMENT ON VESSEL NOT OLDER THAN 15 YEARS", ":48:21 DAYS"].join("\n");

beforeEach(() => {
  resetTradeFinanceDb();
  setCurrentDemo(null);
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("letters of credit: reads", () => {
  it("lists newest first, filters by status and shipment, pages by cursor", async () => {
    const all = await lcMock.list({});
    expect(all.items).toHaveLength(9);
    expect(all.items[0].lc_number).toBe("RHB-IMP-2026-77310");
    expect((await lcMock.list({ status: "accepted" })).items.map((l) => l.lc_number).sort()).toEqual(["GPB/ILC/26/04417", "SCB-ILC-889214"]);
    expect((await lcMock.list({ shipment_id: SHIPMENT_BY_REF["EXP-0418"] })).items.map((l) => l.lc_number)).toEqual(["GPB/ILC/26/04417"]);
    const page = await lcMock.list({ limit: 4 });
    expect(page.next_cursor).toBe("4");
    expect((await lcMock.list({ limit: 4, cursor: page.next_cursor })).items).toHaveLength(4);
  });

  it("returns the record with utilisation, links and the moves it can make", async () => {
    const lc = await lcMock.get(LC_IDS.alNoor);
    expect(lc.amount).toBe("189675.00");
    expect(lc.utilised_amount).toBe("126450.00");
    expect(lc.balance).toBe("72708.75");
    expect(lc.links!.map((l) => l.ref)).toEqual(["SO-26-0038", "EXP-0418", "EXP-0431"]);
    expect(lc.transitions).toContain("utilized");
    expect(lc.transitions).not.toContain("closed");
    expect(lc.days_to_expiry).toBe(35);
    const expired = await lcMock.get(LC_IDS.southernCross);
    expect(expired.transitions).toContain("expired");
  });

  it("answers utilisation with drawings", async () => {
    const u = await lcMock.utilisation(LC_IDS.alNoor);
    expect(u).toMatchObject({ maximum_amount: "199158.75", drawn_amount: "126450.00", balance: "72708.75", utilised_pct: "66.67" });
    expect(u.drawings.map((d) => [d.ref, d.status, d.counts_as_drawn])).toEqual([
      ["BS-26-0011", "forwarded", true],
      ["BS-26-0015", "draft", false],
    ]);
  });

  it("404s an unknown LC", async () => {
    expect((await fails(lcMock.get("nope"))).kind).toBe("not_found");
  });
});

describe("letters of credit: create (LC-02)", () => {
  it("parses a pasted MT700, links the shipment and tells other screens", async () => {
    const events: StreamEvent[] = [];
    const off = subscribeMockStream((e) => events.push(e));
    const lc = await lcMock.create({ role: "beneficiary", mt700: NEW_MT700, shipment_id: sid("sh", 15) });
    off();
    expect(lc).toMatchObject({ lc_number: "KEB-26-77001", currency: "USD", amount: "50000", source: "mt700", status: "received", expiry_date: "2027-03-01" });
    expect(lc.documents!.map((d) => [d.document_type_code, d.is_risky])).toEqual([
      ["CI", false],
      ["INSP", true],
    ]);
    expect(lc.conditions![0].kind).toBe("vessel_age");
    expect(lc.links!.map((l) => l.ref)).toEqual(["EXP-0435"]);
    expect(events.find((e) => e.type === "letter_of_credit.received")?.payload).toMatchObject({ risky_clauses: 2, source: "mt700" });
  });

  it("enters terms by hand, with the required ones", async () => {
    const lc = await lcMock.create({ role: "beneficiary", lc_number: "MAN-1", expiry_date: isoDay(60), currency: "EUR", amount: 1000, documents_required_text: "1. INVOICE\n2. PACKING LIST" });
    expect(lc).toMatchObject({ source: "manual", amount: "1000", presentation_days: 21 });
    expect(lc.documents!.map((d) => d.document_type_code)).toEqual(["CI", "PL"]);
    const missing = await fails(lcMock.create({ role: "beneficiary", lc_number: "MAN-2", currency: "EUR", amount: 1 }));
    expect(missing.code).toBe("field_required");
  });

  it("refuses both sources, unreadable text, a taken number and dates after expiry", async () => {
    expect((await fails(lcMock.create({ role: "beneficiary", mt700: NEW_MT700, lc_number: "X" }))).code).toBe("mt700_and_terms");
    const unreadable = await fails(lcMock.create({ role: "beneficiary", mt700: "not swift" }));
    expect(unreadable.kind).toBe("validation");
    expect(unreadable.message).toMatch(/couldn't read this MT700/);
    expect((await fails(lcMock.create({ role: "beneficiary", mt700: mt700Text({ number: "GPB/ILC/26/04417", issueDays: 0, expiryDays: 30, expiryPlace: "X", issuingBank: "B", applicant: "A", amount: "1,", currency: "USD", availableWith: "ANY", partial: "ALLOWED", tranship: "ALLOWED", pol: "A", pod: "B", goods: "G", docs: ["INVOICE"], conditions: ["NONE"], charges: "C", confirmation: "WITHOUT" }) }))).kind).toBe("conflict");
    expect((await fails(lcMock.create({ role: "beneficiary", lc_number: "D-1", expiry_date: "2027-01-01", latest_shipment_date: "2027-02-01", currency: "USD", amount: "5" }))).code).toBe("lc_dates");
    expect((await fails(lcMock.create({ role: "beneficiary", mt700: NEW_MT700, sales_order_id: "nope" }))).code).toBe("link_target_not_found");
  });
});

describe("letters of credit: terms and status", () => {
  it("edits terms with If-Match; a stale version is a 412", async () => {
    const lc = await lcMock.get(LC_IDS.paulista);
    const saved = await lcMock.update(lc.id, { port_of_loading: "TUTICORIN, INDIA" }, lc.version);
    expect(saved.version).toBe(lc.version + 1);
    const stale = await fails(lcMock.update(lc.id, { charges: "X" }, lc.version));
    expect(stale).toBeInstanceOf(ConflictError);
    expect((stale as ConflictError).serverVersion).toBe(lc.version + 1);
  });

  it("re-splits clauses when 46A changes and the decisions on them go stale", async () => {
    const before = await lcMock.scrutiny(LC_IDS.alNoor);
    expect(before.complete).toBe(true);
    const lc = await lcMock.get(LC_IDS.alNoor);
    const saved = await lcMock.update(lc.id, { documents_required_text: "+SIGNED COMMERCIAL INVOICE IN 4 ORIGINALS\n+PACKING LIST" }, lc.version);
    expect(saved.documents!.map((d) => d.document_type_code)).toEqual(["CI", "PL"]);
    const after = await lcMock.scrutiny(LC_IDS.alNoor);
    expect(after.items.find((i) => i.clause_key === "46A.1")!.stale).toBe(true);
    expect(after.items.find((i) => i.clause_key === "46A.2")!.stale).toBe(true);
    expect(after.complete).toBe(false);
  });

  it("can't remove required terms or edit an ended LC", async () => {
    const lc = await lcMock.get(LC_IDS.paulista);
    expect((await fails(lcMock.update(lc.id, { amount: null }, lc.version))).code).toBe("field_required");
    const closed = await lcMock.get(LC_IDS.alNoorOld);
    expect((await fails(lcMock.update(closed.id, { charges: "X" }, closed.version))).code).toBe("lc_closed");
  });

  it("cancelling with live bills lists them as dependents", async () => {
    const lc = await lcMock.get(LC_IDS.alNoor);
    const err = await fails(lcMock.transition(lc.id, { to: "cancelled", reason: "buyer asked" }, lc.version));
    expect(err.kind).toBe("has_dependents");
    expect(err.dependents[0]).toMatchObject({ subject_type: "bank_submission", count: 2, refs: ["BS-26-0011", "BS-26-0015"] });
    expect((await fails(lcMock.transition(lc.id, { to: "closed" }, lc.version))).code).toBe("open_drawings");
    expect((await fails(lcMock.transition(lc.id, { to: "expired" }, lc.version))).code).toBe("not_expired");
  });

  it("expires an LC past its expiry, then closes it", async () => {
    const lc = await lcMock.get(LC_IDS.southernCross);
    const expired = await lcMock.transition(lc.id, { to: "expired" }, lc.version);
    expect(expired.status).toBe("expired");
    expect(expired.transitions).toEqual(["closed"]);
    expect((await fails(lcMock.transition(lc.id, { to: "accepted" }, expired.version))).code).toBe("illegal_transition");
    expect((await lcMock.transition(lc.id, { to: "closed" }, expired.version)).status).toBe("closed");
  });
});

describe("letters of credit: scrutiny (LC-03c)", () => {
  it("saves decisions, bumps the scrutiny version and keeps unchanged ones' authors", async () => {
    const s = await lcMock.scrutiny(LC_IDS.busan);
    expect(s.summary).toMatchObject({ amend: 3, ok: 2, stale: 1 });
    const kept = s.items.filter((i) => i.decision && !i.stale).map((i) => ({ clause_key: i.clause_key, decision: i.decision!, comment: i.comment, proposed_text: i.proposed_text }));
    const saved = await lcMock.saveScrutiny(LC_IDS.busan, { items: [...kept, { clause_key: "47A.1", decision: "accept_risk", comment: "Carrier fleet is under 10 years." }] }, s.version);
    expect(saved.version).toBe(s.version + 1);
    expect(saved.summary).toMatchObject({ accept_risk: 1, amend: 3, ok: 2, stale: 0 });
    expect(saved.items.find((i) => i.clause_key === "32B")!.decided_at).toBe(s.items.find((i) => i.clause_key === "32B")!.decided_at);
    expect((await fails(lcMock.saveScrutiny(LC_IDS.busan, { items: [] }, s.version))).kind).toBe("precondition_failed");
  });

  it("refuses unknown clauses, duplicates and decisions without their words", async () => {
    const v = (await lcMock.scrutiny(LC_IDS.busan)).version;
    expect((await fails(lcMock.saveScrutiny(LC_IDS.busan, { items: [{ clause_key: "99X", decision: "ok" }] }, v))).problem.details).toMatchObject({ code: "clause_unknown", clause_keys: ["99X"] });
    expect((await fails(lcMock.saveScrutiny(LC_IDS.busan, { items: [{ clause_key: "32B", decision: "ok" }, { clause_key: "32b", decision: "ok" }] }, v))).code).toBe("clause_twice");
    expect((await fails(lcMock.saveScrutiny(LC_IDS.busan, { items: [{ clause_key: "43T", decision: "amend" }] }, v))).code).toBe("amend_needs_wording");
    expect((await fails(lcMock.saveScrutiny(LC_IDS.busan, { items: [{ clause_key: "43T", decision: "accept_risk" }] }, v))).code).toBe("risk_needs_comment");
  });
});

describe("letters of credit: amendments (LC-05)", () => {
  it("records an MT707, accepts it onto the terms, and refuses a second decision", async () => {
    const list = await lcMock.amendments(LC_IDS.veldhuis);
    const pending = list.find((a) => a.status === "pending")!;
    expect(pending.changes).toHaveProperty("latest_shipment_date");
    expect(pending.unsupported_tags).toEqual(["47B"]);
    const before = await lcMock.get(LC_IDS.veldhuis);
    const decided = await lcMock.acceptAmendment(LC_IDS.veldhuis, pending.id, "Agreed with the buyer.");
    expect(decided.status).toBe("accepted");
    const after = await lcMock.get(LC_IDS.veldhuis);
    expect(after.latest_shipment_date).toBe(pending.changes.latest_shipment_date.to);
    expect(after.expiry_date).toBe(pending.changes.expiry_date.to);
    expect(after.version).toBe(before.version + 1);
    expect((await fails(lcMock.rejectAmendment(LC_IDS.veldhuis, pending.id))).kind).toBe("conflict");
  });

  it("numbers amendments, refuses empty and duplicate ones", async () => {
    const a = await lcMock.addAmendment(LC_IDS.paulista, { mt707: `:20:BPC\n:31E:${isoDay(40).slice(2).replace(/-/g, "")}` });
    expect(a.amendment_no).toBe(1);
    expect((await fails(lcMock.addAmendment(LC_IDS.paulista, { mt707: ":20:BPC\n:26E:1\n:49:CONFIRM" }))).kind).toBe("conflict");
    const lc = await lcMock.get(LC_IDS.paulista);
    expect((await fails(lcMock.addAmendment(LC_IDS.paulista, { mt707: `:20:BPC\n:43T:${lc.transhipment_text}` }))).message).toMatch(/changes nothing/);
    expect(lc.amendment_count).toBe(1);
  });
});

describe("letters of credit: links (LC-06)", () => {
  it("links, refuses duplicates, and won't unlink a shipment a live bill covers", async () => {
    const link = await lcMock.link(LC_IDS.paulista, { subject_type: "sales_order", subject_id: sid("so", 9) });
    expect(link.ref).toBe("SO-26-0047");
    expect((await fails(lcMock.link(LC_IDS.paulista, { subject_type: "sales_order", subject_id: sid("so", 9) }))).code).toBe("link_exists");
    await lcMock.unlink(LC_IDS.paulista, link.id!);
    expect((await lcMock.get(LC_IDS.paulista)).links!.map((l) => l.ref)).toEqual(["EXP-0435"]);
    const alNoor = await lcMock.get(LC_IDS.alNoor);
    const covered = alNoor.links!.find((l) => l.ref === "EXP-0418")!;
    const err = await fails(lcMock.unlink(LC_IDS.alNoor, covered.id!));
    expect(err.kind).toBe("has_dependents");
    expect(err.dependents[0].refs).toEqual(["BS-26-0011"]);
  });
});

describe("letters of credit: permissions and the operation layer", () => {
  it("a viewer reads but can't write", async () => {
    setCurrentDemo("demo_viewer");
    expect((await lcMock.list({})).items.length).toBeGreaterThan(0);
    expect((await fails(lcMock.create({ role: "beneficiary", mt700: NEW_MT700 }))).kind).toBe("forbidden");
  });

  it("serves the typed operations in mock mode, requiring If-Match on writes", async () => {
    setApiMode("mock");
    void lettersOfCreditApi; // registers the operations
    const lc = await callOp("get_letter_of_credit", { path: { letter_of_credit_id: LC_IDS.paulista } });
    expect(lc.lc_number).toBe("BPC-0047712-26");
    const err = await fails(callOp("update_letter_of_credit", { path: { letter_of_credit_id: lc.id }, body: { charges: "X" } }));
    expect(err.kind).toBe("precondition_required");
    const ok = await callOp("update_letter_of_credit", { path: { letter_of_credit_id: lc.id }, body: { charges: "X" }, ifMatch: `W/"${lc.version}"` });
    expect(ok.charges).toBe("X");
    expect(db.lcs.find((r) => r.lc.id === lc.id)!.lc.charges).toBe("X");
  });
});
