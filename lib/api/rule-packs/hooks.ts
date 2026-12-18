"use client";

import { withRuleDefaults } from "./engine";
import { useQuery } from "@tanstack/react-query";
import { etagOf } from "@/lib/api/core/etag";
import { opKey } from "@/lib/api/core/ops";
import { ALL } from "@/lib/api/setup/adapter";
import { mapListData, removeFrom, replaceIn, useSetupMutation } from "@/lib/api/setup/query";
import type { RulePackQuery, RuleSuggestionQuery } from "./api";
import { rulePacksApi } from "./index";
import type { CheckRule, CheckRuleUpdate, RuleSpec, RulePack, RulePackCreate, RulePackDetail, RulePackUpdate, RuleSuggestion, ShipmentFacts } from "./logic";

export const rulePackKeys = {
  all: ["rule-packs"] as const,
  list: (query: RulePackQuery = {}) => opKey("list_rule_packs", { query: { limit: ALL, ...query } }),
  detail: (id: string) => opKey("get_rule_pack", { path: { rule_pack_id: id } }),
  versions: (id: string) => opKey("list_rule_pack_versions", { path: { rule_pack_id: id } }),
  preview: (facts: ShipmentFacts) => ["required-documents", "preview", facts] as const,
  suggestions: (query: RuleSuggestionQuery = {}) => opKey("list_rule_suggestions", { query: { limit: ALL, ...query } }),
  suggestionsAll: ["rule-suggestions"] as const,
  checkRules: () => opKey("list_check_rules"),
};

export function useRulePacks(query: RulePackQuery = {}) {
  return useQuery({ queryKey: rulePackKeys.list(query), queryFn: () => rulePacksApi().list({ limit: ALL, ...query }), select: (p) => p.items });
}

export function useRulePack(id: string | null | undefined) {
  return useQuery({ queryKey: rulePackKeys.detail(id ?? ""), queryFn: () => rulePacksApi().get(id!), enabled: !!id });
}

export function useRulePackVersions(id: string | null | undefined) {
  return useQuery({ queryKey: rulePackKeys.versions(id ?? ""), queryFn: () => rulePacksApi().versions(id!), enabled: !!id });
}

/** Server preview of the documents a lane needs with the published packs (ONB-06, SET-12 "Test"). */
export function useRequiredDocumentsPreview(facts: ShipmentFacts | null) {
  return useQuery({ queryKey: rulePackKeys.preview(facts ?? ({} as ShipmentFacts)), queryFn: () => rulePacksApi().preview(facts!), enabled: !!facts?.origin_country && !!facts?.destination_country, placeholderData: (p) => p });
}

export function useCreateRulePack() {
  return useSetupMutation({ mutationFn: (body: RulePackCreate, { idempotencyKey }) => rulePacksApi().create(body, { idempotencyKey }), invalidate: () => [rulePackKeys.all] });
}

/** Save the draft; the cached detail shows the new draft at once. */
export function useSaveRulePackDraft() {
  return useSetupMutation({
    mutationFn: ({ pack, body }: { pack: RulePackDetail; body: RulePackUpdate }) => rulePacksApi().update(pack.id, body, etagOf(pack)),
    optimistic: [
      {
        key: rulePackKeys.all,
        update: (old, { pack, body }) => {
          const o = old as RulePackDetail | undefined;
          if (!o || (o as { id?: string }).id !== pack.id || !("published" in o)) return old;
          const draft = o.draft ?? { id: "pending", version_no: (o.published?.version_no ?? 0) + 1, status: "draft" as const, notes: null, created_at: new Date().toISOString(), published_at: null, published_by: null, rules: [], dependencies: [] };
          return { ...o, name: body.name, description: body.description ?? null, jurisdiction: body.jurisdiction, draft: { ...draft, rules: body.rules, dependencies: body.dependencies ?? [] } };
        },
      },
    ],
    invalidate: () => [rulePackKeys.all],
  });
}

export function usePublishRulePack() {
  return useSetupMutation({ mutationFn: ({ pack, notes }: { pack: RulePackDetail; notes?: string | null }) => rulePacksApi().publish(pack.id, notes ?? null, etagOf(pack)), invalidate: () => [rulePackKeys.all, ["required-documents"]] });
}

export function useArchiveRulePack() {
  return useSetupMutation({
    mutationFn: (pack: RulePack) => rulePacksApi().archive(pack.id, etagOf(pack)),
    optimistic: [{ key: rulePackKeys.list(), update: (old, p) => removeFrom<RulePack>(old, p.id) }],
    invalidate: () => [rulePackKeys.all],
  });
}

export function useRestoreRulePack() {
  return useSetupMutation({ mutationFn: (pack: RulePack) => rulePacksApi().restore(pack.id), invalidate: () => [rulePackKeys.all] });
}

export function useInstallStarterRulePacks() {
  return useSetupMutation({ mutationFn: () => rulePacksApi().installStarter(), invalidate: () => [rulePackKeys.all, ["required-documents"]] });
}

/* ---------- AI-08 rule suggestions ---------- */

export function useRuleSuggestions(query: RuleSuggestionQuery = { status: "proposed" }) {
  return useQuery({ queryKey: rulePackKeys.suggestions(query), queryFn: () => rulePacksApi().suggestions({ limit: ALL, ...query }), select: (p) => p.items });
}

const leaveQueue = {
  key: rulePackKeys.suggestionsAll,
  update: (old: unknown, vars: { suggestion: RuleSuggestion }) => mapListData<RuleSuggestion>(old, (items) => items.filter((s) => s.id !== vars.suggestion.id || s.status !== "proposed")),
};

/** Accept: the card leaves the queue at once; the pack's draft gains the rule (publish to use it). */
export function useAcceptRuleSuggestion() {
  return useSetupMutation({
    mutationFn: ({ suggestion, rulePackId, note, edited_rule }: { edited_rule?: RuleSpec; suggestion: RuleSuggestion; rulePackId?: string | null; note?: string | null }) => rulePacksApi().acceptSuggestion(suggestion.id, { rule_pack_id: rulePackId ?? suggestion.rule_pack_id, note, edited_rule: edited_rule ? withRuleDefaults(edited_rule) : undefined }),
    optimistic: [leaveQueue],
    invalidate: () => [rulePackKeys.suggestionsAll, rulePackKeys.all],
  });
}

export function useRejectRuleSuggestion() {
  return useSetupMutation({
    mutationFn: ({ suggestion, reason }: { suggestion: RuleSuggestion; reason: string }) => rulePacksApi().rejectSuggestion(suggestion.id, reason),
    optimistic: [leaveQueue],
    invalidate: () => [rulePackKeys.suggestionsAll],
  });
}

/* ---------- document check rules ---------- */

export function useCheckRules() {
  return useQuery({ queryKey: rulePackKeys.checkRules(), queryFn: () => rulePacksApi().checkRules() });
}

export function useUpdateCheckRule() {
  return useSetupMutation({
    mutationFn: ({ rule, patch }: { rule: CheckRule; patch: CheckRuleUpdate }) => rulePacksApi().updateCheckRule(rule.id, patch, etagOf(rule)),
    optimistic: [{ key: rulePackKeys.checkRules(), update: (old, { rule, patch }) => replaceIn<CheckRule>(old, { ...rule, is_active: patch.is_active ?? rule.is_active, severity: patch.severity ?? rule.severity }) }],
    invalidate: () => [["check-rules"]],
  });
}
