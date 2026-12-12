"use client";

/** Hooks for desks (plan §6.5; AI-10 next steps, AI-11 case view). Pause/resume and mode are optimistic. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { useCursorList } from "@/lib/api/core/pagination";
import { desksApi } from "./adapter";
import { desksKeys } from "./keys";
import type { DeskCase, DeskCaseFilters, DeskCasePage, DeskKey, DeskRead, DeskTurn, DeskTurnPage, FeatureMode } from "./types";

export function useDesks(enabled = true) {
  return useQuery({ queryKey: desksKeys.list(), queryFn: ({ signal }) => desksApi.desks({ signal }), enabled });
}

/** Accuracy of the desk planners and their jobs (mock only; empty over http until the backend measures desks). */
export function useDeskAccuracy(enabled = true) {
  return useQuery({ queryKey: desksKeys.accuracy(), queryFn: ({ signal }) => desksApi.accuracy({ signal }), enabled, staleTime: 60_000 });
}

export function useDesk(desk: DeskKey | null | undefined) {
  const q = useDesks(!!desk);
  return { ...q, data: q.data?.find((d) => d.key === desk) };
}

export function useDeskCases(filters: DeskCaseFilters = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<DeskCase, DeskCasePage>({
    queryKey: desksKeys.cases(filters),
    fetchPage: (cursor, signal) => desksApi.cases(filters, { cursor, signal }),
    enabled: options.enabled,
  });
}

export function useDeskCase(id: string | null | undefined) {
  return useQuery({ queryKey: desksKeys.caseDetail(id ?? ""), queryFn: ({ signal }) => desksApi.getCase(id!, { signal }), enabled: !!id });
}

export function useCaseTurns(id: string | null | undefined) {
  return useCursorList<DeskTurn, DeskTurnPage>({ queryKey: desksKeys.caseTurns(id ?? ""), fetchPage: (cursor, signal) => desksApi.caseTurns(id!, { cursor, signal }), enabled: !!id });
}

export function useDeskTurns(desk: DeskKey | null | undefined) {
  return useCursorList<DeskTurn, DeskTurnPage>({ queryKey: desksKeys.deskTurns(desk ?? ("" as DeskKey)), fetchPage: (cursor, signal) => desksApi.deskTurns(desk!, { cursor, signal }), enabled: !!desk });
}

/** AI-10: a record's next steps (the manual checklist when no desk is planning). */
export function useNextSteps(subjectType: "shipment" | "invoice" | "requirement", subjectId: string | null | undefined, desk?: DeskKey | null) {
  return useQuery({ queryKey: desksKeys.nextSteps(subjectType, subjectId ?? "", desk), queryFn: ({ signal }) => desksApi.nextSteps(subjectType, subjectId!, desk, { signal }), enabled: !!subjectId });
}

function useCaseStatus(action: "pause" | "resume") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (c: DeskCase) => (action === "pause" ? desksApi.pause(c.id, { ifMatch: etagFor(c.version) }) : desksApi.resume(c.id, { ifMatch: etagFor(c.version) })),
    onMutate: async (c) => {
      const key = desksKeys.caseDetail(c.id);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<DeskCase>(key);
      qc.setQueryData<DeskCase>(key, { ...(prev ?? c), status: action === "pause" ? "paused" : "active" });
      return { prev, key };
    },
    onError: (_e, _c, ctx) => {
      if (ctx) qc.setQueryData(ctx.key, ctx.prev);
    },
    onSuccess: (c) => qc.setQueryData(desksKeys.caseDetail(c.id), c),
    onSettled: () => qc.invalidateQueries({ queryKey: desksKeys.all }),
  });
}

export const usePauseCase = () => useCaseStatus("pause");
export const useResumeCase = () => useCaseStatus("resume");

/** "Run now": wake the case for a turn. Refusals: desk off, paused, 12 turns today. */
export function useWakeCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (caseId: string) => desksApi.wake(caseId),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: desksKeys.all }), qc.invalidateQueries({ queryKey: ["ai-runs"] })]),
  });
}

/** Switch a desk off, to shadow mode, or on (admins). */
export function useSetDeskMode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ desk, mode }: { desk: DeskKey; mode: FeatureMode }) => desksApi.setMode(desk, mode),
    onMutate: async ({ desk, mode }) => {
      await qc.cancelQueries({ queryKey: desksKeys.list() });
      const prev = qc.getQueryData<DeskRead[]>(desksKeys.list());
      qc.setQueryData<DeskRead[]>(desksKeys.list(), (l) => l?.map((d) => (d.key === desk ? { ...d, mode } : d)));
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(desksKeys.list(), ctx.prev);
    },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: desksKeys.all }), qc.invalidateQueries({ queryKey: ["ai"] })]),
  });
}
