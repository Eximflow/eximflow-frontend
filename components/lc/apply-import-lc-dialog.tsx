"use client";

// LC-02 (import): "Apply for an LC" for an import purchase order. Asks only what the PO can't tell us (the
// requested expiry date and place, the latest shipment date); the amount, supplier, goods and ports come from the
// PO. Creates the application (`application_draft`) and opens it. Nothing is sent to the bank from here.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Combobox, DateInput, TextInput, useToast } from "@/components/ui";
import { PaddedDialog, errorCode } from "@/components/customs/shared";
import { useApplyImportLc, type LetterOfCredit } from "@/lib/api/lc";
import { usePurchaseOrders } from "@/lib/api/purchasing/hooks";

export interface ApplyPurchaseOrder {
  id: string;
  ref: string;
}

/** With `purchaseOrder` the dialog is for that order; without, it asks which import order (the register's Import tab). */
export function ApplyImportLcDialog({ open, onClose, purchaseOrder, onCreated }: { open: boolean; onClose: () => void; purchaseOrder?: ApplyPurchaseOrder | null; onCreated?: (lc: LetterOfCredit) => void }) {
  const t = useT("lc");
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const [picked, setPicked] = useState("");
  const orders = usePurchaseOrders({ limit: 100 }, { enabled: open && !purchaseOrder });
  const options = orders.items.filter((o) => o.trade_direction === "import" && o.status !== "cancelled" && !o.archived_at).map((o) => ({ value: o.id, label: o.ref, hint: o.supplier_name ?? undefined }));
  const poId = purchaseOrder?.id ?? picked;
  const apply = useApplyImportLc(poId);
  const [expiry, setExpiry] = useState<string | null>(null);
  const [place, setPlace] = useState("");
  const [latest, setLatest] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const reset = () => {
    setExpiry(null);
    setPlace("");
    setLatest(null);
    setPicked("");
    setError(null);
    setTried(false);
  };
  const close = () => {
    reset();
    onClose();
  };

  const submit = async () => {
    setTried(true);
    setError(null);
    if (!poId || !expiry) return;
    if (latest && latest > expiry) return setError(t("apply.latestAfterExpiry"));
    try {
      const lc = await apply.mutateAsync({ expiry_date: expiry, expiry_place: place.trim() || null, latest_shipment_date: latest });
      toast(t("apply.created"), { tone: "ok" });
      reset();
      onClose();
      if (onCreated) onCreated(lc);
      else router.push(`/letters-of-credit/${lc.id}`);
    } catch (err) {
      const code = errorCode(err);
      if (code === "purchase_order_not_import" || code === "purchase_order_not_priced" || code === "beneficiary_not_supplier") setError(t(`apply.refusals.${code}`));
      else setError(errorText(err));
    }
  };

  return (
    <PaddedDialog
      open={open}
      onClose={close}
      title={t("apply.title")}
      description={purchaseOrder ? t("apply.descriptionFor", { ref: purchaseOrder.ref }) : t("apply.description")}
      dismissible={!apply.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={apply.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={apply.isPending}>
            {t("apply.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!purchaseOrder && (
          <Combobox
            label={t("apply.purchaseOrder")}
            value={picked}
            options={options}
            onChange={setPicked}
            loading={orders.query.isLoading}
            emptyText={t("apply.noImportOrders")}
            error={tried && !picked ? t("apply.required") : undefined}
          />
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <DateInput label={t("apply.expiryDate")} value={expiry} onChange={setExpiry} required invalid={tried && !expiry} error={tried && !expiry ? t("apply.required") : undefined} />
          <TextInput label={t("apply.expiryPlace")} value={place} onChange={setPlace} maxLength={100} autoComplete="off" />
          <DateInput label={t("apply.latestShipment")} value={latest} onChange={setLatest} hint={t("apply.latestShipmentHint")} />
        </div>
        <p className="m-0 text-[12.5px] text-ink-4">{t("apply.fromPo")}</p>
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}
