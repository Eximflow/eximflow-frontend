"use client";

/**
 * Hooks for the AI admin screens: skills and evals (with optimistic activation), the usage meter, and the AI
 * switches (re-exported from lib/api/me, which F0 core owns).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { getApiMode } from "@/lib/api/core/config";
import { useAiFeatures } from "@/lib/api/me";
import { extendedFeaturesVersion, isExtendedFeature, mockExtendedFeatureOn, subscribeExtendedFeatures, type AnyAiFeature, type ExtendedAiFeature } from "./mock-gates";
import { opKey } from "@/lib/api/core/ops";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import { aiAdminApi } from "./api";
import { meterView, metersNeedingAttention, rollbackTarget } from "./logic";
import type { SkillCreate, SkillDetail, SkillVersionCreate, UsageMeter, UsageRead, UsageSettingsUpdate } from "./types";

export { useAiFeatures, useSetAiFeature, useAiFeature, useAiEnabled } from "@/lib/api/me";

export const aiAdminKeys = {
  skills: () => opKey("list_skills"),
  skill: (skill_id: string) => opKey("get_skill", { path: { skill_id } }),
  usage: (period?: string) => opKey("get_ai_usage", { query: { period } }),
};
const USAGE_PREFIX = opKey("get_ai_usage");

// Live updates: skill changes refresh the skills domain; usage changes refresh the meter.
registerStreamInvalidation("skill.", () => [["skills"]]);
registerStreamInvalidation("ai_usage.", () => [USAGE_PREFIX]);

export function useSkills() {
  return useQuery({ queryKey: aiAdminKeys.skills(), queryFn: () => aiAdminApi.skills() });
}

export function useSkill(skillId: string | null) {
  return useQuery({ queryKey: aiAdminKeys.skill(skillId ?? ""), queryFn: () => aiAdminApi.skill(skillId!), enabled: !!skillId });
}

export function useCreateSkill() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: SkillCreate) => aiAdminApi.createSkill(body, idem.key()),
    onSuccess: (skill) => {
      idem.reset();
      qc.setQueryData(aiAdminKeys.skill(skill.id), skill);
      return qc.invalidateQueries({ queryKey: ["skills"] });
    },
  });
}

export function useAddSkillVersion(skillId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: SkillVersionCreate) => aiAdminApi.addVersion(skillId, body, idem.key()),
    onSuccess: () => {
      idem.reset();
      return qc.invalidateQueries({ queryKey: ["skills"] });
    },
  });
}

/** Run a version's eval suite. The result lands on the version (passed/failed, score, cases). */
export function useEvaluateVersion(skillId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (versionNo: number) => aiAdminApi.evaluate(skillId, versionNo),
    onSuccess: (version) => {
      qc.setQueryData<SkillDetail>(aiAdminKeys.skill(skillId), (s) => (s ? { ...s, versions: s.versions.map((v) => (v.id === version.id ? version : v)) } : s));
      return qc.invalidateQueries({ queryKey: ["skills"] });
    },
  });
}

/** Mark `targetId` active and the current one retired, the way the server will. */
function optimisticSwitch(skill: SkillDetail, targetId: string): SkillDetail {
  return {
    ...skill,
    active_version_id: targetId,
    versions: skill.versions.map((v) => (v.id === targetId ? { ...v, status: "active" as const } : v.status === "active" ? { ...v, status: "retired" as const } : v)),
  };
}

function useSwitchMutation(skillId: string, run: (versionNo: number | null) => Promise<SkillDetail>, pick: (skill: SkillDetail, versionNo: number | null) => string | null) {
  const qc = useQueryClient();
  const key = aiAdminKeys.skill(skillId);
  return useMutation({
    mutationFn: run,
    onMutate: async (versionNo: number | null) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<SkillDetail>(key);
      const target = before ? pick(before, versionNo) : null;
      if (before && target) qc.setQueryData<SkillDetail>(key, optimisticSwitch(before, target));
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
    },
    onSuccess: (skill) => {
      qc.setQueryData(key, skill);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["skills"] }),
  });
}

/** Activate a version that passed its evals (the server refuses otherwise: eval_required / eval_stale). */
export function useActivateVersion(skillId: string) {
  return useSwitchMutation(
    skillId,
    (versionNo) => aiAdminApi.activate(skillId, versionNo as number),
    (skill, versionNo) => skill.versions.find((v) => v.version_no === versionNo)?.id ?? null,
  );
}

/** Go back to the newest earlier version that passed its evals. */
export function useRollbackSkill(skillId: string) {
  const m = useSwitchMutation(skillId, () => aiAdminApi.rollback(skillId), (skill) => rollbackTarget(skill)?.id ?? null);
  return { ...m, mutate: () => m.mutate(null), mutateAsync: () => m.mutateAsync(null) };
}

/* ---------------------------------------------------------------- usage */

export function useAiUsage(period?: string, opts: { enabled?: boolean } = {}) {
  const query = useQuery({ queryKey: aiAdminKeys.usage(period), queryFn: () => aiAdminApi.usage(period), enabled: opts.enabled ?? true });
  const u = query.data;
  const views = u ? u.meters.map(meterView) : [];
  return { ...query, meters: views, attention: metersNeedingAttention(views), paused: views.some((v) => v.paused) };
}

/** Change what happens at 100% for one meter (`set_ai_usage_behaviour`); the other meters are untouched. */
export function useUpdateUsageSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UsageSettingsUpdate) => aiAdminApi.updateUsageSettings(body),
    onMutate: async ({ meter, behaviour }) => {
      await qc.cancelQueries({ queryKey: USAGE_PREFIX });
      const before = qc.getQueriesData<UsageRead>({ queryKey: USAGE_PREFIX });
      qc.setQueriesData<UsageRead>({ queryKey: USAGE_PREFIX }, (u) => (u ? { ...u, meters: u.meters.map((m) => (m.meter === meter ? { ...m, behaviour } : m)) } : u));
      return { before };
    },
    onError: (_e, _v, ctx) => {
      ctx?.before.forEach(([key, data]) => qc.setQueryData(key, data));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: USAGE_PREFIX }),
  });
}

export function useUsageExportUrl(period: string, meter?: UsageMeter): string {
  return aiAdminApi.usageExportUrl(period, meter);
}

/* ---------------------------------------------------------------- switches beyond the contract */

export interface AnyAiGate {
  enabled: boolean;
  loading: boolean;
  /** Workspace switch on. */
  workspace: boolean;
  /** The feature's own switch (true when the workspace is off but the feature itself is on). */
  featureOn: boolean;
}

/**
 * Gate for any AI feature, including ADR 0210 §13 keys not in the contract yet (`voice_notes`,
 * `external_agents`, `translation`): mock mode reads the mock switch, http mode reads `/ai/features` when the
 * backend lists the key and otherwise follows the workspace switch.
 */
export function useAnyAiFeature(key: AnyAiFeature): AnyAiGate {
  const q = useAiFeatures();
  useSyncExternalStore(subscribeExtendedFeatures, extendedFeaturesVersion, extendedFeaturesVersion);
  const workspace = !!q.data?.enabled;
  const listed = q.data?.features.find((f) => (f.key as string) === key);
  let featureOn: boolean;
  if (isExtendedFeature(key) && getApiMode() === "mock") featureOn = mockExtendedFeatureOn(key);
  else if (listed) featureOn = listed.enabled || !workspace; // off only because the workspace is off → its own switch is on
  else featureOn = isExtendedFeature(key);
  const enabled = workspace && featureOn;
  return { enabled, loading: q.isPending, workspace, featureOn };
}

export function useSetWorkspaceAi() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (enabled: boolean) => aiAdminApi.setWorkspaceAi(enabled), onSettled: () => qc.invalidateQueries({ queryKey: ["ai"] }) });
}

export function useSetExtendedAiFeature() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, enabled }: { key: ExtendedAiFeature; enabled: boolean }) => aiAdminApi.setExtendedFeature(key, enabled),
    onSettled: () => qc.invalidateQueries({ queryKey: ["ai"] }),
  });
}
