"use client";

// SHP-04 Edit parties and terms: parties by role (free-text fallbacks for consignee and notify, as an LC often words
// them), Incoterm with the freight terms and insurance that follow from it (editable), payment, mode and places.
// Saved with If-Match; a 412 opens the field-by-field conflict dialog (W-05, "Keep mine / Take theirs").
import { useId, useMemo, useState } from "react";
import { Drawer, IncotermPicker, PartyPicker, PlacePicker, PortPicker, Select, TextInput, Textarea, DateInput, NumberInput, Button, Checkbox, useToast, type Option } from "@/components/ui";
import { DraftWithAiButton } from "@/components/ai";
import { useRecordWrite, type ConflictField } from "@/components/patterns";
import { useShipmentPeople, useShipmentWriter, type ShipmentDetail, type ShipmentUpdate } from "@/lib/api/shipments";
import { defaultFreightTerms, defaultInsurance } from "@/lib/api/shipments/logic";
import { useShipT } from "../i18n";
import type { ShipmentRecordCtx } from "../record/context";
import { DialogError, fieldErrorsOf, useResetOnOpen } from "./common";

type Form = Required<Pick<ShipmentUpdate, "shipper_id" | "consignee_id" | "consignee_text" | "notify_party_id" | "notify_text" | "forwarder_id" | "cha_id" | "incoterm" | "incoterm_place" | "freight_terms" | "insurance_responsibility" | "payment_method" | "payment_terms_days" | "mode" | "is_fcl" | "packing_material" | "place_of_receipt" | "place_of_delivery" | "pol" | "pod" | "etd" | "eta" | "owner_user_id" | "notes">>;

const KEYS: (keyof Form)[] = ["shipper_id", "consignee_id", "consignee_text", "notify_party_id", "notify_text", "forwarder_id", "cha_id", "incoterm", "incoterm_place", "freight_terms", "insurance_responsibility", "payment_method", "payment_terms_days", "mode", "is_fcl", "packing_material", "place_of_receipt", "place_of_delivery", "pol", "pod", "etd", "eta", "owner_user_id", "notes"];

function fromDetail(d: ShipmentDetail): Form {
  const f = {} as Record<string, unknown>;
  for (const k of KEYS) f[k] = (d as unknown as Record<string, unknown>)[k] ?? null;
  return f as Form;
}

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : null);

export function TermsDialog({ ctx, open, onClose }: { ctx: ShipmentRecordCtx; open: boolean; onClose: () => void }) {
  const t = useShipT();
  const toast = useToast();
  const form = useId();
  const d = ctx.detail;
  const writer = useShipmentWriter(ctx.id);
  const people = useShipmentPeople();
  const [v, setV] = useState<Form>(() => fromDetail(d));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [freightTouched, setFreightTouched] = useState(false);
  const [insuranceTouched, setInsuranceTouched] = useState(false);

  useResetOnOpen(open ? "open" : null, () => {
    setV(fromDetail(d));
    setError(null);
    setFreightTouched(false);
    setInsuranceTouched(false);
    // Reset only when the drawer opens, not on every live refresh behind it.
  });

  const fields: ConflictField[] = useMemo(
    () => [
      { key: "incoterm", label: t("parties.incoterm") },
      { key: "incoterm_place", label: t("parties.incotermPlace") },
      { key: "freight_terms", label: t("parties.freightTerms") },
      { key: "insurance_responsibility", label: t("parties.insurance") },
      { key: "payment_method", label: t("parties.payment") },
      { key: "consignee_text", label: t("parties.consignee") },
      { key: "notify_text", label: t("parties.notify") },
      { key: "pol", label: t("parties.pol") },
      { key: "pod", label: t("parties.pod") },
      { key: "notes", label: t("parties.notes") },
    ],
    [t],
  );
  const write = useRecordWrite<ShipmentDetail>({
    record: d,
    noun: t("record.noun"),
    fields,
    save: (patch, ifMatch) => writer.save(patch as ShipmentUpdate, ifMatch),
    reload: writer.reload,
    onSaved: () => void writer.refresh(),
  });

  const set = <K extends keyof Form>(k: K, value: Form[K]) => setV((p) => ({ ...p, [k]: value }));
  const setIncoterm = (incoterm: string) =>
    setV((p) => ({
      ...p,
      incoterm: incoterm as Form["incoterm"],
      freight_terms: freightTouched ? p.freight_terms : (defaultFreightTerms(incoterm as ShipmentDetail["incoterm"]) ?? null),
      insurance_responsibility: insuranceTouched ? p.insurance_responsibility : (defaultInsurance(incoterm as ShipmentDetail["incoterm"]) ?? null),
    }));

  const errors = fieldErrorsOf(error);
  const patch = useMemo(() => {
    const base = fromDetail(d);
    const out: Partial<Form> = {};
    for (const k of KEYS) if (JSON.stringify(v[k]) !== JSON.stringify(base[k])) (out as Record<string, unknown>)[k] = v[k];
    return out;
  }, [v, d]);
  const dirty = Object.keys(patch).length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dirty) return onClose();
    setSaving(true);
    setError(null);
    try {
      const saved = await write.save(patch as Partial<ShipmentDetail>);
      if (saved) {
        toast(t("parties.saved"), { tone: "ok" });
        onClose();
      }
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const opt = (keys: readonly string[], prefix: string): Option[] => keys.map((k) => ({ value: k, label: t(`${prefix}.${k}` as never) }));
  const isImport = d.trade_direction === "import";

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        // A modal drawer blocks and dismisses on clicks in the conflict dialog (#337): go non-modal while it is open.
        modal={!write.conflictOpen}
        size="md"
        title={t("parties.editTitle")}
        description={t("parties.editDescription", { ref: d.ref })}
        actions={
          <DraftWithAiButton
            formKind="shipment_terms"
            subject={{ type: "shipment", id: d.id }}
            current={v as unknown as Record<string, unknown>}
            size="sm"
            onApply={(values) => setV((p) => ({ ...p, ...Object.fromEntries(Object.entries(values).filter(([k]) => KEYS.includes(k as keyof Form))) }))}
          />
        }
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              {t("dialogs.cancel")}
            </Button>
            <Button variant="primary" type="submit" form={form} loading={saving} disabled={!dirty}>
              {t("parties.save")}
            </Button>
          </div>
        }
      >
        <form id={form} onSubmit={submit} noValidate className="flex flex-col gap-6 px-5 py-4" data-screen="SHP-04">
          <section className="flex flex-col gap-3">
            <h3 className="m-0 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("parties.partiesTitle")}</h3>
            <PartyPicker label={isImport ? t("parties.shipperSupplier") : t("parties.shipper")} value={v.shipper_id ?? ""} onChange={(x) => set("shipper_id", x || null)} role={isImport ? "supplier" : undefined} error={errors.shipper_id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <PartyPicker label={t("parties.consignee")} value={v.consignee_id ?? ""} onChange={(x) => set("consignee_id", x || null)} role="consignee" error={errors.consignee_id} />
              <TextInput label={t("parties.consigneeText")} value={v.consignee_text ?? ""} onChange={(x) => set("consignee_text", x || null)} hint={t("parties.textHint")} error={errors.consignee_text} />
              <PartyPicker label={t("parties.notify")} value={v.notify_party_id ?? ""} onChange={(x) => set("notify_party_id", x || null)} role="notify_party" error={errors.notify_party_id} />
              <TextInput label={t("parties.notifyText")} value={v.notify_text ?? ""} onChange={(x) => set("notify_text", x || null)} error={errors.notify_text} />
              <PartyPicker label={t("parties.forwarder")} value={v.forwarder_id ?? ""} onChange={(x) => set("forwarder_id", x || null)} role="freight_forwarder" error={errors.forwarder_id} />
              <PartyPicker label={t("parties.broker")} value={v.cha_id ?? ""} onChange={(x) => set("cha_id", x || null)} role="customs_broker" error={errors.cha_id} />
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="m-0 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("parties.termsTitle")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <IncotermPicker label={t("parties.incoterm")} value={v.incoterm ?? ""} onChange={setIncoterm} required error={errors.incoterm} mode={v.mode === "sea" ? "sea" : undefined} />
              <TextInput label={t("parties.incotermPlace")} value={v.incoterm_place ?? ""} onChange={(x) => set("incoterm_place", x || null)} error={errors.incoterm_place} />
              <Select
                label={t("parties.freightTerms")}
                value={v.freight_terms ?? ""}
                onChange={(x) => {
                  setFreightTouched(true);
                  set("freight_terms", x as Form["freight_terms"]);
                }}
                options={opt(["prepaid", "collect"], "freightTerms")}
                hint={!freightTouched && v.incoterm ? t("parties.fromIncoterm", { incoterm: v.incoterm }) : undefined}
              />
              <Select
                label={t("parties.insurance")}
                value={v.insurance_responsibility ?? ""}
                onChange={(x) => {
                  setInsuranceTouched(true);
                  set("insurance_responsibility", x as Form["insurance_responsibility"]);
                }}
                options={opt(["seller", "buyer"], "insurance")}
                hint={!insuranceTouched && v.incoterm ? t("parties.fromIncoterm", { incoterm: v.incoterm }) : undefined}
              />
              <Select label={t("parties.payment")} value={v.payment_method ?? ""} onChange={(x) => set("payment_method", x as Form["payment_method"])} options={opt(["advance", "lc_sight", "lc_usance", "cad", "dp", "da", "open_account", "mixed"], "payment")} required />
              <NumberInput label={t("parties.paymentDays")} value={v.payment_terms_days === null ? "" : String(v.payment_terms_days)} onChange={(x) => set("payment_terms_days", x === "" ? null : Number(x))} min="0" max="365" scale={0} error={errors.payment_terms_days} />
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="m-0 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("parties.routeTitle")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select label={t("parties.mode")} value={v.mode ?? "sea"} onChange={(x) => set("mode", x as Form["mode"])} options={opt(["sea", "air", "road", "rail", "multimodal"], "mode")} />
              <div className="flex items-end pb-2">
                <Checkbox label={t("parties.fcl")} checked={!!v.is_fcl} onChange={(x) => set("is_fcl", x)} />
              </div>
              <PortPicker label={t("parties.pol")} value={v.pol ?? ""} onChange={(x) => set("pol", x || null)} error={errors.pol} />
              <PortPicker label={t("parties.pod")} value={v.pod ?? ""} onChange={(x) => set("pod", x || null)} error={errors.pod} />
              <DateInput label={t("parties.etd")} value={day(v.etd)} onChange={(x) => set("etd", x ? `${x}T00:00:00Z` : null)} error={errors.etd} />
              <DateInput label={t("parties.eta")} value={day(v.eta)} onChange={(x) => set("eta", x ? `${x}T00:00:00Z` : null)} min={day(v.etd) ?? undefined} error={errors.eta} />
              <PlacePicker label={t("parties.placeOfReceipt")} value={v.place_of_receipt ?? ""} onChange={(x) => set("place_of_receipt", x || null)} />
              <PlacePicker label={t("parties.placeOfDelivery")} value={v.place_of_delivery ?? ""} onChange={(x) => set("place_of_delivery", x || null)} />
              <Select label={t("parties.packing")} value={v.packing_material ?? ""} onChange={(x) => set("packing_material", (x || null) as Form["packing_material"])} options={opt(["wood_ispm15", "non_wood", "mixed", "bulk", "unknown"], "packing")} />
              <Select label={t("parties.owner")} value={v.owner_user_id ?? ""} onChange={(x) => set("owner_user_id", x || null)} options={people.people.map((p) => ({ value: p.id, label: p.name }))} />
            </div>
            <Textarea label={t("parties.notes")} value={v.notes ?? ""} onChange={(x) => set("notes", x || null)} rows={3} maxLength={2000} />
          </section>
          <DialogError error={error} />
        </form>
      </Drawer>
      {write.dialog}
    </>
  );
}
