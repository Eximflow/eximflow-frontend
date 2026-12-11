"use client";

/** TanStack Query hooks for letters of credit (LC-01…LC-06). Keys come from `opKey`, so `["letters-of-credit"]` refreshes it all. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCursorList } from "@/lib/api/core/pagination";
import { lettersOfCreditApi } from "./adapter";
import { invalidateAll, patchInPages, rollback, snapshot, type Snapshot } from "./query";
import type { LCAmendment, LCCreateInput, LCFromPurchaseOrder, LCLinkCreate, LCListQuery, LCPage, LCTransitionIn, LCUpdate, LetterOfCredit, PresentationDecision, PresentationReceived, PresentationReceivedCreate, Scrutiny, ScrutinyDecision, ScrutinyUpdate } from "./types";

export const LC_DOMAIN = ["letters-of-credit"] as const;
const BANK_DOMAIN = ["bank-submissions"] as const;

export const lcKeys = {
  all: LC_DOMAIN,
  list: (q: LCListQuery = {}) => [...opKey("list_letters_of_credit", { query: q }), "infinite"] as const,
  detail: (id: string) => opKey("get_letter_of_credit", { path: { letter_of_credit_id: id } }),
  amendments: (id: string) => opKey("list_lc_amendments", { path: { letter_of_credit_id: id } }),
  scrutiny: (id: string) => opKey("get_lc_scrutiny", { path: { letter_of_credit_id: id } }),
  utilisation: (id: string) => opKey("get_lc_utilisation", { path: { letter_of_credit_id: id } }),
  presentationsReceived: (id: string) => opKey("list_lc_presentations_received", { path: { letter_of_credit_id: id } }),
};
const PRESENTATION_DOMAIN = ["lc-presentations-received"] as const;

/* ------------------------------------------------------------------ */
/* queries                                                             */
/* ------------------------------------------------------------------ */

/** LC-01 register (cursor pages). */
export function useLettersOfCredit(query: LCListQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<LetterOfCredit, LCPage>({
    queryKey: lcKeys.list(query),
    fetchPage: (cursor) => lettersOfCreditApi.list({ ...query, cursor }),
    enabled: opts.enabled,
  });
}

/** LC-03 record (with `transitions`). */
export function useLetterOfCredit(id: string | null | undefined) {
  return useQuery({ queryKey: lcKeys.detail(id ?? ""), queryFn: () => lettersOfCreditApi.get(id as string), enabled: !!id });
}

/** LC-03d amendments. */
export function useLcAmendments(id: string | null | undefined) {
  return useQuery({ queryKey: lcKeys.amendments(id ?? ""), queryFn: () => lettersOfCreditApi.amendments(id as string), enabled: !!id });
}

/** LC-03c scrutiny. */
export function useLcScrutiny(id: string | null | undefined) {
  return useQuery({ queryKey: lcKeys.scrutiny(id ?? ""), queryFn: () => lettersOfCreditApi.scrutiny(id as string), enabled: !!id });
}

/** LC-03e utilisation (drawings, balance, tolerance). */
export function useLcUtilisation(id: string | null | undefined) {
  return useQuery({ queryKey: lcKeys.utilisation(id ?? ""), queryFn: () => lettersOfCreditApi.utilisation(id as string), enabled: !!id });
}

/* ------------------------------------------------------------------ */
/* mutations                                                           */
/* ------------------------------------------------------------------ */

/** LC-02: MT700 or terms. One Idempotency-Key per logical create (a retry after a network error creates once). */
export function useCreateLetterOfCredit() {
  const client = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: LCCreateInput) => lettersOfCreditApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: async (lc) => {
      idem.reset();
      client.setQueryData(lcKeys.detail(lc.id), lc);
      await invalidateAll(client, [LC_DOMAIN]);
    },
  });
}

/** LC-03a terms: optimistic on the record and the register row; rolls back on 412/422. */
export function useUpdateLetterOfCredit(id: string) {
  const client = useQueryClient();
  return useMutation<LetterOfCredit, Error, { body: LCUpdate; version: number }, Snapshot>({
    mutationFn: ({ body, version }) => lettersOfCreditApi.update(id, body, version),
    onMutate: async ({ body }) => {
      const snap = await snapshot(client, [lcKeys.detail(id), LC_DOMAIN]);
      client.setQueryData<LetterOfCredit>(lcKeys.detail(id), (lc) => (lc ? ({ ...lc, ...body } as LetterOfCredit) : lc));
      patchInPages<LetterOfCredit>(client, LC_DOMAIN, id, (lc) => ({ ...lc, ...body }) as LetterOfCredit);
      return snap;
    },
    onError: (_e, _v, snap) => rollback(client, snap),
    onSuccess: (lc) => client.setQueryData(lcKeys.detail(id), lc),
    onSettled: () => invalidateAll(client, [LC_DOMAIN]),
  });
}

/** Status moves (review, accept, close, cancel with a reason, expire). Optimistic status. */
export function useTransitionLetterOfCredit(id: string) {
  const client = useQueryClient();
  return useMutation<LetterOfCredit, Error, { body: LCTransitionIn; version: number }, Snapshot>({
    mutationFn: ({ body, version }) => lettersOfCreditApi.transition(id, body, version),
    onMutate: async ({ body }) => {
      const snap = await snapshot(client, [lcKeys.detail(id)]);
      client.setQueryData<LetterOfCredit>(lcKeys.detail(id), (lc) => (lc ? { ...lc, status: body.to, status_reason: body.reason ?? null } : lc));
      return snap;
    },
    onError: (_e, _v, snap) => rollback(client, snap),
    onSuccess: (lc) => client.setQueryData(lcKeys.detail(id), lc),
    onSettled: () => invalidateAll(client, [LC_DOMAIN]),
  });
}

/** LC-05 record an amendment (MT707). */
export function useAddLcAmendment(id: string) {
  const client = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (mt707: string) => lettersOfCreditApi.addAmendment(id, { mt707 }, { idempotencyKey: idem.key() }),
    onSuccess: async () => {
      idem.reset();
      await invalidateAll(client, [LC_DOMAIN]);
    },
  });
}

/** LC-05 accept or reject a pending amendment. Optimistic status in the amendments list. */
export function useDecideLcAmendment(id: string) {
  const client = useQueryClient();
  return useMutation<LCAmendment, Error, { amendmentId: string; accept: boolean; note?: string | null }, Snapshot>({
    mutationFn: ({ amendmentId, accept, note }) => (accept ? lettersOfCreditApi.acceptAmendment(id, amendmentId, note) : lettersOfCreditApi.rejectAmendment(id, amendmentId, note)),
    onMutate: async ({ amendmentId, accept, note }) => {
      const snap = await snapshot(client, [lcKeys.amendments(id)]);
      client.setQueryData<LCAmendment[]>(lcKeys.amendments(id), (list) => list?.map((a) => (a.id === amendmentId ? { ...a, status: accept ? "accepted" : "rejected", decision_note: note ?? null } : a)));
      return snap;
    },
    onError: (_e, _v, snap) => rollback(client, snap),
    // An accepted amendment changes the terms, the clauses and so the scrutiny.
    onSettled: () => invalidateAll(client, [LC_DOMAIN]),
  });
}

/**
 * LC-03c/LC-04 save decisions. PUT replaces them all, so pass the whole set (`scrutinyPutBody`). Optimistic:
 * the clauses show their new decisions at once.
 */
export function useSaveLcScrutiny(id: string) {
  const client = useQueryClient();
  return useMutation<Scrutiny, Error, { body: ScrutinyUpdate; version: number }, Snapshot>({
    mutationFn: ({ body, version }) => lettersOfCreditApi.saveScrutiny(id, body, version),
    onMutate: async ({ body }) => {
      const snap = await snapshot(client, [lcKeys.scrutiny(id)]);
      const decided = new Map(body.items.map((i) => [i.clause_key.toUpperCase(), i]));
      client.setQueryData<Scrutiny>(lcKeys.scrutiny(id), (s) =>
        s
          ? {
              ...s,
              items: s.items.map((it) => {
                const d = decided.get(it.clause_key);
                return d
                  ? { ...it, decision: d.decision as ScrutinyDecision, comment: d.comment ?? null, proposed_text: d.proposed_text ?? null, stale: false }
                  : { ...it, decision: null, comment: null, proposed_text: null, stale: false };
              }),
            }
          : s,
      );
      return snap;
    },
    onError: (_e, _v, snap) => rollback(client, snap),
    onSuccess: (s) => client.setQueryData(lcKeys.scrutiny(id), s),
    onSettled: () => invalidateAll(client, [lcKeys.scrutiny(id)]),
  });
}

/** LC-06 link a sales order or shipment. */
export function useLinkLetterOfCredit(id: string) {
  const client = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: LCLinkCreate) => lettersOfCreditApi.link(id, body, { idempotencyKey: idem.key() }),
    onSuccess: async () => {
      idem.reset();
      await invalidateAll(client, [LC_DOMAIN, ["shipments"], ["sales-orders"]]);
    },
  });
}

/** LC-06 unlink (409 has_dependents while a live bill covers the shipment). Optimistic removal. */
export function useUnlinkLetterOfCredit(id: string) {
  const client = useQueryClient();
  return useMutation<void, Error, string, Snapshot>({
    mutationFn: (linkId) => lettersOfCreditApi.unlink(id, linkId),
    onMutate: async (linkId) => {
      const snap = await snapshot(client, [lcKeys.detail(id)]);
      client.setQueryData<LetterOfCredit>(lcKeys.detail(id), (lc) => (lc ? { ...lc, links: (lc.links ?? []).filter((l) => l.id !== linkId) } : lc));
      return snap;
    },
    onError: (_e, _v, snap) => rollback(client, snap),
    onSettled: () => invalidateAll(client, [LC_DOMAIN, BANK_DOMAIN, ["shipments"], ["sales-orders"]]),
  });
}

/* ------------------------------------------------------------------ */
/* import LCs (we are the applicant)                                   */
/* ------------------------------------------------------------------ */

/** "Apply for an LC" from an import purchase order: drafts the application and returns it (the screen opens it). */
export function useApplyImportLc(purchaseOrderId: string) {
  const client = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: LCFromPurchaseOrder) => lettersOfCreditApi.applyFromPurchaseOrder(purchaseOrderId, body, { idempotencyKey: idem.key() }),
    onSuccess: async (lc) => {
      idem.reset();
      client.setQueryData(lcKeys.detail(lc.id), lc);
      await invalidateAll(client, [LC_DOMAIN]);
    },
  });
}

/** Submit the application: 202 with the approval (the LC moves to `applied` when it is approved). */
export function useSubmitLcApplication(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (version: number) => lettersOfCreditApi.submitApplication(id, version),
    onSettled: () => invalidateAll(client, [LC_DOMAIN]),
  });
}

/** Presentations our bank notified us of under an import LC. */
export function usePresentationsReceived(id: string | null | undefined, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: lcKeys.presentationsReceived(id ?? ""), queryFn: () => lettersOfCreditApi.presentationsReceived(id as string), enabled: !!id && opts.enabled !== false });
}

export function useRecordPresentationReceived(id: string) {
  const client = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PresentationReceivedCreate) => lettersOfCreditApi.recordPresentationReceived(id, body, { idempotencyKey: idem.key() }),
    onSuccess: async () => {
      idem.reset();
      await invalidateAll(client, [LC_DOMAIN]);
    },
  });
}

/** Accept or refuse; accepting discrepant documents answers 202 with the approval (never automatic). */
export function useDecidePresentationReceived(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ presentation, decision, reason }: { presentation: PresentationReceived; decision: PresentationDecision; reason?: string | null }) =>
      lettersOfCreditApi.decidePresentationReceived(presentation.id, { decision, reason: reason ?? null }, presentation.version),
    onSettled: () => invalidateAll(client, [LC_DOMAIN, PRESENTATION_DOMAIN, [...lcKeys.presentationsReceived(id)]]),
  });
}

/** Accepted documents become payable on a due date: drafts the payment to the supplier. */
export function useMakePresentationPayable(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ presentation, dueDate }: { presentation: PresentationReceived; dueDate: string | null }) => lettersOfCreditApi.makePresentationPayable(presentation.id, dueDate, presentation.version),
    onSettled: () => invalidateAll(client, [LC_DOMAIN, PRESENTATION_DOMAIN, ["outgoing-payments"], [...lcKeys.presentationsReceived(id)]]),
  });
}
