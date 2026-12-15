"use client";

// STK-03 Allocate stock
import { useMemo, useRef, useState } from "react";
import { Button, Dialog, NumberInput, Segmented, Select, useToast } from "@/components/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useT } from "@/lib/i18n";
import { cmp, sub, toPlain } from "@/lib/api/products/decimal";
import { useSalesOrder, useSalesOrders } from "@/lib/api/sales-orders/hooks";
import { useShipmentLines, useShipmentList } from "@/lib/api/shipments/hooks";
import { allocationIssue, placeName, stockApi, stockKeys } from "@/lib/api/stock";
import { useLocationNames, useLots, useSuggestFefo } from "@/lib/api/stock/hooks";
import { useApiErrorText, useIssueText, useToday } from "@/components/products/shared";
import { ExpiryText, Qty } from "./common";

interface Pick {
  lot_id: string;
  quantity: string;
}

type Kind = "sales_order" | "shipment";

/**
 * Reserve lots to one line of a sales order or a shipment (the backend reserves against lines, ADR 0140). "Suggest
 * lots" asks the backend for a first-expiry-first plan. Each reservation is sent with the lot's version (If-Match).
 */
export function AllocateDialog({ productId, lotId, onClose }: { productId?: string | null; lotId?: string | null; onClose: () => void }) {
  const t = useT("purchasing");
  const issueText = useIssueText("purchasing");
  const errorText = useApiErrorText("purchasing");
  const toast = useToast();
  const today = useToday();
  const client = useQueryClient();
  const lots = useLots({ limit: 200 });
  const names = useLocationNames();
  const products = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of lots.items) if (l.status === "available") m.set(l.product_id, `${l.product_sku} · ${l.product_name}`);
    return [...m].map(([value, label]) => ({ value, label }));
  }, [lots.items]);
  const fixedLot = lots.items.find((l) => l.id === lotId);
  const [product, setProduct] = useState(productId ?? fixedLot?.product_id ?? "");
  const [kind, setKind] = useState<Kind>("sales_order");
  const [subject, setSubject] = useState("");
  const [line, setLine] = useState("");
  const [qty, setQty] = useState("");
  const [picks, setPicks] = useState<Pick[]>([]);
  const revision = useRef(0);
  const resetSuggestion = () => {
    revision.current++;
    setPicks([]);
    setShortfall("0");
    setError(null);
  };
  const [shortfall, setShortfall] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const productId_ = product || fixedLot?.product_id || "";
  const candidates = lots.items.filter((l) => l.product_id === productId_ && cmp(l.on_hand_qty, 0) > 0).sort((a, b) => (a.expires_on ?? "9999").localeCompare(b.expires_on ?? "9999"));
  const unit = candidates[0]?.unit ?? "";
  // Orders and shipments that still take stock, then the line of the chosen one that is for this product.
  const orders = useSalesOrders({ status: ["draft", "pi_issued", "confirmed", "partially_shipped"], limit: 100 }, { enabled: kind === "sales_order" });
  const shipments = useShipmentList({}, { enabled: kind === "shipment", limit: 100 });
  const order = useSalesOrder(kind === "sales_order" ? subject || null : null);
  const shipmentLines = useShipmentLines(subject, { enabled: kind === "shipment" && !!subject });
  const subjects =
    kind === "sales_order"
      ? orders.items.map((o) => ({ value: o.id, label: `${o.ref} · ${o.customer_name ?? ""}` }))
      : shipments.items.filter((x) => x.status === "open" || x.status === "on_hold").map((x) => ({ value: x.id, label: `${x.ref} · ${x.customer_name ?? ""}` }));
  const lineOptions = (
    kind === "sales_order"
      ? (order.data?.lines ?? []).filter((x) => x.product_id === productId_).map((x) => ({ value: x.id, label: `${x.line_no} · ${x.description} · ${toPlain(sub(x.quantity, x.cancelled_qty))} ${x.unit}` }))
      : (shipmentLines.data ?? []).filter((x) => x.product_id === productId_).map((x) => ({ value: x.id, label: `${x.line_no} · ${x.description} · ${x.quantity} ${x.quantity_unit}` }))
  ) as { value: string; label: string }[];
  const suggestion = useSuggestFefo();

  const suggest = async () => {
    if (!qty || cmp(qty, 0) <= 0) return;
    const request = ++revision.current;
    setError(null);
    try {
      const r = await suggestion.mutateAsync({ product_id: productId_, quantity: qty });
      if (request !== revision.current) return;
      setPicks(r.lots.map((p) => ({ lot_id: p.lot_id, quantity: toPlain(p.take) })));
      setShortfall(r.shortfall);
    } catch (err) {
      if (request === revision.current) setError(allocateError(err));
    }
  };
  const allocateError = errorText;
  const setPick = (lot: string, q: string) => setPicks((ps) => (ps.some((p) => p.lot_id === lot) ? ps.map((p) => (p.lot_id === lot ? { ...p, quantity: q } : p)) : [...ps, { lot_id: lot, quantity: q }]));
  const pickIssues = picks
    .filter((p) => p.quantity && p.quantity !== "0")
    .map((p) => {
      const l = lots.items.find((x) => x.id === p.lot_id);
      return l ? { lot: p.lot_id, issue: allocationIssue(l, p.quantity, today) } : null;
    })
    .filter((x): x is { lot: string; issue: ReturnType<typeof allocationIssue> } => !!x && !!x.issue);
  // Only lots that are loaded can be reserved (the table lists the same ones); a pick outside them is left out.
  const active = picks.filter((p) => p.quantity && Number(p.quantity) > 0 && lots.items.some((x) => x.id === p.lot_id));

  const refOf = () => subjects.find((s) => s.value === subject)?.label.split(" · ")[0] ?? "";
  const submit = async () => {
    setError(null);
    if (!subject || !line || !active.length || pickIssues.length) return;
    setBusy(true);
    let done = 0;
    try {
      for (const p of active) {
        const lot = lots.items.find((x) => x.id === p.lot_id)!;
        const target = kind === "sales_order" ? { sales_order_line_id: line } : { shipment_line_id: line };
        // The quantity is in the lot's unit: say so, or the backend reads it in the line's unit.
        await stockApi().allocate(p.lot_id, { ...target, quantity: p.quantity, unit: lot.unit }, lot.version);
        done += 1;
        // A reserved lot is not sent again if a later one fails and the person retries.
        setPicks((ps) => ps.filter((x) => x.lot_id !== p.lot_id));
      }
      toast(t("allocate.done", { count: done, ref: refOf() }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(allocateError(err));
      if (done) toast(t("allocate.done", { count: done, ref: refOf() }), { tone: "ok" });
    } finally {
      setBusy(false);
      await client.invalidateQueries({ queryKey: stockKeys.all });
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("allocate.title")}
      description={t("allocate.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={busy} disabled={!subject || !line || !active.length || pickIssues.length > 0} onClick={() => void submit()}>
            {t("allocate.confirm", { count: active.length })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {!fixedLot && <Select label={t("allocate.product")} value={product} onChange={(v) => { setProduct(v); resetSuggestion(); setLine(""); }} options={products} placeholder={t("allocate.pickProduct")} className="sm:col-span-2" />}
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t("allocate.for")}</span>
            <Segmented label={t("allocate.for")} value={kind} onChange={(k) => { setKind(k); setSubject(""); setLine(""); }} items={[{ key: "sales_order", label: t("allocate.salesOrder") }, { key: "shipment", label: t("allocate.shipment") }]} />
          </div>
          <Select label={kind === "sales_order" ? t("allocate.salesOrder") : t("allocate.shipment")} required value={subject} onChange={(v) => { setSubject(v); setLine(""); }} options={subjects} placeholder={t("allocate.pickSubject")} emptyText={kind === "sales_order" ? t("allocate.noOrders") : t("allocate.noShipments")} />
          <Select label={t("allocate.line")} required value={line} onChange={setLine} options={lineOptions} placeholder={t("allocate.pickLine")} disabled={!subject || !productId_} hint={subject && productId_ && lineOptions.length === 0 && !order.isLoading && !shipmentLines.isLoading ? t("allocate.noLine") : undefined} />
          <NumberInput label={t("allocate.quantity", { unit })} value={qty} onChange={(value) => {
            if (value !== qty) resetSuggestion();
            setQty(value);
          }} scale={3} min="0" suffix={<span className="text-[12px] text-ink-4">{unit}</span>} />
          <div className="flex items-end">
            <Button variant="secondary" loading={suggestion.isPending} onClick={() => void suggest()} disabled={!qty || cmp(qty, 0) <= 0 || !productId_}>
              {t("allocate.suggest")}
            </Button>
          </div>
        </div>
        {cmp(shortfall, 0) > 0 && <p className="m-0 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">{t("allocate.shortfall", { qty: shortfall, unit })}</p>}
        {productId_ && (
          <div className="overflow-x-auto rounded-card border border-hairline">
            <table className="table-stack w-full min-w-[560px] border-collapse text-[13px]">
              <thead className="bg-subtle text-[12px] text-ink-4">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{t("stock.lot")}</th>
                  <th className="px-3 py-2 text-start font-medium">{t("stock.expiry")}</th>
                  <th className="px-3 py-2 text-end font-medium">{t("stock.free")}</th>
                  <th className="px-3 py-2 text-end font-medium">{t("allocate.reserve")}</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((l) => {
                  const pick = picks.find((p) => p.lot_id === l.id);
                  const issue = pickIssues.find((x) => x.lot === l.id)?.issue;
                  return (
                    <tr key={l.id} className="border-t border-line-soft">
                      <td data-stack="title" className="px-3 py-2">
                        <span className="mono text-ink">{l.ref}</span>
                        <span className="ms-2 text-[12px] text-ink-4">{placeName(l.location_id, l.location_label, names.data)}</span>
                      </td>
                      <td data-label={t("stock.expiry")} className="px-3 py-2">
                        <ExpiryText date={l.expires_on} state={l.expiry_state} />
                      </td>
                      <td data-label={t("stock.free")} className="px-3 py-2 text-end">
                        <Qty value={l.available_qty} unit={l.unit} />
                      </td>
                      <td data-label={t("allocate.reserve")} className="w-[180px] px-3 py-1.5">
                        <div className="max-md:inline-block max-md:w-44 max-md:text-start max-md:align-middle">
                          <NumberInput label={t("allocate.reserveFrom", { lot: l.ref })} labelHidden value={pick?.quantity ?? ""} onChange={(v) => setPick(l.id, v)} scale={3} min="0" error={issue ? issueText(issue) : undefined} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
