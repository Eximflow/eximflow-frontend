"use client";

// Create or edit one legal entity in a side drawer. Per-field problems from the backend land on the fields.
import { SectionDrawer, type FieldSpec, type FormValues } from "@/components/patterns";
import { Combobox, CountryPicker, CurrencyPicker } from "@/components/ui";
import { useCreateEntity, useUpdateEntity } from "@/lib/api/entities/hooks";
import { MONTHS, validateEntityForm, type Entity, type EntityCreate, type EntityUpdate } from "@/lib/api/entities";
import { etagOf } from "@/lib/api/core/etag";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { throwIfErrors, str, useSettingsT, zoneOptions } from "../kit";
import { useEntitiesT } from "./t";

export function EntityForm({ entity, open, onClose }: { entity: Entity | null; open: boolean; onClose: () => void }) {
  const { t } = useEntitiesT();
  const { tx: settings } = useSettingsT();
  const ws = useWorkspace();
  const create = useCreateEntity();
  const update = useUpdateEntity();

  const fields: FieldSpec[] = [
    { name: "code", label: t("form.code"), type: "text", required: true, help: t("form.codeHelp"), placeholder: "SYN-HK" },
    { name: "legal_name", label: t("form.legalName"), type: "text", required: true, span: 2 },
    { name: "trade_name", label: t("form.tradeName"), type: "text", span: 2 },
    { name: "country", label: t("form.country"), type: "custom", required: true, help: t("form.countryHelp"), render: (p) => <CountryPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} disabled={p.disabled} /> },
    { name: "base_currency", label: t("form.baseCurrency"), type: "custom", required: true, render: (p) => <CurrencyPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} disabled={p.disabled} /> },
    { name: "fiscal_year_start_month", label: t("form.fyStart"), type: "select", required: true, options: MONTHS.map((m, i) => ({ value: String(i + 1), label: settings(`company.months.${m}`) })) },
    { name: "timezone", label: t("form.timezone"), type: "custom", required: true, render: (p) => <Combobox id={p.id} value={p.value} onChange={(v) => p.onChange(v)} options={zoneOptions(p.value)} invalid={p.invalid} disabled={p.disabled} /> },
    { name: "line1", label: t("form.line1"), type: "text", span: 2, section: t("form.addressSection") },
    { name: "city", label: t("form.city"), type: "text", section: t("form.addressSection") },
    { name: "region", label: t("form.region"), type: "text", section: t("form.addressSection") },
    { name: "postal_code", label: t("form.postalCode"), type: "text", section: t("form.addressSection") },
    { name: "notes", label: t("form.notes"), type: "textarea", span: 2 },
    { name: "is_default", label: t("form.makeDefault"), type: "checkbox", span: 2, help: t("form.makeDefaultHelp"), hidden: () => !entity || entity.is_default || !!entity.archived_at },
  ];

  const initial: FormValues = entity
    ? {
        code: entity.code,
        legal_name: entity.legal_name,
        trade_name: entity.trade_name ?? "",
        country: entity.country,
        base_currency: entity.base_currency,
        fiscal_year_start_month: String(entity.fiscal_year_start_month),
        timezone: entity.timezone,
        line1: entity.registered_address?.line1 ?? "",
        city: entity.registered_address?.city ?? "",
        region: entity.registered_address?.region ?? "",
        postal_code: entity.registered_address?.postal_code ?? "",
        notes: entity.notes ?? "",
        is_default: false,
      }
    : { fiscal_year_start_month: ws.data ? String(ws.data.fiscal_year_start_month) : "", timezone: ws.data?.timezone ?? "", country: "", base_currency: "", is_default: false };

  const save = async (v: FormValues) => {
    const problems = validateEntityForm({ code: str(v.code), legal_name: str(v.legal_name), country: str(v.country), base_currency: str(v.base_currency), fiscal_year_start_month: str(v.fiscal_year_start_month), timezone: str(v.timezone) });
    throwIfErrors(Object.fromEntries(Object.entries(problems).map(([field, key]) => [field, t(`errors.${key}` as "errors.code")])));
    const country = str(v.country).toUpperCase();
    const line1 = str(v.line1);
    const city = str(v.city);
    const address = line1 || city ? { line1, city, country, region: str(v.region) || null, postal_code: str(v.postal_code) || null } : null;
    if (address && (!line1 || !city)) throwIfErrors({ [line1 ? "city" : "line1"]: t("errors.address") });
    const core = {
      code: str(v.code),
      legal_name: str(v.legal_name),
      trade_name: str(v.trade_name) || null,
      country,
      base_currency: str(v.base_currency).toUpperCase(),
      fiscal_year_start_month: Number(v.fiscal_year_start_month),
      timezone: str(v.timezone),
      registered_address: address,
      notes: str(v.notes) || null,
    };
    if (entity) {
      const body: EntityUpdate = { ...core, ...(v.is_default === true ? { is_default: true } : {}) };
      await update.mutateAsync({ path: { entity_id: entity.id }, body, ifMatch: etagOf(entity) });
    } else {
      const body: EntityCreate = core;
      await create.mutateAsync({ body });
    }
  };

  return (
    <SectionDrawer
      key={`${entity?.id ?? "new"}-${ws.data ? "ready" : "loading"}`}
      open={open}
      onClose={onClose}
      title={entity ? t("form.editTitle", { code: entity.code }) : t("form.addTitle")}
      saveLabel={entity ? t("form.save") : t("form.create")}
      fields={fields}
      initial={initial}
      width={620}
      onSave={save}
    />
  );
}
