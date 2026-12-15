"use client";

// CMP-01 Compliance calendar — renewals and obligations due: registrations, licence validity, export obligation,
// realisation and claim deadlines, scrip expiry. Kinds and labels follow the home country pack.
import Link from "next/link";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { addDays } from "@/lib/api/payments/dates";
import { ErrorPanel } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Calendar, type CalendarEvent } from "@/components/views";
import { Card, EmptyState, Segmented, Skeleton } from "@/components/ui";
import { calendarBuckets, useComplianceCalendar, type CalendarBucket, type ComplianceItem, type ComplianceKind } from "@/lib/api/incentives";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { ExportLicencesLinkCard } from "@/components/compliance/export-licences/link-card"; // ECL-01 link
import { IncentiveTabs, useProceedsT, useSetParams, useUrlFlag, useWorkspaceDay } from "../shared";

const KINDS: ComplianceKind[] = ["registration_renewal", "licence_expiry", "eo_due", "realisation_deadline", "claim_deadline", "scrip_expiry", "certificate_expiry"];
const BUCKETS: CalendarBucket[] = ["overdue", "this_week", "this_month", "later"];
const BUCKET_KEY = { overdue: "overdue", this_week: "thisWeek", this_month: "thisMonth", later: "later" } as const;

export function ComplianceScreen() {
  const t = useProceedsT();
  const { today } = useWorkspaceDay();
  const now = useNow(60_000);
  const [kindParam] = useUrlFlag("kind");
  const [viewParam] = useUrlFlag("view");
  const setParams = useSetParams();
  const kind = (KINDS as string[]).includes(kindParam ?? "") ? (kindParam as ComplianceKind) : null;
  const view = viewParam === "calendar" ? "calendar" : "agenda";
  // The agenda reads 90 days back (so overdue items show) to 180 ahead; the month view reads the displayed month.
  const [shown, setShown] = useState<{ from: string; to: string } | null>(null);
  const onRange = useCallback((r: { from: string; to: string }) => setShown((p) => (p && p.from === r.from && p.to === r.to ? p : r)), []);
  const range = view === "calendar" && shown ? shown : { from: addDays(today, -90), to: addDays(today, 180) };
  const q = useComplianceCalendar({ ...range, ...(kind ? { kind: [kind] } : {}) });
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const buckets = useMemo(() => calendarBuckets(items, today), [items, today]);
  // Chips come from the whole calendar (the same cached query when no kind is picked), so picking one keeps the others.
  const all = useComplianceCalendar(range);
  const kindsPresent = useMemo(() => KINDS.filter((k) => (all.data?.items ?? []).some((i) => i.kind === k) || k === kind), [all.data, kind]);

  const events = useMemo<CalendarEvent[]>(
    () =>
      items.map((i) => ({
        id: i.id,
        at: i.due_on,
        title: i.title,
        meta: t(`compliance.kind.${i.kind}`),
        tone: i.done ? "ok" : i.due_on < today ? "block" : i.due_on <= addDays(today, 7) ? "warn" : "info",
        href: i.href,
      })),
    [items, t, today],
  );

  return (
    <div data-screen="CMP-01" className="flex min-w-0 flex-col">
      <PageHeader title={t("compliance.title")} meta={<span className="max-md:hidden">{t("compliance.subtitle")}</span>} />
      <div className="border-b border-line-soft px-4 py-1.5 md:px-6">
        <IncentiveTabs />
      </div>
      <PageBody>
        <ExportLicencesLinkCard />
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label={t("compliance.filter")} className="flex max-w-full flex-wrap gap-1.5">
            <Chip on={!kind} onClick={() => setParams({ kind: null })}>
              {t("compliance.all")}
            </Chip>
            {kindsPresent.map((k) => (
              <Chip key={k} on={kind === k} onClick={() => setParams({ kind: kind === k ? null : k })}>
                {t(`compliance.kind.${k}`)}
              </Chip>
            ))}
          </div>
          <Segmented
            label={t("compliance.view")}
            value={view}
            onChange={(v) => setParams({ view: v === "agenda" ? null : v })}
            items={[
              { key: "agenda", label: t("compliance.agenda") },
              { key: "calendar", label: t("compliance.calendar") },
            ]}
            className="max-md:hidden"
          />
        </div>
        {/* The calendar owns its cursor. Unmounting on an empty or loading range resets the month. */}
        {view === "calendar" && (
          <div className="max-md:hidden" aria-busy={q.isLoading}>
            <Calendar label={t("compliance.title")} events={events} now={now} defaultMode="month" onRangeChange={onRange} caption={t("compliance.caption")} />
          </div>
        )}
        {q.error ? (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
        ) : q.isLoading ? (
          <Skeleton className="h-96 w-full" />
        ) : items.length === 0 ? (
          <div className={view === "calendar" ? "md:hidden" : undefined}>
            <EmptyState drawing="doc" title={t("compliance.emptyTitle")}>
              {t("compliance.empty")}
            </EmptyState>
          </div>
        ) : null}
        {!q.isLoading && !q.error && items.length > 0 && (
          <div className={cn("grid items-start gap-4 lg:grid-cols-2", view === "calendar" && "md:hidden")}>
            {BUCKETS.map((b) => (
              <Card key={b} className="flex min-w-0 flex-col p-0">
                <h2 className={cn("m-0 flex items-center justify-between border-b border-line-soft px-4 py-3 text-[14px] font-semibold", b === "overdue" && buckets[b].length > 0 && "text-block-ink")}>
                  {t(`compliance.${BUCKET_KEY[b]}`)}
                  <span className="mono rounded-full bg-canvas px-2 py-0.5 text-[12px] font-normal text-ink-3">{buckets[b].length}</span>
                </h2>
                {buckets[b].length === 0 ? (
                  <p className="m-0 px-4 py-6 text-center text-[13px] text-ink-4">{t("compliance.nothing")}</p>
                ) : (
                  <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                    {buckets[b].map((i) => (
                      <Item key={i.id} item={i} today={today} />
                    ))}
                  </ul>
                )}
              </Card>
            ))}
          </div>
        )}
      </PageBody>
    </div>
  );
}

function Item({ item: i, today }: { item: ComplianceItem; today: string }) {
  const t = useProceedsT();
  const days = Math.round((Date.parse(i.due_on) - Date.parse(today)) / 86_400_000);
  return (
    <li>
      <Link href={i.href} className="flex items-center justify-between gap-3 px-4 py-3 text-ink transition-colors hover:bg-subtle max-md:min-h-14">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[13.5px] font-medium">{i.title}</span>
          <span className="flex items-center gap-1.5 text-[12px] text-ink-4">
            {t(`compliance.kind.${i.kind}`)}
            <span className="mono rounded bg-canvas px-1.5 py-px text-[10.5px] uppercase text-ink-3">{i.pack_code}</span>
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <span className="text-[13px] tabular-nums">{formatDate(i.due_on, { day: "numeric", month: "short", year: "numeric" })}</span>
          <span className={cn("text-[11.5px] font-medium", days < 0 ? "text-block-ink" : days <= 7 ? "text-warn-ink" : "text-ink-4")}>
            {days < 0 ? t("compliance.daysAgo", { count: -days }) : days === 0 ? t("compliance.today") : t("compliance.inDays", { count: days })}
          </span>
        </span>
      </Link>
    </li>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn("h-8 rounded-full border px-3 text-[12.5px] font-medium transition-colors touch:h-11", on ? "border-ink bg-ink text-on-ink" : "border-line bg-panel text-ink-3 hover:border-ink-6 hover:text-ink")}
    >
      {children}
    </button>
  );
}
