/** Tally (TLY-01): what the screen derives from the server's shapes. The backend validates and computes the rest. */
import type { MappingsRead, MappingsUpdate, MasterName, SyncCounts, TallyConnection, TallyStatus } from "./api";

/**
 * Every key `set_tally_mappings` accepts (`MappingsUpdate`, `extra="forbid"`). Typed as a record over the update
 * keys, so a field the backend adds fails typecheck here instead of being dropped from the PUT body.
 */
const UPDATE_KEYS: Record<keyof MappingsUpdate, true> = {
  enabled: true,
  company_name: true,
  sync_from: true,
  sales_ledger: true,
  credit_note_ledger: true,
  debit_note_ledger: true,
  bank_ledger: true,
  bank_ledgers: true,
  bank_charges_ledger: true,
  forex_gain_loss_ledger: true,
  round_off_ledger: true,
  tax_ledger: true,
  sales_voucher_type: true,
  receipt_voucher_type: true,
  credit_note_voucher_type: true,
  debit_note_voucher_type: true,
  party_ledger_template: true,
  customer_group: true,
  party_ledgers: true,
  currency_mode: true,
  rate_source: true,
  rate_max_age_days: true,
  purchase_ledger: true,
  expense_ledger: true,
  input_tax_ledger: true,
  input_igst_ledger: true,
  input_cgst_ledger: true,
  input_sgst_ledger: true,
  purchase_voucher_type: true,
  payment_voucher_type: true,
  supplier_group: true,
};
export const MAPPING_UPDATE_KEYS = Object.keys(UPDATE_KEYS) as (keyof MappingsUpdate)[];

/**
 * The PUT body for a loaded mapping: exactly the update keys (read-only extras such as `version`, `tally`,
 * `tax_label` stripped). The per-record overrides `bank_ledgers` / `party_ledgers` go back unchanged: PUT
 * replaces the whole mapping, so leaving them out would wipe them.
 */
export function mappingUpdateBody(read: MappingsRead | MappingsUpdate): MappingsUpdate {
  const src = read as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of MAPPING_UPDATE_KEYS) {
    const v = src[k];
    out[k] = v === undefined ? (k === "bank_ledgers" || k === "party_ledgers" ? {} : null) : v;
  }
  return out as unknown as MappingsUpdate;
}

/** Tally company names the bridges report, case-insensitively de-duplicated, in the order they arrive. */
export function companyOptions(status: Pick<TallyStatus, "bridges"> | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const b of status?.bridges ?? []) {
    for (const c of b.companies) {
      const key = c.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(c);
    }
  }
  return out;
}

/** Items a person has to look at: failed plus needs attention. */
export function needsAttentionCount(counts: Pick<SyncCounts, "failed" | "needs_attention">): number {
  return counts.failed + counts.needs_attention;
}

/** Items waiting to reach Tally: pending plus leased to a bridge. */
export function waitingCount(counts: Pick<SyncCounts, "pending" | "leased">): number {
  return counts.pending + counts.leased;
}

export function connectionTone(c: TallyConnection): "ok" | "warn" | "block" | "neutral" {
  return c === "online" ? "ok" : c === "offline" ? "block" : c === "waiting_for_bridge" ? "warn" : "neutral";
}

/** Names from the Tally masters as picker values; the current value stays listed even when Tally lacks it. */
export function masterOptions(names: readonly MasterName[], current?: string | null): string[] {
  const list = names.map((n) => n.name);
  return current && !list.includes(current) ? [current, ...list] : list;
}

/** The only client check: turning sync on needs a company (the backend answers 422 `company_required` too). */
export function mappingClientErrors(body: Pick<MappingsUpdate, "enabled" | "company_name">): Partial<Record<keyof MappingsUpdate, "company_required">> {
  return body.enabled && !body.company_name?.trim() ? { company_name: "company_required" } : {};
}
