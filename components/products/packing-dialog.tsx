"use client";

// PRD-04 Packing configuration
import { useMemo, useState } from "react";
import { Button, Checkbox, ContainerTypePicker, Dialog, IconPlus, IconTrash, NumberInput, PackagePicker, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { isConflictError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { checkPacking, packingCreate, type PackingDraft, type PackingRead, type ProductDetail, type ProductUnitsRead } from "@/lib/api/products";
import { trimZeros } from "@/lib/api/master-lists/logic";
import { usePackageTypeOptions } from "@/lib/api/master-lists/package-options";
import { useCreatePacking, useUpdatePacking } from "@/lib/api/products/hooks";
import { converterFor, useUnitReference } from "./packing-context";
import { useApiFieldErrors, DerivedTag, issuesByField, useApiErrorText, useIssueText, useLooseT } from "./shared";

const WEIGHT_UNITS = ["KGM", "GRM", "TNE", "LBR"];
const LENGTH_UNITS = ["CMT", "MMT", "MTR", "INH", "FOT"];

interface Form {
  name: string;
  package_type: string;
  quantity_per_package: string;
  quantity_unit: string;
  inner_package_type: string;
  inner_count: string;
  net_weight: string;
  tare_weight: string;
  gross_weight: string;
  weight_unit: string;
  length: string;
  width: string;
  height: string;
  dimension_unit: string;
  packages_per_pallet: string;
  container_fill: { container_type: string; packages: string }[];
  is_default: boolean;
  notes: string;
}

function formOf(p: PackingRead | null, base: string): Form {
  return {
    name: p?.name ?? "",
    package_type: p?.package_type ?? "",
    quantity_per_package: p?.quantity_per_package ?? "",
    quantity_unit: p?.quantity_unit ?? base,
    inner_package_type: p?.inner_package_type ?? "",
    inner_count: p?.inner_count != null ? String(p.inner_count) : "",
    net_weight: p?.net_weight ?? "",
    tare_weight: p?.tare_weight ?? "",
    gross_weight: p?.gross_weight ?? "",
    weight_unit: p?.weight_unit ?? "KGM",
    length: p?.length ?? "",
    width: p?.width ?? "",
    height: p?.height ?? "",
    dimension_unit: p?.dimension_unit ?? "CMT",
    packages_per_pallet: p?.packages_per_pallet != null ? String(p.packages_per_pallet) : "",
    container_fill: (p?.container_fill ?? []).map((c) => ({ container_type: c.container_type, packages: String(c.packages) })),
    is_default: p?.is_default ?? false,
    notes: p?.notes ?? "",
  };
}

const intOrNull = (s: string) => (s.trim() === "" ? null : /^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
const orNull = (s: string) => (s.trim() === "" ? null : s.trim());

export function PackingDialog({ product: p, units, packing, isFirst, onClose }: { product: ProductDetail; units: ProductUnitsRead | undefined; packing: PackingRead | null; isFirst: boolean; onClose: () => void }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const fieldErrorsOf = useApiFieldErrors("products");
  const toast = useToast();
  const ref = useUnitReference([packing?.package_type, packing?.inner_package_type]);
  // custom package types and places
  const packageTypes = usePackageTypeOptions(packing?.package_type);
  const create = useCreatePacking(p.id);
  const update = useUpdatePacking(p.id);
  const base = units?.base_unit ?? p.unit;
  const [f, setF] = useState<Form>(() => ({ ...formOf(packing, base), is_default: packing ? packing.is_default : isFirst }));
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const converter = useMemo(() => converterFor(units, ref.facts, p.unit), [units, ref.facts, p.unit]);
  const draft: PackingDraft = useMemo(() => {
    const w = (k: "net_weight" | "tare_weight" | "gross_weight") => orNull(f[k]);
    return {
      name: f.name,
      package_type: orNull(f.package_type),
      quantity_per_package: orNull(f.quantity_per_package),
      quantity_unit: f.quantity_unit || base,
      inner_package_type: orNull(f.inner_package_type),
      inner_count: intOrNull(f.inner_count),
      net_weight: w("net_weight"),
      tare_weight: w("tare_weight"),
      gross_weight: w("gross_weight"),
      weight_unit: f.weight_unit,
      length: orNull(f.length),
      width: orNull(f.width),
      height: orNull(f.height),
      dimension_unit: f.dimension_unit,
      packages_per_pallet: intOrNull(f.packages_per_pallet),
      container_fill: f.container_fill.filter((c) => c.container_type || c.packages).map((c) => ({ container_type: c.container_type, packages: intOrNull(c.packages) ?? NaN })),
    };
  }, [f, base]);
  const checked = useMemo(() => checkPacking(draft, { packageTypes: ref.packageTypes, containerTypes: ref.containerTypes, converter }), [draft, ref.packageTypes, ref.containerTypes, converter]);
  const errors = { ...issuesByField(checked.issues, issueText), ...server };
  const show = (k: string) => (submitted ? errors[k] : f[k as keyof Form] !== "" ? errors[k] : undefined);
  // Any two weights: the blank third derives (shown as a placeholder, tagged "Derived").
  const weightKeys = ["net_weight", "tare_weight", "gross_weight"] as const;
  const blanks = weightKeys.filter((k) => !f[k].trim());
  const derivedWeight = blanks.length === 1 ? blanks[0] : null;

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setServer((s) => {
      if (!(k in s)) return s;
      const rest = { ...s };
      delete rest[k as string];
      return rest;
    });
  };

  const quantityUnits = useMemo(() => {
    const codes = new Set<string>([base, ...(units?.conversions ?? []).map((c) => c.unit)]);
    return [...codes].map((c) => ({ value: c, label: `${c} · ${ref.unitName(c)}` }));
  }, [base, units, ref]);

  const submit = async () => {
    setSubmitted(true);
    setFormError(null);
    if (checked.issues.length) return;
    const body = {
      name: f.name.trim(),
      package_type: f.package_type,
      quantity_per_package: f.quantity_per_package,
      quantity_unit: f.quantity_unit || base,
      inner_package_type: orNull(f.inner_package_type),
      inner_count: intOrNull(f.inner_count),
      net_weight: draft.net_weight as string | null,
      tare_weight: draft.tare_weight as string | null,
      gross_weight: draft.gross_weight as string | null,
      weight_unit: draft.net_weight || draft.tare_weight || draft.gross_weight ? f.weight_unit : null,
      length: orNull(f.length),
      width: orNull(f.width),
      height: orNull(f.height),
      dimension_unit: f.length ? f.dimension_unit : null,
      packages_per_pallet: intOrNull(f.packages_per_pallet),
      container_fill: (draft.container_fill ?? []).map((c) => ({ container_type: c.container_type, packages: c.packages })),
      is_default: f.is_default,
      notes: orNull(f.notes),
    };
    try {
      if (packing) {
        const before = formOf(packing, base) as unknown as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(body)) {
          const was = before[k];
          const norm = (x: unknown) => (x === "" || x === undefined ? null : typeof x === "number" ? String(x) : x);
          if (JSON.stringify(norm(v)) !== JSON.stringify(norm(Array.isArray(was) ? (was as { container_type: string; packages: string }[]).map((c) => ({ container_type: c.container_type, packages: Number(c.packages) })) : was))) patch[k] = v;
        }
        if (Object.keys(patch).length) await update.mutateAsync({ packingId: packing.id, body: patch, version: packing.version });
        toast(t("packing.saved", { name: body.name }), { tone: "ok" });
      } else {
        // Left out (not sent as empty) so the backend fills them from the custom package type.
        const send: Record<string, unknown> = { ...body };
        if (tareFill) for (const k of ["tare_weight", "gross_weight"]) delete send[k];
        if (sizeFill) for (const k of ["length", "width", "height", "dimension_unit"]) delete send[k];
        await create.mutateAsync(packingCreate(send as typeof body));
        toast(t("packing.created", { name: body.name }), { tone: "ok" });
      }
      onClose();
    } catch (err) {
      if (isConflictError(err)) {
        setFormError(t("packing.conflict"));
        return;
      }
      const fields = fieldErrorsOf(err);
      setServer(fields);
      if (!Object.keys(fields).length) setFormError(errorText(err));
    }
  };

  // A new packing with a custom package type: what the person left empty is filled in by the backend on save, from the type.
  const fact = packing ? null : packageTypes.facts(f.package_type);
  const tareFill = !!fact?.tare_kg && !f.tare_weight.trim() && !f.gross_weight.trim() && !!f.net_weight.trim() && f.weight_unit === "KGM";
  const sizeFill = !!fact && !!fact.length_cm && !!fact.width_cm && !!fact.height_cm && !f.length.trim() && !f.width.trim() && !f.height.trim();
  const fillParts = fact
    ? [tareFill ? t("packing.fromTypeTare", { value: trimZeros(fact.tare_kg!) }) : null, sizeFill ? t("packing.fromTypeSize", { size: [fact.length_cm, fact.width_cm, fact.height_cm].map((d) => trimZeros(d!)).join(" × ") }) : null].filter(Boolean)
    : [];

  const busy = create.isPending || update.isPending;

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={packing ? t("packing.editTitle", { name: packing.name }) : t("packing.addTitle")}
      description={t("packing.dialogHint", { unit: base })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            {packing ? t("packing.save") : t("packing.create")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="flex flex-col gap-5 px-5 py-4"
      >
        {formError && (
          <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {formError}
          </p>
        )}
        <fieldset className="m-0 grid gap-4 border-0 p-0 sm:grid-cols-2">
          <legend className="eyebrow mb-2">{t("packing.package")}</legend>
          <TextInput label={t("packing.name")} required value={f.name} onChange={(v) => set("name", v)} error={show("name")} placeholder={t("packing.namePlaceholder")} autoFocus />
          <PackagePicker label={t("packing.packageType")} required value={f.package_type} onChange={(v) => set("package_type", v)} error={show("package_type")} />
          <NumberInput label={t("packing.qtyPerPackage")} required value={f.quantity_per_package} onChange={(v) => set("quantity_per_package", v)} scale={6} min="0" error={show("quantity_per_package")} />
          <Select label={t("packing.qtyUnit")} value={f.quantity_unit} onChange={(v) => set("quantity_unit", v)} options={quantityUnits} error={show("quantity_unit")} />
          <PackagePicker label={t("packing.innerType")} value={f.inner_package_type} onChange={(v) => set("inner_package_type", v)} error={show("inner_package_type")} optional />
          <NumberInput label={t("packing.innerCount")} value={f.inner_count} onChange={(v) => set("inner_count", v)} scale={0} min="1" error={show("inner_count")} optional />
        </fieldset>

        <fieldset className="m-0 grid gap-4 border-0 p-0 sm:grid-cols-4">
          <legend className="eyebrow mb-2">{t("packing.weights")}</legend>
          {(["net_weight", "tare_weight", "gross_weight"] as const).map((k) => (
            <NumberInput
              key={k}
              label={
                <span>
                  {lt(`packing.${k}`)}
                  {k === derivedWeight && checked.derived[k] && <DerivedTag>{t("packing.derived")}</DerivedTag>}
                </span>
              }
              value={f[k]}
              placeholder={k === derivedWeight ? (checked.derived[k] ?? undefined) : undefined}
              onChange={(v) => set(k, v)}
              scale={4}
              min="0"
              error={show(k)}
              suffix={<span className="text-[12px] text-ink-4">{f.weight_unit}</span>}
            />
          ))}
          <Select label={t("packing.weightUnit")} value={f.weight_unit} onChange={(v) => set("weight_unit", v)} options={WEIGHT_UNITS.map((u) => ({ value: u, label: lt(`units.${u}`) }))} error={show("weight_unit")} />
          <p className="col-span-full m-0 -mt-2 text-[12px] text-ink-4">{t("packing.weightsHint")}</p>
        </fieldset>

        <fieldset className="m-0 grid gap-4 border-0 p-0 grid-cols-2 sm:grid-cols-4">
          <legend className="eyebrow mb-2">{t("packing.dimensions")}</legend>
          <NumberInput label={t("packing.length")} value={f.length} onChange={(v) => set("length", v)} scale={3} min="0" error={show("length")} />
          <NumberInput label={t("packing.width")} value={f.width} onChange={(v) => set("width", v)} scale={3} min="0" error={show("width")} />
          <NumberInput label={t("packing.height")} value={f.height} onChange={(v) => set("height", v)} scale={3} min="0" error={show("height")} />
          <Select label={t("packing.dimensionUnit")} value={f.dimension_unit} onChange={(v) => set("dimension_unit", v)} options={LENGTH_UNITS.map((u) => ({ value: u, label: lt(`units.${u}`) }))} error={show("dimension_unit")} />
          <p className="col-span-full m-0 -mt-2 text-[12.5px] text-ink-3" aria-live="polite">
            {checked.derived.volume_cbm ? (
              <>
                {t("packing.volume")}: <span className="mono tabular text-ink">{checked.derived.volume_cbm} m³</span>
                <DerivedTag>{t("packing.derived")}</DerivedTag>
              </>
            ) : (
              <span className="text-ink-4">{t("packing.volumeHint")}</span>
            )}
          </p>
        </fieldset>

        {fact && fillParts.length > 0 && (
          <p role="status" className="m-0 -mt-2 text-[12.5px] text-ink-3">
            {t("packing.fromType", { name: fact.name, values: fillParts.join(", ") })}
          </p>
        )}

        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="eyebrow mb-2">{t("packing.loading")}</legend>
          <NumberInput label={t("packing.perPallet")} value={f.packages_per_pallet} onChange={(v) => set("packages_per_pallet", v)} scale={0} min="1" error={show("packages_per_pallet")} optional className="sm:max-w-[240px]" />
          {f.container_fill.map((c, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_140px_auto] items-end gap-2">
              <ContainerTypePicker label={t("packing.containerType")} value={c.container_type} onChange={(v) => set("container_fill", f.container_fill.map((x, j) => (j === i ? { ...x, container_type: v } : x)))} error={show(`container_fill.${i}.container_type`) ?? (i === 0 ? show("container_fill") : undefined)} />
              <NumberInput label={t("packing.packagesPerContainer")} value={c.packages} onChange={(v) => set("container_fill", f.container_fill.map((x, j) => (j === i ? { ...x, packages: v } : x)))} scale={0} min="1" error={show(`container_fill.${i}.packages`)} />
              <button type="button" aria-label={t("packing.removeContainer")} onClick={() => set("container_fill", f.container_fill.filter((_, j) => j !== i))} className="mb-0.5 flex size-9 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-block-ink max-md:size-11">
                <IconTrash size={14} />
              </button>
            </div>
          ))}
          <div>
            <Button size="sm" variant="dashed" icon={<IconPlus size={14} />} onClick={() => set("container_fill", [...f.container_fill, { container_type: "", packages: "" }])}>
              {t("packing.addContainer")}
            </Button>
          </div>
        </fieldset>

        <Checkbox checked={f.is_default} onChange={(v) => set("is_default", v)} label={t("packing.makeDefault")} description={t("packing.defaultHint")} />
        <Textarea label={t("packing.notes")} value={f.notes} onChange={(v) => set("notes", v)} maxLength={1000} optional />
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  );
}
