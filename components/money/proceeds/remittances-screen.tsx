"use client";

// RLS-02 Inward remittances — bank-reported remittances with amounts and mapping status. RLS-03 maps them.
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useMemo, useState } from "react";
import { DataTable, DateText, ErrorPanel, ListPage, NotStated, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { Button, Callout, Combobox, ConfirmDialog, CountryPicker, DateInput, Flag, IconButton, IconClose, IconPlus, KeyValueList, MoneyInput, RefChip, Segmented, Select, Skeleton, TextInput, Textarea, useToast } from "@/components/ui";
import { useInvoiceList } from "@/lib/api/invoices";
import { useCustomers } from "@/lib/api/payments";
import * as D from "@/lib/api/payments/decimal";
import {
  remittancePlanProblem,
  remittanceProblem,
  remittanceSchemeFor,
  useAllocateRemittance,
  useCreateRemittance,
  useRemittance,
  useRemittances,
  useUndoRemittanceAllocation,
  type Remittance,
  type RemittanceAllocation,
  type RemittanceDetail,
  type RemittanceStatus,
} from "@/lib/api/proceeds";
import { useReceipt } from "@/lib/api/receipts";
import { packTerm } from "@/lib/packs";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate } from "@/lib/format";
import { moneyLabel, Drawer, Dialog, Amount, Meter, ProceedsTabs, StatusPill, inValues, useHomePack, useMoneyAccess, useMoneyT, useProceedsT, useSetParams, useUrlFlag, useWorkspaceDay, useFittedColumns } from "../shared";
import { NoScheme } from "./realisation-screen";

const STATUSES: RemittanceStatus[] = ["unallocated", "partially_allocated", "allocated"];
const tone = (s: RemittanceStatus) => (s === "allocated" ? "ok" : s === "partially_allocated" ? "warn" : "info");

export function RemittancesScreen() {
  const t = useProceedsT();
  const pack = useHomePack();
  if (!pack.loading && !pack.remittance) return <NoScheme screen="RLS-02" title={t("remittance.title")} />;
  return <Remittances />;
}

function Remittances() {
  const t = useProceedsT();
  useBreadcrumb(t("remittance.title"));
  const pack = useHomePack();
  const { canWrite } = useMoneyAccess();
  const customers = useCustomers();
  const [openId, setOpenId] = useUrlFlag("id");
  const [creating] = useUrlFlag("new");
  const [paymentId] = useUrlFlag("payment");
  const setParams = useSetParams();
  const short = pack.remittance?.short_name ?? t("remittance.short");
  const refLabel = pack.remittance?.reference_label ?? t("remittance.reference");

  const fields = useMemo<FilterField<Remittance>[]>(
    () => [
      { id: "status", label: t("remittance.statusLabel"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: t(`remittance.status.${s}`) })), value: (r) => r.status },
      { id: "customer", label: t("remittance.customer"), type: "ref", param: "customer_id", options: (customers.data ?? []).map((c) => ({ value: c.id, label: c.name })), value: (r) => r.customer_id },
      { id: "remittance_date", label: t("remittance.date"), type: "date", value: (r) => r.remittance_date },
      { id: "purpose", label: t("remittance.purpose"), type: "text", value: (r) => r.purpose_code },
    ],
    [t, customers.data],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "unmapped", label: t("remittance.quick.unmapped"), clauses: [{ field: "status", op: "in", values: ["unallocated", "partially_allocated"] }] },
      { id: "mapped", label: t("remittance.status.allocated"), clauses: [{ field: "status", op: "in", values: ["allocated"] }] },
    ],
    [t],
  );
  const list = useListState<Remittance>({ page: "remittances", fields, quickFilters: quick, defaults: { sort: [{ id: "remittance_date", desc: true }] } });
  const q = useRemittances({ status: inValues(list.clauses, "status") as RemittanceStatus[] | undefined, customer_id: inValues(list.clauses, "customer")?.[0], payment_id: paymentId ?? undefined, q: list.q.trim() || undefined, limit: 100 });
  const rows = useMemo(() => list.apply(q.items, { search: (r) => [r.reference, r.remitter_name, r.purpose_code].join(" ") }), [list, q.items]);

  const columns = useMemo<TableColumn<Remittance>[]>(
    () => [
      { id: "reference", header: refLabel, kind: "ref", width: 170, hideable: false, value: (r) => r.reference, cell: (r) => <span className="mono text-[12.5px] font-medium">{r.reference}</span>, card: "title" },
      { id: "remittance_date", header: t("remittance.date"), kind: "date", value: (r) => r.remittance_date, cell: (r) => <DateText value={r.remittance_date} />, card: "subtitle" },
      {
        id: "remitter",
        header: t("remittance.remitter"),
        width: 200,
        value: (r) => r.remitter_name,
        cell: (r) => (
          <span className="flex min-w-0 items-center gap-1.5">
            {r.remitter_country && <Flag country={r.remitter_country} size={14} />}
            <span className="truncate">{r.remitter_name ?? <NotStated />}</span>
          </span>
        ),
        card: "subtitle",
      },
      { id: "amount", width: 150, header: t("remittance.amount"), kind: "money", money: (r) => ({ amount: r.amount, currency: r.currency }), sum: true, card: "meta" },
      { id: "purpose", width: 100, header: t("remittance.purpose"), value: (r) => r.purpose_code, cell: (r) => (r.purpose_code ? <span className="mono text-[12.5px]" title={r.purpose_label ?? undefined}>{r.purpose_code}</span> : <NotStated />), card: "hidden" },
      { id: "mapped", hidden: true, header: t("remittance.mapped"), kind: "money", money: (r) => ({ amount: r.allocated_amount, currency: r.currency }), card: "hidden" },
      { id: "available", width: 150, header: t("remittance.available"), kind: "money", money: (r) => ({ amount: r.available_amount, currency: r.currency }), sum: true, card: "hidden" },
      { id: "status", width: 140, header: t("remittance.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => <StatusPill tone={tone(r.status)}>{t(`remittance.status.${r.status}`)}</StatusPill>, card: "badge" },
      { id: "eligible", header: t("remittance.eligible"), value: (r) => (r.certificate_eligible ? 1 : 0), cell: (r) => <span className={r.certificate_eligible ? "text-ok-ink" : "text-ink-4"}>{r.certificate_eligible ? t("common.yes") : t("common.no")}</span>, hidden: true, card: "hidden" },
    ],
    [t, refLabel],
  );
  const fitted = useFittedColumns(columns, ["eligible", "purpose", "remittance_date"]);

  return (
    <>
      <ListPage
        list={list}
        screen="RLS-02"
        title={t("remittance.title")}
        noun={t("remittance.noun")}
        meta={<ProceedsTabs />}
        count={rows.length}
        archivable={false}
        primaryAction={canWrite ? { label: t("remittance.record", { short }), onClick: () => setParams({ new: "1" }), shortcut: "C" } : null}
        sortOptions={[
          { id: "remittance_date", label: t("remittance.date") },
          { id: "amount", label: t("remittance.amount") },
        ]}
        loading={q.query.isLoading || pack.loading}
        error={q.query.error}
        onRetry={() => q.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("remittance.emptyTitle", { short }), body: t("remittance.emptyBody"), primary: canWrite ? { label: t("remittance.record", { short }), onClick: () => setParams({ new: "1" }) } : null }}
      >
        <DataTable label={t("remittance.title")} list={list} rows={rows} columns={fitted} getRowId={(r) => r.id} sorting="client" onRowOpen={(r) => setOpenId(r.id)} hasMore={q.hasMore} loadingMore={q.isLoadingMore} onLoadMore={q.loadMore} persistKey="money-remittances" />
      </ListPage>
      <RemittanceDrawer id={openId} onClose={() => setOpenId(null)} canWrite={canWrite} />
      <RecordRemittanceDialog open={!!creating} paymentId={paymentId} onClose={() => setParams({ new: null })} onCreated={(r) => setParams({ new: null, id: r.id })} />
    </>
  );
}

function RecordRemittanceDialog({ open, onClose, onCreated, paymentId }: { open: boolean; onClose: () => void; onCreated: (r: RemittanceDetail) => void; paymentId?: string | null }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const errorText = useErrorText();
  const { today } = useWorkspaceDay();
  const pack = useHomePack();
  const scheme = remittanceSchemeFor(pack.code);
  const customers = useCustomers();
  const payment = useReceipt(open ? paymentId : null);
  const create = useCreateRemittance();
  const blank = { reference: "", amount: "", currency: "USD", remittance_date: today as string | null, bank_code: "", branch_code: "", purpose_code: pack.remittance?.purpose_codes.find((p) => p.certificate_eligible)?.code ?? "", remitter_name: "", remitter_country: "", customer_id: "", notes: "" };
  const [f, setF] = useState(blank);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  const [prefilled, setPrefilled] = useState<string | null>(null);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setF(blank);
      setTouched(false);
      setError(null);
      setPrefilled(null);
    }
  }
  if (open && payment.data && prefilled !== payment.data.id) {
    setPrefilled(payment.data.id);
    const p = payment.data;
    setF((x) => ({ ...x, amount: p.amount, currency: p.currency, remittance_date: p.value_date, remitter_name: p.payer_name ?? p.remitter_text ?? "", customer_id: p.payer_party_id ?? "" }));
  }
  const body = {
    reference: f.reference.trim().toUpperCase(),
    amount: f.amount,
    currency: f.currency,
    remittance_date: f.remittance_date ?? "",
    bank_code: f.bank_code.trim().toUpperCase() || null,
    branch_code: f.branch_code.trim().toUpperCase() || null,
    purpose_code: f.purpose_code || null,
    remitter_name: f.remitter_name.trim() || null,
    remitter_country: f.remitter_country || null,
    customer_id: f.customer_id || null,
    payment_id: paymentId ?? null,
    notes: f.notes.trim() || null,
  };
  const p = remittanceProblem(body, scheme, payment.data?.currency);
  const err = (field: string) => (touched && p?.field === field ? tm(`rules.${p.key}`, p.params ?? {}) : undefined);
  const R = pack.remittance;

  async function submit() {
    setTouched(true);
    if (p) return;
    setError(null);
    try {
      onCreated(await create.mutateAsync(body));
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("remittance.record", { short: R?.short_name ?? "" })}
      description={paymentId ? t("remittance.forPayment") : t("remittance.recordDescription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={create.isPending}>
            {t("remittance.recordConfirm")}
          </Button>
        </>
      }
    >
      <form noValidate className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <TextInput className="sm:col-span-2" label={scheme?.reference_label ?? R?.reference_label ?? t("remittance.reference")} required mono value={f.reference} onChange={(v) => setF({ ...f, reference: v })} error={err("reference")} />
        <MoneyInput label={t("remittance.amount")} required value={{ amount: f.amount, currency: f.currency }} onChange={(m) => setF({ ...f, amount: m.amount, currency: m.currency })} error={err("amount") ?? err("payment_id")} />
        <DateInput label={t("remittance.date")} required value={f.remittance_date} onChange={(v) => setF({ ...f, remittance_date: v })} max={today} error={err("remittance_date")} />
        <TextInput label={scheme?.bank_code_label ?? R?.bank_code_label ?? t("remittance.bankCode")} optional mono value={f.bank_code} onChange={(v) => setF({ ...f, bank_code: v })} error={err("bank_code")} />
        <TextInput label={scheme?.branch_code_label ?? R?.branch_code_label ?? t("remittance.branchCode")} optional mono value={f.branch_code} onChange={(v) => setF({ ...f, branch_code: v })} error={err("branch_code")} />
        <Combobox
          className="sm:col-span-2"
          label={t("remittance.purpose")}
          value={f.purpose_code}
          onChange={(v) => setF({ ...f, purpose_code: v })}
          options={(scheme?.purpose_codes ?? R?.purpose_codes ?? []).map((c) => ({ value: c.code, label: c.code, description: c.name }))}
          clearable
          error={err("purpose_code")}
          hint={f.purpose_code && (scheme?.purpose_codes ?? R?.purpose_codes ?? []).find((c) => c.code === f.purpose_code)?.certificate_eligible === false ? t("remittance.notEligibleHint") : undefined}
        />
        <TextInput label={t("remittance.remitter")} optional value={f.remitter_name} onChange={(v) => setF({ ...f, remitter_name: v })} />
        <CountryPicker label={t("remittance.remitterCountry")} optional value={f.remitter_country} onChange={(v) => setF({ ...f, remitter_country: v })} />
        <Select className="sm:col-span-2" label={t("remittance.customer")} optional value={f.customer_id} onChange={(v) => setF({ ...f, customer_id: v })} options={(customers.data ?? []).map((c) => ({ value: c.id, label: c.name }))} placeholder={t("remittance.chooseCustomer")} />
        {touched && p && !p.field && <Callout tone="block" className="sm:col-span-2">{tm(`rules.${p.key}`, p.params ?? {})}</Callout>}
        {error && <Callout tone="block" className="sm:col-span-2">{error}</Callout>}
      </form>
    </Dialog>
  );
}

function RemittanceDrawer({ id, onClose, canWrite }: { id: string | null; onClose: () => void; canWrite: boolean }) {
  const t = useProceedsT();
  const pack = useHomePack();
  const q = useRemittance(id);
  const r = q.data;
  const [mapping, setMapping] = useState(false);
  const [undoing, setUndoing] = useState<RemittanceAllocation | null>(null);
  const declaration = packTerm(pack.code, "exportDeclaration", pack.pack);
  const pct = r && D.isPositive(r.amount) ? Number(D.share(r.allocated_amount, r.amount, 1)) : 0;
  return (
    <>
      <Drawer
        open={!!id}
        onClose={onClose}
        modal={!mapping && !undoing}
        size="md"
        title={r ? r.reference : t("remittance.one")}
        description={r ? `${r.reference_label} · ${r.remitter_name ?? ""}` : undefined}
        footer={
          r && canWrite && D.isPositive(r.available_amount) ? (
            <div className="flex w-full justify-end max-md:flex-col">
              <Button variant="primary" onClick={() => setMapping(true)}>
                {t("remittance.map")}
              </Button>
            </div>
          ) : undefined
        }
      >
        {q.isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : q.error ? (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
        ) : r ? (
          <div className="flex flex-col gap-5">
            <div className="rounded-card border border-line-soft bg-subtle/60 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[12px] font-medium text-ink-4">{t("remittance.available")}</div>
                  <Amount amount={r.available_amount} currency={r.currency} size="xl" />
                </div>
                <StatusPill tone={tone(r.status)}>{t(`remittance.status.${r.status}`)}</StatusPill>
              </div>
              <Meter className="mt-3" pct={pct} tone={pct >= 100 ? "ok" : "info"} label={t("remittance.mapped")} />
              <div className="mt-2 flex justify-between text-[12.5px] text-ink-4">
                <span>
                  {t("remittance.mapped")} <Amount amount={r.allocated_amount} currency={r.currency} className="text-[12.5px]" />
                </span>
                <span>
                  {t("remittance.of")} <Amount amount={r.amount} currency={r.currency} className="text-[12.5px]" />
                </span>
              </div>
            </div>
            <KeyValueList
              items={[
                { key: "date", label: t("remittance.date"), value: <DateText value={r.remittance_date} /> },
                { key: "purpose", label: t("remittance.purpose"), value: r.purpose_code ? `${r.purpose_code}${r.purpose_label ? ` · ${r.purpose_label}` : ""}` : <NotStated />, wide: true },
                { key: "bank", label: remittanceSchemeFor(pack.code)?.bank_code_label ?? pack.remittance?.bank_code_label ?? t("remittance.bankCode"), value: r.bank_code ?? <NotStated />, mono: true },
                { key: "branch", label: remittanceSchemeFor(pack.code)?.branch_code_label ?? pack.remittance?.branch_code_label ?? t("remittance.branchCode"), value: r.branch_code ?? <NotStated />, mono: true },
                { key: "eligible", label: t("remittance.eligible"), value: r.certificate_eligible ? t("common.yes") : t("common.no") },
                ...(r.payment_id ? [{ key: "payment", label: t("remittance.payment"), value: <RefChip value={t("remittance.openPayment")} href={`/payments/receipts?id=${r.payment_id}`} /> }] : []),
              ]}
            />
            <section aria-labelledby="irm-maps">
              <h3 id="irm-maps" className="eyebrow m-0 mb-2">
                {t("remittance.mappings")}
              </h3>
              {r.allocations.length === 0 && r.reversed_allocations.length === 0 ? (
                <p className="m-0 text-[13px] text-ink-4">{t("remittance.noMappings")}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
                  {r.allocations.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[13px]">
                      <span className="flex flex-col gap-0.5">
                        {a.invoice_id ? <RefChip value={a.invoice_ref ?? ""} href={`/payments/invoices/${a.invoice_id}`} /> : <span className="mono font-medium">{a.declaration_ref}</span>}
                        <span className="text-[12px] text-ink-4">
                          {a.declaration_ref ? `${declaration} ${a.declaration_ref}${a.declaration_date ? ` · ${formatDate(a.declaration_date)}` : ""}` : formatDate(a.created_at)}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Amount amount={a.amount} currency={a.currency} className="font-medium" />
                        {canWrite && (
                          <Button size="sm" variant="ghost" onClick={() => setUndoing(a)}>
                            {t("remittance.unmap")}
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                  {r.reversed_allocations.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[13px] text-ink-4">
                      <span className="flex flex-col gap-0.5">
                        <span className="mono line-through">{a.invoice_ref ?? a.declaration_ref}</span>
                        <span className="text-[12px]">{t("remittance.undone", { reason: a.reversal_reason ?? "" })}</span>
                      </span>
                      <span className="line-through">
                        <Amount amount={a.amount} currency={a.currency} className="text-ink-4" />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </Drawer>
      {r && mapping && <MapDialog remittance={r} onClose={() => setMapping(false)} />}
      {r && undoing && <UndoMapping remittance={r} allocation={undoing} onClose={() => setUndoing(null)} />}
    </>
  );
}

interface Line {
  key: string;
  target: "invoice" | "declaration";
  invoice_id: string;
  declaration_ref: string;
  declaration_date: string | null;
  port_code: string;
  amount: string;
}
let seq = 0;
const newLine = (amount = ""): Line => ({ key: `m${++seq}`, target: "invoice", invoice_id: "", declaration_ref: "", declaration_date: null, port_code: "", amount });

/** RLS-03 Map an inward remittance to invoices and/or export declarations. */
function MapDialog({ remittance: r, onClose }: { remittance: RemittanceDetail; onClose: () => void }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const pack = useHomePack();
  const errorText = useErrorText();
  const toast = useToast();
  const allocate = useAllocateRemittance();
  const invoices = useInvoiceList({ customer_id: r.customer_id ?? undefined, status: ["open", "partially_paid", "paid", "credited"], limit: 100 });
  const [lines, setLines] = useState<Line[]>([newLine(r.available_amount)]);
  const [error, setError] = useState<string | null>(null);
  const declaration = packTerm(pack.code, "exportDeclaration", pack.pack);
  const sameCurrency = invoices.items.filter((i) => i.currency === r.currency);
  const byId = new Map(
    sameCurrency.map((i) => [i.id, { id: i.id, ref: i.ref, status: i.status, currency: i.currency, value: i.adjusted_total ?? i.total_amount ?? "0", mapped: "0" }]),
  );
  const body = lines
    .filter((l) => l.amount)
    .map((l) => (l.target === "invoice" ? { invoice_id: l.invoice_id || null, amount: l.amount } : { declaration_ref: l.declaration_ref.trim() || null, declaration_date: l.declaration_date, port_code: l.port_code.trim().toUpperCase() || null, amount: l.amount }));
  const p = remittancePlanProblem(r, body, byId);
  const left = D.roundMoney(D.sub(r.available_amount, D.sum(lines.map((l) => (D.isDecimal(l.amount) ? l.amount : "0")))), r.currency);
  const set = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function submit() {
    if (p) return;
    setError(null);
    try {
      await allocate.mutateAsync({ id: r.id, version: r.version, body: { lines: body } });
      toast(t("remittance.mappedToast"), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("remittance.mapTitle", { ref: r.reference })}
      description={t("remittance.mapDescription", { declaration })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={allocate.isPending} disabled={!!p}>
            {t("remittance.mapConfirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {lines.map((l, i) => (
          <div key={l.key} className="rounded-card border border-line-soft p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <Segmented
                size="sm"
                label={t("remittance.target", { n: i + 1 })}
                value={l.target}
                onChange={(v) => set(l.key, { target: v })}
                items={[
                  { key: "invoice", label: t("remittance.toInvoice") },
                  { key: "declaration", label: declaration },
                ]}
              />
              <IconButton label={t("remittance.removeLine")} icon={<IconClose size={14} />} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))} disabled={lines.length === 1} />
            </div>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)]">
              {l.target === "invoice" ? (
                <Select
                  label={t("remittance.invoice")}
                  value={l.invoice_id}
                  onChange={(v) => set(l.key, { invoice_id: v })}
                  options={sameCurrency.map((inv) => ({ value: inv.id, label: inv.ref ?? "", hint: moneyLabel(inv.adjusted_total ?? inv.total_amount, inv.currency), description: inv.customer_name ?? undefined }))}
                  placeholder={invoices.query.isLoading ? t("common.loading") : t("remittance.chooseInvoice", { currency: r.currency })}
                />
              ) : (
                <div className="grid gap-2 sm:grid-cols-3">
                  <TextInput label={t("remittance.declarationRef", { term: declaration })} mono value={l.declaration_ref} onChange={(v) => set(l.key, { declaration_ref: v })} />
                  <DateInput label={t("remittance.declarationDate")} value={l.declaration_date} onChange={(v) => set(l.key, { declaration_date: v })} />
                  <TextInput label={t("remittance.port")} optional mono value={l.port_code} onChange={(v) => set(l.key, { port_code: v })} />
                </div>
              )}
              <MoneyInput label={t("remittance.amount")} currencyLocked value={{ amount: l.amount, currency: r.currency }} onChange={(m) => set(l.key, { amount: m.amount })} />
            </div>
          </div>
        ))}
        <Button variant="dashed" icon={<IconPlus size={14} />} onClick={() => setLines((ls) => [...ls, newLine(D.isPositive(left) ? left : "")])}>
          {t("remittance.addLine")}
        </Button>
        <div className="sticky bottom-0 flex items-center justify-between rounded-card border border-line-soft bg-panel/95 px-3 py-2.5 text-[13px] backdrop-blur">
          <span className="text-ink-3">{t("remittance.leftToMap")}</span>
          <Amount amount={left} currency={r.currency} className={D.isNegative(left) ? "font-semibold text-block-ink" : "font-semibold"} />
        </div>
        {p && lines.some((l) => l.amount) && <Callout tone="block">{tm(`rules.${p.key}`, p.params ?? {})}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </Dialog>
  );
}

function UndoMapping({ remittance, allocation, onClose }: { remittance: RemittanceDetail; allocation: RemittanceAllocation; onClose: () => void }) {
  const t = useProceedsT();
  const errorText = useErrorText();
  const undo = useUndoRemittanceAllocation();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      tone="danger"
      title={t("remittance.unmapTitle", { target: allocation.invoice_ref ?? allocation.declaration_ref ?? "" })}
      confirmLabel={t("remittance.unmap")}
      busy={undo.isPending}
      onConfirm={async () => {
        try {
          await undo.mutateAsync({ id: remittance.id, allocationId: allocation.id, version: remittance.version, reason: reason.trim() || null });
          onClose();
        } catch (e) {
          setError(errorText(e));
        }
      }}
    >
      <p className="m-0">{t("remittance.unmapBody")}</p>
      <Textarea label={t("remittance.unmapReason")} value={reason} onChange={setReason} maxLength={300} />
      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
