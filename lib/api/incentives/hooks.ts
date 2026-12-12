"use client";

/** TanStack Query hooks for incentive claims, scrips, licences and the compliance calendar. */
import { useQueries, useQuery } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { useCursorList } from "@/lib/api/core/pagination";
import { countryPackKeys, usePackDetail, usePackList } from "@/lib/api/country-packs/hooks";
import { countryPacksApi } from "@/lib/api/country-packs";
import { INCENTIVE_STATUS_LABELS } from "@/lib/api/payments/copy";
import { patchQueries, useMoneyMutation } from "@/lib/api/payments/query";
import type {
  ComplianceQuery,
  Incentive,
  IncentiveCreate,
  IncentivePage,
  IncentiveQuery,
  IncentiveUpdate,
  Licence,
  LicenceCreate,
  LicenceDeclarationLink,
  LicenceLinkCreate,
  LicencePage,
  LicenceQuery,
  LicenceTransition,
  ReliefTerms,
  Scrip,
  ScripCreate,
  ScripPage,
  ScripQuery,
  ScripTransfer,
  ScripUpdate,
  ScripUtilise,
} from "./api";
import { incentivesApi } from "./mock";

export const incentiveKeys = {
  list: (q: IncentiveQuery) => [...opKey("list_incentives", { query: q }), "infinite"] as const,
  detail: (id: string) => opKey("get_incentive", { path: { incentive_id: id } }),
  scrips: () => ["money", "scrips"] as const,
  licences: () => ["money", "licences"] as const,
  licence: (id: string) => ["money", "licences", "detail", id] as const,
  calendar: (q: ComplianceQuery) => ["money", "compliance", q] as const,
};

/** INC-01. */
export function useIncentives(query: IncentiveQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<Incentive, IncentivePage>({ queryKey: incentiveKeys.list(query), fetchPage: (cursor) => incentivesApi.list({ ...query, cursor }), enabled: opts.enabled });
}

export function useIncentive(id: string | null | undefined) {
  return useQuery({ queryKey: incentiveKeys.detail(id ?? ""), queryFn: () => incentivesApi.get(id as string), enabled: !!id });
}

export function useCreateIncentive() {
  return useMoneyMutation<IncentiveCreate, Incentive>({
    mutationFn: (body, idempotencyKey) => incentivesApi.create(body, { idempotencyKey }),
    affects: ["incentive"],
    idempotent: true,
    onSuccess: (qc, c) => qc.setQueryData(incentiveKeys.detail(c.id), c),
  });
}

/** INC-02: a manual status change shows at once and rolls back if the server refuses (blockers, no amount…). */
export function useUpdateIncentive() {
  return useMoneyMutation<{ id: string; version: number; body: IncentiveUpdate }, Incentive>({
    mutationFn: ({ id, body, version }) => incentivesApi.update(id, body, version),
    affects: ["incentive"],
    optimistic: (qc, { id, body }) => {
      const patch = (c: Incentive): Incentive =>
        c.id !== id
          ? c
          : {
              ...c,
              ...(body.status ? { status: body.status, status_label: INCENTIVE_STATUS_LABELS[body.status] } : {}),
              ...(body.scrip_ref !== undefined ? { scrip_ref: body.scrip_ref ?? null } : {}),
              ...(body.notes !== undefined ? { notes: body.notes ?? null } : {}),
            };
      return patchQueries<unknown>(qc, ["incentives"], (d) => {
        if (!d || typeof d !== "object") return d;
        const x = d as { id?: string; pages?: IncentivePage[] };
        if (x.id) return patch(d as Incentive);
        if (Array.isArray(x.pages)) return { ...x, pages: x.pages.map((pg) => ({ ...pg, items: pg.items.map(patch) })) };
        return d;
      });
    },
    onSuccess: (qc, c) => qc.setQueryData(incentiveKeys.detail(c.id), c),
  });
}

// ---------------------------------------------------------------- INC-03 scrips

/** INC-03: every page of scrips, following the cursor (the screen loads more on demand). */
export function useScrips(query: ScripQuery = {}) {
  return useCursorList<Scrip, ScripPage>({ queryKey: [...incentiveKeys.scrips(), "infinite", query], fetchPage: (cursor) => incentivesApi.scrips({ ...query, cursor }) });
}

export function useCreateScrip() {
  return useMoneyMutation<ScripCreate, Scrip>({ mutationFn: (body, idempotencyKey) => incentivesApi.createScrip(body, { idempotencyKey }), affects: ["p1"], idempotent: true });
}

export function useUtiliseScrip() {
  return useMoneyMutation<{ id: string; version: number; body: ScripUtilise }, Scrip>({ mutationFn: ({ id, body, version }) => incentivesApi.utiliseScrip(id, body, version), affects: ["p1"] });
}

export function useTransferScrip() {
  return useMoneyMutation<{ id: string; version: number; body: ScripTransfer }, Scrip>({ mutationFn: ({ id, body, version }) => incentivesApi.transferScrip(id, body, version), affects: ["p1"] });
}

export function useUpdateScrip() {
  return useMoneyMutation<{ id: string; version: number; body: ScripUpdate }, Scrip>({ mutationFn: ({ id, body, version }) => incentivesApi.updateScrip(id, body, version), affects: ["p1"] });
}

/** Undo a use or transfer; the reason is kept in the scrip's history. */
export function useReverseScripMovement() {
  return useMoneyMutation<{ id: string; version: number; movementId: string; reason: string }, Scrip>({
    mutationFn: ({ id, movementId, reason, version }) => incentivesApi.reverseScripMovement(id, movementId, reason, version),
    affects: ["p1"],
  });
}

// ---------------------------------------------------------------- LIC-01…03 duty-relief licences

/** LIC-01: every page of licences, following the cursor (earliest export obligation first). */
export function useLicences(query: LicenceQuery = {}) {
  return useCursorList<Licence, LicencePage>({ queryKey: [...incentiveKeys.licences(), "infinite", query], fetchPage: (cursor) => incentivesApi.licences({ ...query, cursor }) });
}

export function useLicence(id: string | null | undefined) {
  return useQuery({ queryKey: incentiveKeys.licence(id ?? ""), queryFn: () => incentivesApi.licence(id as string), enabled: !!id });
}

export function useCreateLicence() {
  return useMoneyMutation<LicenceCreate, Licence>({
    mutationFn: (body, idempotencyKey) => incentivesApi.createLicence(body, { idempotencyKey }),
    affects: ["p1"],
    idempotent: true,
    onSuccess: (qc, l) => qc.setQueryData(incentiveKeys.licence(l.id), l),
  });
}

/** LIC-03: a manual link (If-Match: the licence's version). */
export function useLinkLicence() {
  return useMoneyMutation<{ id: string; version: number; body: LicenceLinkCreate }, Licence>({
    mutationFn: ({ id, body, version }) => incentivesApi.linkLicence(id, body, version),
    affects: ["p1"],
    onSuccess: (qc, l) => qc.setQueryData(incentiveKeys.licence(l.id), l),
  });
}

/** LIC-03: lines of a filed customs declaration. */
export function useLinkLicenceDeclaration() {
  return useMoneyMutation<{ id: string; version: number; body: LicenceDeclarationLink }, Licence>({
    mutationFn: ({ id, body, version }) => incentivesApi.linkLicenceDeclaration(id, body, version),
    affects: ["p1"],
    onSuccess: (qc, l) => qc.setQueryData(incentiveKeys.licence(l.id), l),
  });
}

/** LIC-03: remove a manual or declaration link (a claim's link is refused by the server). */
export function useDeleteLicenceLink() {
  return useMoneyMutation<{ id: string; version: number; linkId: string }, Licence>({
    mutationFn: ({ id, linkId, version }) => incentivesApi.deleteLicenceLink(id, linkId, version),
    affects: ["p1"],
    onSuccess: (qc, l) => qc.setQueryData(incentiveKeys.licence(l.id), l),
  });
}

/** LIC-02: record the closing application, then the closing (reference and date are the authority's). */
export function useTransitionLicence() {
  return useMoneyMutation<{ id: string; version: number; body: LicenceTransition }, Licence>({
    mutationFn: ({ id, body, version }) => incentivesApi.transitionLicence(id, body, version),
    affects: ["p1"],
    onSuccess: (qc, l) => qc.setQueryData(incentiveKeys.licence(l.id), l),
  });
}

/** One duty-relief programme of an enabled pack, with the pack's own words for its obligation and closing. */
export interface ReliefProgramme {
  pack_code: string;
  pack_name: string;
  code: string;
  name: string;
  relief: ReliefTerms;
}

/** The relief programmes (`kind: relief`) of every enabled pack (the home pack first): what a new licence can be under. */
export function useReliefProgrammes() {
  const list = usePackList();
  const codes = list.data ? [...new Set([list.data.home, ...list.data.enabled])] : [];
  const packs = useQueries({ queries: codes.map((code) => ({ queryKey: countryPackKeys.detail(code), queryFn: () => countryPacksApi().get(code), staleTime: 30 * 60_000 })) });
  const programmes: ReliefProgramme[] = packs.flatMap((q) =>
    (q.data?.programmes ?? []).flatMap((p) => (p.kind === "relief" && p.relief && p.in_force ? [{ pack_code: q.data!.code, pack_name: q.data!.name, code: p.code, name: p.name, relief: p.relief }] : [])),
  );
  return { programmes, loading: list.isLoading || packs.some((q) => q.isLoading), error: list.error ?? packs.find((q) => q.error)?.error ?? null };
}

/** The relief terms of the programme a licence is under (its `closing` text names the closing document), once the pack has loaded. */
export function useLicenceRelief(l: Pick<Licence, "pack_code" | "programme_code"> | null | undefined) {
  const pack = usePackDetail(l?.pack_code);
  return pack.data?.programmes.find((p) => p.code === l?.programme_code)?.relief ?? null;
}

// ---------------------------------------------------------------- CMP-01 compliance calendar (MOCK endpoint)

export function useComplianceCalendar(query: ComplianceQuery = {}) {
  return useQuery({ queryKey: incentiveKeys.calendar(query), queryFn: () => incentivesApi.calendar(query) });
}
