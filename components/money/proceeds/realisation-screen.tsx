"use client";

// RLS-01 Realisation — per export declaration and invoice: the deadline from the pack's rules, the steps done, the next step.
import Link from "next/link";
import { useMemo, useState } from "react";
import { DataTable, DateText, ListPage, NotStated, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button, Callout, DateInput, EmptyState, IconCopy, IconDownload, RefChip, Skeleton, TextInput, useToast } from "@/components/ui";
import { realisationProgress, useRealisations, useRecordRealisationStage, type Realisation } from "@/lib/api/proceeds";
import { packTerm } from "@/lib/packs";
import { cn } from "@/lib/cn";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate } from "@/lib/format";
import { Drawer, Dialog, ProceedsTabs, TableMoney, StagePips, StatusPill, inValues, useHomePack, useMoneyAccess, useProceedsT, useUrlFlag, useWorkspaceDay, useFittedColumns } from "../shared";
import { useAllowedRequestKinds } from "./request-dialogs";

const tone = (s: Realisation["status"]) => (s === "complete" ? "ok" : s === "cancelled" ? "neutral" : "info");

/** Empty state for a home pack that doesn't track realisation (not an error). */
export function NoScheme({ screen, title }: { screen: string; title: string }) {
  const t = useProceedsT();
  return (
    <div data-screen={screen} className="flex min-w-0 flex-col">
      <PageHeader title={title} />
      <PageBody width="narrow">
        <EmptyState drawing="doc" title={t("realisation.noSchemeTitle")}>
          {t("realisation.noScheme")}
        </EmptyState>
      </PageBody>
    </div>
  );
}

export function RealisationScreen() {
  const t = useProceedsT();
  const pack = useHomePack();
  if (!pack.loading && !pack.realises) return <NoScheme screen="RLS-01" title={t("realisation.title")} />;
  return <Register />;
}

function Register() {
  const t = useProceedsT();
  const pack = useHomePack();
  const { canWrite } = useMoneyAccess();
  const { today } = useWorkspaceDay();
  const { kinds: requestKinds } = useAllowedRequestKinds();
  const [linkedId] = useUrlFlag("id");
  const [invoiceId] = useUrlFlag("invoice");
  const [recording, setRecording] = useState<Realisation | null>(null);
  const [filing, setFiling] = useState<Realisation | null>(null);
  const declaration = packTerm(pack.code, "exportDeclaration", pack.pack);
  const all = useRealisations({ limit: 1 });
  const stageOptions = useMemo(() => (all.items[0]?.stages ?? []).map((s) => ({ value: s.code, label: s.name })), [all.items]);

  const fields = useMemo<FilterField<Realisation>[]>(
    () => [
      { id: "status", label: t("realisation.statusLabel"), type: "enum", options: (["open", "complete", "cancelled"] as const).map((s) => ({ value: s, label: t(`realisation.status.${s}`) })), value: (r) => r.status },
      { id: "stage", label: t("realisation.stage"), type: "enum", options: stageOptions, value: (r) => r.current_stage },
      { id: "deadline", label: t("realisation.deadline"), type: "date", value: (r) => r.deadline },
      { id: "realised_on", label: t("realisation.realisedOn"), type: "date", value: (r) => r.realised_on },
    ],
    [t, stageOptions],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "open", label: t("realisation.quick.open"), clauses: [{ field: "status", op: "in", values: ["open"] }] },
      { id: "due", label: t("realisation.quick.dueSoon"), clauses: [{ field: "status", op: "in", values: ["open"] }, { field: "deadline", op: "next_days", values: ["30"] }] },
      { id: "passed", label: t("realisation.quick.passed"), clauses: [{ field: "status", op: "in", values: ["open"] }, { field: "deadline", op: "before", values: [today] }] },
      { id: "complete", label: t("realisation.quick.complete"), clauses: [{ field: "status", op: "in", values: ["complete"] }] },
    ],
    [t, today],
  );
  const list = useListState<Realisation>({ page: "realisations", fields, quickFilters: quick, defaults: { sort: [{ id: "deadline", desc: false }] } });
  const status = inValues(list.clauses, "status") as Realisation["status"][] | undefined;
  const q = useRealisations({ realisation_id: linkedId ?? undefined, status, stage: inValues(list.clauses, "stage")?.[0], invoice_id: invoiceId ?? undefined, limit: 100 });
  const rows = useMemo(() => list.apply(linkedId ? q.items.filter((r) => r.id === linkedId) : q.items, { search: (r) => [r.declaration_ref, r.invoice_ref, r.current_stage_label].join(" ") }), [list, q.items, linkedId]);

  const columns = useMemo<TableColumn<Realisation>[]>(
    () => [
      {
        id: "declaration",
        header: declaration,
        kind: "ref",
        width: 160,
        hideable: false,
        value: (r) => r.declaration_ref,
        cell: (r) =>
          r.declaration_ref ? (
            <span className="flex flex-col leading-tight">
              <span className="mono text-[12.5px] font-medium">{r.declaration_ref}</span>
              {r.declaration_date && <span className="text-[11.5px] text-ink-4">{formatDate(r.declaration_date)}</span>}
            </span>
          ) : (
            <NotStated />
          ),
        card: "title",
      },
      { id: "invoice", header: t("realisation.invoice"), kind: "ref", width: 150, value: (r) => r.invoice_ref, cell: (r) => <RefChip value={r.invoice_ref ?? ""} href={`/payments/invoices/${r.invoice_id}`} />, card: "subtitle" },
      { id: "amount", width: 150, header: t("realisation.amount"), kind: "money", money: (r) => (r.amount ? { amount: r.amount, currency: r.currency } : null), cell: (r) => <TableMoney amount={r.amount} currency={r.currency} visible={r.amounts_visible} />, sum: true, card: "meta" },
      { id: "realised_on", hidden: true, header: t("realisation.realisedOn"), kind: "date", value: (r) => r.realised_on, cell: (r) => <DateText value={r.realised_on} />, card: "hidden" },
      {
        id: "stage",
        header: t("realisation.progress"),
        width: 250,
        value: (r) => r.stages.filter((s) => s.done).length,
        cell: (r) => (
          <span className="flex min-w-0 flex-col gap-1">
            <StagePips stages={r.stages} />
            <span title={r.status === "open" ? (r.stages.find((s) => !s.done)?.name ?? "") : r.current_stage_label} className={cn("block truncate text-[12px]", r.status === "cancelled" ? "text-ink-4 line-through" : "text-ink-3")}>{r.status === "open" ? t("realisation.next", { stage: r.stages.find((s) => !s.done)?.name ?? "" }) : r.current_stage_label}</span>
          </span>
        ),
        card: "subtitle",
      },
      {
        id: "deadline",
        header: t("realisation.deadline"),
        kind: "date",
        value: (r) => r.deadline,
        cell: (r) => {
          const p = realisationProgress(r, today);
          return r.deadline ? (
            <span className="flex flex-col leading-tight">
              <DateText value={r.deadline} />
              {r.status === "open" && p.daysLeft !== null && (
                <span className={cn("text-[11.5px] font-medium", p.tone === "block" ? "text-block-ink" : p.tone === "warn" ? "text-warn-ink" : "text-ink-4")}>
                  {p.daysLeft < 0 ? t("realisation.daysPast", { count: -p.daysLeft }) : t("realisation.daysLeft", { count: p.daysLeft })}
                </span>
              )}
            </span>
          ) : (
            <NotStated />
          );
        },
        card: "subtitle",
      },
      { id: "status", header: t("realisation.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => <StatusPill tone={tone(r.status)}>{t(`realisation.status.${r.status}`)}</StatusPill>, card: "badge" },
    ],
    [t, today, declaration],
  );
  const fitted = useFittedColumns(columns, ["status", "invoice"]);

  return (
    <>
      <ListPage
        list={list}
        screen="RLS-01"
        title={pack.pack?.realisation?.name ?? t("realisation.title")}
        noun={t("realisation.noun")}
        meta={<><ProceedsTabs />{linkedId && <Link className="hit-y text-action underline" href="/payments/realisation">{t("realisation.showAll")}</Link>}</>}
        count={rows.length}
        archivable={false}
        primaryAction={canWrite ? { label: t("request.new"), href: "/payments/realisation/requests?new=1" } : null}
        sortOptions={[
          { id: "deadline", label: t("realisation.deadline") },
          { id: "amount", label: t("realisation.amount") },
        ]}
        loading={q.query.isLoading || pack.loading}
        error={q.query.error}
        onRetry={() => q.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("realisation.emptyTitle"), body: t("realisation.emptyBody") }}
      >
        <div className="flex flex-col gap-3">
          {invoiceId && (
            <Callout tone="info" action={<Link href="/payments/realisation" className="text-[13px] font-medium text-ink underline underline-offset-2 hover:text-action">{t("realisation.showAll")}</Link>}>
              {t("realisation.forOneInvoice")}
            </Callout>
          )}
          <DataTable
            label={t("realisation.title")}
            list={list}
            rows={rows}
            columns={fitted}
            getRowId={(r) => r.id}
            sorting="client"
            onRowOpen={(r) => (r.filing_draft ? setFiling(r) : canWrite && r.status === "open" ? setRecording(r) : undefined)}
            rowActions={(r) => {
              const next = r.status === "open" ? r.stages.find((s) => !s.done) : null;
              return [
                ...(canWrite && next && next.recorded_by !== "payment" ? [{ id: "record", label: t("realisation.recordStep", { stage: next.name }), onSelect: () => setRecording(r) }] : []),
                ...(r.filing_draft ? [{ id: "filing", label: t("realisation.filingDraft", { name: r.filing_name ?? "" }), onSelect: () => setFiling(r) }] : []),
                { id: "invoice", label: t("realisation.openInvoice"), href: `/payments/invoices/${r.invoice_id}` },
                ...(canWrite && r.status === "open" && !!r.deadline && r.deadline < today
                  ? requestKinds.length
                    ? requestKinds.map((k, i) => ({ id: `ask-${k}`, label: t("request.askBank", { kind: t(`request.kind.${k}`) }), separator: i === 0, href: `/payments/realisation/requests?new=1&realisation=${r.id}&kind=${k}` }))
                    : [{ id: "ask-none", label: t("request.noRules"), disabled: true, separator: true }]
                  : []),
              ];
            }}
            hasMore={q.hasMore}
            loadingMore={q.isLoadingMore}
            onLoadMore={q.loadMore}
            persistKey="money-realisations"
          />
        </div>
      </ListPage>
      {recording && <RecordStageDialog realisation={recording} onClose={() => setRecording(null)} onFiling={(r) => (r.filing_draft ? setFiling(r) : undefined)} />}
      <FilingDrawer realisation={filing} onClose={() => setFiling(null)} />
    </>
  );
}

export function RecordStageDialog({ realisation: r, onClose, onFiling }: { realisation: Realisation; onClose: () => void; onFiling?: (r: Realisation) => void }) {
  const t = useProceedsT();
  const errorText = useErrorText();
  const toast = useToast();
  const { today } = useWorkspaceDay();
  const pack = useHomePack();
  const record = useRecordRealisationStage();
  const next = r.stages.find((s) => !s.done) ?? null;
  const [reference, setReference] = useState("");
  const [occurred, setOccurred] = useState<string | null>(today);
  const [declRef, setDeclRef] = useState(r.declaration_ref ?? "");
  const [declDate, setDeclDate] = useState<string | null>(r.declaration_date);
  const [error, setError] = useState<string | null>(null);
  const declaration = packTerm(pack.code, "exportDeclaration", pack.pack);
  if (!next) return null;
  const needsDecl = !r.declaration_ref;

  async function submit() {
    if (!next) return;
    setError(null);
    try {
      const saved = await record.mutateAsync({
        id: r.id,
        version: r.version,
        body: { stage: next.code, reference: reference.trim() || null, occurred_on: occurred, ...(needsDecl && declRef ? { declaration_ref: declRef.trim(), declaration_date: declDate } : {}) },
      });
      toast(t("realisation.stageRecorded", { stage: next.name }), { tone: "ok" });
      onClose();
      onFiling?.(saved);
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t("realisation.recordStep", { stage: next.name })}
      description={t("realisation.recordFor", { invoice: r.invoice_ref ?? "" })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={record.isPending}>
            {t("realisation.recordConfirm")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <TextInput label={next.reference_label ?? t("realisation.reference")} mono value={reference} onChange={setReference} optional />
        <DateInput label={t("realisation.occurredOn")} value={occurred} onChange={setOccurred} max={today} />
        {needsDecl && (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput label={t("realisation.declarationRef", { term: declaration })} mono value={declRef} onChange={setDeclRef} optional />
            <DateInput label={t("realisation.declarationDate", { term: declaration })} value={declDate} onChange={setDeclDate} />
          </div>
        )}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

const FILING_KEYS = [
  "shipping_bill_number",
  "shipping_bill_date",
  "invoice_number",
  "invoice_date",
  "invoice_currency",
  "invoice_value",
  "realised_currency",
  "realised_value",
  "realisation_date",
  "bank_reference",
  "fira_number",
  "buyer_name",
  "buyer_country",
] as const;

function FilingDrawer({ realisation: r, onClose }: { realisation: Realisation | null; onClose: () => void }) {
  const t = useProceedsT();
  const toast = useToast();
  const draft = (r?.filing_draft ?? null) as Record<string, string | null> | null;
  const label = (k: string) => ((FILING_KEYS as readonly string[]).includes(k) ? t(`filing.${k as (typeof FILING_KEYS)[number]}`) : k.replace(/_/g, " "));
  const entries = draft ? Object.entries(draft) : [];
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => toast(t("filing.copied"), { tone: "ok" }));
  };
  const csv = () => {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const body = `${entries.map(([k]) => esc(label(k))).join(",")}\n${entries.map(([, v]) => esc(v ?? "")).join(",")}\n`;
    const url = URL.createObjectURL(new Blob([body], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(r?.filing_name ?? "filing").replace(/\W+/g, "-").toLowerCase()}-${r?.invoice_ref ?? r?.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Drawer
      open={!!r}
      onClose={onClose}
      size="sm"
      title={r ? t("realisation.filingDraft", { name: r.filing_name ?? "" }) : ""}
      description={r ? t("realisation.filingNote", { name: r.filing_name ?? "" }) : undefined}
      footer={
        r && draft ? (
          <div className="flex w-full flex-wrap justify-end gap-2 max-md:flex-col">
            <Button variant="secondary" icon={<IconCopy size={14} />} onClick={() => copy(entries.map(([k, v]) => `${label(k)}\t${v ?? ""}`).join("\n"))}>
              {t("filing.copyAll")}
            </Button>
            <Button variant="primary" icon={<IconDownload size={14} />} onClick={csv}>
              {t("filing.download")}
            </Button>
          </div>
        ) : undefined
      }
    >
      {!draft ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <dl className="m-0 flex flex-col divide-y divide-line-soft rounded-card border border-line-soft">
          {entries.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <dt className="text-[12.5px] text-ink-4">{label(k)}</dt>
              <dd className="m-0 flex min-w-0 items-center gap-1.5">
                {v ? <span className="mono truncate text-[13px]">{v}</span> : <NotStated />}
                {v && (
                  <button type="button" aria-label={t("filing.copyField", { field: label(k) })} onClick={() => copy(v)} className="flex size-7 shrink-0 items-center justify-center rounded-control text-ink-4 hover:bg-hover hover:text-ink touch:size-11">
                    <IconCopy size={13} />
                  </button>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Drawer>
  );
}
