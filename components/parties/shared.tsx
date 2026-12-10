"use client";

// Shared pieces for the Parties screens (Group D): labels, status, role chips, section cards and the form drawer
// every PTY dialog uses (PTY-02, 04, 05, 06, 08, 10, 11).
import { uiLanguage } from "@/lib/format";
import { useCallback, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { Drawer, Button } from "@/components/ui";
import { RecordForm, StatusText, useForm, type FieldSpec, type FormState, type FormValues } from "@/components/patterns";
import type { Tone } from "@/lib/api/core/types";
import { ApiError } from "@/lib/api/core/errors";
import type { PartyRole } from "@/lib/api/parties";
import type { PartyStatus } from "@/lib/api/parties/logic";

export type PartiesT = ReturnType<typeof useT<"parties">>;

export function usePartiesT(): PartiesT {
  return useT("parties");
}

export const STATUS_TONE: Record<PartyStatus, Tone> = { active: "ok", inactive: "neutral", archived: "neutral" };

export function PartyStatusText({ status }: { status: PartyStatus }) {
  const t = usePartiesT();
  return <StatusText tone={STATUS_TONE[status]}>{t(`status.${status}`)}</StatusText>;
}

/** Role chips, collapsed to "+2" past `max`. */
export function RoleChips({ roles, max = 3, className, nowrap }: { roles: readonly PartyRole[]; max?: number; className?: string; nowrap?: boolean }) {
  const t = usePartiesT();
  const shown = roles.slice(0, max);
  const rest = roles.length - shown.length;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1", nowrap ? "flex-nowrap overflow-hidden" : "flex-wrap", className)}>
      {shown.map((r) => (
        <span key={r} className="inline-flex h-[22px] items-center whitespace-nowrap rounded-chip border border-hairline bg-subtle px-1.5 text-[11.5px] font-medium text-ink-3">
          {t(`roles.${r}`)}
        </span>
      ))}
      {rest > 0 && (
        <span className="text-[11.5px] text-ink-4" title={roles.slice(max).map((r) => t(`roles.${r}`)).join(", ")}>
          {t("list.moreRoles", { count: rest })}
        </span>
      )}
    </span>
  );
}

/** A titled panel on the record page tabs (hairline card, actions on the end). */
export function Section({ title, count, actions, children, className, description, id }: { title: ReactNode; count?: number | null; actions?: ReactNode; children: ReactNode; className?: string; description?: ReactNode; id?: string }) {
  return (
    <section aria-labelledby={id} className={cn("min-w-0 rounded-card border border-hairline bg-panel", className)}>
      <header className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft px-4 py-2.5 md:px-5">
        <h2 id={id} className="m-0 flex items-center gap-2 text-[14px] font-semibold text-ink">
          {title}
          {count !== undefined && count !== null && <span className="mono text-[12px] font-normal text-ink-4">{count}</span>}
        </h2>
        {description && <p className="m-0 basis-full text-[12.5px] text-ink-4 md:order-last">{description}</p>}
        {actions && <div className="ms-auto flex items-center gap-1.5">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

/** A label + value row inside a section (read-only facts). */
export function FactRow({ label, children, mono }: { label: ReactNode; children: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-baseline gap-3 py-2 max-sm:grid-cols-1 max-sm:gap-0.5">
      <dt className="text-[12.5px] text-ink-4">{label}</dt>
      <dd className={cn("m-0 min-w-0 break-words text-[13.5px] text-ink", mono && "mono")}>{children}</dd>
    </div>
  );
}

/** Map logic issues (`{field, code, params}`) onto form errors via `text`. */
export function issuesToErrors<I extends { field: string; code: string; params?: Record<string, string | number> }>(issues: readonly I[], text: (i: I) => string, rename: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const name = rename[i.field] ?? i.field;
    if (!out[name]) out[name] = text(i);
  }
  return out;
}

export interface FormDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  fields: FieldSpec[];
  initial: FormValues;
  /** Validate beyond the field specs (logic module checks). Return field errors; `_` is the form-level message. */
  check?: (values: FormValues) => Record<string, string>;
  /** Persist. Throw the API error: 422 field errors land on the fields, others show above the form. */
  onSubmit: (values: FormValues, opts: { another: boolean }) => Promise<unknown>;
  submitLabel: string;
  /** "Add and add another" (keeps the drawer open and resets to `initial`). */
  anotherLabel?: string;
  /** Content above the fields (context, warnings, duplicate hints) — gets the live form. */
  intro?: (form: FormState) => ReactNode;
  /** Content below the fields. */
  outro?: (form: FormState) => ReactNode;
  size?: "sm" | "md" | "lg";
  /** Data-screen id for tests and traceability ("PTY-04"). */
  screen: string;
  /** Disable the submit with this reason. */
  blockedReason?: (form: FormState) => string | null;
  danger?: boolean;
  /**
   * A dialog (the W-05 conflict compare) is open over the drawer: make the drawer non-modal meanwhile. A modal Radix
   * drawer disables outside pointer events (body pointer-events none), and the native <dialog> from showModal() sits
   * outside its content: it cannot be clicked, a click there counts as pointer-down-outside and dismisses the drawer
   * (unmounting the dialog), and the drawer's focus trap fights the dialog. Same pattern as receipt-drawer and costs.
   */
  dialogOpen?: boolean;
}

/** The PTY dialogs: Drawer (full screen on phones) + RecordForm, ⌘Enter saves, unsaved changes are guarded. */
export function FormDrawer(p: FormDrawerProps) {
  if (!p.open) return null;
  return <FormDrawerInner {...p} />;
}

function FormDrawerInner({ open, onClose, title, description, fields, initial, check, onSubmit, submitLabel, anotherLabel, intro, outro, size = "sm", screen, blockedReason, danger, dialogOpen }: FormDrawerProps) {
  const t = usePartiesT();
  const form = useForm(fields, initial);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const blocked = blockedReason?.(form) ?? null;

  const close = useCallback(() => {
    if (form.dirty && !confirmClose && !busy) {
      setConfirmClose(true);
      return;
    }
    onClose();
  }, [form.dirty, confirmClose, busy, onClose]);

  const run = async (another: boolean) => {
    if (busy || blocked) return;
    setSummary(null);
    if (!form.validateAll()) return;
    const extra = check?.(form.values) ?? {};
    const { _: general, ...byField } = extra;
    if (general || Object.keys(byField).length) {
      // Put logic errors on the fields through the 422 path so focus and summaries behave the same.
      form.applyServerErrors(fakeValidation(byField));
      setSummary(general ?? null);
      return;
    }
    setBusy(true);
    try {
      await onSubmit(form.values, { another });
      if (another) form.reset(initial);
      else onClose();
    } catch (err) {
      setSummary(form.applyServerErrors(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(false);
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      title={title}
      description={description}
      size={size}
      modal={!dialogOpen}
      footer={
        <div className="flex flex-col gap-2">
          {confirmClose && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">
              {t("form.discardQuestion")}
              <span className="flex gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => setConfirmClose(false)}>
                  {t("form.keepEditing")}
                </Button>
                <Button variant="ghost" size="sm" className="text-block-ink" onClick={onClose}>
                  {t("form.discard")}
                </Button>
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="me-auto text-[12px] text-ink-4 max-md:hidden">{blocked ?? t("form.saveHint")}</span>
            {anotherLabel && (
              <Button variant="secondary" disabled={busy || !!blocked} onClick={() => void run(true)} className="max-md:flex-1">
                {anotherLabel}
              </Button>
            )}
            <Button type="submit" form={`${form.formId}-form`} variant={danger ? "dangerSolid" : "primary"} loading={busy} disabled={!!blocked} title={blocked ?? undefined} className="max-md:flex-1">
              {submitLabel}
            </Button>
          </div>
        </div>
      }
    >
      <form
        id={`${form.formId}-form`}
        noValidate
        data-screen={screen}
        className="flex flex-col gap-5 px-5 py-5 max-md:px-4"
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void run(false);
          }
        }}
      >
        {intro?.(form)}
        <RecordForm fields={fields} form={form} disabled={busy} summary={summary} />
        {outro?.(form)}
      </form>
    </Drawer>
  );
}

/** A validation error in the API's shape, so client-side checks (and remapped server errors) reuse `applyServerErrors`. */
export function validationError(fieldErrors: Record<string, string>): ApiError {
  return new ApiError({
    title: "Validation",
    status: 422,
    detail: Object.values(fieldErrors)[0] ?? "",
    errors: Object.entries(fieldErrors).map(([loc, msg]) => ({ loc: [loc], msg, type: "value_error" })),
  });
}

const fakeValidation = validationError;

/** Options from a list of codes with catalogue labels. */
export function useOptions<V extends string>(values: readonly V[], label: (v: V) => string) {
  return useMemo(() => values.map((v) => ({ value: v, label: label(v) })), [values, label]);
}

/** "" → null; trims. */
export const orNull = (v: FormValues[string]): string | null => {
  const s = typeof v === "string" ? v.trim() : v === true ? "true" : "";
  return s ? s : null;
};

export const intOrNull = (v: FormValues[string]): number | null => {
  const s = orNull(v);
  return s === null ? null : Number.parseInt(s, 10);
};

/** Languages offered for parties and contacts (BCP 47 primary tags), named in the UI language. */
export const LANGUAGES = ["en", "de", "fr", "es", "it", "nl", "pt", "pl", "tr", "ar", "zh", "ja", "ko", "vi", "hi", "sw", "th", "id"] as const;

export function languageName(code: string | null | undefined): string {
  if (!code) return "";
  try {
    return new Intl.DisplayNames([uiLanguage()], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function languageOptions(current?: string | null) {
  const codes: string[] = [...LANGUAGES];
  if (current && !codes.includes(current)) codes.push(current);
  return codes.map((c) => ({ value: c, label: languageName(c) })).sort((a, b) => a.label.localeCompare(b.label));
}
