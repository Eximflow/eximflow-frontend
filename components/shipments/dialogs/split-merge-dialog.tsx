"use client";

// SHP-17 Split or merge (P1). Split: choose lines (all or part of a quantity) to move to a new shipment; weights,
// volume and value move pro rata. Merge: fold other shipments still in planning, with the same customer, consignee,
// trade direction, currency, Incoterm and legal entity, into this one; they are cancelled with "Merged into …".
// Both stop once cargo has gone past cargo ready. The backend decides; its guard errors (split_shipment,
// merge_shipments) are shown in plain words by `guardText`.
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { Callout, Checkbox, Dialog, NumberInput, QuantityText, Segmented, Textarea, useToast } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import { shipmentsApi, shipmentsKeys, useMergeShipments, useShipmentList, useSplitShipment, type ShipmentRow } from "@/lib/api/shipments";
import { cargoTotals, splitLine, validateMerge, validateSplit, mergeCurrency, MAX_MERGE_SOURCES, type Issue, type Mergeable } from "@/lib/api/shipments/logic";
import { useLocale } from "@/lib/i18n";
import { looseT, useShipT, type ShipT } from "../i18n";
import { PhasePill } from "../parts/track-lanes";
import type { ShipmentRecordCtx } from "../record/context";
import { DialogActions, DialogError, useResetOnOpen } from "./common";

/** One guard issue as a sentence in the person's language: the merge guards through the same keys the server's errors use. */
function issueText(t: ShipT, locale: string, i: Issue): string {
  const l = looseT(t);
  const p = i.params;
  if (p?.ref && (i.code === "closed" || i.code === "too_late")) {
    if (p.role === "source") return t("splitMerge.error.merge_source_not_planning", { ref: p.ref });
    return t(i.code === "closed" ? "splitMerge.error.not_splittable_closed" : "splitMerge.error.not_splittable_sailed", { ref: p.ref });
  }
  if (i.code === "different" && p?.fields?.length) {
    const fields = new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(p.fields.map((f) => l(`splitMerge.field.${f}`, f.replace(/_/g, " "))));
    return t("splitMerge.error.merge_incompatible", { fields });
  }
  return l(`planning.issue.${i.code}`, i.message);
}

function Issues({ issues }: { issues: Issue[] }) {
  const t = useShipT();
  const locale = useLocale();
  if (!issues.length) return null;
  return (
    <Callout tone="block">
      <ul className="m-0 list-none p-0">
        {issues.map((i, n) => (
          <li key={`${i.code}-${n}`}>{issueText(t, locale, i)}</li>
        ))}
      </ul>
    </Callout>
  );
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const spaced = (code: string) => code.replace(/_/g, " ");

/**
 * The backend's split/merge guard errors (`code` plus extras in `details`) as one sentence for people, or null
 * when the error isn't one of them (the caller shows the generic error). When a reason, problem or shipment is one
 * we can't name, the server's own `detail` is shown instead.
 * @param names container and shipment names by id, so the sentence says "SYNU1234567", not a UUID.
 * @param currentId the shipment this dialog is open on (the merge target).
 */
export function guardText(t: ShipT, locale: string, error: unknown, names: Record<string, string> = {}, currentId = ""): string | null {
  if (!isApiError(error) || error.status === 412) return null;
  const l = looseT(t);
  const d = error.problem.details ?? {};
  const detail = error.problem.detail ?? undefined;
  const list = (items: string[]) => (items.length ? new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(items) : "");
  const line = typeof d.line_no === "number" || typeof d.line_no === "string" ? String(d.line_no) : "";
  const shipmentId = str(d.shipment_id);
  const ref = shipmentId ? names[shipmentId] : undefined;
  switch (error.code) {
    case "shipment_not_splittable": {
      const reason = str(d.reason);
      const known = reason && ref ? l(`splitMerge.error.not_splittable_${reason}`, "", { ref }) : "";
      return known || detail || t("splitMerge.error.shipment_not_splittable");
    }
    case "line_packed": {
      const containers = strs(d.container_ids).map((id) => names[id] ?? id);
      return containers.length ? t("splitMerge.error.line_packed", { line, containers: list(containers) }) : t("splitMerge.error.line_packed_listed", { line });
    }
    case "line_reserved": {
      const kinds = list(strs(d.kinds).map((k) => l(`splitMerge.kind.${k}`, spaced(k))));
      return shipmentId && shipmentId !== currentId && ref ? t("splitMerge.error.line_reserved_on", { line, ref, kinds }) : t("splitMerge.error.line_reserved", { line, kinds });
    }
    case "split_quantity_invalid": {
      const msg = l(`splitMerge.error.quantity_${str(d.problem) ?? ""}`, "");
      if (!msg) return detail || t("splitMerge.error.split_quantity_invalid");
      return line ? t("splitMerge.error.onLine", { line, message: msg }) : msg;
    }
    case "split_takes_everything":
      return t("splitMerge.error.split_takes_everything");
    case "merge_source_not_planning":
      return ref ? t("splitMerge.error.merge_source_not_planning", { ref }) : (detail ?? null);
    case "merge_incompatible":
      return t("splitMerge.error.merge_incompatible", { fields: list(strs(d.fields).map((f) => l(`splitMerge.field.${f}`, spaced(f)))) });
    case "merge_has_children":
      return ref ? t("splitMerge.error.merge_has_children", { ref, kinds: list(strs(d.kinds).map((k) => l(`splitMerge.child.${k}`, spaced(k)))) }) : (detail ?? null);
    default:
      return null;
  }
}

export function SplitMergeDialog({ ctx, open, onClose, mode: initialMode }: { ctx: ShipmentRecordCtx; open: boolean; onClose: () => void; mode: "split" | "merge" }) {
  const t = useShipT();
  const toast = useToast();
  const router = useRouter();
  const qc = useQueryClient();
  const locale = useLocale();
  const formId = useId();
  const d = ctx.detail;
  const [mode, setMode] = useState(initialMode);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [mergeIds, setMergeIds] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const split = useSplitShipment(ctx.id);
  const merge = useMergeShipments();
  const candidates = useShipmentList({ customer: d.customer_id }, { enabled: open && mode === "merge" });

  useResetOnOpen(open ? initialMode : null, () => {
    setMode(initialMode);
    setPicked({});
    setReason("");
    setMergeIds([]);
    setTried(false);
  });
  useEffect(() => {
    if (open) {
      split.reset();
      merge.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clear the last attempt's error when it opens
  }, [open]);

  const packed = useMemo(() => new Set(d.containers.flatMap((c) => (c.contents ?? []).map((x) => x.shipment_line_id))), [d.containers]);
  const splitReq = { lines: Object.entries(picked).map(([line_id, quantity]) => ({ line_id, quantity })), reason: reason || null };
  const splitIssues = validateSplit(d, d.lines, splitReq, packed);
  const moved = splitReq.lines.flatMap((r) => {
    const line = d.lines.find((l) => l.id === r.line_id);
    return line && Number(r.quantity) > 0 && Number(r.quantity) <= Number(line.quantity) ? [splitLine(line, r.quantity).moved] : [];
  });
  const movedTotals = cargoTotals(moved);

  const others = (candidates.items ?? []).filter((s) => s.id !== d.id);
  const chosen = others.filter((s) => mergeIds.includes(s.id));
  // A list row has no consignee or Incoterm: those are left out and the server checks them.
  // The target is a detail: its lines give the currency (a priced line without an amount leaves the header empty).
  const asMergeable = (s: ShipmentRow | typeof d): Mergeable => ({ id: s.id, ref: s.ref, status: s.status, customer_id: s.customer_id, entity_id: s.entity_id, trade_direction: s.trade_direction, tracks: s.tracks, value_currency: s.value_currency, ..."incoterm" in s ? { incoterm: s.incoterm, consignee_id: s.consignee_id, consignee_text: s.consignee_text, currency: mergeCurrency(s.lines, s.value_currency) } : {} });
  const mergeIssues = validateMerge(asMergeable(d), chosen.map(asMergeable), { reason });
  const mismatch = (s: ShipmentRow) => validateMerge(asMergeable(d), [asMergeable(s)], { reason: "xxx" }).filter((i) => i.code === "different" || i.code === "too_late" || i.code === "closed");

  const error = split.error ?? merge.error;
  // Containers of the shipments being merged in are looked up only when the backend says a line is packed.
  const needSources = mode === "merge" && isApiError(error) && error.code === "line_packed";
  const sources = useQueries({ queries: mergeIds.map((id) => ({ queryKey: shipmentsKeys.detail(id), queryFn: ({ signal }: { signal: AbortSignal }) => shipmentsApi.get(id, { signal }), enabled: needSources })) });
  const names: Record<string, string> = { [d.id]: d.ref };
  for (const c of d.containers) names[c.id] = c.container_number ?? c.id;
  for (const s of others) names[s.id] = s.ref;
  for (const q of sources) for (const c of q.data?.containers ?? []) names[c.id] = c.container_number ?? c.id;
  const guard = guardText(t, locale, error, names, d.id);
  const reload = () => {
    split.reset();
    merge.reset();
    void qc.invalidateQueries({ queryKey: shipmentsKeys.all });
  };
  const issues = mode === "split" ? splitIssues : mergeIssues;
  const busy = split.isPending || merge.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (issues.length) return;
    if (mode === "split")
      split.mutate(
        { body: splitReq },
        {
          onSuccess: (r) => {
            toast(t("planning.splitDone", { ref: r.created.ref }), { tone: "ok", action: { label: t("planning.open", { ref: r.created.ref }), onClick: () => router.push(`/shipments/${r.created.ref}`) } });
            onClose();
          },
        },
      );
    else
      merge.mutate(
        { into_shipment_id: d.id, from_shipment_ids: mergeIds, reason, into_version: d.version },
        {
          onSuccess: (r) => {
            toast(t("planning.mergeDone", { count: r.merged.length, ref: r.shipment.ref }), { tone: "ok" });
            onClose();
            router.push(`/shipments/${r.shipment.ref}`);
          },
        },
      );
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      size="lg"
      title={mode === "split" ? t("planning.splitTitle", { ref: d.ref }) : t("planning.mergeTitle", { ref: d.ref })}
      description={mode === "split" ? t("planning.splitDescription") : t("planning.mergeDescription")}
      footer={<DialogActions form={formId} onCancel={onClose} busy={busy} primary={mode === "split" ? t("planning.splitAction") : t("planning.mergeAction", { count: mergeIds.length, ref: d.ref })} />}
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4 px-5 py-4" data-screen="SHP-17">
        <Segmented label={t("planning.mode")} value={mode} onChange={(m) => (setMode(m), setTried(false), split.reset(), merge.reset())} items={[{ key: "split", label: t("planning.split") }, { key: "merge", label: t("planning.merge") }]} />

        {mode === "split" ? (
          <>
            {d.lines.length === 0 ? (
              <p className="m-0 text-[13px] text-ink-4">{t("planning.noLines")}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-card border border-line p-0">
                {d.lines.map((l) => {
                  const on = l.id in picked;
                  const isPacked = packed.has(l.id);
                  return (
                    <li key={l.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2.5", isPacked && "bg-subtle/60")}>
                      <Checkbox
                        checked={on}
                        disabled={isPacked}
                        ariaLabel={t("planning.moveLine", { no: l.line_no })}
                        onChange={(c) =>
                          setPicked((p) => {
                            const n = { ...p };
                            if (c) n[l.id] = l.quantity;
                            else delete n[l.id];
                            return n;
                          })
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] text-ink">
                          <span className="mono me-2 text-ink-4">{l.line_no}</span>
                          {l.description}
                        </div>
                        <div className="text-[12px] text-ink-4">{isPacked ? t("cargo.packed") : <QuantityText value={l.quantity} unit={l.quantity_unit} />}</div>
                      </div>
                      {on && (
                        <NumberInput
                          label={t("planning.quantityToMove")}
                          labelHidden
                          value={picked[l.id]}
                          onChange={(x) => setPicked((p) => ({ ...p, [l.id]: x }))}
                          min="0"
                          max={l.quantity}
                          scale={3}
                          suffix={l.quantity_unit}
                          className="w-40"
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {moved.length > 0 && (
              <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-control bg-subtle px-3 py-2 text-[12.5px] text-ink-3">
                <span className="font-medium text-ink-2">{t("planning.moves")}</span>
                {movedTotals.gross_kg && <span>{t("cargo.totals.gross")} <QuantityText value={movedTotals.gross_kg} unit="KGM" conversions={false} className="tabular-nums text-ink" /></span>}
                {movedTotals.cbm && <span>{t("cargo.totals.volume")} <QuantityText value={movedTotals.cbm} unit="MTQ" conversions={false} className="tabular-nums text-ink" /></span>}
                {ctx.canFinance && movedTotals.value.map((v) => <span key={v.currency}>{t("cargo.totals.value")} <span className="tabular-nums text-ink">{v.amount} {v.currency}</span></span>)}
              </div>
            )}
            <Textarea label={t("planning.reason")} optional value={reason} onChange={setReason} rows={2} maxLength={500} />
          </>
        ) : (
          <>
            {candidates.query.isLoading ? (
              <p className="m-0 text-[13px] text-ink-4">{t("planning.loading")}</p>
            ) : others.length === 0 ? (
              <p className="m-0 text-[13px] text-ink-4">{t("planning.noCandidates", { customer: d.customer_name ?? "" })}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-card border border-line p-0">
                {others.map((s) => {
                  const why = mismatch(s);
                  return (
                    <li key={s.id} className={cn("flex items-start gap-3 px-3 py-2.5", why.length > 0 && "bg-subtle/60")}>
                      <Checkbox checked={mergeIds.includes(s.id)} disabled={why.length > 0 || (!mergeIds.includes(s.id) && mergeIds.length >= MAX_MERGE_SOURCES)} ariaLabel={t("planning.mergeOne", { ref: s.ref })} onChange={(c) => setMergeIds((p) => (c ? [...p, s.id] : p.filter((x) => x !== s.id)))} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
                          <span className="mono font-medium text-ink">{s.ref}</span>
                          <PhasePill phase={s.phase} size="sm" />
                          <span className="mono text-[12px] text-ink-4">{[s.pol, s.pod].join(" → ")}</span>
                        </div>
                        {why.length > 0 && <div className="mt-0.5 text-[12px] text-ink-4">{why.map((i) => issueText(t, locale, i)).join(" ")}</div>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <Textarea label={t("planning.mergeReason")} required value={reason} onChange={setReason} rows={2} maxLength={500} />
          </>
        )}
        {tried && <Issues issues={issues} />}
        {guard ? (
          <Callout tone="block">
            {guard}
          </Callout>
        ) : (
          <DialogError error={error} onReload={reload} />
        )}
      </form>
    </Dialog>
  );
}
