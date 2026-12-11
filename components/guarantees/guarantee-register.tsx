"use client";

// GTE-01 Guarantees register: bank guarantees and standby LCs, given and received, with expiry countdowns.
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { useT } from "@/lib/i18n";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { RefChip } from "@/components/ui";
import { DataTable, DateText, ListPage, MoneyText, NotStated, StatusText, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { GUARANTEE_DIRECTIONS, GUARANTEE_STATUSES, STATUS_TONE, counterpartyOf, countdownTone, isLive, useBankGuarantees, type BankGuarantee } from "@/lib/api/guarantees";
import { DayCount, useAnyPermission } from "@/components/customs/shared";
import { NewGuaranteeDrawer } from "./new-guarantee-drawer";

const refOf = (g: BankGuarantee) => g.our_ref ?? g.bank_ref ?? g.id.slice(0, 8);

export function GuaranteeRegister() {
  const t = useT("lc");
  const router = useRouter();
  const params = useSearchParams();
  const canWrite = useAnyPermission("finance:write");
  const creating = params.get("new") === "1";
  usePaletteAction(canWrite ? { id: "guarantee-new", label: t("guarantees.register.new"), keywords: "bank guarantee standby lc bond", icon: "plus", run: () => router.push("/guarantees?new=1") } : null);

  const fields = useMemo<FilterField<BankGuarantee>[]>(
    () => [
      { id: "direction", label: t("guarantees.columns.direction"), type: "enum", options: GUARANTEE_DIRECTIONS.map((d) => ({ value: d, label: t(`guarantees.direction.${d}`) })), value: (g) => g.direction },
      { id: "status", label: t("guarantees.columns.status"), type: "enum", options: GUARANTEE_STATUSES.map((s) => ({ value: s, label: t(`guarantees.status.${s}`) })), value: (g) => g.status },
      { id: "counterparty", label: t("guarantees.columns.counterparty"), type: "text", value: (g) => counterpartyOf(g) },
    ],
    [t],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "expiring", label: t("guarantees.register.expiring"), clauses: [{ field: "expiring", op: "in", values: ["30"] }] },
    ],
    [t],
  );
  // `guarantees` is not in the contract's ViewPage enum yet, so saved views stay hidden on this page (savedViewsSupported).
  const listOptions = {
    page: "guarantees",
    fields: [...fields, { id: "expiring", label: t("guarantees.register.expiring"), type: "enum" as const, options: [{ value: "30", label: t("guarantees.register.expiring") }], value: (g: BankGuarantee) => (isLive(g.status) && g.days_to_expiry >= 0 && g.days_to_expiry <= 30 ? "30" : "") }],
    quickFilters: quick,
    defaults: { sort: [{ id: "expiry", desc: false }] },
  };
  const list = useListState<BankGuarantee>(listOptions);
  // Expiring soon is also asked of the server (still in force, expiry from today to 30 days out), like the backend's rule.
  const expiringOnly = list.quick.includes("expiring");
  const q = useBankGuarantees({ limit: 200, ...(expiringOnly ? { expiring_within_days: 30 } : {}) });
  const rows = useMemo(() => list.apply(q.items, { search: (g) => [g.our_ref, g.bank_ref, counterpartyOf(g), g.issuing_bank_name, g.notes].filter(Boolean).join(" ") }), [list, q.items]);

  const columns = useMemo<TableColumn<BankGuarantee>[]>(
    () => [
      { id: "ref", header: t("guarantees.columns.ref"), kind: "ref", value: refOf, cell: (g) => <RefChip value={refOf(g)} href={`/guarantees/${g.id}`} size="sm" />, card: "title", hideable: false },
      { id: "direction", header: t("guarantees.columns.direction"), width: 100, value: (g) => g.direction, cell: (g) => <span className="text-ink-2">{t(`guarantees.direction.${g.direction}`)}</span>, card: "subtitle" },
      { id: "instrument", header: t("guarantees.columns.instrument"), width: 130, value: (g) => g.instrument, cell: (g) => <span className="text-ink-2">{t(`guarantees.instrument.${g.instrument}`)}</span>, card: "hidden" },
      { id: "purpose", header: t("guarantees.columns.purpose"), width: 150, value: (g) => g.purpose, cell: (g) => <span className="text-ink-2">{t(`guarantees.purpose.${g.purpose}`)}</span>, card: "hidden" },
      { id: "counterparty", header: t("guarantees.columns.counterparty"), width: 230, value: (g) => counterpartyOf(g), cell: (g) => (counterpartyOf(g) ? <span className="truncate">{counterpartyOf(g)}</span> : <NotStated />), card: "meta" },
      { id: "amount", header: t("guarantees.columns.amount"), kind: "money", money: (g) => ({ amount: g.current_amount, currency: g.currency }), card: "meta" },
      {
        id: "expiry",
        header: t("guarantees.columns.expiry"),
        kind: "date",
        width: 150,
        value: (g) => g.expiry_date,
        cell: (g) => (
          <span className="flex flex-col leading-tight">
            <DateText value={g.expiry_date} />
            {isLive(g.status) && <DayCount days={g.days_to_expiry} tone={countdownTone(g)} />}
          </span>
        ),
        card: "meta",
      },
      { id: "status", header: t("guarantees.columns.status"), kind: "status", width: 130, value: (g) => g.status, cell: (g) => <StatusText tone={STATUS_TONE[g.status]}>{t(`guarantees.status.${g.status}`)}</StatusText>, card: "badge" },
    ],
    [t],
  );

  return (
    <>
      <ListPage
        list={list}
        screen="GTE-01"
        title={t("guarantees.register.title")}
        noun={t("guarantees.register.nounPlural")}
        count={rows.length}
        views={["list"]}
        archivable={false}
        primaryAction={canWrite ? { label: t("guarantees.register.new"), href: "/guarantees?new=1", shortcut: "C" } : null}
        sortOptions={[
          { id: "expiry", label: t("guarantees.columns.expiry") },
          { id: "amount", label: t("guarantees.columns.amount") },
        ]}
        searchPlaceholder={t("guarantees.register.search")}
        loading={q.query.isLoading}
        error={q.query.error}
        onRetry={() => void q.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: list.isFiltered && q.items.length ? t("guarantees.register.emptyFiltered") : t("guarantees.register.empty.title"), body: list.isFiltered && q.items.length ? undefined : t("guarantees.register.empty.body") }}
      >
        {() => (
          <DataTable
            label={t("guarantees.register.title")}
            list={list}
            rows={rows}
            columns={columns}
            getRowId={(g) => g.id}
            sorting="client"
            rowHref={(g) => `/guarantees/${g.id}`}
            renderCard={(g) => (
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-center justify-between gap-3">
                  <span className="mono min-w-0 truncate text-[14px] font-medium text-ink">{refOf(g)}</span>
                  <MoneyText value={{ amount: g.current_amount, currency: g.currency }} className="shrink-0 text-[13px]" />
                </span>
                <span className="truncate text-[13px] text-ink-2">
                  {[t(`guarantees.direction.${g.direction}`), t(`guarantees.purpose.${g.purpose}`), counterpartyOf(g)].filter(Boolean).join(" · ")}
                </span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-ink-3">
                  <StatusText tone={STATUS_TONE[g.status]}>{t(`guarantees.status.${g.status}`)}</StatusText>
                  {isLive(g.status) && <DayCount days={g.days_to_expiry} tone={countdownTone(g)} />}
                </span>
              </span>
            )}
            rowActions={(g) => [{ id: "open", label: t("guarantees.register.open"), href: `/guarantees/${g.id}` }]}
            hasMore={q.hasMore}
            loadingMore={q.isLoadingMore}
            onLoadMore={() => void q.loadMore()}
            persistKey="guarantees"
          />
        )}
      </ListPage>
      {canWrite && creating && <NewGuaranteeDrawer onClose={() => router.replace("/guarantees")} onCreated={(g) => router.push(`/guarantees/${g.id}`)} />}
    </>
  );
}
