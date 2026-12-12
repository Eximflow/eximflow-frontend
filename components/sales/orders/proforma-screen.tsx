"use client";

// PI-01 Proforma editor — the proforma invoice from the order: payment method, advance, latest shipment date,
// partial/transhipment, beneficiary details for an LC; form left, live preview right (plan §5.7).
import Link from "next/link";
import { notFound, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { isApiError } from "@/lib/api/core/errors";
import { getApiMode } from "@/lib/api/core/config";
import { useErrorText } from "@/lib/i18n/errors";
import { AiMark } from "@/components/ai";
import { Banner, ErrorPanel, RecordPageSkeleton } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { Button, ButtonLink, DateInput, NumberInput, Segmented, Select, Textarea, useToast } from "@/components/ui";
import { DocumentPaper } from "@/components/ui/documents";
import { useMe } from "@/lib/api/me";
import { SALES_ROUTES, applyDraft, type AiDraft } from "@/lib/api/sales";
import {
  proformaChanges,
  proformaForm,
  proformaReadiness,
  proformaView,
  salesOrderActions,
  useAmendSalesOrder,
  useDraftProformaWithAi,
  useIssueProforma,
  useSalesOrder,
  useUpdateSalesOrder,
  validateProforma,
  type ProformaDraftPayload,
  type ProformaForm,
} from "@/lib/api/sales-orders";
import { ProformaTaxTreatment } from "../../money/invoices/tax-treatment-field";
import { useMoneyAccess } from "../../money/shared";
import { ProformaSendDialog } from "./proforma-send-dialog";
import { BankDetailsPicker } from "./bank-details";
import { proformaPaper } from "./proforma-paper";
import { ReasonDialog } from "../reason-dialog";
import { SalesDraftReview } from "../ai-draft";
import { Amount, ProblemList, SalesStatus, useSalesAccess, useSalesT, useSalesTx, useToday } from "../shared";

const METHODS = ["advance", "mixed", "lc_sight", "lc_usance", "cad", "dp", "da", "open_account"] as const;
const tri = (v: boolean | null) => (v === null ? "" : v ? "yes" : "no");
const fromTri = (v: string) => (v === "" ? null : v === "yes");

export function ProformaScreen({ id }: { id: string }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const toast = useToast();
  const errorText = useErrorText();
  const params = useSearchParams();
  const today = useToday();
  const access = useSalesAccess();
  const money = useMoneyAccess();
  const me = useMe();
  const order = useSalesOrder(id);
  const so = order.data;
  const update = useUpdateSalesOrder(id);
  const amend = useAmendSalesOrder(id);
  const issue = useIssueProforma(id);
  const aiDraft = useDraftProformaWithAi();
  const [form, setForm] = useState<ProformaForm | null>(null);
  const [baseKey, setBaseKey] = useState<string | null>(null);
  const [piDate, setPiDate] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [askReason, setAskReason] = useState(false);
  const [sending, setSending] = useState(params.get("send") === "1");
  const [draft, setDraft] = useState<AiDraft<ProformaDraftPayload> | null>(null);
  const [pane, setPane] = useState<"form" | "preview">("form");
  const [dirty, setDirty] = useState(false);
  // Counts form edits: a save whose refetch settles late only clears the dirty flag if nothing was typed meanwhile.
  const edits = useRef(0);
  useBreadcrumb(so ? `${so.pi_number ?? so.ref} · ${t("titles.proforma")}` : null);

  const k = so ? `${so.id}:${so.version}` : null;
  if (so && k !== baseKey && !dirty) {
    setBaseKey(k);
    setForm(proformaForm(so));
  }

  useEffect(() => {
    if (params.get("ai") === "1" && so && getApiMode() === "mock" && access.aiDrafting.enabled && !draft && !aiDraft.isPending && !aiDraft.isSuccess) aiDraft.mutate(id, { onSuccess: (d) => d.fields.length && setDraft(d) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when the order loads with ?ai=1
  }, [so?.id]);

  const view = so ? proformaView(so) : null;
  const actions = so ? salesOrderActions(so, { canWrite: access.canWrite, canRestore: access.canRestore, aiEnabled: access.aiDrafting.enabled }) : null;
  const readiness = so ? proformaReadiness(so) : null;
  const locked = !access.canWrite || view?.saveRoute === "locked" || !!so?.archived_at;

  const set = <K extends keyof ProformaForm>(key: K, v: ProformaForm[K]) => {
    edits.current += 1;
    setDirty(true);
    setForm((f) => (f ? { ...f, [key]: v } : f));
  };

  const save = async (reason?: string) => {
    if (!so || !form || !view) return;
    const e = validateProforma(form, so);
    setErrors(e);
    if (Object.keys(e).length) return;
    if (view.saveRoute === "amend" && !reason) {
      setAskReason(true);
      return;
    }
    const editsAtSave = edits.current;
    try {
      if (view.saveRoute === "update") await update.mutateAsync({ body: proformaChanges(form), version: so.version });
      else await amend.mutateAsync({ body: { reason: reason!, changes: proformaChanges(form) }, version: so.version });
      // mutateAsync settles after the post-save refetch: an edit made meanwhile stays unsaved.
      if (edits.current === editsAtSave) setDirty(false);
      toast(view.saveRoute === "amend" ? t("proforma.amended", { pi: so.pi_number ?? "" }) : t("proforma.saved"), { tone: "ok" });
    } catch (err) {
      toast(errorText(err), { tone: "block" });
      throw err;
    }
  };

  const doIssue = async () => {
    if (!so) return;
    if (dirty) {
      const editsBefore = edits.current;
      await save();
      // An edit typed while the save's refetch ran is not saved: do not issue without it.
      if (edits.current !== editsBefore) return;
    }
    issue.mutate(
      { body: piDate ? { pi_date: piDate } : null, version: so.version },
      {
        onSuccess: (s) => toast(t("order.piIssued", { pi: s.pi_number ?? "" }), { tone: "ok" }),
        onError: (err) => toast(errorText(err), { tone: "block" }),
      },
    );
  };

  useShortcut(!locked && form ? { id: "proforma-save", keys: "mod+enter", group: "records", label: t("proforma.save"), allowInInput: true, run: () => void save().catch(() => undefined) } : null);

  if (isApiError(order.error, "not_found")) notFound();
  if (order.isLoading || (so && !form)) return <RecordPageSkeleton />;
  if (order.error || !so || !form || !view || !actions || !readiness) return <ErrorPanel error={order.error} onRetry={() => order.refetch()} />;

  const applyAi = (paths: string[]) => {
    if (!draft) return;
    const body = applyDraft(proformaChanges(form) as Record<string, unknown>, draft as AiDraft<Record<string, unknown>>, paths) as ReturnType<typeof proformaChanges>;
    edits.current += 1;
    setDirty(true);
    setForm({
      ...form,
      payment_method: (body.payment_method ?? form.payment_method) as ProformaForm["payment_method"],
      advance_mode: body.advance_pct ? "pct" : form.advance_mode,
      advance_pct: body.advance_pct ? String(body.advance_pct) : form.advance_pct,
      latest_ship_date: body.latest_ship_date ?? form.latest_ship_date,
      partial_shipment_allowed: body.partial_shipment_allowed ?? form.partial_shipment_allowed,
      notes: body.notes ?? form.notes,
    });
    setDraft(null);
    toast(t("ai.appliedCount", { count: paths.length }), { tone: "info" });
  };

  const paper = proformaPaper(so, form, { t, tx, company: me.data?.tenant ? { name: me.data.tenant.name, country: me.data.tenant.country } : undefined, piDate });
  const stateLabel = view.state === "not_issued" ? t("proforma.notIssued") : view.state === "final" ? t("proforma.final") : t("proforma.draft");

  return (
    <div data-screen="PI-01" className="flex flex-col">
      <PageHeader
        title={
          <span className="inline-flex items-baseline gap-2">
            {t("titles.proforma")}
            <span className="mono text-[13px] font-medium text-ink-3">{so.pi_number ?? ""}</span>
          </span>
        }
        meta={
          <span className="inline-flex items-center gap-2">
            <span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-medium", view.state === "final" ? "bg-ok-tint text-ok-ink" : view.state === "draft" ? "bg-warn-tint text-warn-ink" : "bg-subtle text-ink-3")}>{stateLabel}</span>
            {view.version && <span>{t("proforma.version", { n: view.version })}</span>}
          </span>
        }
        crumbs={[{ label: t("titles.orders"), href: SALES_ROUTES.orders }, { label: so.ref, href: SALES_ROUTES.order(id), mono: true }, { label: t("titles.proforma") }]}
        actions={
          <>
            {getApiMode() === "mock" && access.aiDrafting.enabled && actions.draftPiWithAi.allowed && (
              <Button variant="ai" icon={<AiMark size={13} />} loading={aiDraft.isPending} onClick={() => aiDraft.mutate(id, { onSuccess: (d) => (d.fields.length ? setDraft(d) : toast(d.summary, { tone: "info" })), onError: (err) => toast(errorText(err), { tone: "block" }) })}>
                {t("actions.draftWithAi")}
              </Button>
            )}
            <ButtonLink href={`${SALES_ROUTES.proforma(id)}/preview`}>{t("actions.preview")}</ButtonLink>
            {so.pi_number ? (
              access.canWrite && (
                <Button variant="primary" onClick={() => setSending(true)} disabled={dirty} title={dirty ? t("save.waitForSave") : undefined}>
                  {t("actions.sendProforma")}
                </Button>
              )
            ) : (
              access.canWrite && (
                <Button variant="primary" onClick={() => void doIssue()} loading={issue.isPending} disabled={!readiness.ready} title={readiness.ready ? undefined : readiness.problems[0]?.message}>
                  {t("actions.issueProforma")}
                </Button>
              )
            )}
          </>
        }
      />
      <PageBody width="full" className="max-w-[1600px]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
          <Link href={SALES_ROUTES.order(id)} className="mono font-medium text-ink hover:text-action relative max-md:after:absolute max-md:after:-inset-x-1 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2 max-md:after:content-[''] pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']">
            {so.ref}
          </Link>
          <span>{so.customer_name}</span>
          <SalesStatus status={so.status} />
          <Amount amount={so.total_amount} currency={so.currency} size="sm" />
        </div>
        {!so.pi_number && !readiness.ready && <ProblemList problems={readiness.problems} />}
        {view.saveRoute === "amend" && <Banner tone="neutral">{t("proforma.amendNote", { pi: so.pi_number ?? "" })}</Banner>}
        {view.saveRoute === "locked" && <Banner tone="neutral">{t("proforma.locked", { status: tx(`status.${so.status}`) })}</Banner>}
        <ProformaTaxTreatment customerId={so.customer_id} salesOrderId={so.id} canWrite={money.canWrite} />
        <Segmented
          className="shell:hidden"
          label={t("proforma.view")}
          value={pane}
          onChange={setPane}
          items={[
            { key: "form", label: t("proforma.data") },
            { key: "preview", label: t("actions.preview") },
          ]}
        />
        <div className="grid grid-cols-1 gap-6 shell:grid-cols-[minmax(340px,440px)_minmax(0,1fr)]">
          <form
            noValidate
            className={cn("flex h-fit flex-col gap-4 rounded-card border border-hairline bg-panel p-4 md:p-5", pane === "preview" && "max-shell:hidden")}
            onSubmit={(e) => {
              e.preventDefault();
              void save().catch(() => undefined);
            }}
          >
            <Select label={t("fields.paymentMethod")} value={form.payment_method} onChange={(v) => set("payment_method", v as ProformaForm["payment_method"])} options={METHODS.map((m) => ({ value: m, label: tx(`paymentMethod.${m}`) }))} placeholder={t("convert.choose")} disabled={locked} />
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-ink-2">{t("fields.advance")}</span>
                <Segmented
                  size="sm"
                  label={t("fields.advance")}
                  value={form.advance_mode}
                  onChange={(m) => set("advance_mode", m)}
                  items={[
                    { key: "none", label: t("convert.noAdvance"), disabled: locked },
                    { key: "pct", label: "%", disabled: locked },
                    { key: "amount", label: so.currency, disabled: locked },
                  ]}
                />
              </div>
              {form.advance_mode === "pct" && <NumberInput label={t("fields.advance")} labelHidden value={form.advance_pct} onChange={(v) => set("advance_pct", v)} scale={2} min="0" max="100" suffix="%" error={errors.advance_pct} disabled={locked} />}
              {form.advance_mode === "amount" && <NumberInput label={t("fields.advance")} labelHidden value={form.advance_amount} onChange={(v) => set("advance_amount", v)} min="0" suffix={so.currency} error={errors.advance_amount} disabled={locked} />}
            </div>
            <DateInput label={t("fields.latestShipDate")} value={form.latest_ship_date || null} onChange={(v) => set("latest_ship_date", v ?? "")} min={today} disabled={locked} />
            <div className="grid grid-cols-2 gap-3">
              <Select label={t("fields.partialShipments")} value={tri(form.partial_shipment_allowed)} onChange={(v) => set("partial_shipment_allowed", fromTri(v))} options={[{ value: "yes", label: t("common.allowed") }, { value: "no", label: t("common.notAllowed") }]} placeholder={t("ai.notStated")} disabled={locked} />
              <Select label={t("fields.transhipment")} value={tri(form.transhipment_allowed)} onChange={(v) => set("transhipment_allowed", fromTri(v))} options={[{ value: "yes", label: t("common.allowed") }, { value: "no", label: t("common.notAllowed") }]} placeholder={t("ai.notStated")} disabled={locked} />
            </div>
            {!so.pi_number && <DateInput label={t("fields.piDate")} value={piDate} onChange={setPiDate} hint={t("proforma.piDateHint")} />}
            <Textarea
              label={view.needsBeneficiary || form.payment_method === "lc_sight" || form.payment_method === "lc_usance" ? t("fields.beneficiary") : t("proforma.notes")}
              required={form.payment_method === "lc_sight" || form.payment_method === "lc_usance"}
              value={form.notes}
              onChange={(v) => set("notes", v)}
              rows={4}
              error={errors.notes}
              disabled={locked}
            />
            <BankDetailsPicker currency={so.currency} notes={form.notes} onNotes={(v) => set("notes", v)} disabled={locked} />
            {!locked && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-3">
                {dirty && <span className="me-auto text-[12px] text-ink-4">{t("save.dirty")}</span>}
                <Button
                  variant="ghost"
                  disabled={!dirty}
                  onClick={() => {
                    edits.current += 1;
                    setDirty(false);
                    setForm(proformaForm(so));
                  }}
                >
                  {t("proforma.discard")}
                </Button>
                <Button type="submit" variant="secondary" disabled={!dirty} loading={update.isPending || amend.isPending}>
                  {view.saveRoute === "amend" ? t("proforma.saveAmend") : t("proforma.save")}
                </Button>
              </div>
            )}
          </form>
          <div className={cn("min-w-0 [container-type:inline-size]", pane === "form" && "max-shell:hidden")}>
            <div className="shell:sticky shell:top-[72px]">
              <DocumentPaper {...paper} />
            </div>
          </div>
        </div>
      </PageBody>
      <ReasonDialog
        open={askReason}
        onClose={() => setAskReason(false)}
        request={{ title: t("proforma.amendTitle", { pi: so.pi_number ?? "" }), description: t("proforma.amendNote", { pi: so.pi_number ?? "" }), confirmLabel: t("proforma.saveAmend") }}
        onConfirm={(reason) => save(reason)}
      />
      {sending && <ProformaSendDialog open onClose={() => setSending(false)} so={so} />}
      {draft && <SalesDraftReview draft={draft} words={{ yes: t("common.yes"), no: t("common.no"), label: (f) => (f.path === "payment_method" ? t("fields.paymentMethod") : f.label) }} onApply={applyAi} onClose={() => setDraft(null)} />}
    </div>
  );
}
