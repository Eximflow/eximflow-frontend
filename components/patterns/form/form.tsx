"use client";

// W-03 Record form — schema-driven fields, grouped sections, inline validation, server (422) errors on fields.
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { cn } from "@/lib/cn";
import { isDecimal, minorUnits, parseDecimalInput, toDec } from "../decimal";
import { usePatternsT, type PatternsT } from "../i18n";

export type FieldType = "text" | "textarea" | "number" | "decimal" | "money" | "date" | "datetime" | "select" | "email" | "phone" | "url" | "checkbox" | "custom";

export type FormValues = Record<string, string | boolean | null | undefined>;

export interface FieldOption {
  value: string;
  label: string;
}

export interface CustomFieldProps {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onBlur: () => void;
  invalid: boolean;
  describedBy?: string;
  disabled?: boolean;
  values: FormValues;
  setValue: (name: string, v: string | boolean | null) => void;
}

export interface FieldSpec {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  help?: string;
  placeholder?: string;
  options?: FieldOption[];
  /** Regex (string form so packs can send it) and the message when it doesn't match. */
  pattern?: { regex: string; message: string };
  minLength?: number;
  maxLength?: number;
  /** Decimal places for `decimal`; money uses the currency's minor units. */
  scale?: number;
  min?: string;
  max?: string;
  /** For `money`: the field holding the ISO currency (default `<name>_currency`). */
  currencyField?: string;
  currencies?: string[];
  /** Unit suffix shown in the input ("MT", "%", "days"). */
  unit?: string;
  validateOnChange?: (value: string) => boolean;
  validate?: (value: string, values: FormValues) => string | null;
  /** Two-column grid: `2` takes the whole row. */
  span?: 1 | 2;
  section?: string;
  hidden?: (values: FormValues) => boolean;
  readOnly?: boolean;
  autoComplete?: string;
  /** Custom control (pickers): the form keeps value, errors and labels. */
  render?: (p: CustomFieldProps) => ReactNode;
  /** Marks AI-filled fields (shown with the AI label until edited). */
  ai?: { confidence: number } | null;
}

const str = (v: FormValues[string]): string => (v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "true" : "") : v);

/** Validate one field; returns the message or null. Exact decimals, currency minor units, pack regexes. */
export function validateField(t: PatternsT, f: FieldSpec, values: FormValues): string | null {
  if (f.hidden?.(values) || f.readOnly) return null;
  const raw = values[f.name];
  const v = str(raw).trim();
  if (f.type === "checkbox") return f.required && raw !== true ? t("form.required", { field: f.label }) : (f.validate?.(v, values) ?? null);
  if (!v) return f.required ? t("form.required", { field: f.label }) : null;
  if (f.minLength && v.length < f.minLength) return t("form.minLength", { count: f.minLength });
  if (f.maxLength && v.length > f.maxLength) return t("form.maxLength", { count: f.maxLength });
  if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return t("form.email");
  if (f.type === "url" && !/^https?:\/\/[^\s]+\.[^\s]+$/.test(v)) return t("form.url");
  if (f.type === "phone" && !/^\+[1-9]\d{6,14}$/.test(v.replace(/[\s()-]/g, ""))) return t("form.phone");
  if (f.type === "number" || f.type === "decimal" || f.type === "money") {
    if (!isDecimal(v)) return t("form.number");
    const d = toDec(v)!;
    const currency = f.type === "money" ? str(values[f.currencyField ?? `${f.name}_currency`]) : "";
    const scale = f.type === "money" && currency ? minorUnits(currency) : f.type === "number" ? 0 : f.scale;
    if (scale !== undefined && d.scale > scale) return scale === 0 ? t("form.wholeNumber") : t("form.decimals", { count: scale });
    if (f.min !== undefined && Number(v) < Number(f.min)) return t("form.min", { min: f.min });
    if (f.max !== undefined && Number(v) > Number(f.max)) return t("form.max", { max: f.max });
  }
  if (f.pattern) {
    try {
      if (!new RegExp(f.pattern.regex).test(v)) return f.pattern.message;
    } catch {
      /* bad pattern from data: ignore */
    }
  }
  if (f.options && f.type === "select" && !f.options.some((o) => o.value === v)) return t("form.choose");
  return f.validate?.(v, values) ?? null;
}

export interface FormState {
  values: FormValues;
  errors: Record<string, string>;
  touched: Record<string, boolean>;
  dirty: boolean;
  setValue: (name: string, v: string | boolean | null) => void;
  setValues: (v: FormValues) => void;
  touch: (name: string) => void;
  /** Validate all visible fields; returns true when valid and focuses the first error. */
  validateAll: () => boolean;
  /** Put a 422's field errors on the fields (paths like "legal_name" or "address.city"). Returns the rest. */
  applyServerErrors: (err: unknown) => string | null;
  reset: (v?: FormValues) => void;
  /** After a save: the values that were sent become the saved baseline; what was typed since stays unsaved. */
  markSaved: (v: FormValues) => void;
  formId: string;
}

function focusInvalidField(id: string) {
  const previous = document.activeElement;
  requestAnimationFrame(() => {
    // Respect navigation that happened after validation but before paint.
    if (document.activeElement === previous) document.getElementById(id)?.focus();
  });
}

export function useForm(fields: FieldSpec[], initial: FormValues = {}): FormState {
  const t = usePatternsT();
  const formId = useId();
  const [values, setVals] = useState<FormValues>(initial);
  const [base, setBase] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const fieldsRef = useRef(fields);
  useLayoutEffect(() => {
    fieldsRef.current = fields;
  });

  const setValue = useCallback(
    (name: string, v: string | boolean | null) => {
      setVals((prev) => {
        const next = { ...prev, [name]: v };
        const f = fieldsRef.current.find((x) => x.name === name);
        setErrors((e) => {
          if (!f || (!e[name] && !f.validateOnChange?.(String(v ?? "")))) return e;
          const msg = validateField(t, f, next);
          const copy = { ...e };
          if (msg) copy[name] = msg;
          else delete copy[name];
          return copy;
        });
        return next;
      });
    },
    [t],
  );

  const touch = useCallback(
    (name: string) => {
      setTouched((p) => ({ ...p, [name]: true }));
      setVals((cur) => {
        const f = fieldsRef.current.find((x) => x.name === name);
        if (f) {
          // Normalise decimals on blur ("1,234.5" → "1234.5").
          if ((f.type === "decimal" || f.type === "money" || f.type === "number") && typeof cur[name] === "string" && cur[name]) {
            const n = parseDecimalInput(cur[name] as string);
            if (n !== null && n !== cur[name]) cur = { ...cur, [name]: n };
          }
          const msg = validateField(t, f, cur);
          setErrors((e) => {
            const copy = { ...e };
            if (msg) copy[name] = msg;
            else delete copy[name];
            return copy;
          });
        }
        return cur;
      });
    },
    [t],
  );

  const validateAll = useCallback(() => {
    const errs: Record<string, string> = {};
    let normalised = values;
    for (const f of fieldsRef.current) {
      if ((f.type === "decimal" || f.type === "money" || f.type === "number") && typeof normalised[f.name] === "string" && normalised[f.name]) {
        const n = parseDecimalInput(normalised[f.name] as string);
        if (n !== null) normalised = { ...normalised, [f.name]: n };
      }
      const msg = validateField(t, f, normalised);
      if (msg) errs[f.name] = msg;
    }
    if (normalised !== values) setVals(normalised);
    setErrors(errs);
    setTouched(Object.fromEntries(fieldsRef.current.map((f) => [f.name, true])));
    const first = fieldsRef.current.find((f) => errs[f.name]);
    if (first) focusInvalidField(`${formId}-${first.name}`);
    return !first;
  }, [values, t, formId]);

  const applyServerErrors = useCallback(
    (err: unknown) => {
      if (!(err instanceof ApiError) || err.kind !== "validation") return err instanceof Error ? err.message : t("states.errorBody");
      const fe = err.fieldErrors;
      const names = new Set(fieldsRef.current.map((f) => f.name));
      const mine: Record<string, string> = {};
      const other: string[] = [];
      for (const [path, msg] of Object.entries(fe)) {
        const name = names.has(path) ? path : path.split(".")[0];
        if (names.has(name)) mine[name] = msg;
        else other.push(msg);
      }
      setErrors((e) => ({ ...e, ...mine }));
      const first = fieldsRef.current.find((f) => mine[f.name]);
      if (first) focusInvalidField(`${formId}-${first.name}`);
      return other.length ? other.join(" ") : Object.keys(mine).length ? null : err.message;
    },
    [t, formId],
  );

  const dirty = useMemo(() => Object.keys({ ...values, ...base }).some((k) => str(values[k]) !== str(base[k])), [values, base]);

  return {
    values,
    errors,
    touched,
    dirty,
    setValue,
    setValues: setVals,
    touch,
    validateAll,
    applyServerErrors,
    reset: (v = initial) => {
      setVals(v);
      setBase(v);
      setErrors({});
      setTouched({});
    },
    markSaved: (v: FormValues) => setBase(v),
    formId,
  };
}

const CONTROL = "h-9 w-full min-w-0 rounded-control border border-control bg-panel px-3 text-[14px] text-ink outline-none transition-[border-color,box-shadow] placeholder:text-ink-4 focus:border-action focus:shadow-[0_0_0_3px_var(--color-action-tint)] disabled:bg-subtle disabled:text-ink-4 aria-[invalid=true]:border-block touch:h-11";

export function FormField({ field: f, form, disabled }: { field: FieldSpec; form: FormState; disabled?: boolean }) {
  const t = usePatternsT();
  const id = `${form.formId}-${f.name}`;
  const err = form.errors[f.name];
  const helpId = f.help ? `${id}-help` : undefined;
  const errId = err ? `${id}-err` : undefined;
  const describedBy = [errId, helpId].filter(Boolean).join(" ") || undefined;
  const value = str(form.values[f.name]);
  const common = {
    id,
    name: f.name,
    "aria-invalid": !!err,
    "aria-describedby": describedBy,
    "aria-required": f.required || undefined,
    disabled: disabled || f.readOnly,
    onBlur: () => form.touch(f.name),
  };
  const numeric = f.type === "number" || f.type === "decimal" || f.type === "money";

  let control: ReactNode;
  if (f.render) {
    control = f.render({ id, value, onChange: (v) => form.setValue(f.name, v), onBlur: () => form.touch(f.name), invalid: !!err, describedBy, disabled: disabled || f.readOnly, values: form.values, setValue: form.setValue });
  } else if (f.type === "textarea") {
    control = <textarea {...common} rows={3} value={value} placeholder={f.placeholder} onChange={(e) => form.setValue(f.name, e.target.value)} className={cn(CONTROL, "h-auto py-2 touch:h-auto touch:in-data-[density=compact]:h-auto")} />;
  } else if (f.type === "select") {
    control = (
      <select {...common} value={value} onChange={(e) => form.setValue(f.name, e.target.value)} className={CONTROL}>
        <option value="">{f.placeholder ?? t("form.choose")}</option>
        {f.options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  } else if (f.type === "checkbox") {
    control = (
      <label htmlFor={id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[14px] touch:min-h-11">
        <input {...common} type="checkbox" checked={form.values[f.name] === true} onChange={(e) => form.setValue(f.name, e.target.checked)} className="size-4 accent-action" />
        {f.label}
      </label>
    );
  } else if (f.type === "money") {
    const cf = f.currencyField ?? `${f.name}_currency`;
    control = (
      <div className={cn("flex overflow-hidden rounded-control border border-control bg-panel focus-within:border-action focus-within:shadow-[0_0_0_3px_var(--color-action-tint)]", err && "border-block")}>
        <input {...common} inputMode="decimal" autoComplete="off" value={value} placeholder="0.00" onChange={(e) => form.setValue(f.name, e.target.value)} className="mono h-9 min-w-0 flex-1 bg-transparent px-3 text-end text-[14px] outline-none touch:h-11" />
        <select aria-label={t("form.currencyOf", { field: f.label })} value={str(form.values[cf])} disabled={disabled || f.readOnly} onChange={(e) => form.setValue(cf, e.target.value)} className="mono h-9 border-s border-control bg-subtle px-2 text-[13px] text-ink-2 outline-none touch:h-11">
          {(f.currencies ?? ["USD", "EUR", "GBP", "AED", "INR", "BRL", "KES", "VND", "JPY", "CNY"]).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>
    );
  } else {
    const type = f.type === "date" ? "date" : f.type === "datetime" ? "datetime-local" : f.type === "email" ? "email" : f.type === "phone" ? "tel" : f.type === "url" ? "url" : "text";
    const input = (
      <input
        {...common}
        type={type}
        inputMode={numeric ? "decimal" : f.type === "phone" ? "tel" : undefined}
        autoComplete={f.autoComplete ?? (numeric ? "off" : undefined)}
        value={value}
        placeholder={f.placeholder}
        onChange={(e) => form.setValue(f.name, e.target.value)}
        className={cn(CONTROL, numeric && "mono text-end", f.unit && "rounded-e-none")}
      />
    );
    control = f.unit ? (
      <div className="flex">
        {input}
        <span className="flex h-9 shrink-0 items-center rounded-e-control border border-s-0 border-control bg-subtle px-2.5 text-[13px] text-ink-4 touch:h-11">{f.unit}</span>
      </div>
    ) : (
      input
    );
  }

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", f.span === 2 && "md:col-span-2")}>
      {f.type !== "checkbox" && (
        <label htmlFor={id} className="flex items-center gap-1.5 text-[13px] font-medium text-ink-2">
          {f.label}
          {f.required && (
            <span className="text-block" aria-hidden="true">
              *
            </span>
          )}
          {f.ai && (
            <span className="ms-auto inline-flex items-center gap-1 text-[11.5px] font-normal text-ink-4">
              <span aria-hidden="true" className="size-3 rounded-[4px] bg-gradient-to-br from-ai-cyan via-ai-blue to-ai-coral" />
              {t("form.suggestedByAi", { pct: Math.round(f.ai.confidence * 100) })}
            </span>
          )}
        </label>
      )}
      {control}
      {err ? (
        <p id={errId} role="alert" className="m-0 text-[12.5px] text-block-ink">
          {err}
        </p>
      ) : (
        f.help && (
          <p id={helpId} className="m-0 text-[12.5px] text-ink-4">
            {f.help}
          </p>
        )
      )}
    </div>
  );
}

/** Fields grouped by `section`, two columns from md, with an error summary after a failed submit. */
export function RecordForm({ fields, form, disabled, summary, className }: { fields: FieldSpec[]; form: FormState; disabled?: boolean; summary?: string | null; className?: string }) {
  const t = usePatternsT();
  const visible = fields.filter((f) => !f.hidden?.(form.values));
  const sections = [...new Set(visible.map((f) => f.section ?? ""))];
  const errorCount = Object.keys(form.errors).length;
  return (
    <div className={cn("flex flex-col gap-6", className)}>
      {(summary || errorCount > 1) && (
        <div role="alert" className="rounded-control border border-block-line bg-block-tint px-3 py-2.5 text-[13px] text-block-ink">
          {summary ?? t("form.fixErrors", { count: errorCount })}
        </div>
      )}
      {sections.map((s) => (
        <fieldset key={s || "_"} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
          {s && <legend className="mb-3 p-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{s}</legend>}
          <div className="grid gap-x-4 gap-y-4 md:grid-cols-2">
            {visible
              .filter((f) => (f.section ?? "") === s)
              .map((f) => (
                <FormField key={f.name} field={f} form={form} disabled={disabled} />
              ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
