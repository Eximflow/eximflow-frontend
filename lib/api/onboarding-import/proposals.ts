"use client";

// IMX-05 Review tab: the proposed records of an onboarding import (types, operations, hooks). The batch and file
// operations live beside this file; the mock is in ./proposals-mock.ts.
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { callOp, opKey } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { useInfiniteOp, useOpMutation } from "@/lib/api/core/hooks";
import type { Schema } from "@/lib/api/core/typed";
import type { Permission } from "@/lib/permissions-map";
import { onboardingImportKeys } from "./hooks";
import type { ProposalKind } from "./types";

export type OnboardingProposal = Schema<"OnboardingProposalRead">;
export type ProposalStatus = Schema<"ProposalStatus">;
export type ProposalSource = Schema<"ProposalSource">;
export type ProposalDecision = Schema<"ProposalDecision">;
export type ProposalFieldIssue = Schema<"FieldIssue">;
export type ProposalRecordRef = Schema<"RecordRef">;
export type DecideResult = Schema<"DecideResult">;
export type DecideResults = Schema<"DecideResults">;

/** The proposal fields of each kind, in the order the sheet shows them (backend PROPOSAL_FIELDS). */
export const PROPOSAL_FIELDS: Record<ProposalKind, readonly string[]> = {
  party: [
    "legal_name", "display_name", "roles", "country", "tax_id", "email", "website", "phone", "whatsapp", "contact_name", "address_line1", "address_line2", "city", "region", "postal_code",
    "default_currency", "payment_terms_days", "default_incoterm", "default_incoterm_place", "notes",
  ],
  product: ["sku", "name", "description", "hs_code", "unit", "origin_country", "default_packing", "net_weight_per_unit", "weight_unit"],
  company_registration: ["type_code", "number", "country", "issuer", "valid_to"],
  company_bank_account: ["label", "currency", "country", "account_holder", "bank_name", "bank_address", "account_number", "iban", "swift_bic", "routing_code", "routing_type", "ad_code"],
  numbering_series: ["key", "template", "reset", "next_value"],
};

/** Bank fields the backend masks (`•••• 1234`) for a reader without `bank:reveal`. */
export const MASKED_BANK_FIELDS: ReadonlySet<string> = new Set(["account_number", "iban", "routing_code", "ad_code"]);

/** What a person needs to accept each kind (reading and editing any proposal needs `master:write`). */
export const KIND_PERMISSION: Record<ProposalKind, Permission> = {
  party: "master:write",
  product: "master:write",
  company_registration: "settings:manage",
  numbering_series: "settings:manage",
  company_bank_account: "finance:write",
};

/** The most proposals one `decide` call takes (and the most rows that can be selected). */
export const MAX_DECIDE = 200;
/** A value the reading was less sure of than this is highlighted (the vision cap). */
export const LOW_FIELD_CONFIDENCE = 0.6;
/** Backend limit of one edited value. */
export const MAX_VALUE_CHARS = 2000;
/** Rows per page of the review list. */
export const PROPOSALS_PAGE = 50;

/** Warning codes whose value was inferred by EximFlow: shown as a suggestion. */
export const SUGGESTION_CODES: ReadonlySet<string> = new Set(["from_document_terms", "sku_generated"]);

export type ProposalFilters = {
  kind?: ProposalKind | null;
  /** Null lists every status (the backend default). */
  status?: ProposalStatus | null;
  hasErrors?: boolean;
  duplicates?: boolean;
};

const ID = (id: string) => ({ onboarding_import_id: id });

/** The name a proposal is listed under (legal_name / name / number / label / key). */
export function proposalName(p: Pick<OnboardingProposal, "kind" | "values">): string {
  const v = p.values;
  const pick = p.kind === "party" ? [v.legal_name, v.display_name] : p.kind === "product" ? [v.name, v.sku] : p.kind === "company_registration" ? [[v.type_code, v.number].filter(Boolean).join(" ") || undefined] : p.kind === "company_bank_account" ? [v.label, v.bank_name] : [v.key];
  return pick.find((x) => !!x && x.trim()) ?? "";
}

/** Whether `field` of this proposal is masked for the reader and so read-only. */
export function isMaskedField(p: Pick<OnboardingProposal, "kind">, field: string, canReveal: boolean): boolean {
  return p.kind === "company_bank_account" && !canReveal && MASKED_BANK_FIELDS.has(field);
}

/** The fields that differ from the proposal's values: `null` clears one. Fields in `skip` (masked) are never sent. */
export function changedValues(p: Pick<OnboardingProposal, "values">, draft: Record<string, string>, skip: ReadonlySet<string> = new Set()): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [field, raw] of Object.entries(draft)) {
    if (skip.has(field)) continue;
    const next = raw.trim();
    const before = (p.values[field] ?? "").trim();
    if (next === before) continue;
    out[field] = next === "" ? null : next;
  }
  return out;
}

/** The accept permission the person lacks for this kind, or null. */
export function missingAcceptPermission(kind: ProposalKind, permissions: readonly string[]): Permission | null {
  const needed = KIND_PERMISSION[kind];
  return permissions.includes(needed) ? null : needed;
}

/** Where a created or linked record opens (null where there is no record screen). */
export function recordHref(ref: Pick<ProposalRecordRef, "type" | "id"> | null | undefined): string | null {
  if (!ref) return null;
  const id = encodeURIComponent(ref.id);
  switch (ref.type) {
    case "party":
      return `/parties/${id}`;
    case "product":
      return `/products/${id}`;
    case "company_registration":
      return "/settings/registrations";
    case "company_bank_account":
      return "/settings/bank-accounts";
    case "numbering_series":
      return "/settings/numbering";
    default:
      return null;
  }
}

/** `If-Match` for a proposal read earlier. */
export const proposalIfMatch = (p: Pick<OnboardingProposal, "version">) => etagFor(p.version);

/* ------------------------------------------------------------------ operations */

/** Change fields of an undecided proposal; only changed fields are sent (`null` clears). 200 = re-validated proposal. */
export function editProposal(p: Pick<OnboardingProposal, "id" | "onboarding_import_id" | "version">, values: Record<string, string | null>): Promise<OnboardingProposal> {
  return callOp("edit_onboarding_proposal", { path: { ...ID(p.onboarding_import_id), proposal_id: p.id }, body: { values }, ifMatch: proposalIfMatch(p) });
}

/** Accept: creates the record (`created`) or, for a duplicate with `asNew` false, links to the existing one (`linked`). */
export function acceptProposal(p: Pick<OnboardingProposal, "id" | "onboarding_import_id" | "version">, asNew = false): Promise<OnboardingProposal> {
  return callOp("accept_onboarding_proposal", { path: { ...ID(p.onboarding_import_id), proposal_id: p.id }, body: { as_new: asNew }, ifMatch: proposalIfMatch(p) });
}

export function rejectProposal(p: Pick<OnboardingProposal, "id" | "onboarding_import_id" | "version">): Promise<OnboardingProposal> {
  return callOp("reject_onboarding_proposal", { path: { ...ID(p.onboarding_import_id), proposal_id: p.id }, ifMatch: proposalIfMatch(p) });
}

/**
 * Decide many at once: one request of 1..200 ids; the answer lists each id in request order with its new status or the
 * error that kept it undecided (one refusal doesn't undo the others). Bulk accept never sends `as_new: true`.
 */
export function decideProposals(importId: string, decision: ProposalDecision, ids: readonly string[]): Promise<DecideResults> {
  if (ids.length < 1 || ids.length > MAX_DECIDE) return Promise.reject(new RangeError(`Decide takes 1 to ${MAX_DECIDE} proposals at a time.`));
  if (new Set(ids).size !== ids.length) return Promise.reject(new RangeError("Each proposal can be listed only once."));
  return callOp("decide_onboarding_proposals", { path: ID(importId), body: { decision, ids: [...ids], as_new: false } });
}

/* ------------------------------------------------------------------ cache */

const isProposalList = (key: readonly unknown[], importId: string) => key[1] === "list_onboarding_proposals" && (key[2] as { path?: { onboarding_import_id?: string } } | undefined)?.path?.onboarding_import_id === importId;

type Infinite = { pages: { items: OnboardingProposal[]; next_cursor?: string | null }[]; pageParams: unknown[] } | undefined;

/** Put a proposal the server just returned into every cached list of its batch, so the row shows its new state. */
export function patchProposal(client: QueryClient, next: Pick<OnboardingProposal, "id" | "onboarding_import_id"> & Partial<OnboardingProposal>): void {
  client.setQueriesData<Infinite>({ predicate: (q) => isProposalList(q.queryKey, next.onboarding_import_id) }, (old) =>
    old ? { ...old, pages: old.pages.map((pg) => ({ ...pg, items: pg.items.map((row) => (row.id === next.id ? { ...row, ...next } : row)) })) } : old,
  );
}

/** Refetch the batch (its counts changed) and, when asked, the lists. */
export function refreshAfterDecision(client: QueryClient, importId: string, lists = false): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: onboardingImportKeys.detail(importId) }),
    client.invalidateQueries({ queryKey: ["onboarding-imports", "list_onboarding_imports"] }),
    lists ? client.invalidateQueries({ predicate: (q) => isProposalList(q.queryKey, importId) }) : undefined,
  ]);
}

/* ------------------------------------------------------------------ hooks */

/** The proposals of a batch, filtered; kind first, most seen first. */
export function useOnboardingProposals(importId: string | null | undefined, filters: ProposalFilters, enabled = true) {
  const query = {
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.hasErrors ? { has_errors: true } : {}),
    ...(filters.duplicates ? { duplicates: true } : {}),
  };
  return useInfiniteOp("list_onboarding_proposals", { path: ID(importId ?? ""), query }, { enabled: !!importId && enabled, limit: PROPOSALS_PAGE });
}

/** The key of a proposals list, for tests. */
export const proposalListKey = (importId: string, query: Record<string, unknown> = {}) => [...opKey("list_onboarding_proposals", { path: ID(importId), query }), "infinite"] as const;

export function useEditProposal() {
  const client = useQueryClient();
  const m = useOpMutation("edit_onboarding_proposal", { invalidate: [] });
  return {
    ...m,
    edit: async (p: Pick<OnboardingProposal, "id" | "onboarding_import_id" | "version">, values: Record<string, string | null>) => {
      const next = await m.mutateAsync({ path: { ...ID(p.onboarding_import_id), proposal_id: p.id }, body: { values }, ifMatch: proposalIfMatch(p) });
      patchProposal(client, next);
      return next;
    },
  };
}

/** Accept, link or reject one proposal; the row is updated in place and the batch's counts are refetched. */
export function useDecideProposal() {
  const client = useQueryClient();
  const accept = useOpMutation("accept_onboarding_proposal", { invalidate: [] });
  const reject = useOpMutation("reject_onboarding_proposal", { invalidate: [] });
  const settle = async (next: OnboardingProposal) => {
    patchProposal(client, next);
    await refreshAfterDecision(client, next.onboarding_import_id);
    return next;
  };
  return {
    accepting: accept.isPending,
    rejecting: reject.isPending,
    accept: async (p: Pick<OnboardingProposal, "id" | "onboarding_import_id" | "version">, asNew = false) =>
      settle(await accept.mutateAsync({ path: { ...ID(p.onboarding_import_id), proposal_id: p.id }, body: { as_new: asNew }, ifMatch: proposalIfMatch(p) })),
    reject: async (p: Pick<OnboardingProposal, "id" | "onboarding_import_id" | "version">) =>
      settle(await reject.mutateAsync({ path: { ...ID(p.onboarding_import_id), proposal_id: p.id }, ifMatch: proposalIfMatch(p) })),
  };
}

/** Accept or reject many; each result's status is put on its row, and the batch's counts are refetched. */
export function useDecideMany(importId: string) {
  const client = useQueryClient();
  const m = useOpMutation("decide_onboarding_proposals", { invalidate: [] });
  return {
    isPending: m.isPending,
    decide: async (decision: ProposalDecision, ids: readonly string[]): Promise<DecideResults> => {
      if (ids.length < 1 || ids.length > MAX_DECIDE) throw new RangeError(`Decide takes 1 to ${MAX_DECIDE} proposals at a time.`);
      const res = await m.mutateAsync({ path: ID(importId), body: { decision, ids: [...ids], as_new: false } });
      // A row someone else already decided comes back with an error and its decided status: show that status too.
      for (const r of res.results) if (r.status && r.status !== "proposed") patchProposal(client, { id: r.id, onboarding_import_id: importId, status: r.status });
      const stale = res.results.some((r) => r.error?.code === "proposal_not_found");
      await refreshAfterDecision(client, importId, stale);
      return res;
    },
  };
}
