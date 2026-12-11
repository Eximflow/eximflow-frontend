"use client";

// RLS-01 Countdown — every open shipping bill with its chain, days left to the realisation due date and a risk band.
// The server sorts, filters and totals; this screen shows what it sends and opens the drawer / the prefilled request dialog.
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { DataTable, DateText, ErrorPanel, NoAccess, NotStated, type TableColumn } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button, Callout, EmptyState, PartyPicker, Skeleton, TextInput } from "@/components/ui";
import { opKey } from "@/lib/api/core/ops";
import type { ExportProceedsQuery, ExportProceedsRow, ProceedsBand, RequestDraft } from "@/lib/api/proceeds/api";
import { useExportProceeds } from "@/lib/api/proceeds/hooks";
import { PROCEEDS_BANDS, bandKey, bandTone, hasLiveRequest, nextActionKey } from "@/lib/api/proceeds/logic";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { packTerm } from "@/lib/packs";
import { ProceedsTabs, StatusPill, TableMoney, useFittedColumns, useHomePack, useMoneyAccess, useProceedsT } from "../shared";
import { CountdownDrawer, DaysText } from "./countdown-drawer";
import { NoScheme } from "./realisation-screen";
import { NewRequestDialog } from "./request-dialogs";

const BANDS: readonly ProceedsBand[] = PROCEEDS_BANDS;

/** Outstanding per currency, one line each; a dash when nothing is outstanding. */
export function OutstandingLines({ row }: { row: Pick<ExportProceedsRow, "amounts"> }) {
  const lines = row.amounts.filter((a) => a.outstanding !== "0.00" && a.outstanding !== "0");
  if (!lines.length) return <span className="text-ink-5">—</span>;
  return (
    <span className="flex flex-col items-end gap-0.5 max-md:items-start">
      {lines.map((a) => (
        <TableMoney key={a.currency} amount={a.outstanding} currency={a.currency} />
      ))}
    </span>
  );
}

export function CountdownScreen() {
  const t = useProceedsT();
  const pack = useHomePack();
  if (!pack.loading && !pack.realises) return <NoScheme screen="RLS-01" title={t("countdown.title")} />;
  return <Countdown />;
}

function Countdown() {
  const t = useProceedsT();
  useBreadcrumb(t("countdown.title"));
  const pack = useHomePack();
  const { canRead, canWrite } = useMoneyAccess();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qc = useQueryClient();
  const declaration = packTerm(pack.code, "exportDeclaration", pack.pack);
  const bands = useMemo(() => params.getAll("band").filter((b): b is ProceedsBand => (BANDS as readonly string[]).includes(b)), [params]);
  const customer = params.get("customer_id") ?? "";
  const bank = params.get("bank_code") ?? "";
  const [bankDraft, setBankDraft] = useState(bank);
  const [seenBank, setSeenBank] = useState(bank);
  if (bank !== seenBank) {
    setSeenBank(bank);
    setBankDraft(bank);
  }
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafting, setDrafting] = useState<RequestDraft["body"] | null>(null);

  const query: ExportProceedsQuery = { ...(bands.length ? { band: bands } : {}), ...(customer ? { customer_id: customer } : {}), ...(bank ? { bank_code: bank } : {}), limit: 100 };
  const list = useExportProceeds(query, { enabled: canRead });
  const first = list.first;
  const rows = list.items;

  function setFilters(next: { band?: ProceedsBand[]; customer_id?: string; bank_code?: string }) {
    const sp = new URLSearchParams(typeof window === "undefined" ? params.toString() : window.location.search);
    if (next.band) {
      sp.delete("band");
      for (const b of next.band) sp.append("band", b);
    }
    for (const k of ["customer_id", "bank_code"] as const) {
      if (next[k] === undefined) continue;
      if (next[k]) sp.set(k, next[k]);
      else sp.delete(k);
    }
    const qs = sp.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
  }
  const toggleBand = (b: ProceedsBand) => {
    const now = new URLSearchParams(window.location.search).getAll("band").filter((x): x is ProceedsBand => (BANDS as readonly string[]).includes(x));
    setFilters({ band: now.includes(b) ? now.filter((x) => x !== b) : [...now, b] });
  };
  const filtered = bands.length > 0 || !!customer || !!bank;
  const adviceTerm = pack.remittance?.short_name ?? t("countdown.bankAdvice");
  const bankLabel = pack.remittance?.bank_code_label ?? t("countdown.bankCode");

  const columns = useMemo<TableColumn<ExportProceedsRow>[]>(
    () => [
      {
        id: "bill",
        header: declaration,
        kind: "ref",
        width: 150,
        hideable: false,
        value: (r) => r.shipping_bill_number,
        cell: (r) => (
          <span className="flex flex-col leading-tight">
            <span className="mono text-[12.5px] font-medium">{r.shipping_bill_number}</span>
            {r.shipping_bill_date && <DateText value={r.shipping_bill_date} />}
          </span>
        ),
        card: "title",
      },
      { id: "customer", header: t("countdown.customer"), value: (r) => r.customer_name, cell: (r) => (r.customer_name ? r.customer_name : <NotStated />), card: "subtitle" },
      { id: "bank", header: bankLabel, width: 150, value: (r) => r.bank_code, cell: (r) => (r.bank_code ? <span className="mono text-[12px] text-ink-3">{r.bank_code}</span> : <NotStated />), card: "hidden" },
      { id: "outstanding", header: t("countdown.outstanding"), align: "end", width: 150, value: (r) => r.amounts.map((a) => `${a.currency} ${a.outstanding}`).join(", "), cell: (r) => <OutstandingLines row={r} />, card: "meta" },
      {
        id: "due",
        header: t("countdown.due"),
        width: 150,
        value: (r) => r.due_date,
        cell: (r) => (
          <span className="flex flex-col leading-tight">
            {r.due_date ? <DateText value={r.due_date} /> : <NotStated />}
            <DaysText days={r.days_left} />
          </span>
        ),
        card: "subtitle",
      },
      {
        id: "next",
        header: t("countdown.nextStep"),
        width: 200,
        value: (r) => r.missing_step,
        cell: (r) => {
          const key = nextActionKey(r.next_action);
          const missing = r.steps.find((s) => s.step === r.missing_step)?.label ?? (r.missing_step ? first?.step_labels[r.missing_step] : null);
          return (
            <span className="flex min-w-0 flex-col leading-tight">
              {missing && <span className="truncate text-[12.5px]">{t("countdown.missing", { step: missing })}</span>}
              {key && <span className="truncate text-[11.5px] text-ink-4">{t(`countdown.${key}`)}</span>}
              {!missing && !key && <NotStated />}
            </span>
          );
        },
        card: "meta",
      },
      { id: "band", header: t("countdown.risk"), kind: "status", width: 150, value: (r) => r.band, cell: (r) => <StatusPill tone={bandTone(r.band)}>{t(`countdown.${bandKey(r.band)}`)}</StatusPill>, card: "badge" },
    ],
    [t, declaration, bankLabel, first],
  );
  const fitted = useFittedColumns(columns, ["bank", "next", "customer"]);

  function onCreated(r: { id: string }) {
    void qc.invalidateQueries({ queryKey: opKey("list_export_proceeds") });
    setDrafting(null);
    router.push(`/payments/realisation/requests?id=${r.id}`);
  }

  if (!canRead) {
    return (
      <div data-screen="RLS-01" className="flex min-w-0 flex-col">
        <PageHeader title={t("countdown.title")} />
        <PageBody width="narrow">
          <NoAccess permission="finance:read" />
        </PageBody>
      </div>
    );
  }
  if (first && !first.tracked) return <NoScheme screen="RLS-01" title={t("countdown.title")} />;
  const rule = first?.caution_rule;
  const ruleSource = rule?.sources.find((s) => /^https?:\/\//.test(s));
  const totals = first?.totals ?? [];

  return (
    <div data-screen="RLS-01" className="flex min-w-0 flex-col">
      <PageHeader title={t("countdown.title")} meta={first ? <span className="max-md:hidden">{t("countdown.asOf", { date: first.as_of })}</span> : null} />
      <div className="border-b border-line-soft px-4 py-1.5 md:px-6">
        <ProceedsTabs />
      </div>
      <PageBody>
        <div className="flex flex-col gap-3">
          {first?.truncated && <Callout tone="info">{t("countdown.truncated")}</Callout>}
          {rule && rule.after_days_overdue === null && (
            <Callout tone="warn">
              {t("countdown.noCautionRule")}{" "}
              {ruleSource && (
                <a href={ruleSource} target="_blank" rel="noreferrer" className="text-action hover:underline">
                  {t("countdown.ruleSource")}
                  <span className="sr-only"> {t("countdown.newTab")}</span>
                </a>
              )}
              {!rule.verified && <span className="text-ink-4"> {ruleSource ? "· " : ""}{t("countdown.notVerified")}</span>}
            </Callout>
          )}

          <div role="group" aria-label={t("countdown.bandFilter")} className="flex flex-wrap gap-2">
            {BANDS.map((b) => {
              const total = totals.find((x) => x.band === b);
              const on = bands.includes(b);
              return (
                <button
                  key={b}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleBand(b)}
                  className={cn(
                    "flex min-h-11 min-w-0 flex-col items-start rounded-card border px-3 py-1.5 text-left text-[12.5px] leading-tight transition-colors md:min-h-0",
                    on ? "border-action bg-action-soft" : "border-line-soft hover:bg-hover",
                  )}
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    {t(`countdown.${bandKey(b)}`)}
                    <span className="tabular-nums text-ink-3">{total?.count ?? 0}</span>
                  </span>
                  <span className="mono text-[11.5px] text-ink-4">{total?.outstanding.length ? total.outstanding.map((o) => formatMoney({ amount: o.amount, currency: o.currency })).join(" · ") : "—"}</span>
                </button>
              );
            })}
          </div>

          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              setFilters({ bank_code: bankDraft.trim() });
            }}
          >
            <div className="w-64 max-md:w-full">
              <PartyPicker label={t("countdown.customer")} role="customer" allowCreate={false} value={customer} onChange={(v) => setFilters({ customer_id: v })} />
            </div>
            <div className="w-56 max-md:w-full">
              <TextInput label={bankLabel} mono value={bankDraft} onChange={setBankDraft} onBlur={() => bankDraft.trim() !== bank && setFilters({ bank_code: bankDraft.trim() })} optional />
            </div>
            {filtered && (
              <Button variant="ghost" onClick={() => setFilters({ band: [], customer_id: "", bank_code: "" })}>
                {t("countdown.clearFilters")}
              </Button>
            )}
          </form>

          {list.query.error ? (
            <ErrorPanel error={list.query.error} onRetry={() => list.query.refetch()} />
          ) : list.query.isLoading || pack.loading ? (
            <Skeleton className="h-80 w-full" />
          ) : rows.length === 0 ? (
            <EmptyState drawing="doc" title={filtered ? t("countdown.noMatchTitle") : t("countdown.emptyTitle")}>
              {filtered ? t("countdown.noMatchBody") : t("countdown.emptyBody")}
            </EmptyState>
          ) : (
            <DataTable
              label={t("countdown.title")}
              rows={rows}
              columns={fitted}
              getRowId={(r) => r.declaration_id}
              sorting="server"
              fill={false}
              onRowOpen={(r) => setOpenId(r.declaration_id)}
              rowActions={(r) => [
                { id: "open", label: t("countdown.openDetails"), onSelect: () => setOpenId(r.declaration_id) },
                ...(r.next_action === "get_bank_advice" ? [{ id: "map", label: t("countdown.mapAdvice", { advice: adviceTerm, term: declaration }), href: "/payments/realisation/irm?new=1" }] : []),
                ...(canWrite
                  ? r.request_drafts
                      .filter((d) => !hasLiveRequest(r, d.kind))
                      .map((d, i) => ({ id: `draft-${d.kind}`, label: t(`countdown.draft.${d.kind}`), separator: i === 0, onSelect: () => setDrafting(d.body) }))
                  : []),
              ]}
              hasMore={list.hasMore}
              loadingMore={list.isLoadingMore}
              onLoadMore={list.loadMore}
              persistKey="money-countdown"
            />
          )}
        </div>
      </PageBody>
      <CountdownDrawer
        declarationId={openId}
        row={rows.find((r) => r.declaration_id === openId) ?? null}
        stepLabels={first?.step_labels ?? {}}
        declarationTerm={declaration}
        adviceTerm={adviceTerm}
        canWrite={canWrite}
        onClose={() => setOpenId(null)}
        onDraft={(body) => {
          setOpenId(null);
          setDrafting(body);
        }}
      />
      <NewRequestDialog open={!!drafting} prefill={drafting} onClose={() => setDrafting(null)} onCreated={onCreated} />
    </div>
  );
}
