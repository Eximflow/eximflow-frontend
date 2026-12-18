// AIA-06 AI usage meter
"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDate, formatDecimal } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { getApiMode } from "@/lib/api/core/config";
import { downloadUsageCsv, useAiUsage, useUpdateUsageSettings, useUsageExportUrl, type AllowanceBehaviour, type MeterView } from "@/lib/api/ai-admin";
import { EmptyState, Select, Skeleton, useToast } from "@/components/ui";
import { IconAlert, IconDownload, IconPause } from "@/components/ui/icons";
import { ErrorPanel } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useBreadcrumb } from "@/components/shell/shell-context";

type T = ReturnType<typeof useT<"purser">>;

function quantity(t: T, unit: MeterView["unit"], value: string): string {
  if (unit === "minute") return t("usage.unit.minute", { count: formatDecimal(value) });
  return t(`usage.unit.${unit}`, { count: Number(value) });
}

/** "120.0" → "120"; keeps real fractions ("12.5"). */
function trimZeros(v: string): string {
  return v.includes(".") ? v.replace(/\.?0+$/, "") : v;
}

const TONE_BAR = { neutral: "bg-action", warn: "bg-warn", block: "bg-block" } as const;

function MeterTile({ m, canManage }: { m: MeterView; canManage: boolean }) {
  const t = useT("purser");
  const toast = useToast();
  const errorText = useErrorText();
  const update = useUpdateUsageSettings();
  const pct = m.pct ? Math.min(100, Number(m.pct)) : null;
  const name = t(`usage.meter.${m.meter}`);
  return (
    <li className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4 shadow-raise">
      <div className="flex items-start justify-between gap-3">
        <p className="m-0 text-[12.5px] font-medium text-ink-3">{name}</p>
        {m.pct && <span className={cn("text-[12px] font-medium tabular-nums", m.tone === "block" ? "text-block-ink" : m.tone === "warn" ? "text-warn-ink" : "text-ink-4")}>{formatDecimal(m.pct)}%</span>}
      </div>
      <p className="m-0 flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
        <span className="text-[22px] font-semibold leading-7 tracking-[-0.015em] text-ink">{quantity(t, m.unit, m.quantity)}</span>
        {m.allowance && <span className="text-[12.5px] text-ink-4">{t("usage.ofAllowance", { allowance: formatDecimal(trimZeros(m.allowance)) })}</span>}
        {!m.allowance && <span className="text-[12.5px] text-ink-4">{t("usage.unlimited")}</span>}
      </p>
      {pct !== null && (
        <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={name} className="h-1.5 overflow-hidden rounded-full bg-line">
          <div className={cn("h-full rounded-full transition-[width] duration-500 [transition-timing-function:var(--ease-out-expo)]", TONE_BAR[m.tone])} style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="m-0 text-[12px] leading-[17px] text-ink-4">
        {m.distinct && t(m.unit === "container_month" ? "usage.distinctContainers" : "usage.distinct")}
        {Number(m.overage) > 0 && <span className="block text-block-ink">{t("usage.overAllowance", { value: quantity(t, m.unit, m.overage) })}</span>}
      </p>
      {m.allowance && (
        <div className="mt-auto">
          {canManage ? (
            <Select
              size="sm"
              label={`${name}: ${t("usage.behaviourLabel")}`}
              labelHidden
              value={m.behaviour}
              disabled={update.isPending}
              onChange={(v) =>
                update.mutate({ meter: m.meter, behaviour: v as AllowanceBehaviour }, { onSuccess: () => toast(t("usage.saved"), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) })
              }
              options={[
                { value: "pause", label: t("usage.behaviourShort.pause") },
                { value: "continue", label: t("usage.behaviourShort.continue") },
              ]}
            />
          ) : (
            <p className="m-0 text-[12px] text-ink-4">{t(`usage.behaviourShort.${m.behaviour}`)}</p>
          )}
        </div>
      )}
    </li>
  );
}

function monthOptions(current: string, selected: string, locale?: string) {
  const [y, mo] = current.split("-").map(Number);
  const [year, month] = selected.split("-").map(Number);
  const age = Math.max(0, (y - year) * 12 + mo - month);
  return Array.from({ length: 6 + age }, (_, i) => {
    const d = new Date(Date.UTC(y, mo - 1 - i, 1));
    const value = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    return { value, label: formatDate(d, { month: "long", year: "numeric" }, "UTC", locale) };
  });
}

export function UsageScreen() {
  const t = useT("purser");
  const toast = useToast();
  const errorText = useErrorText();
  const canManage = usePermission("settings:manage");
  const [month, setMonth] = useState<string | undefined>(undefined);
  const current = useAiUsage();
  const historical = useAiUsage(month, { enabled: !!month });
  const usage = month ? historical : current;
  const u = usage.data;
  const exportUrl = useUsageExportUrl(u?.period ?? month ?? "");
  const months = useMemo(() => (u ? monthOptions(current.data?.period ?? u.period, u.period) : []), [u, current.data?.period]);
  useBreadcrumb(t("usage.title"));

  return (
    <div data-screen="AIA-06" className="flex flex-1 flex-col">
      <PageHeader
        title={t("usage.title")}
        meta={t("usage.subtitle")}
        crumbs={[{ label: t("switches.title"), href: "/settings/ai" }, { label: t("usage.title") }]}
        actions={
          u ? (
            <>
              <div className="w-48">
                <Select size="sm" label={t("usage.month")} labelHidden value={u.period} onChange={(v) => setMonth(v === current.data?.period ? undefined : v)} options={months} />
              </div>
              <a
                href={exportUrl}
                onClick={
                  getApiMode() === "mock"
                    ? undefined
                    : (e) => {
                        // The real endpoint needs the bearer token; a plain link cannot send it.
                        e.preventDefault();
                        downloadUsageCsv(u.period).catch((err) => toast(errorText(err), { tone: "block" }));
                      }
                }
                download={`ai-usage-${u.period}.csv`} className="press inline-flex h-8 items-center gap-1.5 rounded-control border border-line bg-panel px-3 text-[13px] font-medium text-ink hover:border-ink-6 hover:text-ink touch:h-11">
                <IconDownload size={14} />
                {t("usage.export")}
              </a>
            </>
          ) : undefined
        }
      />
      <PageBody>
        {usage.isLoading ? (
          <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 wide:grid-cols-3" aria-hidden="true">
            {Array.from({ length: 9 }, (_, i) => (
              <li key={i}>
                <Skeleton className="h-[188px] rounded-card" />
              </li>
            ))}
          </ul>
        ) : usage.error ? (
          <ErrorPanel error={usage.error} onRetry={() => void usage.refetch()} />
        ) : u && usage.meters.length === 0 ? (
          <EmptyState title={t("usage.emptyTitle")}>{t("usage.emptyBody")}</EmptyState>
        ) : u ? (
          <>
            {usage.paused && (
              <div role="status" className="flex items-start gap-3 rounded-card border border-block-line bg-block-tint px-4 py-3 text-[13px] text-block-ink">
                <IconPause size={15} className="mt-0.5 shrink-0" />
                {t("usage.paused")}
              </div>
            )}
            {!usage.paused && usage.attention.length > 0 && (
              <div role="status" className="flex flex-col gap-1 rounded-card border border-warn-line bg-warn-tint px-4 py-3 text-[13px] text-warn-ink">
                {usage.attention.map((m) => (
                  <span key={m.meter} className="flex items-center gap-2">
                    <IconAlert size={14} className="shrink-0" />
                    {t("usage.attention", { meter: t(`usage.meter.${m.meter}`), pct: formatDecimal(m.pct ?? "0", 0) })}
                  </span>
                ))}
              </div>
            )}
            {!canManage && <p className="m-0 text-[12.5px] text-ink-4">{t("switches.blocker.no_permission")}</p>}
            <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 wide:grid-cols-3">
              {usage.meters.map((m) => (
                <MeterTile key={m.meter} m={m} canManage={canManage} />
              ))}
            </ul>
          </>
        ) : null}
      </PageBody>
    </div>
  );
}
