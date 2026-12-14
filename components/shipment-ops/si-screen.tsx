// SHP-13 Shipping instructions
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAiFeature } from "@/lib/api/me";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { usePermission } from "@/lib/permissions";
import { useT } from "@/lib/i18n";
import { formatDate, formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { useShipmentFacts, type ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { formatContainerNumber } from "@/lib/api/containers";
import {
  SI_EDITABLE_FIELDS,
  defaultSubject,
  siDocumentStale,
  siIssues,
  useDraftShippingInstructions,
  useSaveShippingInstructions,
  useSendShippingInstructions,
  useShippingInstructions,
  useSiDelivery,
  useUndoShippingInstructionsSend,
  type MessageChannel,
  type ShippingInstructions,
  type ShippingInstructionsWrite,
  type SiEditableField,
  type SiIssue,
} from "@/lib/api/shipping-instructions";
import { BL_FORMS } from "@/lib/api/transport-documents";
import { FocusBar, type SaveState } from "@/components/shell/focus-shell";
import { useShortcut } from "@/components/shell/shortcuts";
import { ErrorPanel, FormSkeleton } from "@/components/patterns";
import { Button, Callout, Checkbox, DateTimeInput, Drawer, NumberInput, PlacePicker, Segmented, Select, TextInput, Textarea, Tooltip, useToast } from "@/components/ui";
import paper from "@/components/ui/documents/paper.module.css";
import { IconLock, IconSend } from "@/components/ui/icons";
import { ZonedTime, errorCode, errorDetails, useOpsErrorText, useOpsT, type OpsT, qty, trimZeros, useOpsCanWrite, isShipmentClosed, ClosedNotice } from "./shared";
import { useCutoffs } from "./use-cutoffs";

type Values = Pick<ShippingInstructions, SiEditableField>;

function valuesOf(si: ShippingInstructions): Values {
  return Object.fromEntries(SI_EDITABLE_FIELDS.map((k) => [k, si[k]])) as Values;
}

/** The editable fields a failed save names: 422 `si_field_invalid {field}`, or a validation error with per-field messages. */
function invalidFields(e: unknown): Partial<Record<SiEditableField, string>> {
  const out: Partial<Record<SiEditableField, string>> = {};
  const known = (k: unknown): k is SiEditableField => (SI_EDITABLE_FIELDS as readonly unknown[]).includes(k);
  if (!isApiError(e)) return out;
  const field = errorDetails(e).field;
  if (errorCode(e) === "si_field_invalid" && known(field)) out[field] = e.problem.detail ?? e.message;
  for (const [k, msg] of Object.entries(e.fieldErrors)) if (known(k)) out[k] = msg;
  return out;
}

function issueText(t: OpsT, i: SiIssue): string {
  return t(`si.issue.${i.code}`, { ref: i.ref ?? "" });
}

export function ShippingInstructionsScreen({ refId }: { refId: string }) {
  const t = useOpsT();
  const facts = useShipmentFacts(refId);
  if (facts.data) return <Si facts={facts.data} />;
  return (
    <>
      <FocusBar title={t("si.titleFor", { ref: refId })} doneHref={`/shipments/${refId}/booking`} />
      <main className="mx-auto w-full max-w-[1480px] px-4 py-5 md:px-6">{facts.error ? <ErrorPanel error={facts.error} onRetry={() => facts.refetch()} /> : <FormSkeleton />}</main>
    </>
  );
}

function Si({ facts }: { facts: ShipmentFacts }) {
  const t = useOpsT();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const canWrite = useOpsCanWrite(facts);
  const canSend = usePermission(["trade:write", "approvals:decide"]) && !isShipmentClosed(facts);
  const canDraft = usePermission("documents:write") && !isShipmentClosed(facts);
  const aiDraft = useAiFeature("document_drafting");
  const aiCheck = useAiFeature("document_check");
  const q = useShippingInstructions(facts.id);
  const save = useSaveShippingInstructions(facts.id);
  const draftDoc = useDraftShippingInstructions(facts.id);
  const { views } = useCutoffs(facts);
  const siCutoff = views.find((v) => v.kind === "si");
  const [edits, setEdits] = useState<Partial<Values>>({});
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<SiEditableField, string>>>({});
  const [stale412, setStale412] = useState(false);
  const [pane, setPane] = useState<"form" | "preview">("form");
  const [sending, setSending] = useState(false);
  const [lcCheck, setLcCheck] = useState<string[] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const si = q.data;
  // The form shows the server's values with the person's unsaved edits on top.
  const v: Values | null = si ? { ...valuesOf(si), ...edits } : null;
  const dirty = Object.keys(edits).length > 0;

  const readOnly = !canWrite;
  const toOrder = !!facts.lc && /to the order/i.test(facts.lc.consignee_wording);
  const current: ShippingInstructions | undefined = si && v ? { ...si, ...v } : si;
  const issues = current ? siIssues(current, facts) : [];
  const blocking = issues.filter((i) => i.blocking);
  const stale = !!si && siDocumentStale(si);
  // Send follows the server's status: a `draft` SI with a document has edits that document doesn't carry yet.
  // (A never-drafted SI still opens the send drawer, which offers "Draft SI document" first.)
  const sendBlocked = !si || (si.status === "draft" && !!si.document_id) || dirty;
  const changedSinceSent = !!si?.sent_at && si.status !== "sent";

  const persist = async () => {
    if (!si) return false;
    const sent = { ...edits };
    const body: ShippingInstructionsWrite = {};
    for (const k of SI_EDITABLE_FIELDS) if (k in sent && (sent[k] ?? null) !== (si[k] ?? null)) (body as Record<string, unknown>)[k] = sent[k];
    const settle = () => setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k, x]) => x !== (sent as Record<string, unknown>)[k])) as Partial<Values>);
    if (!Object.keys(body).length) {
      settle();
      return true;
    }
    setSaveError(null);
    setFieldErrors({});
    try {
      await save.mutateAsync({ body });
      settle();
      setSavedAt(Date.now());
      return true;
    } catch (e) {
      // 412: someone else saved first (offer a reload). 422 si_field_invalid {field}: mark that field.
      if (isConflictError(e)) {
        setStale412(true);
        return false;
      }
      const bad = invalidFields(e);
      if (Object.keys(bad).length) setFieldErrors(bad);
      else setSaveError(errorText(e));
      return false;
    }
  };

  // Autosave 1.2 s after the last edit.
  useEffect(() => {
    if (!dirty) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persist(), 1200);
    return () => window.clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edits]);

  const set = <K extends SiEditableField>(k: K, x: Values[K]) => {
    setFieldErrors((e) => (k in e ? Object.fromEntries(Object.entries(e).filter(([f]) => f !== k)) : e));
    setEdits((p) => ({ ...p, [k]: x }));
  };

  const reload = async () => {
    setEdits({});
    setFieldErrors({});
    setStale412(false);
    await q.refetch();
  };

  const draft = async (aiAssist = false) => {
    if (dirty && !(await persist())) return;
    try {
      const doc = await draftDoc.mutateAsync({ aiAssist });
      toast(t("si.drafted", { number: (doc as { doc_number?: string }).doc_number ?? "" }), { tone: "ok" });
    } catch (e) {
      toast(errorText(e), { tone: "block" });
    }
  };

  useShortcut(canWrite ? { id: "si-save", keys: "mod+s", group: "records", label: t("shortcuts.save"), allowInInput: true, run: (e) => (e.preventDefault(), void persist()) } : null);

  const saveState: SaveState = save.isPending ? { status: "saving" } : saveError ? { status: "error", retry: () => void persist() } : dirty ? { status: "dirty" } : savedAt ? { status: "saved", at: savedAt } : { status: "idle" };

  const runLcCheck = () => {
    // The document check (DOC-09) compares the SI with the LC's 46A/47A wording. Mock: our readiness rules.
    const out = issues.filter((i) => i.code === "lc_originals" || i.code === "lc_bl_form").map((i) => issueText(t, i));
    if (facts.lc && current && !current.consignee.toLowerCase().includes(facts.lc.consignee_wording.toLowerCase().slice(0, 18))) out.push(t("si.lcConsignee", { wording: facts.lc.consignee_wording }));
    setLcCheck(out);
  };

  return (
    <>
      <FocusBar
        title={t("si.titleFor", { ref: facts.ref })}
        subtitle={<span className="max-lg:hidden">{facts.forwarder ? t("si.toForwarder", { name: facts.forwarder.name }) : facts.customer_name}</span>}
        save={canWrite ? saveState : undefined}
        doneHref={`/shipments/${facts.ref}/booking`}
        actions={
          si && (
            <div className="flex items-center gap-1.5">
              {canDraft && (
                <Button size="sm" variant="secondary" onClick={() => void draft(false)} loading={draftDoc.isPending && !draftDoc.variables?.aiAssist} className="max-md:hidden">
                  {si.document_id ? t("si.redraft") : t("si.draft")}
                </Button>
              )}
              {canSend ? (
                <Button size="sm" variant="primary" icon={<IconSend size={14} />} onClick={() => setSending(true)} disabled={sendBlocked} className="max-md:hidden">
                  {t("si.send")}
                </Button>
              ) : canWrite ? (
                <span className="text-[12.5px] text-ink-4 max-md:hidden">{t("si.askOwner")}</span>
              ) : null}
            </div>
          )
        }
      />
      <main data-screen="SHP-13" className="mx-auto flex w-full max-w-[1480px] flex-col gap-4 px-4 pb-32 pt-5 md:px-6 md:pb-10">
        <ClosedNotice facts={facts} />
        {!si || !v ? (
          q.error ? <ErrorPanel error={q.error} onRetry={() => q.refetch()} /> : <FormSkeleton />
        ) : (
          <>
            {si.status === "sent" && <SentBanner si={si} facts={facts} />}
            {si.status === "draft" && !!si.document_id && !changedSinceSent && <Callout tone="warn">{t("si.statusDraft")}</Callout>}
            {si.status === "drafted" && !dirty && <Callout tone="info">{t("si.statusDrafted")}</Callout>}
            {changedSinceSent && <Callout tone="warn">{t("si.changedSinceSent")}</Callout>}
            {stale412 && (
              <Callout tone="warn" title={t("si.reloadTitle")} action={<Button size="sm" onClick={() => void reload()} loading={q.isFetching}>{t("si.reload")}</Button>}>
                {t("si.reloadBody")}
              </Callout>
            )}
            {!facts.forwarder && (
              <Callout tone="block" title={t("si.issue.no_forwarder")} action={<Link href={`/shipments/${facts.ref}/parties`} className="hit-y text-[13px] font-medium text-action">{t("si.setForwarder")}</Link>} />
            )}
            {saveError && <Callout tone="block">{saveError}</Callout>}

            <div className="md:hidden">
              <Segmented label={t("si.pane")} value={pane} onChange={setPane} items={[{ key: "form", label: t("si.paneForm") }, { key: "preview", label: t("si.panePreview") }]} className="w-full [&>button]:flex-1 [&>button]:justify-center" />
            </div>

            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(380px,0.9fr)]">
              <div className={cn("flex min-w-0 flex-col gap-4", pane === "preview" && "max-md:hidden")}>
                <Readiness issues={issues} siCutoff={siCutoff?.at ? { at: siCutoff.at, done: siCutoff.done } : null} facts={facts} />

                <Section title={t("si.parties")} aside={canWrite && aiDraft.enabled ? <Button size="sm" variant="ai" onClick={() => void draft(true)} loading={draftDoc.isPending && !!draftDoc.variables?.aiAssist}>{t("si.draftWithAi")}</Button> : undefined}>
                  <div className="grid gap-4 md:grid-cols-2">
                    <PartyBlock label={t("si.shipper")} field="shipper" v={v} si={si} set={set} readOnly={readOnly} errors={fieldErrors} />
                    <PartyBlock label={t("si.consignee")} field="consignee" v={v} si={si} set={set} readOnly={readOnly} errors={fieldErrors} hint={toOrder ? <span className="inline-flex items-center gap-1"><IconLock size={11} />{t("si.lcConsigneeHint", { wording: facts.lc!.consignee_wording })}</span> : undefined} />
                    <PartyBlock label={t("si.notify")} field="notify" v={v} si={si} set={set} readOnly={readOnly} errors={fieldErrors} />
                    <PartyBlock label={t("si.alsoNotify")} field="also_notify" v={v} si={si} set={set} readOnly={readOnly} errors={fieldErrors} optional />
                  </div>
                </Section>

                <Section title={t("si.document")}>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    <Select label={t("si.docType")} value={v.transport_document_type} onChange={(x) => set("transport_document_type", x as Values["transport_document_type"])} options={["BL", "AWB", "CMR", "CIM"].map((x) => ({ value: x, label: t(`si.docTypes.${x as "BL"}`) }))} error={fieldErrors.transport_document_type} disabled={readOnly} />
                    {v.transport_document_type === "BL" && (
                      <Select label={t("td.blForm")} value={v.bl_form ?? ""} onChange={(x) => set("bl_form", (x || null) as Values["bl_form"])} options={BL_FORMS.map((f) => ({ value: f, label: t(`transportDocument.blForm.${f}`) }))} placeholder={t("td.choose")} disabled={readOnly} error={fieldErrors.bl_form ?? (issues.some((i) => i.code === "bl_form_required") ? t("si.issue.bl_form_required") : undefined)} />
                    )}
                    <NumberInput
                      label={t("td.originals")}
                      value={v.originals_count === null ? "" : String(v.originals_count)}
                      onChange={(x) => set("originals_count", x === "" ? null : Number(x))}
                      scale={0}
                      min="0"
                      max="9"
                      steppers
                      disabled={readOnly}
                      error={fieldErrors.originals_count}
                      hint={facts.lc ? <span className={cn(v.originals_count !== null && v.originals_count !== facts.lc.originals_required && "text-warn-ink")}>{t("si.lcOriginals", { count: facts.lc.originals_required })}</span> : undefined}
                    />
                    <NumberInput label={t("td.copies")} value={v.copies_count === null ? "" : String(v.copies_count)} onChange={(x) => set("copies_count", x === "" ? null : Number(x))} scale={0} min="0" max="9" steppers error={fieldErrors.copies_count} disabled={readOnly} optional />
                    <Select label={t("td.freight")} value={v.freight_terms ?? ""} onChange={(x) => set("freight_terms", (x || null) as Values["freight_terms"])} options={[{ value: "prepaid", label: t("td.prepaid") }, { value: "collect", label: t("td.collect") }]} placeholder={t("td.choose")} error={fieldErrors.freight_terms} disabled={readOnly} />
                    <TextInput label={t("si.payableAt")} value={v.freight_payable_at ?? ""} onChange={(x) => set("freight_payable_at", x || null)} error={fieldErrors.freight_payable_at} disabled={readOnly} optional />
                  </div>
                </Section>

                <Section title={t("si.sailing")}>
                  <dl className="m-0 grid grid-cols-2 gap-x-5 gap-y-3 text-[13.5px] sm:grid-cols-3">
                    <Fact label={t("booking.number")} value={si.booking_number} mono />
                    <Fact label={facts.mode === "air" ? t("booking.flight") : t("booking.vesselVoyage")} value={[si.vessel_name, si.voyage_no].filter(Boolean).join(" · ")} />
                    <Fact label={t("si.pol")} value={si.port_of_loading} />
                    <Fact label={t("si.pod")} value={si.port_of_discharge} />
                  </dl>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <PlacePicker label={t("si.placeOfReceipt")} value={v.place_of_receipt ?? ""} onChange={(x) => set("place_of_receipt", x || null)} error={fieldErrors.place_of_receipt} disabled={readOnly} optional />
                    <PlacePicker label={t("si.placeOfDelivery")} value={v.place_of_delivery ?? ""} onChange={(x) => set("place_of_delivery", x || null)} error={fieldErrors.place_of_delivery} disabled={readOnly} optional />
                  </div>
                </Section>

                <Section title={t("si.cargo")} aside={<Link href={`/shipments/${facts.ref}/containers`} className="hit-y text-[12.5px] font-medium text-action">{t("si.editCargo")}</Link>}>
                  <CargoTable si={si} />
                </Section>

                <Section title={t("si.marksAndClauses")}>
                  <div className="grid gap-4 md:grid-cols-2">
                    <EditedField field="shipping_marks" si={si} v={v} set={set} readOnly={readOnly} errors={fieldErrors}>
                      <Textarea label={t("si.marks")} value={v.shipping_marks ?? ""} onChange={(x) => set("shipping_marks", x || null)} rows={4} disabled={readOnly} optional />
                    </EditedField>
                    <EditedField field="lc_clauses" si={si} v={v} set={set} readOnly={readOnly} errors={fieldErrors}>
                      <Textarea label={si.lc_number ? t("si.lcClausesFor", { number: si.lc_number }) : t("si.lcClauses")} value={v.lc_clauses ?? ""} onChange={(x) => set("lc_clauses", x || null)} rows={4} disabled={readOnly} optional />
                    </EditedField>
                  </div>
                  <div className="mt-4">
                    <EditedField field="special_instructions" si={si} v={v} set={set} readOnly={readOnly} errors={fieldErrors}>
                      <Textarea label={t("si.special")} value={v.special_instructions ?? ""} onChange={(x) => set("special_instructions", x || null)} rows={3} disabled={readOnly} optional />
                    </EditedField>
                  </div>
                  {facts.lc && aiCheck.enabled && (
                    <div className="mt-4 rounded-control border border-hairline bg-subtle p-3">
                      {lcCheck === null ? (
                        <Button size="sm" variant="ai" onClick={runLcCheck}>
                          {t("si.checkLc")}
                        </Button>
                      ) : lcCheck.length ? (
                        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]" role="status">
                          {lcCheck.map((x) => (
                            <li key={x} className="flex gap-2">
                              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warn" aria-hidden="true" />
                              {x}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p role="status" className="m-0 text-[13px] text-ok-ink">
                          {t("si.lcClean")}
                        </p>
                      )}
                    </div>
                  )}
                </Section>
              </div>

              <div className={cn("flex min-w-0 flex-col gap-3 lg:sticky lg:top-16", pane === "form" && "max-md:hidden")}>
                <div className="flex items-center justify-between gap-2 rounded-control border border-hairline bg-panel px-3 py-2 text-[12.5px] text-ink-3">
                  <span className="flex items-center gap-1.5">
                    <span className={cn("size-1.5 rounded-full", dirty || save.isPending ? "animate-pulse bg-warn" : "bg-ok")} aria-hidden="true" />
                    {si.document_id ? (stale || dirty ? t("si.docStale", { number: si.doc_number ?? "" }) : t("si.docCurrent", { number: si.doc_number ?? "" })) : t("si.noDoc")}
                  </span>
                  {si.document_id && (
                    <Link href={`/documents/${si.document_id}`} className="hit-y font-medium text-action">
                      {t("si.openDoc")}
                    </Link>
                  )}
                </div>
                <SiPaper si={current!} facts={facts} />
              </div>
            </div>

            {canWrite && (
              <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-line bg-panel/90 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl md:hidden">
                {canDraft && (
                  <Button variant="secondary" className="h-11 flex-1" onClick={() => void draft(false)} loading={draftDoc.isPending}>
                    {si.document_id ? t("si.redraft") : t("si.draft")}
                  </Button>
                )}
                {canSend && (
                  <Button variant="primary" className="h-11 flex-1" onClick={() => setSending(true)} disabled={sendBlocked}>
                    {t("si.send")}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </main>
      {sending && si && <SendDrawer facts={facts} si={si} blocking={blocking} onClose={() => setSending(false)} onDraft={() => void draft(false)} drafting={draftDoc.isPending} />}
    </>
  );
}

/* ------------------------------------------------------------------ pieces */

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-card border border-hairline bg-panel p-4 shadow-raise md:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-heading font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Fact({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  const t = useOpsT();
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className={cn("m-0 break-words", mono && "mono text-[13px]", !value && "text-ink-4")}>{value || t("si.notYet")}</dd>
    </div>
  );
}

function EditedField({ field, si, set, readOnly, errors, children }: { field: SiEditableField; si: ShippingInstructions; v: Values; set: <K extends SiEditableField>(k: K, x: Values[K]) => void; readOnly: boolean; errors: Partial<Record<SiEditableField, string>>; children: React.ReactNode }) {
  const t = useOpsT();
  const edited = si.edited_fields.includes(field);
  const master = si.master_values?.[field];
  return (
    <div className="relative flex flex-col gap-1">
      {children}
      {errors[field] && (
        <p role="alert" data-field-error={field} className="m-0 text-[12.5px] text-block-ink">
          {errors[field]}
        </p>
      )}
      {edited && (
        <div className="flex items-center gap-2 text-[12px] text-ink-4">
          <span className="size-1.5 rounded-full bg-action" aria-hidden="true" />
          {t("si.edited")}
          {!readOnly && master !== undefined && (
            <button type="button" onClick={() => set(field, master as Values[typeof field])} className="font-medium text-action hover:underline touch:min-h-11">
              {t("si.reset")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PartyBlock({ label, field, v, si, set, readOnly, errors, hint, optional }: { errors: Partial<Record<SiEditableField, string>>; label: string; field: "shipper" | "consignee" | "notify" | "also_notify"; v: Values; si: ShippingInstructions; set: <K extends SiEditableField>(k: K, x: Values[K]) => void; readOnly: boolean; hint?: React.ReactNode; optional?: boolean }) {
  return (
    <EditedField field={field} si={si} v={v} set={set} readOnly={readOnly} errors={errors}>
      <Textarea label={label} value={(v[field] as string | null) ?? ""} onChange={(x) => set(field, (x || (field === "shipper" || field === "consignee" ? "" : null)) as Values[typeof field])} rows={4} disabled={readOnly} hint={hint} optional={optional} />
    </EditedField>
  );
}

function Readiness({ issues, siCutoff, facts }: { issues: SiIssue[]; siCutoff: { at: string; done: boolean } | null; facts: ShipmentFacts }) {
  const t = useOpsT();
  const blocking = issues.filter((i) => i.blocking);
  const warnings = issues.filter((i) => !i.blocking);
  return (
    <section aria-labelledby="si-ready" className="rounded-card border border-hairline bg-panel p-4 shadow-raise md:p-5" data-testid="si-readiness">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="si-ready" className="m-0 text-heading font-semibold">
          {t("si.readiness")}
        </h2>
        {siCutoff && (
          <span className="text-[12.5px] text-ink-4">
            {t("cutoff.si")}: <ZonedTime at={siCutoff.at} zone={facts.pol.timezone} inline />
          </span>
        )}
      </div>
      {issues.length === 0 ? (
        <p className="m-0 text-[13px] text-ok-ink">{t("si.ready")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {[...blocking, ...warnings].map((i, n) => (
            <li key={`${i.code}-${i.ref ?? n}`} className="flex gap-2 text-[13px]" data-code={i.code}>
              <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", i.blocking ? "bg-block" : "bg-warn")} aria-hidden="true" />
              <span className={i.blocking ? "text-block-ink" : "text-ink-2"}>
                <span className="sr-only">{i.blocking ? t("packingForm.blocking") : t("packingForm.warning")}: </span>
                {issueText(t, i)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CargoTable({ si }: { si: ShippingInstructions }) {
  const t = useOpsT();
  return (
    <div className="flex flex-col gap-4">
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-control border border-hairline p-0">
        {si.cargo.map((c) => (
          <li key={c.line_id} className="grid gap-1 px-3 py-2.5 text-[13px] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline">
            <span className="min-w-0">
              <span className="mono me-2 text-ink-4">#{c.line_no}</span>
              {c.description}
              {c.hs_code && <span className="mono ms-2 text-[12px] text-ink-4">{t("si.hs", { code: c.hs_code })}</span>}
            </span>
            <span className="tabular-nums text-ink-3">
              {[c.packages_count !== null ? `${c.packages_count} ${c.package_type ?? ""}`.trim() : null, c.gross_weight ? qty({ value: c.gross_weight, unit: c.weight_unit ?? "KGM" }) : null].filter(Boolean).join(" · ")}
            </span>
          </li>
        ))}
      </ul>
      {si.containers.length > 0 && (
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
          {si.containers.map((c) => (
            <li key={c.container_id} className="flex flex-col gap-0.5 rounded-control border border-hairline bg-subtle px-3 py-2 text-[12.5px]">
              <span className="mono text-[13px] text-ink">{c.container_number ? formatContainerNumber(c.container_number) : t("containers.unnumberedOne")}</span>
              <span className="text-ink-4">
                {[c.size_type, c.seal_numbers.length ? t("si.seals", { seals: c.seal_numbers.join(", ") }) : t("containers.noSeal"), c.vgm_weight ? t("si.vgm", { vgm: qty({ value: c.vgm_weight, unit: c.weight_unit ?? "KGM" }) }) : t("vgm.state.missing")].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SentBanner({ si, facts }: { si: ShippingInstructions; facts: ShipmentFacts }) {
  const t = useOpsT();
  const common = useT("common");
  const inbox = useT("inbox");
  const now = useNow(30_000);
  const delivery = useSiDelivery(facts.id, si.sent_message_id);
  const message = delivery.data;
  if (delivery.isLoading) return <Callout tone="info">{common("states.loading")}</Callout>;
  const sent = message?.status === "sent";
  const title = sent
    ? t("si.sentTo", { name: facts.forwarder?.name ?? "", when: formatRelative(message.at, now) })
    : message?.status_label || `${t("si.message")} · ${common("values.unknown")}`;
  const thread = message?.thread_id;
  return (
    <Callout
      tone={sent ? "ok" : message?.status === "failed" ? "warn" : "info"}
      title={title}
      action={thread ? <Link href={`/inbox?thread=${encodeURIComponent(thread)}`} className="hit-y text-[13px] font-medium text-action">{t("si.openMessage")}</Link> : undefined}
    >
      {sent && formatDate(message.at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
      {!thread && <span className="block">{t("si.message")} · {inbox("rail.notLinked")}</span>}
    </Callout>
  );
}

/** The SI as the forwarder will read it, on paper (always white). */
function SiPaper({ si, facts }: { si: ShippingInstructions; facts: ShipmentFacts }) {
  const t = useOpsT();
  const box = (label: string, value: string | null | undefined, className?: string) => (
    <div className={cn("border-(--paper-line) flex min-h-[4.2em] flex-col gap-0.5 border p-[0.7em]", className)}>
      <span className="text-[0.72em] font-semibold uppercase tracking-[0.06em] text-(--paper-ink-4)">{label}</span>
      <span className="whitespace-pre-line leading-[1.35]">{value || "—"}</span>
    </div>
  );
  return (
    <article aria-label={t("si.previewLabel")} className={cn(paper.paper, "mx-auto w-full overflow-hidden rounded-[4px] bg-paper p-[5%] text-(--paper-ink) shadow-lift ring-1 ring-black/5 [container-type:inline-size]")} data-testid="si-paper">
      <div className="text-[clamp(8.5px,2.05cqw,12px)]">
        <header className="mb-[1.2em] flex items-start justify-between gap-4 border-b border-(--paper-line) pb-[0.8em]">
          <div>
            <div className="text-[1.7em] font-semibold tracking-[-0.01em]">{t("si.paperTitle")}</div>
            <div className="mono text-(--paper-ink-3)">{si.doc_number ?? t("si.paperDraft")}</div>
          </div>
          <div className="text-end text-(--paper-ink-3)">
            <div className="mono">{facts.ref}</div>
            {si.booking_number && <div className="mono">{t("si.paperBooking", { number: si.booking_number })}</div>}
          </div>
        </header>
        <div className="grid grid-cols-2">
          {box(t("si.shipper"), si.shipper)}
          {box(t("si.paperDocType"), [t(`si.docTypes.${si.transport_document_type as "BL"}`), si.bl_form ? t(`transportDocument.blForm.${si.bl_form}`) : null, si.originals_count !== null ? t("si.paperOriginals", { originals: si.originals_count, copies: si.copies_count ?? 0 }) : null].filter(Boolean).join("\n"), "border-s-0")}
          {box(t("si.consignee"), si.consignee, "border-t-0")}
          {box(t("si.paperFreight"), [si.freight_terms ? (si.freight_terms === "prepaid" ? t("td.prepaid") : t("td.collect")) : null, si.freight_payable_at ? t("si.paperPayableAt", { place: si.freight_payable_at }) : null].filter(Boolean).join("\n"), "border-s-0 border-t-0")}
          {box(t("si.notify"), [si.notify, si.also_notify].filter(Boolean).join("\n\n"), "border-t-0")}
          {box(t("si.paperVessel"), [[si.vessel_name, si.voyage_no].filter(Boolean).join(" "), `${si.port_of_loading?.trim() || t("cutoff.notSet")} → ${si.port_of_discharge?.trim() || t("cutoff.notSet")}`].filter(Boolean).join("\n"), "border-s-0 border-t-0")}
        </div>
        <table className="mt-[1.2em] w-full border-collapse">
          <thead>
            <tr className="text-[0.72em] uppercase tracking-[0.06em] text-(--paper-ink-4)">
              <th className="border-b border-(--paper-line) py-[0.4em] text-start font-semibold">{t("si.paperMarks")}</th>
              <th className="border-b border-(--paper-line) py-[0.4em] text-start font-semibold">{t("si.paperGoods")}</th>
              <th className="border-b border-(--paper-line) py-[0.4em] text-end font-semibold">{t("si.paperGross")}</th>
            </tr>
          </thead>
          <tbody>
            {si.cargo.map((c, i) => (
              <tr key={c.line_id} className="align-top">
                <td className="mono whitespace-pre-line py-[0.5em] pe-3 text-[0.9em]">{i === 0 ? (si.shipping_marks ?? c.marks ?? "") : (c.marks ?? "")}</td>
                <td className="py-[0.5em] pe-3">
                  {c.packages_count !== null && <span className="font-semibold">{`${c.packages_count} ${c.package_type ?? ""} `}</span>}
                  {c.description}
                  {c.hs_code && <span className="block text-(--paper-ink-3)">{t("si.hs", { code: c.hs_code })}</span>}
                </td>
                <td className="py-[0.5em] text-end tabular-nums">{c.gross_weight ? qty({ value: c.gross_weight, unit: c.weight_unit ?? "KGM" }) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {si.containers.length > 0 && (
          <div className="mt-[0.8em] border-t border-(--paper-line) pt-[0.6em] text-[0.9em]">
            {si.containers.map((c) => (
              <div key={c.container_id} className="mono">
                {[c.container_number ? formatContainerNumber(c.container_number) : "—", c.size_type, c.seal_numbers.length ? t("si.paperSeal", { seals: c.seal_numbers.join("/") }) : null, c.vgm_weight ? t("si.paperVgm", { vgm: trimZeros(c.vgm_weight), unit: c.weight_unit === "LBR" ? "LB" : "KG" }) : null].filter(Boolean).join("  ")}
              </div>
            ))}
          </div>
        )}
        {(si.lc_clauses || si.special_instructions) && (
          <div className="mt-[1em] grid gap-[0.6em] border-t border-(--paper-line) pt-[0.6em]">
            {si.lc_clauses && (
              <div>
                <div className="text-[0.72em] font-semibold uppercase tracking-[0.06em] text-(--paper-ink-4)">{si.lc_number ? t("si.lcClausesFor", { number: si.lc_number }) : t("si.lcClauses")}</div>
                <p className="m-0 whitespace-pre-line">{si.lc_clauses}</p>
              </div>
            )}
            {si.special_instructions && (
              <div>
                <div className="text-[0.72em] font-semibold uppercase tracking-[0.06em] text-(--paper-ink-4)">{t("si.special")}</div>
                <p className="m-0 whitespace-pre-line">{si.special_instructions}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ send */

function SendDrawer({ facts, si, blocking, onClose, onDraft, drafting }: { facts: ShipmentFacts; si: ShippingInstructions; blocking: SiIssue[]; onClose: () => void; onDraft: () => void; drafting: boolean }) {
  const t = useOpsT();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const send = useSendShippingInstructions(facts.id);
  const undo = useUndoShippingInstructionsSend(facts.id);
  const fwd = facts.forwarder;
  const [channel, setChannel] = useState<MessageChannel>("email");
  const reachable = useMemo(() => (fwd?.contacts ?? []).filter((c) => (channel === "email" ? c.email : c.whatsapp)), [fwd, channel]);
  const [unpicked, setUnpicked] = useState<string[]>([]);
  const [subject, setSubject] = useState(defaultSubject(facts.ref, si.booking_number));
  const [body, setBody] = useState("");
  const [sendAt, setSendAt] = useState<string | null>(null);
  const [firstContact, setFirstContact] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const contacts = reachable.filter((c) => !unpicked.includes(c.id)).map((c) => c.id);

  const go = async (confirm = false) => {
    setError(null);
    try {
      const msg = await send.mutateAsync({ channel, contact_ids: contacts.length ? contacts : null, subject: channel === "email" ? subject : null, body: body.trim() || null, send_at: sendAt, document_id: si.document_id, confirm_first_contact: confirm });
      onClose();
      const seconds = msg.undo_until ? Math.max(1, Math.round((new Date(msg.undo_until).getTime() - Date.now()) / 1000)) : 30;
      toast(msg.send_at ? t("si.scheduled", { name: fwd?.name ?? "" }) : t("si.sending", { seconds }), {
        tone: "ok",
        duration: seconds * 1000,
        undo: () =>
          undo.mutate(msg.outbox_item_id, {
            onSuccess: () => toast(t("si.undone"), { tone: "info" }),
            onError: (e) => toast(errorText(e), { tone: "block" }),
          }),
      });
    } catch (e) {
      const code = errorCode(e);
      if (code === "first_contact_unconfirmed") setFirstContact((errorDetails(e).contacts as { id: string; name: string }[]) ?? []);
      else if (code === "no_forwarder_contact") setError(t("si.noContactFor", { channel }));
      else setError(errorText(e));
    }
  };

  return (
    <>
      <Drawer
        open
        onClose={() => !send.isPending && onClose()}
        size="sm"
        title={t("si.sendTitle")}
        description={fwd ? t("si.toForwarder", { name: fwd.name }) : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={onClose} disabled={send.isPending}>
              {t("actions.cancel")}
            </Button>
            <Button variant="primary" icon={<IconSend size={14} />} onClick={() => void go(false)} loading={send.isPending} disabled={!!blocking.length || !fwd}>
              {t("si.approveSend")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5 px-5 py-5">
          {blocking.length > 0 && (
            <Callout tone="block" title={t("si.cantSend")} action={blocking.some((i) => i.code === "not_drafted") ? <Button size="sm" onClick={onDraft} loading={drafting}>{t("si.draft")}</Button> : undefined}>
              <ul className="m-0 list-disc ps-4">
                {blocking.map((i) => (
                  <li key={i.code}>{issueText(t, i)}</li>
                ))}
              </ul>
            </Callout>
          )}
          {error && <Callout tone="block">{error}</Callout>}
          {firstContact && (
            <section role="alertdialog" aria-labelledby="si-first-contact" className="flex flex-col gap-3 rounded-card border border-warn-line bg-warn-tint p-4" data-testid="first-contact">
              <div>
                <h3 id="si-first-contact" className="m-0 text-[14px] font-semibold">
                  {t("si.firstContactTitle")}
                </h3>
                <p className="m-0 mt-0.5 text-[13px] text-ink-2">{t("si.firstContactBody")}</p>
              </div>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {firstContact.map((c) => {
                  const full = fwd?.contacts.find((x) => x.id === c.id);
                  return (
                    <li key={c.id} className="text-[13.5px]">
                      <span className="font-medium">{c.name}</span>
                      {full && <span className="ms-2 text-ink-3">{channel === "email" ? full.email : full.whatsapp}</span>}
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setFirstContact(null)}>
                  {t("actions.cancel")}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  loading={send.isPending}
                  onClick={async () => {
                    await go(true);
                    setFirstContact(null);
                  }}
                >
                  {t("si.confirmAndSend")}
                </Button>
              </div>
            </section>
          )}
          <Segmented label={t("si.channel")} value={channel} onChange={setChannel} items={[{ key: "email", label: t("si.email") }, { key: "whatsapp", label: t("si.whatsapp") }]} />
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 p-0 text-[13px] font-medium">{t("si.recipients")}</legend>
            {(fwd?.contacts ?? []).map((c) => {
              const addr = channel === "email" ? c.email : c.whatsapp;
              return (
                <Checkbox
                  key={c.id}
                  checked={contacts.includes(c.id)}
                  disabled={!addr}
                  onChange={(x) => setUnpicked((p) => (x ? p.filter((id) => id !== c.id) : [...p, c.id]))}
                  label={c.name}
                  description={addr ?? (channel === "email" ? t("si.noEmail") : t("si.noWhatsapp"))}
                />
              );
            })}
            {!reachable.length && <p className="m-0 text-[12.5px] text-block-ink">{t("si.noContactFor", { channel })}</p>}
          </fieldset>
          {channel === "email" && <TextInput label={t("si.subject")} value={subject} onChange={setSubject} />}
          <Textarea label={t("si.message")} value={body} onChange={setBody} rows={5} placeholder={t("si.messagePlaceholder", { name: fwd?.name ?? "" })} optional />
          <DateTimeInput label={t("si.sendAt")} value={sendAt} onChange={setSendAt} hint={t("si.sendAtHint")} optional />
          <p className="m-0 flex items-start gap-2 rounded-control bg-subtle px-3 py-2.5 text-[12.5px] text-ink-3">
            <Tooltip content={t("si.approvalTip")}>
              <span tabIndex={0} className="mt-px text-ink-4" aria-label={t("si.approvalTip")}>
                <IconLock size={12} />
              </span>
            </Tooltip>
            {t("si.approvalNote", { attachment: si.doc_number ?? t("si.paperTitle") })}
          </p>
        </div>
      </Drawer>
    </>
  );
}

