import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, ConflictError, callOp, etagFor, setApiMode } from "@/lib/api/core";
import { mockPartiesApi as api, partiesApi, resetPartiesMock, setPartiesMockActor } from "../index";
import { PARTY_IDS, MEMBERS } from "../mock/fixtures";
import { iban } from "../mock/ids";
import { deVat } from "../mock/ids";

const id = (key: string) => PARTY_IDS[key];

async function rejects(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected the call to fail");
}

beforeEach(() => {
  resetPartiesMock();
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setPartiesMockActor(null);
});

describe("parties list and board", () => {
  it("lists live, active parties by legal name with cursor pages", async () => {
    const first = await api.list({}, { limit: 5 });
    expect(first.items).toHaveLength(5);
    expect(first.next_cursor).toBe("5");
    const names = first.items.map((p) => p.legal_name);
    expect([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }))).toEqual(names);
    const all = await api.list({}, { limit: 200 });
    expect(all.items.some((p) => p.legal_name.startsWith("Cerámicas"))).toBe(false); // archived
    expect(all.items.some((p) => p.legal_name.startsWith("Tessitura"))).toBe(false); // inactive
    expect((await api.list({ include_inactive: true }, { limit: 200 })).items.some((p) => p.legal_name.startsWith("Tessitura"))).toBe(true);
  });

  it("filters by role, country and search (tax id too)", async () => {
    expect((await api.list({ role: "supplier" })).items.every((p) => p.roles.includes("supplier"))).toBe(true);
    expect((await api.list({ country: "in" })).items.map((p) => p.country)).toEqual(expect.arrayContaining(["IN"]));
    expect((await api.list({ q: "AAKCG4821Q" })).items[0].legal_name).toBe("Gujarat Dyestuff Industries Private Limited");
  });

  it("archived records are for owners and admins only", async () => {
    expect((await api.list({ include_archived: true }, { limit: 200 })).items.some((p) => p.archived_at)).toBe(true);
    setPartiesMockActor("demo_ops");
    expect((await rejects(api.list({ include_archived: true }))).kind).toBe("forbidden");
  });

  it("boards group by role (a party in each of its roles), status and country", async () => {
    const byRole = await api.board("role", {});
    const forwarders = byRole.groups.find((g) => g.key === "freight_forwarder")!;
    const brokers = byRole.groups.find((g) => g.key === "customs_broker")!;
    expect(forwarders.items.some((p) => p.id === id("elbe-forwarding"))).toBe(true);
    expect(brokers.items.some((p) => p.id === id("elbe-forwarding"))).toBe(true);
    expect(byRole.groups.some((g) => g.key === "bank")).toBe(false);
    expect((await api.board("role", { show_empty: true })).groups.find((g) => g.key === "bank")?.count).toBe(0);
    const byStatus = await api.board("status", {});
    expect(byStatus.groups.map((g) => g.key)).toEqual(["active", "inactive"]);
    const byCountry = await api.board("country", {});
    expect(byCountry.groups.find((g) => g.key === "DE")?.label).toBe("Germany");
  });

  it("is reachable through the generic typed operations in mock mode", async () => {
    const page = await callOp("list_parties", { query: { q: "rhein", limit: 10 } });
    expect("items" in page && page.items.length).toBeGreaterThan(0);
    const party = await callOp("get_party", { path: { party_id: id("al-noor") } });
    expect(party.contacts[0].name).toBe("Yousef Haddad");
    // The mode-switching adapter goes to the mock too.
    expect((await partiesApi.get(id("al-noor"))).legal_name).toBe("Al Noor Foodstuff Trading LLC");
  });
});

describe("party writes", () => {
  it("creates with validation and is idempotent per key", async () => {
    const err = await rejects(api.create({ legal_name: "Buyer", roles: ["customer"], country: "DE", tax_ids: [{ type: "VAT", value: "DE136695988" }] }));
    expect(err.kind).toBe("validation");
    expect(err.fieldErrors["tax_ids.0.value"]).toMatch(/check digit/);
    const body = { legal_name: "Nordlicht Handel GmbH", roles: ["customer" as const], country: "DE", tax_ids: [{ type: "VAT", value: deVat("12345678") }] };
    const a = await api.create(body, { idempotencyKey: "k1" });
    const b = await api.create(body, { idempotencyKey: "k1" });
    expect(b.id).toBe(a.id);
    expect(a).toMatchObject({ version: 1, is_active: true, archived_at: null });
    expect((await api.list({ q: "Nordlicht" })).items).toHaveLength(1);
  });

  it("updates need If-Match (428), refuse a stale one (412) and bump the version", async () => {
    const p = await api.get(id("busan-textile"));
    expect((await rejects(api.update(p.id, { notes: "x" }, {}))).kind).toBe("precondition_required");
    const saved = await api.update(p.id, { notes: "Ships via Busan New Port" }, { ifMatch: etagFor(p.version) });
    expect(saved.version).toBe(p.version + 1);
    const stale = await rejects(api.update(p.id, { notes: "again" }, { ifMatch: etagFor(p.version) }));
    expect(stale).toBeInstanceOf(ConflictError);
    expect((stale as ConflictError).serverVersion).toBe(p.version + 1);
  });

  it("re-validates tax ids when the country changes", async () => {
    const p = await api.get(id("rhein-chemie"));
    const err = await rejects(api.update(p.id, { country: "US" }, { ifMatch: etagFor(p.version) }));
    expect(err.kind).toBe("validation");
    expect(err.code).toBe("tax_id_type_unknown");
  });

  it("archiving with open work is a 409 listing it; without, it archives and admins restore", async () => {
    const rhein = await api.get(id("rhein-chemie"));
    const err = await rejects(api.archive(rhein.id, { ifMatch: etagFor(rhein.version) }));
    expect(err.kind).toBe("has_dependents");
    expect(err.dependents.map((d) => d.subject_type)).toEqual(["shipment", "sales_order"]);
    const hanoi = await api.get(id("hanoi"));
    await api.archive(hanoi.id, { ifMatch: etagFor(hanoi.version) });
    expect((await api.get(hanoi.id)).archived_at).not.toBeNull(); // still readable
    expect((await rejects(api.update(hanoi.id, { notes: "x" }, { ifMatch: etagFor(hanoi.version + 1) }))).kind).toBe("archived");
    expect((await rejects(api.addContact(hanoi.id, { name: "X", email: "x@y.example" }))).kind).toBe("archived");
    setPartiesMockActor("demo_ops");
    expect((await rejects(api.restore(hanoi.id))).kind).toBe("forbidden");
    setPartiesMockActor(null);
    expect((await api.restore(hanoi.id)).archived_at).toBeNull();
    expect((await rejects(api.restore(hanoi.id))).code).toBe("not_archived");
  });

  it("viewers can't change master data", async () => {
    setPartiesMockActor("demo_viewer");
    const p = await api.get(id("osaka"));
    expect((await rejects(api.update(p.id, { notes: "x" }, { ifMatch: etagFor(p.version) }))).kind).toBe("forbidden");
  });

  it("summary hides money from roles without finance:read", async () => {
    const s = await api.summary(id("rhein-chemie"));
    expect(s).toMatchObject({ receivables_visible: true, open_sales_orders: 3, bank_accounts: 1, unverified_bank_accounts: 0 });
    expect(s.receivables[0]).toMatchObject({ currency: "EUR", overdue_amount: "41200.00" });
    setPartiesMockActor("demo_ops");
    const hidden = await api.summary(id("rhein-chemie"));
    expect(hidden).toMatchObject({ receivables_visible: false, receivables: [], open_sales_order_value: [] });
  });
});

describe("contacts and addresses", () => {
  it("one primary contact: a new primary clears the old; archiving clears the flag; admins restore", async () => {
    const pid = id("rhein-chemie");
    const added = await api.addContact(pid, { name: "Lea Braun", email: "l.braun@rhein-chemie.example", is_primary: true });
    const list = await api.listContacts(pid);
    expect(list.filter((c) => c.is_primary).map((c) => c.id)).toEqual([added.id]);
    expect(list[0].id).toBe(added.id);
    await api.archiveContact(pid, added.id);
    expect((await api.listContacts(pid)).some((c) => c.id === added.id)).toBe(false);
    const restored = await api.restoreContact(pid, added.id);
    expect(restored).toMatchObject({ archived_at: null, is_primary: false });
  });

  it("contact validation mirrors the API", async () => {
    const pid = id("rhein-chemie");
    const err = await rejects(api.addContact(pid, { name: "No Way To Reach" }));
    expect(err.kind).toBe("validation");
    const c = (await api.listContacts(pid))[0];
    const bad = await rejects(api.updateContact(pid, c.id, { phone: "12" }));
    expect(bad.fieldErrors.phone).toMatch(/country code/);
    const ok = await api.updateContact(pid, c.id, { whatsapp: "+49 151 1234 5679", preferred_channel: "whatsapp" });
    expect(ok.whatsapp).toBe("+4915112345679");
  });

  it("one default address per kind; postal codes checked by country", async () => {
    const pid = id("savannah");
    const err = await rejects(api.addAddress(pid, { kind: "shipping", line1: "1 Dock Rd", city: "Savannah", country: "US", postal_code: "ABC" }));
    expect(err.fieldErrors.postal_code).toBeDefined();
    const a = await api.addAddress(pid, { kind: "shipping", line1: "1 Dock Rd", city: "Savannah", region: "GA", country: "US", postal_code: "31401", is_default: true });
    const shipping = (await api.listAddresses(pid)).filter((x) => x.kind === "shipping");
    expect(shipping.filter((x) => x.is_default).map((x) => x.id)).toEqual([a.id]);
    await api.archiveAddress(pid, a.id);
    expect((await api.listAddresses(pid)).some((x) => x.id === a.id)).toBe(false);
    expect((await rejects(api.getAddress(pid, a.id))).kind).toBe("not_found");
  });
});

describe("bank accounts: change-of-bank-details safeguards", () => {
  it("masks numbers for roles without bank:reveal", async () => {
    const [owner] = await api.listBankAccounts(id("rhein-chemie"));
    expect(owner).toMatchObject({ masked: false, payable: true, recently_changed: false });
    expect(owner.iban).toMatch(/^DE\d{20}$/);
    setPartiesMockActor("demo_ops");
    const [ops] = await api.listBankAccounts(id("rhein-chemie"));
    expect(ops.masked).toBe(true);
    expect(ops.iban).toBe(`••••${owner.iban!.slice(-4)}`);
    expect(ops.account_last4).toBe(owner.iban!.slice(-4));
  });

  it("a new account starts unverified, the first of its currency becomes default; numbers are validated", async () => {
    const pid = id("hanoi");
    const bad = await rejects(api.createBankAccount(pid, { label: "USD", currency: "USD", country: "VN", account_holder: "Hanoi Garments", bank_name: "Bank" }));
    expect(bad.code).toBe("bank_number_required");
    const badBic = await rejects(api.createBankAccount(pid, { label: "USD", currency: "USD", country: "VN", account_holder: "H", bank_name: "B", account_number: "0071000123456", swift_bic: "HHBKDEHH" }));
    expect(badBic.code).toBe("bank_invalid");
    const acct = await api.createBankAccount(pid, { label: "USD", currency: "usd", country: "vn", account_holder: "Hanoi Garments", bank_name: "Song Hong Bank", account_number: "0071 0001 23456", swift_bic: "SHBKVNVX" });
    expect(acct).toMatchObject({ verification_status: "unverified", is_default: true, payable: false, recently_changed: true, currency: "USD", account_number: "0071000123456" });
  });

  it("the person who entered or changed the details can't verify them; someone else with bank:verify can", async () => {
    const pid = id("pune-castings");
    const [acct] = await api.listBankAccounts(pid); // entered by the owner
    const self = await rejects(api.verifyBankAccount(pid, acct.id, { method: "call_back", note: "Called the partner" }));
    expect(self).toMatchObject({ kind: "forbidden", code: "second_person_required" });
    setPartiesMockActor("demo_ops");
    expect((await rejects(api.verifyBankAccount(pid, acct.id, { method: "call_back", note: "Called" }))).kind).toBe("forbidden");
    setPartiesMockActor("demo_finance");
    expect((await rejects(api.verifyBankAccount(pid, acct.id, { method: "call_back", note: "x" }))).kind).toBe("validation");
    const v = await api.verifyBankAccount(pid, acct.id, { method: "call_back", note: "Called Rohan on the number in our contract" });
    expect(v).toMatchObject({ verification_status: "verified", verified_by: MEMBERS.finance.userId, verification_method: "call_back" });
    expect(v.payable).toBe(false); // changed 30 h ago: still cooling
    expect((await rejects(api.verifyBankAccount(pid, acct.id, { method: "call_back", note: "again" }))).code).toBe("already_verified");
  });

  it("changing any detail resets verification; changing only the default flag doesn't", async () => {
    const pid = id("rhein-chemie");
    const [acct] = await api.listBankAccounts(pid);
    const same = await api.updateBankAccount(pid, acct.id, { is_default: true }, { ifMatch: etagFor(acct.version) });
    expect(same.verification_status).toBe("verified");
    const changed = await api.updateBankAccount(pid, acct.id, { iban: iban("DE", "200400600999999900") }, { ifMatch: etagFor(same.version) });
    expect(changed).toMatchObject({ verification_status: "unverified", verified_by: null, payable: false, recently_changed: true, details_changed_by: MEMBERS.owner.userId });
    expect((await api.summary(pid)).unverified_bank_accounts).toBe(1);
    expect(await rejects(api.updateBankAccount(pid, acct.id, { label: "x" }, { ifMatch: etagFor(acct.version) }))).toBeInstanceOf(ConflictError);
  });

  it("purchasing can add accounts but not verify; archiving needs If-Match", async () => {
    setPartiesMockActor("demo_purchasing");
    const pid = id("izmir");
    const [acct] = await api.listBankAccounts(pid);
    expect(acct.masked).toBe(true);
    expect((await rejects(api.archiveBankAccount(pid, acct.id, {}))).kind).toBe("precondition_required");
    await api.archiveBankAccount(pid, acct.id, { ifMatch: etagFor(acct.version) });
    expect(await api.listBankAccounts(pid)).toEqual([]);
  });
});

describe("document requirements", () => {
  it("one live rule per document type (409); writes report refreshed shipments", async () => {
    const pid = id("rhein-chemie");
    const dup = await rejects(api.createDocumentRequirement(pid, { document_type_code: "CI" }));
    expect(dup).toMatchObject({ kind: "conflict", code: "document_requirement_exists" });
    const w = await api.createDocumentRequirement(pid, { document_type_code: "COO", originals: 1, legalisation: "chamber_of_commerce" });
    expect(w.shipments_refreshed).toBe(2);
    expect(w.rule).toMatchObject({ level: "mandatory", needed_by_stage: "docs", provider: "seller", version: 1 });
    const unchanged = await api.updateDocumentRequirement(pid, w.rule.id, { originals: 1 }, { ifMatch: etagFor(1) });
    expect(unchanged.shipments_refreshed).toBe(0);
    const upd = await api.updateDocumentRequirement(pid, w.rule.id, { copies: 2 }, { ifMatch: etagFor(1) });
    expect(upd.rule.version).toBe(2);
    await api.archiveDocumentRequirement(pid, w.rule.id, { ifMatch: etagFor(2) });
    expect((await api.listDocumentRequirements(pid)).some((r) => r.id === w.rule.id)).toBe(false);
    expect((await api.listDocumentRequirements(pid, { includeArchived: true })).find((r) => r.id === w.rule.id)?.is_active).toBe(false);
  });
});

describe("learned facts", () => {
  it("confirming a document fact adds the rule; deciding twice is a 409", async () => {
    const pid = id("rhein-chemie");
    const fact = (await api.listFacts(pid)).find((f) => f.text.startsWith("Their customs broker"))!;
    expect(fact.status).toBe("proposed");
    const confirmed = await api.confirmFact(fact.id, "Yes, always Elbe");
    expect(confirmed).toMatchObject({ status: "confirmed", decision_note: "Yes, always Elbe" });
    expect((await api.listDocumentRequirements(pid)).some((r) => r.document_type_code === "BL_DRAFT")).toBe(true);
    expect((await rejects(api.rejectFact(fact.id))).code).toBe("not_proposed");
  });

  it("rejecting leaves rules alone; viewers can't decide", async () => {
    const pid = id("al-noor");
    const fact = (await api.listFacts(pid)).find((f) => f.status === "proposed")!;
    setPartiesMockActor("demo_viewer");
    expect((await rejects(api.confirmFact(fact.id))).kind).toBe("forbidden");
    setPartiesMockActor(null);
    expect((await api.rejectFact(fact.id)).status).toBe("rejected");
    // The same thing through the generic operation (AI-07 uses it).
    const other = (await api.listFacts(pid)).find((f) => f.status === "proposed")!;
    expect((await callOp("confirm_memory", { path: { memory_id: other.id }, body: null })).status).toBe("confirmed");
  });
});

describe("P1: merge, screening, credit", () => {
  it("previews a merge (moves, conflicts, blockers) and then merges, moving contacts, addresses and open work", async () => {
    const dup = id("dup-rhein");
    const into = id("rhein-chemie");
    const before = await api.listContacts(into);
    const preview = await api.mergePreview(dup, { intoPartyId: into, takeFromDuplicate: ["notes"] });
    expect(preview.blockers).toEqual([]);
    expect(preview.moves).toEqual(expect.arrayContaining([expect.objectContaining({ table: "contacts", count: 1 }), expect.objectContaining({ table: "addresses", count: 1 })]));
    expect(preview.fields.find((f) => f.field === "notes")).toMatchObject({ taken_from: "source" });
    expect((await api.mergePreview(into, { intoPartyId: into })).blockers).toHaveLength(1);
    const r = await api.merge(dup, { into_party_id: into, fields: { notes: "source" }, reverify_bank_accounts: false });
    expect(r).toMatchObject({ source_party_id: dup, target: { id: into } });
    expect(r.moves).toEqual(preview.moves);
    expect(r.target.notes).toMatch(/duplicate/);
    const after = await api.listContacts(into);
    expect(after).toHaveLength(before.length + 1);
    expect(after.filter((c) => c.is_primary)).toHaveLength(1);
    expect((await api.get(dup)).archived_at).not.toBeNull();
    expect((await rejects(api.merge(into, { into_party_id: into, reverify_bank_accounts: false }))).kind).toBe("conflict");
  });

  it("records screenings with the reviewer; a match needs a note", async () => {
    const pid = id("busan-textile");
    expect((await rejects(api.recordScreening(pid, { lists: ["OFAC SDN"], screened_at: new Date().toISOString(), result: "match" }))).kind).toBe("validation");
    setPartiesMockActor("demo_sales");
    const s = await api.recordScreening(pid, { lists: ["OFAC SDN"], screened_at: new Date(Date.now() - 60_000).toISOString(), result: "clear" });
    expect(s).toMatchObject({ reviewer_name: MEMBERS.sales.name, result: "clear" });
    expect((await api.listScreenings(pid))[0].id).toBe(s.id);
  });

  it("overlapping live limits of one source are refused (409 credit_limit_overlap); ending the old one first works", async () => {
    const pid = id("savannah");
    const e0 = await api.exposure(pid);
    expect(e0).toMatchObject({ base_currency: "USD", total: "285700.00", status: "over_limit", headroom: "-35700.00" });
    expect(e0.limits[0]).toMatchObject({ amount: "250000.00", utilisation_pct: "114.28" });
    setPartiesMockActor("demo_ops");
    expect((await rejects(api.createCreditLimit(pid, { amount: "1", currency: "USD", source: "internal", valid_from: "2026-01-01" }))).kind).toBe("forbidden");
    setPartiesMockActor(null);
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const clash = await rejects(api.createCreditLimit(pid, { amount: "400000.00", currency: "USD", source: "credit_insurer", insurer_name: "Insurer", valid_from: today }));
    expect(clash).toMatchObject({ kind: "conflict", code: "credit_limit_overlap" });
    const old = (await api.listCreditLimits(pid)).find((x) => x.state === "active")!;
    await api.updateCreditLimit(pid, old.id, { valid_to: yesterday }, { ifMatch: etagFor(old.version) });
    const l = await api.createCreditLimit(pid, { amount: "400000.00", currency: "USD", source: "credit_insurer", insurer_name: "Insurer", valid_from: today });
    expect(l.state).toBe("active");
    const limits = await api.listCreditLimits(pid);
    expect(limits.filter((x) => x.state === "active").map((x) => x.id)).toEqual([l.id]);
    expect((await api.get(pid)).credit_limit_amount).toBe("400000.00");
    expect(await api.exposure(pid)).toMatchObject({ status: "within_limit", binding_limit_id: l.id });
    expect((await api.exposure(pid)).limits[0].utilisation_pct).toBe("71.43");
    const upd = await api.updateCreditLimit(pid, l.id, { amount: "300000.00" }, { ifMatch: etagFor(1) });
    expect(upd.version).toBe(2);
    expect(await api.exposure(pid)).toMatchObject({ status: "within_limit", headroom: "14300.00" });
    await api.archiveCreditLimit(pid, l.id, { ifMatch: etagFor(2) });
    expect((await api.listCreditLimits(pid)).map((x) => x.id)).not.toContain(l.id);
    expect((await api.listCreditLimits(pid, { includeArchived: true })).find((x) => x.id === l.id)?.archived_at).toBeTruthy();
  });

});
