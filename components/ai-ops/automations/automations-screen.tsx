"use client";

// AI-06 Automations — choose what runs on its own and what waits for you (canvas board 7). AI-07 learned facts at the side.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useAiEnabled } from "@/lib/api/me";
import { automationsSummary, byDesk, isAutomationKey, useAutomationViews, usePauseAll, usePauseAutomation, type AutomationView } from "@/lib/api/automations";
import { useAcceptSuggestion, useAutonomySuggestions, useReadiness, useSetPolicy, type AutomationKey, type Policy } from "@/lib/api/autonomy";
import { evaluateGate, missingFrom, type MissingItem } from "@/lib/api/autonomy/logic/gates";
import { toPolicyWrite } from "@/lib/api/autonomy/logic/writes";
import { gateFor, NEVER_AUTOMATIC, SENSITIVE_RECIPIENT_CLASSES, type AutonomyLevel } from "@/lib/api/autonomy/catalogue";
import { ratioToPercent } from "@/lib/api/autonomy/logic/decimal";
import { useErrorText } from "@/lib/i18n/errors";
import { formatMoney, formatNumber, formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { ErrorPanel } from "@/components/patterns";
import { AiMark } from "@/components/ai";
import { Button, ButtonLink, ConfirmDialog, Switch, useToast } from "@/components/ui";
import { IconAlert, IconChevronRight, IconLock, IconPause } from "@/components/ui/icons";
import { AiOffState } from "../ai-off";
import { MemoryPanel } from "../memory/memory-review";
import { NeverList } from "../autonomy/never-list";
import { Chip, Kpi, LevelChip, LevelControl, isOwnerOrAdmin, useActor, useAiT, useDeskName } from "../shared";
import { GateChecks, MissingList, ReadinessDrawer, SERVER_DECIDES_GATE, levelRefusals } from "./readiness";

function conditionsText(p: Policy, tx: (k: string, v?: Record<string, string | number>) => string): string | null {
  const c = p.conditions ?? {};
  const parts: string[] = [];
  const channels = Array.isArray(c.channels) ? (c.channels as string[]) : [];
  if (channels.length) parts.push(tx("automations.conditions.channels", { channels: channels.map((x) => tx(`channels.${x}`)).join(", ") }));
  if (typeof c.max_amount === "string" || typeof c.max_amount === "number") parts.push(tx("automations.conditions.maxAmount", { amount: formatMoney({ amount: String(c.max_amount), currency: typeof c.currency === "string" ? c.currency : "USD" }) }));
  const parties = Array.isArray(c.party_ids) ? c.party_ids.length : 0;
  if (parties) parts.push(tx("automations.conditions.parties", { count: parties }));
  if (p.level === "ask_if_unsure" && p.confidence_threshold) parts.push(tx("automations.conditions.threshold", { pct: ratioToPercent(p.confidence_threshold) ?? 0 }));
  return parts.length ? parts.join(" · ") : null;
}

/** Gate checks for a refused raise, loaded on demand. */
function GateNote({ automation, policy, missing }: { automation: AutomationKey; policy: Policy; missing: MissingItem[] }) {
  const { t } = useAiT();
  const readiness = useReadiness(missing.length ? null : automation);
  const row = readiness.data?.rows.find((r) => r.action_type === policy.action_type && r.recipient_class === policy.recipient_class);
  const gate = gateFor(policy.action_type, policy.recipient_class);
  return (
    <div role="alert" className="mt-2 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[12.5px]">
      <div className="mb-1 font-medium text-warn-ink">{t("autonomy.refusals.gate_not_met")}</div>
      {missing.length ? <MissingList items={missing} /> : row ? <GateChecks result={evaluateGate(gate, row.evidence)} compact /> : <span className="text-ink-4">{t("common.loading")}</span>}
    </div>
  );
}

function PolicyRow({ v, p, canManage, onReadiness }: { v: AutomationView; p: Policy; canManage: boolean; onReadiness: () => void }) {
  const { t, tx } = useAiT();
  const set = useSetPolicy();
  const accept = useAcceptSuggestion();
  const toast = useToast();
  const errorText = useErrorText();
  const now = useNow(60_000);
  const [refused, setRefused] = useState<MissingItem[] | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const locked = NEVER_AUTOMATIC.has(p.action_type) ? "never_automatic" : SENSITIVE_RECIPIENT_CLASSES.has(p.recipient_class) ? "sensitive_recipient" : null;
  const change = (level: AutonomyLevel) => {
    setRefused(null);
    set.mutate(
      { key: v.automation.key, body: toPolicyWrite(p, { level }), policyId: p.id, version: p.version },
      {
        onSuccess: () => toast(t("autonomy.levelSetFor", { level: tx(`levels.${level}`), what: `${tx(`actions.${p.action_type}`)} · ${tx(`recipientClasses.${p.recipient_class}`)}` }), { tone: "ok" }),
        onError: (e) => {
          if (isApiError(e) && e.code === "autonomy_gate_not_met") setRefused(missingFrom(e.problem.details));
          else toast(errorText(e), { tone: "block" });
        },
      },
    );
  };
  const suggestion = !dismissed ? p.suggestion : null;
  const cond = conditionsText(p, tx);
  return (
    <li className="flex flex-col gap-2 px-4 py-3" data-policy={p.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-[220px]">
          <div className="text-[13px] font-medium text-ink">{tx(`actions.${p.action_type}`)}</div>
          <div className="text-[12px] text-ink-4">
            {tx(`recipientClasses.${p.recipient_class}`)}
            {cond && <span> · {cond}</span>}
          </div>
        </div>
        {locked ? (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-4">
            <IconLock size={11} />
            {tx(`autonomy.locks.${locked}`)}
          </span>
        ) : canManage ? (
          <LevelControl className="flex-wrap" label={t("automations.levelFor", { what: tx(`actions.${p.action_type}`) })} value={p.level} onChange={change} refusals={levelRefusals(tx, p.action_type, p.recipient_class, p.level, SERVER_DECIDES_GATE)} disabled={set.isPending || v.paused} />
        ) : (
          <LevelChip level={p.level} />
        )}
      </div>
      {p.demoted_at && (
        <p className="m-0 inline-flex items-center gap-1.5 text-[12px] text-warn-ink">
          <IconAlert size={11} />
          {t("autonomy.demoted")} · {formatRelative(p.demoted_at, now)}
          {p.demoted_reason && <> · {tx(`autonomy.demotedReasons.${p.demoted_reason}`)}</>}
        </p>
      )}
      {refused && <GateNote automation={v.automation.key} policy={p} missing={refused} />}
      {suggestion && canManage && (
        <div className="flex flex-wrap items-center gap-2 rounded-control border border-transparent px-3 py-2 ring-ai">
          <AiMark size={12} />
          <span className="min-w-0 flex-1 basis-40 text-[12.5px] text-ink-2">{suggestion.message}</span>
          <Button
            size="sm"
            variant="secondary"
            loading={accept.isPending}
            onClick={() =>
              accept.mutate(
                { suggestion: { policy_id: p.id, automation: v.automation.key, action_type: p.action_type, recipient_class: p.recipient_class, level: p.level, to_level: suggestion.to_level, direction: suggestion.direction, message: suggestion.message, action_label: p.action_label, automation_name: v.automation.name, consecutive_approved_as_is: p.stats.consecutive_approved_as_is, rejected_total: p.stats.rejected_total }, policy: p },
                {
                  onSuccess: () => toast(t("autonomy.levelSet", { level: tx(`levels.${suggestion.to_level}`) }), { tone: "ok" }),
                  onError: (e) => {
                    if (isApiError(e) && e.code === "autonomy_gate_not_met") setRefused(missingFrom(e.problem.details));
                    else toast(errorText(e), { tone: "block" });
                  },
                },
              )
            }
          >
            {t("autonomy.accept")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDismissed(true)}>
            {t("autonomy.dismiss")}
          </Button>
        </div>
      )}
      {gateFor(p.action_type, p.recipient_class) && (
        <button type="button" onClick={onReadiness} className="inline-flex w-fit items-center gap-1 text-[12px] font-medium text-action hover:underline max-md:min-h-11 pointer-coarse:min-h-11">
          {t("automations.readiness")}
          <IconChevronRight size={10} className="rtl:-scale-x-100" />
        </button>
      )}
    </li>
  );
}

function AutomationCard({ v, canManage, canPause, onReadiness }: { v: AutomationView; canManage: boolean; canPause: boolean; onReadiness: (key: AutomationKey) => void }) {
  const { t, tx } = useAiT();
  const pause = usePauseAutomation();
  const toast = useToast();
  const errorText = useErrorText();
  const a = v.automation;
  const s = a.stats;
  return (
    <article className={cn("min-w-0 rounded-card border border-hairline bg-panel shadow-raise", v.paused && "bg-subtle/60")} data-automation={a.key} aria-labelledby={`auto-${a.key}`}>
      <header className="flex flex-wrap items-start gap-3 px-4 pb-3 pt-3.5">
        <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-ai-tint", v.paused && "grayscale")}>
          <AiMark size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={`auto-${a.key}`} className="m-0 text-[14.5px] font-semibold text-ink">
            {tx(`automationNames.${a.key}`)}
          </h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-4">
            <Chip tone={v.paused ? "warn" : "ok"} className="h-5">
              {v.paused ? t("automations.paused") : t("automations.on")}
            </Chip>
            {v.paused && v.pausedReason && <span>{v.pausedReason}</span>}
            {!v.paused && v.suggestions > 0 && <span className="text-ink-3">{t("automations.suggestions", { count: v.suggestions })}</span>}
          </div>
        </div>
        {canPause && (
          <Switch
            checked={!v.paused}
            disabled={!v.canResume && v.paused}
            onChange={(on) =>
              pause.mutate(
                { key: a.key, paused: !on },
                {
                  onSuccess: () => toast(on ? t("automations.resumed", { name: tx(`automationNames.${a.key}`) }) : t("automations.pausedToast", { name: tx(`automationNames.${a.key}`) }), { tone: on ? "ok" : "info" }),
                  onError: (e) => toast(errorText(e), { tone: "block" }),
                },
              )
            }
            ariaLabel={v.paused ? t("automations.resumeName", { name: tx(`automationNames.${a.key}`) }) : t("automations.pauseName", { name: tx(`automationNames.${a.key}`) })}
          />
        )}
      </header>
      <dl className="m-0 grid grid-cols-4 border-y border-hairline text-center">
        {[
          [t("automations.kpi.today"), String(s.today)],
          [t("automations.accuracy"), s.accuracy ? `${ratioToPercent(s.accuracy)}%` : "—"],
          [t("automations.approvedAsIs"), s.approved_as_is ? `${ratioToPercent(s.approved_as_is)}%` : "—"],
          [t("automations.waiting"), String(s.pending)],
        ].map(([label, value], i) => (
          <div key={label} className={cn("px-2 py-2.5", i > 0 && "border-s border-hairline")}>
            <dt className="text-[11px] text-ink-4">{label}</dt>
            <dd className="m-0 mt-0.5 text-[15px] font-semibold tabular-nums text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {v.paused && v.manual && (
        <p className="m-0 border-b border-hairline px-4 py-2.5 text-[12.5px] text-ink-3">
          <span className="font-medium">{t("common.manualWay")}: </span>
          {v.manual}
        </p>
      )}
      <div className="px-4 pt-3 text-[12px] font-medium text-ink-4">{t("automations.beforeItActs")}</div>
      <ul className="m-0 list-none divide-y divide-hairline p-0">
        {(a.policies as Policy[]).map((p) => (
          <PolicyRow key={p.id} v={v} p={p} canManage={canManage} onReadiness={() => onReadiness(a.key)} />
        ))}
        {!a.policies.length && <li className="px-4 py-3 text-[12.5px] text-ink-4">{t("automations.noPolicies")}</li>}
      </ul>
    </article>
  );
}

export function AutomationsScreen() {
  const { t } = useAiT();
  const params = useSearchParams();
  const ai = useAiEnabled();
  const actor = useActor();
  const views = useAutomationViews();
  const suggestions = useAutonomySuggestions(ai.enabled);
  const pauseAll = usePauseAll();
  const toast = useToast();
  const errorText = useErrorText();
  const deskName = useDeskName();
  const [confirmPause, setConfirmPause] = useState(false);
  const keyParam = params.get("key");
  const [drawerKey, setDrawerKey] = useState<AutomationKey | null>(keyParam && isAutomationKey(keyParam) ? keyParam : null);
  const openDrawer = (k: AutomationKey | null) => {
    setDrawerKey(k);
    const url = new URL(window.location.href);
    if (k) url.searchParams.set("key", k);
    else url.searchParams.delete("key");
    window.history.replaceState(null, "", url.pathname + url.search);
  };
  const canManage = actor.permissions.includes("automations:manage");
  const canPause = actor.permissions.includes("settings:manage");
  const list = useMemo(() => views.data ?? [], [views.data]);
  const summary = useMemo(() => automationsSummary(list), [list]);
  const groups = useMemo(() => byDesk(list), [list]);

  if (!ai.loading && !ai.enabled)
    return (
      <div data-screen="AI-06">
        <PageHeader title={t("automations.title")} />
        <AiOffState feature={t("automations.title")} reason={ai.reason} manual={t("automations.offManual")} links={[{ href: "/approvals", label: t("approvals.title") }, { href: "/settings/ai", label: t("off.settings") }]} />
      </div>
    );

  return (
    <div data-screen="AI-06">
      <PageHeader
        title={t("automations.title")}
        meta={t("automations.subtitle")}
        actions={
          <>
            <ButtonLink href="/ai/autonomy" variant="ghost">
              {t("autonomy.title")}
              {!!suggestions.data?.length && <span className="ms-1 rounded-full bg-ai-tint px-1.5 text-[11px] tabular-nums">{suggestions.data.length}</span>}
            </ButtonLink>
            {isOwnerOrAdmin(actor.role) && (
              <Button variant="secondary" icon={<IconPause size={13} />} onClick={() => setConfirmPause(true)}>
                {t("automations.pauseAll")}
              </Button>
            )}
          </>
        }
      />
      <PageBody>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6 wide:grid-cols-5">
          <Kpi className="sm:col-span-2 wide:col-span-1" label={t("automations.kpi.today")} value={views.isLoading ? "–" : formatNumber(summary.today)} sub={t("automations.kpi.todaySub")} />
          <Kpi className="sm:col-span-2 wide:col-span-1" label={t("automations.kpi.waiting")} value={views.isLoading ? "–" : formatNumber(summary.pending)} tone={summary.pending ? "warn" : undefined} sub={t("automations.kpi.waitingSub")} href="/approvals" />
          <Kpi className="sm:col-span-2 wide:col-span-1" label={t("automations.kpi.automatic")} value={views.isLoading ? "–" : formatNumber(summary.automatic)} sub={t("automations.kpi.automaticSub")} />
          <Kpi className="sm:col-span-3 wide:col-span-1" label={t("automations.kpi.accuracy")} value={summary.accuracy ? `${ratioToPercent(summary.accuracy, 1)}%` : "—"} sub={t("automations.kpi.accuracySub", { count: summary.decided })} href="/ai/accuracy" />
          <Kpi className="max-sm:col-span-2 sm:col-span-3 wide:col-span-1" label={t("automations.kpi.paused")} value={views.isLoading ? "–" : formatNumber(summary.paused)} tone={summary.paused ? "warn" : undefined} sub={t("automations.kpi.pausedSub", { total: views.data?.length ?? 0 })} />
        </div>
        <div className="grid items-start gap-5 wide:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-6">
            {views.isLoading ? (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="skeleton h-64 rounded-card" />
                ))}
              </div>
            ) : views.error ? (
              <ErrorPanel error={views.error} onRetry={() => views.refetch()} />
            ) : (
              groups.map((g) => (
                <section key={g.desk} aria-labelledby={`desk-${g.desk}`}>
                  <div className="mb-2.5 flex items-center gap-2">
                    <h2 id={`desk-${g.desk}`} className="m-0 text-[13px] font-semibold text-ink-3">
                      {deskName(g.desk)}
                    </h2>
                    {g.desk !== "other" && (
                      <Link href={`/ai/desks/${g.desk}`} className="hit text-[12px]">
                        {t("automations.openDesk")}
                      </Link>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {g.items.map((v) => (
                      <AutomationCard key={v.automation.key} v={v} canManage={canManage} canPause={canPause} onReadiness={openDrawer} />
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
          <aside className="flex flex-col gap-4 wide:sticky wide:top-[72px]" aria-label={t("automations.sideLabel")}>
            <MemoryPanel />
            <NeverList compact />
          </aside>
        </div>
      </PageBody>
      <ReadinessDrawer automation={drawerKey} onClose={() => openDrawer(null)} />
      <ConfirmDialog
        open={confirmPause}
        onClose={() => setConfirmPause(false)}
        title={t("automations.pauseAllTitle")}
        confirmLabel={t("automations.pauseAll")}
        tone="danger"
        busy={pauseAll.isPending}
        onConfirm={() =>
          pauseAll.mutate(true, {
            onSuccess: () => {
              setConfirmPause(false);
              toast(t("automations.pausedAll"), { tone: "info" });
            },
            onError: (e) => toast(errorText(e), { tone: "block" }),
          })
        }
      >
        {t("automations.pauseAllBody")}
      </ConfirmDialog>
    </div>
  );
}
