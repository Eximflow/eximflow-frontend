"use client";

// PRD-03g Suppliers: approval status, supplier code and MOQ, last price (hidden without cost access)
import { useMe } from "@/lib/api/me";
import { useState } from "react";
import { DateText, HiddenForRole, NoAccess } from "@/components/patterns";
import { isApiError } from "@/lib/api/core/errors";
import Link from "next/link";
import { Button, Checkbox, ConfirmDialog, CurrencyPicker, DateInput, Dialog, IconEdit, IconPlus, IconTrash, NumberInput, PartyChip, PartyPicker, Pill, Select, Skeleton, Textarea, TextInput, useToast, unitLabel } from "@/components/ui";
import { formatDecimal } from "@/lib/format";
import { useT } from "@/lib/i18n";
import type { ProductDetail, ProductSupplier, SupplierApproval, SupplierCreate, SupplierUpdate } from "@/lib/api/products";
import { useAddProductSupplier, useProductSuppliers, useRemoveProductSupplier, useUpdateProductSupplier } from "@/lib/api/products/hooks";
import { Section, useApiErrorText, useApiFieldErrors } from "../shared";

const APPROVALS: SupplierApproval[] = ["pending", "approved", "conditional", "suspended", "rejected"];
const APPROVAL_TONE: Record<SupplierApproval, "neutral" | "ok" | "warn" | "block"> = { pending: "neutral", approved: "ok", conditional: "warn", suspended: "block", rejected: "block" };
const canBePreferred = (s: SupplierApproval) => s === "approved" || s === "conditional";

/** A 200 with no supplier id or name means the role may not see the supplier's master data: not missing, hidden. */
const supplierHidden = (s: ProductSupplier) => !s.supplier_id || !s.supplier_name;

export function SuppliersTab({ product: p, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const suppliers = useProductSuppliers(p.id);
  const remove = useRemoveProductSupplier(p.id);
  const toast = useToast();
  const errorText = useApiErrorText("products");
  const [editing, setEditing] = useState<{ link: ProductSupplier | null } | null>(null);
  const [removing, setRemoving] = useState<ProductSupplier | null>(null);
  const rows = suppliers.data ?? [];
  const nameOf = (s: ProductSupplier) => (supplierHidden(s) ? t("suppliers.hiddenName") : s.supplier_name);

  return (
    <Section
      id="prd-suppliers"
      title={t("suppliers.title")}
      description={t("suppliers.subtitle")}
      actions={
        !readOnly ? (
          <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setEditing({ link: null })}>
            {t("suppliers.add")}
          </Button>
        ) : undefined
      }
    >
      {suppliers.isError && (isApiError(suppliers.error, "forbidden") || isApiError(suppliers.error, "costs_hidden")) ? (
        <NoAccess compact permission="master:read" />
      ) : suppliers.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 px-5 py-8">
          <p className="m-0 text-[13.5px] text-block-ink">{errorText(suppliers.error)}</p>
          <Button size="sm" variant="secondary" onClick={() => void suppliers.refetch()}>
            {t("suppliers.retry")}
          </Button>
        </div>
      ) : suppliers.isLoading ? (
        <div className="flex flex-col gap-2 p-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-5 py-8">
          <p className="m-0 text-[14px] font-medium text-ink">{t("suppliers.emptyTitle")}</p>
          <p className="m-0 max-w-prose text-[13px] text-ink-4">{t("suppliers.emptyBody")}</p>
        </div>
      ) : (
        <ul className="m-0 list-none divide-y divide-line-soft p-0">
          {rows.map((s) => (
            <li key={s.id} data-testid={`supplier-${s.id}`} className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center md:px-5">
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  {supplierHidden(s) ? <HiddenForRole /> : <PartyChip name={s.supplier_name} href={`/parties/${s.supplier_id}`} outside />}
                  <Pill tone={APPROVAL_TONE[s.approval_status]}>{s.approval_label}</Pill>
                  {s.preferred && <Pill tone="ok">{t("suppliers.preferred")}</Pill>}
                </span>
                {(s.supplier_product_code || s.supplier_product_name) && (
                  <span className="truncate text-[12px] text-ink-3">{[s.supplier_product_code, s.supplier_product_name].filter(Boolean).join(" · ")}</span>
                )}
                {s.notes && <span className="truncate text-[12px] text-ink-4">{s.notes}</span>}
              </span>
              <span className="flex flex-col">
                <span className="text-[12px] text-ink-4">{t("suppliers.lastPrice")}</span>
                {!s.costs_visible ? (
                  <HiddenForRole />
                ) : s.last_price ? (
                  <>
                    <span className="mono tabular text-[13.5px] text-ink">
                      {formatDecimal(s.last_price, Math.max(2, (s.last_price.split(".")[1] ?? "").replace(/0+$/, "").length))}{" "}
                      <span className="text-ink-4">
                        {s.last_price_currency}
                        {s.last_price_unit ? `/${unitLabel(s.last_price_unit)}` : ""}
                      </span>
                    </span>
                    {s.last_purchase_order_ref && (
                      <span className="text-[12px] text-ink-4">
                        {t("suppliers.onOrder")}{" "}
                        {s.last_purchase_order_id ? (
                          <Link href={`/purchasing/orders/${s.last_purchase_order_id}`} className="mono text-action hover:underline">
                            {s.last_purchase_order_ref}
                          </Link>
                        ) : (
                          <span className="mono">{s.last_purchase_order_ref}</span>
                        )}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-[13px] text-ink-4">—</span>
                )}
              </span>
              <span className="flex flex-col text-[12.5px] text-ink-3">
                <span>{s.lead_time_days != null ? t("suppliers.leadTimeValue", { days: s.lead_time_days }) : t("suppliers.noLeadTime")}</span>
                <span>{s.moq ? t("suppliers.moqValue", { moq: s.moq, unit: unitLabel(s.moq_unit ?? p.unit) }) : t("suppliers.noMoq")}</span>
                {s.approved_on && (
                  <span className="text-ink-4">
                    {t("suppliers.approvedOn")} <DateText value={s.approved_on} />
                  </span>
                )}
              </span>
              {!readOnly ? (
                <span className="flex items-center gap-0.5 justify-self-end">
                  <button type="button" aria-label={t("suppliers.editOne", { name: nameOf(s) })} onClick={() => setEditing({ link: s })} className="flex size-8 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-ink max-md:size-11">
                    <IconEdit size={14} />
                  </button>
                  <button type="button" aria-label={t("suppliers.removeOne", { name: nameOf(s) })} onClick={() => setRemoving(s)} className="flex size-8 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-block-ink max-md:size-11">
                    <IconTrash size={14} />
                  </button>
                </span>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <SupplierDialog product={p} link={editing.link} costs={editing.link ? editing.link.costs_visible : rows.length ? rows.every((s) => s.costs_visible) : true} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t("suppliers.removeTitle", { name: removing ? nameOf(removing) : "" })}
        confirmLabel={t("suppliers.removeConfirm")}
        tone="danger"
        busy={remove.isPending}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await remove.mutateAsync({ linkId: removing.id, version: removing.version });
            setRemoving(null);
          } catch (err) {
            toast(errorText(err), { tone: "block" });
          }
        }}
      >
        <p className="m-0 text-[13.5px] text-ink-2">{t("suppliers.removeBody")}</p>
      </ConfirmDialog>
    </Section>
  );
}

function SupplierDialog({ product: p, link, costs, onClose }: { product: ProductDetail; link: ProductSupplier | null; costs: boolean; onClose: () => void }) {
  const t = useT("products");
  const errorText = useApiErrorText("products");
  const fieldErrorsOf = useApiFieldErrors("products");
  const add = useAddProductSupplier(p.id);
  const update = useUpdateProductSupplier(p.id);
  const me = useMe();
  const [f, setF] = useState({
    supplier_id: link?.supplier_id ?? "",
    supplier_product_code: link?.supplier_product_code ?? "",
    supplier_product_name: link?.supplier_product_name ?? "",
    approval_status: (link?.approval_status ?? "pending") as SupplierApproval,
    last_price: link?.last_price ?? "",
    // A new link starts in the workspace's currency; the person changes it for a foreign supplier.
    currency: link?.last_price_currency ?? me.data?.tenant.base_currency ?? "",
    lead_time_days: link?.lead_time_days != null ? String(link.lead_time_days) : "",
    moq: link?.moq ?? "",
    preferred: link?.preferred ?? false,
    approved_on: link?.approved_on ?? "",
    notes: link?.notes ?? "",
  });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  // The displayed price can come from a purchase order. Preserve the stored manual
  // fallback when the user changes only unrelated supplier details.
  const priceChanged =
    f.last_price !== (link?.last_price ?? "") ||
    (!!f.last_price && f.currency !== link?.last_price_currency);
  const local: Record<string, string> = {};
  if (!f.supplier_id) local.supplier_id = t("suppliers.supplierRequired");
  if (f.last_price && !f.currency) local.currency = t("suppliers.currencyRequired");
  if (f.preferred && !canBePreferred(f.approval_status)) local.preferred = t("errors.preferred_not_approved");

  const submit = async () => {
    setErrs(local);
    setFormError(null);
    if (Object.keys(local).length) return;
    const shared = {
      supplier_product_code: f.supplier_product_code.trim() || null,
      supplier_product_name: f.supplier_product_name.trim() || null,
      approval_status: f.approval_status,
      lead_time_days: f.lead_time_days ? Number(f.lead_time_days) : null,
      moq: f.moq || null,
      moq_unit: f.moq ? (link?.moq_unit ?? p.unit) : null,
      ...(link && f.preferred !== link.preferred ? { preferred: f.preferred } : {}),
      approved_on: f.approved_on || null,
      notes: f.notes || null,
      // A role without cost access is refused any price key, even null: send them only for a price being set or cleared.
      ...(costs && priceChanged
        ? { last_price: f.last_price || null, last_price_on: null, last_price_currency: f.last_price ? f.currency : null, last_price_unit: f.last_price ? (link?.last_price_unit ?? p.unit) : null }
        : {}),
    };
    try {
      if (link) await update.mutateAsync({ linkId: link.id, body: shared satisfies SupplierUpdate, version: link.version });
      else await add.mutateAsync({ ...shared, preferred: f.preferred, supplier_id: f.supplier_id } satisfies SupplierCreate);
      onClose();
    } catch (err) {
      const fields = fieldErrorsOf(err);
      setErrs(fields);
      if (!Object.keys(fields).length) setFormError(errorText(err));
    }
  };

  const unit = unitLabel(link?.moq_unit ?? p.unit);
  return (
    <Dialog
      open
      onClose={onClose}
      title={link ? t("suppliers.editTitle", { name: link.supplier_name ?? t("suppliers.hiddenName") }) : t("suppliers.addTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" loading={add.isPending || update.isPending} onClick={() => void submit()}>
            {link ? t("suppliers.save") : t("suppliers.create")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        {formError && (
          <p role="alert" className="col-span-full m-0 text-[13px] text-block-ink">
            {formError}
          </p>
        )}
        {link ? (
          <div className="col-span-full">{supplierHidden(link) ? <HiddenForRole /> : <PartyChip name={link.supplier_name} />}</div>
        ) : (
          <PartyPicker label={t("suppliers.supplier")} required role="supplier" value={f.supplier_id} onChange={(v) => set("supplier_id", v)} error={errs.supplier_id} className="sm:col-span-2" />
        )}
        <TextInput label={t("suppliers.productCode")} value={f.supplier_product_code} onChange={(v) => set("supplier_product_code", v)} error={errs.supplier_product_code} optional />
        <TextInput label={t("suppliers.productName")} value={f.supplier_product_name} onChange={(v) => set("supplier_product_name", v)} error={errs.supplier_product_name} optional />
        <Select
          label={t("suppliers.approval")}
          value={f.approval_status}
          onChange={(v) => {
            const status = v as SupplierApproval;
            setF((prev) => ({ ...prev, approval_status: status, preferred: prev.preferred && canBePreferred(status) }));
          }}
          options={APPROVALS.map((a) => ({ value: a, label: t(`suppliers.approvals.${a}`) }))}
          error={errs.approval_status}
        />
        <DateInput label={t("suppliers.approvedOn")} value={f.approved_on} onChange={(v) => set("approved_on", v ?? "")} optional />
        <NumberInput label={t("suppliers.lastPriceUnit", { unit: unitLabel(link?.last_price_unit ?? p.unit) })} value={f.last_price} onChange={(v) => set("last_price", v)} scale={4} min="0" error={errs.last_price} hidden={!costs} optional />
        <CurrencyPicker label={t("suppliers.currency")} value={f.currency} onChange={(v) => set("currency", v)} error={errs.currency ?? errs.last_price_currency} hidden={!costs} />
        <NumberInput label={t("suppliers.leadTime")} value={f.lead_time_days} onChange={(v) => set("lead_time_days", v)} scale={0} min="0" suffix={<span className="text-[12px] text-ink-4">{t("suppliers.days")}</span>} error={errs.lead_time_days} optional />
        <NumberInput label={t("suppliers.moq")} value={f.moq} onChange={(v) => set("moq", v)} scale={4} min="0" suffix={<span className="text-[12px] text-ink-4">{unit}</span>} error={errs.moq} optional />
        <div className="col-span-full flex flex-col gap-1">
          <Checkbox checked={f.preferred} onChange={(v) => set("preferred", v)} label={t("suppliers.makePreferred")} description={t("suppliers.preferredHint")} invalid={!!errs.preferred} />
          {errs.preferred && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {errs.preferred}
            </p>
          )}
        </div>
        <Textarea label={t("suppliers.notes")} value={f.notes} onChange={(v) => set("notes", v)} maxLength={500} optional className="sm:col-span-2" />
      </div>
    </Dialog>
  );
}
