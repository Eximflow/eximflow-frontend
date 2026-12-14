"use client";

// SO-06 Create shipment from order — pick lines and quantities (default: what's still unallocated), mode and route.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Checkbox, CountryPicker, DateInput, Dialog, DialogBody, NumberInput, PortPicker, Segmented, Skeleton, useToast } from "@/components/ui";
import { dec } from "@/lib/api/sales/decimal";
import type { Fulfilment, SalesOrder, TransportMode } from "@/lib/api/sales";
import { defaultPicks, shipmentReadiness, useCombinableOrders, useCreateShipmentFromOrder, validatePicks, type ShipmentPick } from "@/lib/api/sales-orders";
import { ErrorPanel } from "@/components/patterns/states/states";
import { ProblemList, qty, useSalesT, useSalesTx } from "../shared";

const MODES: TransportMode[] = ["sea", "air", "road", "rail"];

export function ShipmentDialog({ open, onClose, so, fulfilment, loadError, retry }: { open: boolean; onClose: () => void; so: SalesOrder; fulfilment: Fulfilment | undefined; loadError?: unknown; retry?: () => void }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const create = useCreateShipmentFromOrder(so.id);
  // Fulfilment can arrive after this dialog opens. Follow it until the user
  // edits a quantity, including intentionally clearing the last selection.
  const [edited, setPicks] = useState<ShipmentPick[] | null>(null);
  const picks = edited ?? (fulfilment ? defaultPicks(so, fulfilment) : []);
  const [mode, setMode] = useState<TransportMode>("sea");
  const [pol, setPol] = useState("");
  const [pod, setPod] = useState("");
  const [dest, setDest] = useState("");
  const [etd, setEtd] = useState<string | null>(null);
  const [eta, setEta] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const readiness = shipmentReadiness(so);
  const lines = fulfilment?.lines.filter((l) => Number(l.unallocated) > 0) ?? [];

  const other = useCombinableOrders(so, open && readiness.ready);
  const [combined, setCombined] = useState<string[]>([]);

  const setQty = (orderId: string, lineId: string, quantity: string) =>
    setPicks((ps) => {
      const rest = (ps ?? picks).filter((p) => !(p.sales_order_id === orderId && p.line_id === lineId));
      return quantity ? [...rest, { sales_order_id: orderId, line_id: lineId, quantity }] : rest;
    });

  const toggleOrder = (orderId: string, on: boolean) => {
    const o = other.orders.find((x) => x.id === orderId);
    setCombined((c) => (on ? [...c, orderId] : c.filter((x) => x !== orderId)));
    setPicks((ps) => {
      const rest = (ps ?? picks).filter((p) => p.sales_order_id !== orderId);
      return on && o ? [...rest, ...defaultPicks(o.so, o.fulfilment)] : rest;
    });
  };

  const pickFor = (orderId: string, lineId: string) => {
    const i = picks.findIndex((p) => p.sales_order_id === orderId && p.line_id === lineId);
    return { i, quantity: picks[i]?.quantity ?? "" };
  };

  const submit = async () => {
    const extra = other.orders.filter((o) => combined.includes(o.id));
    const fm = new Map([...(fulfilment ? [[so.id, fulfilment] as const] : []), ...extra.map((o) => [o.id, o.fulfilment] as const)]);
    const e = validatePicks(picks, [so, ...extra.map((o) => o.so)], fm);
    setErrors(e);
    if (Object.keys(e).length) return;
    setError(null);
    // The server copies the remaining balance atomically. Keep explicit
    // picks for partial or combined orders, comparing decimal quantities exactly.
    const everything = lines.length === picks.length && lines.every((line) =>
      picks.some((p) => p.sales_order_id === so.id && p.line_id === line.line_id && dec(p.quantity).eq(line.unallocated)),
    );
    try {
      const shipment = await create.mutateAsync({
        body: { mode, pol: pol || null, pod: pod || null, destination_country: dest || null, etd: etd ? `${etd}T00:00:00Z` : null, eta: eta ? `${eta}T00:00:00Z` : null, copy_lines: everything },
        picks: everything ? undefined : picks,
      });
      toast(t("order.shipmentCreated", { ref: shipment.ref }), { tone: "ok", action: { label: t("common.open"), onClick: () => router.push(`/shipments/${shipment.id}`) } });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("order.shipmentTitle", { ref: so.ref })}
      description={t("order.shipmentDescription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={create.isPending} disabled={!fulfilment || !readiness.ready || !picks.length}>
            {t("actions.createShipment")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        {!readiness.ready && <ProblemList tone="block" problems={readiness.problems} />}
        {!fulfilment ? (
          loadError ? <ErrorPanel error={loadError} onRetry={retry} /> : <Skeleton className="h-11 w-full" />
        ) : lines.length === 0 ? (
          <p className="m-0 text-[13px] text-ink-3">{t("order.nothingToShip")}</p>
        ) : (
          <PickList orderId={so.id} lines={lines} pickFor={pickFor} setQty={setQty} errors={errors} />
        )}
        {fulfilment && readiness.ready && (other.loading || other.orders.length > 0) && (
          <fieldset className="m-0 flex min-w-0 flex-col gap-3 rounded-control border border-hairline p-3">
            <legend className="px-1 text-[12.5px] font-medium text-ink-2">{t("order.combineTitle", { buyer: so.customer_name ?? "" })}</legend>
            <p className="m-0 text-[12.5px] text-ink-4">{t("order.combineHint")}</p>
            {other.loading ? (
              <Skeleton className="h-11 w-full" />
            ) : (
              other.orders.map((o) => {
                const on = combined.includes(o.id);
                const open = o.fulfilment.lines.filter((l) => Number(l.unallocated) > 0);
                return (
                  <div key={o.id} className="flex flex-col gap-2">
                    <Checkbox checked={on} onChange={(v) => toggleOrder(o.id, v)} label={t("order.combineOrder", { ref: o.so.ref })} description={t("order.combineLines", { count: open.length })} />
                    {on && <PickList orderId={o.id} lines={open} pickFor={pickFor} setQty={setQty} errors={errors} />}
                  </div>
                );
              })
            )}
          </fieldset>
        )}
        <div className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-medium text-ink-2">{t("order.mode")}</span>
          <Segmented label={t("order.mode")} value={mode} onChange={setMode} items={MODES.map((m) => ({ key: m, label: tx(`order.modes.${m}`) }))} />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <PortPicker label={t("order.pol")} optional value={pol} onChange={setPol} />
          <PortPicker label={t("order.pod")} optional value={pod} onChange={setPod} />
          <CountryPicker label={t("fields.destinationCountry")} optional value={dest} onChange={setDest} />
          <div className="grid grid-cols-2 gap-3">
            <DateInput label={t("order.etd")} optional value={etd} onChange={setEtd} />
            <DateInput label={t("order.eta")} optional value={eta} onChange={setEta} min={etd ?? undefined} />
          </div>
        </div>
        {(errors._ || error) && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {errors._ ?? error}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}

function PickList({
  orderId,
  lines,
  pickFor,
  setQty,
  errors,
}: {
  orderId: string;
  lines: Fulfilment["lines"];
  pickFor: (orderId: string, lineId: string) => { i: number; quantity: string };
  setQty: (orderId: string, lineId: string, quantity: string) => void;
  errors: Record<string, string>;
}) {
  const t = useSalesT();
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {lines.map((l) => {
        const { i, quantity } = pickFor(orderId, l.line_id);
        return (
          <li key={l.line_id} className="grid grid-cols-1 items-end gap-2 rounded-control border border-hairline p-3 sm:grid-cols-[minmax(0,1fr)_180px]">
            <span className="min-w-0 text-[13px]">
              <span className="font-medium">
                {l.line_no}. {l.description}
              </span>
              <span className="block text-[12px] text-ink-4">{t("order.leftToShip", { qty: qty(l.unallocated), unit: l.unit })}</span>
            </span>
            <NumberInput label={t("order.shipQty", { n: l.line_no })} labelHidden value={quantity} onChange={(v) => setQty(orderId, l.line_id, v)} scale={3} min="0" max={l.unallocated} suffix={l.unit} error={i >= 0 ? errors[`${i}.quantity`] : undefined} />
          </li>
        );
      })}
    </ul>
  );
}
