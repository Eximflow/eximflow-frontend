"use client";

// QUO-02 Quotation editor body — terms, priced lines in the GridEditor (plan §5.6), charges by Incoterm, the running
// total exactly as the server will store it, autosaved with If-Match (412 → keep mine / take theirs).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { GridEditor, Banner, type GridColumn as PGridColumn, type GridRow, type PickerOption } from "@/components/patterns";
import { Button, CurrencyPicker, DateInput, MoneyText, NumberInput, Segmented, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { useShortcut } from "@/components/shell/shortcuts";
import { useUnsavedWork } from "@/components/shell/system-banners";
import { INCOTERM_CODES, chargeRules, priceLine, validateIncoterm, type Quotation, type QuotationUpdate } from "@/lib/api/sales";
import { productBySkuSync, searchProducts, directorySku, supplierName } from "@/lib/api/sales/directory";
import { emptyGridRow, isBlankRow, liveTotals, parseNumberCell, rowsFromLines, termsFrom, updateBody, validateRow, type QuoteGridRow, type QuoteTerms } from "@/lib/api/quotations/logic";
import { quotationsApi, useUpdateQuotation } from "@/lib/api/quotations";
import { minorUnits } from "@/lib/api/sales/currency";
import { formatMoney } from "@/lib/format";
import { mergeEditor } from "./merge-editor";
import { useSalesT } from "../shared";

export type QRow = QuoteGridRow & GridRow;
export interface QuoteHeader {
  incoterm_place: string;
  payment_terms: string;
  valid_until: string;
  notes: string;
}

export interface EditorState {
  rows: QRow[];
  terms: QuoteTerms;
  header: QuoteHeader;
}

const withId = (r: QuoteGridRow): QRow => ({ ...r, id: r.key }) as QRow;
export const blankRow = (): QRow => withId(emptyGridRow());

export function editorStateFrom(q: Quotation): EditorState {
  return {
    rows: rowsFromLines(q.lines).map((r) => withId({ ...r, hs_code: undefined })),
    terms: termsFrom(q),
    header: { incoterm_place: q.incoterm_place ?? "", payment_terms: q.payment_terms ?? "", valid_until: q.valid_until ?? "", notes: q.notes ?? "" },
  };
}

export type SaveStatus = { kind: "saved"; at: number } | { kind: "dirty" } | { kind: "saving" } | { kind: "invalid"; count: number } | { kind: "error"; message: string } | { kind: "conflict" } | { kind: "paused" };

export function QuoteEditor({
  q,
  editable,
  costsVisible,
  state,
  setState,
  onStatus,
  autosavePaused,
  onResumeAutosave,
  onSaved,
}: {
  q: Quotation;
  editable: boolean;
  costsVisible: boolean;
  state: EditorState;
  setState: (s: EditorState | ((s: EditorState) => EditorState)) => void;
  onStatus: (s: SaveStatus) => void;
  /** After "Draft with AI" the person saves themselves: nothing saves itself. */
  autosavePaused: boolean;
  onResumeAutosave: () => void;
  /** After a save succeeded, with the body that was sent. */
  onSaved?: (body: QuotationUpdate) => void;
}) {
  const t = useSalesT();
  const toast = useToast();
  const errorText = useErrorText();
  const update = useUpdateQuotation(q.id);
  const version = useRef(q.version);
  const [status, setStatus] = useState<SaveStatus>(() => ({ kind: "saved", at: Date.now() }));
  const baseline = useRef(state);
  const [conflict, setConflict] = useState<{ version: number; base: EditorState; latest: EditorState } | null>(null);
  const resolution = conflict && mergeEditor(conflict.base, state, conflict.latest, t, costsVisible);
  const [locallyEdited, setDirty] = useState(false);
  // Applying AI fields replaces parent state without triggering the editor's input handlers.
  const dirty = locallyEdited || autosavePaused;
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);
  const currency = state.terms.currency;
  const digits = minorUnits(currency) ?? 2;

  const errorCount = useMemo(() => state.rows.filter((r) => !isBlankRow(r)).reduce((n, r) => n + Object.keys(validateRow(r)).length, 0), [state.rows]);
  const totals = useMemo(() => liveTotals(state.rows, state.terms), [state.rows, state.terms]);
  const rules = chargeRules(state.terms.incoterm);
  const placeIssue = state.terms.incoterm ? validateIncoterm(state.terms.incoterm, state.header.incoterm_place || null)[0] : null;

  // What the save line says: a paused or invalid editor says so before anything is sent.
  const shown: SaveStatus = !dirty || status.kind === "saving" || status.kind === "conflict" || status.kind === "error" ? status : autosavePaused ? { kind: "paused" } : errorCount ? { kind: "invalid", count: errorCount } : status;
  useEffect(() => onStatus(shown), [shown.kind, onStatus]); // eslint-disable-line react-hooks/exhaustive-deps -- by kind

  const save = useCallback(
    async (force = false) => {
      const s = stateRef.current;
      const errors = s.rows.filter((r) => !isBlankRow(r)).reduce((n, r) => n + Object.keys(validateRow(r)).length, 0);
      if (errors) {
        setStatus({ kind: "invalid", count: errors });
        return false;
      }
      setStatus({ kind: "saving" });
      try {
        const body = updateBody(s.rows, s.terms, { incoterm_place: s.header.incoterm_place || null, payment_terms: s.header.payment_terms || null, valid_until: s.header.valid_until || null, notes: s.header.notes || null }, { includeCosts: costsVisible });
        const saved = await update.mutateAsync({ body, version: version.current });
        version.current = saved.version;
        baseline.current = s;
        onSaved?.(body);
        // mutateAsync settles after the post-save refetch: an edit made meanwhile stays unsaved (and autosaves next).
        if (stateRef.current === s) {
          setDirty(false);
          setStatus({ kind: "saved", at: Date.now() });
        } else setStatus({ kind: "dirty" });
        if (force) onResumeAutosave();
        return true;
      } catch (err) {
        if (isApiError(err, "precondition_failed")) {
          try {
            const latest = await quotationsApi.get(q.id);
            setConflict({ version: latest.version, base: baseline.current, latest: editorStateFrom(latest) });
            setStatus({ kind: "conflict" });
          } catch (readError) {
            setStatus({ kind: "error", message: errorText(readError) });
          }
        } else setStatus({ kind: "error", message: errorText(err) });
        return false;
      }
    },
    [costsVisible, errorText, onResumeAutosave, onSaved, q.id, update],
  );

  // Autosave: 1.2 s after the last change, when every cell is valid and nothing waits for review.
  useEffect(() => {
    if (!editable || !dirty || autosavePaused || errorCount || conflict || update.isPending) return;
    const timer = setTimeout(() => void save(), 1200);
    return () => clearTimeout(timer);
  }, [state, editable, dirty, errorCount, autosavePaused, conflict, save, update.isPending]);

  useUnsavedWork(`quotation-${q.id}`, dirty ? state : null);
  useShortcut(editable ? { id: "quotation-save-s", keys: "mod+s", group: "records", label: t("quotation.saveNow"), allowInInput: true, run: (e) => (e?.preventDefault(), void save(true)) } : null);
  useShortcut(editable ? { id: "quotation-save", keys: "mod+enter", group: "records", label: t("quotation.saveNow"), hidden: true, allowInInput: true, run: () => void save(true) } : null);

  const change = (fn: (s: EditorState) => EditorState) => {
    setDirty(true);
    setStatus({ kind: "dirty" });
    setState(fn);
  };
  const setTerms = (patch: Partial<QuoteTerms>) => change((s) => ({ ...s, terms: { ...s.terms, ...patch } }));
  const setHeader = (patch: Partial<QuoteHeader>) => change((s) => ({ ...s, header: { ...s.header, ...patch } }));
  const terms = state.terms;

  // A product pick fills the line, then the price list answers for this buyer, quantity and Incoterm.
  const lookupPrice = useCallback(
    async (rowId: string, productId: string, qty: string, unit: string) => {
      try {
        const r = await quotationsApi.lookupPrice({ product: productId, buyer: q.customer_id, qty: parseNumberCell(qty) ?? undefined, unit: unit || undefined, currency: terms.currency, incoterm: terms.incoterm ?? undefined });
        if (!r.found || !r.match) return;
        // A late suggestion must neither overwrite an edit nor dirty a saved quote.
        const current = stateRef.current;
        const target = current.rows.find((row) => row.id === rowId);
        if (!target || target.product_id !== productId || target.unit_price.trim() || target.quantity !== qty || target.unit !== unit) return;
        if (current.terms.currency !== terms.currency || current.terms.incoterm !== terms.incoterm) return;
        setDirty(true);
        setState((st) => ({ ...st, rows: st.rows.map((row) => (row === target ? ({ ...row, unit_price: r.match!.unit_price, price_source: "price_list", price_source_ref: r.match!.source_ref } as QRow) : row)) }));
        toast(t("quotation.priceFound", { ref: r.match.price_list_ref }), { tone: "info" });
      } catch {
        /* no price: the person types it */
      }
    },
    [q.customer_id, t, toast, terms.currency, terms.incoterm, setState],
  );

  const columns = useMemo<PGridColumn<QRow>[]>(() => {
    const cols: PGridColumn<QRow>[] = [
      {
        key: "product_id",
        header: t("fields.product"),
        type: "picker",
        width: 112,
        placeholder: t("quotation.pickProduct"),
        aliases: ["sku", "item code", "product code", "code"],
        picker: {
          search: async (text) =>
            (await searchProducts(text)).map<PickerOption>((p) => ({ value: p.id, label: `${p.sku} · ${p.name}`, hint: [p.hs_code ? `HS ${p.hs_code}` : null, p.unit].filter(Boolean).join(" · "), data: p })),
          onPick: (row, o) => {
            const p = o.data as { id: string; name: string; unit: string; packing: string | null; hs_code: string | null };
            if (!row.unit_price.trim()) void lookupPrice(row.id, p.id, row.quantity, row.unit || p.unit);
            return { product_id: p.id, description: row.description || p.name, unit: row.unit || p.unit, packing: row.packing || p.packing || "", hs_code: p.hs_code ?? undefined } as Partial<QRow>;
          },
          copySelection: (source) => ({ hs_code: source.hs_code }),
          resolve: (text) => {
            const p = productBySkuSync(text);
            return p ? { value: p.id, label: p.sku, data: p } : null;
          },
          display: (row) => directorySku(row.product_id) ?? (row.product_id ? t("quotation.linked") : ""),
        },
      },
      { key: "description", header: t("fields.description"), type: "text", width: 164, aliases: ["desc", "description", "goods", "item description"], validate: (_v, row) => validateRow(row).description ?? null },
      { key: "quantity", header: t("fields.quantity"), type: "decimal", scale: 3, width: 96, required: true, min: "0.001", aliases: ["qty", "quantity", "menge", "cantidad", "pcs"], total: true },
      { key: "unit", header: t("fields.unit"), type: "text", width: 58, required: true, aliases: ["uom", "unit"] },
      { key: "unit_price", header: t("quotation.unitPriceIn", { currency }), type: "decimal", scale: 4, width: 112, aliases: ["price", "rate", "unit price", "preis"], validate: (_v, row) => validateRow(row).unit_price ?? null },
      { key: "discount_pct", header: t("fields.discountPct"), type: "decimal", scale: 2, width: 84, unit: "%", aliases: ["disc", "discount"], validate: (_v, row) => validateRow(row).discount_pct ?? null },
      {
        key: "line_total",
        header: t("quotation.lineTotalIn", { currency }),
        type: "computed",
        scale: digits,
        width: 118,
        compute: (row) => {
          try {
            const r = priceLine({ quantity: parseNumberCell(row.quantity) ?? "0", unit_price: parseNumberCell(row.unit_price), discount_pct: parseNumberCell(row.discount_pct) ?? "0" }, currency);
            return r ? r.net.toFixed(digits) : null;
          } catch {
            return null;
          }
        },
      },
      // Keep the price columns in view beside the rail.
      { key: "packing", header: t("fields.packing"), type: "text", width: 110, aliases: ["packing", "pack"] },
      ...(costsVisible ? [{ key: "unit_cost", header: t("quotation.unitCostIn", { currency }), type: "decimal", scale: 4, width: 108, aliases: ["cost", "unit cost"], validate: (_v, row) => validateRow(row).unit_cost ?? null } satisfies PGridColumn<QRow>] : []),
    ];
    return cols;
  }, [t, currency, digits, costsVisible, lookupPrice]);

  const a = totals.amounts;
  const money = (v: string | null | undefined) => (v ? <MoneyText amount={v} currency={currency} size="sm" /> : <span className="text-ink-5">—</span>);
  const insuranceMode = state.terms.insurance_rate_pct ? "rate" : state.terms.insurance_amount ? "amount" : rules.insurance === "required" ? "rate" : "amount";
  const [insMode, setInsMode] = useState<"rate" | "amount">(insuranceMode);
  const [discMode, setDiscMode] = useState<"pct" | "amount">(state.terms.discount_amount ? "amount" : "pct");

  const resolve = (next: EditorState) => {
    if (!conflict) return;
    version.current = conflict.version;
    baseline.current = conflict.latest;
    stateRef.current = next;
    setState(next);
    setInsMode(next.terms.insurance_rate_pct || (!next.terms.insurance_amount && chargeRules(next.terms.incoterm).insurance === "required") ? "rate" : "amount");
    setDiscMode(next.terms.discount_amount ? "amount" : "pct");
    setConflict(null);
  };

  return (
    <div className="flex flex-col gap-5" data-testid="quote-editor">
      {conflict && resolution && (
        <Banner
          tone="warn"
          action={
            <span className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  resolve(resolution.state);
                  void save(true);
                }}
              >
                {t("conflict.keepMine")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  resolve(conflict.latest);
                  onResumeAutosave();
                  setDirty(false);
                  setStatus({ kind: "saved", at: Date.now() });
                }}
              >
                {t("conflict.takeTheirs")}
              </Button>
            </span>
          }
        >
          {t("conflict.quotation", { version: conflict.version })}
          {resolution.differences.length > 0 && (
            <table className="mt-2 w-full table-fixed text-start [overflow-wrap:anywhere]">
              <thead><tr><th /><th>{t("conflict.keepMine")}</th><th>{t("conflict.takeTheirs")}</th></tr></thead>
              <tbody>
                {resolution.differences.map(({ label, mine, theirs }, i) => (
                  <tr key={i}>
                    <th scope="row" className="text-start">{label}</th>
                    <td className="whitespace-pre-wrap">{mine || "—"}</td>
                    <td className="whitespace-pre-wrap">{theirs || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Banner>
      )}
      {autosavePaused && dirty && editable && (
        <Banner
          tone="info"
          action={
            <Button size="sm" variant="primary" onClick={() => void save(true)} loading={shown.kind === "saving"}>
              {t("quotation.saveNow")}
            </Button>
          }
        >
          {t("ai.draftApplied")}
        </Banner>
      )}

      <GridEditor
        label={t("fields.lines")}
        columns={columns}
        rows={state.rows}
        onChange={(rows) => change((s) => ({ ...s, rows: rows.map((r) => (r.price_source === "price_list" && s.rows.find((x) => x.id === r.id)?.unit_price !== r.unit_price ? ({ ...r, price_source: "manual", price_source_ref: null } as QRow) : r)) }))}
        newRow={blankRow}
        rowNoun={t("quotation.line")}
        readOnly={!editable}
        minRows={editable ? 3 : 0}
        totals={() => [
          { label: t("fields.subtotal"), value: a?.subtotal_amount ? formatMoney({ amount: a.subtotal_amount, currency }, { display: "code" }) : "—", emphasis: true },
          ...(totals.missingText && totals.missingText !== "lines" ? [{ label: t("quotation.stillMissing"), value: totals.missingText }] : []),
        ]}
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-labelledby="quote-terms" className="flex flex-col gap-4 rounded-card border border-hairline bg-panel p-4 md:p-5">
          <h2 id="quote-terms" className="m-0 text-[14px] font-semibold">
            {t("enquiry.terms")}
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            <CurrencyPicker label={t("fields.currency")} value={currency} onChange={(v) => setTerms({ currency: v })} disabled={!editable} />
            <Select label={t("fields.incoterm")} value={state.terms.incoterm ?? ""} onChange={(v) => setTerms({ incoterm: (v || null) as QuoteTerms["incoterm"] })} options={INCOTERM_CODES.map((c) => ({ value: c, label: c }))} disabled={!editable} />
            <TextInput label={t("fields.namedPlace")} value={state.header.incoterm_place} onChange={(v) => setHeader({ incoterm_place: v })} disabled={!editable} error={placeIssue && placeIssue.code === "incoterm_place_required" ? placeIssue.message : undefined} placeholder={t("enquiry.namedPlaceHint")} />
            <TextInput className="sm:col-span-2" label={t("fields.paymentTerms")} value={state.header.payment_terms} onChange={(v) => setHeader({ payment_terms: v })} disabled={!editable} />
            <DateInput label={t("fields.validUntil")} value={state.header.valid_until || null} onChange={(v) => setHeader({ valid_until: v ?? "" })} disabled={!editable} />
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-line-soft pt-4 sm:grid-cols-2">
            {rules.freight === "forbidden" ? (
              <p className="m-0 self-end text-[12.5px] text-ink-4">{t("quotation.freightNotPart", { incoterm: state.terms.incoterm ?? "" })}</p>
            ) : (
              <NumberInput label={t("fields.freight")} required={rules.freight === "required"} value={state.terms.freight_amount} onChange={(v) => setTerms({ freight_amount: v })} scale={digits} min="0" suffix={currency} disabled={!editable} />
            )}
            {rules.insurance === "forbidden" ? (
              <p className="m-0 self-end text-[12.5px] text-ink-4">{t("quotation.insuranceNotPart", { incoterm: state.terms.incoterm ?? "" })}</p>
            ) : (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-ink-2">
                    {t("fields.insurance")}
                    {rules.insurance === "required" && <span className="ms-1 text-block-ink">*</span>}
                  </span>
                  <Segmented
                    size="sm"
                    label={t("fields.insurance")}
                    value={insMode}
                    onChange={(m) => {
                      setInsMode(m);
                      setTerms(m === "rate" ? { insurance_amount: "" } : { insurance_rate_pct: "" });
                    }}
                    items={[
                      { key: "rate", label: t("quotation.byRate"), disabled: !editable },
                      { key: "amount", label: t("quotation.byAmount"), disabled: !editable },
                    ]}
                  />
                </div>
                {insMode === "rate" ? (
                  <div className="grid grid-cols-2 gap-3">
                    <NumberInput label={t("fields.insuranceRate")} labelHidden value={state.terms.insurance_rate_pct} onChange={(v) => setTerms({ insurance_rate_pct: v })} scale={4} min="0" suffix="%" disabled={!editable} placeholder="0.15" />
                    <NumberInput label={t("fields.insuranceCover")} value={state.terms.insurance_cover_pct} onChange={(v) => setTerms({ insurance_cover_pct: v })} scale={2} min="100" suffix={t("quotation.coverSuffix")} disabled={!editable} />
                  </div>
                ) : (
                  <NumberInput label={t("fields.insurance")} labelHidden value={state.terms.insurance_amount} onChange={(v) => setTerms({ insurance_amount: v })} scale={digits} min="0" suffix={currency} disabled={!editable} />
                )}
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-ink-2">{t("fields.discount")}</span>
                <Segmented
                  size="sm"
                  label={t("fields.discount")}
                  value={discMode}
                  onChange={(m) => {
                    setDiscMode(m);
                    setTerms({ discount_pct: "", discount_amount: "" });
                  }}
                  items={[
                    { key: "pct", label: "%", disabled: !editable },
                    { key: "amount", label: currency || "—", disabled: !editable },
                  ]}
                />
              </div>
              {discMode === "pct" ? (
                <NumberInput label={t("fields.discount")} labelHidden value={state.terms.discount_pct} onChange={(v) => setTerms({ discount_pct: v })} scale={2} min="0" max="100" suffix="%" disabled={!editable} />
              ) : (
                <NumberInput label={t("fields.discount")} labelHidden value={state.terms.discount_amount} onChange={(v) => setTerms({ discount_amount: v })} scale={digits} min="0" suffix={currency} disabled={!editable} />
              )}
            </div>
          </div>
          <Textarea label={t("fields.notes")} value={state.header.notes} onChange={(v) => setHeader({ notes: v })} rows={2} disabled={!editable} />
        </section>

        <aside aria-label={t("quotation.totals")} className="h-fit rounded-card border border-hairline bg-panel p-4 md:p-5 xl:sticky xl:top-[72px]">
          <h2 className="m-0 mb-3 text-[14px] font-semibold">{t("quotation.totals")}</h2>
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-[13px]">
            <dt className="text-ink-3">{t("fields.subtotal")}</dt>
            <dd className="m-0 text-end">{money(a?.subtotal_amount)}</dd>
            {a?.discount_total && a.discount_total !== (0).toFixed(digits) && (
              <>
                <dt className="text-ink-3">{t("fields.discount")}</dt>
                <dd className="m-0 text-end">−{money(a.discount_total)}</dd>
              </>
            )}
            <dt className="text-ink-3">{t("fields.goods")}</dt>
            <dd className="m-0 text-end">{money(a?.goods_amount)}</dd>
            {rules.freight !== "forbidden" && (
              <>
                <dt className="text-ink-3">{t("fields.freight")}</dt>
                <dd className="m-0 text-end">{money(parseNumberCell(state.terms.freight_amount))}</dd>
              </>
            )}
            {rules.insurance !== "forbidden" && (
              <>
                <dt className="text-ink-3">{t("fields.insurance")}</dt>
                <dd className="m-0 text-end">{money(a?.insurance_total)}</dd>
              </>
            )}
            <dt className="border-t border-line-soft pt-2 font-semibold text-ink">{t("quotation.totalTerm", { incoterm: state.terms.incoterm ?? "" })}</dt>
            <dd className="m-0 border-t border-line-soft pt-2 text-end font-semibold" data-testid="quote-total">
              {a?.total_amount ? <MoneyText amount={a.total_amount} currency={currency} size="lg" /> : <span className="text-ink-5">—</span>}
            </dd>
            {costsVisible ? (
              <>
                <dt className="text-ink-3">{t("fields.margin")}</dt>
                <dd className={cn("m-0 text-end", a?.margin_pct && q.margin_approval?.floor_pct && Number(a.margin_pct) < Number(q.margin_approval.floor_pct) ? "text-block-ink" : "text-ok-ink")}>
                  {a?.margin_pct ? (
                    <span className="mono font-medium">
                      {a.margin_pct}% <span className="text-ink-4">· </span>
                      <MoneyText amount={a.margin_amount ?? "0"} currency={currency} size="sm" />
                    </span>
                  ) : (
                    <span className="text-[12.5px] text-ink-4">{t("margin.addCosts")}</span>
                  )}
                </dd>
                {q.margin_approval?.floor_pct && (
                  <>
                    <dt className="text-[12px] text-ink-4">{t("quotation.floor")}</dt>
                    <dd className="m-0 text-end text-[12px] text-ink-4">{q.margin_approval.floor_pct}%</dd>
                  </>
                )}
              </>
            ) : (
              <>
                <dt className="text-ink-3">{t("fields.margin")}</dt>
                <dd className="m-0 text-end text-[12.5px] text-ink-4">{t("common.hiddenForRole")}</dd>
              </>
            )}
          </dl>
          {totals.error && (
            <p role="alert" className="m-0 mt-3 rounded-control bg-block-tint px-3 py-2 text-[12.5px] text-block-ink">
              {totals.error}
            </p>
          )}
          {!totals.error && totals.missingText && (
            <p className="m-0 mt-3 rounded-control bg-warn-tint px-3 py-2 text-[12.5px] text-warn-ink">{totals.missingText === "lines" ? t("quotation.addLines") : t("quotation.missing", { what: totals.missingText })}</p>
          )}
          {editable && <SaveLine status={shown} onRetry={() => void save(true)} />}
          {costsVisible && state.rows.some((r) => r.supplier_id) && (
            <p className="m-0 mt-3 text-[12px] text-ink-4">{t("quotation.suppliers", { names: [...new Set(state.rows.map((r) => supplierName(r.supplier_id)).filter(Boolean))].join(", ") })}</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function SaveLine({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  const t = useSalesT();
  const text =
    status.kind === "saving"
      ? t("save.saving")
      : status.kind === "dirty"
        ? t("save.dirty")
        : status.kind === "invalid"
          ? t("save.invalid", { count: status.count })
          : status.kind === "error"
            ? status.message
            : status.kind === "conflict"
              ? t("save.conflict")
              : status.kind === "paused"
                ? t("save.paused")
                : t("save.saved");
  return (
    <p className={cn("m-0 mt-3 flex items-center gap-2 text-[12px]", status.kind === "error" || status.kind === "conflict" ? "text-block-ink" : status.kind === "invalid" ? "text-warn-ink" : "text-ink-4")} aria-live="polite">
      <span>{text}</span>
      {status.kind === "error" && (
        <button type="button" className="font-medium text-action hover:underline" onClick={onRetry}>
          {t("common.retry")}
        </button>
      )}
    </p>
  );
}
