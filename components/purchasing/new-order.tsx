"use client";

// PO-01 create flow: New purchase order (page-style create, plan §5.3)
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AiMark, FormDraftButton } from "@/components/ai";
import { GridEditor } from "@/components/patterns";
import { Button, CurrencyPicker, DateInput, IncotermPicker, NumberInput, PartyPicker, Combobox, TextInput, Textarea, useToast } from "@/components/ui";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useUnsavedWork } from "@/components/shell/system-banners";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/api/me/use-me";
import { useParty } from "@/lib/api/reference/use-party";
import { useSalesOrder, useSalesOrders } from "@/lib/api/sales-orders/hooks";
import { chargeRules, minorUnits, toPoLinesIn, validatePoGrid, type PurchaseOrderCreate } from "@/lib/api/purchasing";
import { useCreatePurchaseOrder } from "@/lib/api/purchasing/hooks";
import { Section, useApiErrorText, useApiFieldErrors, useIssueText, usePermSet, useToday } from "@/components/products/shared";
import { NoAccess } from "@/components/shell/states";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { productsApi } from "@/lib/api/products";
import { applyPurchaseOrderDraft, purchaseOrderCurrent, purchaseOrderSubject, stillSuggested } from "./draft-adapters";
import { blankPoRow, toGrid, usePoColumns, usePoTotals, type PoRow } from "./po-lines";

const DRAFT_KEY = "eximflow:new-po-draft";

interface Header {
  supplier_id: string;
  currency: string;
  incoterm: string;
  incoterm_place: string;
  payment_terms: string;
  order_date: string;
  cargo_ready_date: string;
  sales_order_id: string;
  freight_amount: string;
  insurance_amount: string;
  insurance_rate_pct: string;
  insurance_cover_pct: string;
  discount_pct: string;
  notes: string;
}

export function NewPurchaseOrderScreen() {
  const params = useSearchParams();
  const requested = params.get("supplier_id") ?? "";
  const orderId = params.get("sales_order") ?? "";
  const session = useMe();
  const supplier = useParty(requested || null);
  if (session.isLoading || supplier.isLoading) return null;
  const party = supplier.data;
  const supplierId = party && party.id === requested && party.is_active && !party.archived_at && party.roles.includes("supplier") ? party.id : "";
  // Never apply an unscoped draft to a supplier shortcut or another workspace.
  const me = session.data;
  const draftKey = me && (!requested || supplierId) ? DRAFT_KEY + ":" + JSON.stringify([me.tenant.id, me.user_id, supplierId, orderId]) : null;
  return <PurchaseOrderForm key={draftKey ?? JSON.stringify([requested, orderId])} supplierId={supplierId} orderId={orderId} draftKey={draftKey} />;
}

function PurchaseOrderForm({ supplierId, orderId, draftKey }: { supplierId: string; orderId: string; draftKey: string | null }) {
  const t = useT("purchasing");
  useBreadcrumb(t("create.title"));
  const issueText = useIssueText("purchasing");
  const errorText = useApiErrorText("purchasing");
  const fieldErrorsOf = useApiFieldErrors("purchasing");
  const toast = useToast();
  const router = useRouter();
  const today = useToday();
  const { perms, ready } = usePermSet();
  const create = useCreatePurchaseOrder();
  const [orderQuery, setOrderQuery] = useState("");
  const orders = useSalesOrders({ q: orderQuery || undefined, status: ["draft", "pi_issued", "confirmed", "partially_shipped"], limit: 100 });
  const blankHeader = (): Header => ({ supplier_id: supplierId, currency: "INR", incoterm: "", incoterm_place: "", payment_terms: "", order_date: today, cargo_ready_date: "", sales_order_id: orderId, freight_amount: "", insurance_amount: "", insurance_rate_pct: "", insurance_cover_pct: "110", discount_pct: "", notes: "" });
  const [h, setH] = useState<Header>(blankHeader);
  // Restored drafts and deep links can point outside the current search page.
  const listed = orders.items.find((order) => order.id === h.sales_order_id);
  const linked = useSalesOrder(!listed && h.sales_order_id ? h.sales_order_id : null);
  const selected = listed ?? linked.data;
  const eligible = selected && !selected.archived_at && ["draft", "pi_issued", "confirmed", "partially_shipped"].includes(selected.status);
  const unresolved = !!h.sales_order_id && (!eligible || (!listed && !!linked.error));
  const orderError = unresolved && !linked.isLoading
    ? linked.error ? errorText(linked.error) : t("grn.pickOrderPlaceholder")
    : undefined;
  const [rows, setRows] = useState<PoRow[]>(() => [blankPoRow(), blankPoRow()]);
  const [restored, setRestored] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  // "Draft with AI": the labels of the fields the draft put in the form; they stay marked until the form is saved.
  const outcome = useDraftOutcome();
  const [applied, setApplied] = useState<{ path: string; label: string; value: string }[]>([]);

  // Autosaved local draft, restored on the next visit.
  useEffect(() => {
    try {
      if (!draftKey) return;
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const d = JSON.parse(raw) as { h: Header; rows: PoRow[] };
      if (!d.h || !Array.isArray(d.rows) || (supplierId && d.h.supplier_id !== supplierId) || (orderId && d.h.sales_order_id !== orderId)) return;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setH(d.h);
      setRows(d.rows.length ? d.rows : [blankPoRow()]);
      setRestored(true);
    } catch {
      /* storage unavailable */
    }
  }, [draftKey, supplierId, orderId]);
  const live = rows.filter((r) => r.product_id || r.description || r.quantity || r.unit_price);
  const initial = blankHeader();
  const dirty = live.length > 0 || (Object.keys(initial) as (keyof Header)[]).some((key) => h[key] !== initial[key]);
  useEffect(() => {
    try {
      if (draftKey && dirty && (!supplierId || supplierId === h.supplier_id)) window.localStorage.setItem(draftKey, JSON.stringify({ h, rows }));
    } catch {
      /* ignore */
    }
  }, [h, rows, dirty, draftKey, supplierId]);
  useUnsavedWork("new-purchase-order", dirty ? { h, rows } : null);

  const issues = useMemo(() => validatePoGrid(toGrid(live), h.currency), [live, h.currency]);
  const byCell = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of issues) if (i.row >= 0) m.set(`${live[i.row]?.id}|${i.column}`, issueText(i));
    return m;
  }, [issues, live, issueText]);
  const columns = usePoColumns(h.currency, true, (r, c) => byCell.get(`${r.id}|${c}`) ?? null, byCell);
  const rules = chargeRules(h.incoterm || null);
  const totals = usePoTotals(
    { currency: h.currency, incoterm: (h.incoterm || null) as never, freight_amount: h.freight_amount || null, insurance_amount: h.insurance_amount || null, insurance_rate_pct: h.insurance_rate_pct || null, insurance_cover_pct: h.insurance_cover_pct || "110", discount_pct: h.discount_pct || null, discount_amount: null },
    true,
  );
  const suggested = stillSuggested(applied, h, rows);
  const set = <K extends keyof Header>(k: K, v: Header[K]) => setH((x) => ({ ...x, [k]: v }));
  const changeSupplier = (value: string) => {
    if (supplierId && value && value !== supplierId) {
      // Switch draft scopes before editing a different supplier's order.
      const next = new URLSearchParams({ supplier_id: value });
      if (orderId) next.set("sales_order", orderId);
      router.replace(`/purchasing/orders/new?${next}`);
      return;
    }
    set("supplier_id", value);
  };
  const errs: Record<string, string> = { ...(submitted && !h.supplier_id ? { supplier_id: t("create.supplierRequired") } : {}), ...(submitted && !live.length ? { lines: t("create.linesRequired") } : {}), ...server };


  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (!h.supplier_id || !live.length || issues.length || unresolved) return;
    const body: PurchaseOrderCreate = {
      supplier_id: h.supplier_id,
      currency: h.currency,
      trade_direction: "export",
      trade_flow: "direct", // TODO(sync): trade_flow is a new required field; the form does not ask for it yet (default direct)
      incoterm: (h.incoterm || null) as PurchaseOrderCreate["incoterm"],
      incoterm_place: h.incoterm_place || null,
      payment_terms: h.payment_terms || null,
      order_date: h.order_date || null,
      cargo_ready_date: h.cargo_ready_date || null,
      sales_order_id: h.sales_order_id || null,
      freight_amount: rules.freight !== "forbidden" ? h.freight_amount || null : null,
      insurance_amount: rules.insurance !== "forbidden" && !h.insurance_rate_pct ? h.insurance_amount || null : null,
      insurance_rate_pct: rules.insurance !== "forbidden" ? h.insurance_rate_pct || null : null,
      insurance_cover_pct: h.insurance_cover_pct || "110",
      discount_pct: h.discount_pct || null,
      notes: h.notes || null,
      lines: toPoLinesIn(toGrid(live)),
    };
    try {
      const po = await create.mutateAsync(body);
      outcome.saved(body);
      setApplied([]);
      try {
        if (draftKey) window.localStorage.removeItem(draftKey);
      } catch {
        /* ignore */
      }
      toast(t("create.created", { ref: po.ref }), { tone: "ok" });
      router.push(`/purchasing/orders/${po.id}`);
    } catch (err) {
      const f = fieldErrorsOf(err);
      setServer(f);
      setError(Object.keys(f).length ? t("create.fixFields") : errorText(err));
    }
  };

  // ⌘Enter creates the draft from anywhere on the page (capture: the grid handles Enter itself).
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
        e.preventDefault();
        void submitRef.current();
      }
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);

  const discard = () => {
    try {
      if (draftKey) window.localStorage.removeItem(draftKey);
    } catch {
      /* ignore */
    }
    setH(blankHeader());
    setRows([blankPoRow(), blankPoRow()]);
    setRestored(false);
    setApplied([]);
    outcome.discarded();
  };

  if (ready && !perms.has("trade:write")) return <NoAccess permission="trade:write" what={t("create.what")} />;
  return (
    <div data-screen="PO-01" className="flex min-w-0 flex-col">
      <PageHeader title={t("create.title")} meta={t("create.meta")} />
      <PageBody width="wide">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex flex-col gap-5 pb-24"
        >
          {restored && (
            <p className="m-0 flex flex-wrap items-center justify-between gap-2 rounded-control border border-hairline bg-subtle px-3 py-2 text-[13px] text-ink-3">
              {t("create.restored")}
              <button type="button" onClick={discard} className="text-action hover:underline">
                {t("create.discardDraft")}
              </button>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 max-md:flex-col max-md:items-stretch">
            <FormDraftButton
              kind="purchase_order"
              size="lg"
              className="max-md:min-h-11 max-md:w-full"
              label={t("draftAi.button")}
              subject={purchaseOrderSubject(h)}
              outcome={outcome}
              current={() => purchaseOrderCurrent(h, rows)}
              apply={(picked) => {
                const r = applyPurchaseOrderDraft({ h, rows }, picked);
                if (r.applied.length) {
                  setH(r.h);
                  setRows(r.rows);
                  setApplied((x) => [...x.filter((a) => !r.applied.some((f) => f.path === a.path)), ...r.applied.map((f) => ({ path: f.path, label: f.label, value: f.value }))]);
                  // The grid shows a product's code: look the drafted products up when they land (works beyond any catalogue page).
                  for (const f of r.applied.filter((x) => /\.product_id$/.test(x.path))) {
                    void productsApi()
                      .get(f.value)
                      .then((p) => setRows((rs) => rs.map((row) => (row.product_id === p.id && !row.sku ? { ...row, sku: p.sku } : row))))
                      .catch(() => {});
                  }
                }
                return r.applied;
              }}
            />
            {suggested.length > 0 && (
              <p data-testid="po-draft-suggested" className="m-0 inline-flex items-center gap-1.5 text-[12.5px] text-ink-3">
                <AiMark size={12} />
                {t("draftAi.suggested", { fields: suggested.join(", ") })}
              </p>
            )}
          </div>
          <Section title={t("create.supplierSection")}>
            <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 wide:grid-cols-4 md:px-5">
              <PartyPicker label={t("create.supplier")} role="supplier" required value={h.supplier_id} onChange={changeSupplier} error={errs.supplier_id} className="sm:col-span-2" />
              <CurrencyPicker label={t("terms.currency")} required value={h.currency} onChange={(v) => set("currency", v || "INR")} />
              <Combobox label={t("create.salesOrder")} value={h.sales_order_id} placeholder={h.sales_order_id ? t("create.salesOrder") : t("create.noSalesOrder")} selectedOption={selected ? { value: selected.id, label: [selected.ref, selected.customer_name].filter(Boolean).join(" · ") } : undefined} error={orderError ?? errs.sales_order_id} onQueryChange={setOrderQuery} serverFiltered loading={orders.query.isFetching || linked.isLoading} onChange={(v) => set("sales_order_id", v)} options={orders.items.filter((s) => !s.archived_at).map((s) => ({ value: s.id, label: [s.ref, s.customer_name].filter(Boolean).join(" · ") }))} />
              <DateInput label={t("record.orderDate")} value={h.order_date} onChange={(v) => set("order_date", v ?? today)} />
              <DateInput label={t("terms.cargoReady")} value={h.cargo_ready_date} onChange={(v) => set("cargo_ready_date", v ?? "")} />
              <TextInput label={t("terms.paymentTerms")} value={h.payment_terms} onChange={(v) => set("payment_terms", v)} placeholder={t("create.paymentPlaceholder")} className="sm:col-span-2" />
            </div>
          </Section>
          <Section title={t("tabs.lines")} description={t("create.linesHint")}>
            <div className="p-3 md:p-4">
              <GridEditor label={t("lines.label")} columns={columns} rows={rows} onChange={setRows} newRow={blankPoRow} totals={totals} rowNoun={t("lines.line")} minRows={2} />
              {errs.lines && (
                <p role="alert" className="m-0 mt-2 text-[13px] text-block-ink">
                  {errs.lines}
                </p>
              )}
            </div>
          </Section>
          <Section title={t("terms.title")} description={t("create.termsHint")}>
            <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 wide:grid-cols-4 md:px-5">
              <IncotermPicker label={t("terms.incoterm")} value={h.incoterm} onChange={(v) => set("incoterm", v)} />
              <TextInput label={t("terms.place")} value={h.incoterm_place} onChange={(v) => set("incoterm_place", v)} />
              {rules.freight !== "forbidden" && <NumberInput label={t("terms.freight")} required={rules.freight === "required"} value={h.freight_amount} onChange={(v) => set("freight_amount", v)} scale={minorUnits(h.currency) ?? 2} min="0" error={errs.freight_amount} suffix={<span className="text-[12px] text-ink-4">{h.currency}</span>} />}
              {rules.insurance !== "forbidden" && (
                <>
                  <NumberInput label={t("terms.insurance")} required={rules.insurance === "required" && !h.insurance_rate_pct} value={h.insurance_amount} onChange={(v) => set("insurance_amount", v)} scale={minorUnits(h.currency) ?? 2} min="0" disabled={!!h.insurance_rate_pct} suffix={<span className="text-[12px] text-ink-4">{h.currency}</span>} />
                  <NumberInput label={t("terms.insuranceRate")} value={h.insurance_rate_pct} onChange={(v) => set("insurance_rate_pct", v)} scale={4} min="0" disabled={!!h.insurance_amount} hint={t("terms.insuranceRateHint")} suffix={<span className="text-[12px] text-ink-4">%</span>} />
                </>
              )}
              <NumberInput label={t("terms.discountPct")} value={h.discount_pct} onChange={(v) => set("discount_pct", v)} scale={2} min="0" max="100" suffix={<span className="text-[12px] text-ink-4">%</span>} />
              <Textarea label={t("terms.notes")} value={h.notes} onChange={(v) => set("notes", v.slice(0, 2000))} className="sm:col-span-2 wide:col-span-4" />
            </div>
          </Section>
          {error && (
            <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              {error}
            </p>
          )}
          <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-2 rounded-card border border-hairline bg-panel/95 px-3 py-2.5 shadow-raise backdrop-blur max-md:bottom-[calc(64px+env(safe-area-inset-bottom))] md:static md:mx-0 md:shadow-none">
            <span className="text-[12.5px] text-ink-4">{issues.length ? t("lines.fixFirst", { count: issues.length }) : t("create.saveHint")}</span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => router.push("/purchasing/orders")}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="primary" loading={create.isPending} disabled={unresolved} aria-keyshortcuts="Meta+Enter">
                {t("create.submit")}
              </Button>
            </div>
          </div>
        </form>
      </PageBody>
    </div>
  );
}
