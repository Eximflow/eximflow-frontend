"use client";

// AI-13 Automation readiness — per action × recipient class: the gate's checks, measured rates and recent examples.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useAutomations } from "@/lib/api/automations";
import { useReadiness, useSetPolicy, type AutomationKey, type GateEvidence, type Policy, type ReadinessRow } from "@/lib/api/autonomy";
import { evaluateGate, highestAllowed, missingFrom, raiseRefusal, type GateResult, type MissingItem } from "@/lib/api/autonomy/logic/gates";
import { isMoreAutonomous } from "@/lib/api/autonomy/logic/policy";
import { toPolicyWrite } from "@/lib/api/autonomy/logic/writes";
import { gateFor, LEVEL_LADDER, type ActionType, type AutonomyLevel, type RecipientClass } from "@/lib/api/autonomy/catalogue";
import { ratioToPercent } from "@/lib/api/autonomy/logic/decimal";
import { useErrorText } from "@/lib/i18n/errors";
import { formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { ErrorPanel } from "@/components/patterns";
import { Drawer, Ring, useToast } from "@/components/ui";
import { IconCheckCircle, IconXCircle } from "@/components/ui/icons";
import { Chip, LevelChip, LevelControl, RateText, isOwnerOrAdmin, useActor, useAiT, usd, type LooseT } from "../shared";

/** "27/50 samples · lower bound 0.93 (needs 0.95) · …" for a gate result. */
export function GateChecks({ result, compact }: { result: GateResult; compact?: boolean }) {
  const { tx } = useAiT();
  if (!result.gate) return <span className="text-[12px] text-ink-4">{tx("autonomy.gate.alwaysAsks")}</span>;
  return (
    <ul className={cn("m-0 list-none p-0", compact ? "flex flex-wrap gap-x-3 gap-y-1" : "flex flex-col gap-1.5")}>
      {result.checks.map((c) => (
        <li key={c.key} className={cn("inline-flex items-center gap-1.5 text-[12.5px]", c.ok ? "text-ink-3" : "font-medium text-ink")}>
          {c.ok ? <IconCheckCircle size={13} className="shrink-0 text-ok-ink" /> : <IconXCircle size={13} className="shrink-0 text-warn-ink" />}
          {tx(`autonomy.gate.${c.key}`, { value: (c.value ?? "—") as string | number, need: c.need })}
        </li>
      ))}
    </ul>
  );
}

/** The unmet checks of a refused raise: "Needs 38 more samples", "Accuracy lower bound 81% < 95%". */
export function MissingList({ items }: { items: MissingItem[] }) {
  const { tx } = useAiT();
  const missingText = (m: MissingItem): string => {
    switch (m.kind) {
      case "raw":
        return m.text;
      case "samples":
        return tx("autonomy.missing.samples", { count: m.more });
      case "critical_errors":
        return tx("autonomy.missing.critical_errors", { count: m.count });
      case "lower_bound":
      case "golden":
      case "max_auto_per_day":
        return tx(`autonomy.missing.${m.kind}`, { actual: m.actual, need: m.need });
      case "golden_not_run":
        return tx("autonomy.missing.golden_not_run", { need: m.need });
      default:
        return tx(`autonomy.missing.${m.kind}`);
    }
  };
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px] text-ink-2" data-missing>
      {items.map((m, i) => (
        <li key={i} className="inline-flex items-center gap-1.5">
          <IconXCircle size={13} className="shrink-0 text-warn-ink" />
          {missingText(m)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Evidence that passes every gate check: the pickers lock only what can never be raised, and the API decides the
 * rest (409 `autonomy_gate_not_met` with what is missing).
 */
export const SERVER_DECIDES_GATE: GateEvidence = { samples: Number.MAX_SAFE_INTEGER, lower_bound: "1", critical_errors: 0, last_critical_at: null, golden_pass5: "1" };

/** Why each level can't be set right now (tooltips on the level control). */
export function levelRefusals(tx: LooseT, action: ActionType, rc: RecipientClass, current: AutonomyLevel, evidence: GateEvidence | null): Partial<Record<AutonomyLevel, string | null>> {
  const out: Partial<Record<AutonomyLevel, string | null>> = {};
  for (const level of LEVEL_LADDER) {
    const r = raiseRefusal(action, rc, current, level, evidence);
    out[level] = r ? tx(`autonomy.refusals.${r}`) : null;
  }
  return out;
}

function RowCard({ row, policy, automation, canManage }: { row: ReadinessRow; policy: Policy | null; automation: AutomationKey; canManage: boolean }) {
  const { t, tx } = useAiT();
  const set = useSetPolicy();
  const toast = useToast();
  const errorText = useErrorText();
  const now = useNow(60_000);
  const [missing, setMissing] = useState<MissingItem[] | null>(null);
  const gate = gateFor(row.action_type, row.recipient_class);
  const result = evaluateGate(gate, row.evidence);
  const level = policy?.level ?? row.level;
  const top = highestAllowed(row.action_type, row.recipient_class, row.evidence);
  const change = (to: AutonomyLevel) => {
    if (!policy) return;
    setMissing(null);
    set.mutate(
      { key: automation, body: toPolicyWrite(policy, { level: to }), policyId: policy.id, version: policy.version },
      {
        onSuccess: () => toast(t("autonomy.levelSet", { level: tx(`levels.${to}`) }), { tone: "ok" }),
        onError: (e) => {
          if (isApiError(e) && e.code === "autonomy_gate_not_met") setMissing(missingFrom(e.problem.details));
          else toast(errorText(e), { tone: "block" });
        },
      },
    );
  };
  const rejects = Object.entries(row.rejects_by_reason).filter(([, n]) => (n ?? 0) > 0);
  return (
    <li className="rounded-card border border-hairline bg-panel p-4" data-readiness={`${row.action_type}:${row.recipient_class}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="m-0 text-[14px] font-semibold text-ink">{tx(`actions.${row.action_type}`)}</h3>
          <p className="m-0 text-[12.5px] text-ink-4">{tx(`recipientClasses.${row.recipient_class}`)}</p>
        </div>
        <LevelChip level={level} />
      </div>
      <div className="mt-3 grid gap-4 sm:grid-cols-[auto_1fr]">
        <div className="flex items-center gap-3">
          <Ring pct={Math.round(result.progress * 100)} label={t("readiness.progress")} size={64} tone={result.passes ? "ok" : "info"}>
            <span className="text-[13px] font-semibold tabular-nums">{Math.round(result.progress * 100)}%</span>
          </Ring>
        </div>
        <div className="min-w-0">
          <div className="mb-1.5 text-[12px] font-medium text-ink-4">{gate ? t("readiness.gateTitle", { level: tx(`levels.${gate.maxLevel}`) }) : t("readiness.noGateTitle")}</div>
          <GateChecks result={result} />
        </div>
      </div>
      <dl className="m-0 mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[12.5px] sm:grid-cols-3">
        <Metric label={t("readiness.volume")} value={<span className="font-semibold tabular-nums">{row.volume_30d}</span>} />
        <Metric label={t("accuracy.metrics.approve_as_is")} value={<RateText rate={row.approve_as_is} compact />} />
        <Metric label={t("readiness.edited")} value={<RateText rate={row.edit_rate} compact />} />
        <Metric label={t("readiness.rejected")} value={<RateText rate={row.reject_rate} compact />} />
        <Metric label={t("readiness.shadow")} value={<RateText rate={row.shadow_agreement} compact />} />
        <Metric label={t("readiness.undone")} value={<span className="tabular-nums">{row.undo_count}</span>} />
        <Metric label={t("readiness.coverage")} value={row.coverage ? `${ratioToPercent(row.coverage)}%` : t("common.noData")} />
        <Metric label={t("readiness.minutes")} value={row.median_minutes_ai != null && row.median_minutes_person != null ? t("readiness.minutesValue", { ai: row.median_minutes_ai, person: row.median_minutes_person }) : t("common.noData")} />
        <Metric label={t("readiness.costPerItem")} value={row.cost_per_item_usd ? usd(row.cost_per_item_usd, 4) : t("common.noData")} />
      </dl>
      {rejects.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-ink-4">{t("readiness.rejectsBy")}</span>
          {rejects.map(([code, n]) => (
            <Chip key={code}>{`${tx(`approvals.reasonCodes.${code}`)} · ${n}`}</Chip>
          ))}
        </div>
      )}
      {row.examples.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-[12px] font-medium text-ink-4">{t("readiness.examples")}</div>
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-control border border-hairline p-0">
            {row.examples.slice(0, 4).map((e) => (
              <li key={e.id} className="flex items-center gap-2 px-3 py-2 text-[12.5px]">
                <Chip tone={e.outcome === "approved" || e.outcome === "shadow_match" ? "ok" : e.outcome === "edited" ? "info" : "warn"} className="h-5">
                  {tx(`readiness.outcomes.${e.outcome}`)}
                </Chip>
                {e.approval_id ? (
                  <Link href={`/approvals?id=${e.approval_id}`} className="min-w-0 flex-1 truncate text-ink-2 hover:text-action">
                    {e.summary}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-ink-2">{e.summary}</span>
                )}
                <span className="shrink-0 text-ink-4">{formatRelative(e.at, now)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {canManage && policy && (
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-hairline pt-3">
          <span className="text-[12.5px] font-medium text-ink-3">{t("automations.beforeItActs")}</span>
          <LevelControl label={t("automations.beforeItActs")} value={level} onChange={change} refusals={levelRefusals(tx, row.action_type, row.recipient_class, level, SERVER_DECIDES_GATE)} disabled={set.isPending} />
          {isMoreAutonomous(top, "always_ask") && !isMoreAutonomous(level, "always_ask") && <span className="text-[12px] text-ok-ink">{t("readiness.canRaise", { level: tx(`levels.${top}`) })}</span>}
          {missing && (
            <div role="alert" className="w-full rounded-control border border-warn-line bg-warn-tint px-3 py-2">
              <div className="mb-1 text-[12.5px] font-medium text-warn-ink">{t("autonomy.refusals.gate_not_met")}</div>
              {missing.length ? <MissingList items={missing} /> : <GateChecks result={result} compact />}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Metric({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] text-ink-4">{label}</dt>
      <dd className="m-0 mt-0.5 text-ink-2">{value}</dd>
    </div>
  );
}

export function ReadinessDrawer({ automation, onClose, focus }: { automation: AutomationKey | null; onClose: () => void; focus?: { action: ActionType; rc: RecipientClass } | null }) {
  const { t, tx } = useAiT();
  const actor = useActor();
  const readiness = useReadiness(automation);
  const automations = useAutomations(!!automation);
  const a = automations.data?.find((x) => x.key === automation);
  const policies = (a?.policies ?? []) as Policy[];
  const rows = [...(readiness.data?.rows ?? [])].sort((x, y) => Number(!!focus && y.action_type === focus.action && y.recipient_class === focus.rc) - Number(!!focus && x.action_type === focus.action && x.recipient_class === focus.rc));
  return (
    <Drawer open={!!automation} onClose={onClose} size="md" title={automation ? t("readiness.title", { name: tx(`automationNames.${automation}`) }) : ""} description={t("readiness.description")}>
      {readiness.isLoading ? (
        <div className="flex flex-col gap-3" aria-hidden="true">
          {[0, 1].map((i) => (
            <div key={i} className="skeleton h-56 rounded-card" />
          ))}
        </div>
      ) : readiness.error ? (
        <ErrorPanel error={readiness.error} onRetry={() => readiness.refetch()} />
      ) : !rows.length ? (
        <p className="m-0 text-[13px] text-ink-4">{t("readiness.empty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {rows.map((r) => (
            <RowCard key={`${r.action_type}:${r.recipient_class}`} row={r} automation={automation!} policy={policies.find((p) => p.action_type === r.action_type && p.recipient_class === r.recipient_class) ?? null} canManage={isOwnerOrAdmin(actor.role) && actor.permissions.includes("automations:manage")} />
          ))}
        </ul>
      )}
    </Drawer>
  );
}
