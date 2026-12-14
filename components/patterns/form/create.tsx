"use client";

// W-03 Record form / create flows (plan §5.3): small records in a drawer, large ones as a page with an autosaved
// draft. Every create sends one Idempotency-Key per attempt (a retry after a network error creates once);
// "Create and add another"; prefill from context.
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { cn } from "@/lib/cn";
import { Sheet } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { usePatternsT } from "../i18n";
import { DateText } from "../table/cells";
import { RecordForm, useForm, type FieldSpec, type FormState, type FormValues } from "./form";

const DRAFT_PREFIX = "eximflow:draft:";

interface StoredDraft {
  values: FormValues;
  savedAt: string;
}

function readDraft(key: string): StoredDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_PREFIX + key);
    return raw ? (JSON.parse(raw) as StoredDraft) : null;
  } catch {
    return null;
  }
}

function writeDraft(key: string, values: FormValues) {
  try {
    window.localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify({ values, savedAt: new Date().toISOString() }));
  } catch {
    /* storage unavailable: the draft just isn't kept */
  }
}

export function clearDraft(key: string) {
  try {
    window.localStorage.removeItem(DRAFT_PREFIX + key);
  } catch {
    /* ignore */
  }
}

/**
 * Autosave a form's values as a local draft (per person, per browser) and offer to restore it next time.
 * Not shared and not on the server: it keeps unsaved work across a reload or a closed tab.
 */
export function useDraft(key: string | null, form: FormState, opts: { enabled?: boolean; delayMs?: number } = {}) {
  const [found, setFound] = useState<StoredDraft | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const enabled = !!key && (opts.enabled ?? true);
  const checked = useRef(false);
  useEffect(() => {
    if (!enabled || checked.current) return;
    checked.current = true;
    const d = readDraft(key!);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read browser storage after mount
    if (d && Object.values(d.values).some((v) => v !== "" && v !== null && v !== undefined && v !== false)) setFound(d);
  }, [enabled, key]);
  useEffect(() => {
    if (!enabled || !form.dirty || found) return;
    const id = setTimeout(() => {
      writeDraft(key!, form.values);
      setSavedAt(new Date().toISOString());
    }, opts.delayMs ?? 700);
    return () => clearTimeout(id);
  }, [enabled, key, form.values, form.dirty, found, opts.delayMs]);
  return {
    /** A draft from an earlier visit, until restored or discarded. */
    found,
    savedAt,
    restore: () => {
      if (!found) return;
      form.setValues(found.values);
      setFound(null);
    },
    discard: () => {
      clearDraft(key!);
      setFound(null);
    },
    clear: () => {
      clearDraft(key!);
      setSavedAt(null);
    },
  };
}

export function DraftBanner({ draft }: { draft: ReturnType<typeof useDraft> }) {
  const t = usePatternsT();
  if (!draft.found) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-action/25 bg-action-tint px-3.5 py-2.5 text-[13px] text-ink-2">
      <span className="min-w-0 flex-1">
        {t("create.draftFound")} <DateText value={draft.found.savedAt} mode="relative" className="text-ink-4" />
      </span>
      <span className="flex gap-1.5">
        <button type="button" onClick={draft.discard} className="h-8 rounded-control px-2.5 text-ink-3 hover:bg-panel touch:h-11">
          {t("create.discardDraft")}
        </button>
        <button type="button" onClick={draft.restore} className="h-8 rounded-control bg-ink px-3 font-medium text-on-ink touch:h-11">
          {t("create.restoreDraft")}
        </button>
      </span>
    </div>
  );
}

export function SaveState({ savedAt, saving, className }: { savedAt: string | null; saving?: boolean; className?: string }) {
  const t = usePatternsT();
  return (
    <span aria-live="polite" className={cn("inline-flex items-center gap-1.5 text-[12px] text-ink-4", className)}>
      <span className={cn("size-1.5 rounded-full", saving ? "animate-pulse bg-warn" : savedAt ? "bg-ok" : "bg-ink-6")} />
      {saving ? t("common.saving") : savedAt ? (
        <>
          {t("create.draftSaved")} <DateText value={savedAt} mode="relative" />
        </>
      ) : (
        t("create.notSavedYet")
      )}
    </span>
  );
}

export interface CreateResult {
  id: string;
  /** Reference to show ("PTY-0042"). */
  ref?: string | null;
  href?: string;
}

export interface CreateFlowOptions {
  fields: FieldSpec[];
  /** Initial values, including prefill from context (a sales order's party and lines…). */
  initial?: FormValues;
  /** Send the create. Pass `idempotencyKey` to the API so a retry is applied once. */
  create: (values: FormValues, idempotencyKey: string) => Promise<CreateResult>;
  /** Local draft key (page forms): "quotation:new". Off for drawers unless set. */
  draftKey?: string | null;
  /** Fields kept when adding another (the party you are adding contacts for…). */
  keepOnAnother?: string[];
}

/** The create logic shared by CreateDrawer and page forms. */
export function useCreateFlow(o: CreateFlowOptions) {
  const form = useForm(o.fields, o.initial ?? {});
  const idem = useIdempotencyKey();
  const draft = useDraft(o.draftKey ?? null, form);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  const submit = async (opts: { another?: boolean } = {}): Promise<CreateResult | null> => {
    setSummary(null);
    if (!form.validateAll()) return null;
    setBusy(true);
    try {
      const res = await o.create(form.values, idem.key());
      idem.reset();
      draft.clear();
      if (opts.another) {
        const keep = Object.fromEntries((o.keepOnAnother ?? []).map((k) => [k, form.values[k]]));
        form.reset({ ...(o.initial ?? {}), ...keep });
        requestAnimationFrame(() => document.getElementById(`${form.formId}-${o.fields.find((f) => !(o.keepOnAnother ?? []).includes(f.name))?.name}`)?.focus());
      } else form.reset(form.values);
      return res;
    } catch (err) {
      // The same key is kept: trying again can't create a duplicate.
      setSummary(form.applyServerErrors(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  return { form, draft, busy, summary, submit };
}

export interface CreateDrawerProps extends CreateFlowOptions {
  open: boolean;
  onClose: () => void;
  /** Singular noun ("contact"). */
  noun: string;
  title?: string;
  /** Offer "Create and add another" (default true). */
  addAnother?: boolean;
  /** Called after each successful create. */
  onCreated?: (r: CreateResult) => void;
  /** Extra content above the fields (context: "For Rhein Chemie GmbH"). */
  intro?: ReactNode;
  width?: number;
}

/** W-03: create a small record in a drawer (party, contact, task). */
export function CreateDrawer(props: CreateDrawerProps) {
  // Parent screens keep the drawer mounted. Scope form state and retry keys
  // to one opening, including its validation retries and “add another” flow.
  return props.open ? <OpenCreateDrawer {...props} /> : null;
}

function OpenCreateDrawer({ open, onClose, noun, title, addAnother = true, onCreated, intro, width = 560, ...flow }: CreateDrawerProps) {
  const t = usePatternsT();
  const toast = useToast();
  const { form, busy, summary, submit, draft } = useCreateFlow(flow);
  const [confirmClose, setConfirmClose] = useState(false);
  const close = () => {
    if (busy) return;
    if (form.dirty && !confirmClose) return setConfirmClose(true);
    setConfirmClose(false);
    onClose();
  };
  const run = async (another: boolean) => {
    const res = await submit({ another });
    if (!res) return;
    onCreated?.(res);
    toast(res.ref ? t("create.createdRef", { noun, ref: res.ref }) : t("create.created", { noun }), res.href ? { action: { label: t("create.open"), onClick: () => (window.location.href = res.href!) } } : undefined);
    if (!another) onClose();
  };
  return (
    <Sheet open={open} onClose={close} title={title ?? t("create.title", { noun })} width={width} autoFocusField>
      <form noValidate
        data-screen="W-03"
        className="flex min-h-full flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          void run(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void run(e.shiftKey && addAnother);
          }
        }}
      >
        <div className="flex flex-1 flex-col gap-4 p-5">
          {draft.found && <DraftBanner draft={draft} />}
          {intro}
          <RecordForm fields={flow.fields} form={form} disabled={busy} summary={summary} />
        </div>
        <div className="sticky bottom-0 flex flex-col gap-2 border-t border-line-soft bg-panel px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {confirmClose && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">
              {t("create.discardQuestion", { noun })}
              <span className="flex gap-1.5">
                <button type="button" onClick={() => setConfirmClose(false)} className="h-8 rounded-control px-2.5 text-ink-2 hover:bg-panel touch:h-11">
                  {t("record.keepEditing")}
                </button>
                <button type="button" onClick={close} className="h-8 rounded-control px-2.5 font-medium text-block-ink hover:bg-panel touch:h-11">
                  {t("record.discard")}
                </button>
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="me-auto text-[12px] text-ink-4 max-md:hidden">{addAnother ? t("create.keysAnother") : t("record.saveHint")}</span>
            {addAnother && (
              <button type="button" disabled={busy} onClick={() => void run(true)} className="h-9 rounded-control border border-control bg-panel px-3 text-[13px] text-ink-2 hover:bg-subtle disabled:opacity-50 touch:h-11">
                {t("create.andAnother")}
              </button>
            )}
            <button type="submit" disabled={busy} className="h-9 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink disabled:opacity-50 touch:h-11 max-md:flex-1">
              {busy ? t("create.creating") : t("create.create", { noun })}
            </button>
          </div>
        </div>
      </form>
    </Sheet>
  );
}

/**
 * W-03 as a page (large records: quotation, sales order, shipment, invoice): header with the draft state, the
 * form, extra sections (a GridEditor for lines), and a sticky action bar.
 */
export function CreatePage({
  title,
  noun,
  back,
  flow,
  children,
  submitLabel,
  onCreated,
  aside,
}: {
  title: string;
  noun: string;
  back?: { label: string; href: string };
  flow: ReturnType<typeof useCreateFlow>;
  children?: ReactNode;
  submitLabel?: string;
  onCreated?: (r: CreateResult) => void;
  aside?: ReactNode;
}) {
  const t = usePatternsT();
  const toast = useToast();
  const { draft, busy, summary, submit } = flow;
  const run = async () => {
    const res = await submit();
    if (!res) return;
    toast(res.ref ? t("create.createdRef", { noun, ref: res.ref }) : t("create.created", { noun }));
    onCreated?.(res);
  };
  return (
    <form noValidate
      data-screen="W-03"
      className="flex min-w-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void run();
        }
      }}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-4 py-3.5 md:px-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          {back && (
            <Link href={back.href} className="text-[12.5px] text-ink-4 hover:text-ink">
              ← {back.label}
            </Link>
          )}
          <h1 className="m-0 text-[20px] font-semibold tracking-[-0.01em]">{title}</h1>
        </div>
        <SaveState savedAt={draft.savedAt} />
      </header>
      <div className={cn("grid gap-6 px-4 py-5 md:px-6 max-md:pb-28", !!aside && "xl:grid-cols-[minmax(0,1fr)_320px]")}>
        <div className="flex min-w-0 flex-col gap-6">
          {draft.found && <DraftBanner draft={draft} />}
          {children}
        </div>
        {aside && <aside className="h-fit rounded-card border border-hairline bg-sunken p-4 xl:sticky xl:top-4">{aside}</aside>}
      </div>
      <div className="sticky bottom-0 z-10 flex items-center justify-end gap-2 border-t border-line bg-panel/95 px-4 py-3 backdrop-blur md:px-6 max-md:bottom-[calc(64px+env(safe-area-inset-bottom))]">
        {summary && (
          <span role="alert" className="me-auto text-[12.5px] text-block-ink">
            {summary}
          </span>
        )}
        {!summary && <span className="me-auto text-[12px] text-ink-4 max-md:hidden">{t("record.saveHint")}</span>}
        {back && (
          <Link href={back.href} className="flex h-9 items-center rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover hover:text-ink touch:h-11">
            {t("common.cancel")}
          </Link>
        )}
        <button type="submit" disabled={busy} className="h-9 rounded-control bg-ink px-4 text-[13px] font-medium text-on-ink disabled:opacity-50 touch:h-11 max-md:flex-1">
          {busy ? t("create.creating") : (submitLabel ?? t("create.create", { noun }))}
        </button>
      </div>
    </form>
  );
}

export { RecordForm };
