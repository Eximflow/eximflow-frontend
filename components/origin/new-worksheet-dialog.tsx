"use client";

// ORG-01 new worksheet: the agreement and the price; the bill of materials is filled on the worksheet page.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, CurrencyPicker, Dialog, minorUnits, NumberInput, Segmented, Select, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useCreateOriginWorksheet, useOriginAgreements } from "@/lib/api/origin/hooks";
import type { PriceBasis } from "@/lib/api/origin";
import { useOriginErrorText } from "./shared";

export function NewWorksheetDialog({ productId, onClose }: { productId: string; onClose: () => void }) {
  const t = useT("products");
  const router = useRouter();
  const toast = useToast();
  const errorText = useOriginErrorText();
  const agreements = useOriginAgreements();
  const create = useCreateOriginWorksheet(productId);
  const [agreement, setAgreement] = useState("");
  const [basis, setBasis] = useState<PriceBasis>("FOB");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (!agreement || !(Number(price) > 0) || (price.split(".")[1] ?? "").length > minorUnits(currency)) return;
    try {
      const w = await create.mutateAsync({ agreement_code: agreement, price_basis: basis, price_amount: price, price_currency: currency, inputs: [] });
      toast(t("origin.dialog.create"), { tone: "ok" });
      router.push(`/products/${productId}/origin/${w.id}`);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("origin.dialog.title")}
      description={t("origin.dialog.hint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("origin.dialog.cancel")}
          </Button>
          <Button variant="primary" loading={create.isPending} onClick={submit}>
            {t("origin.dialog.create")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <Select
          label={t("origin.fields.agreement")}
          value={agreement}
          onChange={setAgreement}
          placeholder={t("origin.dialog.agreementPlaceholder")}
          options={(agreements.data ?? []).map((a) => ({ value: a.code, label: a.status === "to_verify" ? t("origin.dialog.toVerify", { name: a.name }) : a.name }))}
          error={submitted && !agreement ? t("origin.dialog.agreementRequired") : undefined}
        />
        <Segmented
          label={t("origin.fields.basis")}
          value={basis}
          onChange={setBasis}
          items={[
            { key: "FOB", label: t("origin.basis.FOB") },
            { key: "EXW", label: t("origin.basis.EXW") },
          ]}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <NumberInput label={t("origin.fields.price")} value={price} onChange={setPrice} scale={minorUnits(currency)} min="0" error={submitted && !(Number(price) > 0) ? t("origin.dialog.priceRequired") : undefined} />
          <CurrencyPicker label={t("origin.fields.currency")} value={currency} onChange={setCurrency} />
        </div>
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
