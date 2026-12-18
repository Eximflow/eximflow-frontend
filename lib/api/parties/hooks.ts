"use client";

/**
 * TanStack Query hooks for parties (Group D). Screens use only these. Writes to versioned records take the
 * record's `version` (sent as If-Match); creates keep one Idempotency-Key per logical create until it succeeds.
 * Edits apply optimistically and roll back on error (the screen shows the error toast / conflict dialog).
 */
import { useMutation, useQueries, useQuery, useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCursorList, DEFAULT_PAGE_SIZE } from "@/lib/api/core/pagination";
import { partiesApi } from "./adapter";
import { partiesKeys } from "./keys";
import { changesBankDetails } from "./logic/banking";
import { withPrimary } from "./logic/contacts";
import { withDefault } from "./logic/addresses";
import { decided } from "./logic/memory";
import type {
  Address,
  AddressCreate,
  AddressUpdate,
  BankVerify,
  Contact,
  ContactCreate,
  ContactUpdate,
  DocumentRequirement,
  DocumentRequirementCreate,
  DocumentRequirementUpdate,
  LearnedFact,
  Party,
  PartyBankAccount,
  PartyBankAccountCreate,
  PartyBankAccountUpdate,
  PartyCreate,
  PartyCreditLimitCreate,
  PartyCreditLimitUpdate,
  PartyDetail,
  PartyFilters,
  PartyGroupBy,
  PartyMergeRequest,
  PartyPage,
  PartyUpdate,
} from "./types";

/* ---------------- cache helpers ---------------- */

type Snapshot = [QueryKey, unknown][];

async function snapshot(qc: QueryClient, ...keys: readonly (readonly unknown[])[]): Promise<Snapshot> {
  await Promise.all(keys.map((queryKey) => qc.cancelQueries({ queryKey })));
  return keys.flatMap((queryKey) => qc.getQueriesData({ queryKey }));
}

function rollback(qc: QueryClient, snap: Snapshot | undefined) {
  snap?.forEach(([key, data]) => qc.setQueryData(key, data));
}

/** Apply `fn` to every party in every cached list page and board; return null to drop it. */
export function patchPartyCaches(qc: QueryClient, fn: (p: Party) => Party | null): void {
  qc.setQueriesData<InfiniteData<PartyPage>>({ queryKey: partiesKeys.lists() }, (data) =>
    data?.pages ? { ...data, pages: data.pages.map((pg) => ({ ...pg, items: pg.items.map(fn).filter((p): p is Party => p !== null) })) } : data,
  );
  qc.setQueriesData<{ groups: { items: Party[]; count: number }[] }>({ queryKey: partiesKeys.boards() }, (data) =>
    data?.groups
      ? {
          ...data,
          groups: data.groups.map((g) => {
            const items = g.items.map(fn).filter((p): p is Party => p !== null);
            return { ...g, items, count: g.count - (g.items.length - items.length) };
          }),
        }
      : data,
  );
}

const invalidate = (qc: QueryClient, ...keys: readonly (readonly unknown[])[]) => Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));

/* ---------------- parties ---------------- */

/** PTY-01: the cursor-paginated list (`items`, `loadMore()`, `hasMore`). */
export function usePartyTaxMatches(values: string[]) {
  return useQueries({
    queries: values.map((q) => {
      const filters = { q, include_inactive: true };
      return {
        queryKey: [...partiesKeys.list(filters, 10), "tax-match"],
        queryFn: ({ signal }: { signal: AbortSignal }) => partiesApi.list(filters, { limit: 10, signal }),
      };
    }),
  });
}

export function useParties(filters: PartyFilters = {}, options: { limit?: number; enabled?: boolean } = {}) {
  const limit = options.limit ?? DEFAULT_PAGE_SIZE;
  return useCursorList<Party, PartyPage>({
    queryKey: partiesKeys.list(filters, limit),
    fetchPage: (cursor, signal) => partiesApi.list(filters, { cursor, limit, signal }),
    enabled: options.enabled,
  });
}

/** PTY-01 board layout: groups by role, country or status with whole-list counts. */
export function usePartyBoard(groupBy: PartyGroupBy, filters: PartyFilters & { show_empty?: boolean } = {}, enabled = true) {
  return useQuery({ queryKey: partiesKeys.board(groupBy, filters), queryFn: ({ signal }) => partiesApi.board(groupBy, filters, { signal }), enabled });
}

/** PTY-03: the record (with addresses and live contacts). */
export function useParty(partyId: string | null | undefined) {
  return useQuery({ queryKey: partiesKeys.detail(partyId ?? ""), queryFn: ({ signal }) => partiesApi.get(partyId as string, { signal }), enabled: !!partyId });
}

/** Fetch the record fresh from the server (the conflict dialog compares it with the person's edit). */
export function useReloadParty(partyId: string) {
  const qc = useQueryClient();
  return () => qc.fetchQuery({ queryKey: partiesKeys.detail(partyId), queryFn: ({ signal }) => partiesApi.get(partyId, { signal }), staleTime: 0 });
}

/** PTY-03a/g/h: counts and money totals. */
export function usePartySummary(partyId: string | null | undefined) {
  return useQuery({ queryKey: partiesKeys.part(partyId ?? "", "summary"), queryFn: ({ signal }) => partiesApi.summary(partyId as string, { signal }), enabled: !!partyId });
}

/** PTY-02: create; "Create and add another" reuses the hook (the key resets after each success). */
export function useCreateParty() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PartyCreate) => partiesApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: (party) => {
      idem.reset();
      qc.setQueryData<PartyDetail>(partiesKeys.detail(party.id), { ...party, addresses: [], contacts: [] });
      return invalidate(qc, partiesKeys.lists(), partiesKeys.boards());
    },
  });
}

/** PTY-03 inline edits and the edit drawer. `version` is the one the person loaded (412 if someone saved since). */
export function useUpdateParty(partyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ patch, version }: { patch: PartyUpdate; version: number }) => partiesApi.update(partyId, patch, { ifMatch: etagFor(version) }),
    onMutate: async ({ patch }) => {
      const snap = await snapshot(qc, partiesKeys.detail(partyId), partiesKeys.lists(), partiesKeys.boards());
      const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<Party>;
      qc.setQueryData<PartyDetail>(partiesKeys.detail(partyId), (d) => (d ? { ...d, ...defined } : d));
      patchPartyCaches(qc, (p) => (p.id === partyId ? { ...p, ...defined } : p));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (party) => {
      qc.setQueryData<PartyDetail>(partiesKeys.detail(partyId), (d) => (d ? { ...d, ...party } : d));
      patchPartyCaches(qc, (p) => (p.id === partyId ? party : p));
    },
    onSettled: () => invalidate(qc, partiesKeys.lists(), partiesKeys.boards(), partiesKeys.part(partyId, "exposure")),
  });
}

/** PTY-01 board moves and bulk edits: patch any party from a list row (optimistic, If-Match from the row). */
export function usePatchParty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ party, patch }: { party: Pick<Party, "id" | "version">; patch: PartyUpdate }) => partiesApi.update(party.id, patch, { ifMatch: etagFor(party.version) }),
    onMutate: async ({ party, patch }) => {
      const snap = await snapshot(qc, partiesKeys.lists(), partiesKeys.boards());
      const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<Party>;
      patchPartyCaches(qc, (p) => (p.id === party.id ? { ...p, ...defined } : p));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: (_r, _e, { party }) => invalidate(qc, partiesKeys.lists(), partiesKeys.boards(), partiesKeys.detail(party.id)),
  });
}

/** Archive (W-04). A 409 `has_dependents` error carries `error.dependents` for the dialog; the row comes back. */
export function useArchiveParty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ partyId, version }: { partyId: string; version: number }) => partiesApi.archive(partyId, { ifMatch: etagFor(version) }),
    onMutate: async ({ partyId }) => {
      const snap = await snapshot(qc, partiesKeys.lists(), partiesKeys.boards());
      patchPartyCaches(qc, (p) => (p.id === partyId ? null : p));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: (_r, _e, { partyId }) => invalidate(qc, partiesKeys.lists(), partiesKeys.boards(), partiesKeys.detail(partyId)),
  });
}

export function useRestoreParty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (partyId: string) => partiesApi.restore(partyId),
    onSuccess: (party) => {
      qc.setQueryData<PartyDetail>(partiesKeys.detail(party.id), (d) => (d ? { ...d, ...party } : d));
      return invalidate(qc, partiesKeys.lists(), partiesKeys.boards());
    },
  });
}

/* ---------------- contacts ---------------- */

export function useContacts(partyId: string | null | undefined) {
  return useQuery({ queryKey: partiesKeys.part(partyId ?? "", "contacts"), queryFn: ({ signal }) => partiesApi.listContacts(partyId as string, { signal }), enabled: !!partyId });
}

const settleParty = (qc: QueryClient, partyId: string) => invalidate(qc, partiesKeys.detail(partyId));

export function useAddContact(partyId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: ContactCreate) => partiesApi.addContact(partyId, body, { idempotencyKey: idem.key() }),
    onSuccess: (contact) => {
      idem.reset();
      qc.setQueryData<Contact[]>(partiesKeys.part(partyId, "contacts"), (list) => (list ? [...(contact.is_primary ? list.map((c) => ({ ...c, is_primary: false })) : list), contact] : list));
    },
    onSettled: () => settleParty(qc, partyId),
  });
}

/** A contact for a party created a moment ago (the party id is not known when the hook is called). Same cache work as `useAddContact`. */
export function useAddContactToParty() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ partyId, body }: { partyId: string; body: ContactCreate }) => partiesApi.addContact(partyId, body, { idempotencyKey: idem.key() }),
    onSuccess: (contact, { partyId }) => {
      idem.reset();
      qc.setQueryData<Contact[]>(partiesKeys.part(partyId, "contacts"), (list) => (list ? [...(contact.is_primary ? list.map((c) => ({ ...c, is_primary: false })) : list), contact] : list));
      qc.setQueryData<PartyDetail>(partiesKeys.detail(partyId), (d) => (d ? { ...d, contacts: [...(contact.is_primary ? d.contacts.map((c) => ({ ...c, is_primary: false })) : d.contacts), contact] } : d));
    },
    onSettled: (_c, _e, { partyId }) => settleParty(qc, partyId),
  });
}

export function useUpdateContact(partyId: string) {
  const qc = useQueryClient();
  const key = partiesKeys.part(partyId, "contacts");
  return useMutation({
    mutationFn: ({ contactId, patch }: { contactId: string; patch: ContactUpdate }) => partiesApi.updateContact(partyId, contactId, patch),
    onMutate: async ({ contactId, patch }) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<Contact[]>(key, (list) => {
        if (!list) return list;
        const next = list.map((c) => (c.id === contactId ? ({ ...c, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as Contact) : c));
        return patch.is_primary ? withPrimary(next, contactId) : next;
      });
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => settleParty(qc, partyId),
  });
}

/** Archive a contact; restore it from the undo toast (owners and admins). */
export function useArchiveContact(partyId: string) {
  const qc = useQueryClient();
  const key = partiesKeys.part(partyId, "contacts");
  return useMutation({
    mutationFn: (contactId: string) => partiesApi.archiveContact(partyId, contactId),
    onMutate: async (contactId) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<Contact[]>(key, (list) => list?.filter((c) => c.id !== contactId));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => settleParty(qc, partyId),
  });
}

export function useRestoreContact(partyId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (contactId: string) => partiesApi.restoreContact(partyId, contactId), onSettled: () => settleParty(qc, partyId) });
}

/* ---------------- addresses ---------------- */

export function useAddresses(partyId: string | null | undefined) {
  return useQuery({ queryKey: partiesKeys.part(partyId ?? "", "addresses"), queryFn: ({ signal }) => partiesApi.listAddresses(partyId as string, { signal }), enabled: !!partyId });
}

export function useAddAddress(partyId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: AddressCreate) => partiesApi.addAddress(partyId, body, { idempotencyKey: idem.key() }),
    onSuccess: (address) => {
      idem.reset();
      qc.setQueryData<Address[]>(partiesKeys.part(partyId, "addresses"), (list) => (list ? (address.is_default ? withDefault([...list, address], address.id) : [...list, address]) : list));
    },
    onSettled: () => settleParty(qc, partyId),
  });
}

export function useUpdateAddress(partyId: string) {
  const qc = useQueryClient();
  const key = partiesKeys.part(partyId, "addresses");
  return useMutation({
    mutationFn: ({ addressId, patch }: { addressId: string; patch: AddressUpdate }) => partiesApi.updateAddress(partyId, addressId, patch),
    onMutate: async ({ addressId, patch }) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<Address[]>(key, (list) => {
        if (!list) return list;
        const next = list.map((a) => (a.id === addressId ? ({ ...a, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as Address) : a));
        return patch.is_default ? withDefault(next, addressId) : next;
      });
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => settleParty(qc, partyId),
  });
}

export function useArchiveAddress(partyId: string) {
  const qc = useQueryClient();
  const key = partiesKeys.part(partyId, "addresses");
  return useMutation({
    mutationFn: (addressId: string) => partiesApi.archiveAddress(partyId, addressId),
    onMutate: async (addressId) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<Address[]>(key, (list) => list?.filter((a) => a.id !== addressId));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => settleParty(qc, partyId),
  });
}

/* ---------------- bank accounts ---------------- */

export function useBankAccounts(partyId: string | null | undefined) {
  return useQuery({ queryKey: partiesKeys.part(partyId ?? "", "bank-accounts"), queryFn: ({ signal }) => partiesApi.listBankAccounts(partyId as string, { signal }), enabled: !!partyId,
    refetchInterval: (query) => {
      const waiting = query.state.data?.filter((a) => !a.archived_at && a.verification_status === "verified" && a.recently_changed);
      if (!waiting?.length) return false;
      const remaining = waiting.map((a) => a.cooling_ends_at ? Date.parse(a.cooling_ends_at) - Date.now() : 60000);
      return Math.max(5000, Math.min(3600000, ...remaining));
    },
  });
}

const settleBank = (qc: QueryClient, partyId: string) => invalidate(qc, partiesKeys.part(partyId, "bank-accounts"), partiesKeys.part(partyId, "summary"));

export function useCreateBankAccount(partyId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PartyBankAccountCreate) => partiesApi.createBankAccount(partyId, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => settleBank(qc, partyId),
  });
}

/** Edit an account. Changing any detail (not just "default") shows it unverified at once: a second person must verify again. */
export function useUpdateBankAccount(partyId: string) {
  const qc = useQueryClient();
  const key = partiesKeys.part(partyId, "bank-accounts");
  return useMutation({
    mutationFn: ({ account, patch }: { account: Pick<PartyBankAccount, "id" | "version">; patch: PartyBankAccountUpdate }) =>
      partiesApi.updateBankAccount(partyId, account.id, patch, { ifMatch: etagFor(account.version) }),
    onMutate: async ({ account, patch }) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<PartyBankAccount[]>(key, (list) =>
        list?.map((a) => {
          if (a.id !== account.id) return a;
          const reset = changesBankDetails(a, patch);
          const next = { ...a, ...(patch.is_default !== undefined && patch.is_default !== null ? { is_default: patch.is_default } : {}) };
          return reset ? { ...next, verification_status: "unverified", verified_by: null, verified_at: null, verification_method: null, verification_note: null, recently_changed: true, payable: false } : next;
        }),
      );
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => settleBank(qc, partyId),
  });
}

export function useArchiveBankAccount(partyId: string) {
  const qc = useQueryClient();
  const key = partiesKeys.part(partyId, "bank-accounts");
  return useMutation({
    mutationFn: (account: Pick<PartyBankAccount, "id" | "version">) => partiesApi.archiveBankAccount(partyId, account.id, { ifMatch: etagFor(account.version) }),
    onMutate: async (account) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<PartyBankAccount[]>(key, (list) => list?.filter((a) => a.id !== account.id));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => settleBank(qc, partyId),
  });
}

/** PTY-07: the second person's verification. Not optimistic: the server decides whether this person may. */
export function useVerifyBankAccount(partyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ accountId, body }: { accountId: string; body: BankVerify }) => partiesApi.verifyBankAccount(partyId, accountId, body),
    onSuccess: (account) => qc.setQueryData<PartyBankAccount[]>(partiesKeys.part(partyId, "bank-accounts"), (list) => list?.map((a) => (a.id === account.id ? account : a))),
    // Verifying settles pending "bank details changed" approvals too.
    onSettled: () => Promise.all([settleBank(qc, partyId), invalidate(qc, ["approvals"])]),
  });
}

/* ---------------- document requirements ---------------- */

export function useDocumentRequirements(partyId: string | null | undefined, includeArchived = false) {
  return useQuery({
    queryKey: partiesKeys.part(partyId ?? "", "document-requirements", { includeArchived }),
    queryFn: ({ signal }) => partiesApi.listDocumentRequirements(partyId as string, { includeArchived, signal }),
    enabled: !!partyId,
  });
}

const rulesKey = (partyId: string) => partiesKeys.part(partyId, "document-requirements");
/** Rule writes re-plan the customer's open shipments' required documents. */
const settleRules = (qc: QueryClient, partyId: string) => invalidate(qc, rulesKey(partyId), ["shipments"]);

export function useCreateDocumentRequirement(partyId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: DocumentRequirementCreate) => partiesApi.createDocumentRequirement(partyId, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => settleRules(qc, partyId),
  });
}

export function useUpdateDocumentRequirement(partyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ rule, patch }: { rule: Pick<DocumentRequirement, "id" | "version">; patch: DocumentRequirementUpdate }) =>
      partiesApi.updateDocumentRequirement(partyId, rule.id, patch, { ifMatch: etagFor(rule.version) }),
    onMutate: async ({ rule, patch }) => {
      const snap = await snapshot(qc, rulesKey(partyId));
      qc.setQueriesData<DocumentRequirement[]>({ queryKey: rulesKey(partyId) }, (list) =>
        list?.map((r) => (r.id === rule.id ? ({ ...r, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as DocumentRequirement) : r)),
      );
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => settleRules(qc, partyId),
  });
}

export function useArchiveDocumentRequirement(partyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rule: Pick<DocumentRequirement, "id" | "version">) => partiesApi.archiveDocumentRequirement(partyId, rule.id, { ifMatch: etagFor(rule.version) }),
    onMutate: async (rule) => {
      const snap = await snapshot(qc, rulesKey(partyId));
      qc.setQueriesData<DocumentRequirement[]>({ queryKey: rulesKey(partyId) }, (list) => list?.filter((r) => r.id !== rule.id || r.archived_at));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => settleRules(qc, partyId),
  });
}

/* ---------------- learned facts (PTY-12) ---------------- */

export function usePartyFacts(partyId: string | null | undefined, enabled = true) {
  return useQuery({ queryKey: partiesKeys.part(partyId ?? "", "facts"), queryFn: ({ signal }) => partiesApi.listFacts(partyId as string, { signal }), enabled: !!partyId && enabled });
}

/** Confirm or reject a suggested fact. Confirming a document fact adds the rule, so rules refresh too. */
export function useDecideFact(partyId: string) {
  const qc = useQueryClient();
  const key = partiesKeys.part(partyId, "facts");
  return useMutation({
    mutationFn: ({ factId, decision, note }: { factId: string; decision: "confirm" | "reject"; note?: string | null }) =>
      decision === "confirm" ? partiesApi.confirmFact(factId, note) : partiesApi.rejectFact(factId, note),
    onMutate: async ({ factId, decision, note }) => {
      const snap = await snapshot(qc, key);
      qc.setQueryData<LearnedFact[]>(key, (list) => list?.map((f) => (f.id === factId ? decided(f, decision, note ?? null) : f)));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => invalidate(qc, key, rulesKey(partyId), partiesKeys.memory),
  });
}

/* ---------------- merge, credit ---------------- */

/** PTY-09 what a merge moves and what conflicts, before anything changes. `partyId` is the duplicate. */
export function useMergePreview(partyId: string | null | undefined, intoPartyId: string | null | undefined, takeFromDuplicate: readonly string[], enabled = true) {
  const picks = [...takeFromDuplicate].sort();
  return useQuery({
    queryKey: partiesKeys.part(partyId ?? "", "merge-preview", { into: intoPartyId ?? "", take: picks }),
    queryFn: ({ signal }) => partiesApi.mergePreview(partyId as string, { intoPartyId: intoPartyId as string, takeFromDuplicate: picks }, { signal }),
    enabled: enabled && !!partyId && !!intoPartyId && partyId !== intoPartyId,
    retry: false,
  });
}

/** PTY-09. `partyId` is the duplicate; it ends archived and the survivor gets everything. */
export function useMergeParties() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ partyId, body }: { partyId: string; body: PartyMergeRequest }) => partiesApi.merge(partyId, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => invalidate(qc, partiesKeys.all),
  });
}

export function useCreditLimits(partyId: string | null | undefined) {
  return useQuery({ queryKey: partiesKeys.part(partyId ?? "", "credit-limits"), queryFn: ({ signal }) => partiesApi.listCreditLimits(partyId as string, { includeArchived: false, signal }), enabled: !!partyId });
}

const settleCredit = (qc: QueryClient, partyId: string) => invalidate(qc, partiesKeys.part(partyId, "credit-limits"), partiesKeys.part(partyId, "exposure"), partiesKeys.detail(partyId), partiesKeys.lists());

export function useCreateCreditLimit(partyId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PartyCreditLimitCreate) => partiesApi.createCreditLimit(partyId, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: () => settleCredit(qc, partyId),
  });
}

export function useUpdateCreditLimit(partyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ limit, patch }: { limit: { id: string; version: number }; patch: PartyCreditLimitUpdate }) => partiesApi.updateCreditLimit(partyId, limit.id, patch, { ifMatch: etagFor(limit.version) }),
    onSettled: () => settleCredit(qc, partyId),
  });
}

export function useArchiveCreditLimit(partyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (limit: { id: string; version: number }) => partiesApi.archiveCreditLimit(partyId, limit.id, { ifMatch: etagFor(limit.version) }),
    onSettled: () => settleCredit(qc, partyId),
  });
}

/** PTY-03e and SO-08: live exposure (open orders, unpaid invoices, shipped not invoiced) against the limits. */
export function usePartyExposure(partyId: string | null | undefined) {
  return useQuery({ queryKey: partiesKeys.part(partyId ?? "", "exposure"), queryFn: ({ signal }) => partiesApi.exposure(partyId as string, { signal }), enabled: !!partyId });
}
