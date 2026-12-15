"use client";

// QUO-03 Cost sheet — cost each line, add cost elements by basis, FX and the pack's incentives, see the Incoterm
// ladder EXW → DDP live (exact port of the server's costing), solve the price from a margin, apply to the draft.
import { useMemo, useState } from "react";
// --- draft with AI part 2
import { useFormDraft } from "@/components/ai";
import { useUiT } from "@/components/ui/i18n";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { applyCostSheetDraft, costSheetCurrent } from "./cost-sheet-draft";
// --- end draft with AI part 2
import { cn } from "@/lib/cn";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Banner, GridSkeleton } from "@/components/patterns";
import { Button, EmptyState, IconButton, IconClose, IconPlus, MoneyText, NumberInput, Segmented, Select, Skeleton, TextInput, useToast } from "@/components/ui";
import { CostingError, INCOTERM_CODES, LADDER, calculateCosting, type CostBasis, type CostElementCode, type CostingResult, type CostSheet, type CostSheetPut, type IncotermCode, type Quotation } from "@/lib/api/sales";
import { useCostSheet, useQuotationIncentiveRates, useSaveCostSheet } from "@/lib/api/quotations";
import { IncentiveRatesPanel } from "./incentive-rates-panel";
import { useSalesT, useSalesTx, ScrollX } from "../shared";

const CODES: CostElementCode[] = ["packing", "inland_origin", "export_clearance", "origin_terminal", "main_freight", "insurance", "destination_terminal", "inland_destination", "unloading", "import_clearance", "duties_taxes", "finance", "commission", "bank_charges", "other"];

interface LineState {
  quotation_line_id: string;
  line_no: number;
  description: string;
  quantity: string;
  unit: string;
  unit_cost: string;
  cost_currency: string;
  packing_cost: string;
  target_unit_price: string;
}
interface ElementState {
  key: string;
  code: CostElementCode;
  basis: CostBasis;
  amount: string;
  rate_pct: string;
  cover_pct: string;
  currency: string;
  line: string;
}
interface FxState {
  key: string;
  base: string;
  quote: string;
  rate: string;
}
type IncentiveSource = "manual" | "pack";
interface IncentiveState {
  source: IncentiveSource;
  rate_pct: string;
  confirm_unverified: boolean;
}
interface SheetState {
  lines: LineState[];
  elements: ElementState[];
  fx: FxState[];
  incentives: Record<string, IncentiveState>;
  margin_pct: string;
  target_incoterm: string;
}

let seq = 0;
const key = () => `k${++seq}`;
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function fromSheet(c: CostSheet): SheetState {
  return {
    lines: c.lines.map((l) => ({ quotation_line_id: l.quotation_line_id, line_no: l.line_no, description: l.description, quantity: l.quantity, unit: l.unit, unit_cost: l.unit_cost === "0" ? "" : l.unit_cost, cost_currency: l.cost_currency ?? "", packing_cost: l.packing_cost === "0" ? "" : l.packing_cost, target_unit_price: l.target_unit_price ?? "" })),
    elements: (c.elements as Record<string, unknown>[]).map((e) => ({ key: key(), code: e.code as CostElementCode, basis: e.basis as CostBasis, amount: s(e.amount), rate_pct: s(e.rate_pct), cover_pct: s(e.cover_pct), currency: s(e.currency), line: s(e.line) })),
    fx: (c.fx_rates as Record<string, unknown>[]).map((f) => ({ key: key(), base: s(f.base), quote: s(f.quote), rate: s(f.rate) })),
    // A sheet saved before ADR 0138 has no source: that is a typed rate.
    incentives: Object.fromEntries((c.incentives as Record<string, unknown>[]).map((i) => [s(i.code), { source: i.source === "pack" ? "pack" : "manual", rate_pct: s(i.rate_pct), confirm_unverified: i.confirm_unverified === true } satisfies IncentiveState])),
    margin_pct: c.margin_pct ?? "",
    target_incoterm: c.target_incoterm ?? "",
  };
}

const orNull = (v: string) => (v.trim() ? v.trim() : null);

function toPut(st: SheetState, apply: boolean) {
  return {
    apply_to_quotation: apply,
    lines: st.lines.map((l) => ({ quotation_line_id: l.quotation_line_id, unit_cost: l.unit_cost || "0", cost_currency: orNull(l.cost_currency), packing_cost: l.packing_cost || "0", target_unit_price: orNull(l.target_unit_price) })),
    elements: st.elements.map((e) => ({ code: e.code, basis: e.basis, amount: e.basis === "percent" ? null : orNull(e.amount), rate_pct: e.basis === "percent" ? orNull(e.rate_pct) : null, cover_pct: e.basis === "percent" && e.code === "insurance" ? orNull(e.cover_pct) : null, currency: orNull(e.currency), line: e.line ? Number(e.line) : null })),
    fx_rates: st.fx.filter((f) => f.base && f.quote && f.rate).map((f) => ({ base: f.base.toUpperCase(), quote: f.quote.toUpperCase(), rate: f.rate })),
    incentives: Object.entries(st.incentives).flatMap(([code, i]): CostSheetPut["incentives"] & object => {
      // A pack entry never carries a rate (the server refuses both); a blank typed rate is left out.
      if (i.source === "pack") return [{ code, source: "pack", confirm_unverified: i.confirm_unverified }];
      return i.rate_pct.trim() ? [{ code, rate_pct: i.rate_pct, source: "manual", confirm_unverified: false }] : [];
    }),
    margin_pct: orNull(st.margin_pct),
    target_incoterm: (orNull(st.target_incoterm) as IncotermCode | null) ?? null,
  };
}

/** The typed rates only: the client port can't price per-line, capped pack rates (see the ladder in the editor). */
const manualRates = (st: SheetState) => Object.entries(st.incentives).filter(([, i]) => i.source === "manual" && i.rate_pct.trim());

interface ClientOutcome {
  result: CostingResult | null;
  error: string | null;
  hint?: string;
}

export function CostSheetTab({ q, canEdit }: { q: Quotation; canEdit: boolean }) {
  const t = useSalesT();
  const sheet = useCostSheet(q.id, { currency: q.currency });
  // Never relabel cached amounts when the saved quotation has changed currency.
  if (sheet.data && sheet.data.currency !== q.currency) {
    return sheet.isFetching ? <GridSkeleton /> : <Banner tone="block">{t("costing.loadFailed")}</Banner>;
  }
  if (sheet.isLoading) return <GridSkeleton />;
  if (sheet.error || !sheet.data) return <Banner tone="block">{t("costing.loadFailed")}</Banner>;
  return <CostSheetEditor key={`${sheet.data.version}`} q={q} sheet={sheet.data} canEdit={canEdit} />;
}

function CostSheetEditor({ q, sheet, canEdit }: { q: Quotation; sheet: CostSheet; canEdit: boolean }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const toast = useToast();
  const errorText = useErrorText();
  const save = useSaveCostSheet(q.id);
  const [st, setSt] = useState<SheetState>(() => fromSheet(sheet));
  const [version, setVersion] = useState(sheet.version);
  const [error, setError] = useState<string | null>(null);
  const currency = sheet.currency;
  const programs = sheet.available_incentives;
  const packRates = useQuotationIncentiveRates(q.id, { enabled: programs.length > 0 });
  const stored = useMemo(() => fromSheet(sheet), [sheet]);
  const onPack = Object.values(st.incentives).some((i) => i.source === "pack");
  const unchanged = useMemo(() => JSON.stringify(toPut(st, false)) === JSON.stringify(toPut(stored, false)), [st, stored]);

  const clientOutcome = useMemo(() => {
    if (!st.lines.length) return { result: null, error: null } as ClientOutcome;
    try {
      const out = calculateCosting({
        currency,
        incoterm: q.incoterm,
        target_incoterm: (orNull(st.target_incoterm) as IncotermCode | null) ?? null,
        margin_pct: orNull(st.margin_pct),
        lines: st.lines.map((l) => ({ quantity: l.quantity, unit: l.unit, unit_cost: l.unit_cost || "0", packing_cost: l.packing_cost || "0", cost_currency: orNull(l.cost_currency), target_unit_price: orNull(l.target_unit_price), ref: String(l.line_no) })),
        elements: toPut(st, false).elements,
        fx_rates: toPut(st, false).fx_rates,
        incentives: manualRates(st).map(([code, i]) => ({ code, name: programs.find((p) => p.code === code)?.name ?? code, rate_pct: i.rate_pct })),
      });
      return { result: out.read, error: null };
    } catch (err) {
      if (err instanceof CostingError && err.code === "margin_required") return { result: null, error: null, hint: err.message };
      return { result: null, error: err instanceof CostingError ? err.message : String(err) };
    }
  }, [st, currency, q.incoterm, programs]);
  // With a pack programme the ladder shows the server's figures while nothing has changed since load; after an edit it
  // falls back to the typed programmes only (D3), and says so.
  const showSaved = onPack && unchanged && !!sheet.result;
  const outcome: ClientOutcome = showSaved ? { result: sheet.result as CostingResult, error: null } : clientOutcome;

  const editable = canEdit;
  const packLines = st.lines.map((l) => ({ line_no: l.line_no, description: l.description, product_id: q.lines.find((x) => x.id === l.quotation_line_id)?.product_id ?? null }));
  const setLine = (i: number, patch: Partial<LineState>) => setSt((x) => ({ ...x, lines: x.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)) }));
  const setEl = (k: string, patch: Partial<ElementState>) => setSt((x) => ({ ...x, elements: x.elements.map((e) => (e.key === k ? { ...e, ...patch } : e)) }));
  const used = new Set(st.elements.map((e) => e.code));

  // --- draft with AI part 2
  const ui = useUiT();
  const draftOutcome = useDraftOutcome();
  // Rows the draft could not match to a quotation line, and costs it read from the source: marked until the person edits them.
  const [pick, setPick] = useState<readonly number[]>([]);
  const [sourced, setSourced] = useState<readonly string[]>([]);
  const draft = useFormDraft({
    kind: "cost_sheet",
    subject: { type: "quotation", id: q.id },
    outcome: draftOutcome,
    // The description is context for the review: the sheet has no field for it.
    only: (path) => !/^lines\.\d+\.description$/.test(path),
    current: () => costSheetCurrent(),
    apply: (fields, d) => {
      const r = applyCostSheetDraft(st, fields, d);
      if (r.applied.length) {
        setSt(r.state);
        setPick((p) => [...new Set([...p, ...r.marks.pick])]);
        setSourced((p) => [...new Set([...p, ...r.marks.fromSource])]);
      }
      return r.applied;
    },
  });
  const edited = (i: number, field: string) => {
    setPick((p) => p.filter((x) => x !== i));
    setSourced((p) => p.filter((x) => x !== `${i}.${field}`));
  };
  const fromSource = (i: number, field: string) => (sourced.includes(`${i}.${field}`) ? <span className="text-warn-ink">{ui("ai.draft.fromSourceNote")}</span> : undefined);
  // --- end draft with AI part 2

  const run = async (apply: boolean) => {
    setError(null);
    try {
      const body = toPut(st, apply);
      const saved = await save.mutateAsync({ body, sheetVersion: version });
      draftOutcome.saved(body); // draft with AI part 2
      setVersion(saved.version);
      toast(apply ? t("costing.applied", { ref: q.ref }) : t("costing.saved"), { tone: "ok" });
    } catch (err) {
      if (isApiError(err, "precondition_failed")) setError(t("costing.conflict"));
      else setError(errorText(err));
    }
  };

  if (!st.lines.length) return <EmptyState drawing="doc" title={t("costing.noLines")}>{t("costing.noLinesBody")}</EmptyState>;

  return (
    <div className="flex flex-col gap-5" data-testid="cost-sheet">
      {draft.element /* draft with AI part 2 */}
      {!sheet.exists && <Banner tone="info">{t("empty.costSheet")}</Banner>}
      <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <section className="rounded-card border border-hairline bg-panel">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5 md:px-5">
              <h2 className="m-0 text-[14px] font-semibold">{t("costing.lineCosts")}</h2>
              {/* draft with AI part 2 */}
              {editable && draft.available && (
                <Button variant="ai" size="sm" className="max-md:min-h-11" onClick={draft.open} loading={draft.pending}>
                  {ui("ai.draft.button")}
                </Button>
              )}
            </header>
            <ol className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
              {st.lines.map((l, i) => (
                <li key={l.quotation_line_id} className="flex flex-col gap-2.5 px-4 py-3 md:px-5">
                  <span className="text-[13px] font-medium">
                    {l.line_no}. {l.description} <span className="font-normal text-ink-4">· {l.quantity} {l.unit}</span>
                  </span>
                  {/* draft with AI part 2 */}
                  {pick.includes(i) && (
                    <p role="note" className="m-0 text-[12.5px] text-warn-ink">
                      {t("costing.draft.pickLine")}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <NumberInput label={t("costing.unitCost")} value={l.unit_cost} onChange={(v) => { edited(i, "unit_cost"); setLine(i, { unit_cost: v }); }} scale={4} min="0" disabled={!editable} suffix={l.cost_currency || currency} hint={fromSource(i, "unit_cost")} />
                    <TextInput label={t("costing.costCurrency")} value={l.cost_currency} onChange={(v) => { edited(i, "cost_currency"); setLine(i, { cost_currency: v.toUpperCase().slice(0, 3) }); }} placeholder={currency} disabled={!editable} mono />
                    <NumberInput label={t("costing.packingPerUnit")} value={l.packing_cost} onChange={(v) => { edited(i, "packing_cost"); setLine(i, { packing_cost: v }); }} scale={4} min="0" disabled={!editable} hint={fromSource(i, "packing_cost")} />
                    <NumberInput label={t("costing.targetPrice")} value={l.target_unit_price} onChange={(v) => setLine(i, { target_unit_price: v })} scale={4} min="0" disabled={!editable} suffix={currency} />
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="rounded-card border border-hairline bg-panel">
            <header className="flex items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5 md:px-5">
              <h2 className="m-0 text-[14px] font-semibold">{t("costing.elements")}</h2>
              {editable && (
                <Button size="sm" variant="ghost" icon={<IconPlus size={14} />} disabled={used.size >= CODES.length} onClick={() => setSt((x) => ({ ...x, elements: [...x.elements, { key: key(), code: CODES.find((c) => !used.has(c)) ?? "other", basis: "per_lot", amount: "", rate_pct: "", cover_pct: "", currency: "", line: "" }] }))}>
                  {t("costing.addElement")}
                </Button>
              )}
            </header>
            {st.elements.length === 0 ? (
              <p className="m-0 px-4 py-3 text-[13px] text-ink-4 md:px-5">{t("costing.noElements")}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                {st.elements.map((e) => (
                  <li key={e.key} className="grid grid-cols-2 items-end gap-3 px-4 py-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto] md:px-5">
                    <Select label={t("costing.element")} value={e.code} onChange={(v) => setEl(e.key, { code: v as CostElementCode })} options={CODES.map((c) => ({ value: c, label: tx(`costing.codes.${c}`), disabled: c !== e.code && used.has(c) }))} disabled={!editable} />
                    <Select label={t("costing.basis")} value={e.basis} onChange={(v) => setEl(e.key, { basis: v as CostBasis })} options={(["per_lot", "per_unit", "percent"] as const).map((b) => ({ value: b, label: tx(`costing.bases.${b}`) }))} disabled={!editable} />
                    {e.basis === "percent" ? (
                      <NumberInput label={t("costing.rate")} value={e.rate_pct} onChange={(v) => setEl(e.key, { rate_pct: v })} scale={4} min="0" suffix="%" disabled={!editable} />
                    ) : (
                      <NumberInput label={t("costing.amount")} value={e.amount} onChange={(v) => setEl(e.key, { amount: v })} scale={4} min="0" suffix={e.currency || currency} disabled={!editable} />
                    )}
                    {e.basis === "percent" && e.code === "insurance" ? (
                      <NumberInput label={t("fields.insuranceCover")} value={e.cover_pct} onChange={(v) => setEl(e.key, { cover_pct: v })} scale={2} min="100" suffix="%" disabled={!editable} placeholder="110" />
                    ) : (
                      <Select label={t("costing.line")} value={e.line} onChange={(v) => setEl(e.key, { line: v })} options={[{ value: "", label: t("costing.allLines") }, ...st.lines.map((l) => ({ value: String(l.line_no), label: t("costing.lineN", { n: l.line_no }) }))]} disabled={!editable} />
                    )}
                    {editable && <IconButton label={t("costing.removeElement")} icon={<IconClose size={14} />} onClick={() => setSt((x) => ({ ...x, elements: x.elements.filter((y) => y.key !== e.key) }))} />}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4 md:p-5">
              <h2 className="m-0 text-[14px] font-semibold">{t("costing.pricing")}</h2>
              <NumberInput label={t("costing.targetMargin")} value={st.margin_pct} onChange={(v) => setSt((x) => ({ ...x, margin_pct: v }))} scale={2} suffix="%" disabled={!editable} hint={t("costing.targetMarginHint")} />
              <Select label={t("costing.targetIncoterm")} value={st.target_incoterm} onChange={(v) => setSt((x) => ({ ...x, target_incoterm: v }))} options={[{ value: "", label: t("costing.sameAsQuote", { incoterm: q.incoterm ?? "—" }) }, ...INCOTERM_CODES.map((c) => ({ value: c, label: c }))]} disabled={!editable} />
            </div>
            <div className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4 md:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="m-0 text-[14px] font-semibold">{t("costing.fx")}</h2>
                {editable && (
                  <Button size="sm" variant="ghost" icon={<IconPlus size={14} />} onClick={() => setSt((x) => ({ ...x, fx: [...x.fx, { key: key(), base: "", quote: currency, rate: "" }] }))}>
                    {t("costing.addRate")}
                  </Button>
                )}
              </div>
              {st.fx.length === 0 && <p className="m-0 text-[12.5px] text-ink-4">{t("costing.noFx", { currency })}</p>}
              {st.fx.map((f) => (
                <div key={f.key} className="grid grid-cols-[1fr_1fr_1.3fr_auto] items-end gap-2">
                  <TextInput label={t("costing.from")} mono value={f.base} onChange={(v) => setSt((x) => ({ ...x, fx: x.fx.map((y) => (y.key === f.key ? { ...y, base: v.toUpperCase().slice(0, 3) } : y)) }))} disabled={!editable} />
                  <TextInput label={t("costing.to")} mono value={f.quote} onChange={(v) => setSt((x) => ({ ...x, fx: x.fx.map((y) => (y.key === f.key ? { ...y, quote: v.toUpperCase().slice(0, 3) } : y)) }))} disabled={!editable} />
                  <NumberInput label={t("costing.rateValue")} value={f.rate} onChange={(v) => setSt((x) => ({ ...x, fx: x.fx.map((y) => (y.key === f.key ? { ...y, rate: v } : y)) }))} scale={8} min="0" disabled={!editable} />
                  {editable && <IconButton label={t("costing.removeRate")} icon={<IconClose size={14} />} onClick={() => setSt((x) => ({ ...x, fx: x.fx.filter((y) => y.key !== f.key) }))} />}
                </div>
              ))}
            </div>
          </section>

          {programs.length > 0 && (
            <section aria-labelledby="incentives" className="rounded-card border border-hairline bg-panel" data-testid="incentives">
              <header className="border-b border-line-soft px-4 py-2.5 md:px-5">
                <h2 id="incentives" className="m-0 text-[14px] font-semibold">
                  {t("costing.incentives")}
                </h2>
              </header>
              {packRates.isError && (
                <p role="alert" className="m-4 mb-0 rounded-control bg-warn-tint px-3 py-2 text-[13px] text-warn-ink md:mx-5">
                  {t("costing.pack.loadFailed")}
                </p>
              )}
              <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                {programs.map((p) => {
                  const entry = st.incentives[p.code] ?? { source: "manual", rate_pct: "", confirm_unverified: false };
                  const set = (patch: Partial<IncentiveState>) => setSt((x) => ({ ...x, incentives: { ...x.incentives, [p.code]: { ...(x.incentives[p.code] ?? entry), ...patch } } }));
                  const preview = packRates.data;
                  const offered = !!preview?.programmes.some((x) => x.code === p.code);
                  const onPackNow = entry.source === "pack";
                  const gone = onPackNow && !!preview && !offered;
                  const storedPack = stored.incentives[p.code]?.source === "pack" && stored.incentives[p.code].confirm_unverified;
                  const rateInput = (
                    <NumberInput
                      label={p.name}
                      value={entry.rate_pct}
                      // Typing a rate on a programme the pack can't serve (or whose rates failed to load) means a typed rate.
                      onChange={(v) => set({ rate_pct: v, source: "manual", confirm_unverified: false })}
                      scale={4}
                      min="0"
                      suffix="%"
                      disabled={!editable}
                    />
                  );
                  return (
                    <li key={p.code} className="flex flex-col gap-2.5 px-4 py-3 md:px-5">
                      {offered && preview ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[13px] font-medium">{p.name}</span>
                            {editable ? (
                              <Segmented
                                label={t("costing.pack.howLabel", { programme: p.name })}
                                value={entry.source}
                                onChange={(k) => set({ source: k, confirm_unverified: false })}
                                items={[
                                  { key: "manual", label: t("costing.pack.manual") },
                                  { key: "pack", label: t("costing.pack.pack") },
                                ]}
                              />
                            ) : (
                              <span className="text-[12.5px] text-ink-3">{t(entry.source === "pack" ? "costing.pack.pack" : "costing.pack.manual")}</span>
                            )}
                          </div>
                          {onPackNow ? (
                            <IncentiveRatesPanel
                              programme={p}
                              preview={preview}
                              savedRates={sheet.result?.incentive_rates}
                              confirm={entry.confirm_unverified}
                              savedConfirm={!!storedPack}
                              canEdit={editable}
                              lines={packLines}
                              onConfirm={(c) => set({ confirm_unverified: c })}
                            />
                          ) : (
                            rateInput
                          )}
                        </>
                      ) : onPackNow && packRates.isLoading ? (
                        <div className="flex flex-col gap-2" data-testid="pack-rates-loading">
                          <span className="text-[13px] font-medium">{p.name}</span>
                          <Skeleton className="h-16 w-full" />
                        </div>
                      ) : (
                        <>
                          {gone && (
                            <p role="alert" className="m-0 text-[12.5px] text-warn-ink">
                              {t("costing.pack.noLongerInPack", { programme: p.name })}
                            </p>
                          )}
                          {packRates.isError && onPackNow && <p className="m-0 text-[12.5px] text-ink-3">{t("costing.pack.packKept", { programme: p.name })}</p>}
                          {rateInput}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <section aria-labelledby="ladder" className="h-fit rounded-card border border-hairline bg-panel 2xl:sticky 2xl:top-[72px]">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5 md:px-5">
            <h2 id="ladder" className="m-0 text-[14px] font-semibold">
              {t("costing.ladder")}
            </h2>
            <span className="text-[12px] text-ink-4">{t("costing.ladderHint", { currency })}</span>
          </header>
          {onPack && !showSaved && <p className="m-0 border-b border-line-soft px-4 py-2 text-[12.5px] text-ink-3 md:px-5">{t("costing.pack.ladderPending")}</p>}
          {outcome.error ? (
            <p role="alert" className="m-4 rounded-control bg-block-tint px-3 py-2 text-[13px] text-block-ink md:m-5">
              {outcome.error}
            </p>
          ) : "hint" in outcome && outcome.hint ? (
            <p className="m-4 rounded-control bg-subtle px-3 py-2 text-[13px] text-ink-3 md:m-5">{outcome.hint}</p>
          ) : outcome.result ? (
            <ScrollX label={t("costing.ladder")}>
              <table className="w-full min-w-[520px] border-collapse text-[12.5px]" data-testid="ladder">
                <thead>
                  <tr className="text-ink-4">
                    <th className="px-4 py-2 text-start font-medium md:ps-5">{t("fields.incoterm")}</th>
                    <th className="px-2 py-2 text-end font-medium">{t("costing.price")}</th>
                    <th className="px-2 py-2 text-end font-medium">{t("costing.cost")}</th>
                    <th className="px-2 py-2 text-end font-medium">{t("fields.margin")}</th>
                    <th className="px-4 py-2 text-end font-medium md:pe-5">{t("costing.withIncentives")}</th>
                  </tr>
                </thead>
                <tbody>
                  {LADDER.map((term) => {
                    const r = outcome.result!.ladder.find((x) => x.incoterm === term);
                    if (!r) return null;
                    const quoteTerm = term === q.incoterm;
                    return (
                      <tr key={term} className={cn("border-t border-line-soft", quoteTerm && "bg-action-tint/50", r.selected && "font-medium")}>
                        <th scope="row" className="px-4 py-2 text-start md:ps-5">
                          <span className="mono">{term}</span>
                          {quoteTerm && <span className="ms-2 text-[11px] font-normal text-action">{t("costing.quoteTerm")}</span>}
                          {r.selected && !quoteTerm && <span className="ms-2 text-[11px] font-normal text-ink-4">{t("costing.target")}</span>}
                        </th>
                        <td className="px-2 py-2 text-end">
                          <MoneyText amount={r.price_total} currency={currency} size="sm" />
                        </td>
                        <td className="px-2 py-2 text-end text-ink-3">
                          <MoneyText amount={r.cost_total} currency={currency} size="sm" />
                        </td>
                        <td className={cn("mono px-2 py-2 text-end", r.margin_pct && Number(r.margin_pct) < 0 ? "text-block-ink" : "")}>{r.margin_pct ? `${r.margin_pct}%` : "—"}</td>
                        <td className="mono px-4 py-2 text-end text-ink-3 md:pe-5">{r.margin_with_incentives_pct ? `${r.margin_with_incentives_pct}%` : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {(() => {
                const sel = outcome.result!.ladder.find((x) => x.incoterm === (q.incoterm ?? "FOB"));
                if (!sel) return null;
                return (
                  <div className="flex flex-col gap-2 border-t border-line-soft px-4 py-3 md:px-5">
                    <h3 className="m-0 text-[12.5px] font-semibold">{t("costing.unitPricesAt", { incoterm: sel.incoterm })}</h3>
                    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px]">
                      {sel.lines.map((l, i) => (
                        <li key={i} className="flex justify-between gap-3">
                          <span className="text-ink-3">{st.lines[i]?.description}</span>
                          <span className="mono">
                            {l.unit_price} {currency}/{l.unit}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {sel.components.length > 0 && (
                      <details className="text-[12.5px]">
                        <summary className="cursor-pointer text-ink-3">{t("costing.breakdown")}</summary>
                        <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
                          {sel.components.map((c) => (
                            <li key={c.code} className="flex justify-between gap-3">
                              <span className="text-ink-3">{tx(`costing.codes.${c.code}`)}</span>
                              <MoneyText amount={c.amount} currency={currency} size="sm" />
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                );
              })()}
            </ScrollX>
          ) : null}
          {error && (
            <p role="alert" className="m-4 mt-0 text-[13px] text-block-ink md:mx-5">
              {error}
            </p>
          )}
          {editable && (
            <footer className="flex flex-wrap justify-end gap-2 border-t border-line-soft bg-subtle px-4 py-3 md:px-5">
              <Button onClick={() => void run(false)} loading={save.isPending}>
                {t("actions.saveCostSheet")}
              </Button>
              <Button variant="primary" onClick={() => void run(true)} loading={save.isPending} disabled={q.status !== "draft"} title={q.status !== "draft" ? t("costing.applyNeedsDraft") : undefined}>
                {t("actions.applyCostSheet")}
              </Button>
            </footer>
          )}
        </section>
      </div>
    </div>
  );
}
