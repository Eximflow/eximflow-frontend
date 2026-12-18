// AIA-06 AI features (switches)
"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatDecimal, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { getApiMode } from "@/lib/api/core/config";
import {
  EXTENDED_FEATURES,
  groupFeatures,
  switchBlocker,
  useAiFeatures,
  useAiUsage,
  useAnyAiFeature,
  useSetAiFeature,
  useSetExtendedAiFeature,
  useSetWorkspaceAi,
  type AiFeatureRead,
  type ExtendedAiFeature,
} from "@/lib/api/ai-admin";
import { AiMark } from "@/components/ai";
import { ButtonLink, Skeleton, Switch, useToast } from "@/components/ui";
import { IconAlert, IconArrowRight } from "@/components/ui/icons";
import { ErrorPanel } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Section } from "../shared";
import { PurserRoles } from "./purser-roles";

function FeatureRow({ name, description, manual, reason, on, blocker, pending, onToggle }: { name: string; description: string; manual: string; reason: string | null; on: boolean; blocker: string | null; pending?: boolean; onToggle: (on: boolean) => void }) {
  const t = useT("purser");
  return (
    <li className="flex items-start gap-4 px-5 py-4">
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[13.5px] font-medium text-ink">{name}</p>
        <p className="m-0 mt-0.5 text-[12.5px] leading-[18px] text-ink-3">{description}</p>
        <p className="m-0 mt-1.5 text-[12px] leading-[18px] text-ink-4">{t("switches.manual", { manual })}</p>
        {reason && (
          <p className="m-0 mt-1.5 inline-flex items-center gap-1.5 rounded-chip bg-subtle px-1.5 py-0.5 text-[11.5px] text-ink-3">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-ink-5" />
            {reason}
          </p>
        )}
        {blocker && <p className="m-0 mt-1.5 text-[12px] text-ink-4">{blocker}</p>}
      </div>
      <Switch checked={on} disabled={!!blocker || pending} onChange={onToggle} ariaLabel={name} className="mt-0.5" />
    </li>
  );
}

function ExtendedRow({ k, canManage, workspaceOn }: { k: ExtendedAiFeature; canManage: boolean; workspaceOn: boolean }) {
  const t = useT("purser");
  const toast = useToast();
  const errorText = useErrorText();
  const gate = useAnyAiFeature(k);
  const set = useSetExtendedAiFeature();
  return (
    <FeatureRow
      name={t(`switches.extended.${k}.name`)}
      description={t(`switches.extended.${k}.description`)}
      manual={t(`switches.extended.${k}.manual`)}
      reason={!workspaceOn ? t("switches.reason.workspace") : !gate.featureOn ? t("switches.reason.feature") : null}
      on={gate.featureOn}
      blocker={canManage ? null : t("switches.blocker.no_permission")}
      pending={set.isPending}
      onToggle={(on) =>
        set.mutate(
          { key: k, enabled: on },
          { onSuccess: () => toast(on ? t("switches.turnedOn", { name: t(`switches.extended.${k}.name`) }) : t("switches.turnedOff", { name: t(`switches.extended.${k}.name`) }), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) },
        )
      }
    />
  );
}

export function AiFeaturesScreen() {
  const t = useT("purser");
  const toast = useToast();
  const errorText = useErrorText();
  const canManage = usePermission("settings:manage");
  const q = useAiFeatures();
  const usage = useAiUsage(undefined, { enabled: canManage });
  const setFeature = useSetAiFeature();
  const setWorkspace = useSetWorkspaceAi();
  const data = q.data;
  const groups = data ? groupFeatures(data.features as AiFeatureRead[]) : [];
  // Switches for keys the backend doesn't list yet stay in demo mode only; with the real API they're hidden.
  const listedKeys = new Set((data?.features ?? []).map((f) => f.key as string));
  const extended = EXTENDED_FEATURES.filter((k) => getApiMode() === "mock" && !listedKeys.has(k));

  const toggle = (f: AiFeatureRead, on: boolean) =>
    setFeature.mutate(
      { path: { key: f.key }, body: { enabled: on } },
      { onSuccess: () => toast(on ? t("switches.turnedOn", { name: f.name }) : t("switches.turnedOff", { name: f.name }), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) },
    );

  return (
    <div data-screen="AIA-06" className="flex flex-1 flex-col">
      <PageHeader
        title={t("switches.title")}
        meta={t("switches.subtitle")}
        actions={
          <>
            <ButtonLink href="/settings/ai/skills" variant="secondary">
              {t("skills.title")}
            </ButtonLink>
            <ButtonLink href="/settings/ai/usage" variant="secondary" iconEnd={<IconArrowRight size={13} className="rtl:-scale-x-100" />}>
              {t("usage.title")}
            </ButtonLink>
          </>
        }
      />
      <PageBody width="narrow" className="max-w-[920px]">
        {usage.attention.length > 0 && (
          <Link href="/settings/ai/usage" className="flex items-center gap-3 rounded-card border border-warn-line bg-warn-tint px-4 py-3 text-[13px] text-warn-ink hover:text-warn-ink">
            <IconAlert size={15} className="shrink-0" />
            <span className="flex-1">{t("usage.attention", { meter: t(`usage.meter.${usage.attention[0].meter}`), pct: formatDecimal(usage.attention[0].pct ?? "0", 0) })}</span>
            <IconArrowRight size={13} className="rtl:-scale-x-100" />
          </Link>
        )}
        {q.isLoading ? (
          <div className="flex flex-col gap-4" aria-hidden="true">
            <Skeleton className="h-28 rounded-panel" />
            <Skeleton className="h-64 rounded-panel" />
          </div>
        ) : q.error ? (
          <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />
        ) : data ? (
          <>
            <section className={cn("flex items-center gap-5 rounded-panel border bg-panel px-5 py-5 shadow-raise", data.enabled ? "ring-ai" : "border-hairline")}>
              <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-subtle", !data.enabled && "opacity-50 grayscale")}>
                <AiMark size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="m-0 text-[15px] font-semibold text-ink">{t("switches.workspace")}</h2>
                <p className="m-0 mt-0.5 text-[13px] leading-5 text-ink-3">{data.enabled ? t("switches.workspaceOn") : (data.reason_label ?? t("switches.workspaceOff"))}</p>
                {!canManage && <p className="m-0 mt-1 text-[12px] text-ink-4">{t("switches.blocker.no_permission")}</p>}
              </div>
              <Switch
                checked={data.enabled}
                disabled={!canManage || setWorkspace.isPending || (!data.deployment_enabled && !data.enabled)}
                ariaLabel={t("switches.workspace")}
                onChange={(on) => setWorkspace.mutate(on, { onSuccess: () => toast(on ? t("switches.workspaceTurnedOn") : t("switches.workspaceTurnedOff"), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) })}
              />
            </section>

            {groups.map((g) => (
              <Section key={g.id} id={`switch-group-${g.id}`} title={t(`switches.group.${g.id as "reading"}`)}>
                <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                  {g.features.map((f) => {
                    const featureOn = f.enabled || f.reason === "ai_off_for_workspace";
                    const b = switchBlocker(f, !featureOn, canManage);
                    return (
                      <FeatureRow
                        key={f.key}
                        name={f.name}
                        description={f.description}
                        manual={f.manual}
                        reason={f.enabled ? null : f.reason_label}
                        on={featureOn}
                        blocker={b ? t(`switches.blocker.${b}`) : null}
                        pending={setFeature.isPending && setFeature.variables?.path?.key === f.key}
                        onToggle={(on) => toggle(f, on)}
                      />
                    );
                  })}
                </ul>
                {g.id === "assistant" && <PurserRoles />}
                {g.features.some((f) => f.updated_at) && (
                  <p className="m-0 border-t border-line-soft px-5 py-2.5 text-[11.5px] text-ink-4">
                    {t("switches.lastChange", { date: formatRelative(g.features.map((f) => f.updated_at ?? "").sort().at(-1) ?? new Date().toISOString()) })}
                  </p>
                )}
              </Section>
            ))}

            {extended.length > 0 && (
              <Section id="switch-group-new" title={t("switches.group.connected")} description={t("switches.connectedHint")}>
                <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                  {extended.map((k) => (
                    <ExtendedRow key={k} k={k} canManage={canManage} workspaceOn={data.enabled} />
                  ))}
                </ul>
              </Section>
            )}
          </>
        ) : null}
      </PageBody>
    </div>
  );
}
