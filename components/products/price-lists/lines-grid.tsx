"use client";

// PRL-02 lines grid (GridEditor, plan §5.6): product, price, packing, unit, MOQ, quantity breaks, notes.
import { useQueries } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GridEditor, type GridColumn, type GridRow as EditorRow, type PickerOption } from "@/components/patterns";
import { useFormDraft } from "@/components/ai";
import { Button, Dialog, useToast } from "@/components/ui";
import { useUiT } from "@/components/ui/i18n";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { useUnsavedWork } from "@/components/shell/system-banners";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { formatDecimal } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { productKeys, productsApi, UnitConverter, type PackingRead, type ProductRead, type ProductUnitsRead } from "@/lib/api/products";
import { useProducts } from "@/lib/api/products/hooks";
import { toGridRows, validateGrid, type GridRow, type PriceListDetail } from "@/lib/api/price-lists";
import { useSavePriceListLines } from "@/lib/api/price-lists/hooks";
import { useUnitReference } from "../packing-context";
import { applyPriceListLines, isGridDraftPath, priceListLinesCurrent } from "./draft-adapter";
import { useApiErrorText, useIssueText, usePermSet } from "../shared";

export interface PlRow extends EditorRow {
  product_id: string | null;
  sku: string;
  product_name: string;
  product_archived: boolean;
  packing_id: string;
  unit: string;
  moq: string;
  unit_price: string;
  breaks: string;
  notes: string;
}

let seq = 0;
export const blankPlRow = (): PlRow => ({ id: `new_${Date.now().toString(36)}_${seq++}`, product_id: null, sku: "", product_name: "", product_archived: false, packing_id: "", unit: "", moq: "", unit_price: "", breaks: "", notes: "" });

/** "500=1.35; 1000=1.30" ⇄ breaks. */
export function formatBreaks(breaks: { min_quantity: string; unit_price: string }[]): string {
  return breaks.map((b) => `${b.min_quantity}=${b.unit_price}`).join("; ");
}
export function parseBreaks(text: string): { min_quantity: string; unit_price: string }[] | null {
  const parts = text.split(/[;\n]/).map((s) => s.trim()).filter(Boolean);
  const out: { min_quantity: string; unit_price: string }[] = [];
  for (const p of parts) {
    const m = /^([\d.,\s]+)\s*(?:=|@|:|→|->)\s*([\d.,\s]+)$/.exec(p);
    if (!m) return null;
    out.push({ min_quantity: m[1].replace(/[\s,]/g, ""), unit_price: m[2].replace(/[\s,]/g, "") });
  }
  return out;
}

export function toPlRows(detail: PriceListDetail): PlRow[] {
  return toGridRows(detail.lines).map((r) => ({ id: r.key, product_id: r.product_id, sku: r.sku, product_name: r.product_name, product_archived: r.product_archived, packing_id: r.packing_id ?? "", unit: r.unit, moq: r.moq, unit_price: r.unit_price, breaks: formatBreaks(r.breaks), notes: r.notes }));
}

export function fromPlRows(rows: readonly PlRow[]): GridRow[] {
  return rows.map((r) => ({ key: r.id, product_id: r.product_id, sku: r.sku, product_name: r.product_name, product_archived: r.product_archived, packing_id: r.packing_id || null, packing_name: null, unit: r.unit, moq: r.moq, unit_price: r.unit_price, breaks: parseBreaks(r.breaks) ?? [], notes: r.notes }));
}

/**
 * Facts the grid validates against: every product, each line product's units and packings. Archived ones are asked
 * for only by people who may see them (`records:archived`, the workspace admins): the backend answers 403 to anyone
 * else, and that was the viewer's 403 on GET /products and /products/{id}/packings (FE #432).
 */
function useGridFacts(productIds: string[], withArchived: boolean, ready: boolean) {
  const ref = useUnitReference();
  const catalogue = useProducts(withArchived ? { include_archived: true } : {}, { limit: 200, enabled: ready });
  const ids = useMemo(() => [...new Set(productIds)].sort(), [productIds]);
  const units = useQueries({ queries: ids.map((id) => ({ queryKey: productKeys.units(id), queryFn: ({ signal }: { signal: AbortSignal }) => productsApi().units(id, signal), staleTime: 60_000, enabled: ready })) });
  const packings = useQueries({ queries: ids.map((id) => ({ queryKey: productKeys.packings(id, withArchived), queryFn: ({ signal }: { signal: AbortSignal }) => productsApi().packings(id, withArchived, signal), staleTime: 60_000, enabled: ready })) });
  const loaded = ready && !catalogue.query.isPending && !units.some((q) => q.isPending) && !packings.some((q) => q.isPending);
  const unitsKey = units.map((u) => u.dataUpdatedAt).join(",");
  const packKey = packings.map((u) => u.dataUpdatedAt).join(",");
  return useMemo(() => {
    const products = new Map<string, ProductRead>(catalogue.items.map((p) => [p.id, p]));
    const bySku = new Map<string, ProductRead>(catalogue.items.map((p) => [p.sku.toLowerCase(), p]));
    const unitsById = new Map<string, ProductUnitsRead>();
    ids.forEach((id, i) => units[i]?.data && unitsById.set(id, units[i].data!));
    const packingList: PackingRead[] = packings.flatMap((q) => q.data ?? []);
    const packingById = new Map(packingList.map((k) => [k.id, k]));
    const converter = (id: string) => {
      const p = products.get(id);
      const u = unitsById.get(id);
      return UnitConverter.of(u?.base_unit ?? p?.unit ?? "", (u?.conversions ?? []).map((c) => ({ unit: c.unit, factor: c.factor })), ref.facts);
    };
    return { ready: loaded, products, bySku, unitsById, packingList, packingById, converter, catalogue: catalogue.items };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogue.items, loaded, ids, unitsKey, packKey, ref.facts]);
}

export function LinesGrid({ detail, readOnly, onDirtyChange }: { detail: PriceListDetail; readOnly: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const t = useT("products");
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const toast = useToast();
  const save = useSavePriceListLines(detail.id);
  const [rows, setRows] = useState<PlRow[]>(() => toPlRows(detail));
  const [base, setBase] = useState<{ version: number; rows: PlRow[] }>(() => ({ version: detail.version, rows: toPlRows(detail) }));
  const [serverError, setServerError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [seenVersion, setSeenVersion] = useState(detail.version);
  const ui = useUiT();
  const outcome = useDraftOutcome();
  // Prices a draft read from the source (row id -> the drafted price): marked until the person retypes them.
  const [sourced, setSourced] = useState<Record<string, string>>({});
  // The rows as they are now: a save whose refetch settles late must not replace rows edited meanwhile.
  const rowsRef = useRef(rows);
  useLayoutEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const productIds = useMemo(() => rows.map((r) => r.product_id).filter((x): x is string => !!x), [rows]);
  // Wait for /me: before it, an admin would ask once without archived and again with (FE #432).
  const { perms, ready } = usePermSet();
  const facts = useGridFacts(productIds, perms.has("records:archived"), ready);

  const dirty = JSON.stringify(rows.filter((r) => r.product_id || r.unit_price)) !== JSON.stringify(base.rows);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  useUnsavedWork(`price-list-${detail.id}`, dirty ? rows : null);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // A newer version arrived (someone else saved, or our own save): take it when we have nothing unsaved.
  if (detail.version !== seenVersion) {
    setSeenVersion(detail.version);
    if (!dirty) {
      const next = toPlRows(detail);
      setRows(next);
      setBase({ version: detail.version, rows: next });
    }
  }

  // The source and review dialogs render beside the grid. The button follows the kinds list, not the saving permission.
  const draft = useFormDraft({
    kind: "price_list",
    outcome,
    only: isGridDraftPath,
    current: () => priceListLinesCurrent(detail.currency),
    apply: (picked) => {
      const r = applyPriceListLines(rows, picked, facts.products, blankPlRow);
      setRows(r.rows);
      setSourced((prev) => ({ ...prev, ...r.sourced }));
      return r.applied;
    },
  });
  const stillSourced = rows.some((r) => sourced[r.id] !== undefined && sourced[r.id] === r.unit_price);

  const live = useMemo(() => rows.filter((r) => r.product_id || r.unit_price.trim() || r.sku), [rows]);
  const issues = useMemo(() => {
    if (!facts.ready) return [];
    const grid = fromPlRows(live);
    const out = validateGrid(grid, {
      product: (id) => {
        const p = facts.products.get(id);
        if (p) return { archived: !!p.archived_at, converter: facts.converter(id), sku: p.sku };
        // Not in the catalogue because this role can't list archived products: a line that says it is archived is archived, not unknown.
        const line = live.find((r) => r.product_id === id && r.product_archived);
        return line ? { archived: true, converter: facts.converter(id), sku: line.sku } : undefined;
      },
      packing: (id) => {
        const k = facts.packingById.get(id);
        return k ? { product_id: k.product_id, archived: !!k.archived_at } : undefined;
      },
    });
    live.forEach((r, row) => {
      if (r.breaks.trim() && !parseBreaks(r.breaks)) out.push({ row, column: "breaks", code: "breaks_format", field: "breaks" });
    });
    return out;
  }, [live, facts]);
  const issueByCell = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of issues) {
      const col = i.column.startsWith("breaks") ? "breaks" : i.column;
      const k = `${live[i.row]?.id}|${col}`;
      if (!m.has(k)) m.set(k, issueText(i));
    }
    return m;
  }, [issues, live, issueText]);
  const cellIssue = (row: PlRow, col: string) => issueByCell.get(`${row.id}|${col}`) ?? null;

  const packingOptions = useMemo(
    () => [{ value: "", label: t("grid.noPacking") }, ...facts.packingList.filter((k) => !k.archived_at).map((k) => ({ value: k.id, label: `${facts.products.get(k.product_id)?.sku ?? ""} · ${k.name}` }))],
    [facts, t],
  );

  const columns = useMemo<GridColumn<PlRow>[]>(
    () => [
      {
        key: "product_id",
        header: t("grid.product"),
        type: "picker",
        width: 240,
        required: true,
        placeholder: t("grid.pickProduct"),
        aliases: ["sku", "product", "item", "code", "artikel", "product code"],
        picker: {
          search: async (q) =>
            facts.catalogue
              .filter((p) => !p.archived_at && `${p.sku} ${p.name}`.toLowerCase().includes(q.toLowerCase()))
              .slice(0, 30)
              .map<PickerOption>((p) => ({ value: p.id, label: `${p.sku} · ${p.name}`, hint: p.unit, data: p })),
          onPick: (_row, o) => {
            const p = o.data as ProductRead;
            return { product_id: p.id, sku: p.sku, product_name: p.name, product_archived: !!p.archived_at, unit: p.unit, packing_id: "" };
          },
          copySelection: (source, target) => ({ sku: source.sku, product_name: source.product_name, product_archived: source.product_archived, packing_id: source.product_id === target.product_id ? target.packing_id : "" }),
          resolve: (text) => {
            const p = facts.bySku.get(text.trim().toLowerCase());
            return p ? { value: p.id, label: p.sku, data: p } : null;
          },
          display: (r) => (r.product_id && r.sku ? `${r.sku}${r.product_archived ? ` (${t("grid.archived")})` : ""} · ${r.product_name}` : r.product_id ? r.product_name || r.product_id : r.sku),
        },
        validate: (_v, r) => cellIssue(r, "product"),
      },
      { key: "unit_price", header: t("grid.price", { currency: detail.currency }), type: "decimal", scale: 4, width: 130, required: true, min: "0", aliases: ["price", "unit price", "rate", "preis", "precio"], validate: (_v, r) => cellIssue(r, "unit_price") },
      { key: "packing_id", header: t("grid.packing"), type: "select", width: 190, options: packingOptions, aliases: ["packing", "pack"], validate: (_v, r) => cellIssue(r, "packing") },
      { key: "unit", header: t("grid.unit"), type: "text", width: 80, aliases: ["unit", "uom"], validate: (_v, r) => cellIssue(r, "unit") },
      { key: "moq", header: t("grid.moq"), type: "decimal", scale: 3, width: 100, min: "0", aliases: ["moq", "minimum"], validate: (_v, r) => cellIssue(r, "moq") },
      { key: "breaks", header: t("grid.breaks"), type: "text", width: 180, placeholder: "500=1.35; 1000=1.30", aliases: ["breaks", "quantity breaks"], validate: (_v, r) => cellIssue(r, "breaks") },
      { key: "notes", header: t("grid.notes"), type: "text", width: 160, aliases: ["notes", "remarks"] },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, facts, packingOptions, detail.currency, issueByCell],
  );

  const totals = (rs: PlRow[]) => {
    const priced = rs.filter((r) => r.product_id && r.unit_price && /^\d+(\.\d+)?$/.test(r.unit_price));
    const prices = priced.map((r) => r.unit_price).sort((a, b) => Number(a) - Number(b));
    const products = new Set(priced.map((r) => r.product_id)).size;
    return [
      { label: t("grid.lines"), value: String(rs.filter((r) => r.product_id).length) },
      { label: t("grid.products"), value: String(products) },
      ...(prices.length ? [{ label: t("grid.range"), value: `${formatDecimal(prices[0], Math.min(4, Math.max(2, (prices[0].split(".")[1] ?? "").length)))} – ${formatDecimal(prices[prices.length - 1], Math.min(4, Math.max(2, (prices[prices.length - 1].split(".")[1] ?? "").length)))} ${detail.currency}`, emphasis: true }] : []),
    ];
  };

  const doSave = async (version: number) => {
    setServerError(null);
    // The rows as they are at this moment ("Keep mine" read the latest version first): what is sent is what is compared later.
    const rowsAtSave = rowsRef.current;
    const clean = rowsAtSave.filter((r) => r.product_id || r.unit_price.trim());
    try {
      const saved = await save.mutateAsync({ rows: fromPlRows(clean), version });
      const next = toPlRows(saved);
      setSeenVersion(saved.version);
      setBase({ version: saved.version, rows: next });
      // mutateAsync settles after the post-save refetch: rows edited meanwhile stay as typed, and unsaved.
      const untouched = rowsRef.current === rowsAtSave;
      if (untouched) setRows(next);
      outcome.saved({ lines: clean.map((r) => ({ product_id: r.product_id, unit: r.unit, moq: r.moq, unit_price: r.unit_price })) });
      if (untouched) setSourced({});
      toast(t("grid.saved", { count: saved.line_count }), { tone: "ok" });
    } catch (err) {
      if (isConflictError(err)) return setConflict(true);
      const pos = isApiError(err) ? (err.problem.details as { position?: number } | null)?.position : undefined;
      setServerError(pos !== undefined ? t("grid.rowError", { row: pos + 1, message: errorText(err) }) : errorText(err));
    }
  };

  const errorCount = issues.length;

  return (
    <div className="flex flex-col gap-3">
      {!readOnly && draft.available && (
        <Button variant="ai" size="sm" className="max-md:min-h-11 max-md:w-full md:self-start" onClick={draft.open} loading={draft.pending}>
          {ui("ai.draft.button")}
        </Button>
      )}
      {draft.element}
      {!facts.ready && !dirty && rows.some((r) => r.packing_id) ? (
        <div role="status" aria-busy="true" className="skeleton h-32 rounded-card">
          <span className="sr-only">{ui("combobox.loading")}</span>
        </div>
      ) : (
        <GridEditor label={t("grid.label")} columns={columns} rows={rows} onChange={setRows} newRow={blankPlRow} totals={totals} rowNoun={t("grid.line")} readOnly={readOnly} minRows={readOnly ? 0 : 3} />
      )}
      {stillSourced && (
        <p role="note" data-testid="price-list-from-source" className="m-0 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">
          {ui("ai.draft.fromSourceNote")}
        </p>
      )}
      {serverError && (
        <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
          {serverError}
        </p>
      )}
      {!readOnly && (
        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-2 rounded-card border border-hairline bg-panel/95 px-3 py-2 shadow-raise backdrop-blur max-md:bottom-[calc(124px+env(safe-area-inset-bottom))]">
          <span className="text-[12.5px] text-ink-4">{dirty ? (errorCount ? t("grid.fixFirst", { count: errorCount }) : t("grid.unsaved")) : t("grid.pasteHint")}</span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={!dirty || save.isPending}
              onClick={() => {
                setRows(base.rows);
                setSourced({});
                outcome.discarded();
              }}
            >
              {t("grid.discard")}
            </Button>
            <Button size="sm" variant="primary" disabled={!facts.ready || !dirty || errorCount > 0} loading={save.isPending} onClick={() => void doSave(base.version)} aria-keyshortcuts="Meta+Enter">
              {t("grid.save")}
            </Button>
          </div>
        </div>
      )}
      <SaveShortcut enabled={facts.ready && !readOnly && dirty && errorCount === 0} onSave={() => void doSave(base.version)} />
      {conflict && (
        <Dialog
          open
          onClose={() => setConflict(false)}
          title={t("grid.conflictTitle")}
          description={t("grid.conflictBody")}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setConflict(false);
                  const next = toPlRows(detail);
                  setRows(next);
                  setBase({ version: detail.version, rows: next });
                }}
              >
                {t("grid.takeTheirs")}
              </Button>
              <Button
                variant="primary"
                onClick={async () => {
                  setConflict(false);
                  const latest = await (await import("@/lib/api/price-lists")).priceListsApi().get(detail.id);
                  await doSave(latest.version);
                }}
              >
                {t("grid.keepMine")}
              </Button>
            </>
          }
        >
          <p className="m-0 px-5 py-4 text-[13px] text-ink-3">{t("grid.conflictHint")}</p>
        </Dialog>
      )}
    </div>
  );
}

/** ⌘Enter saves the grid from anywhere on the page. */
function SaveShortcut({ enabled, onSave }: { enabled: boolean; onSave: () => void }) {
  useEffect(() => {
    if (!enabled) return;
    const on = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
        e.preventDefault();
        onSave();
      }
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [enabled, onSave]);
  return null;
}
