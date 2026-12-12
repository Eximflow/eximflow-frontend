/**
 * Agreed bank charges per company bank account and currency (SET-04, backend #672): what the bank may deduct from
 * an inward remittance. Immutable: add a newer tariff (a later `effective_from`) or archive one. Money at risk
 * compares each receipt's charges with it on the server; the browser only shows the tariff and a worked example.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { api, type Schema } from "@/lib/api/core/typed";
import * as D from "@/lib/api/payments/decimal";
import { byMode } from "@/lib/api/setup/adapter";
import { act, checkIfMatch, checkIncludeArchived, fixtureId, invalidField, mockTable, mockUuid, nowIso, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { fromNow, DAY } from "@/lib/api/core/mock";
import { bankAccountsTable } from "./mock";

export type BankChargeTariff = Schema<"BankChargeTariffRead">;
export type BankChargeTariffCreate = Schema<"BankChargeTariffCreate">;

/** The three tariff operations. `ifMatch` is `etagOf(tariff)`; creates send no Idempotency-Key (a repeat is 409 `tariff_not_latest`). */
export interface TariffsApi {
  list(accountId: string, opts?: { includeArchived?: boolean }): Promise<BankChargeTariff[]>;
  create(accountId: string, body: BankChargeTariffCreate): Promise<BankChargeTariff>;
  archive(accountId: string, tariffId: string, ifMatch: string): Promise<void>;
}

/* ---------------------------------------------------------------- the rule (copy of backend `agreed_charge`) */

export interface TariffTerms {
  flat_amount: string;
  percent: string | null;
  min_amount: string | null;
  max_amount: string | null;
  tax_percent: string;
}

/**
 * What the bank may deduct from a receipt credited `amount` with `charges` deducted: flat + percent of the gross
 * remitted sum (`amount + charges`), then the minimum and maximum, then tax; rounded half-up to 2 decimals.
 * Only for the worked example: it never decides an overcharge in the browser.
 */
export function agreedCharge(tariff: TariffTerms, amount: string, charges: string): string {
  let fee = D.normalize(tariff.flat_amount);
  if (tariff.percent !== null) fee = D.add(fee, D.mul(D.div(tariff.percent, 100, 6), D.add(amount, charges))); // percent has at most 4 decimals: exact
  if (tariff.min_amount !== null && D.cmp(fee, tariff.min_amount) < 0) fee = D.normalize(tariff.min_amount);
  if (tariff.max_amount !== null && D.cmp(fee, tariff.max_amount) > 0) fee = D.normalize(tariff.max_amount);
  fee = D.mul(fee, D.add(1, D.div(tariff.tax_percent, 100, 4))); // tax has at most 2 decimals: exact
  return D.round(fee, 2);
}

/** The live tariff of a currency that is in effect on `day`: the one with the latest start on or before it. */
export function tariffInEffect<T extends Pick<BankChargeTariff, "currency" | "effective_from" | "archived_at">>(tariffs: readonly T[], currency: string, day: string): T | null {
  let best: T | null = null;
  for (const t of tariffs) {
    if (t.archived_at || t.currency !== currency || t.effective_from > day) continue;
    if (!best || t.effective_from > best.effective_from) best = t;
  }
  return best;
}

/** The latest start among a currency's live tariffs (a new one has to start after it), or null. */
export function latestStart(live: readonly Pick<BankChargeTariff, "currency" | "effective_from" | "archived_at">[], currency: string): string | null {
  let latest: string | null = null;
  for (const t of live) if (!t.archived_at && t.currency === currency && (!latest || t.effective_from > latest)) latest = t.effective_from;
  return latest;
}

/** Live tariffs by currency (alphabetical), newest start first inside each. */
export function groupTariffs<T extends Pick<BankChargeTariff, "currency" | "effective_from" | "created_at">>(tariffs: readonly T[]): [string, T[]][] {
  const by = new Map<string, T[]>();
  for (const t of tariffs) by.set(t.currency, [...(by.get(t.currency) ?? []), t]);
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([c, list]) => [c, [...list].sort((x, y) => y.effective_from.localeCompare(x.effective_from) || y.created_at.localeCompare(x.created_at))]);
}

/* ---------------------------------------------------------------- browser checks */

/** What the person types: every number as text. */
export interface TariffFormValues {
  currency: string;
  flat_amount: string;
  percent: string;
  min_amount: string;
  max_amount: string;
  tax_percent: string;
  effective_from: string | null;
  notes: string;
}

export type TariffField = keyof TariffFormValues;
export type TariffIssueKey = "required" | "number" | "negative" | "decimals" | "percent_range" | "tax_decimals" | "min_above_max" | "start_after" | "notes_long";
export interface TariffIssue {
  field: TariffField;
  key: TariffIssueKey;
  /** `start_after`: the latest live start of that currency (ISO date). */
  date?: string;
}

const places = (s: string) => s.trim().split(".")[1]?.length ?? 0;

function amountIssue(field: TariffField, raw: string, maxPlaces: number, percent = false): TariffIssue | null {
  const v = raw.trim();
  if (!D.isDecimal(v)) return { field, key: "number" };
  if (D.isNegative(v)) return { field, key: "negative" };
  if (percent && D.cmp(v, 100) > 0) return { field, key: "percent_range" };
  if (places(v) > maxPlaces) return { field, key: field === "tax_percent" ? "tax_decimals" : "decimals" };
  return null;
}

/**
 * The checks the backend makes on the body (ranges, decimals, min ≤ max) plus "must start after the latest live
 * tariff of that currency", which the server answers with 409 `tariff_not_latest`. Empty list = fine to send.
 */
export function tariffIssues(form: TariffFormValues, live: readonly Pick<BankChargeTariff, "currency" | "effective_from" | "archived_at">[]): TariffIssue[] {
  const out: TariffIssue[] = [];
  const add = (i: TariffIssue | null) => i && out.push(i);
  if (!/^[A-Za-z]{3}$/.test(form.currency.trim())) out.push({ field: "currency", key: "required" });
  if (form.flat_amount.trim()) add(amountIssue("flat_amount", form.flat_amount, 4));
  if (form.percent.trim()) add(amountIssue("percent", form.percent, 4, true));
  if (form.min_amount.trim()) add(amountIssue("min_amount", form.min_amount, 4));
  if (form.max_amount.trim()) add(amountIssue("max_amount", form.max_amount, 4));
  if (form.tax_percent.trim()) add(amountIssue("tax_percent", form.tax_percent, 2, true));
  if (!out.some((i) => i.field === "min_amount" || i.field === "max_amount") && form.min_amount.trim() && form.max_amount.trim() && D.cmp(form.min_amount.trim(), form.max_amount.trim()) > 0) out.push({ field: "max_amount", key: "min_above_max" });
  if (!form.effective_from) out.push({ field: "effective_from", key: "required" });
  else {
    const latest = latestStart(live, form.currency.trim().toUpperCase());
    if (latest && form.effective_from <= latest) out.push({ field: "effective_from", key: "start_after", date: latest });
  }
  if (form.notes.length > 500) out.push({ field: "notes", key: "notes_long" });
  return out;
}

/** The request body: empty optional fields are left out. Call only when `tariffIssues` is empty. */
export function tariffBody(form: TariffFormValues): BankChargeTariffCreate {
  const body: BankChargeTariffCreate = {
    currency: form.currency.trim().toUpperCase(),
    flat_amount: form.flat_amount.trim() || "0",
    tax_percent: form.tax_percent.trim() || "0",
    effective_from: form.effective_from ?? "",
  };
  if (form.percent.trim()) body.percent = form.percent.trim();
  if (form.min_amount.trim()) body.min_amount = form.min_amount.trim();
  if (form.max_amount.trim()) body.max_amount = form.max_amount.trim();
  if (form.notes.trim()) body.notes = form.notes.trim();
  return body;
}

/** A form's numbers as the rule reads them (blank flat and tax are 0, blank optional parts are absent). */
export function termsOfForm(form: TariffFormValues): TariffTerms {
  const opt = (s: string) => (s.trim() ? s.trim() : null);
  return { flat_amount: form.flat_amount.trim() || "0", percent: opt(form.percent), min_amount: opt(form.min_amount), max_amount: opt(form.max_amount), tax_percent: form.tax_percent.trim() || "0" };
}

/** The parts of a tariff worth saying: null and zero ones are left out. Values are trimmed decimals ("0.125", "18"). */
export function tariffParts(t: TariffTerms): { flat: string | null; percent: string | null; min: string | null; max: string | null; tax: string | null } {
  const pos = (v: string | null) => (v !== null && D.isPositive(v) ? D.normalize(v) : null);
  return { flat: pos(t.flat_amount), percent: pos(t.percent), min: pos(t.min_amount), max: pos(t.max_amount), tax: pos(t.tax_percent) };
}

/* ---------------------------------------------------------------- http adapter */

const path = (bank_account_id: string) => ({ bank_account_id });

export const tariffsHttp: TariffsApi = {
  list: (accountId, opts) => api.get("/bank-accounts/{bank_account_id}/charge-tariffs", { path: path(accountId), query: { include_archived: opts?.includeArchived ?? false } }),
  create: (accountId, body) => api.post("/bank-accounts/{bank_account_id}/charge-tariffs", { path: path(accountId), body, idempotencyKey: false }),
  archive: async (accountId, tariffId, ifMatch) => {
    await api.delete("/bank-accounts/{bank_account_id}/charge-tariffs/{tariff_id}", { path: { bank_account_id: accountId, tariff_id: tariffId }, ifMatch });
  },
};

/* ---------------------------------------------------------------- mock adapter (same order and codes as the backend) */

const d4 = (v: string | null | undefined) => (v === null || v === undefined || v === "" ? null : D.round(v, 4));

/** One USD tariff on the default USD account: flat 15.00, no tax, from 1 April 2026. */
function tariffFixtures(): BankChargeTariff[] {
  return [
    {
      id: fixtureId(41, 1),
      bank_account_id: fixtureId(40, 2),
      currency: "USD",
      flat_amount: "15.0000",
      percent: null,
      min_amount: null,
      max_amount: null,
      tax_percent: "0.0000",
      effective_from: "2026-04-01",
      notes: "Schedule of charges for incoming SWIFT payments",
      archived_at: null,
      version: 1,
      created_at: fromNow(-200 * DAY),
    },
  ];
}

export const tariffsTable = mockTable(tariffFixtures, "Tariff");

/** The backend's copy (`app/core/copy/bank_charge_tariffs.py`), word for word. */
const MESSAGES = {
  account_archived: "This bank account is archived.",
  not_latest: "A tariff for this account and currency already starts on or after that date. Add a later one, or archive it first.",
  already_archived: "This tariff is already archived.",
  not_found: "Bank charge tariff not found.",
  if_match_missing: "Send the If-Match header from your last read.",
  if_match_malformed: "If-Match must be an ETag returned by this API.",
} as const;

const ISSUE_TEXT: Record<TariffIssueKey, string> = {
  required: "This field is required.",
  number: "Enter a number.",
  negative: "Enter 0 or more.",
  decimals: "Use at most 4 decimal places.",
  percent_range: "Enter a percent from 0 to 100.",
  tax_decimals: "Use at most 2 decimal places.",
  min_above_max: "The minimum can't be more than the maximum.",
  start_after: "Start after the latest tariff.",
  notes_long: "Use at most 500 characters.",
};

/** 422 on the first body problem (the schema's own checks; the date rule is the service's, below). */
function checkBody(body: BankChargeTariffCreate): void {
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const form: TariffFormValues = {
    currency: str(body.currency),
    flat_amount: str(body.flat_amount),
    percent: str(body.percent),
    min_amount: str(body.min_amount),
    max_amount: str(body.max_amount),
    tax_percent: str(body.tax_percent),
    effective_from: /^\d{4}-\d{2}-\d{2}$/.test(str(body.effective_from)) ? str(body.effective_from) : null,
    notes: str(body.notes),
  };
  const [issue] = tariffIssues(form, []);
  // The model validator reports min above max on the body as a whole, not on a field.
  if (issue?.key === "min_above_max") {
    const msg = "Value error, min_amount must not be above max_amount";
    throw problem(422, msg, { code: "invalid", errors: [{ loc: ["body"], msg, type: "value_error" }] });
  }
  if (issue) throw invalidField(issue.field, ISSUE_TEXT[issue.key], "invalid");
}

export const tariffsMock: TariffsApi = {
  async list(accountId, opts) {
    requirePermission("finance:read");
    checkIncludeArchived(opts?.includeArchived);
    bankAccountsTable.find(accountId);
    const rows = tariffsTable.all().filter((t) => t.bank_account_id === accountId && (opts?.includeArchived || !t.archived_at));
    return respond(groupTariffs(rows).flatMap(([, list]) => list));
  },
  create: (accountId, body) =>
    act(() => {
      requirePermission("finance:write");
      checkBody(body);
      const account = bankAccountsTable.find(accountId);
      if (account.archived_at) throw problem(409, MESSAGES.account_archived, { code: "bank_account_archived" });
      const currency = body.currency.toUpperCase();
      const live = tariffsTable.all().filter((t) => t.bank_account_id === accountId);
      const latest = latestStart(live, currency);
      if (latest && body.effective_from <= latest) throw problem(409, MESSAGES.not_latest, { code: "tariff_not_latest" });
      const row: BankChargeTariff = {
        id: mockUuid(),
        bank_account_id: accountId,
        currency,
        flat_amount: d4(String(body.flat_amount)) ?? "0.0000",
        percent: d4(body.percent === undefined || body.percent === null ? null : String(body.percent)),
        min_amount: d4(body.min_amount === undefined || body.min_amount === null ? null : String(body.min_amount)),
        max_amount: d4(body.max_amount === undefined || body.max_amount === null ? null : String(body.max_amount)),
        tax_percent: d4(String(body.tax_percent)) ?? "0.0000",
        effective_from: body.effective_from,
        notes: body.notes?.trim() ? body.notes.trim() : null,
        archived_at: null,
        version: 1,
        created_at: nowIso(),
      };
      tariffsTable.insert(row);
      return row;
    }),
  archive: (accountId, tariffId, ifMatch) =>
    act(() => {
      requirePermission("finance:write");
      // The endpoint parses If-Match before the service runs: missing is 428, malformed is 412.
      if (!ifMatch.trim()) throw problem(428, MESSAGES.if_match_missing);
      if (!/^(?:W\/)?"\d+"$/.test(ifMatch.trim())) throw problem(412, MESSAGES.if_match_malformed);
      bankAccountsTable.find(accountId);
      const row = tariffsTable.maybe(tariffId);
      if (!row || row.bank_account_id !== accountId) throw problem(404, MESSAGES.not_found);
      if (row.archived_at) throw problem(409, MESSAGES.already_archived, { code: "already_archived" });
      checkIfMatch(row.version, ifMatch);
      tariffsTable.put({ ...row, archived_at: nowIso(), version: row.version + 1 });
    }),
};

export const tariffsApi = byMode<TariffsApi>({ mock: tariffsMock, http: tariffsHttp });

/** Serve the generated tariff operations in mock mode too. */
export function registerTariffMockOps(): void {
  defineMockOp("list_charge_tariffs", ({ path: p, query }) => tariffsMock.list(p!.bank_account_id, { includeArchived: !!query?.include_archived }));
  defineMockOp("create_charge_tariff", ({ path: p, body }) => tariffsMock.create(p!.bank_account_id, body!));
  defineMockOp("archive_charge_tariff", async ({ path: p, ifMatch }) => {
    await tariffsMock.archive(p!.bank_account_id, p!.tariff_id, ifMatch ?? "");
    return undefined as never;
  });
}
registerTariffMockOps();
