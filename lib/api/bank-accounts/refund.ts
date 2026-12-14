/**
 * Refund account status on company bank accounts (SET-04, INC-04; BE #880): types, the pack rule the screens read,
 * the banner decision and the server rules the mock copies (`refund_account_service`).
 */
import type { Schema } from "@/lib/api/core/typed";
import type { BankAccount } from "./logic";

export type RefundAccountStatus = Schema<"RefundAccountStatus">;
export type RefundAccountRule = Schema<"PayoutAccountRuleRead">;
export type RefundStatusUpdate = Schema<"RefundAccountStatusUpdate">;

export const REFUND_STATUSES: readonly RefundAccountStatus[] = ["none", "registered", "validated", "not_validated"];

/** Changing one of these on an account resets `validated` / `not_validated` to `registered` (server rule). */
export const REFUND_IDENTITY_FIELDS = ["account_number", "iban", "routing_code", "ad_code", "account_holder", "bank_name"] as const;

/** The rule an account can be registered under: the first whose currency is open or equals the account's. */
export function ruleForAccount(rules: readonly RefundAccountRule[], account: Pick<BankAccount, "currency">): RefundAccountRule | null {
  return rules.find((r) => r.currency === null || r.currency === account.currency) ?? null;
}

/** The entity's live accounts that a refund can be paid into. */
export function refundAccounts(accounts: readonly BankAccount[], rules: readonly RefundAccountRule[]): BankAccount[] {
  return accounts.filter((a) => !a.archived_at && ruleForAccount(rules, a));
}

export type RefundBannerState = "none" | "warn" | "block";

/** INC-04: nothing when the pack has no rule, no account fits it, or one is validated; `block` when one is explicitly not validated. */
export function refundBannerState(accounts: readonly BankAccount[], rules: readonly RefundAccountRule[]): RefundBannerState {
  if (!rules.length) return "none";
  const mine = refundAccounts(accounts, rules);
  if (!mine.length || mine.some((a) => a.refund_account_status === "validated")) return "none";
  return mine.some((a) => a.refund_account_status === "not_validated") ? "block" : "warn";
}

/** The worst state over the entities: each entity is judged on its own accounts and its own rules (the backend blocker is per entity). */
export function refundBannerStateAcrossEntities(accounts: readonly BankAccount[], rulesFor: (a: Pick<BankAccount, "entity_id">) => readonly RefundAccountRule[]): RefundBannerState {
  const groups = new Map<string, BankAccount[]>();
  for (const a of accounts) groups.set(a.entity_id ?? "", [...(groups.get(a.entity_id ?? "") ?? []), a]);
  let worst: RefundBannerState = "none";
  for (const group of groups.values()) {
    const state = refundBannerState(group, rulesFor(group[0]));
    if (state === "block") return "block";
    if (state === "warn") worst = "warn";
  }
  return worst;
}

/** `true` when the account was checked (validated / not validated) and a details edit voided it. */
export function refundStatusReset(before: Pick<BankAccount, "refund_account_status">, after: Pick<BankAccount, "refund_account_status">): boolean {
  return (before.refund_account_status === "validated" || before.refund_account_status === "not_validated") && after.refund_account_status === "registered";
}

/** The error code of a refund-status 422 → the form field it belongs to (`not_in_pack` has none). */
export function refundErrorField(code: string | undefined): "status" | "checked_on" | null {
  return code === "refund_account_currency" ? "status" : code === "refund_account_checked_on" ? "checked_on" : null;
}

/** Mock: a synthetic India rule (two made-up sources), mirroring the backend's IGST refund account. */
export const MOCK_REFUND_RULE: RefundAccountRule = {
  programme_code: "IGST_REFUND",
  programme_name: "IGST refund",
  label: "Bank account registered on ICEGATE for export incentives (IGST refund)",
  authority: "ICEGATE / PFMS",
  where_to_check: "ICEGATE: IEC-wise PFMS invalidated accounts report",
  currency: "INR",
  sources: ["https://example.org/refund-accounts/registration-guide", "https://example.org/refund-accounts/notice-45"],
  accessed_on: "2026-12-11",
  verified: false,
  verify: "That the refund account must be an INR account.",
};

/** The server's sentences (backend `copy/refund_accounts.py`). */
export const REFUND_COPY = {
  notInPack: "Refunds in this entity's country aren't paid into a registered account, so there's no refund status to record.",
  currency: (currency: string, label: string, accountCurrency: string) => `Only a ${currency} account can be the ${label}. Set this ${accountCurrency} account to 'not registered' or choose another account.`,
  checkedOn: (today: string) => `The date you checked can't be after today (${today}).`,
} as const;
