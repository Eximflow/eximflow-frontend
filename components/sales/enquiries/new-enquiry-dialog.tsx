"use client";

// ENQ-02 New enquiry — type in an enquiry received by phone or in person (dialog; full-screen sheet on phones).
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Checkbox, CountryPicker, CurrencyPicker, DateInput, Dialog, DialogBody, IconButton, IconClose, IconPlus, IncotermPicker, NumberInput, PortPicker, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { emptyEnquiryForm, toRequirementCreate, useCreateEnquiry, validateNewEnquiry, type NewEnquiryForm, type NewEnquiryLine } from "@/lib/api/enquiries";
import { SALES_ROUTES } from "@/lib/api/sales";
import { useMe } from "@/lib/api/me";
import { CustomerPicker, ProductCombo } from "../pickers";
import { OwnerField } from "./owner-field";
import { useSalesT, useSalesTx } from "../shared";

export const UNIT_CHOICES = ["pcs", "kg", "MT", "cartons", "bags", "drums", "sets", "m"] as const;
const SOURCES = ["manual", "phone", "email", "whatsapp", "portal"] as const;

export function NewEnquiryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const create = useCreateEnquiry();
  const meId = useMe().data?.user_id ?? null;
  const [form, setForm] = useState<NewEnquiryForm>(emptyEnquiryForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const [another, setAnother] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const set = <K extends keyof NewEnquiryForm>(k: K, v: NewEnquiryForm[K]) => {
    const next = { ...form, [k]: v };
    setForm(next);
    if (tried) setErrors(validateNewEnquiry(next));
  };
  const setLine = (i: number, patch: Partial<NewEnquiryLine>) => set("lines", form.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  const addLine = () => set("lines", [...form.lines, { product_id: null, description: "", quantity: "", unit: "", target_price: "" }]);
  const removeLine = (i: number) => set("lines", form.lines.filter((_, n) => n !== i));

  const close = () => {
    setForm(emptyEnquiryForm());
    setErrors({});
    setTried(false);
    setServerError(null);
    onClose();
  };

  const submit = async () => {
    setTried(true);
    const e = validateNewEnquiry(form);
    setErrors(e);
    if (Object.keys(e).length) return;
    setServerError(null);
    try {
      const created = await create.mutateAsync(toRequirementCreate(form));
      toast(t("enquiry.created", { ref: created.ref }), { tone: "ok", action: another ? { label: t("common.open"), onClick: () => router.push(SALES_ROUTES.enquiry(created.id)) } : undefined });
      if (another) {
        setForm({ ...emptyEnquiryForm(), source_channel: form.source_channel, customer_id: form.customer_id, prospect_name: form.prospect_name, owner_user_id: form.owner_user_id });
        setTried(false);
        return;
      }
      close();
      router.push(SALES_ROUTES.enquiry(created.id));
    } catch (err) {
      if (isApiError(err, "validation") && err.fieldErrors) setErrors(err.fieldErrors as Record<string, string>);
      setServerError(errorText(err));
    }
  };

  const unitOptions = (current: string) => [...new Set([...UNIT_CHOICES, ...(current ? [current] : [])])].map((u) => ({ value: u, label: u }));

  return (
    <Dialog
      open={open}
      onClose={close}
      size="lg"
      title={t("enquiry.newTitle")}
      description={t("enquiry.newDescription")}
      footer={
        <>
          <Checkbox checked={another} onChange={setAnother} label={t("common.createAnother")} className="me-auto max-md:me-0" />
          <Button variant="ghost" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={create.isPending}>
            {t("actions.createEnquiry")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          }}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {form.prospect_name && !form.customer_id ? (
              <TextInput
                label={t("fields.prospect")}
                value={form.prospect_name}
                onChange={(v) => set("prospect_name", v)}
                error={errors.customer_id}
                hint={t("enquiry.prospectHint")}
                trailing={
                  <button type="button" className="text-[12px] text-action hover:underline" onClick={() => set("prospect_name", "")}>
                    {t("enquiry.pickBuyer")}
                  </button>
                }
              />
            ) : (
              <CustomerPicker
                label={t("fields.buyer")}
                required
                value={form.customer_id ?? ""}
                onChange={(id, c) => {
                  const next = { ...form, customer_id: id || null, currency: form.currency || c?.currency || "", destination_country: form.destination_country || c?.country || "" };
                  setForm(next);
                  if (tried) setErrors(validateNewEnquiry(next));
                }}
                onProspect={(name) => set("prospect_name", name)}
                error={errors.customer_id}
              />
            )}
            <Select label={t("fields.source")} value={form.source_channel} onChange={(v) => set("source_channel", v as NewEnquiryForm["source_channel"])} options={SOURCES.map((s) => ({ value: s, label: tx(`source.${s}`) }))} />
            <OwnerField loading={form.owner_user_id === undefined && !meId} value={form.owner_user_id === undefined ? meId : form.owner_user_id} onChange={(id) => set("owner_user_id", id)} hint={t("enquiry.owner.hint")} error={errors.owner_user_id} />
            <TextInput label={t("fields.introducedBy")} optional value={form.introduced_by} onChange={(v) => set("introduced_by", v)} hint={t("enquiry.introducedByHint")} />
            <CurrencyPicker label={t("fields.currency")} optional value={form.currency} onChange={(v) => set("currency", v)} error={errors.currency} />
          </div>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 text-[13px] font-semibold text-ink">{t("fields.lines")}</legend>
            {errors.lines && (
              <p role="alert" className="m-0 text-[12.5px] text-block-ink">
                {errors.lines}
              </p>
            )}
            <ol className="m-0 flex list-none flex-col gap-3 p-0">
              {form.lines.map((l, i) => (
                <li key={i} className="grid grid-cols-2 gap-2 rounded-control border border-hairline bg-subtle/60 p-3 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1fr)_auto] md:items-start md:border-0 md:bg-transparent md:p-0">
                  <div className="col-span-2 flex flex-col gap-2 md:col-span-1">
                    <ProductCombo
                      label={t("enquiry.lineProduct", { n: i + 1 })}
                      labelHidden={i > 0}
                      value={l.product_id ?? ""}
                      onChange={(id, p) => setLine(i, { product_id: id || null, description: p ? p.name : l.description, unit: l.unit || p?.unit || "" })}
                      placeholder={t("enquiry.productOrDescribe")}
                    />
                    {!l.product_id && (
                      <TextInput label={t("fields.description")} labelHidden value={l.description} onChange={(v) => setLine(i, { description: v })} placeholder={t("enquiry.describeItem")} error={errors[`lines.${i}.description`]} />
                    )}
                  </div>
                  <NumberInput label={t("fields.quantity")} labelHidden={i > 0} value={l.quantity} onChange={(v) => setLine(i, { quantity: v })} scale={3} min="0" error={errors[`lines.${i}.quantity`]} />
                  <Select label={t("fields.unit")} labelHidden={i > 0} value={l.unit} onChange={(v) => setLine(i, { unit: v })} options={unitOptions(l.unit)} placeholder={t("enquiry.unit")} invalid={!!errors[`lines.${i}.unit`]} error={errors[`lines.${i}.unit`]} />
                  <NumberInput label={t("fields.targetPrice")} labelHidden={i > 0} optional value={l.target_price} onChange={(v) => setLine(i, { target_price: v })} scale={4} min="0" error={errors[`lines.${i}.target_price`]} />
                  <div className={i === 0 ? "flex items-end md:pt-[26px]" : "flex items-end"}>
                    <IconButton label={t("enquiry.removeLine", { n: i + 1 })} icon={<IconClose size={14} />} disabled={form.lines.length === 1} onClick={() => removeLine(i)} />
                  </div>
                </li>
              ))}
            </ol>
            <div>
              <Button variant="dashed" size="sm" icon={<IconPlus size={14} />} onClick={addLine}>
                {t("enquiry.addLine")}
              </Button>
            </div>
          </fieldset>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <CountryPicker label={t("fields.destinationCountry")} optional value={form.destination_country} onChange={(v) => set("destination_country", v)} />
            <PortPicker label={t("fields.destinationPort")} optional value={form.destination_port} onChange={(v) => set("destination_port", v)} country={form.destination_country || undefined} />
            <IncotermPicker label={t("fields.incoterm")} optional value={form.incoterm} onChange={(v) => set("incoterm", v)} error={errors.incoterm} />
            <TextInput label={t("fields.namedPlace")} optional value={form.incoterm_place} onChange={(v) => set("incoterm_place", v)} placeholder={t("enquiry.namedPlaceHint")} />
            <DateInput label={t("fields.requiredBy")} optional value={form.required_by || null} onChange={(v) => set("required_by", v ?? "")} error={errors.required_by} />
          </div>
          <Textarea label={t("fields.notes")} optional value={form.notes} onChange={(v) => set("notes", v)} maxLength={2000} rows={2} />
          {serverError && (
            <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              {serverError}
            </p>
          )}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </DialogBody>
    </Dialog>
  );
}
