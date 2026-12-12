"use client";

// SHP-02 New shipment: from a confirmed sales order (the default: parties, terms and lines come with it) or blank,
// export or import. Blank asks for the buyer (supplier for imports), countries, Incoterm and place, payment, mode,
// ports and dates; freight terms and insurance follow from the Incoterm and stay editable. "Draft with AI" fills the
// blank form from an email or PO (each field reviewed). Creates once even when retried; opens the new shipment.
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Button, Checkbox, CountryPicker, DateInput, Dialog, IncotermPicker, NumberInput, PartyPicker, PortPicker, RecordPicker, Segmented, Select, TextInput, useToast, type Option } from "@/components/ui";
import { DraftWithAiButton } from "@/components/ai";
import { useCountryPacks } from "@/lib/api/me";
import { useCreateShipment, useCreateShipmentFromOrder, useShipmentPeople, type ShipmentCreateInput, type TradeDirection, type TransportMode } from "@/lib/api/shipments";
import { defaultFreightTerms, defaultInsurance } from "@/lib/api/shipments/logic";
import { useShipT } from "./i18n";
import { DialogActions, DialogError, fieldErrorsOf, useResetOnOpen } from "./dialogs/common";

type Source = "order" | "blank";
type Incoterm = ShipmentCreateInput["incoterm"];
type Payment = ShipmentCreateInput["payment_method"];

interface Blank {
  trade_direction: TradeDirection;
  customer_id: string;
  destination_country: string;
  origin_country: string;
  incoterm: Incoterm | "";
  incoterm_place: string;
  freight_terms: "prepaid" | "collect" | "";
  insurance_responsibility: "seller" | "buyer" | "";
  payment_method: Payment | "";
  payment_terms_days: string;
  mode: TransportMode;
  is_fcl: boolean;
  pol: string;
  pod: string;
  etd: string | null;
  eta: string | null;
  owner_user_id: string;
}

const day = (d: string | null) => (d ? `${d}T00:00:00Z` : null);

export function NewShipmentDialog({ open, onClose, salesOrderId }: { open: boolean; onClose: () => void; salesOrderId?: string }) {
  const t = useShipT();
  const toast = useToast();
  const router = useRouter();
  const formId = useId();
  const people = useShipmentPeople();
  const packs = useCountryPacks();
  const home = packs.data?.home ?? "";
  const fromOrder = useCreateShipmentFromOrder();
  const create = useCreateShipment();
  const [source, setSource] = useState<Source>("order");
  const [order, setOrder] = useState(salesOrderId ? `sales_order:${salesOrderId}` : "");
  const [copyLines, setCopyLines] = useState(true);
  const [tried, setTried] = useState(false);
  const empty = (): Blank => ({ trade_direction: "export", customer_id: "", destination_country: "", origin_country: home, incoterm: "", incoterm_place: "", freight_terms: "", insurance_responsibility: "", payment_method: "", payment_terms_days: "", mode: "sea", is_fcl: true, pol: "", pod: "", etd: null, eta: null, owner_user_id: "" });
  const [b, setB] = useState<Blank>(empty);
  const busy = fromOrder.isPending || create.isPending;
  const error = source === "order" ? fromOrder.error : create.error;
  const errs = fieldErrorsOf(error);

  useResetOnOpen(open ? `${salesOrderId ?? ""}|${home}` : null, () => {
    setSource(salesOrderId ? "order" : "order");
    setOrder(salesOrderId ? `sales_order:${salesOrderId}` : "");
    setCopyLines(true);
    setTried(false);
    setB(empty());
  });
  useEffect(() => {
    if (open) {
      fromOrder.reset();
      create.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clear the last attempt's error when it opens
  }, [open]);

  const set = <K extends keyof Blank>(k: K, v: Blank[K]) => setB((p) => ({ ...p, [k]: v }));
  const setDirection = (d: TradeDirection) => setB((p) => ({ ...p, trade_direction: d, origin_country: d === "export" ? home : "", destination_country: d === "import" ? home : "" }));
  const setIncoterm = (i: string) => setB((p) => ({ ...p, incoterm: i as Incoterm, freight_terms: (defaultFreightTerms(i as Incoterm) ?? "") as Blank["freight_terms"], insurance_responsibility: (defaultInsurance(i as Incoterm) ?? "") as Blank["insurance_responsibility"] }));

  const missing = {
    order: source === "order" && !order,
    customer_id: source === "blank" && !b.customer_id,
    destination_country: source === "blank" && !b.destination_country,
    incoterm: source === "blank" && !b.incoterm,
    payment_method: source === "blank" && !b.payment_method,
    eta: source === "blank" && !!b.etd && !!b.eta && b.eta < b.etd,
  };
  const req = (k: keyof typeof missing) => (tried && missing[k] ? (k === "eta" ? t("create.etaBeforeEtd") : t("create.required")) : undefined);

  const opened = (ref: string) => {
    toast(t("create.created", { ref }), { tone: "ok" });
    onClose();
    router.push(`/shipments/${ref}`);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.values(missing).some(Boolean)) return;
    if (source === "order") {
      const id = order.split(":").pop()!;
      fromOrder.mutate({ salesOrderId: id, body: { copy_lines: copyLines, mode: b.mode, pol: b.pol || null, pod: b.pod || null, etd: day(b.etd), eta: day(b.eta), owner_user_id: b.owner_user_id || null } }, { onSuccess: (s) => opened(s.ref) });
      return;
    }
    create.mutate(
      {
        trade_direction: b.trade_direction,
        trade_flow: "direct", // TODO(sync): trade_flow is a new required field; the form does not ask for it yet (default direct)
        customer_id: b.customer_id,
        destination_country: b.destination_country,
        origin_country: b.origin_country || null,
        incoterm: b.incoterm as Incoterm,
        incoterm_place: b.incoterm_place || null,
        freight_terms: b.freight_terms || null,
        insurance_responsibility: b.insurance_responsibility || null,
        payment_method: b.payment_method as Payment,
        payment_terms_days: b.payment_terms_days ? Number(b.payment_terms_days) : null,
        mode: b.mode,
        is_fcl: b.is_fcl,
        pol: b.pol || null,
        pod: b.pod || null,
        etd: day(b.etd),
        eta: day(b.eta),
        owner_user_id: b.owner_user_id || null,
      },
      { onSuccess: (s) => opened(s.ref) },
    );
  };

  const opt = (keys: readonly string[], prefix: string): Option[] => keys.map((k) => ({ value: k, label: t(`${prefix}.${k}` as never) }));
  const isImport = b.trade_direction === "import";

  const routeFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <Select label={t("parties.mode")} value={b.mode} onChange={(m) => set("mode", m as TransportMode)} options={opt(["sea", "air", "road", "rail", "multimodal"], "mode")} />
      <div className="flex items-end pb-2">
        <Checkbox label={t("parties.fcl")} checked={b.is_fcl} onChange={(x) => set("is_fcl", x)} disabled={b.mode !== "sea"} />
      </div>
      <PortPicker label={t("parties.pol")} optional value={b.pol} onChange={(x) => set("pol", x)} error={errs.pol} />
      <PortPicker label={t("parties.pod")} optional value={b.pod} onChange={(x) => set("pod", x)} error={errs.pod} />
      <DateInput label={t("parties.etd")} optional value={b.etd} onChange={(x) => set("etd", x)} error={errs.etd} />
      <DateInput label={t("parties.eta")} optional value={b.eta} onChange={(x) => set("eta", x)} min={b.etd ?? undefined} error={req("eta") ?? errs.eta} />
      <Select label={t("parties.owner")} value={b.owner_user_id} onChange={(x) => set("owner_user_id", x)} options={people.people.map((p) => ({ value: p.id, label: p.name }))} placeholder={t("create.ownerPlaceholder")} />
    </div>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      size="lg"
      title={t("create.title")}
      description={source === "order" ? t("create.fromOrderDescription") : t("create.blankDescription")}
      footer={<DialogActions form={formId} onCancel={onClose} busy={busy} primary={t("create.action")} />}
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4 px-5 py-4" data-screen="SHP-02">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented label={t("create.source")} value={source} onChange={(s) => (setSource(s), setTried(false))} items={[{ key: "order", label: t("create.fromOrder") }, { key: "blank", label: t("create.blank") }]} />
          {source === "blank" && (
            <DraftWithAiButton
              formKind="shipment"
              current={b as unknown as Record<string, unknown>}
              size="sm"
              onApply={(values) => setB((p) => ({ ...p, ...Object.fromEntries(Object.entries(values).filter(([k]) => k in p)) }) as Blank)}
            />
          )}
        </div>

        {source === "order" ? (
          <>
            <RecordPicker label={t("create.order")} required types={["sales_order"]} value={order} onChange={setOrder} error={req("order") ?? errs.sales_order_id} hint={t("create.orderHint")} />
            <Checkbox label={t("create.copyLines")} description={t("create.copyLinesHint")} checked={copyLines} onChange={setCopyLines} />
            {routeFields}
          </>
        ) : (
          <>
            <Segmented label={t("create.direction")} value={b.trade_direction} onChange={setDirection} items={[{ key: "export", label: t("direction.export") }, { key: "import", label: t("direction.import") }]} />
            <div className="grid gap-3 sm:grid-cols-2">
              <PartyPicker label={isImport ? t("parties.supplier") : t("parties.customer")} required role={isImport ? "supplier" : "customer"} value={b.customer_id} onChange={(x) => set("customer_id", x)} error={req("customer_id") ?? errs.customer_id} />
              <CountryPicker label={isImport ? t("create.originCountry") : t("create.destinationCountry")} required value={isImport ? b.origin_country : b.destination_country} onChange={(x) => set(isImport ? "origin_country" : "destination_country", x)} error={isImport ? errs.origin_country : (req("destination_country") ?? errs.destination_country)} />
              <IncotermPicker label={t("parties.incoterm")} required value={b.incoterm} onChange={setIncoterm} error={req("incoterm") ?? errs.incoterm} mode={b.mode === "sea" ? "sea" : undefined} />
              <TextInput label={t("parties.incotermPlace")} optional value={b.incoterm_place} onChange={(x) => set("incoterm_place", x)} />
              <Select label={t("parties.freightTerms")} value={b.freight_terms} onChange={(x) => set("freight_terms", x as Blank["freight_terms"])} options={opt(["prepaid", "collect"], "freightTerms")} hint={b.incoterm ? t("parties.fromIncoterm", { incoterm: b.incoterm }) : undefined} />
              <Select label={t("parties.insurance")} value={b.insurance_responsibility} onChange={(x) => set("insurance_responsibility", x as Blank["insurance_responsibility"])} options={opt(["seller", "buyer"], "insurance")} />
              <Select label={t("parties.payment")} required value={b.payment_method} onChange={(x) => set("payment_method", x as Payment)} options={opt(["advance", "lc_sight", "lc_usance", "cad", "dp", "da", "open_account", "mixed"], "payment")} error={req("payment_method") ?? errs.payment_method} />
              <NumberInput label={t("parties.paymentDays")} optional value={b.payment_terms_days} onChange={(x) => set("payment_terms_days", x)} min="0" max="365" scale={0} />
            </div>
            {routeFields}
          </>
        )}
        <DialogError error={error && Object.keys(errs).length === 0 ? error : null} />
        {source === "blank" && <Button variant="link" className="self-start" onClick={() => setSource("order")}>{t("create.useOrder")}</Button>}
      </form>
    </Dialog>
  );
}
