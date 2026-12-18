"use client";

// PO-02 Lines tab: the lines grid (GridEditor) with the running total, and the order's terms.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GridEditor, type GridColumn, type GridRow as EditorRow, type PickerOption } from "@/components/patterns";
import { Button, useToast } from "@/components/ui";
import { isConflictError } from "@/lib/api/core/errors";
import { formatDecimal } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { minorUnits, priceLine, runningTotals, toPoGridRows, toPoLinesIn, validatePoGrid, type PoGridRow, type PurchaseOrderDetail } from "@/lib/api/purchasing";
import { useUpdatePurchaseOrder } from "@/lib/api/purchasing/hooks";
import { productsApi, type ProductRead } from "@/lib/api/products";
import { useProducts } from "@/lib/api/products/hooks";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useMe } from "@/lib/api/me/use-me";
import { useUnsavedWork, takeSavedDraft } from "@/components/shell/system-banners";
import { useApiErrorText, useIssueText, useLooseT } from "@/components/products/shared";

export interface PoRow extends EditorRow {
  product_id: string | null;
  sku: string;
  description: string;
  quantity: string;
  unit: string;
  packing: string;
  unit_price: string;
  discount_pct: string;
  sales_order_line_id: string | null;
}

let seq = 0;
export const blankPoRow = (): PoRow => ({ id: `new_${Date.now().toString(36)}_${seq++}`, product_id: null, sku: "", description: "", quantity: "", unit: "", packing: "", unit_price: "", discount_pct: "", sales_order_line_id: null });

  const meaningful = (rs: PoRow[]) => rs.filter((r) => r.product_id || r.description || r.quantity || r.unit_price);
  const comparable = (rs: PoRow[]) => JSON.stringify(meaningful(rs).map((r) => [r.product_id, r.description, r.quantity, r.unit, r.packing, r.unit_price, r.discount_pct]));
export function toPoRows(lines: PurchaseOrderDetail["lines"], skuOf: (id: string) => string): PoRow[] {
  return toPoGridRows(lines).map((r) => ({ id: r.key, product_id: r.product_id, sku: r.product_id ? skuOf(r.product_id) : "", description: r.description, quantity: r.quantity, unit: r.unit, packing: r.packing, unit_price: r.unit_price, discount_pct: r.discount_pct === "0" || r.discount_pct === "0.00" ? "" : r.discount_pct, sales_order_line_id: r.sales_order_line_id }));
}

export function toGrid(rows: readonly PoRow[]): PoGridRow[] {
  return rows.map((r) => ({ key: r.id, product_id: r.product_id, description: r.description, quantity: r.quantity, unit: r.unit, packing: r.packing, unit_price: r.unit_price, discount_pct: r.discount_pct, sales_order_line_id: r.sales_order_line_id }));
}

/** "Still missing: price on line 1, freight" parts. */
export function useMissingText(): (missing: string[]) => string {
  const t = useT("purchasing");
  return (missing) =>
    missing
      .map((m) => (m.startsWith("price:") ? t("lines.missingPrice", { line: m.slice(6) }) : m === "freight" ? t("lines.missingFreight") : m === "insurance" ? t("lines.missingInsurance") : m))
      .join(", ");
}

/** The running-total bar items for a set of rows and the order's header terms. */
export function usePoTotals(header: Parameters<typeof runningTotals>[1], costsVisible: boolean) {
  const t = useT("purchasing");
  const issueText = useIssueText("purchasing");
  const missingText = useMissingText();
  return (rows: PoRow[]) => {
    if (!costsVisible) return [{ label: t("lines.total"), value: t("guards.costsHidden") }];
    const r = runningTotals(toGrid(rows.filter((x) => x.product_id)), header);
    const mu = minorUnits(header.currency) ?? 2;
    const f = (v: string) => `${formatDecimal(v, mu)} ${header.currency}`;
    if (r.status === "incomplete") return [{ label: t("lines.stillMissing"), value: missingText(r.missing), emphasis: true }];
    if (r.status === "error") return r.issue.code === "no_lines" ? [{ label: t("lines.total"), value: "—" }] : [{ label: t("lines.cantTotal"), value: issueText(r.issue) }];
    const x = r.totals;
    return [
      { label: t("lines.subtotal"), value: f(x.subtotal) },
      ...(x.discount !== "0" && Number(x.discount) !== 0 ? [{ label: t("lines.discount"), value: `−${f(x.discount)}` }] : []),
      ...(Number(x.freight) ? [{ label: t("lines.freight"), value: f(x.freight) }] : []),
      ...(Number(x.insurance) ? [{ label: x.insured_value ? t("lines.insuranceOn", { value: formatDecimal(x.insured_value, mu) }) : t("lines.insurance"), value: f(x.insurance) }] : []),
      { label: t("lines.total"), value: f(x.total), emphasis: true },
    ];
  };
}

/** The lines grid's columns (PO-02 and the new-order page). `cell` returns the issue text for a row's column. */
export function usePoColumns(currency: string, costsVisible: boolean, cell: (r: PoRow, c: string) => string | null, deps: unknown): GridColumn<PoRow>[] {
  const t = useT("purchasing");
  const catalogue = useProducts({}, { limit: 200 });
  const products = useMemo(() => new Map(catalogue.items.map((p) => [p.id, p.sku])), [catalogue.items]);
  const bySku = useMemo(() => new Map(catalogue.items.map((p) => [p.sku.toLowerCase(), p])), [catalogue.items]);
  return useMemo<GridColumn<PoRow>[]>(
    () => [
      {
        key: "product_id",
        header: t("lines.product"),
        type: "picker",
        width: 160,
        required: true,
        aliases: ["sku", "product", "item", "code"],
        picker: {
          search: async (q) =>
            (await productsApi().list({ q: q || undefined, limit: 30 })).items.map<PickerOption>((p) => ({ value: p.id, label: `${p.sku} · ${p.name}`, hint: p.unit, data: p })),
          onPick: (row, o) => {
            const p = o.data as ProductRead;
            return { product_id: p.id, sku: p.sku, description: row.description || p.name, unit: row.unit || p.unit };
          },
          copySelection: (source) => ({ sku: source.sku }),
          resolve: (text) => {
            const p = bySku.get(text.trim().toLowerCase());
            return p ? { value: p.id, label: p.sku, data: p } : null;
          },
          display: (r) => r.sku || (r.product_id ? products.get(r.product_id) ?? (catalogue.query.isPending ? t("common.loading") : r.description || "—") : ""),
        },
        validate: (_v, r) => cell(r, "product"),
      },
      { key: "description", header: t("lines.description"), type: "text", width: 210, required: true, aliases: ["description", "desc", "goods"], validate: (_v, r) => cell(r, "description") },
      { key: "quantity", header: t("lines.quantity"), type: "decimal", scale: 3, width: 110, required: true, min: "0.001", aliases: ["qty", "quantity"], total: true, validate: (_v, r) => cell(r, "quantity") },
      { key: "unit", header: t("lines.unit"), type: "text", width: 72, required: true, aliases: ["unit", "uom"], validate: (_v, r) => cell(r, "unit") },
      { key: "packing", header: t("lines.packing"), type: "text", width: 136, aliases: ["packing", "pack"] },
      ...(costsVisible
        ? ([
            { key: "unit_price", header: t("lines.price", { currency: currency }), type: "decimal", scale: 4, width: 130, min: "0", aliases: ["price", "rate", "unit price"], validate: (_v, r) => cell(r, "unit_price") },
            { key: "discount_pct", header: t("lines.discountPct"), type: "decimal", scale: 2, width: 90, unit: "%", aliases: ["discount", "disc"], validate: (_v, r) => cell(r, "discount_pct") },
            { key: "amount", header: t("lines.lineTotal", { currency: currency }), type: "computed", scale: minorUnits(currency) ?? 2, width: 140, compute: (r) => (r.quantity && r.unit_price && /^\d/.test(r.quantity) ? (priceLine({ quantity: r.quantity, unit_price: r.unit_price, discount_pct: r.discount_pct || "0" }, currency)?.net ?? null) : null) },
          ] as GridColumn<PoRow>[])
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, bySku, products, catalogue.query.isPending, costsVisible, currency, deps],
  );

}

type LineProps = { po: PurchaseOrderDetail; readOnly: boolean; costsVisible: boolean };
type LineDraft = { version: number; rows: PoRow[] };
const draftsByClient = new WeakMap<QueryClient, Map<string, LineDraft>>();
function useLineDrafts() {
  const client = useQueryClient();
  let drafts = draftsByClient.get(client);
  if (!drafts) {
    drafts = new Map<string, LineDraft>();
    draftsByClient.set(client, drafts);
  }
  return drafts;
}

export function PoLines(props: LineProps) {
  const { data, isPending } = useMe();
  if (!props.readOnly && isPending) return <div aria-busy="true" className="h-32 animate-pulse bg-subtle" />;
  const id = !props.readOnly && data?.tenant?.id && data.user_id
    ? `po-lines:${data.tenant.id}:${data.user_id}:${props.po.id}:${props.costsVisible}`
    : "";
  return <OrderLinesEditor key={id || props.po.id} {...props} draftId={id} />;
}

function OrderLinesEditor({ po, readOnly, costsVisible, draftId }: LineProps & { draftId: string }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const issueText = useIssueText("purchasing");
  const errorText = useApiErrorText("purchasing");
  const toast = useToast();
  const update = useUpdatePurchaseOrder(po.id);
  const catalogue = useProducts({}, { limit: 200 });
  const byId = useMemo(() => new Map(catalogue.items.map((p) => [p.id, p])), [catalogue.items]);
  const skuOf = (id: string) => byId.get(id)?.sku ?? "";
  const initial = toPoRows(po.lines, skuOf);
  const [rows, setRows] = useState<PoRow[]>(initial);
  const [base, setBase] = useState<{ version: number; rows: PoRow[] }>({ version: po.version, rows: initial });
  const [seen, setSeen] = useState({ version: po.version, catalogue: catalogue.items.length });
  const [error, setError] = useState<string | null>(null);
  // The rows as they are now: a save whose refetch settles late must not replace rows edited meanwhile.
  const rowsRef = useRef(rows);
  useLayoutEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  const dirty = comparable(rows) !== comparable(base.rows);
  const lineDrafts = useLineDrafts();
  const restored = useRef(false);
  useEffect(() => {
    if (!draftId || restored.current) return;
    restored.current = true;
    const kept = lineDrafts.get(draftId) ?? takeSavedDraft<LineDraft>(draftId);
    if (kept && Number.isInteger(kept.version) && Array.isArray(kept.rows)
      && kept.rows.every((r) => r && typeof r.id === "string" && typeof r.quantity === "string"
        && typeof r.description === "string" && typeof r.unit_price === "string")
      && comparable(kept.rows) !== comparable(base.rows)) {
      queueMicrotask(() => {
        setRows(kept.rows);
      setBase((current) => ({ ...current, version: kept.version }));
      if (kept.version !== po.version) setError(t("lines.conflict"));
      });
    }
  }, [draftId, base, po.version, t, lineDrafts]);
  const snapshot = useMemo(() => draftId && dirty ? { version: base.version, rows } : null, [draftId, dirty, base.version, rows]);
  useUnsavedWork(draftId, snapshot);
  useEffect(() => {
    if (!draftId) return;
    if (snapshot) lineDrafts.set(draftId, snapshot);
    else lineDrafts.delete(draftId);
  }, [draftId, snapshot, lineDrafts]);
  function discardLines() {
    if (draftId) {
      lineDrafts.delete(draftId);
      takeSavedDraft(draftId);
    }
    setError(null);
    setRows(initial);
    setBase({ version: po.version, rows: initial });
  }

  if (po.version !== seen.version || catalogue.items.length !== seen.catalogue) {
    setSeen({ version: po.version, catalogue: catalogue.items.length });
    if (!dirty) {
      const next = toPoRows(po.lines, skuOf);
      setRows(next);
      setBase({ version: po.version, rows: next });
    }
  }

  const live = meaningful(rows);
  const issues = useMemo(() => validatePoGrid(toGrid(live), po.currency), [live, po.currency]);
  const issueByCell = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of issues) if (i.row >= 0 && !m.has(`${live[i.row]?.id}|${i.column}`)) m.set(`${live[i.row]?.id}|${i.column}`, issueText(i));
    return m;
  }, [issues, live, issueText]);
  const cell = (r: PoRow, c: string) => issueByCell.get(`${r.id}|${c}`) ?? null;

  const columns = usePoColumns(po.currency, costsVisible, cell, issueByCell);

  const totals = usePoTotals(po, costsVisible);

  const save = async () => {
    setError(null);
    const rowsAtSave = rowsRef.current;
    try {
      const saved = await update.mutateAsync({ body: { lines: toPoLinesIn(toGrid(live)) }, version: base.version });
      if (draftId) takeSavedDraft(draftId);
      const next = toPoRows(saved.lines, skuOf);
      setSeen({ version: saved.version, catalogue: catalogue.items.length });
      // mutateAsync settles after the post-save refetch: rows edited meanwhile stay as typed, and unsaved.
      if (rowsRef.current === rowsAtSave) setRows(next);
      setBase({ version: saved.version, rows: next });
      toast(t("lines.saved"), { tone: "ok" });
    } catch (err) {
      setError(isConflictError(err) ? t("lines.conflict") : errorText(err));
    }
  };

  useEffect(() => {
    if (readOnly || !dirty || issues.length) return;
    const on = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  });

  return (
    <div className="flex flex-col gap-3">
      <GridEditor label={t("lines.label")} columns={columns} rows={rows} onChange={setRows} newRow={blankPoRow} totals={totals} rowNoun={t("lines.line")} readOnly={readOnly} minRows={readOnly ? 0 : 2} />
      {error && (
        <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
          {error}
        </p>
      )}
      {readOnly ? (
        <p className="m-0 text-[12.5px] text-ink-4">{lt(po.status === "draft" ? "lines.readOnlyRole" : "lines.readOnlyIssued")}</p>
      ) : (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-card border border-hairline bg-panel/95 px-3 py-2 shadow-raise backdrop-blur max-md:bottom-[calc(124px+env(safe-area-inset-bottom))]">
          <span className="text-[12.5px] text-ink-4">{dirty ? (issues.length ? t("lines.fixFirst", { count: issues.length }) : t("lines.unsaved")) : t("lines.hint")}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" disabled={!dirty || update.isPending} onClick={discardLines}>
              {t("lines.discard")}
            </Button>
            <Button size="sm" variant="primary" disabled={!dirty || issues.length > 0} loading={update.isPending} onClick={() => void save()} aria-keyshortcuts="Meta+Enter">
              {t("lines.save")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
