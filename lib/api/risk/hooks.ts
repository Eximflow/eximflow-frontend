"use client";

/**
 * TanStack Query hooks for the risk domain (SCR-01, the party record's Screenings tab, INS-01). Screens use only these. Writes to
 * versioned records take the `version` the person loaded (sent as If-Match: 412 when someone saved since);
 * creates keep one Idempotency-Key per logical create until it succeeds; edits and decisions apply optimistically
 * and roll back on error.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { DEFAULT_PAGE_SIZE, useCursorList } from "@/lib/api/core/pagination";
import { riskApi } from "./adapter";
import { defined, invalidate, patchLists, rollback, snapshot } from "./cache";
import { riskKeys } from "./keys";
import { rollup } from "./logic/screening";
import type {
  DeclarationCreate,
  DeclarationFilters,
  DeclarationTransition,
  DeclarationUpdate,
  InsuranceDeclaration,
  InsurancePolicy,
  MatchDecide,
  Page,
  PolicyCreate,
  PolicyFilters,
  PolicyUpdate,
  Screening,
  ScreeningDetail,
  ScreeningFilters,
  ScreeningMatch,
} from "./types";

/* ---------------- screening ---------------- */

export function useScreeningLists() {
  return useQuery({ queryKey: riskKeys.screeningLists(), queryFn: ({ signal }) => riskApi.listScreeningLists({ signal }), staleTime: 5 * 60_000 });
}

/** SCR-01: the log, newest first (`items`, `loadMore()`, `hasMore`). */
export function useScreenings(filters: ScreeningFilters = {}, options: { limit?: number; enabled?: boolean } = {}) {
  const limit = options.limit ?? DEFAULT_PAGE_SIZE;
  return useCursorList<Screening, Page<Screening>>({
    queryKey: [...riskKeys.screeningList(filters), limit],
    fetchPage: (cursor, signal) => riskApi.listScreenings(filters, { cursor, limit, signal }),
    enabled: options.enabled,
  });
}

export function useScreening(id: string | null | undefined) {
  return useQuery({ queryKey: riskKeys.screening(id ?? ""), queryFn: ({ signal }) => riskApi.getScreening(id as string, { signal }), enabled: !!id });
}

/** PTY-03 Screenings tab: one party's runs, newest first (`items`, `loadMore()`, `hasMore`). */
export function usePartyScreenings(partyId: string | null | undefined, options: { limit?: number } = {}) {
  const limit = options.limit ?? DEFAULT_PAGE_SIZE;
  return useCursorList<Screening, Page<Screening>>({
    queryKey: [...riskKeys.partyScreenings(partyId ?? ""), limit],
    fetchPage: (cursor, signal) => riskApi.listPartyScreenings(partyId as string, { cursor, limit, signal }),
    enabled: !!partyId,
  });
}

/** "Screen now" (screen_party; master:write). */
export function useRunScreening() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ partyId }: { partyId: string }) => riskApi.runScreening(partyId, { idempotencyKey: idem.key() }),
    onSuccess: (s) => {
      idem.reset();
      qc.setQueryData<ScreeningDetail>(riskKeys.screening(s.id), s);
      return invalidate(qc, riskKeys.screenings, riskKeys.partyScreenings(s.party_id));
    },
  });
}

/** Clear, confirm or authorise a match. Optimistic on the open screening and the log's counts. */
export function useDecideMatch(screeningId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ matchId, body, version }: { matchId: string; body: MatchDecide; version: number }) => riskApi.decideMatch(matchId, body, { ifMatch: etagFor(version), idempotencyKey: idem.key() }),
    onMutate: async ({ matchId, body }) => {
      const snap = await snapshot(qc, riskKeys.screening(screeningId), riskKeys.screenings);
      let counts: ReturnType<typeof rollup> | null = null;
      qc.setQueryData<ScreeningDetail>(riskKeys.screening(screeningId), (d) => {
        if (!d) return d;
        const matches = d.matches.map((m): ScreeningMatch =>
          m.id === matchId ? { ...m, status: body.decision, decision_reason: body.reason, authorisation_reference: body.authorisation_reference ?? m.authorisation_reference } : m,
        );
        counts = rollup(matches);
        return { ...d, ...counts, matches };
      });
      if (counts) patchLists<Screening>(qc, ["screenings", "list"], (s) => (s.id === screeningId ? { ...s, ...(counts as ReturnType<typeof rollup>) } : s));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: () => idem.reset(),
    onSettled: (m) => invalidate(qc, riskKeys.screenings, ...(m ? [riskKeys.partyScreenings(m.party_id), ["parties", "detail", m.party_id] as const] : [])),
  });
}

/* ---------------- policies ---------------- */

export function usePolicies(filters: PolicyFilters = {}, options: { limit?: number; enabled?: boolean } = {}) {
  const limit = options.limit ?? DEFAULT_PAGE_SIZE;
  return useCursorList<InsurancePolicy, Page<InsurancePolicy>>({
    queryKey: [...riskKeys.policyList(filters), limit],
    fetchPage: (cursor, signal) => riskApi.listPolicies(filters, { cursor, limit, signal }),
    enabled: options.enabled,
  });
}

export function usePolicy(id: string | null | undefined) {
  return useQuery({ queryKey: riskKeys.policy(id ?? ""), queryFn: ({ signal }) => riskApi.getPolicy(id as string, { signal }), enabled: !!id });
}

export function useCreatePolicy() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PolicyCreate) => riskApi.createPolicy(body, { idempotencyKey: idem.key() }),
    onSuccess: (p) => {
      idem.reset();
      qc.setQueryData(riskKeys.policy(p.id), p);
      return invalidate(qc, riskKeys.policies);
    },
  });
}

export function useUpdatePolicy(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ patch, version }: { patch: PolicyUpdate; version: number }) => riskApi.updatePolicy(id, patch, { ifMatch: etagFor(version) }),
    onMutate: async ({ patch }) => {
      const snap = await snapshot(qc, riskKeys.policy(id), riskKeys.policies);
      const d = defined(patch) as Partial<InsurancePolicy>;
      qc.setQueryData<InsurancePolicy>(riskKeys.policy(id), (p) => (p ? { ...p, ...d } : p));
      patchLists<InsurancePolicy>(qc, ["insurance-policies", "list"], (p) => (p.id === id ? { ...p, ...d } : p));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (p) => qc.setQueryData(riskKeys.policy(id), p),
    onSettled: () => invalidate(qc, riskKeys.policies),
  });
}

export function useArchivePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => riskApi.archivePolicy(id, { ifMatch: etagFor(version) }),
    onSuccess: () => invalidate(qc, riskKeys.policies),
  });
}

export function useRestorePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string }) => riskApi.restorePolicy(id),
    onSuccess: (p) => {
      qc.setQueryData(riskKeys.policy(p.id), p);
      return invalidate(qc, riskKeys.policies);
    },
  });
}

/* ---------------- declarations ---------------- */

export function useDeclarations(filters: DeclarationFilters = {}, options: { limit?: number; enabled?: boolean } = {}) {
  const limit = options.limit ?? DEFAULT_PAGE_SIZE;
  return useCursorList<InsuranceDeclaration, Page<InsuranceDeclaration>>({
    queryKey: [...riskKeys.declarationList(filters), limit],
    fetchPage: (cursor, signal) => riskApi.listDeclarations(filters, { cursor, limit, signal }),
    enabled: options.enabled,
  });
}

export function useDeclaration(id: string | null | undefined) {
  return useQuery({ queryKey: riskKeys.declaration(id ?? ""), queryFn: ({ signal }) => riskApi.getDeclaration(id as string, { signal }), enabled: !!id });
}

export function useCreateDeclaration() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: DeclarationCreate) => riskApi.createDeclaration(body, { idempotencyKey: idem.key() }),
    onSuccess: (d) => {
      idem.reset();
      qc.setQueryData(riskKeys.declaration(d.id), d);
      return invalidate(qc, riskKeys.declarations, riskKeys.policy(d.policy_id));
    },
  });
}

export function useUpdateDeclaration(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ patch, version }: { patch: DeclarationUpdate; version: number }) => riskApi.updateDeclaration(id, patch, { ifMatch: etagFor(version) }),
    onMutate: async ({ patch }) => {
      const snap = await snapshot(qc, riskKeys.declaration(id));
      qc.setQueryData<InsuranceDeclaration>(riskKeys.declaration(id), (d) => (d ? { ...d, ...(defined(patch) as Partial<InsuranceDeclaration>) } : d));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (d) => qc.setQueryData(riskKeys.declaration(id), d),
    onSettled: () => invalidate(qc, riskKeys.declarations),
  });
}

export function useArchiveDeclaration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => riskApi.archiveDeclaration(id, { ifMatch: etagFor(version) }),
    onSuccess: () => invalidate(qc, riskKeys.declarations, riskKeys.policies),
  });
}

/** Declare (sends to the insurer; the person's click is the approval), certify or cancel. Optimistic status. */
export function useTransitionDeclaration(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ body, version }: { body: DeclarationTransition; version: number }) => riskApi.transitionDeclaration(id, body, { ifMatch: etagFor(version), idempotencyKey: idem.key() }),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, riskKeys.declaration(id), riskKeys.declarations);
      qc.setQueryData<InsuranceDeclaration>(riskKeys.declaration(id), (d) => (d ? { ...d, status: body.to } : d));
      patchLists<InsuranceDeclaration>(qc, ["insurance-declarations", "list"], (d) => (d.id === id ? { ...d, status: body.to } : d));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (d) => {
      idem.reset();
      qc.setQueryData(riskKeys.declaration(id), d);
    },
    onSettled: (d) => invalidate(qc, riskKeys.declarations, ...(d ? [riskKeys.policy(d.policy_id)] : [riskKeys.policies])),
  });
}
