import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, etagOf, setApiMode } from "@/lib/api/core";
import { partiesApi, resetPartiesMock } from "@/lib/api/parties";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { bankAccountsHttp, bankAccountsMock as m } from "@/lib/api/bank-accounts";

// #367 AC1, AC3, AC7: the bank link on a company account. The mock answers like BE #883 (404-like `bank_party_not_found`,
// then `bank_party_role`, null clears) and sends the same request shapes as the http adapter.

const NEW = { label: "Standard Chartered (KES)", bank_name: "Standard Chartered Kenya", account_holder: "Meridian Exports Ltd", country: "KE", currency: "KES", account_number: "0102 0300 4567 00", swift_bic: "SCBLKENXXXX" };

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a failure");
}

const NIL = "00000000-0000-4000-8000-000000000000";

beforeEach(() => {
  setApiMode("mock");
  resetSetupMocks();
  resetPartiesMock();
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("bank_party_id on a company account (mock)", () => {
  it("ac1_create_stores_the_link_and_omitting_it_stores_none", async () => {
    const bank = await partiesApi.create({ legal_name: "Harbour Trade Bank", country: "SG", roles: ["bank"] });
    const linked = await m.create({ ...NEW, bank_party_id: bank.id });
    expect(linked.bank_party_id).toBe(bank.id);
    expect((await m.get(linked.id)).bank_party_id).toBe(bank.id);
    const plain = await m.create({ ...NEW, label: "Second" });
    expect(plain.bank_party_id ?? null).toBeNull();
  });

  it("ac1_update_sets_changes_and_clears_with_an_explicit_null", async () => {
    const bank = await partiesApi.create({ legal_name: "Harbour Trade Bank", country: "SG", roles: ["bank"] });
    const other = await partiesApi.create({ legal_name: "Lakeside Bank", country: "KE", roles: ["bank", "supplier"] });
    const a = await m.create(NEW);
    const set = await m.update(a.id, { bank_party_id: bank.id }, etagOf(a));
    expect(set.bank_party_id).toBe(bank.id);
    const untouched = await m.update(a.id, { label: "Renamed" }, etagOf(set));
    expect(untouched.bank_party_id).toBe(bank.id);
    const moved = await m.update(a.id, { bank_party_id: other.id }, etagOf(untouched));
    expect(moved.bank_party_id).toBe(other.id);
    const cleared = await m.update(a.id, { bank_party_id: null }, etagOf(moved));
    expect(cleared.bank_party_id).toBeNull();
  });

  it("ac3_unknown_party_is_bank_party_not_found_and_a_non_bank_is_bank_party_role", async () => {
    const customer = await partiesApi.create({ legal_name: "Buyer GmbH", country: "DE", roles: ["customer"] });
    const missing = await fails(m.create({ ...NEW, bank_party_id: NIL }));
    expect(missing.status).toBe(422);
    expect(missing.code).toBe("bank_party_not_found");
    expect(missing.problem.details?.field).toBe("bank_party_id");
    const wrongRole = await fails(m.create({ ...NEW, bank_party_id: customer.id }));
    expect(wrongRole.code).toBe("bank_party_role");
    const a = await m.create(NEW);
    expect((await fails(m.update(a.id, { bank_party_id: customer.id }, etagOf(a)))).code).toBe("bank_party_role");
    expect((await fails(m.update(a.id, { bank_party_id: NIL }, etagOf(a)))).code).toBe("bank_party_not_found");
  });

  it("b2_checks_in_the_backend_order_412_then_404_then_number_required_before_the_party", async () => {
    const customer = await partiesApi.create({ legal_name: "Buyer GmbH", country: "DE", roles: ["customer"] });
    const a = await m.create(NEW);
    // A stale If-Match with a non-bank party is a 412, not a party 422.
    expect((await fails(m.update(a.id, { bank_party_id: customer.id }, 'W/"99"'))).status).toBe(412);
    // An unknown account with a bad party is a 404.
    expect((await fails(m.update(NIL, { bank_party_id: customer.id }, 'W/"1"'))).status).toBe(404);
    // Create: a missing number wins over a bad party.
    const { account_number: _n, ...noNumber } = NEW;
    expect((await fails(m.create({ ...noNumber, bank_party_id: customer.id }))).code).toBe("number_required");
    // Only when the body names the key: an unrelated patch never checks the party.
    expect((await m.update(a.id, { label: "Fine" }, etagOf(a))).label).toBe("Fine");
  });

  it("an archived party is not found, like the backend", async () => {
    const bank = await partiesApi.create({ legal_name: "Old Bank", country: "SG", roles: ["bank"] });
    await partiesApi.archive(bank.id, { ifMatch: etagOf(bank) });
    expect((await fails(m.create({ ...NEW, bank_party_id: bank.id }))).code).toBe("bank_party_not_found");
  });

  it("needs finance:write before it looks at the party", async () => {
    setMockActor({ role: "admin" });
    expect((await fails(m.create({ ...NEW, bank_party_id: NIL }))).status).toBe(403);
  });
});

describe("bank_party_id request shapes (http)", () => {
  function stub() {
    const calls: { method: string; path: string; body: unknown; ifMatch: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string, init: RequestInit = {}) => {
        calls.push({ method: init.method ?? "GET", path: new URL(String(u), "http://x").pathname.replace(/^.*\/api\/v1/, ""), body: init.body ? JSON.parse(String(init.body)) : undefined, ifMatch: new Headers(init.headers).get("if-match") });
        return new Response(JSON.stringify({ id: "b1", version: 2 }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    return calls;
  }

  it("ac7_create_sends_the_chosen_id_and_update_sends_null_to_clear_with_if_match", async () => {
    setApiMode("http");
    const calls = stub();
    await bankAccountsHttp.create({ ...NEW, kind: "current", is_default: false, bank_party_id: "p1" });
    await bankAccountsHttp.update("b1", { bank_party_id: null }, 'W/"3"');
    await bankAccountsHttp.update("b1", { bank_party_id: "p2" }, 'W/"4"');
    expect(calls[0]).toMatchObject({ method: "POST", path: "/bank-accounts", body: { bank_party_id: "p1" } });
    expect(calls[1]).toMatchObject({ method: "PATCH", path: "/bank-accounts/b1", body: { bank_party_id: null }, ifMatch: 'W/"3"' });
    expect(calls[2].body).toEqual({ bank_party_id: "p2" });
  });

  it("ac7_the_mock_takes_the_same_bodies_the_http_adapter_sends", async () => {
    const bank = await partiesApi.create({ legal_name: "Harbour Trade Bank", country: "SG", roles: ["bank"] });
    const a = await m.create({ ...NEW, kind: "current", is_default: false, bank_party_id: bank.id });
    const cleared = await m.update(a.id, { bank_party_id: null }, etagOf(a));
    expect(cleared.bank_party_id).toBeNull();
  });
});
