"use client";

// LC-01 Letters of credit (register): every LC with what is left to draw and how much time is left.
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { useT } from "@/lib/i18n";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { usePermission } from "@/lib/permissions";
import { Board, type BoardColumn } from "@/components/views";
import { RefChip, Segmented, Tooltip } from "@/components/ui";
import { IconAlert, IconDownload } from "@/components/ui/icons";
import { DataTable, DateText, ListPage, MoneyText, NotStated, StatusText, useListState, type FilterField, type GroupDef, type QuickFilter, type TableColumn } from "@/components/patterns";
import { LC_APPLICANT_STATUSES, LC_STATUSES, lcRow, totalsByCurrency, useLettersOfCredit, type LCRole, type LCRow, type LCStatus } from "@/lib/api/lc";
import { cn } from "@/lib/cn";
import { DayCount, UsageBar, useToday } from "@/components/customs/shared";
import { downloadCsv } from "@/components/customs/csv";
import { LC_TONE } from "./labels";
import { formatDecimal } from "@/lib/format";
import { NewLcDialog } from "./new-lc-dialog";
import { ApplyImportLcDialog } from "./apply-import-lc-dialog";

type Filter = "active" | "expiring" | "under_review" | "application" | "ended";
const FILTERS: Filter[] = ["active", "expiring", "under_review", "ended"];
/** Import LCs: the application phase replaces review. */
const IMPORT_FILTERS: Filter[] = ["active", "expiring", "application", "ended"];
const REVIEW: LCStatus[] = ["draft_received", "received", "under_review", "amendment_requested"];
const APPLICATION: LCStatus[] = ["application_draft", "applied"];
const BOARD: { key: string; statuses: LCStatus[] }[] = [
  { key: "review", statuses: REVIEW },
  { key: "accepted", statuses: ["accepted"] },
  { key: "utilized", statuses: ["utilized"] },
  { key: "ended", statuses: ["expired", "closed", "cancelled"] },
];
const IMPORT_BOARD: { key: string; statuses: LCStatus[] }[] = [
  { key: "application", statuses: APPLICATION },
  { key: "issued", statuses: ["issued"] },
  { key: "amendment_requested", statuses: ["amendment_requested"] },
  { key: "utilized", statuses: ["utilized"] },
  { key: "ended", statuses: ["expired", "closed", "cancelled"] },
];
const IMPORT_STATUSES: LCStatus[] = [...LC_APPLICANT_STATUSES, "amendment_requested", "utilized", "expired", "closed", "cancelled"];

function phaseOf(r: LCRow): Filter[] {
  const out: Filter[] = [];
  if (!r.ended) out.push("active");
  if (r.attention.includes("expiring")) out.push("expiring");
  if (REVIEW.includes(r.status)) out.push("under_review");
  if (APPLICATION.includes(r.status)) out.push("application");
  if (r.ended) out.push("ended");
  return out;
}

/** LC-01: the Export LCs (we receive) / Import LCs (we open) switch; each side is its own list with its own filters. */
export function LcRegister() {
  const t = useT("lc");
  const router = useRouter();
  const params = useSearchParams();
  const role: LCRole = params.get("role") === "import" ? "applicant" : "beneficiary";
  const switcher = (
    <Segmented
      label={t("register.roles.label")}
      value={role === "applicant" ? "import" : "export"}
      onChange={(k) => router.replace(k === "import" ? "/letters-of-credit?role=import" : "/letters-of-credit")}
      items={[
        { key: "export", label: t("register.roles.export") },
        { key: "import", label: t("register.roles.import") },
      ]}
    />
  );
  return <RegisterBody key={role} role={role} switcher={switcher} />;
}

function RegisterBody({ role, switcher }: { role: LCRole; switcher: React.ReactNode }) {
  const t = useT("lc");
  const router = useRouter();
  const params = useSearchParams();
  const today = useToday();
  const canWrite = usePermission("trade:write");
  const imp = role === "applicant";
  // Export LCs are trade work; the import side is a finance matter and starts from a purchase order, not here.
  const creating = !imp && params.get("new") === "1";
  const applying = imp && params.get("apply") === "1";
  const canApply = usePermission("finance:write");
  usePaletteAction(canWrite && !imp ? { id: "lc-new", label: t("register.new"), keywords: "mt700 lc letter of credit", icon: "plus", run: () => router.push("/letters-of-credit?new=1") } : null);
  const filters = imp ? IMPORT_FILTERS : FILTERS;
  const statuses = imp ? IMPORT_STATUSES : LC_STATUSES;
  const partyLabel = imp ? t("register.columns.beneficiary") : t("register.columns.applicant");
  const partyOf = useCallback((r: LCRow) => (imp ? r.beneficiary : r.applicant), [imp]);
  const numberOf = useCallback((r: LCRow) => r.number ?? (imp ? r.purchaseOrderRef : null), [imp]);

  const fields = useMemo<FilterField<LCRow>[]>(
    () => [
      { id: "phase", label: t("register.columns.phase"), type: "enum", options: filters.map((f) => ({ value: f, label: t(`register.filters.${f}`) })), value: (r) => phaseOf(r) },
      { id: "status", label: t("register.columns.status"), type: "enum", options: statuses.map((s) => ({ value: s, label: t(`status.${s}`) })), value: (r) => r.status },
      { id: "applicant", label: partyLabel, type: "text", value: (r) => partyOf(r) },
      { id: "bank", label: t("register.columns.issuingBank"), type: "text", value: (r) => r.issuingBank },
      { id: "currency", label: t("register.columns.currency"), type: "text", value: (r) => r.amount.currency },
      { id: "expiry", label: t("register.columns.expiry"), type: "date", value: (r) => r.expiry.on, group: t("register.groups.dates") },
      { id: "latest", label: t("register.columns.latestShipment"), type: "date", value: (r) => r.latestShipment?.on ?? null, group: t("register.groups.dates") },
      { id: "number", label: t("register.columns.number"), type: "text", value: (r) => numberOf(r) },
      { id: "balance", label: t("register.columns.balance"), type: "number", value: (r) => r.balance?.amount ?? null },
    ],
    [t, filters, statuses, partyLabel, partyOf, numberOf],
  );
  const quick = useMemo<QuickFilter[]>(() => filters.map((f) => ({ id: f, label: t(`register.filters.${f}`), clauses: [{ field: "phase", op: "in", values: [f] }] })), [t, filters]);
  const groups = useMemo<GroupDef<LCRow>[]>(
    () => [
      { id: "status", label: t("register.columns.status"), value: (r) => r.status, labelOf: (k) => t(`status.${k as LCStatus}`), order: [...statuses] },
      { id: "currency", label: t("register.columns.currency"), value: (r) => r.amount.currency },
      { id: "applicant", label: partyLabel, value: (r) => partyOf(r) ?? "" },
    ],
    [t, statuses, partyLabel, partyOf],
  );
  const list = useListState<LCRow>({ page: imp ? "letters-of-credit-import" : "letters-of-credit", fields, quickFilters: quick, defaults: { quick: ["active"], sort: [{ id: "expiry", desc: false }] } });
  const lcs = useLettersOfCredit({ limit: 200, role });
  const all = useMemo(() => lcs.items.map((lc) => lcRow(lc, today)), [lcs.items, today]);
  const rows = useMemo(() => list.apply(all, { search: (r) => [numberOf(r), partyOf(r), r.purchaseOrderRef, r.issuingBank, ...r.links.map((l) => l.ref)].filter(Boolean).join(" ") }), [list, all, numberOf, partyOf]);
  const totals = useMemo(() => totalsByCurrency(rows.filter((r) => !r.ended)), [rows]);
  const expiring = all.filter((r) => r.attention.includes("expiring")).length;
  const review = all.filter((r) => (imp ? APPLICATION : REVIEW).includes(r.status)).length;

  const columns = useMemo<TableColumn<LCRow>[]>(
    () => [
      {
        id: "number",
        header: t("register.columns.number"),
        kind: "ref",
        width: 188,
        value: (r) => numberOf(r),
        cell: (r) => (
          <span className="flex min-w-0 items-center gap-1.5">
            <RefChip value={numberOf(r) ?? t("shared.notStated")} href={`/letters-of-credit/${r.id}`} size="sm" />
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
      { id: "applicant", header: partyLabel, kind: "party", width: 196, value: (r) => partyOf(r), cell: (r) => (partyOf(r) ? <span className="truncate">{partyOf(r)}</span> : <NotStated />), card: "subtitle" },
      ...(imp ? [{ id: "po", header: t("register.columns.purchaseOrder"), width: 130, value: (r: LCRow) => r.purchaseOrderRef, cell: (r: LCRow) => (r.purchaseOrderRef ? <span className="mono text-[12px] text-ink-3">{r.purchaseOrderRef}</span> : <NotStated />), card: "hidden" as const }] : []),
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
                <span className="mono shrink-0 text-[11.5px] text-ink-4">{formatDecimal(r.utilisedPct ?? "0", 2)}%</span>
              </span>
              <UsageBar kind="progress" pct={Number(r.utilisedPct ?? 0)} label={t("utilisation.utilised", { pct: formatDecimal(r.utilisedPct ?? "0", 2) })} />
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
    [t, imp, partyLabel, partyOf, numberOf],
  );

  const board = useMemo<BoardColumn<LCRow>[]>(
    () => (imp ? IMPORT_BOARD : BOARD).map((b) => ({ key: b.key, label: t(`register.board.${b.key as "review" | "accepted" | "utilized" | "ended" | "application" | "issued" | "amendment_requested"}`), items: rows.filter((r) => b.statuses.includes(r.status)), meta: String(rows.filter((r) => b.statuses.includes(r.status)).length) })),
    [rows, t, imp],
  );

  const exportCsv = () =>
    downloadCsv(
      `letters-of-credit-${today}.csv`,
      [t("register.columns.number"), partyLabel, t("register.columns.issuingBank"), t("register.columns.currency"), t("register.columns.amount"), t("register.columns.utilised"), t("register.columns.balance"), t("register.columns.latestShipment"), t("register.columns.expiry"), t("register.columns.status")],
      rows.map((r) => [numberOf(r), partyOf(r), r.issuingBank, r.amount.currency, r.amount.amount, r.utilised?.amount, r.balance?.amount, r.latestShipment?.on, r.expiry.on, t(`status.${r.status}`)]),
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
              <span>{imp ? t("register.metaImport", { expiring, review }) : t("register.meta", { expiring, review })}</span>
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
        primaryAction={imp ? (canApply ? { label: t("apply.action"), href: "/letters-of-credit?role=import&apply=1", shortcut: "C" } : null) : canWrite ? { label: t("register.new"), href: "/letters-of-credit?new=1", shortcut: "C" } : null}
        toolbarExtra={switcher}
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
        empty={{
          title: list.isFiltered && all.length ? t("register.emptyFiltered") : imp ? t("register.emptyImport.title") : t("register.empty.title"),
          body: list.isFiltered && all.length ? undefined : imp ? t("register.emptyImport.body") : t("register.empty.body"),
          primary: imp && !(list.isFiltered && all.length) && canApply ? { label: t("apply.action"), href: "/letters-of-credit?role=import&apply=1" } : undefined,
        }}
      >
        {(view) =>
          view === "board" ? (
            <Board
              label={t("register.title")}
              columns={board}
              getId={(r) => r.id}
              getLabel={(r) => `${numberOf(r) ?? ""} · ${partyOf(r) ?? ""}`}
              href={(r) => `/letters-of-credit/${r.id}`}
              lockedReason={t("register.boardLocked")}
              renderCard={(r) => (
                <>
                  <span className="flex items-center justify-between gap-2">
                    <span className="mono truncate text-[12px] font-medium text-ink-2">{numberOf(r)}</span>
                    <StatusText tone={LC_TONE[r.status]}>{t(`status.${r.status}`)}</StatusText>
                  </span>
                  <span className="truncate text-[13px] font-medium leading-tight">{partyOf(r)}</span>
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
                    <span className="mono min-w-0 truncate text-[14px] font-medium text-ink">{numberOf(r)}</span>
                    <MoneyText value={r.balance ?? r.amount} className="shrink-0 text-[13px]" />
                  </span>
                  <span className="truncate text-[13px] text-ink-2">{partyOf(r)}</span>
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
                ...(imp ? [] : [{ id: "scrutiny", label: t("tabs.scrutiny"), href: `/letters-of-credit/${r.id}?tab=scrutiny` }]),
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
      {canApply && imp && <ApplyImportLcDialog open={applying} onClose={() => router.replace("/letters-of-credit?role=import")} />}
      {canWrite && !imp && (
        <NewLcDialog
          open={creating}
          onClose={() => router.replace("/letters-of-credit")}
          onCreated={(lc) => router.push(`/letters-of-credit/${lc.id}`)}
        />
      )}
    </>
  );
}
