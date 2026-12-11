"use client";

// STK-03 Allocate stock
import { useMemo, useState } from "react";
import { Button, Dialog, NumberInput, Segmented, Select, useToast } from "@/components/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useT } from "@/lib/i18n";
import { cmp } from "@/lib/api/products/decimal";
import { SALES_ORDERS, SHIPMENTS } from "@/lib/api/purchasing";
import { allocationIssue, placeName, stockApi, stockKeys, suggestFefo, type AllocationSubject } from "@/lib/api/stock";
import { useLocationNames, useLots } from "@/lib/api/stock/hooks";
import { useApiErrorText, useIssueText, useToday } from "@/components/products/shared";
import { ExpiryText, Qty } from "./common";

interface Pick {
  lot_id: string;
  quantity: string;
}

/** Reserve lots to a sales order or shipment; "Suggest lots" fills picks first-expiry-first. */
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
  const [kind, setKind] = useState<AllocationSubject>("sales_order");
  const [subject, setSubject] = useState("");
  const [qty, setQty] = useState("");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [shortfall, setShortfall] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const productId_ = product || fixedLot?.product_id || "";
  const candidates = lots.items.filter((l) => l.product_id === productId_ && cmp(l.on_hand_qty, 0) > 0).sort((a, b) => (a.expires_on ?? "9999").localeCompare(b.expires_on ?? "9999"));
  const unit = candidates[0]?.unit ?? "";
  const subjects = kind === "sales_order" ? SALES_ORDERS.map((s) => ({ value: s.id, label: `${s.ref} · ${s.buyer}` })) : SHIPMENTS.map((s) => ({ value: s.id, label: s.ref }));

  const suggest = () => {
    if (!qty) return;
    const r = suggestFefo(lots.items, productId_, qty, today);
    setPicks(r.picks.map((p) => ({ lot_id: p.lot_id, quantity: p.quantity })));
    setShortfall(r.shortfall);
  };
  const setPick = (lot: string, q: string) => setPicks((ps) => (ps.some((p) => p.lot_id === lot) ? ps.map((p) => (p.lot_id === lot ? { ...p, quantity: q } : p)) : [...ps, { lot_id: lot, quantity: q }]));
  const pickIssues = picks
    .filter((p) => p.quantity && p.quantity !== "0")
    .map((p) => {
      const l = lots.items.find((x) => x.id === p.lot_id);
      return l ? { lot: p.lot_id, issue: allocationIssue(l, p.quantity, today) } : null;
    })
    .filter((x): x is { lot: string; issue: ReturnType<typeof allocationIssue> } => !!x && !!x.issue);
  const active = picks.filter((p) => p.quantity && Number(p.quantity) > 0);

  const submit = async () => {
    setError(null);
    if (!subject || !active.length || pickIssues.length) return;
    setBusy(true);
    try {
      for (const p of active) await stockApi().allocate(p.lot_id, { subject_type: kind, subject_id: subject, quantity: p.quantity });
      const ref = subjects.find((s) => s.value === subject)?.label.split(" · ")[0] ?? "";
      toast(t("allocate.done", { count: active.length, ref }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorText(err));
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
          <Button variant="primary" loading={busy} disabled={!subject || !active.length || pickIssues.length > 0} onClick={() => void submit()}>
            {t("allocate.confirm", { count: active.length })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {!fixedLot && <Select label={t("allocate.product")} value={product} onChange={(v) => { setProduct(v); setPicks([]); }} options={products} placeholder={t("allocate.pickProduct")} className="sm:col-span-2" />}
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t("allocate.for")}</span>
            <Segmented label={t("allocate.for")} value={kind} onChange={(k) => { setKind(k); setSubject(""); }} items={[{ key: "sales_order", label: t("allocate.salesOrder") }, { key: "shipment", label: t("allocate.shipment") }]} />
          </div>
          <Select label={kind === "sales_order" ? t("allocate.salesOrder") : t("allocate.shipment")} required value={subject} onChange={setSubject} options={subjects} placeholder={t("allocate.pickSubject")} />
          <NumberInput label={t("allocate.quantity", { unit })} value={qty} onChange={setQty} scale={3} min="0" suffix={<span className="text-[12px] text-ink-4">{unit}</span>} />
          <div className="flex items-end">
            <Button variant="secondary" onClick={suggest} disabled={!qty || !productId_}>
              {t("allocate.suggest")}
            </Button>
          </div>
        </div>
        {shortfall !== "0" && picks.length > 0 && <p className="m-0 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">{t("allocate.shortfall", { qty: shortfall, unit })}</p>}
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
