"use client";

// QUO-02 entry: a new quotation without an enquiry (buyer, currency, Incoterm and place), then the editor opens.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, CurrencyPicker, DateInput, Dialog, DialogBody, IncotermPicker, TextInput } from "@/components/ui";
import { SALES_ROUTES, isIncoterm, validateIncoterm } from "@/lib/api/sales";
import { emptyGridRow, linesFromRows, validateRow } from "@/lib/api/quotations/logic";
import { useCreateQuotation } from "@/lib/api/quotations";
import type { Party } from "@/lib/api/parties/types";
import { CustomerPicker } from "../pickers";
import { useSalesT, useToday } from "../shared";

function plusDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function NewQuotationDialog({ open, onClose, initialBuyer }: { initialBuyer?: Pick<Party, "id" | "display_name" | "legal_name" | "default_currency">; open: boolean; onClose: () => void }) {
  const t = useSalesT();
  const router = useRouter();
  const errorText = useErrorText();
  const today = useToday();
  const create = useCreateQuotation();
  const [buyer, setBuyer] = useState(initialBuyer?.id ?? "");
  const [line, setLine] = useState(emptyGridRow);
  const [currency, setCurrency] = useState(initialBuyer?.default_currency ?? "");
  const [incoterm, setIncoterm] = useState("FOB");
  const [place, setPlace] = useState("");
  const [validUntil, setValidUntil] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const submit = async () => {
    const e: Record<string, string> = { ...validateRow(line) };
    if (!buyer) e.customer_id = t("quotation.new.buyerRequired");
    if (!currency) e.currency = t("quotation.new.currencyRequired");
    const issue = validateIncoterm(incoterm, place, { requirePlace: false })[0];
    if (!incoterm || !isIncoterm(incoterm)) e.incoterm = t("quotation.new.incotermRequired");
    else if (issue) e.incoterm = issue.message;
    setErrors(e);
    if (Object.keys(e).length) return;
    setServerError(null);
    try {
      const q = await create.mutateAsync({ customer_id: buyer, currency, incoterm: incoterm as never, incoterm_place: place || null, valid_until: validUntil ?? plusDays(today, 14), lines: linesFromRows([line], { includeCosts: false }), insurance_cover_pct: "110", trade_direction: "export" });
      onClose();
      router.push(SALES_ROUTES.quotation(q.id));
    } catch (err) {
      if (isApiError(err, "validation") && err.fieldErrors) setErrors(err.fieldErrors as Record<string, string>);
      setServerError(errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("quotation.new.title")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={create.isPending}>
            {t("quotation.new.create")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          noValidate
          className="grid grid-cols-1 gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <CustomerPicker
            className="sm:col-span-2"
            label={t("fields.buyer")}
            required
            value={buyer}
            fallbackBuyer={initialBuyer}
            onChange={(id, c) => {
              setBuyer(id);
              if (c?.currency && !currency) setCurrency(c.currency);
            }}
            error={errors.customer_id}
          />
          <CurrencyPicker label={t("fields.currency")} required value={currency} onChange={setCurrency} error={errors.currency} />
          <DateInput label={t("fields.validUntil")} optional value={validUntil} onChange={setValidUntil} min={today} hint={t("quotation.new.validityHint")} />
          <IncotermPicker label={t("fields.incoterm")} required value={incoterm} onChange={setIncoterm} error={errors.incoterm} />
          <TextInput label={t("fields.namedPlace")} optional value={place} onChange={setPlace} placeholder={t("enquiry.namedPlaceHint")} />
          <TextInput className="sm:col-span-2" required label={t("fields.description")} value={line.description} onChange={(description) => setLine({ ...line, description })} error={errors.description} />
          <TextInput required label={t("fields.quantity")} value={line.quantity} onChange={(quantity) => setLine({ ...line, quantity })} error={errors.quantity} />
          <TextInput required label={t("fields.unit")} value={line.unit} onChange={(unit) => setLine({ ...line, unit })} error={errors.unit} />
          {serverError && (
            <p role="alert" className="m-0 text-[13px] text-block-ink sm:col-span-2">
              {serverError}
            </p>
          )}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </DialogBody>
    </Dialog>
  );
}
