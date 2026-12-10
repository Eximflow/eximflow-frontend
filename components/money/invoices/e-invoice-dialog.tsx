"use client";

// Record the e-invoice reference (IRN, MyInvois, e-Fatura…) the tenant got from its own provider. The server checks it.
import { useState } from "react";
import { Button, Dialog, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { usePutEInvoice, type InvoiceDetail } from "@/lib/api/invoices";
import { useErrorText } from "@/lib/i18n/errors";
import { useMoneyT } from "../shared";

export function EInvoiceDialog({ invoice, schemes, open, onClose }: { invoice: InvoiceDetail; schemes: string[]; open: boolean; onClose: () => void }) {
  const t = useMoneyT();
  const toast = useToast();
  const errorText = useErrorText();
  const put = usePutEInvoice();
  const known = schemes.length > 0;
  const [scheme, setScheme] = useState(invoice.e_invoice_scheme ?? schemes[0] ?? "");
  const [reference, setReference] = useState(invoice.e_invoice_reference ?? "");
  const [qr, setQr] = useState(invoice.e_invoice_qr ?? "");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    try {
      await put.mutateAsync({ id: invoice.id, version: invoice.version, body: { scheme: scheme.trim(), reference: reference.trim(), qr: qr.trim() || null } });
      toast(t("taxTreatment.eInvoice.saved"), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!put.isPending}
      title={t("taxTreatment.eInvoice.title")}
      description={t("taxTreatment.eInvoice.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={put.isPending}>
            {t("taxTreatment.eInvoice.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={put.isPending} disabled={!scheme.trim() || !reference.trim()}>
            {t("taxTreatment.eInvoice.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {known ? (
          <Select label={t("taxTreatment.eInvoice.scheme")} value={scheme} onChange={setScheme} options={schemes.map((s) => ({ value: s, label: s }))} />
        ) : (
          <TextInput label={t("taxTreatment.eInvoice.scheme")} value={scheme} onChange={setScheme} />
        )}
        <TextInput label={t("taxTreatment.eInvoice.reference")} value={reference} onChange={setReference} mono invalid={!!error} error={error ?? undefined} />
        <Textarea label={t("taxTreatment.eInvoice.qr")} optional value={qr} onChange={setQr} rows={3} />
      </div>
    </Dialog>
  );
}
