"use client";

/**
 * TanStack Query hooks for Cases (CAS-01, CAS-02). Keys follow F0's `opKey` convention, so `["cases"]` invalidates
 * the whole domain. Writes update the open record at once (optimistic), roll back if the server refuses, and refetch.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor, opKey } from "@/lib/api/core";
import { useCursorList } from "@/lib/api/core/pagination";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCanSeeArchived } from "@/lib/permissions";
import { casesApi } from "./index";
import { caseForThread } from "./logic";
import type { CaseCreate, CaseFromThread, CaseLinkCreate, CaseListQuery, CasePage, CaseRead, CaseSettingsUpdate, CaseTransition, CaseUpdate } from "./types";

export const caseKeys = {
  all: ["cases"] as const,
  lists: () => opKey("list_cases") as readonly unknown[],
  list: (q: CaseListQuery) => [...opKey("list_cases", { query: q }), "infinite"] as const,
  detail: (id: string) => opKey("get_case", { path: { case_id: id } }),
  forThreads: () => ["cases", "for-threads"] as const,
  settings: () => opKey("get_case_settings"),
  linkTargets: (q: string) => ["cases", "link-targets", q] as const,
};

/* ------------------------------------------------------------------ reads */

/** CAS-01: cases for the filters, newest first, loading more as the list scrolls. */
export function useCases(q: CaseListQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<CaseRead, CasePage>({
    queryKey: caseKeys.list(q),
    fetchPage: (cursor, signal) => casesApi.list({ ...q, cursor, limit: q.limit ?? 50 }, signal),
    enabled: opts.enabled,
  });
}

/** CAS-02: one case. */
export function useCase(id: string | null | undefined) {
  return useQuery({ queryKey: caseKeys.detail(id ?? ""), queryFn: ({ signal }) => casesApi.get(id!, signal), enabled: !!id });
}

/**
 * The case a conversation was opened as. `list_cases` has no thread filter, so this lists the party's cases
 * (archived included) and matches on `message_thread_id`; `data` is null when the conversation has no case.
 * Skipped when the conversation has no party (it can't have a case).
 */
export function useCaseForThread(threadId: string | null | undefined, partyId: string | null | undefined, opts: { enabled?: boolean } = {}) {
  const canSeeArchived = useCanSeeArchived();
  return useQuery({
    queryKey: [...caseKeys.forThreads(), threadId ?? "", partyId ?? "", canSeeArchived],
    queryFn: async ({ signal }) => caseForThread((await casesApi.list({ party_id: partyId!, ...(canSeeArchived ? { include_archived: true } : {}), limit: 200 }, signal)).items, threadId),
    enabled: !!threadId && !!partyId && (opts.enabled ?? true),
  });
}

/** Parties to filter the list by: `GET /parties?q=`. */
export function usePartyOptionsLoader() {
  return (q: string) => casesApi.partyOptions(q);
}

/** CASE settings: response hours per priority. */
export function useCaseSettings() {
  return useQuery({ queryKey: caseKeys.settings(), queryFn: ({ signal }) => casesApi.getSettings(signal) });
}

/** Orders, shipments, invoices and returns the "Link a record" picker offers. */
export function useCaseLinkTargets(q: string, enabled = true) {
  return useQuery({ queryKey: caseKeys.linkTargets(q), queryFn: ({ signal }) => casesApi.linkTargets(q, signal), enabled, placeholderData: (prev) => prev });
}

/* ------------------------------------------------------------------ writes */

function useAfterWrite() {
  const qc = useQueryClient();
  return (c: CaseRead) => {
    qc.setQueryData(caseKeys.detail(c.id), c);
    return Promise.all([qc.invalidateQueries({ queryKey: caseKeys.lists() }), qc.invalidateQueries({ queryKey: caseKeys.forThreads() }), qc.invalidateQueries({ queryKey: ["audit"] })]);
  };
}

/** Open a case by hand; one Idempotency-Key per logical create. */
export function useCreateCase() {
  const idem = useIdempotencyKey();
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: CaseCreate) => casesApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: (c) => {
      idem.reset();
      return after(c);
    },
  });
}

/** CAS-03: open a case from an inbox conversation. 409 `thread_already_has_case` → look the case up and show it. */
export function useCreateCaseFromThread() {
  const qc = useQueryClient();
  const after = useAfterWrite();
  return useMutation({
    mutationFn: ({ threadId, body }: { threadId: string; body: CaseFromThread }) => casesApi.createFromThread(threadId, body),
    onSuccess: (c) => after(c),
    // 409 thread_already_has_case: someone else opened it; refresh so the thread shows that case's link.
    onError: () => qc.invalidateQueries({ queryKey: caseKeys.forThreads() }),
  });
}

export interface CaseUpdateVars {
  id: string;
  /** The version the person saw (If-Match). */
  version: number;
  patch: CaseUpdate;
}

/** Owner, priority, subject, description (`PATCH`, If-Match). 412 → ConflictError: reload and try again. */
export function useUpdateCase() {
  const qc = useQueryClient();
  const after = useAfterWrite();
  return useMutation({
    mutationFn: ({ id, version, patch }: CaseUpdateVars) => casesApi.update(id, patch, etagFor(version)),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: caseKeys.detail(id) });
      const prev = qc.getQueryData<CaseRead>(caseKeys.detail(id));
      if (prev) {
        const clean = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && k !== "owner_id" && k !== "category")) as Partial<CaseRead>;
        qc.setQueryData(caseKeys.detail(id), { ...prev, ...clean, ...("owner_id" in patch ? { owner_id: patch.owner_id ?? null } : {}) });
      }
      return { prev };
    },
    onError: (_e, v, ctx) => qc.setQueryData(caseKeys.detail(v.id), ctx?.prev),
    onSuccess: (c) => after(c),
    onSettled: (_d, _e, v) => qc.invalidateQueries({ queryKey: caseKeys.detail(v.id) }),
  });
}

/** Waiting on party / us, resolve (with a note), close, reopen (`POST …/transitions`, If-Match). */
export function useTransitionCase() {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: ({ id, version, body }: { id: string; version: number; body: CaseTransition }) => casesApi.transition(id, body, etagFor(version)),
    onSuccess: (c) => after(c),
  });
}

export function useAddCaseLink() {
  const after = useAfterWrite();
  return useMutation({ mutationFn: ({ id, body }: { id: string; body: CaseLinkCreate }) => casesApi.addLink(id, body), onSuccess: (c) => after(c) });
}

export function useRemoveCaseLink() {
  const after = useAfterWrite();
  return useMutation({ mutationFn: ({ id, linkId }: { id: string; linkId: string }) => casesApi.removeLink(id, linkId), onSuccess: (c) => after(c) });
}

/** Response targets (`PUT`, If-Match). */
export function useUpdateCaseSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ version, body }: { version: number; body: CaseSettingsUpdate }) => casesApi.updateSettings(body, etagFor(version)),
    onSuccess: (s) => {
      qc.setQueryData(caseKeys.settings(), s);
      return qc.invalidateQueries({ queryKey: caseKeys.settings() });
    },
  });
}
