"use client";

// The invoice a credit note is raised against: the shipment's invoices (finance:read), none when there are none.
import { Select } from "@/components/ui";
import { useShipmentInvoices } from "@/lib/api/shipments/related";
import { usePermission } from "@/lib/permissions";
import { useReturnsT } from "./i18n";

export function InvoicePicker({ shipmentId, value, onChange, disabled }: { shipmentId: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const t = useReturnsT();
  const canSee = usePermission("finance:read");
  const q = useShipmentInvoices(shipmentId, { enabled: canSee });
  if (!canSee) return null;
  const items = (q.data?.items ?? []).filter((i) => i.status !== "cancelled");
  return (
    <Select
      label={t("returns.invoice.label")}
      hint={items.length || q.isLoading ? t("returns.invoice.hint") : t("returns.invoice.none")}
      optional
      disabled={disabled || items.length === 0}
      value={value}
      onChange={onChange}
      placeholder={t("returns.invoice.placeholder")}
      options={[{ value: "", label: t("returns.invoice.placeholder") }, ...items.map((i) => ({ value: i.id, label: i.ref ?? i.id, hint: i.currency }))]}
    />
  );
}
