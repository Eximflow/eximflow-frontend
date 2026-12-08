"use client";

// Desks (plan §6.5) — role-shaped AI workers: what each is working on, waiting for you, its accuracy and spend.
import Link from "next/link";
import { useAiEnabled } from "@/lib/api/me";
import { deskTotals, useDesks, type DeskRead } from "@/lib/api/desks";
import { formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { ErrorPanel } from "@/components/patterns";
import { AiMark } from "@/components/ai";
import { IconChevronRight } from "@/components/ui/icons";
import { AiOffState } from "../ai-off";
import { Kpi, RateText, useActor, useAiT, usd } from "../shared";
import { ModeChip, ModeControl } from "./parts";

function DeskCard({ d, canSetMode }: { d: DeskRead; canSetMode: boolean }) {
  const { t, tx } = useAiT();
  const now = useNow(60_000);
  const stats: [string, number, ("warn" | undefined)?][] = [
    [t("desks.stats.open"), d.open_cases],
    [t("desks.stats.waiting"), d.waiting_for_you, d.waiting_for_you ? "warn" : undefined],
    [t("desks.stats.scheduled"), d.scheduled],
    [t("desks.stats.done7d"), d.done_7d],
  ];
  return (
    <article className={cn("flex flex-col rounded-card border border-hairline bg-panel shadow-raise", d.mode === "off" && "bg-subtle/60")} aria-labelledby={`desk-${d.key}`} data-desk={d.key}>
      <header className="flex flex-wrap items-start gap-3 px-4 pb-3 pt-3.5">
        <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-ai-tint", d.mode === "off" && "grayscale")}>
          <AiMark size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`desk-${d.key}`} className="m-0 text-[15px] font-semibold">
            <Link href={`/ai/desks/${d.key}`} className="hit text-ink hover:text-action">
              {tx(`deskNames.${d.key}`)}
            </Link>
          </h2>
          <p className="m-0 mt-0.5 text-[12.5px] text-ink-4">{tx(`desks.purpose.${d.key}`)}</p>
        </div>
        <ModeChip mode={d.mode} />
      </header>
      <dl className="m-0 grid grid-cols-4 border-y border-hairline">
        {stats.map(([label, value, tone], i) => (
          <div key={label} className={cn("px-3 py-2.5", i > 0 && "border-s border-hairline")}>
            <dt className="text-[11px] text-ink-4">{label}</dt>
            <dd className={cn("m-0 mt-0.5 text-[17px] font-semibold tabular-nums", tone === "warn" ? "text-warn-ink" : "text-ink")}>{value}</dd>
          </div>
        ))}
      </dl>
      <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2.5 px-4 py-3 text-[12.5px] sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.2fr)_minmax(0,1fr)]">
        <div>
          <dt className="text-[11.5px] text-ink-4">{t("desks.accuracy")}</dt>
          <dd className="m-0 mt-0.5">
            <RateText rate={d.accuracy} />
          </dd>
        </div>
        <div>
          <dt className="text-[11.5px] text-ink-4">{t("desks.spend")}</dt>
          <dd className="m-0 mt-0.5 tabular-nums text-ink-2">
            {usd(d.spent_usd_month)}
            {d.cases_over_budget > 0 && <span className="ms-1.5 text-[12px] text-block-ink">{t("desks.overBudget", { count: d.cases_over_budget })}</span>}
          </dd>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <dt className="text-[11.5px] text-ink-4">{t("desks.lastTurn")}</dt>
          <dd className="m-0 mt-0.5 text-ink-2">{d.last_turn_at ? formatRelative(d.last_turn_at, now) : t("desks.never")}</dd>
        </div>
      </dl>
      <footer className="mt-auto flex flex-wrap items-center gap-3 border-t border-hairline px-4 py-2.5">
        {canSetMode && <ModeControl desk={d.key} mode={d.mode} disabled={!d.available} />}
        {(!canSetMode || !d.available) && <span className="text-[12px] text-ink-4">{d.available ? tx(`modeHints.${d.mode}`) : t("desks.notAvailable")}</span>}
        <Link href={`/ai/desks/${d.key}`} className="ms-auto inline-flex items-center gap-1 text-[13px] font-medium max-md:min-h-11 pointer-coarse:min-h-11">
          {t("desks.open")}
          <IconChevronRight size={11} className="rtl:-scale-x-100" />
        </Link>
      </footer>
    </article>
  );
}

export function DesksScreen() {
  const { t } = useAiT();
  const ai = useAiEnabled();
  const actor = useActor();
  const desks = useDesks(ai.enabled);
  const totals = deskTotals(desks.data ?? []);
  if (!ai.loading && !ai.enabled)
    return (
      <div data-screen="AI-DSK">
        <PageHeader title={t("desks.title")} />
        <AiOffState feature={t("desks.title")} reason={ai.reason} manual={t("desks.manualWay")} links={[{ href: "/shipments", label: t("desks.manualShipments") }, { href: "/tasks", label: t("desks.manualTasks") }]} />
      </div>
    );
  return (
    <div data-screen="AI-DSK">
      <PageHeader title={t("desks.title")} meta={t("desks.subtitle")} />
      <PageBody>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label={t("desks.totals.on")} value={desks.isLoading ? "–" : `${totals.on}/${desks.data?.length ?? 0}`} sub={totals.shadow ? t("desks.totals.shadow", { count: totals.shadow }) : undefined} />
          <Kpi label={t("desks.totals.open")} value={desks.isLoading ? "–" : totals.openCases} />
          <Kpi label={t("desks.totals.waiting")} value={desks.isLoading ? "–" : totals.waiting} tone={totals.waiting ? "warn" : undefined} href="/approvals" />
          <Kpi label={t("desks.totals.done7d")} value={desks.isLoading ? "–" : totals.done7d} href="/ai/activity" />
        </div>
        {desks.isLoading || (!desks.data && !desks.error) ? (
          <div className="grid gap-4 lg:grid-cols-2" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-72 rounded-card" />
            ))}
          </div>
        ) : desks.error ? (
          <ErrorPanel error={desks.error} onRetry={() => desks.refetch()} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {desks.data!.map((d) => (
              <DeskCard key={d.key} d={d} canSetMode={actor.permissions.includes("settings:manage")} />
            ))}
          </div>
        )}
        <p className="m-0 text-[12.5px] text-ink-4">{t("desks.oneWriter")}</p>
      </PageBody>
    </div>
  );
}
