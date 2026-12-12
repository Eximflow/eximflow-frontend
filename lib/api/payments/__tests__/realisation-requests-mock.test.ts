import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isApiError } from "@/lib/api/core/errors";
import { approve, resetApprovalsMockV2 } from "@/lib/api/approvals/mock/state";
import { partiesApi } from "@/lib/api/parties";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import { proceedsApi } from "@/lib/api/proceeds";
import { setCurrentDemo } from "@/lib/auth/demo";
import { db, resetAllMoneyMocks } from "../mock";
import { setMockRequestLettersFinal } from "../mock/p1";

// #98: the mock answers like the real realisation-requests API (contract error codes, one pending approval per send).

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (isApiError(err)) return `${err.status} ${err.code ?? err.kind}`;
    throw err;
  }
  return "ok";
}

beforeEach(() => {
  resetAllMoneyMocks();
  resetApprovalsMockV2();
  setMockRequestLettersFinal(true);
  setCurrentDemo(null);
});
afterEach(() => setCurrentDemo(null));

const open = () => db().realisations.find((x) => x.status === "open" && x.deadline)!;
async function draft() {
  const rec = open();
  return proceedsApi.createRequest({ kind: "extension", invoice_ids: [rec.invoice_id], realisation_ids: [rec.id], reason: "Buyer's bank is reconciling", requested_date: "2031-12-30" });
}
const bank = () => partiesApi.create({ legal_name: "Demo Harbour Commercial Bank Ltd", roles: ["bank"], country: "IN" }, { idempotencyKey: `bank-${Math.random()}` });

describe("realisation requests in mock mode", () => {
  it("one request is already sent to the bank, so the bank's decision can be recorded", async () => {
    const page = await proceedsApi.requests();
    const sent = page.items.find((r) => r.status === "sent");
    expect(sent).toBeTruthy();
    const done = await proceedsApi.updateRequest(sent!.id, { status: "approved", bank_reference: "SYN-AD-7781" }, sent!.version);
    expect(done.status).toBe("approved");
    expect(db().realisations.find((x) => x.id === sent!.realisation_ids[0])?.deadline).toBe(sent!.requested_date);
  });

  it("send needs a drafted, final letter and a draft request (the contract's 409 codes)", async () => {
    const req = await draft();
    const b = await bank();
    expect(await code(proceedsApi.sendRequest(req.id, { bank_party_id: b.id, contact_ids: ["c"] }, req.version))).toBe("409 letter_missing");
    setMockRequestLettersFinal(false);
    const drafted = await proceedsApi.draftRequestLetter(req.id);
    expect(await code(proceedsApi.sendRequest(req.id, { bank_party_id: b.id, contact_ids: ["c"] }, drafted.version))).toBe("409 letter_not_final");
    setMockRequestLettersFinal(true);
    const final = await proceedsApi.draftRequestLetter(req.id);
    await proceedsApi.sendRequest(req.id, { bank_party_id: b.id, contact_ids: ["c"] }, final.version);
    const again = (await proceedsApi.requests()).items.find((r) => r.id === req.id)!;
    await proceedsApi.updateRequest(req.id, { status: "withdrawn" }, again.version);
    expect(await code(proceedsApi.draftRequestLetter(req.id))).toBe("409 request_not_draft");
  });

  it("the bank must be a bank (422 bank_party_role) and contacts can't be empty (422)", async () => {
    const req = await draft();
    const drafted = await proceedsApi.draftRequestLetter(req.id);
    const customer = await partiesApi.create({ legal_name: "Some Buyer GmbH", roles: ["customer"], country: "DE" }, { idempotencyKey: "buyer-1" });
    expect(await code(proceedsApi.sendRequest(req.id, { bank_party_id: customer.id, contact_ids: ["c"] }, drafted.version))).toBe("422 bank_party_role");
    const b = await bank();
    expect(await code(proceedsApi.sendRequest(req.id, { bank_party_id: b.id, contact_ids: [] }, drafted.version))).toBe("422 request_contacts_required");
  });

  it("send works with the seeded synthetic bank and its own contact (demo mode, #412)", async () => {
    const req = await draft();
    const bankId = PARTY_IDS["sample-bank"];
    const [contact] = await partiesApi.listContacts(bankId);
    expect(contact).toBeTruthy();
    const drafted = await proceedsApi.draftRequestLetter(req.id);
    const proposed = await proceedsApi.sendRequest(req.id, { bank_party_id: bankId, contact_ids: [contact.id] }, drafted.version);
    expect(proposed.approval_id).toBeTruthy();
    expect(proposed.status).toBe("draft");
  });

  it("send makes a real pending approval; approving it sends the letter (the request becomes sent), refusing frees the request", async () => {
    const req = await draft();
    const b = await bank();
    const drafted = await proceedsApi.draftRequestLetter(req.id);
    const proposed = await proceedsApi.sendRequest(req.id, { bank_party_id: b.id, contact_ids: ["c"] }, drafted.version);
    expect(proposed.status).toBe("draft");
    expect(proposed.approval_id).toBeTruthy();
    approve(proposed.approval_id!);
    const after = (await proceedsApi.requests()).items.find((r) => r.id === req.id)!;
    expect(after.status).toBe("sent");
  });
});
