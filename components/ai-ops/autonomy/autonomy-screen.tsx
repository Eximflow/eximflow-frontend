"use client";

// AI autonomy matrix — action types × recipient classes, each level and when it changed, the permanent "Never automatic"
// list, earned-autonomy proposals for an owner to accept, and the workspace's AI limits (plan §6.8).
import { Fragment, useEffect, useMemo, useState } from "react";
import { fieldErrorsOf, isApiError } from "@/lib/api/core/errors";
import { useAiEnabled } from "@/lib/api/me";
import { useAutomations } from "@/lib/api/automations";
import { useAcceptSuggestion, useAiSettings, useAutonomySuggestions, useReadinessFor, useSaveAiSettings, type AiWorkspaceSettings, type AutomationKey, type AutonomySuggestion } from "@/lib/api/autonomy";
import { buildMatrix, type MatrixCell } from "@/lib/api/autonomy/logic/matrix";
import { compareDecimal, isDecimal } from "@/lib/api/autonomy/logic/decimal";
import { evaluateGate, missingFrom, type MissingItem } from "@/lib/api/autonomy/logic/gates";
import { AUTOMATION_KEYS, gateFor, type ActionType, type RecipientClass } from "@/lib/api/autonomy/catalogue";
import { useErrorText } from "@/lib/i18n/errors";
import { cn } from "@/lib/cn";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { ErrorPanel, useMediaQuery } from "@/components/patterns";
import { AiMark } from "@/components/ai";
import { Button, Checkbox, NumberInput, Segmented, useToast } from "@/components/ui";
import { IconAlert, IconLock } from "@/components/ui/icons";
import { AiOffState } from "../ai-off";
import { GateChecks, MissingList, ReadinessDrawer } from "../automations/readiness";
import { LevelChip, Meter, Panel, isOwnerOrAdmin, useActor, useAiT } from "../shared";
import { NeverList } from "./never-list";

function Cell({ c, onOpen }: { c: MatrixCell; onOpen: () => void }) {
  const { t, tx } = useAiT();
  const progress = c.gateResult ? Math.round(c.gateResult.progress * 100) : null;
  const clickable = c.policies.length > 0;
  const body = (
    <>
      {c.lock === "never_automatic" || c.lock === "sensitive_recipient" ? (
        <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-ink-4">
          <IconLock size={10} />
          {tx(`autonomy.locks.${c.lock}`)}
        </span>
      ) : c.policies.length ? (
        <LevelChip level={c.level} />
      ) : (
        <span className="text-[11.5px] text-ink-4">{t("autonomy.notUsed")}</span>
      )}
      {c.lock === "no_gate" && c.policies.length > 0 && <span className="text-[11px] text-ink-4">{tx("autonomy.locks.no_gate")}</span>}
      {progress !== null && !c.lock && c.level === "always_ask" && (
        <span className="flex w-full items-center gap-1.5">
          <Meter value={progress} tone={c.gateResult?.passes ? "ok" : "action"} label={t("readiness.progress")} className="h-1 min-w-0 flex-1" />
          <span className="shrink-0 text-[10.5px] tabular-nums text-ink-4">{progress}%</span>
        </span>
      )}
      {c.demoted_at && (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-warn-ink">
          <IconAlert size={10} />
          {t("autonomy.demotedShort")}
        </span>
      )}
      {c.suggestion && <span aria-label={t("autonomy.hasProposal")} title={c.suggestion.message} className="absolute end-1.5 top-1.5 size-2 rounded-full bg-gradient-to-br from-ai-cyan via-ai-blue to-ai-coral" />}
    </>
  );
  const cls = "relative flex h-full min-h-[76px] w-full flex-col items-start gap-1 px-2.5 py-2 text-start";
  return clickable ? (
    <button type="button" onClick={onOpen} className={cn(cls, "transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-action")} aria-label={`${tx(`actions.${c.action_type}`)} · ${tx(`recipientClasses.${c.recipient_class}`)} · ${tx(`levels.${c.level}`)}`} data-cell={`${c.action_type}:${c.recipient_class}`}>
      {body}
    </button>
  ) : (
    <div className={cls} data-cell={`${c.action_type}:${c.recipient_class}`}>
      {body}
    </div>
  );
}

function Proposal({ s, automations, refused, onRefused, onHide }: { s: AutonomySuggestion; automations: ReturnType<typeof useAutomations>["data"]; refused: MissingItem[] | null; onRefused: (m: MissingItem[]) => void; onHide: () => void }) {
  const { t, tx } = useAiT();
  const accept = useAcceptSuggestion();
  const toast = useToast();
  const errorText = useErrorText();
  const needFallback = !!refused && refused.length === 0;
  const readiness = useReadinessFor(needFallback ? [s.automation] : [], needFallback);
  const row = readiness.rows.find((r) => r.action_type === s.action_type && r.recipient_class === s.recipient_class);
  const policy = automations?.flatMap((a) => a.policies).find((p) => p.id === s.policy_id) ?? null;
  return (
    <li className="flex flex-col gap-2 px-4 py-3.5" data-proposal={s.policy_id}>
      <div className="flex items-start gap-2.5">
        <AiMark size={14} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[13px] leading-5 text-ink">{s.message}</p>
          <p className="m-0 mt-0.5 text-[12px] text-ink-4">
            {tx(`automationNames.${s.automation}`)} · {tx(`recipientClasses.${s.recipient_class}`)} · {tx(`levels.${s.level}`)} → <span className="font-medium text-ink-2">{tx(`levels.${s.to_level}`)}</span>
          </p>
        </div>
      </div>
      {refused && (
        <div role="alert" className="rounded-control border border-warn-line bg-warn-tint px-3 py-2">
          <div className="mb-1 text-[12.5px] font-medium text-warn-ink">{t("autonomy.refusals.gate_not_met")}</div>
          {refused.length ? <MissingList items={refused} /> : row ? <GateChecks result={evaluateGate(gateFor(s.action_type, s.recipient_class), row.evidence)} compact /> : <span className="text-[12px] text-ink-4">{t("common.loading")}</span>}
        </div>
      )}
      <div className="flex gap-2 ps-6">
        <Button
          size="sm"
          variant="secondary"
          disabled={!policy || policy.version == null || policy.level !== s.level || policy.suggestion?.to_level !== s.to_level}
          loading={accept.isPending}
          onClick={async () => {
            // mutateAsync: the proposal leaves the list while it applies, so mutate()'s callbacks would be dropped.
            try {
              await accept.mutateAsync({ suggestion: s, policy: policy as never });
              toast(t("autonomy.applied", { what: tx(`actions.${s.action_type}`), level: tx(`levels.${s.to_level}`) }), { tone: "ok" });
            } catch (e) {
              if (isApiError(e) && e.code === "autonomy_gate_not_met") onRefused(missingFrom(e.problem.details));
              else toast(errorText(e), { tone: "block" });
            }
          }}
        >
          {t("autonomy.accept")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onHide}>
          {t("autonomy.dismiss")}
        </Button>
      </div>
    </li>
  );
}

function LimitsForm({ settings, canEdit, onReload }: { settings: AiWorkspaceSettings; canEdit: boolean; onReload: () => void }) {
  const { t, tx } = useAiT();
  const save = useSaveAiSettings();
  const toast = useToast();
  const errorText = useErrorText();
  const [cap, setCap] = useState(String(settings.daily_auto_cap));
  const [hold, setHold] = useState(settings.anomaly_hold);
  const [digest, setDigest] = useState(settings.digest);
  const [budget, setBudget] = useState(settings.desk_case_budget_usd);
  const [conflict, setConflict] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form to the saved settings when they change
    setCap(String(settings.daily_auto_cap));
    setHold(settings.anomaly_hold);
    setDigest(settings.digest);
    setBudget(settings.desk_case_budget_usd);
    setConflict(false);
    setServerErrors({});
  }, [settings]);
  const dirty = cap !== String(settings.daily_auto_cap) || hold !== settings.anomaly_hold || digest !== settings.digest || budget !== settings.desk_case_budget_usd;
  const capError = cap === "" || !/^\d+$/.test(cap) || Number(cap) < 1 || Number(cap) > 1000 ? t("autonomy.limits.capError") : serverErrors.daily_auto_cap;
  const budgetError = !isDecimal(budget) || compareDecimal(budget, "0.50") < 0 || compareDecimal(budget, "100") > 0 ? t("autonomy.limits.budgetError") : serverErrors.desk_case_budget_usd;
  return (
    <form
      noValidate
      className="flex flex-col gap-4 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (capError || budgetError || !dirty) return;
        setServerErrors({});
        save.mutate(
          { body: { daily_auto_cap: Number(cap), anomaly_hold: hold, digest, desk_case_budget_usd: budget }, version: settings.version },
          {
            onSuccess: () => toast(t("autonomy.limits.saved"), { tone: "ok" }),
            onError: (err) => {
              if (isApiError(err, "precondition_failed")) setConflict(true);
              else if (isApiError(err, "validation")) setServerErrors(fieldErrorsOf(err.problem));
              else toast(errorText(err), { tone: "block" });
            },
          },
        );
      }}
    >
      {conflict && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[12.5px] text-warn-ink">
          <span className="min-w-0 flex-1">{t("autonomy.limits.conflict")}</span>
          <Button size="sm" variant="secondary" onClick={onReload}>
            {t("autonomy.limits.reload")}
          </Button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberInput label={t("autonomy.limits.cap")} hint={t("autonomy.limits.capHint")} value={cap} onChange={setCap} min="1" max="1000" scale={0} disabled={!canEdit} error={capError} steppers />
        <NumberInput label={t("autonomy.limits.budget")} hint={t("autonomy.limits.budgetHint")} value={budget} onChange={setBudget} min="0.5" max="100" scale={2} prefix="USD" disabled={!canEdit} error={budgetError} />
      </div>
      <Checkbox checked={hold} onChange={setHold} disabled={!canEdit} label={t("autonomy.limits.hold")} description={t("autonomy.limits.holdHint")} />
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-ink-2">{t("autonomy.limits.digest")}</div>
        <Segmented label={t("autonomy.limits.digest")} value={digest} onChange={(d) => canEdit && setDigest(d)} items={(["off", "daily", "twice_daily", "weekly"] as const).map((d) => ({ key: d, label: tx(`autonomy.limits.digests.${d}`), disabled: !canEdit }))} />
      </div>
      {canEdit && (
        <div className="flex justify-end gap-2">
          <Button type="submit" variant="primary" loading={save.isPending} disabled={!dirty || !!capError || !!budgetError}>
            {t("autonomy.limits.save")}
          </Button>
        </div>
      )}
    </form>
  );
}

export function AutonomyScreen() {
  const { t, tx } = useAiT();
  const ai = useAiEnabled();
  const actor = useActor();
  const automations = useAutomations(ai.enabled);
  const suggestions = useAutonomySuggestions(ai.enabled);
  const settings = useAiSettings();
  const gatedKeys = useMemo(() => AUTOMATION_KEYS.filter((k) => (automations.data ?? []).some((a) => a.key === k && a.policies.some((p) => gateFor(p.action_type, p.recipient_class)))), [automations.data]);
  const readiness = useReadinessFor(gatedKeys, ai.enabled && !!automations.data);
  const matrix = useMemo(() => buildMatrix(automations.data ?? [], readiness.rows), [automations.data, readiness.rows]);
  const rows = matrix.rows.filter((r) => r.cells.some((c) => c.policies.length) || r.never);
  const phone = useMediaQuery("(max-width: 767px)");
  const [drawer, setDrawer] = useState<{ key: AutomationKey; action: ActionType; rc: RecipientClass } | null>(null);
  const canManage = isOwnerOrAdmin(actor.role) && actor.permissions.includes("automations:manage");
  const canEditLimits = actor.permissions.includes("settings:manage");
  // Kept here: a proposal leaves the list while it applies and comes back if refused.
  const [refused, setRefused] = useState<Record<string, MissingItem[]>>({});
  const [hidden, setHidden] = useState<string[]>([]);
  const proposals = (suggestions.data ?? []).filter((s) => !hidden.includes(s.policy_id));

  if (!ai.loading && !ai.enabled)
    return (
      <div data-screen="AI-AUT">
        <PageHeader title={t("autonomy.title")} />
        <AiOffState feature={t("autonomy.title")} reason={ai.reason} links={[{ href: "/approvals", label: t("approvals.title") }]} />
      </div>
    );

  const open = (c: MatrixCell) => c.policies[0] && setDrawer({ key: c.policies[0].automation, action: c.action_type, rc: c.recipient_class });

  return (
    <div data-screen="AI-AUT">
      <PageHeader title={t("autonomy.title")} meta={t("autonomy.subtitle", { count: matrix.automaticCount })} />
      <PageBody>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <NeverList className="lg:self-stretch" stacked />
          <Panel title={t("autonomy.proposals")} count={suggestions.data ? proposals.length : null} description={!canManage ? t("autonomy.ownerOnly") : undefined}>
            {suggestions.isLoading ? (
              <div className="flex flex-col gap-2 p-4" aria-hidden="true">
                <div className="skeleton h-4 w-3/4 rounded" />
                <div className="skeleton h-4 w-1/2 rounded" />
              </div>
            ) : suggestions.error ? (
              <ErrorPanel error={suggestions.error} onRetry={() => suggestions.refetch()} compact />
            ) : !proposals.length ? (
              <p className="m-0 px-4 py-6 text-center text-[13px] text-ink-4">{t("autonomy.noProposals")}</p>
            ) : (
              <ul className="m-0 list-none divide-y divide-hairline p-0">
                {proposals.map((s) => (canManage ? <Proposal key={s.policy_id} s={s} automations={automations.data} refused={refused[s.policy_id] ?? null} onRefused={(m) => setRefused((r) => ({ ...r, [s.policy_id]: m }))} onHide={() => setHidden((h) => [...h, s.policy_id])} /> : <li key={s.policy_id} className="px-4 py-3 text-[13px] text-ink-2">{s.message}</li>))}
              </ul>
            )}
          </Panel>
        </div>

        <Panel title={t("autonomy.matrix")} description={t("autonomy.matrixHint")} bodyClassName="p-0">
          {automations.isLoading ? (
            <div className="skeleton m-4 h-72 rounded-control" aria-hidden="true" />
          ) : automations.error ? (
            <ErrorPanel error={automations.error} onRetry={() => automations.refetch()} />
          ) : phone ? (
            <ul className="m-0 list-none divide-y divide-hairline p-0">
              {rows.map((r) => (
                <li key={r.action_type} className="px-4 py-3">
                  <h3 className="m-0 mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold">
                    {r.never && <IconLock size={12} className="text-ink-4" />}
                    {tx(`actions.${r.action_type}`)}
                  </h3>
                  {r.never ? (
                    <p className="m-0 text-[12.5px] text-ink-4">{t("autonomy.locks.never_automatic")}</p>
                  ) : (
                    <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0">
                      {r.cells.filter((c) => c.policies.length).map((c) => (
                        <li key={c.recipient_class} className="overflow-hidden rounded-control border border-hairline">
                          <div className="border-b border-hairline bg-subtle px-2.5 py-1 text-[11.5px] text-ink-3">{tx(`recipientClasses.${c.recipient_class}`)}</div>
                          <Cell c={c} onOpen={() => open(c)} />
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-action" tabIndex={0} role="region" aria-label={t("autonomy.matrix")}>
              <table className="w-full min-w-[1040px] table-fixed border-collapse text-[12.5px]">
                <caption className="sr-only">{t("autonomy.matrix")}</caption>
                <thead>
                  <tr className="border-b border-hairline bg-subtle">
                    <th scope="col" className="sticky start-0 z-[1] w-[220px] bg-subtle px-3 py-2 text-start text-[11.5px] font-medium text-ink-4">
                      {t("autonomy.actionColumn")}
                    </th>
                    {matrix.columns.map((c) => (
                      <th key={c} scope="col" className="border-s border-hairline px-2.5 py-2 text-start text-[11.5px] font-medium text-ink-4">
                        {tx(`recipientClasses.${c}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.action_type} className={cn("border-b border-hairline last:border-b-0", r.never && "bg-subtle/50")}>
                      <th scope="row" className="sticky start-0 z-[1] bg-panel px-3 py-2 text-start align-top font-medium text-ink">
                        <span className="flex items-center gap-1.5">
                          {r.never && <IconLock size={11} className="shrink-0 text-ink-4" />}
                          {tx(`actions.${r.action_type}`)}
                        </span>
                      </th>
                      {r.never ? (
                        <td colSpan={matrix.columns.length} className="border-s border-hairline px-3 py-2 align-middle text-[12px] text-ink-4">
                          {t("autonomy.neverRow")}
                        </td>
                      ) : (
                        r.cells.map((c) => (
                          <Fragment key={c.recipient_class}>
                            <td className="border-s border-hairline p-0 align-top">
                              <Cell c={c} onOpen={() => open(c)} />
                            </td>
                          </Fragment>
                        ))
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title={t("autonomy.limits.title")} description={t("autonomy.limits.hint")}>
          {settings.isLoading ? (
            <div className="skeleton m-4 h-32 rounded-control" aria-hidden="true" />
          ) : settings.error ? (
            <ErrorPanel error={settings.error} onRetry={() => settings.refetch()} compact />
          ) : settings.data ? (
            <LimitsForm settings={settings.data} canEdit={canEditLimits} onReload={() => settings.refetch()} />
          ) : null}
        </Panel>
      </PageBody>
      <ReadinessDrawer automation={drawer?.key ?? null} focus={drawer ? { action: drawer.action, rc: drawer.rc } : null} onClose={() => setDrawer(null)} />
    </div>
  );
}
