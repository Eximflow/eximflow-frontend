"use client";

/** Hooks for AI activity and runs (plan §6.6). */
import { useQuery } from "@tanstack/react-query";
import { useCursorList } from "@/lib/api/core/pagination";
import { aiRunsApi } from "./adapter";
import { aiRunsKeys } from "./keys";
import type { ActivityEntry, ActivityPage, AiRun, AiRunPage, RunFilters } from "./types";

/** The runs list (filters by desk, job, outcome, status, mode, record). */
export function useAiRuns(filters: RunFilters = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<AiRun, AiRunPage>({ queryKey: aiRunsKeys.list(filters), fetchPage: (cursor, signal) => aiRunsApi.list(filters, { cursor, signal }), enabled: options.enabled });
}

/** Run detail: provider calls, links, timings and cost. */
export function useAiRun(id: string | null | undefined) {
  return useQuery({ queryKey: aiRunsKeys.detail(id ?? ""), queryFn: ({ signal }) => aiRunsApi.get(id!, { signal }), enabled: !!id });
}

/** A record's AI activity feed (shell assist panel "AI activity" tab and the record page's right rail). */
export function useAiActivity(subjectType: string | null | undefined, subjectId: string | null | undefined) {
  return useCursorList<ActivityEntry, ActivityPage>({
    queryKey: aiRunsKeys.activity(subjectType ?? "", subjectId ?? ""),
    fetchPage: (cursor, signal) => aiRunsApi.activity(subjectType!, subjectId!, { cursor, signal }),
    enabled: !!subjectType && !!subjectId,
  });
}
