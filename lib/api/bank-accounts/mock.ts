import { defineMockOp } from "@/lib/api/core/ops";
import { act, actorCan, audit, checkIfMatch, checkIncludeArchived, diffOf, invalidField, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { BankAccountsApi } from "./api";
import { bankAccountFixtures } from "./fixtures";
import { last4, maskAccount, MASKED_FIELDS, normaliseBankValues, type BankAccount } from "./logic";
// --- #366 refund account status
import { dayKey } from "@/lib/dates";
import { MOCK_REFUND_RULE, REFUND_COPY, REFUND_IDENTITY_FIELDS, ruleForAccount, type RefundAccountRule } from "./refund";
// --- end #366

export const bankAccountsTable = mockTable(bankAccountFixtures, "Bank account");

const SUBJECT = "company_bank_account";

function view(row: BankAccount): BankAccount {
  return actorCan("bank:reveal") ? row : maskAccount(row);
}

function normalise<T extends object>(values: T, country: string): T {
  const { values: out, errors } = normaliseBankValues(values as never, country);
  const [field] = Object.keys(errors);
  if (field) throw invalidField(field, errors[field], "bank_invalid");
  return out as T;
}

function requireNumber(v: { account_number?: string | null; iban?: string | null }) {
  if (!v.account_number && !v.iban) throw invalidField("account_number", "Add the account number or the IBAN.", "number_required");
}

function clearDefault(currency: string, keep?: string) {
  bankAccountsTable.update((a) => a.currency === currency && a.id !== keep && a.is_default, (a) => ({ ...a, is_default: false }));
}

const sortKey = (a: BankAccount) => `${a.archived_at ? 1 : 0}|${a.currency}|${a.is_default ? 0 : 1}|${a.label.toLowerCase()}`;

const baseMock: BankAccountsApi = {
  async list(query = {}) {
    checkIncludeArchived(query.include_archived);
    const rows = bankAccountsTable
      .all()
      .filter((a) => (query.include_archived ? true : !a.archived_at))
      .filter((a) => !query.currency || a.currency === query.currency.toUpperCase())
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
      .map(view);
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  async get(id) {
    return respond(view(bankAccountsTable.find(id)));
  },
  create: (body) =>
    act(() => {
      requirePermission("finance:write");
      const values = normalise({ ...body, currency: body.currency.toUpperCase(), country: body.country.toUpperCase() }, body.country.toUpperCase());
      requireNumber(values);
      checkBankParty(body); // #367
      const live = bankAccountsTable.all().filter((a) => !a.archived_at);
      const makeDefault = !!values.is_default || !live.some((a) => a.currency === values.currency && a.is_default);
      if (makeDefault) clearDefault(values.currency);
      const now = nowIso();
      const row: BankAccount = {
        id: mockUuid(),
        label: values.label,
        kind: values.kind ?? "current",
        bank_name: values.bank_name,
        bank_address: values.bank_address ?? null,
        account_holder: values.account_holder,
        account_number: values.account_number ?? null,
        iban: values.iban ?? null,
        account_last4: last4(values.account_number ?? values.iban),
        country: values.country,
        currency: values.currency,
        swift_bic: values.swift_bic ?? null,
        intermediary_bank: values.intermediary_bank ?? null,
        intermediary_swift: values.intermediary_swift ?? null,
        routing_type: values.routing_type ?? null,
        routing_code: values.routing_code ?? null,
        ad_code: values.ad_code ?? null,
        bank_party_id: values.bank_party_id ?? null, // #367
        refund_account_status: "none",
        is_default: makeDefault,
        masked: false,
        archived_at: null,
        created_at: now,
        updated_at: now,
        version: 1,
      };
      bankAccountsTable.insert(row);
      audit({ subject_type: SUBJECT, subject_id: row.id, action: "create", summary: `Added bank account ${row.label}` });
      return view(row);
    }),
  update: (id, body, ifMatch) =>
    act(() => {
      requirePermission("finance:write");
      const row = bankAccountsTable.find(id);
      checkIfMatch(row.version, ifMatch);
      if (row.archived_at) throw problem(409, "This bank account is archived.", { code: "subject_archived" });
      const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as typeof body;
      const country = (patch.country ?? row.country).toUpperCase();
      const clean = normalise(patch, country);
      checkBankParty(body); // #367
      const next: BankAccount = { ...row, ...(clean as Partial<BankAccount>), country, currency: (clean.currency ?? row.currency).toUpperCase() };
      requireNumber(next);
      next.account_last4 = last4(next.account_number ?? next.iban);
      if (clean.is_default || (clean.currency && row.is_default)) clearDefault(next.currency, id);
      if (clean.is_default === false && row.is_default) next.is_default = false;
      next.version = row.version + 1;
      next.updated_at = nowIso();
      // #366: changing the identifying details voids a checked refund status (server rule).
      if ((row.refund_account_status === "validated" || row.refund_account_status === "not_validated") && REFUND_IDENTITY_FIELDS.some((f) => next[f] !== row[f])) next.refund_account_status = "registered";
      bankAccountsTable.put(next);
      const fields = Object.keys(clean);
      const pick = (r: BankAccount) => Object.fromEntries(fields.map((f) => [f, r[f as keyof BankAccount]]));
      const diffs = diffOf(pick(row), pick(next), {}, MASKED_FIELDS);
      if (diffs.length) audit({ subject_type: SUBJECT, subject_id: id, action: "update", summary: clean.is_default ? `${next.label} is now the default ${next.currency} account` : `Updated bank account ${next.label}`, diffs });
      return view(next);
    }),
  archive: (id, ifMatch) =>
    act(() => {
      requirePermission("finance:write");
      const row = bankAccountsTable.find(id);
      checkIfMatch(row.version, ifMatch);
      bankAccountsTable.put({ ...row, archived_at: nowIso(), is_default: false, version: row.version + 1, updated_at: nowIso() });
      audit({ subject_type: SUBJECT, subject_id: id, action: "delete", summary: `Archived bank account ${row.label}` });
    }),
  // --- #366 refund account status: the server's rules (`refund_account_service.set_status`)
  setRefundStatus: (id, body, ifMatch) =>
    act(() => {
      requirePermission("finance:write");
      const row = bankAccountsTable.find(id);
      checkIfMatch(row.version, ifMatch);
      if ((body.note ?? "").length > 500) throw invalidField("note", "String should have at most 500 characters", "string_too_long");
      const rules = mockRefundRules();
      if (!rules.length) throw problem(422, REFUND_COPY.notInPack, { code: "refund_account_not_in_pack" });
      if (body.status !== "none" && !ruleForAccount(rules, row)) {
        const first = rules[0];
        throw invalidField("status", REFUND_COPY.currency(first.currency ?? row.currency, first.label, row.currency), "refund_account_currency");
      }
      const today = dayKey(Date.now());
      if (body.checked_on && body.checked_on > today) throw invalidField("checked_on", REFUND_COPY.checkedOn(today), "refund_account_checked_on");
      const after = { refund_account_status: body.status, refund_account_checked_on: body.checked_on ?? null, refund_account_note: body.note ?? null };
      if (row.refund_account_status === after.refund_account_status && (row.refund_account_checked_on ?? null) === after.refund_account_checked_on && (row.refund_account_note ?? null) === after.refund_account_note) return view(row);
      const next: BankAccount = { ...row, ...after, version: row.version + 1, updated_at: nowIso() };
      bankAccountsTable.put(next);
      audit({ subject_type: SUBJECT, subject_id: id, action: "update", summary: `Refund status of ${row.label} set to ${body.status.replace("_", " ")}` });
      return view(next);
    }),
  async refundRules() {
    return respond(mockRefundRules());
  },
  // --- end #366
};

// --- #366 the synthetic India rule; a test can swap it (`setMockRefundRules([])` = a country without the rule)
let refundRules: RefundAccountRule[] = [MOCK_REFUND_RULE];
export function setMockRefundRules(rules: RefundAccountRule[] | null): void {
  refundRules = rules ?? [MOCK_REFUND_RULE];
}
function mockRefundRules(): RefundAccountRule[] {
  return refundRules.map((r) => ({ ...r, sources: [...r.sources] }));
}
// --- end #366

// --- #367 bank advice chase
type Looked = { found: { archived_at?: string | null; roles: readonly string[] } | null };
/** The party read happens before `act` (async); the check runs later at the backend's point, keyed by the request body. */
const lookups = new WeakMap<object, Looked>();

/** 422 `bank_party_not_found` (unknown or archived party), then `bank_party_role` (no role "bank"); only when the body names the key; null clears. */
function checkBankParty(body: { bank_party_id?: string | null }): void {
  if (!("bank_party_id" in body) || !body.bank_party_id) return;
  const party = lookups.get(body)?.found ?? null;
  if (!party || party.archived_at) throw problem(422, "That bank was not found. Pick a bank from your parties.", { code: "bank_party_not_found", details: { field: "bank_party_id" } });
  if (!party.roles.includes("bank")) throw problem(422, "That party is not a bank. Add the bank role to it first, or pick a bank.", { code: "bank_party_role", details: { field: "bank_party_id" } });
}

async function lookUpParty(body: { bank_party_id?: string | null }): Promise<void> {
  if (!("bank_party_id" in body) || !body.bank_party_id) return;
  const { partiesApi } = await import("@/lib/api/parties");
  try {
    lookups.set(body, { found: await partiesApi.get(body.bank_party_id) });
  } catch (e) {
    if ((e as { status?: number }).status !== 404) throw e; // a 403 on the read is not "not found"
    lookups.set(body, { found: null });
  }
}

export const bankAccountsMock: BankAccountsApi = {
  ...baseMock,
  create: async (body, opts) => {
    await lookUpParty(body);
    return baseMock.create(body, opts);
  },
  update: async (id, body, ifMatch) => {
    await lookUpParty(body);
    return baseMock.update(id, body, ifMatch);
  },
};
// --- end #367

/** Serve the generated operations in mock mode too (`useOp("list_bank_accounts")`, pickers in other modules). */
export function registerBankAccountsMockOps(): void {
  // #366
  defineMockOp("set_bank_account_refund_status", ({ path, body, ifMatch }) => bankAccountsMock.setRefundStatus(path!.bank_account_id, body!, ifMatch ?? ""));
  defineMockOp("list_refund_account_rules", () => bankAccountsMock.refundRules());
  // end #366
  defineMockOp("list_bank_accounts", ({ query }) => bankAccountsMock.list(query));
  defineMockOp("get_bank_account", ({ path }) => bankAccountsMock.get(path!.bank_account_id));
  defineMockOp("create_bank_account", ({ body }) => bankAccountsMock.create(body!));
  defineMockOp("update_bank_account", ({ path, body, ifMatch }) => bankAccountsMock.update(path!.bank_account_id, body!, ifMatch ?? ""));
  defineMockOp("archive_bank_account", async ({ path, ifMatch }) => {
    await bankAccountsMock.archive(path!.bank_account_id, ifMatch ?? "");
    return undefined as never;
  });
}
registerBankAccountsMockOps();
