"use client";

// CUS-04 Shipping bill (export declaration) · CUS-06 Export declaration (other countries) · CUS-07 Bill of entry
// One pack-driven editor: the declaration type from the country pack says which fields, labels, hints, line
// fields and checks apply, so India's shipping bill, the US EEI and an EU export declaration all render here.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, isConflictError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { cn } from "@/lib/cn";
import { Button, Callout, Drawer, Segmented, Skeleton, useToast } from "@/components/ui";
import { DraftWithAiButton } from "@/components/ai";
import { GridEditor, RecordForm, formatDecimal, isBlankRow, sumDecimals, useForm, type FieldSpec, type FormValues, type GridColumn, type GridRow } from "@/components/patterns";
import {
  baseValueOf,
  createBody,
  customsKeys,
  declarationFieldSpecs,
  errorsOf,
  formFrom,
  formValues,
  inputFromForm,
  issuesFromError,
  lockedFields,
  prefillFromInvoice,
  statusForValues,
  updateBody,
  useCreateDeclaration,
  useDeclarationTypes,
  useUpdateDeclaration,
  applyDeclarationPrefill,
  documentName,
  validateDeclaration,
  validationSchema,
  warningsOf,
  withFormValues,
  type Declaration,
  type DeclarationForm,
  type DeclarationPrefill,
  type DeclarationType,
  type FieldValue,
  type TradeDirection,
} from "@/lib/api/customs";
import { useShipmentDocuments, type ShipmentOption } from "@/lib/api/customs/lookup";
import { useInvoiceValues } from "@/lib/api/customs/invoice-values";
import { getApiMode } from "@/lib/api/core/config";
import { countryName } from "@/components/ui/display";
import { errorCode } from "./shared";
import "./ai-draft";

const CURRENCIES = ["USD", "EUR", "GBP", "AED", "INR", "JPY", "CNY", "AUD", "CAD", "CHF", "SGD", "BRL", "MXN", "KES", "VND", "KRW", "PLN", "SAR", "ZAR"];

export interface DeclarationEditorProps {
  open: boolean;
  onClose: () => void;
  /** Editing an existing declaration. */
  declaration?: Declaration | null;
  /** Recording a new one for this shipment. */
  shipment?: ShipmentOption | null;
  /** Preselect a declaration type (e.g. from the shipment page). */
  typeCode?: string | null;
  /** Handles completion instead of the default close action. */
  onSaved?: (d: Declaration) => void;
  /** Values to seed the form with (the shipping bill import, #253): over the invoice prefill, or over `declaration`. */
  prefill?: DeclarationPrefill | null;
  /** Shows where the prefill came from; `onStale` runs on a 412 instead of the reload callout (the import re-proposes). */
  proposal?: { action: "create" | "update"; changes: number; onStale?: () => void } | null;
}

/** The country whose customs the declaration goes to: origin for exports, destination for imports. */
export function declarationCountry(s: Pick<ShipmentOption, "direction" | "originCountry" | "destinationCountry">): string | null {
  return s.direction === "export" ? s.originCountry : s.destinationCountry;
}

export function DeclarationEditor({ open, onClose, declaration, shipment, typeCode, onSaved, prefill, proposal }: DeclarationEditorProps) {
  const t = useT("customs");
  const requestedCountry = declaration?.country ?? (shipment ? declarationCountry(shipment) : null);
  const direction: TradeDirection = declaration?.trade_direction ?? shipment?.direction ?? "export";
  const types = useDeclarationTypes({ country: requestedCountry ?? undefined, direction }, { enabled: open && !!(shipment || declaration) });
  const list = types.data ?? [];
  const [picked, setPicked] = useState<string | null>(declaration?.type_code ?? typeCode ?? null);
  const type = list.find((x) => x.code === (picked ?? list[0]?.code)) ?? null;
  // When a shipment lacks origin the server selects the tenant's country pack.
  const country = requestedCountry ?? type?.country;
  const needsCif = getApiMode() === "http" && !declaration && type?.value_basis?.toUpperCase() === "CIF";
  const ids = open && needsCif && shipment ? [shipment.id] : [];
  const docs = useShipmentDocuments(ids);
  const invoices = useInvoiceValues(ids, docs.data);
  const invoice = invoices.values[0];
  const source = needsCif && shipment ? {
    ...shipment,
    currency: invoice?.currency ?? shipment.currency,
    value: invoice?.incoterm === "CIF" ? invoice.gross : null,
  } : shipment;
  const name = type?.name ?? declaration?.type_name ?? t("form.declaration");

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="lg"
      title={declaration ? t("form.titleEdit", { name, number: declaration.number ?? t("status.draft") }) : t("form.titleNew", { name })}
      description={shipment ? t("form.forShipment", { ref: shipment.ref, country: country ? countryName(country) : "" }) : declaration?.shipment_ref ? t("form.forShipment", { ref: declaration.shipment_ref, country: countryName(declaration.country) }) : undefined}
    >
      <div className="p-5 max-md:p-4">
      {types.isLoading || docs.isLoading || invoices.loading ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-16 w-full" />
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        </div>
      ) : !type ? (
        <Callout tone="block" title={t("form.noTypeTitle")}>
          {t("errors.declaration_type_unknown")}
        </Callout>
      ) : (
        <>
          {!declaration && list.length > 1 && (
            <div className="mb-5 flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink-2">{t("form.type")}</span>
              <Segmented label={t("form.type")} value={type.code} onChange={setPicked} items={list.map((x) => ({ key: x.code, label: x.name }))} />
            </div>
          )}
          <DeclarationFormBody key={type.code} type={type} declaration={declaration ?? null} shipment={source ?? null} direction={direction} onClose={onClose} onSaved={onSaved} prefill={prefill ?? null} proposal={proposal ?? null} />
        </>
      )}
      </div>
    </Drawer>
  );
}

type LineRow = GridRow & { description: string; tariff_code: string; quantity: string; quantity_unit: string; value: string };

let rowSeq = 0;
const rowId = () => `l${++rowSeq}`;

function linesToRows(lines: DeclarationForm["lines"]): LineRow[] {
  return lines.map((l) => {
    const row: LineRow = { id: rowId(), description: l.description, tariff_code: l.tariff_code, quantity: l.quantity, quantity_unit: l.quantity_unit, value: l.value, product_id: l.product_id };
    for (const [k, v] of Object.entries(l.data)) row[`d.${k}`] = v === true ? "true" : v === false || v === null ? "" : String(v);
    return row;
  });
}

function rowsToLines(rows: LineRow[], type: DeclarationType, columns: GridColumn<LineRow>[]): DeclarationForm["lines"] {
  return rows
    .filter((r) => !isBlankRow(r, columns))
    .map((r, i) => {
      const data: Record<string, FieldValue> = {};
      for (const f of type.line_fields) {
        const v = String(r[`d.${f.key}`] ?? "");
        if (v === "") continue;
        data[f.key] = f.kind === "bool" ? v === "true" : v;
      }
      return { line_no: i + 1, description: r.description, tariff_code: r.tariff_code, quantity: r.quantity, quantity_unit: r.quantity_unit, value: r.value, product_id: (r.product_id as string | null | undefined) ?? null, data };
    });
}

function DeclarationFormBody({ type, declaration, shipment, direction, onClose, onSaved, prefill, proposal }: { type: DeclarationType; declaration: Declaration | null; shipment: ShipmentOption | null; direction: TradeDirection; onClose: () => void; onSaved?: (d: Declaration) => void; prefill: DeclarationPrefill | null; proposal: DeclarationEditorProps["proposal"] }) {
  const t = useT("customs");
  const errorText = useErrorText();
  const toast = useToast();
  const client = useQueryClient();
  const create = useCreateDeclaration();
  const update = useUpdateDeclaration(declaration?.id ?? "");
  const schema = useMemo(() => validationSchema(type.country, type.code) ?? type, [type]);

  const initial = useMemo<DeclarationForm>(() => {
    const base = declaration
      ? formFrom(declaration, { type_code: declaration.type_code })
      : formFrom(null, prefillFromInvoice(type, { currency: shipment?.currency ?? type.base_currency, value: shipment?.value ?? "", lines: [] }));
    return prefill ? applyDeclarationPrefill(base, prefill) : base;
  }, [declaration, shipment, type, prefill]);

  const sectionLabel: Record<string, string> = {
    identity: t("form.sections.identity"),
    values: t("form.sections.values"),
    pack: t("form.sections.pack", { country: countryName(type.country) }),
    notes: t("form.sections.notes"),
  };

  // Line grid: the generic line fields, then the pack's (scheme code, RoDTEP, drawback, licence for India).
  const columns = useMemo<GridColumn<LineRow>[]>(
    () => [
      { key: "description", header: t("form.line.description"), type: "text", width: 220, required: true, aliases: ["item", "goods"] },
      { key: "tariff_code", header: t("form.line.tariff"), type: "text", width: 120, aliases: ["hs", "hs code", "itc-hs", "tariff"] },
      { key: "quantity", header: t("form.line.quantity"), type: "decimal", scale: 3, width: 110, aliases: ["qty"] },
      { key: "quantity_unit", header: t("form.line.unit"), type: "text", width: 80, aliases: ["uom"] },
      { key: "value", header: t("form.line.value"), type: "decimal", scale: 2, width: 130, total: true },
      ...type.line_fields.map<GridColumn<LineRow>>((f) => ({
        key: `d.${f.key}`,
        header: f.label,
        type: f.kind === "choice" || f.kind === "bool" ? "select" : f.kind === "decimal" ? "decimal" : "text",
        options: f.kind === "bool" ? [{ value: "true", label: t("form.yes") }, { value: "", label: t("form.no") }] : f.kind === "choice" ? f.choices : undefined,
        width: f.kind === "bool" ? 100 : 140,
        placeholder: f.hint || undefined,
      })),
    ],
    [t, type.line_fields],
  );

  const [rows, setRows] = useState<LineRow[]>(() => (initial.lines.length ? linesToRows(initial.lines) : [{ id: rowId(), description: "", tariff_code: "", quantity: "", quantity_unit: "", value: "" }]));
  const [attempted, setAttempted] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  // The live model (form values + grid) and the pack checks on it. Field `validate` closures read the latest
  // grid rows through a ref, updated after each render.
  const buildModel = (values: FormValues, lines: LineRow[]): DeclarationForm => ({ ...withFormValues(initial, values), lines: rowsToLines(lines, type, columns) });
  const checks = (values: FormValues, lines: LineRow[]) => validateDeclaration(schema, inputFromForm(buildModel(values, lines), direction, type.base_currency)).issues;
  const rowsRef = useRef(rows);
  useLayoutEffect(() => {
    rowsRef.current = rows;
  });

  const fields = useMemo<FieldSpec[]>(() => {
    const labels = { date: t("form.date"), currency: t("form.currency"), rate: t("form.rate"), baseValue: t("form.baseValue", { currency: type.base_currency }), notes: t("form.notes") };
    return declarationFieldSpecs(type, { labels, locked: declaration ? lockedFields(declaration) : [] }).map((f) => ({
      ...f,
      section: sectionLabel[f.section ?? ""] ?? f.section,
      currencies: f.type === "money" ? [...new Set([initial.currency, type.base_currency, ...CURRENCIES].filter(Boolean))] : undefined,
      help: f.name === "number" && declaration && lockedFields(declaration).length ? t("form.lockedHint") : f.name === "base_value" ? t("form.baseValueHelp", { currency: type.base_currency }) : f.help,
      validate: (_v: string, values: FormValues) => {
        const mine = errorsOf(checks(values, rowsRef.current)).find((i) => i.field === f.name);
        return mine?.message ?? null;
      },
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, declaration, t]);

  const form = useForm(fields, { ...formValues(initial), currency: initial.currency || type.base_currency });
  const model = buildModel(form.values, rows);
  const issues = checks(form.values, rows);
  const warnings = warningsOf(issues);
  const lineErrors = errorsOf(issues).filter((i) => i.field.startsWith("lines"));
  const willFile = statusForValues({ number: model.number.trim(), declaration_date: model.declaration_date }) === "filed";
  const computedBase = model.value && model.exchange_rate && !model.base_value && model.currency !== type.base_currency ? baseValueOf(model.value, model.exchange_rate, type.base_currency) : null;
  const busy = create.isPending || update.isPending;
  const locked = !!declaration && declaration.status === "cancelled";

  const save = async () => {
    setAttempted(true);
    setSummary(null);
    const valid = form.validateAll();
    // Pack rules across fields (e.g. LUT needs its ARN) land on the field even when it is empty.
    const fieldIssues = errorsOf(issues).filter((i) => !i.field.startsWith("lines"));
    if (fieldIssues.length) {
      form.applyServerErrors(asFieldErrors(fieldIssues));
      return;
    }
    if (!valid || lineErrors.length) return;
    try {
      const saved = declaration
        ? await update.mutateAsync({ body: updateBody(declaration, model), version: declaration.version })
        : await create.mutateAsync(createBody(model, shipment!.id));
      toast(declaration ? t("form.saved", { name: type.name }) : t("form.recorded", { name: type.name, status: t(`status.${saved.status}`) }), { tone: "ok" });
      if (onSaved) onSaved(saved);
      else onClose();
    } catch (err) {
      if (isConflictError(err)) {
        if (proposal?.onStale) {
          proposal.onStale();
          onClose();
          return;
        }
        setConflict(true);
        return;
      }
      const server = issuesFromError(err);
      if (server.length) {
        form.applyServerErrors(asFieldErrors(server));
        setSummary(t("form.issues", { count: server.length }));
        return;
      }
      const code = errorCode(err);
      setSummary(code && code in KNOWN ? t(`errors.${code as keyof typeof KNOWN}`) : errorText(err));
    }
  };

  const reloadLatest = async () => {
    if (!declaration) return;
    await client.invalidateQueries({ queryKey: customsKeys.detail(declaration.id) });
    setConflict(false);
    onClose();
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void save();
        }
      }}
      className="flex flex-col gap-6"
      aria-label={type.name}
    >
      <div className="flex flex-col gap-3">
        {type.notes.length > 0 && (
          <Callout tone="info" title={type.system ? t("form.filedOn", { system: type.system }) : undefined}>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {type.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </Callout>
        )}
        {proposal && (
          <Callout tone="info" title={proposal.action === "update" ? t("sbImport.bannerUpdate", { n: proposal.changes, doc: documentName(type.name) }) : t("sbImport.bannerCreate", { doc: documentName(type.name) })}>
            {t("sbImport.bannerHint")}
          </Callout>
        )}
        {conflict && (
          <Callout tone="warn" title={t("form.conflictTitle")} action={<Button size="sm" onClick={() => void reloadLatest()}>{t("form.reload")}</Button>}>
            {t("form.conflictBody")}
          </Callout>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-[12.5px] text-ink-4">{willFile ? t("form.willFile") : t("form.draftHint")}</p>
          {!locked && (
            <DraftWithAiButton
              formKind="customs_declaration"
              feature="document_reading"
              size="sm"
              subject={{ type: "shipment", id: declaration?.shipment_id ?? shipment?.id ?? "" }}
              current={{ ...form.values, type_code: type.code, country: type.country, base_currency: type.base_currency }}
              onApply={(values) => form.setValues({ ...form.values, ...values })}
            />
          )}
        </div>
      </div>

      <RecordForm fields={fields} form={form} disabled={locked || busy} summary={attempted ? summary : null} />

      {computedBase && (
        <p className="-mt-3 text-[12.5px] text-ink-4" aria-live="polite">
          {t("form.computedBase", { value: `${formatDecimal(computedBase, { scale: 2 })} ${type.base_currency}` })}
        </p>
      )}

      <section aria-labelledby="decl-lines" className="flex min-w-0 flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id="decl-lines" className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">
            {t("form.lines")}
          </h3>
          <span className="text-[12px] text-ink-4">{t("form.linesHint")}</span>
        </div>
        <GridEditor
          label={t("form.lines")}
          columns={columns}
          rows={rows}
          onChange={setRows}
          readOnly={locked}
          newRow={() => ({ id: rowId(), description: "", tariff_code: "", quantity: "", quantity_unit: "", value: "" })}
          rowNoun={t("form.lineNoun")}
          minRows={2}
          totals={(rs) => {
            const total = sumDecimals(rowsToLines(rs, type, columns).map((l) => l.value));
            return [{ label: t("form.linesTotal"), value: `${formatDecimal(total, { scale: 2 })} ${model.currency || type.base_currency}`, emphasis: true }];
          }}
        />
        {attempted && lineErrors.length > 0 && (
          <ul role="alert" className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px] text-block-ink">
            {lineErrors.map((i) => (
              <li key={`${i.field}-${i.code}`}>
                <span className="font-medium">{lineLabel(i.field, (n) => t("form.lineN", { n }))}</span> {i.message}
              </li>
            ))}
          </ul>
        )}
      </section>

      {warnings.length > 0 && (
        <Callout tone="warn" title={t("form.warnings", { count: warnings.length })}>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {warnings.map((w) => (
              <li key={`${w.field}-${w.code}`}>{w.message}</li>
            ))}
          </ul>
        </Callout>
      )}

      {!locked && (
        <div className={cn("sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center justify-end gap-2 border-t border-hairline bg-panel/95 px-5 py-3 backdrop-blur max-md:-mx-4 max-md:px-4")}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("form.cancel")}
          </Button>
          <Button type="submit" variant="primary" loading={busy} title="⌘↵">
            {willFile ? t("form.save") : t("form.saveDraft")}
          </Button>
        </div>
      )}
    </form>
  );
}

/** Issues as a 422 so the form puts each message on its field (`data.lut_arn`, `number`…). */
function asFieldErrors(issues: readonly { field: string; code: string; message: string }[]): ApiError {
  return new ApiError({ title: "Some fields need attention", status: 422, errors: issues.map((i) => ({ loc: i.field.split("."), msg: i.message, type: i.code })) });
}

const KNOWN = { declaration_number_taken: 1, declaration_type_unknown: 1, declaration_direction: 1, declaration_invalid: 1 } as const;

/** "lines.2.data.rodtep" → "Line 2" (line numbers start at 1). */
function lineLabel(path: string, label: (n: number) => string): string {
  const m = /^lines\.(\d+)/.exec(path);
  return m ? label(Number(m[1])) : "";
}

