import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { CLOSED_BATCH_ID, OPEN_BATCH_ID } from "../fixtures";
import { acceptProposal, changedValues, decideProposals, editProposal, MAX_DECIDE, missingAcceptPermission, proposalName, proposalsMock, registerOnboardingImportMockOps, registerProposalsMockOps, rejectProposal, type OnboardingProposal } from "..";

const asRole = (role: "owner" | "admin" | "viewer") => setMockActor({ role });

/** Two polls finish the Tally file: the open batch then has 8 parties, 4 products and one of each other kind. */
async function readEverything(): Promise<void> {
  for (let i = 0; i < 2; i++) await callOp("list_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID } });
}
const list = async (importId: string, query: Record<string, unknown> = {}) => (await callOp("list_onboarding_proposals", { path: { onboarding_import_id: importId }, query: { limit: 200, ...query } })).items;
const named = async (importId: string, name: string, query: Record<string, unknown> = {}) => (await list(importId, query)).find((p) => proposalName(p) === name)!;

beforeEach(async () => {
  resetSetupMocks();
  registerOnboardingImportMockOps();
  registerProposalsMockOps();
});
afterEach(() => {
  setMockActor(null);
  registerOnboardingImportMockOps();
  registerProposalsMockOps();
});

describe("onboarding import proposals: operations", () => {
  it("ac3_patch_sends_changed_fields_with_if_match: only changed fields go up (null clears) with If-Match, and the re-validated proposal comes back", async () => {
    await readEverything();
    const sent: unknown[] = [];
    defineMockOp("edit_onboarding_proposal", (init) => {
      sent.push({ body: init.body, ifMatch: init.ifMatch });
      return proposalsMock.edit(init.path!.onboarding_import_id, init.path!.proposal_id, init.body?.values, init.ifMatch);
    });
    const p = await named(OPEN_BATCH_ID, "Demo Northwind GmbH");
    const draft = { ...p.values, city: "Bremen", email: "", legal_name: p.values.legal_name! };
    const values = changedValues(p, draft);
    expect(values).toEqual({ city: "Bremen", email: null });
    const next = await editProposal(p, values);
    expect(sent).toEqual([{ body: { values: { city: "Bremen", email: null } }, ifMatch: 'W/"1"' }]);
    expect(next).toMatchObject({ id: p.id, version: 2, edited_fields: ["city", "email"] });
    expect(next.values.city).toBe("Bremen");
    expect(next.values.email).toBeUndefined();
    // the same version again is stale; no version at all is a 428
    await expect(editProposal(p, { city: "Kiel" })).rejects.toMatchObject({ status: 412 });
    await expect(callOp("edit_onboarding_proposal", { path: { onboarding_import_id: OPEN_BATCH_ID, proposal_id: p.id }, body: { values: { city: "Kiel" } } })).rejects.toMatchObject({ status: 428 });
    // masked values are never sent back
    expect(changedValues({ values: { iban: "•••• 1234" } }, { iban: "DE00" }, new Set(["iban"]))).toEqual({});
    // the body is validated before the record is looked at: an empty edit is a 422 even without If-Match
    await expect(callOp("edit_onboarding_proposal", { path: { onboarding_import_id: OPEN_BATCH_ID, proposal_id: p.id }, body: { values: {} } })).rejects.toMatchObject({ status: 422 });
    // field confidence is the reading's, not the person's: an edit leaves it as the backend does
    expect(next.field_confidence).toEqual(p.field_confidence);
    // the backend's checks, in its order: unknown field, then too long
    await expect(editProposal(next, { colour: "red", city: "x".repeat(2001) })).rejects.toMatchObject({ status: 422, code: "field_unknown" });
    await expect(editProposal(next, { city: "x".repeat(2001) })).rejects.toMatchObject({ status: 422, code: "value_too_long" });
    // clearing a required field is accepted and shows up as a re-validated error
    const cleared = await editProposal(next, { country: null });
    expect(cleared.errors).toEqual([{ field: "country", code: "required", message: "Country is missing." }]);
    // a warning about an edited field is gone
    const terms = await editProposal(cleared, { payment_terms_days: "45" });
    expect(terms.warnings).toEqual([]);
  });

  it("ac4_accept_as_new_and_reject: accept creates, a duplicate links (as_new false) or is added as new (as_new true), reject is final, and the checks run in the backend's order", async () => {
    await readEverything();
    const bodies: unknown[] = [];
    defineMockOp("accept_onboarding_proposal", (init) => {
      bodies.push({ body: init.body, ifMatch: init.ifMatch });
      return proposalsMock.accept(init.path!.onboarding_import_id, init.path!.proposal_id, init.body?.as_new, init.ifMatch);
    });
    const north = await named(OPEN_BATCH_ID, "Demo Northwind GmbH");
    const created = await acceptProposal(north);
    expect(created).toMatchObject({ status: "created", version: 2, created_record: { type: "party", label: "Demo Northwind GmbH" } });
    // decided comes before the version check: an old If-Match is still a 409
    await expect(acceptProposal(north)).rejects.toMatchObject({ status: 409, code: "proposal_decided" });

    const dup = await named(OPEN_BATCH_ID, "Demo Noor Trading LLC");
    // like the backend (BE #1044), a duplicate names its existing record: the label is that record's name
    expect(dup.duplicate_of).toMatchObject({ type: "party", label: "Demo Noor Trading L.L.C." });
    const linked = await acceptProposal(dup, false);
    expect(linked).toMatchObject({ status: "linked", created_record: { id: dup.duplicate_of!.id, label: "Demo Noor Trading L.L.C." } });
    const second = (await proposalsMock.seed(OPEN_BATCH_ID, [{ kind: "party", values: { legal_name: "Demo Noor Trading FZE", country: "AE" }, duplicate_of: dup.duplicate_of }]))[0]!;
    expect(await acceptProposal(second, true)).toMatchObject({ status: "created" });
    expect(bodies).toEqual([
      { body: { as_new: false }, ifMatch: 'W/"1"' },
      { body: { as_new: false }, ifMatch: 'W/"1"' },
      { body: { as_new: false }, ifMatch: 'W/"1"' },
      { body: { as_new: true }, ifMatch: 'W/"1"' },
    ]);

    // invalid: 422 proposal_invalid with errors[]
    const sunrise = await named(OPEN_BATCH_ID, "Sunrise Foods");
    const err = await acceptProposal(sunrise).catch((e) => e);
    expect(err).toMatchObject({ status: 422, code: "proposal_invalid" });
    expect(err.problem.details.errors).toEqual([{ field: "country", code: "required", message: "Country is missing." }]);
    expect(err.message).toBe("Fix 1 field before accepting: Country is missing.");

    // reject: no kind check, final
    const rejected = await rejectProposal(sunrise);
    expect(rejected).toMatchObject({ status: "rejected", created_record: null, decided_by: expect.any(String) });
    await expect(rejectProposal(sunrise)).rejects.toMatchObject({ status: 409, code: "proposal_decided" });

    // kind permission: master:write alone can't accept a bank account (but can reject), registrations need settings:manage
    asRole("admin");
    const bank = await named(OPEN_BATCH_ID, "Main account");
    await expect(acceptProposal(bank)).rejects.toMatchObject({ status: 403, code: "kind_forbidden", problem: { details: { kind: "company_bank_account", permission: "finance:write" } } });
    expect(missingAcceptPermission("company_bank_account", ["master:write", "settings:manage"])).toBe("finance:write");
    expect(missingAcceptPermission("numbering_series", ["master:write"])).toBe("settings:manage");
    expect(missingAcceptPermission("party", ["master:write"])).toBeNull();
    expect(await rejectProposal(bank)).toMatchObject({ status: "rejected" });
    asRole("viewer");
    await expect(acceptProposal(bank)).rejects.toMatchObject({ status: 403, code: "permission_denied" });
  });

  it("ac4_accept_as_new_and_reject: a closed import refuses every write with onboarding_import_closed, before the version check", async () => {
    const [p] = await list(CLOSED_BATCH_ID);
    expect(p!.status).toBe("proposed");
    await expect(acceptProposal({ ...p!, version: 99 })).rejects.toMatchObject({ status: 409, code: "onboarding_import_closed" });
    await expect(rejectProposal(p!)).rejects.toMatchObject({ status: 409, code: "onboarding_import_closed" });
    await expect(editProposal(p!, { city: "x" })).rejects.toMatchObject({ status: 409, code: "onboarding_import_closed" });
    await expect(decideProposals(CLOSED_BATCH_ID, "reject", [p!.id])).rejects.toMatchObject({ status: 409, code: "onboarding_import_closed" });
  });

  it("ac6_decide_max_200: one request of 1..200 unique ids; results come back in request order, a refusal doesn't undo the others", async () => {
    const seeded = await proposalsMock.seed(
      OPEN_BATCH_ID,
      Array.from({ length: 205 }, (_, i) => ({ kind: "party" as const, values: { legal_name: `Bulk Buyer ${i}`, country: "AE" } })),
    );
    let requests = 0;
    defineMockOp("decide_onboarding_proposals", (init) => {
      requests += 1;
      return proposalsMock.decide(init.path!.onboarding_import_id, init.body);
    });
    await expect(decideProposals(OPEN_BATCH_ID, "accept", seeded.map((p) => p.id))).rejects.toThrow(RangeError);
    await expect(decideProposals(OPEN_BATCH_ID, "accept", [])).rejects.toThrow(RangeError);
    await expect(decideProposals(OPEN_BATCH_ID, "accept", [seeded[0]!.id, seeded[0]!.id])).rejects.toThrow(RangeError);
    expect(requests).toBe(0);

    const [a, b, c] = (await proposalsMock.seed(OPEN_BATCH_ID, [
      { kind: "party", values: { legal_name: "Valid One", country: "AE" } },
      { kind: "party", values: { legal_name: "No Country" } },
      { kind: "party", values: { legal_name: "Linked One", country: "AE" }, duplicate_of: { type: "party", id: "00000058-0000-4000-8000-000000000009", label: "Linked One" } },
    ]))!.map((p) => p.id) as [string, string, string];
    const ghost = "00000000-0000-4000-8000-0000000000ff";
    const res = await decideProposals(OPEN_BATCH_ID, "accept", [a, b, ghost, c]);
    expect(requests).toBe(1);
    expect(res.results.map((r) => r.id)).toEqual([a, b, ghost, c]);
    expect(res.results.map((r) => [r.status, r.error?.code ?? null])).toEqual([["created", null], ["proposed", "proposal_invalid"], [null, "proposal_not_found"], ["linked", null]]);
    expect(res.results[1]!.error!.message).toBe("Fix 1 field before accepting: Country is missing.");
    // bulk accept never sends as_new: true
    const again = await decideProposals(OPEN_BATCH_ID, "accept", [a]);
    expect(again.results).toEqual([{ id: a, status: "created", error: { code: "proposal_decided", message: "This proposed record was already accepted. It can't be changed." } }]);

    // exactly 200 go in one request
    const first200 = seeded.slice(0, 200).map((p) => p.id);
    const all = await decideProposals(OPEN_BATCH_ID, "reject", first200);
    expect(MAX_DECIDE).toBe(200);
    expect(all.results).toHaveLength(200);
    expect(all.results.every((r) => r.status === "rejected" && r.error === null)).toBe(true);
    const batch = await callOp("get_onboarding_import", { path: { onboarding_import_id: OPEN_BATCH_ID } });
    expect(batch.proposals.rejected).toBe(200);
  });

  it("ac8_mock_matches_schema: every proposal has the contract's fields and enum values, lists filter and order like the backend, bank numbers are masked without bank:reveal", async () => {
    await readEverything();
    const spec = JSON.parse(readFileSync(join(process.cwd(), "contracts/openapi.json"), "utf8")).components.schemas;
    const enums = { kind: spec.ProposalKind.enum, status: spec.ProposalStatus.enum, source: spec.ProposalSource.enum };
    const fields = Object.keys(spec.OnboardingProposalRead.properties).sort();
    const rows = await list(OPEN_BATCH_ID);
    expect(rows.length).toBe(15);
    for (const p of rows) {
      expect(Object.keys(p).sort()).toEqual(fields);
      expect(enums.kind).toContain(p.kind);
      expect(enums.status).toContain(p.status);
      expect(enums.source).toContain(p.source);
      expect(Object.values(p.values).every((v) => typeof v === "string")).toBe(true);
      expect(p.version).toBeGreaterThanOrEqual(1);
    }
    // kind, then occurrences desc, then id
    const order = rows.map((p) => p.kind);
    expect([...order].sort()).toEqual(order);
    const parties = rows.filter((p) => p.kind === "party").map((p) => p.occurrences);
    expect([...parties].sort((x, y) => y - x)).toEqual(parties);
    expect(rows.find((p) => p.kind === "party")).toMatchObject({ source: "ai", occurrences: 14, confidence: 0.9 });
    // every kind of the showcase, with its issue
    expect(rows.filter((p) => p.duplicate_of).map(proposalName)).toEqual(["Demo Noor Trading LLC"]);
    expect(rows.filter((p) => p.errors.length).map(proposalName).sort()).toEqual(["27AAAPL1234C1Z5", "Sunrise Foods"].sort());
    expect((await named(OPEN_BATCH_ID, "Cotton T-shirts")).warnings[0]).toMatchObject({ code: "sku_generated" });
    expect(await list(OPEN_BATCH_ID, { duplicates: true })).toHaveLength(1);
    expect(await list(OPEN_BATCH_ID, { has_errors: false, kind: "party" })).toHaveLength(7);
    expect((await list(OPEN_BATCH_ID, { status: "created" }))).toHaveLength(0);
    const page = await callOp("list_onboarding_proposals", { path: { onboarding_import_id: OPEN_BATCH_ID }, query: { limit: 4 } });
    expect(page.items).toHaveLength(4);
    expect(page.next_cursor).toBeTruthy();
    // masked bank values
    const bank = await named(OPEN_BATCH_ID, "Main account");
    expect(bank.values.account_number).toBe("50100123453000");
    asRole("admin");
    const masked = await named(OPEN_BATCH_ID, "Main account");
    expect(masked.values.account_number).toBe("•••• 3000");
    // the backend masks the whole quote: four bullets and the last four letters or digits
    expect(masked.evidence[0]!.quote).toBe("•••• 3000");
    expect(masked.values.swift_bic).toBe("HDFCINBB");
    // unknown ids and imports
    await expect(callOp("get_onboarding_proposal", { path: { onboarding_import_id: OPEN_BATCH_ID, proposal_id: "00000000-0000-4000-8000-0000000000ff" } })).rejects.toMatchObject({ status: 404, code: "proposal_not_found" });
    await expect(callOp("list_onboarding_proposals", { path: { onboarding_import_id: "00000000-0000-4000-8000-0000000000aa" } })).rejects.toMatchObject({ status: 404, code: "onboarding_import_not_found" });
    // the batch's counts follow the decisions
    asRole("owner");
    const p: OnboardingProposal = await named(OPEN_BATCH_ID, "Demo Pacific Rim Imports");
    await acceptProposal(p);
    const batch = await callOp("get_onboarding_import", { path: { onboarding_import_id: OPEN_BATCH_ID } });
    expect(batch.proposals_by_kind.party).toEqual({ proposed: 7, created: 1, linked: 0, rejected: 0 });
    expect(batch.proposals).toEqual({ proposed: 14, created: 1, linked: 0, rejected: 0 });
  });
});
