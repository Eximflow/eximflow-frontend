"use client";

// SHP-05 Cargo line: product (fills description, HS code and unit), quantity and unit, packages, weights and
// volume with units, value in the shipment's currency (locked once a line sets it), origin and marks. Checked here
// with the server's rules (`validateLine`) before it is sent; the server's 409s (mixed currency, packed line) land
// on the form.
import { useEffect, useId, useMemo, useState } from "react";
import { CountryPicker, Dialog, HSCodePicker, MoneyInput, NumberInput, PackagePicker, PercentInput, ProductPicker, TextInput, Textarea, UnitPicker, useToast } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import { useAddLine, useUpdateLine, type ShipmentLine, type ShipmentLineCreate } from "@/lib/api/shipments";
import { decimalOrNull, validateLine, convertMass, type LineIssueCode } from "@/lib/api/shipments/logic";
import { useShipT } from "../i18n";
import type { ShipmentRecordCtx } from "../record/context";
import { DialogActions, DialogError, fieldErrorsOf, useResetOnOpen } from "./common";

interface Form {
  product_id: string;
  description: string;
  hs_code: string;
  origin_country: string;
  quantity: string;
  quantity_unit: string;
  packages_count: string;
  package_type: string;
  net_weight: string;
  gross_weight: string;
  weight_unit: string;
  volume: string;
  volume_unit: string;
  value_amount: string;
  value_currency: string;
  marks_and_numbers: string;
  tax_rate_pct: string;
}

const blank = (currency: string, origin: string): Form => ({ product_id: "", description: "", hs_code: "", origin_country: origin, quantity: "", quantity_unit: "KGM", packages_count: "", package_type: "", net_weight: "", gross_weight: "", weight_unit: "KGM", volume: "", volume_unit: "MTQ", value_amount: "", value_currency: currency, marks_and_numbers: "", tax_rate_pct: "" });

const fromLine = (l: ShipmentLine): Form => ({
  product_id: l.product_id ?? "",
  description: l.description,
  hs_code: l.hs_code ?? "",
  origin_country: l.origin_country ?? "",
  quantity: l.quantity,
  quantity_unit: l.quantity_unit,
  packages_count: l.packages_count === null ? "" : String(l.packages_count),
  package_type: l.package_type ?? "",
  net_weight: l.net_weight ?? "",
  gross_weight: l.gross_weight ?? "",
  weight_unit: l.weight_unit ?? "KGM",
  volume: l.volume ?? "",
  volume_unit: l.volume_unit ?? "MTQ",
  value_amount: l.value_amount ?? "",
  value_currency: l.value_currency ?? "",
  marks_and_numbers: l.marks_and_numbers ?? "",
  tax_rate_pct: l.tax_rate_pct ? decimalOrNull(l.tax_rate_pct) ?? "" : "",
});

function toBody(f: Form): ShipmentLineCreate {
  return {
    product_id: f.product_id || null,
    description: f.description.trim(),
    hs_code: f.hs_code.trim() || null,
    origin_country: f.origin_country || null,
    quantity: decimalOrNull(f.quantity) ?? "",
    quantity_unit: f.quantity_unit,
    packages_count: f.packages_count === "" ? null : Number(f.packages_count),
    package_type: f.package_type || null,
    net_weight: decimalOrNull(f.net_weight),
    gross_weight: decimalOrNull(f.gross_weight),
    weight_unit: f.net_weight || f.gross_weight ? f.weight_unit : null,
    volume: decimalOrNull(f.volume),
    volume_unit: f.volume ? f.volume_unit : null,
    value_amount: decimalOrNull(f.value_amount),
    value_currency: f.value_amount ? f.value_currency || null : null,
    marks_and_numbers: f.marks_and_numbers.trim() || null,
    tax_rate_pct: decimalOrNull(f.tax_rate_pct.trim()),
  };
}

export function LineDialog({ ctx, open, onClose, line }: { ctx: ShipmentRecordCtx; open: boolean; onClose: () => void; line?: ShipmentLine }) {
  const t = useShipT();
  const toast = useToast();
  const formId = useId();
  const d = ctx.detail;
  const others = useMemo(() => d.lines.filter((l) => l.id !== line?.id), [d.lines, line]);
  const lockedCurrency = others.find((l) => l.value_currency)?.value_currency ?? null;
  const [f, setF] = useState<Form>(() => (line ? fromLine(line) : blank(lockedCurrency ?? d.value_currency ?? "USD", d.trade_direction === "export" ? (d.origin_country ?? "") : "")));
  const [touched, setTouched] = useState(false);
  const add = useAddLine(ctx.id);
  const update = useUpdateLine(ctx.id);
  const busy = add.isPending || update.isPending;
  const error = add.error ?? update.error;
  const { reset: resetAdd } = add;
  const { reset: resetUpdate } = update;

  useResetOnOpen(open ? (line?.id ?? "new") : null, () => {
    setF(line ? fromLine(line) : blank(lockedCurrency ?? d.value_currency ?? "USD", d.trade_direction === "export" ? (d.origin_country ?? "") : ""));
    setTouched(false);
  });
  useEffect(() => {
    if (open) {
      resetAdd();
      resetUpdate();
    }
  }, [open, resetAdd, resetUpdate]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const issues = validateLine(toBody(f), others, line);
  const server = fieldErrorsOf(error);
  const msg = (field: string): string | undefined => {
    if (server[field]) return server[field];
    if (!touched) return field === "net_weight" || field === "value_currency" ? issueText(issues.find((i) => i.field === field && (i.code === "net_over_gross" || i.code === "currency_mismatch"))) : undefined;
    return issueText(issues.find((i) => i.field === field));
  };
  function issueText(i: { code: LineIssueCode; currency?: string } | undefined): string | undefined {
    if (!i) return undefined;
    return i.code === "currency_mismatch" ? t("cargo.issue.currency_mismatch", { currency: i.currency ?? "" }) : t(`cargo.issue.${i.code}`);
  }

  // A 409 the server words for people: mixed currency, packed line.
  const conflict409 = isApiError(error) && error.status === 409 ? error.message : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (issues.length) return;
    const body = toBody(f);
    const done = () => {
      toast(line ? t("cargo.updated", { no: line.line_no }) : t("cargo.added"), { tone: "ok" });
      onClose();
    };
    if (line) update.mutate({ lineId: line.id, body }, { onSuccess: done });
    else add.mutate({ body }, { onSuccess: done });
  };

  const grossKg = f.gross_weight && f.weight_unit !== "KGM" ? convertMass(f.gross_weight, f.weight_unit, "KGM", 3) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      size="lg"
      title={line ? t("cargo.editTitle", { no: line.line_no }) : t("cargo.addTitle")}
      description={t("cargo.dialogDescription", { ref: d.ref })}
      footer={<DialogActions form={formId} onCancel={onClose} busy={busy} primary={line ? t("cargo.saveLine") : t("cargo.addLine")} />}
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 px-5 py-4" data-screen="SHP-05">
        <div className="grid gap-3 sm:grid-cols-2">
          <ProductPicker
            label={t("cargo.product")}
            optional
            value={f.product_id}
            onChange={(id, o) => {
              const hs = o?.description?.match(/HS\s+([\d.]+)/)?.[1];
              setF((p) => ({ ...p, product_id: id, description: p.description || o?.label || "", hs_code: p.hs_code || hs || "" }));
            }}
          />
          <TextInput label={t("cargo.col.description")} required value={f.description} onChange={(x) => set("description", x)} error={msg("description")} maxLength={500} />
          <HSCodePicker label={t("cargo.col.hs")} optional value={f.hs_code} onChange={(x) => set("hs_code", x)} error={msg("hs_code")} />
          <CountryPicker label={t("cargo.col.origin")} optional value={f.origin_country} onChange={(x) => set("origin_country", x)} />
        </div>

        <fieldset className="m-0 grid gap-3 border-0 p-0 sm:grid-cols-4">
          <legend className="mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("cargo.quantityTitle")}</legend>
          <NumberInput label={t("cargo.col.quantity")} required value={f.quantity} onChange={(x) => set("quantity", x)} min="0" scale={3} error={msg("quantity")} className="sm:col-span-2" />
          <UnitPicker label={t("cargo.col.unit")} required value={f.quantity_unit} onChange={(x) => set("quantity_unit", x)} error={msg("quantity_unit")} className="sm:col-span-2" />
          <NumberInput label={t("cargo.col.packages")} optional value={f.packages_count} onChange={(x) => set("packages_count", x)} min="0" scale={0} className="sm:col-span-2" />
          <PackagePicker label={t("cargo.col.packageType")} optional value={f.package_type} onChange={(x) => set("package_type", x)} className="sm:col-span-2" />
        </fieldset>

        <fieldset className="m-0 grid gap-3 border-0 p-0 sm:grid-cols-3">
          <legend className="mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("cargo.weightTitle")}</legend>
          <NumberInput label={t("cargo.col.net")} optional value={f.net_weight} onChange={(x) => set("net_weight", x)} min="0" scale={3} error={msg("net_weight")} />
          <NumberInput label={t("cargo.col.gross")} optional value={f.gross_weight} onChange={(x) => set("gross_weight", x)} min="0" scale={3} error={msg("gross_weight")} hint={grossKg ? t("cargo.inKg", { value: grossKg }) : undefined} />
          <UnitPicker label={t("cargo.weightUnit")} kind="weight" value={f.weight_unit} onChange={(x) => set("weight_unit", x)} />
          <NumberInput label={t("cargo.col.volume")} optional value={f.volume} onChange={(x) => set("volume", x)} min="0" scale={3} error={msg("volume")} />
          <UnitPicker label={t("cargo.volumeUnit")} kind="volume" value={f.volume_unit} onChange={(x) => set("volume_unit", x)} />
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <MoneyInput
            label={t("cargo.col.value")}
            optional
            hidden={!ctx.canFinance}
            value={{ amount: f.value_amount, currency: f.value_currency || lockedCurrency || "USD" }}
            onChange={(m) => setF((p) => ({ ...p, value_amount: m.amount, value_currency: m.currency }))}
            currencyLocked={!!lockedCurrency}
            hint={lockedCurrency ? t("cargo.currencyLocked", { currency: lockedCurrency }) : undefined}
            error={msg("value_amount") ?? msg("value_currency")}
          />
          <PercentInput label={t("cargo.taxRateLabel")} optional value={f.tax_rate_pct} onChange={(x) => set("tax_rate_pct", x)} scale={4} hint={t("cargo.taxRateHint")} error={msg("tax_rate_pct")} />
          <Textarea label={t("cargo.col.marks")} optional value={f.marks_and_numbers} onChange={(x) => set("marks_and_numbers", x)} rows={2} maxLength={500} />
        </div>
        <DialogError error={conflict409 ? null : error} />
        {conflict409 && <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-ink-2">{conflict409}</p>}
      </form>
    </Dialog>
  );
}
