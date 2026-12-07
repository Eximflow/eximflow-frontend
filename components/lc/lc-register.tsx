"use client";

// LC-01 Letters of credit (register): every LC with what is left to draw and how much time is left.
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { useT } from "@/lib/i18n";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { usePermission } from "@/lib/permissions";
import { Board, type BoardColumn } from "@/components/views";
import { RefChip, Tooltip } from "@/components/ui";
import { IconAlert, IconDownload } from "@/components/ui/icons";
import { DataTable, DateText, ListPage, MoneyText, NotStated, StatusText, useListState, type FilterField, type GroupDef, type QuickFilter, type TableColumn } from "@/components/patterns";
import { LC_STATUSES, lcRow, totalsByCurrency, useLettersOfCredit, type LCRow, type LCStatus } from "@/lib/api/lc";
import { cn } from "@/lib/cn";
import { DayCount, UsageBar, useToday } from "@/components/customs/shared";
import { downloadCsv } from "@/components/customs/csv";
import { LC_TONE } from "./labels";
import { NewLcDialog } from "./new-lc-dialog";

type Filter = "active" | "expiring" | "under_review" | "ended";
const FILTERS: Filter[] = ["active", "expiring", "under_review", "ended"];
const REVIEW: LCStatus[] = ["draft_received", "received", "under_review", "amendment_requested"];
const BOARD: { key: string; statuses: LCStatus[] }[] = [
  { key: "review", statuses: REVIEW },
  { key: "accepted", statuses: ["accepted"] },
  { key: "utilized", statuses: ["utilized"] },
  { key: "ended", statuses: ["expired", "closed", "cancelled"] },
];

function phaseOf(r: LCRow): Filter[] {
  const out: Filter[] = [];
  if (!r.ended) out.push("active");
  if (r.attention.includes("expiring")) out.push("expiring");
  if (REVIEW.includes(r.status)) out.push("under_review");
  if (r.ended) out.push("ended");
  return out;
}

export function LcRegister() {
  const t = useT("lc");
  const router = useRouter();
  const params = useSearchParams();
  const today = useToday();
  const canWrite = usePermission("trade:write");
  const creating = params.get("new") === "1";
  usePaletteAction(canWrite ? { id: "lc-new", label: t("register.new"), keywords: "mt700 lc letter of credit", icon: "plus", run: () => router.push("/letters-of-credit?new=1") } : null);

  const fields = useMemo<FilterField<LCRow>[]>(
    () => [
      { id: "phase", label: t("register.columns.phase"), type: "enum", options: FILTERS.map((f) => ({ value: f, label: t(`register.filters.${f}`) })), value: (r) => phaseOf(r) },
      { id: "status", label: t("register.columns.status"), type: "enum", options: LC_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })), value: (r) => r.status },
      { id: "applicant", label: t("register.columns.applicant"), type: "text", value: (r) => r.applicant },
      { id: "bank", label: t("register.columns.issuingBank"), type: "text", value: (r) => r.issuingBank },
      { id: "currency", label: t("register.columns.currency"), type: "text", value: (r) => r.amount.currency },
      { id: "expiry", label: t("register.columns.expiry"), type: "date", value: (r) => r.expiry.on, group: t("register.groups.dates") },
      { id: "latest", label: t("register.columns.latestShipment"), type: "date", value: (r) => r.latestShipment?.on ?? null, group: t("register.groups.dates") },
      { id: "number", label: t("register.columns.number"), type: "text", value: (r) => r.number },
      { id: "balance", label: t("register.columns.balance"), type: "number", value: (r) => r.balance?.amount ?? null },
    ],
    [t],
  );
  const quick = useMemo<QuickFilter[]>(() => FILTERS.map((f) => ({ id: f, label: t(`register.filters.${f}`), clauses: [{ field: "phase", op: "in", values: [f] }] })), [t]);
  const groups = useMemo<GroupDef<LCRow>[]>(
    () => [
      { id: "status", label: t("register.columns.status"), value: (r) => r.status, labelOf: (k) => t(`status.${k as LCStatus}`), order: [...LC_STATUSES] },
      { id: "currency", label: t("register.columns.currency"), value: (r) => r.amount.currency },
      { id: "applicant", label: t("register.columns.applicant"), value: (r) => r.applicant ?? "" },
    ],
    [t],
  );
  const list = useListState<LCRow>({ page: "letters-of-credit", fields, quickFilters: quick, defaults: { quick: ["active"], sort: [{ id: "expiry", desc: false }] } });
  const lcs = useLettersOfCredit({ limit: 200 });
  const all = useMemo(() => lcs.items.map((lc) => lcRow(lc, today)), [lcs.items, today]);
  const rows = useMemo(() => list.apply(all, { search: (r) => [r.number, r.applicant, r.issuingBank, ...r.links.map((l) => l.ref)].filter(Boolean).join(" ") }), [list, all]);
  const totals = useMemo(() => totalsByCurrency(rows.filter((r) => !r.ended)), [rows]);
  const expiring = all.filter((r) => r.attention.includes("expiring")).length;
  const review = all.filter((r) => REVIEW.includes(r.status)).length;

  const columns = useMemo<TableColumn<LCRow>[]>(
    () => [
      {
        id: "number",
        header: t("register.columns.number"),
        kind: "ref",
        width: 188,
        value: (r) => r.number,
        cell: (r) => (
          <span className="flex min-w-0 items-center gap-1.5">
            <RefChip value={r.number ?? t("shared.notStated")} href={`/letters-of-credit/${r.id}`} size="sm" />
            {r.attention.length > 0 && (
              <Tooltip content={r.attention.map((a) => t(`register.attention.${a}`)).join(" · ")}>
                <span role="img" className={cn(r.attention.includes("expiring") || r.attention.includes("shipment_date_passed") ? "text-block-ink" : "text-warn-ink")} aria-label={r.attention.map((a) => t(`register.attention.${a}`)).join(", ")}>
                  <IconAlert size={13} />
                </span>
              </Tooltip>
            )}
          </span>
        ),
        card: "title",
        hideable: false,
      },
      { id: "applicant", header: t("register.columns.applicant"), kind: "party", width: 196, value: (r) => r.applicant, cell: (r) => (r.applicant ? <span className="truncate">{r.applicant}</span> : <NotStated />), card: "subtitle" },
      { id: "status", header: t("register.columns.status"), kind: "status", width: 176, value: (r) => r.status, cell: (r) => <StatusText tone={LC_TONE[r.status]}>{t(`status.${r.status}`)}</StatusText>, card: "badge" },
      {
        id: "latest",
        header: t("register.columns.latestShipment"),
        kind: "date",
        width: 140,
        value: (r) => r.latestShipment?.on ?? null,
        cell: (r) =>
          r.latestShipment ? (
            <span className="flex flex-col leading-tight">
              <DateText value={r.latestShipment.on} />
              {!r.ended && <DayCount days={r.latestShipment.days} tone={r.latestShipment.tone} />}
            </span>
          ) : (
            <NotStated />
          ),
        card: "hidden",
      },
      {
        id: "expiry",
        header: t("register.columns.expiry"),
        kind: "date",
        width: 128,
        value: (r) => r.expiry.on,
        cell: (r) => (
          <span className="flex flex-col leading-tight">
            <DateText value={r.expiry.on} />
            {!r.ended && <DayCount days={r.expiry.days} tone={r.expiry.tone} />}
          </span>
        ),
        card: "meta",
      },
      { id: "balance", header: t("register.columns.balance"), kind: "money", money: (r) => (r.ended ? null : r.balance), cell: (r) => <MoneyText value={r.balance} muted={r.ended} />, sum: true, card: "meta" },
      {
        id: "utilised",
        header: t("register.columns.utilised"),
        // Amount, currency and percentage on one line: "1,48,20,000 JPY  100%".
        width: 212,
        value: (r) => r.utilised?.amount ?? null,
        cell: (r) =>
          r.utilised ? (
            <span className="flex w-full flex-col gap-1">
              <span className="flex items-baseline justify-between gap-2">
                <MoneyText value={r.utilised} className="text-[12.5px]" />
                <span className="mono shrink-0 text-[11.5px] text-ink-4">{r.utilisedPct}%</span>
              </span>
              <UsageBar kind="progress" pct={Number(r.utilisedPct ?? 0)} label={t("utilisation.utilised", { pct: r.utilisedPct ?? "0" })} />
            </span>
          ) : (
            <NotStated />
          ),
        card: "hidden",
      },
      { id: "amount", header: t("register.columns.amount"), kind: "money", money: (r) => r.amount, sum: true, card: "meta" },
      { id: "issuingBank", header: t("register.columns.issuingBank"), width: 220, value: (r) => r.issuingBank, cell: (r) => (r.issuingBank ? <span className="truncate text-ink-2">{r.issuingBank}</span> : <NotStated />), card: "hidden" },
      { id: "links", header: t("register.columns.links"), width: 160, value: (r) => r.links.map((l) => l.ref).join(" "), cell: (r) => (r.links.length ? <span className="mono truncate text-[12px] text-ink-3">{r.links.map((l) => l.ref).filter(Boolean).join(", ")}</span> : <NotStated />), card: "hidden", hidden: true },
    ],
    [t],
  );

  const board = useMemo<BoardColumn<LCRow>[]>(
    () => BOARD.map((b) => ({ key: b.key, label: t(`register.board.${b.key as "review" | "accepted" | "utilized" | "ended"}`), items: rows.filter((r) => b.statuses.includes(r.status)), meta: String(rows.filter((r) => b.statuses.includes(r.status)).length) })),
    [rows, t],
  );

  const exportCsv = () =>
    downloadCsv(
      `letters-of-credit-${today}.csv`,
      [t("register.columns.number"), t("register.columns.applicant"), t("register.columns.issuingBank"), t("register.columns.currency"), t("register.columns.amount"), t("register.columns.utilised"), t("register.columns.balance"), t("register.columns.latestShipment"), t("register.columns.expiry"), t("register.columns.status")],
      rows.map((r) => [r.number, r.applicant, r.issuingBank, r.amount.currency, r.amount.amount, r.utilised?.amount, r.balance?.amount, r.latestShipment?.on, r.expiry.on, t(`status.${r.status}`)]),
    );

  return (
    <>
      <ListPage
        list={list}
        screen="LC-01"
        title={t("register.title")}
        noun={t("register.nounPlural")}
        count={rows.length}
        meta={
          all.length ? (
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              <span>{t("register.meta", { expiring, review })}</span>
              {totals.map((m) => (
                <span key={m.currency} className="inline-flex items-center gap-1.5">
                  <span className="text-ink-4">{t("register.balanceIn", { currency: m.currency })}</span>
                  <MoneyText value={{ amount: m.balance, currency: m.currency }} className="text-[12.5px]" />
                </span>
              ))}
            </span>
          ) : null
        }
        views={["list", "board"]}
        archivable={false}
        primaryAction={canWrite ? { label: t("register.new"), href: "/letters-of-credit?new=1", shortcut: "C" } : null}
        moreActions={[{ id: "csv", label: t("register.exportCsv"), icon: <IconDownload size={14} />, onSelect: exportCsv }]}
        groupOptions={groups.map((g) => ({ id: g.id, label: g.label }))}
        sortOptions={[
          { id: "expiry", label: t("register.columns.expiry") },
          { id: "latest", label: t("register.columns.latestShipment") },
          { id: "balance", label: t("register.columns.balance") },
          { id: "number", label: t("register.columns.number") },
        ]}
        searchPlaceholder={t("register.search")}
        loading={lcs.query.isLoading}
        error={lcs.query.error}
        onRetry={() => void lcs.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: list.isFiltered && all.length ? t("register.emptyFiltered") : t("register.empty.title"), body: list.isFiltered && all.length ? undefined : t("register.empty.body") }}
      >
        {(view) =>
          view === "board" ? (
            <Board
              label={t("register.title")}
              columns={board}
              getId={(r) => r.id}
              getLabel={(r) => `${r.number} · ${r.applicant ?? ""}`}
              href={(r) => `/letters-of-credit/${r.id}`}
              lockedReason={t("register.boardLocked")}
              renderCard={(r) => (
                <>
                  <span className="flex items-center justify-between gap-2">
                    <span className="mono truncate text-[12px] font-medium text-ink-2">{r.number}</span>
                    <StatusText tone={LC_TONE[r.status]}>{t(`status.${r.status}`)}</StatusText>
                  </span>
                  <span className="truncate text-[13px] font-medium leading-tight">{r.applicant}</span>
                  <span className="flex items-center justify-between gap-2 text-[12px] text-ink-4">
                    <MoneyText value={r.balance ?? r.amount} className="text-[12px]" />
                    {!r.ended && <DayCount days={r.expiry.days} tone={r.expiry.tone} />}
                  </span>
                </>
              )}
            />
          ) : (
            <DataTable
              label={t("register.title")}
              list={list}
              rows={rows}
              columns={columns}
              getRowId={(r) => r.id}
              groups={groups}
              sorting="client"
              rowHref={(r) => `/letters-of-credit/${r.id}`}
              renderCard={(r) => (
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-center justify-between gap-3">
                    <span className="mono min-w-0 truncate text-[14px] font-medium text-ink">{r.number}</span>
                    <MoneyText value={r.balance ?? r.amount} className="shrink-0 text-[13px]" />
                  </span>
                  <span className="truncate text-[13px] text-ink-2">{r.applicant}</span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-ink-3">
                    <StatusText tone={LC_TONE[r.status]}>{t(`status.${r.status}`)}</StatusText>
                    <span className="inline-flex items-center gap-1">
                      {t("register.columns.expiry")} <DateText value={r.expiry.on} />
                    </span>
                    {!r.ended && <DayCount days={r.expiry.days} tone={r.expiry.tone} />}
                  </span>
                </span>
              )}
              rowActions={(r) => [
                { id: "open", label: t("register.open"), href: `/letters-of-credit/${r.id}` },
                { id: "scrutiny", label: t("tabs.scrutiny"), href: `/letters-of-credit/${r.id}?tab=scrutiny` },
                { id: "presentations", label: t("tabs.presentations"), href: `/letters-of-credit/${r.id}?tab=presentations` },
              ]}
              hasMore={lcs.hasMore}
              loadingMore={lcs.isLoadingMore}
              onLoadMore={() => void lcs.loadMore()}
              persistKey="letters-of-credit"
            />
          )
        }
      </ListPage>
      {canWrite && (
        <NewLcDialog
          open={creating}
          onClose={() => router.replace("/letters-of-credit")}
          onCreated={(lc) => router.push(`/letters-of-credit/${lc.id}`)}
        />
      )}
    </>
  );
}
