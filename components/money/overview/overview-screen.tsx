"use client";

// PAY-01 Payments overview — what is owed, what is late, what came in unmatched, what is still to realise and claim.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ErrorPanel } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { useShortcut } from "@/components/shell/shortcuts";
import { Button, ButtonLink, Card, EmptyState, IconArrowRight, IconPlus, IconUpload, PartyChip, Skeleton } from "@/components/ui";
import { useAiEnabled } from "@/lib/api/me";
import { useReminderList, type ReminderListItem } from "@/lib/api/invoices";
import { BUCKET_ORDER, usePaymentsSummary, type BucketTotal, type CurrencyAmount } from "@/lib/api/payments";
import { useReceiptList, type Payment } from "@/lib/api/receipts";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { Amount, CurrencyStack, MoneyTabs, StatusPill, useHomePack, useMoneyAccess, useMoneyT, useSetParams, useUrlFlag } from "../shared";
import { RealisedFxCard } from "../realised-fx/overview-card"; // #169
import { receiptTone } from "../receipts/receipt-drawer";
import { RecordReceiptDrawer } from "../receipts/record-receipt";
import { StatementDialog } from "../receipts/statement-dialog";

const BUCKET_TONE: Record<string, string> = {
  current: "bg-ink-5",
  "1_30": "bg-warn",
  "31_60": "bg-warn",
  "61_90": "bg-block/80",
  "90_plus": "bg-block",
};

export function OverviewScreen() {
  const t = useMoneyT();
  const { canWrite } = useMoneyAccess();
  const summary = usePaymentsSummary();
  const pack = useHomePack();
  const ai = useAiEnabled();
  const [creating] = useUrlFlag("new");
  const [legacyId] = useUrlFlag("id");
  const setParams = useSetParams();
  const [uploading, setUploading] = useState(false);
  const due = useReminderList({ due_within_days: 7, limit: 6 });
  const recent = useReceiptList({ limit: 6 });

  useShortcut(canWrite ? { id: "money-record-payment", keys: "n", group: "lists", label: t("receipt.record"), run: () => setParams({ new: "1" }) } : null);
  useShortcut(canWrite ? { id: "money-upload-statement", keys: "u", group: "lists", label: t("overview.uploadStatement"), run: () => setUploading(true) } : null);
  usePaletteAction(canWrite ? { id: "money-record-payment", label: t("receipt.record"), keywords: t("receipt.keywords"), icon: "plus", run: () => setParams({ new: "1" }) } : null);

  const s = summary.data;
  const visible = s?.amounts_visible ?? true;
  const nothing = s && s.money_in_motion.length === 0 && s.unallocated_payments.length === 0 && s.ageing.length === 0;

  return (
    <div data-screen="PAY-01" className="flex min-w-0 flex-col">
      <PageHeader
        title={t("overview.title")}
        meta={<span className="max-md:hidden">{t("overview.subtitle")}</span>}
        actions={
          canWrite ? (
            <div className="flex items-center gap-2">
              <Button variant="secondary" icon={<IconUpload size={15} />} onClick={() => setUploading(true)} className="max-md:hidden">
                {t("overview.uploadStatement")}
              </Button>
              <Button variant="primary" icon={<IconPlus size={15} />} onClick={() => setParams({ new: "1" })}>
                {t("overview.recordPayment")}
              </Button>
            </div>
          ) : null
        }
      />
      <div className="border-b border-line-soft px-4 py-1.5 md:px-6">
        <MoneyTabs />
      </div>
      <PageBody>
        {legacyId && (
          <p className="m-0 mb-4 text-[13px]">
            <Link className="hit-y text-action hover:underline" href={`/payments/receipts?id=${legacyId}`}>
              {t("overview.openReceipt")}
            </Link>
          </p>
        )}
        {summary.error ? (
          <ErrorPanel error={summary.error} onRetry={() => summary.refetch()} />
        ) : nothing ? (
          <EmptyState drawing="inbox" title={t("overview.emptyTitle")} action={<ButtonLink href="/payments/invoices?new=1" variant="primary">{t("overview.emptyAction")}</ButtonLink>}>
            {t("overview.empty")}
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-5">
            {/* KPI tiles */}
            <section aria-label={t("overview.kpis")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile label={t("overview.overdue")} href="/payments/invoices?qf=overdue" loading={!s} tone="block">
                {s && <CurrencyStack items={s.overdue} visible={visible} size="lg" empty={t("overview.nothingOverdue")} />}
                {s && <TileCount items={s.overdue} />}
              </Tile>
              <Tile label={t("overview.inMotion")} href="/payments/invoices?qf=open" loading={!s}>
                {s && <CurrencyStack items={s.money_in_motion} visible={visible} size="lg" />}
                {s && <TileCount items={s.money_in_motion} />}
              </Tile>
              <Tile label={t("overview.unmatched")} href="/payments/receipts?qf=unmatched" loading={!s} tone="warn">
                {s && <CurrencyStack items={s.unallocated_payments} visible={visible} size="lg" empty={t("overview.allMatched")} />}
                {s && <TileCount items={s.unallocated_payments} noun="receipts" />}
              </Tile>
              <Tile label={t("overview.incentivesDue")} href="/payments/incentives" loading={!s} hidden={!pack.loading && pack.programmes.length === 0}>
                {s && <CurrencyStack items={s.incentives_due} visible={visible} size="lg" />}
                {s && s.incentives_blocked > 0 && <span className="mt-1 text-[12px] font-medium text-warn-ink">{t("overview.incentivesBlocked", { count: s.incentives_blocked })}</span>}
              </Tile>
            </section>

            {/* --- #169 realised fx */}
            <RealisedFxCard />
            {/* --- end #169 */}

            {/* Ageing strip */}
            <Card className="p-4 md:p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="m-0 text-[15px] font-semibold">{t("overview.ageingTitle")}</h2>
                <Link href="/payments/ageing" className="hit-y inline-flex items-center gap-1 text-[13px] font-medium text-action hover:underline touch:min-h-11">
                  {t("overview.openAgeing")}
                  <IconArrowRight size={14} className="rtl:-scale-x-100" />
                </Link>
              </div>
              {!s ? <Skeleton className="h-24 w-full" /> : <AgeingStrip ageing={s.ageing} visible={visible} />}
            </Card>

            <div className="grid gap-5 lg:grid-cols-2">
              <ListCard title={t("overview.dueThisWeek")} sub={t("overview.dueThisWeekSub")} href="/payments/reminders" linkLabel={t("overview.openReminders")} loading={due.query.isLoading} empty={due.items.length === 0 ? t("overview.nothingDue") : null}>
                {due.items.slice(0, 6).map((r) => (
                  <DueRow key={r.invoice.id} r={r} />
                ))}
              </ListCard>
              <ListCard title={t("overview.recentReceipts")} href="/payments/receipts" linkLabel={t("overview.openReceipts")} loading={recent.query.isLoading} empty={recent.items.length === 0 ? t("receipt.emptyTitle") : null}>
                {recent.items.slice(0, 6).map((p) => (
                  <ReceiptRow key={p.id} p={p} />
                ))}
              </ListCard>
              <aside aria-label={t("overview.railLabel")} className="grid gap-3 sm:grid-cols-3 lg:col-span-2">
                {(pack.realises || pack.loading) && (
                  <RailItem href="/payments/realisation" title={pack.pack?.realisation?.name ?? t("overview.realisation")} loading={!s}>
                    {s && t("overview.realisationOpen", { count: s.realisation_open })}
                  </RailItem>
                )}
                {ai.enabled && (
                  <RailItem href="/approvals" title={t("overview.waitingForYou")} loading={!s} tone={s && s.reminders_waiting > 0 ? "warn" : undefined}>
                    {s && t("overview.remindersWaiting", { count: s.reminders_waiting })}
                  </RailItem>
                )}
                {pack.programmes.length > 0 && (
                  <RailItem href="/payments/incentives?qf=blocked" title={t("overview.incentivesTitle")} loading={!s} tone={s && s.incentives_blocked > 0 ? "warn" : undefined}>
                    {s && (s.incentives_blocked > 0 ? t("overview.incentivesBlocked", { count: s.incentives_blocked }) : t("overview.noBlockers"))}
                  </RailItem>
                )}
              </aside>
            </div>
          </div>
        )}
      </PageBody>
      <RecordReceiptDrawer open={!!creating} onClose={() => setParams({ new: null })} />
      <StatementDialog open={uploading} onClose={() => setUploading(false)} />
    </div>
  );
}

function Tile({ label, href, children, loading, tone, hidden }: { label: string; href: string; children?: ReactNode; loading?: boolean; tone?: "block" | "warn"; hidden?: boolean }) {
  if (hidden) return null;
  return (
    <Link
      href={href}
      className="group relative flex min-h-[132px] flex-col gap-2 overflow-hidden rounded-card text-ink border border-line-soft bg-panel p-4 shadow-raise transition-[border-color,transform] duration-200 ease-[var(--ease-out-expo)] hover:-translate-y-px hover:border-line focus-visible:outline-2 focus-visible:outline-action"
    >
      <span className="flex items-center justify-between gap-2 text-[12.5px] font-medium text-ink-4">
        <span className="min-w-0">
          {tone && <span aria-hidden="true" className={cn("me-1.5 inline-block size-1.5 rounded-full align-middle", tone === "block" ? "bg-block" : "bg-warn")} />}
          {label}
        </span>
        <IconArrowRight size={14} className="text-ink-5 opacity-0 transition-opacity group-hover:opacity-100 rtl:-scale-x-100" />
      </span>
      {loading ? (
        <>
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-4 w-20" />
        </>
      ) : (
        <span className="flex min-w-0 flex-col gap-1 text-[18px] font-semibold tracking-[-0.01em]">{children}</span>
      )}
    </Link>
  );
}

function TileCount({ items, noun }: { items: readonly CurrencyAmount[]; noun?: "receipts" }) {
  const t = useMoneyT();
  const count = items.reduce((n, i) => n + i.count, 0);
  if (!count) return null;
  return <span className="text-[12px] font-normal text-ink-4">{noun === "receipts" ? t("overview.receiptCount", { count }) : t("invoice.count", { count })}</span>;
}

function AgeingStrip({ ageing, visible }: { ageing: readonly BucketTotal[]; visible: boolean }) {
  const t = useMoneyT();
  const total = ageing.reduce((n, b) => n + b.count, 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-line/60" aria-hidden="true">
        {BUCKET_ORDER.map((b) => {
          const n = ageing.filter((x) => x.bucket === b).reduce((s, x) => s + x.count, 0);
          return n ? <span key={b} className={cn("h-full border-e-2 border-panel last:border-e-0", BUCKET_TONE[b])} style={{ width: `${(n / Math.max(total, 1)) * 100}%` }} /> : null;
        })}
      </div>
      <ol className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3 lg:grid-cols-5">
        {BUCKET_ORDER.map((b) => {
          const rows = ageing.filter((x) => x.bucket === b);
          const count = rows.reduce((s, x) => s + x.count, 0);
          return (
            <li key={b}>
              <Link
                href={`/payments/invoices?f=bucket:in:${b}`}
                className="flex h-full min-h-[88px] flex-col gap-1.5 rounded-control border border-transparent p-2.5 transition-colors hover:border-line-soft hover:bg-subtle"
              >
                <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-3">
                  <span aria-hidden="true" className={cn("size-2 rounded-full", BUCKET_TONE[b])} />
                  {t(`bucket.${b}`)}
                </span>
                {rows.length ? (
                  <CurrencyStack items={rows.map((r) => ({ amount: r.amount, currency: r.currency }))} visible={visible} size="sm" />
                ) : (
                  <span className="text-[13px] text-ink-5">—</span>
                )}
                {count > 0 && <span className="text-[11.5px] text-ink-4">{t("invoice.count", { count })}</span>}
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ListCard({ title, sub, href, linkLabel, loading, empty, children }: { title: string; sub?: string; href: string; linkLabel: string; loading?: boolean; empty?: string | null; children: ReactNode }) {
  return (
    <Card className="flex min-w-0 flex-col p-0">
      <div className="flex items-center justify-between gap-2 border-b border-line-soft px-4 py-3">
        <div className="min-w-0">
          <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
          {sub && <p className="m-0 text-[12px] text-ink-4">{sub}</p>}
        </div>
        <Link href={href} className="hit-y inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-action hover:underline touch:min-h-11">
          {linkLabel}
          <IconArrowRight size={14} className="rtl:-scale-x-100" />
        </Link>
      </div>
      {loading ? (
        <div className="flex flex-col gap-2 p-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : empty ? (
        <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{empty}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">{children}</ul>
      )}
    </Card>
  );
}

function DueRow({ r }: { r: ReminderListItem }) {
  const t = useMoneyT();
  const inv = r.invoice;
  return (
    <li>
      <Link href={`/payments/invoices/${inv.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-ink transition-colors hover:bg-subtle max-md:min-h-14">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <span className="mono text-[12.5px] font-medium text-ink-2">{inv.ref}</span>
            <span className={cn("text-[12px] font-medium", r.days_overdue > 0 ? "text-block-ink" : "text-warn-ink")}>
              {r.days_overdue > 0 ? t("reminder.daysLate", { count: r.days_overdue }) : r.days_overdue === 0 ? t("reminder.dueToday") : t("reminder.dueIn", { count: -r.days_overdue })}
            </span>
          </span>
          <span className="truncate text-[12.5px] text-ink-4">{inv.customer_name}</span>
        </span>
        <Amount amount={inv.outstanding_amount} currency={inv.currency} visible={inv.amounts_visible} className="shrink-0 font-medium" />
      </Link>
    </li>
  );
}

function ReceiptRow({ p }: { p: Payment }) {
  const t = useMoneyT();
  return (
    <li>
      <Link href={`/payments/receipts?id=${p.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-ink transition-colors hover:bg-subtle max-md:min-h-14">
        <span className="flex min-w-0 flex-col gap-0.5">
          {p.payer_name ? <PartyChip name={p.payer_name} size="sm" /> : <span className="truncate text-[13px] text-ink-2">{p.remitter_text ?? t("receipt.unknownPayer")}</span>}
          <span className="text-[12px] text-ink-4">{formatDate(p.value_date)}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <Amount amount={p.amount} currency={p.currency} className="font-medium" />
          <StatusPill tone={receiptTone(p.status)}>{t(`receipt.status.${p.status}`)}</StatusPill>
        </span>
      </Link>
    </li>
  );
}

function RailItem({ href, title, children, loading, tone }: { href: string; title: string; children?: ReactNode; loading?: boolean; tone?: "warn" }) {
  return (
    <Link href={href} className="flex items-center justify-between gap-3 rounded-card border border-line-soft bg-panel px-4 py-3 text-ink shadow-raise transition-colors hover:border-line max-md:min-h-14">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13.5px] font-semibold">{title}</span>
        {loading ? <Skeleton className="h-4 w-28" /> : <span className={cn("text-[12.5px]", tone === "warn" ? "font-medium text-warn-ink" : "text-ink-4")}>{children}</span>}
      </span>
      <IconArrowRight size={15} className="shrink-0 text-ink-4 rtl:-scale-x-100" />
    </Link>
  );
}
