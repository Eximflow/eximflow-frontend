"use client";

// RFQ-01 Supplier RFQ and comparison (P2)
import { formatDate } from "@/lib/format";
import { qtyText } from "@/components/stock/common";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable, DateText, ListPage, StatusText, useListState, type FilterField, type TableColumn } from "@/components/patterns";
import { Button, ButtonLink, Callout, Checkbox, CurrencyPicker, DateInput, Dialog, Drawer, Flag, MultiSelect, NumberInput, Pill, Select, TextInput, Textarea, useToast, unitLabel } from "@/components/ui";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { usePurchaseOrder } from "@/lib/api/purchasing/hooks";
import { useQueries } from "@tanstack/react-query";
import { partiesApi } from "@/lib/api/parties/adapter";
import { partiesKeys } from "@/lib/api/parties/keys";
import { useT } from "@/lib/i18n";
import { getApiMode } from "@/lib/api/core/config";
import { useParties } from "@/lib/api/parties/hooks";
import { SUPPLIERS } from "@/lib/api/products/parties";
import { useProducts } from "@/lib/api/products/hooks";
import { bestQuoteIds, checkQuote, rankQuotes, useAddRfqQuote, useAwardRfq, useCreateRfq, useRfq, useRfqs, useSendRfq, useTransitionRfq, type Rfq, type RfqQuote, type RfqQuoteIn, type RfqStatus } from "@/lib/api/purchasing/rfq";
import { useApiErrorText, useApiFieldErrors, useIssueText, useLooseT, usePermSet } from "@/components/products/shared";
import { Amount } from "./common";
import type { Tone } from "@/lib/api/core/types";

export function useRfqSuppliers(enabled = true, q = "", ids: string[] = []) {
  const demo = getApiMode() === "mock";
  const directory = useParties({ role: "supplier", q: q.trim() || undefined }, { limit: 100, enabled: enabled && !demo && !ids.length });
  // A saved RFQ can reference suppliers outside the first page of the directory.
  const invited = useQueries({ queries: !enabled || demo ? [] : ids.map((id) => ({
    queryKey: partiesKeys.detail(id), queryFn: ({ signal }: { signal: AbortSignal }) => partiesApi.get(id, { signal }),
  })) });
  if (!enabled) return [];
  if (demo) return SUPPLIERS;
  if (ids.length) return invited.flatMap(({ data }) => data ? [{ id: data.id, name: data.display_name || data.legal_name, country: data.country }] : []);
  return directory.items
    .filter((p) => p.is_active && p.roles.includes("supplier"))
    .map((p) => ({ id: p.id, name: p.display_name || p.legal_name, country: p.country }));
}

const TONE: Record<RfqStatus, Tone> = { draft: "neutral", sent: "info", quoted: "warn", awarded: "ok", closed: "neutral", cancelled: "neutral" };
const STATUSES: RfqStatus[] = ["draft", "sent", "quoted", "awarded", "closed", "cancelled"];

/** Text for a failed RFQ call: its own copy for the 409 codes and for a stale version (412), else the shared copy. */
function useRfqError(): (e: unknown) => string {
  const lt = useLooseT("purchasing");
  const generic = useApiErrorText("purchasing");
  return (e) => {
    if (isConflictError(e)) return lt("rfq.conflict");
    if (isApiError(e) && e.code && lt.has(`rfq.errors.${e.code}`)) return lt(`rfq.errors.${e.code}`, (e.problem.details ?? {}) as Record<string, unknown>);
    return generic(e);
  };
}

export function RfqsScreen() {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const { perms } = usePermSet();
  const canWrite = perms.has("trade:write");
  const fields = useMemo<FilterField<Rfq>[]>(() => [{ id: "status", label: t("rfq.status"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: lt(`rfq.statuses.${s}`) })), value: (r) => r.status }], [t, lt]);
  const list = useListState<Rfq>({ page: "rfqs", fields, defaults: { sort: [{ id: "ref", desc: true }] }, sortToQuery: () => ({}) });
  const statusClause = list.clauses.find((c) => c.field === "status" && c.op === "in");
  const rfqs = useRfqs({ q: list.q || undefined, status: statusClause?.values.length === 1 ? (statusClause.values[0] as RfqStatus) : undefined });
  const rows = useMemo(() => list.apply(rfqs.items, { search: (r) => `${r.ref} ${r.sku} ${r.product_name}` }), [list, rfqs.items]);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const row = rfqs.items.find((r) => r.id === open);
  const detail = useRfq(open, row);
  const current = detail.data ?? row ?? null;

  const columns = useMemo<TableColumn<Rfq>[]>(
    () => [
      { id: "ref", header: t("rfq.ref"), width: 140, hideable: false, value: (r) => r.ref, cell: (r) => <span className="mono text-[13px] font-medium text-ink">{r.ref}</span>, card: "title" },
      { id: "product", header: t("rfq.product"), minWidth: 240, value: (r) => r.product_name, cell: (r) => (<span className="flex min-w-0 flex-col"><span className="truncate">{r.product_name}</span><span className="mono text-[11.5px] text-ink-4">{r.sku}</span></span>), card: "subtitle" },
      { id: "qty", header: t("rfq.quantity"), width: 130, align: "end", value: (r) => r.quantity, cell: (r) => <span className="mono tabular">{qtyText(r.quantity)} <span className="text-ink-4">{unitLabel(r.unit)}</span></span>, card: "meta" },
      { id: "needed", header: t("rfq.neededBy"), width: 130, value: (r) => r.needed_by, cell: (r) => <DateText value={r.needed_by} />, card: "hidden" },
      { id: "quotes", header: t("rfq.quotes"), width: 110, align: "end", value: (r) => r.quotes.length, cell: (r) => <span className="mono tabular text-ink-2">{t("rfq.quotesOf", { got: r.quotes.length, asked: r.supplier_ids.length })}</span>, card: "meta" },
      { id: "status", header: t("rfq.status"), width: 120, value: (r) => r.status, cell: (r) => <StatusText tone={TONE[r.status]}>{lt(`rfq.statuses.${r.status}`)}</StatusText>, card: "badge" },
    ],
    [t, lt],
  );

  return (
    <>
      <ListPage
        list={list}
        screen="RFQ-01"
        title={t("rfq.title")}
        noun={t("rfq.noun")}
        count={rows.length}
        primaryAction={canWrite ? { label: t("rfq.new"), onClick: () => setCreating(true), shortcut: "N" } : null}
        archivable={false}
        searchPlaceholder={t("rfq.search")}
        loading={rfqs.query.isLoading}
        error={rfqs.query.error}
        onRetry={() => void rfqs.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("rfq.emptyTitle"), body: t("rfq.emptyBody") }}
      >
        <DataTable label={t("rfq.title")} list={list} rows={rows} columns={columns} getRowId={(r) => r.id} sorting="client" onRowOpen={(r) => setOpen(r.id)} hasMore={rfqs.hasMore} loadingMore={rfqs.isLoadingMore} onLoadMore={() => void rfqs.loadMore()} persistKey="rfqs" />
      </ListPage>
      {current && <RfqDrawer key={current.id} rfq={current} canWrite={canWrite} onClose={() => setOpen(null)} />}
      {creating && <NewRfqDialog onClose={() => setCreating(false)} onCreated={(id) => setOpen(id)} />}
    </>
  );
}

function RfqDrawer({ rfq, canWrite, onClose }: { rfq: Rfq; canWrite: boolean; onClose: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const toast = useToast();
  const router = useRouter();
  const rfqError = useRfqError();
  const send = useSendRfq(rfq.id);
  const [adding, setAdding] = useState(false);
  const [awarding, setAwarding] = useState<RfqQuote | null>(null);
  const [ending, setEnding] = useState<"cancelled" | "closed" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const ranked = rankQuotes(rfq.quotes);
  const best = bestQuoteIds(rfq.quotes);
  const directory = useRfqSuppliers(rfq.suppliers_visible, "", rfq.supplier_ids);
  const waiting = rfq.supplier_ids.filter((s) => !rfq.quotes.some((q) => q.supplier_id === s));
  const terminal = rfq.status === "closed" || rfq.status === "cancelled";
  const locked = terminal || rfq.status === "awarded";
  const canQuote = canWrite && rfq.suppliers_visible && rfq.costs_visible && (rfq.status === "sent" || rfq.status === "quoted");
  const sentToast = () => toast(t("rfq.sentForApproval", { count: rfq.supplier_ids.length }), { tone: "ok", action: { label: t("rfq.openApprovals"), onClick: () => router.push("/approvals") } });
  return (
    <Drawer open onClose={onClose} size="md" title={`${rfq.ref} · ${rfq.product_name}`} description={t("rfq.drawerHint", { qty: qtyText(rfq.quantity), unit: unitLabel(rfq.unit) })}>
      <div className="flex flex-col gap-4 p-4 md:p-5">
        {!canWrite && <Callout tone="info">{t("rfq.readOnly")}</Callout>}
        {notice && <Callout tone="warn">{notice}</Callout>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusText tone={TONE[rfq.status]}>{lt(`rfq.statuses.${rfq.status}`)}</StatusText>
          {canWrite && !terminal && (
            <span className="flex flex-wrap items-center gap-2">
              {rfq.status === "draft" && (
                <Button
                  size="sm"
                  variant="primary"
                  loading={send.isPending}
                  onClick={() => {
                    setNotice(null);
                    void send
                      .mutateAsync(rfq.version)
                      .then(sentToast)
                      .catch((e) => setNotice(rfqError(e)));
                  }}
                >
                  {t("rfq.sendAction")}
                </Button>
              )}
              {canQuote && (
                <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
                  {t("rfq.enterQuote")}
                </Button>
              )}
              {rfq.status === "awarded" && (
                <Button size="sm" variant="ghost" onClick={() => setEnding("closed")}>
                  {t("rfq.close")}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setEnding("cancelled")}>
                {t("rfq.cancel")}
              </Button>
            </span>
          )}
        </div>
        {rfq.status_reason && (rfq.status === "closed" || rfq.status === "cancelled") && <p className="m-0 text-[13px] text-ink-3">{t("rfq.statusReason", { reason: rfq.status_reason })}</p>}
        {rfq.purchase_order_id && <PoCreated id={rfq.purchase_order_id} />}
        {ranked.length === 0 ? (
          <p className="m-0 rounded-card border border-dashed border-line px-4 py-6 text-center text-[13px] text-ink-4">{t("rfq.noQuotes")}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t("rfq.comparison")}>
            {ranked.map((q) => {
              const awarded = rfq.awarded_quote_id === q.id;
              return (
                <li key={q.id} className={`flex flex-col gap-2 rounded-card border px-4 py-3 ${awarded ? "border-ok-line bg-ok-tint" : "border-hairline bg-panel"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-medium text-ink">
                      {q.supplier_country && <Flag country={q.supplier_country} size={14} />}
                      <span className="truncate">{q.supplier_name}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      {best.has(q.id) && <Pill tone="ok">{t("rfq.best")}</Pill>}
                      {awarded && <Pill tone="ok">{t("rfq.awarded")}</Pill>}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <span className="text-[18px] font-semibold">
                      {q.unit_price != null && <Amount amount={q.unit_price} currency={q.currency} />}
                      <span className="ms-1 text-[12px] font-normal text-ink-4">/ {unitLabel(rfq.unit)}</span>
                    </span>
                    <span className="text-[12.5px] text-ink-3">{[q.lead_time_days != null ? t("rfq.lead", { days: q.lead_time_days }) : null, q.incoterm, q.valid_until ? t("rfq.validUntil", { date: formatDate(`${q.valid_until}T00:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC") }) : null].filter(Boolean).join(" · ")}</span>
                  </div>
                  {q.notes && <p className="m-0 text-[12.5px] text-ink-4">{q.notes}</p>}
                  {canWrite && rfq.status === "quoted" && (
                    <div className="flex justify-end">
                      <Button size="sm" variant="primary" onClick={() => setAwarding(q)}>
                        {t("rfq.award")}
                      </Button>
                    </div>
                  )}
                  {awarded && canWrite && !rfq.purchase_order_id && (
                    <div className="flex justify-end">
                      <ButtonLink size="sm" variant="secondary" href="/purchasing/orders/new">
                        {t("rfq.createPo")}
                      </ButtonLink>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {rfq.suppliers_visible && waiting.length > 0 && !locked && (
          <p className="m-0 text-[12.5px] text-ink-4">
            {t("rfq.waitingFor", { names: waiting.map((s) => directory.find((x) => x.id === s)?.name ?? s).join(", ") })}
          </p>
        )}
      </div>
      {adding && <QuoteDialog rfq={rfq} onClose={() => setAdding(false)} />}
      {awarding && <AwardDialog rfq={rfq} quote={awarding} onClose={() => setAwarding(null)} />}
      {ending && <EndDialog rfq={rfq} to={ending} onClose={() => setEnding(null)} />}
    </Drawer>
  );
}

/** "Draft purchase order PO-… created", linking to the order. */
function PoCreated({ id }: { id: string }) {
  const t = useT("purchasing");
  const po = usePurchaseOrder(id);
  return (
    <Callout tone="ok" action={<ButtonLink size="sm" variant="secondary" href={`/purchasing/orders/${id}`}>{t("rfq.openPo")}</ButtonLink>}>
      {po.data?.ref ? t("rfq.poCreated", { ref: po.data.ref }) : t("rfq.poCreatedNoRef")}
    </Callout>
  );
}

function AwardDialog({ rfq, quote, onClose }: { rfq: Rfq; quote: RfqQuote; onClose: () => void }) {
  const t = useT("purchasing");
  const toast = useToast();
  const rfqError = useRfqError();
  const award = useAwardRfq(rfq.id);
  const [withPo, setWithPo] = useState(true);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("rfq.awardTitle", { supplier: quote.supplier_name ?? "" })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={award.isPending}
            onClick={async () => {
              setError(null);
              try {
                await award.mutateAsync({ quoteId: quote.id, createPurchaseOrder: withPo, version: rfq.version });
                toast(t("rfq.awardedToast", { supplier: quote.supplier_name ?? "" }), { tone: "ok" });
                onClose();
              } catch (e) {
                setError(rfqError(e));
              }
            }}
          >
            {t("rfq.award")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <Checkbox checked={withPo} onChange={setWithPo} label={t("rfq.alsoCreatePo")} description={t("rfq.alsoCreatePoHint")} />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function EndDialog({ rfq, to, onClose }: { rfq: Rfq; to: "cancelled" | "closed"; onClose: () => void }) {
  const t = useT("purchasing");
  const rfqError = useRfqError();
  const end = useTransitionRfq(rfq.id);
  const [reason, setReason] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(to === "cancelled" ? "rfq.cancelTitle" : "rfq.closeTitle", { ref: rfq.ref })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={end.isPending}
            onClick={async () => {
              setSubmitted(true);
              setError(null);
              if (!reason.trim()) return;
              try {
                await end.mutateAsync({ to, reason: reason.trim(), version: rfq.version });
                onClose();
              } catch (e) {
                setError(rfqError(e));
              }
            }}
          >
            {t(to === "cancelled" ? "rfq.cancel" : "rfq.close")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <Textarea label={t("rfq.reason")} required value={reason} onChange={setReason} maxLength={500} error={submitted && !reason.trim() ? t("rfq.reasonRequired") : undefined} />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function QuoteDialog({ rfq, onClose }: { rfq: Rfq; onClose: () => void }) {
  const t = useT("purchasing");
  const issueText = useIssueText("purchasing");
  const rfqError = useRfqError();
  const fieldErrors = useApiFieldErrors("purchasing");
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const add = useAddRfqQuote(rfq.id);
  const directory = useRfqSuppliers(rfq.suppliers_visible, "", rfq.supplier_ids);
  const [f, setF] = useState({ supplier_id: rfq.supplier_ids.find((s) => !rfq.quotes.some((q) => q.supplier_id === s)) ?? "", unit_price: "", currency: "USD", lead: "", valid_until: "", incoterm: "", notes: "" });
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const issue = checkQuote({ supplier_id: f.supplier_id, unit_price: f.unit_price, currency: f.currency });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  const err = (k: string) => (submitted && issue?.field === k ? issueText(issue) : serverFields[k]);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("rfq.quoteTitle", { ref: rfq.ref })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={add.isPending}
            onClick={async () => {
              setSubmitted(true);
              setError(null);
              setServerFields({});
              if (issue) return;
              try {
                await add.mutateAsync({ supplier_id: f.supplier_id, unit_price: f.unit_price, currency: f.currency, lead_time_days: f.lead ? Number(f.lead) : null, valid_until: f.valid_until || null, incoterm: (f.incoterm || null) as RfqQuoteIn["incoterm"], notes: f.notes || null });
                onClose();
              } catch (e) {
                const fe = fieldErrors(e);
                setServerFields(fe);
                setError(Object.keys(fe).length ? null : rfqError(e));
              }
            }}
          >
            {t("rfq.saveQuote")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        <Select label={t("list.supplier")} required value={f.supplier_id} onChange={(v) => set("supplier_id", v)} options={rfq.supplier_ids.map((s) => ({ value: s, label: directory.find((x) => x.id === s)?.name ?? s }))} error={err("supplier_id")} className="sm:col-span-2" />
        <NumberInput label={t("rfq.unitPrice", { unit: unitLabel(rfq.unit) })} required value={f.unit_price} onChange={(v) => set("unit_price", v)} scale={4} min="0" error={err("unit_price")} />
        <CurrencyPicker label={t("list.currency")} value={f.currency} onChange={(v) => set("currency", v)} error={err("currency")} />
        <NumberInput label={t("rfq.leadTime")} value={f.lead} onChange={(v) => set("lead", v)} scale={0} min="0" error={serverFields.lead_time_days} optional />
        <DateInput label={t("rfq.validUntilLabel")} value={f.valid_until} onChange={(v) => set("valid_until", v ?? "")} optional />
        <TextInput label={t("terms.incoterm")} value={f.incoterm} onChange={(v) => set("incoterm", v.toUpperCase())} error={serverFields.incoterm} optional />
        <TextInput label={t("terms.notes")} value={f.notes} onChange={(v) => set("notes", v)} optional />
        {error && (
          <p role="alert" className="col-span-full m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function NewRfqDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const t = useT("purchasing");
  const rfqError = useRfqError();
  const router = useRouter();
  const toast = useToast();
  const products = useProducts({}, { limit: 200 });
  const create = useCreateRfq();
  const [product, setProduct] = useState("");
  const [qty, setQty] = useState("");
  const [needed, setNeeded] = useState("");
  const [query, setQuery] = useState("");
  const directory = useRfqSuppliers(true, query);
  const options = directory.map((s) => ({ value: s.id, label: s.name, hint: s.country }));
  const [selected, setSelected] = useState<typeof options>([]);
  const [suppliers, setSuppliers] = useState<string[]>([]);
  const [sendNow, setSendNow] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unit = products.items.find((p) => p.id === product)?.unit ?? "";
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("rfq.newTitle")}
      description={t("rfq.newHint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={create.isPending}
            onClick={async () => {
              setSubmitted(true);
              setError(null);
              if (!product || !qty || !suppliers.length) return;
              try {
                const r = await create.mutateAsync({ product_id: product, quantity: qty, unit, needed_by: needed || null, supplier_ids: suppliers, send: sendNow });
                if (sendNow) toast(t("rfq.sentForApproval", { count: suppliers.length }), { tone: "ok", action: { label: t("rfq.openApprovals"), onClick: () => router.push("/approvals") } });
                else toast(t("rfq.createdDraft", { ref: r.ref }), { tone: "ok" });
                onClose();
                onCreated(r.id);
              } catch (e) {
                setError(rfqError(e));
              }
            }}
          >
            {sendNow ? t("rfq.send", { count: suppliers.length }) : t("rfq.saveDraft")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        <Select label={t("rfq.product")} required value={product} onChange={setProduct} options={products.items.map((p) => ({ value: p.id, label: `${p.sku} · ${p.name}` }))} error={submitted && !product ? t("rfq.productRequired") : undefined} className="sm:col-span-2" />
        <NumberInput label={t("rfq.quantity")} required value={qty} onChange={setQty} scale={3} min="0" suffix={<span className="text-[12px] text-ink-4">{unit}</span>} error={submitted && !qty ? t("rfq.quantityRequired") : undefined} />
        <DateInput label={t("rfq.neededBy")} value={needed} onChange={(v) => setNeeded(v ?? "")} optional />
        <MultiSelect label={t("rfq.suppliers")} required value={suppliers} onQueryChange={setQuery} serverFiltered={getApiMode() === "http"} selectedOptions={selected} onChange={(ids) => {
          setSuppliers(ids);
          setSelected((prior) => [...prior.filter((p) => ids.includes(p.value)), ...options.filter((o) => ids.includes(o.value) && !prior.some((p) => p.value === o.value))]);
        }} options={options} error={submitted && !suppliers.length ? t("rfq.suppliersRequired") : undefined} className="sm:col-span-2" />
        <Checkbox checked={sendNow} onChange={setSendNow} label={t("rfq.sendNow")} description={t("rfq.sendNowHint")} className="sm:col-span-2" />
        {error && (
          <p role="alert" className="col-span-full m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
