"use client";

/**
 * TanStack Query hooks for autonomy (plan §6.7–6.8). Screens use only these. Level changes apply optimistically
 * to the automations list and roll back if the API refuses (409 gate not met, 400 never-automatic, 403 role).
 */
import { useMutation, useQueries, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { useCursorList } from "@/lib/api/core/pagination";
import type { Schema } from "@/lib/api/core/typed";
import { autonomyApi } from "./adapter";
import type { AutomationKey } from "./catalogue";
import { autonomyKeys } from "./keys";
import { findPolicy, toPolicyWrite, withPolicyLevel } from "./logic/writes";
import type { AiWorkspaceSettings, AiWorkspaceSettingsUpdate, AutonomySuggestion, JobKey, Policy, PolicyWrite, SampleFilters, ShadowSample, ShadowSamplePage } from "./types";

type AutomationRead = Schema<"AutomationRead">;

/** Earned-autonomy proposals (raises first). */
export function useAutonomySuggestions(enabled = true) {
  return useQuery({ queryKey: autonomyKeys.suggestions(), queryFn: ({ signal }) => autonomyApi.suggestions({ signal }), enabled });
}

/** AI-13: gate progress and evidence for one automation. */
export function useReadiness(key: AutomationKey | null | undefined) {
  return useQuery({ queryKey: autonomyKeys.readiness(key ?? ("" as AutomationKey)), queryFn: ({ signal }) => autonomyApi.readiness(key!, { signal }), enabled: !!key });
}

/** Readiness for several automations at once (the autonomy matrix's gate progress). Rows of every loaded one. */
export function useReadinessFor(keys: readonly AutomationKey[], enabled = true) {
  const results = useQueries({
    queries: keys.map((key) => ({ queryKey: autonomyKeys.readiness(key), queryFn: ({ signal }: { signal: AbortSignal }) => autonomyApi.readiness(key, { signal }), enabled })),
  });
  return { rows: results.flatMap((r) => r.data?.rows ?? []), loading: results.some((r) => r.isLoading) };
}

/** AI-12: accuracy per job (automations and desks), shadow mode included. */
export function useAccuracy(enabled = true) {
  return useQuery({ queryKey: autonomyKeys.accuracy(), queryFn: ({ signal }) => autonomyApi.accuracy({ signal }), enabled, staleTime: 60_000 });
}

/** AI-12: shadow samples for one job (infinite list), filtered by verdict and critical errors. */
export function useShadowSamples(job: JobKey | null | undefined, filters: SampleFilters = {}) {
  return useCursorList<ShadowSample, ShadowSamplePage>({
    queryKey: autonomyKeys.samples(job ?? ("" as JobKey), filters),
    fetchPage: (cursor, signal) => autonomyApi.samples(job!, filters, { cursor, signal }),
    enabled: !!job,
  });
}

/** Post a reviewer's note on a compared sample (optimistic: it reads `reviewed` at once). */
export function useReviewSample() {
  const qc = useQueryClient();
  const prefix = ["ai", "accuracy", "samples"] as const;
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => autonomyApi.reviewSample(id, { note }),
    onMutate: async ({ id, note }) => {
      await qc.cancelQueries({ queryKey: prefix });
      const snap = qc.getQueriesData<InfiniteData<ShadowSamplePage>>({ queryKey: prefix });
      qc.setQueriesData<InfiniteData<ShadowSamplePage>>({ queryKey: prefix }, (d) =>
        d?.pages ? { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.map((s) => (s.id === id ? { ...s, reviewed: true, review_note: note } : s)) })) } : d,
      );
      return { snap };
    },
    onError: (_e, _v, ctx) => ctx?.snap.forEach(([k, d]) => qc.setQueryData(k, d)),
    onSettled: () => qc.invalidateQueries({ queryKey: prefix }),
  });
}

/**
 * Set one exact policy (level, threshold, conditions). Optimistic on the automations list; rolled back on refusal.
 * The screen shows the refusal (`err.code === "autonomy_gate_not_met"` → the gate's missing evidence).
 */
export function useSetPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, body, version }: { key: AutomationKey; body: PolicyWrite; policyId?: string; version?: number }) => autonomyApi.setPolicy(key, body, version),
    onMutate: async ({ body, policyId }) => {
      await qc.cancelQueries({ queryKey: autonomyKeys.automationList() });
      const prev = qc.getQueryData<AutomationRead[]>(autonomyKeys.automationList());
      if (prev && policyId) qc.setQueryData(autonomyKeys.automationList(), withPolicyLevel(prev, policyId, body.level));
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(autonomyKeys.automationList(), ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: autonomyKeys.automations }),
  });
}

/**
 * Accept an earned-autonomy proposal: applies `to_level` to its exact policy, keeping threshold and conditions.
 * Needs the policy (from `useAutomations()`), since a PUT replaces the whole policy.
 */
export function useAcceptSuggestion() {
  const qc = useQueryClient();
  const set = useSetPolicy();
  return useMutation({
    mutationFn: async ({ suggestion, policy }: { suggestion: AutonomySuggestion; policy?: Policy | null }) => {
      const p = policy ?? findPolicy(qc.getQueryData<AutomationRead[]>(autonomyKeys.automationList()), suggestion.policy_id);
      if (!p || p.version == null || p.level !== suggestion.level || p.suggestion?.to_level !== suggestion.to_level) {
        throw new Error("Reload the policy before applying this suggestion.");
      }
      return set.mutateAsync({ key: suggestion.automation, body: toPolicyWrite(p, { level: suggestion.to_level }), policyId: suggestion.policy_id, version: p.version });
    },
    onMutate: async ({ suggestion }) => {
      await qc.cancelQueries({ queryKey: autonomyKeys.suggestions() });
      const prev = qc.getQueryData<AutonomySuggestion[]>(autonomyKeys.suggestions());
      qc.setQueryData<AutonomySuggestion[]>(autonomyKeys.suggestions(), (l) => l?.filter((s) => s.policy_id !== suggestion.policy_id));
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(autonomyKeys.suggestions(), ctx.prev);
    },
  });
}

export function useAiSettings() {
  return useQuery({ queryKey: autonomyKeys.settings(), queryFn: ({ signal }) => autonomyApi.settings({ signal }) });
}

/** Save the workspace's AI limits; `version` is the one loaded (412 if someone saved since). */
export function useSaveAiSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: AiWorkspaceSettingsUpdate; version: number }) => autonomyApi.saveSettings(body, { ifMatch: etagFor(version) }),
    onSuccess: (s: AiWorkspaceSettings) => qc.setQueryData(autonomyKeys.settings(), s),
  });
}
