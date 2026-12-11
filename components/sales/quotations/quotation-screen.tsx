"use client";

// QUO-02 Quotation editor — build and send the offer: terms, priced lines, charges, totals, margin. Hosts QUO-03 (Cost
// sheet tab), QUO-05 Revise, QUO-06 Compare, QUO-07 Margin approval, QUO-08 Buyer response, QUO-09 Convert, Send.
import Link from "next/link";
import { notFound, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { AiMark, useFormDraft } from "@/components/ai";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { applyQuotationDraft, quotationCurrent } from "./draft-adapter";
import { Banner, CommentsPanel, DateText, FilesPanel, HistoryList, RecordPage } from "@/components/patterns";
import { useToast } from "@/components/ui";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { SALES_ROUTES, nextStep, salesChain } from "@/lib/api/sales";
import { quotationActions } from "@/lib/api/quotations/logic";
import { useArchiveQuotation, useExpireQuotation, useQuotation, useQuotationVersions, useRestoreQuotation } from "@/lib/api/quotations";
import { useEnquiry } from "@/lib/api/enquiries";
import { QuoteEditor, editorStateFrom, type EditorState, type SaveStatus } from "./quote-editor";
import { SendQuotationDialog } from "./send-dialog";
import { CompareDrawer, MarginDialog, ResponseDialog, ResponsesList, ReviseDialog } from "./quote-dialogs";
import { ConvertDialog } from "./convert-dialog";
import { CostSheetTab } from "./cost-sheet";
import { FollowUpDialog } from "../enquiries/follow-up-dialog";
import { ReasonDialog } from "../reason-dialog";
import { rejectReasons } from "../stage-moves";
import { Amount, ChainStrip, MarginText, SalesStatus, Section, ValidityText, salesDependentHref, useSalesAccess, useSalesT, useSalesTx, useToday } from "../shared";
import { useRejectQuotation } from "@/lib/api/quotations";

type DialogKind = null | "send" | "revise" | "compare" | "margin-request" | "margin-decide" | "response" | "convert" | "reject" | "followUp";

export function QuotationScreen({ id }: { id: string }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const errorText = useErrorText();
  const today = useToday();
  const access = useSalesAccess();
  const quotation = useQuotation(id);
  const q = quotation.data;
  const enquiry = useEnquiry(q?.requirement_id ?? null);
  const versions = useQuotationVersions(id);
  const archive = useArchiveQuotation();
  const restore = useRestoreQuotation();
  const expire = useExpireQuotation();
  const reject = useRejectQuotation();
  const [dialog, setDialog] = useState<DialogKind>(params.get("send") === "1" ? "send" : null);
  const [state, setState] = useState<EditorState | null>(null);
  const [stateKey, setStateKey] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: "saved", at: 0 });
  const [paused, setPaused] = useState(false);
  const outcome = useDraftOutcome();
  const draft = useFormDraft({
    kind: "quotation",
    subject: { type: "quotation", id },
    enquiry: q?.requirement_id && enquiry.data ? { id: enquiry.data.id, ref: enquiry.data.ref } : undefined,
    current: () => (q && state ? quotationCurrent(q, state, access.canSeeCosts) : {}),
    apply: (fields, d) => {
      if (!state) return [];
      const r = applyQuotationDraft(state, fields, d.fields);
      if (r.applied.length) {
        setState(r.state);
        setPaused(true);
      }
      return r.applied;
    },
    outcome,
  });
  // The editor starts over for another record or status: a draft applied to the old state has no save to report.
  useEffect(() => {
    outcome.discarded();
  }, [stateKey, outcome]);
  const label = q ? (q.revision > 1 ? `${q.ref} r${q.revision}` : q.ref) : "";
  useBreadcrumb(q ? `${label}${q.customer_name ? ` · ${q.customer_name}` : ""}` : null);

  // Editor state follows the server until the person edits; a new record or status starts it again.
  const k = q ? `${q.id}:${q.status}:${q.archived_at ?? ""}` : null;
  if (q && k !== stateKey) {
    setStateKey(k);
    setState(editorStateFrom(q));
  }

  const actions = q ? quotationActions(q, { canWrite: access.canWrite, canDecideApprovals: access.canDecide, canRestore: access.canRestore, canSeeCosts: access.canSeeCosts, aiEnabled: access.aiDrafting.enabled, today }) : null;
  const step = q ? nextStep({ kind: "quotation", q }) : null;
  const editable = !!actions?.edit.allowed;
  const busy = saveStatus.kind === "saving" || saveStatus.kind === "dirty" || saveStatus.kind === "paused" || saveStatus.kind === "invalid";
  const onStatus = useCallback((s: SaveStatus) => setSaveStatus(s), []);

  useEffect(() => {
    if (params.get("send") === "1" && dialog === "send") {
      const next = new URLSearchParams(params.toString());
      next.delete("send");
      router.replace(`${SALES_ROUTES.quotation(id)}${next.toString() ? `?${next}` : ""}`, { scroll: false });
    }
  }, [params, dialog, id, router]);

  const openSend = () => setDialog("send");
  useShortcut(actions?.send.allowed ? { id: "quotation-send", keys: "mod+shift+enter", group: "records", label: t("actions.approveAndSend"), allowInInput: true, run: openSend } : null);

  if (isApiError(quotation.error, "not_found")) notFound();

  const primary = (() => {
    if (!q || !actions || !step) return null;
    switch (step.kind) {
      case "send_quotation":
        return q.pricing_status === "complete"
          ? { label: t("actions.approveAndSend"), onClick: openSend, hidden: !access.canWrite, disabledReason: busy ? t("save.waitForSave") : actions.send.allowed ? null : actions.send.reason, shortcut: "⌘⇧↵" }
          : { label: t("actions.finishPricing"), hidden: !access.canWrite, onClick: () => document.querySelector<HTMLElement>("[data-testid=quote-editor] [role=grid]")?.focus(), disabledReason: editable ? null : actions.edit.reason };
      case "request_margin_approval":
        return { label: t("actions.requestMarginApproval"), hidden: !access.canWrite, onClick: () => setDialog("margin-request"), disabledReason: actions.requestMarginApproval.allowed ? null : actions.requestMarginApproval.reason };
      case "convert":
        return { label: t("actions.convert"), hidden: !access.canWrite, onClick: () => setDialog("convert"), disabledReason: actions.convert.allowed ? null : actions.convert.reason };
      case "revise":
        return { label: t("actions.revise"), hidden: !access.canWrite, onClick: () => setDialog("revise"), disabledReason: actions.revise.allowed ? null : actions.revise.reason };
      default:
        return q.sales_order_id ? { label: t("actions.openOrder"), href: SALES_ROUTES.order(q.sales_order_id) } : null;
    }
  })();

  const decideNow = !!q?.margin_approval && q.margin_approval.status === "requested" && access.canDecide;
  const subject = { type: "quotation" as const, id };
  const chain = q
    ? salesChain({
        requirement: enquiry.data ? { id: enquiry.data.id, ref: enquiry.data.ref, status: enquiry.data.status } : null,
        quotation: q,
        salesOrder: q.sales_order_id ? { id: q.sales_order_id, ref: t("chain.sales_order"), status: "confirmed", pi_number: null, purchase_orders: [] } : null,
        current: "quotation",
      })
    : [];

  return (
    <>
      <RecordPage
        screen="QUO-02"
        noun={t("nouns.quotation")}
        loading={quotation.isLoading}
        error={quotation.error}
        onRetry={() => quotation.refetch()}
        back={{ label: t("titles.quotations"), href: SALES_ROUTES.quotations }}
        header={
          q && actions
            ? {
                ref: label,
                title: q.lines.length ? q.lines.map((l) => l.description).slice(0, 2).join(" · ") + (q.lines.length > 2 ? ` +${q.lines.length - 2}` : "") : t("quotation.untitled"),
                party: q.customer_name ? { name: q.customer_name, role: t("fields.buyer") } : null,
                status: (
                  <span className="inline-flex items-center gap-2">
                    <SalesStatus status={q.status} />
                    {q.margin_approval?.status === "requested" && <span className="text-[12px] font-medium text-warn-ink">{t("margin.requested")}</span>}
                  </span>
                ),
                facts: [
                  { label: t("fields.total"), value: q.total_amount ? <Amount amount={q.total_amount} currency={q.currency} /> : <span className="text-warn-ink">{t("quotation.pricingIncomplete")}</span> },
                  { label: t("fields.margin"), value: <MarginText q={q} /> },
                  { label: t("fields.validUntil"), value: <ValidityText q={q} /> },
                  { label: t("fields.incoterm"), value: q.incoterm ? `${q.incoterm} ${q.incoterm_place ?? ""}` : "—" },
                  { label: t("fields.paymentTerms"), value: q.payment_terms ?? "—" },
                ],
                primary,
                secondary: [
                  { label: t("actions.preview"), href: SALES_ROUTES.quotationPreview(id) },
                  { label: t("actions.draftWithAi"), tone: "ai" as const, icon: <AiMark size={13} />, hidden: !access.canWrite || !access.aiDrafting.enabled || !editable || !draft.available, onClick: draft.open, disabledReason: draft.pending ? t("ai.drafting") : null },
                  { label: t("actions.approveMargin"), hidden: !decideNow, onClick: () => setDialog("margin-decide") },
                  { label: t("actions.recordResponse"), hidden: !access.canWrite || !actions.recordResponse.allowed, onClick: () => setDialog("response") },
                  { label: t("actions.revise"), hidden: !access.canWrite || !actions.revise.allowed || step?.kind === "revise", onClick: () => setDialog("revise") },
                ],
                more: [
                  ...((versions.data?.versions.length ?? 0) > 1 ? [{ id: "compare", label: t("actions.compareVersions"), onSelect: () => setDialog("compare") }] : []),
                  ...(access.canWrite && !q.archived_at ? [{ id: "follow-up", label: t("actions.logFollowUp"), onSelect: () => setDialog("followUp") }] : []),
                  ...(actions.reject.allowed ? [{ id: "reject", label: t("actions.reject"), onSelect: () => setDialog("reject") }] : []),
                  ...(actions.markExpired.allowed
                    ? [{ id: "expire", label: t("actions.markExpired"), onSelect: () => void expire.mutateAsync({ id, version: q.version }).then(() => toast(t("pipeline.moved", { ref: label, status: tx("status.expired") }), { tone: "ok" })).catch((err) => toast(errorText(err), { tone: "block" })) }]
                    : []),
                ],
              }
            : { ref: "", title: "" }
        }
        archive={
          q && actions?.archive.allowed
            ? { noun: t("nouns.quotation"), reasons: [t("archiveReasons.duplicate"), t("archiveReasons.test")], onConfirm: () => archive.mutateAsync({ id, version: q.version }), dependentHref: salesDependentHref, onDone: () => router.push(SALES_ROUTES.quotations) }
            : undefined
        }
        archived={q?.archived_at ? { at: q.archived_at, canRestore: access.canRestore, onRestore: () => restore.mutateAsync({ id }) } : null}
        banners={
          q ? (
            <div className="flex flex-col gap-2">
              <ChainStrip links={chain} />
              {!editable && !q.archived_at && q.status !== "draft" && <Banner tone="neutral">{t("quotation.readOnly", { status: tx(`status.${q.status}`) })}</Banner>}
              {q.source_approval_id && (
                <Banner tone="neutral">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1" data-source-approval={q.source_approval_id}>
                    <span className="inline-flex items-center gap-2">
                      <AiMark size={14} />
                      {t("quotation.fromApproval")}
                    </span>
                    <Link href={`/approvals?id=${q.source_approval_id}`} className="inline-flex min-h-11 items-center font-medium text-action hover:underline">
                      {t("quotation.openApproval")}
                    </Link>
                  </span>
                </Banner>
              )}
              {q.margin_approval?.required && (
                <Banner tone={q.margin_approval.status === "requested" ? "warn" : "block"}>
                  {q.margin_approval.status === "requested" ? t("quotation.marginRequested", { floor: q.margin_approval.floor_pct ?? "—" }) : t("quotation.marginBelow", { floor: q.margin_approval.floor_pct ?? "—" })}
                </Banner>
              )}
              {q.status === "superseded" && (
                <Banner tone="neutral">
                  {t("quotation.superseded")}{" "}
                  {versions.data?.versions.filter((v) => v.supersedes_id === q.id).map((v) => (
                    <Link key={v.id} href={SALES_ROUTES.quotation(v.id)} className="font-medium text-action hover:underline">
                      {t("quotation.revision", { n: v.revision })}
                    </Link>
                  ))}
                </Banner>
              )}
            </div>
          ) : undefined
        }
        defaultTab="lines"
        tabs={
          q && state
            ? [
                {
                  id: "lines",
                  label: t("tabs.quoteLines"),
                  count: q.lines.length || null,
                  content: (
                    <QuoteEditor
                      key={stateKey ?? ""}
                      q={q}
                      editable={editable}
                      costsVisible={access.canSeeCosts && q.costs_visible !== false}
                      state={state}
                      setState={(s) => setState((prev) => (typeof s === "function" ? s(prev ?? editorStateFrom(q)) : s))}
                      onStatus={onStatus}
                      autosavePaused={paused}
                      onResumeAutosave={() => setPaused(false)}
                      onSaved={outcome.saved}
                    />
                  ),
                },
                { id: "costing", label: t("tabs.costing"), hidden: !access.canSeeCosts, content: <CostSheetTab q={q} canEdit={access.canWrite && !q.archived_at} /> },
                {
                  id: "versions",
                  label: t("tabs.versions"),
                  count: versions.data?.versions.length || null,
                  content: (
                    <Section
                      title={t("tabs.versions")}
                      actions={
                        (versions.data?.versions.length ?? 0) > 1 ? (
                          <button type="button" className="text-[13px] font-medium text-action hover:underline" onClick={() => setDialog("compare")}>
                            {t("actions.compareVersions")}
                          </button>
                        ) : undefined
                      }
                    >
                      <ol className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                        {[...(versions.data?.versions ?? [])]
                          .sort((a, b) => b.revision - a.revision)
                          .map((v) => (
                            <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-[13px]">
                              <span className="flex min-w-0 flex-col">
                                {v.id === id ? (
                                  <span className="font-medium">{t("quotation.revision", { n: v.revision })}</span>
                                ) : (
                                  <Link href={SALES_ROUTES.quotation(v.id)} className="font-medium text-ink hover:text-action">
                                    {t("quotation.revision", { n: v.revision })}
                                  </Link>
                                )}
                                {v.revision_reason && <span className="text-[12px] text-ink-4">{v.revision_reason}</span>}
                              </span>
                              <span className="flex items-center gap-4">
                                <Amount amount={v.total_amount} currency={v.currency} size="sm" />
                                <SalesStatus status={v.status} />
                                <DateText value={v.created_at} />
                              </span>
                            </li>
                          ))}
                      </ol>
                    </Section>
                  ),
                },
                { id: "responses", label: t("tabs.responses"), count: q.responses?.length || null, content: <Section title={t("tabs.responses")}><ResponsesList q={q} /></Section> },
                { id: "files", label: t("tabs.files"), content: <FilesPanel subject={subject} readOnly={!access.canWrite || !!q.archived_at} /> },
                { id: "history", label: t("tabs.history"), content: <HistoryList subject={subject} /> },
              ]
            : []
        }
        rail={
          q
            ? {
                deadlines: q.valid_until && (q.status === "sent" || q.status === "draft") ? [{ id: "validity", label: t("fields.validUntil"), at: `${q.valid_until}T23:59:00Z` }] : undefined,
                related: [
                  ...(enquiry.data ? [{ id: enquiry.data.id, ref: enquiry.data.ref, label: t("chain.requirement"), href: SALES_ROUTES.enquiry(enquiry.data.id), type: "requirement", status: <SalesStatus status={enquiry.data.status} /> }] : []),
                  ...(q.sales_order_id ? [{ id: q.sales_order_id, ref: t("chain.sales_order"), label: t("chain.sales_order"), href: SALES_ROUTES.order(q.sales_order_id), type: "sales_order" }] : []),
                  ...(q.document ? [{ id: q.document.document_id, ref: q.document.doc_number, label: t("quotation.document"), href: SALES_ROUTES.quotationPreview(id), type: "document" }] : []),
                ],
                comments: <CommentsPanel subject={subject} compact readOnly={!access.canWrite} />,
              }
            : undefined
        }
      />
      {q && (
        <>
          {dialog === "send" && <SendQuotationDialog open onClose={() => setDialog(null)} q={q} />}
          {dialog === "revise" && <ReviseDialog open onClose={() => setDialog(null)} q={q} />}
          <CompareDrawer open={dialog === "compare"} onClose={() => setDialog(null)} q={q} />
          {(dialog === "margin-request" || dialog === "margin-decide") && <MarginDialog open onClose={() => setDialog(null)} q={q} mode={dialog === "margin-request" ? "request" : "decide"} />}
          {dialog === "response" && <ResponseDialog open onClose={() => setDialog(null)} q={q} />}
          {dialog === "convert" && <ConvertDialog open onClose={() => setDialog(null)} q={q} />}
          <ReasonDialog
            open={dialog === "reject"}
            onClose={() => setDialog(null)}
            request={{ title: t("reject.title", { ref: label }), reasons: rejectReasons(tx), confirmLabel: t("actions.reject"), tone: "danger" }}
            onConfirm={(reason) => reject.mutateAsync({ id, body: { reason }, version: q.version })}
          />
          <FollowUpDialog open={dialog === "followUp"} onClose={() => setDialog(null)} subject={{ type: "quotation", id, ref: label }} />
          {draft.element}
        </>
      )}
    </>
  );
}
