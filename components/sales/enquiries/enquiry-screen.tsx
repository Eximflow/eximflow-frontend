"use client";

// ENQ-03 Enquiry record — what the buyer asked, what we did, what's next. Hosts ENQ-04 (Mark lost), ENQ-05 (Log
// follow-up) and the ENQ-06 AI analysis panel in the rail.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useErrorText } from "@/lib/i18n/errors";
import { notFound } from "next/navigation";
import { isApiError } from "@/lib/api/core/errors";
import { OwnerField } from "./owner-field";
import { AiMark } from "@/components/ai";
import { Banner, CommentsPanel, DateText, FieldList, FilesPanel, HistoryList, InlineField, NotStated, RecordPage, useRecordWrite } from "@/components/patterns";
import { Button, EmptyState, IconPlus, useToast } from "@/components/ui";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { INCOTERM_CODES, SALES_ROUTES, latestRevision, nextStep, salesChain, type Requirement } from "@/lib/api/sales";
import {
  enquiryActions,
  enquiriesApi,
  indicativeValue,
  nextFollowUp,
  useArchiveEnquiry,
  useAnalyseEnquiry,
  useDraftQuotationFromEnquiry,
  useEnquiry,
  useEnquiryFollowUps,
  canChangeOwner,
  ownerState,
  useChangeEnquiryOwner,
  useRestoreEnquiry,
  useTransitionEnquiry,
  useUpdateEnquiry,
} from "@/lib/api/enquiries";
import { AnalysisPanel } from "./analysis-panel";
import { LeadPanel } from "./lead-panel"; // #150
import { FollowUpDialog } from "./follow-up-dialog";
import { ReasonDialog } from "../reason-dialog";
import { lostReasons } from "../stage-moves";
import { NextStepsPanel } from "@/components/ai-ops/next-steps";
import { Amount, ChainStrip, PlaceName, Qty, SalesStatus, Section, salesDependentHref, useSalesAccess, useSalesT, useSalesTx, ScrollX } from "../shared";

export function EnquiryScreen({ id }: { id: string }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const access = useSalesAccess();
  const enquiry = useEnquiry(id);
  const followUps = useEnquiryFollowUps(id);
  const update = useUpdateEnquiry(id);
  const transition = useTransitionEnquiry();
  const archive = useArchiveEnquiry();
  const restore = useRestoreEnquiry();
  const draft = useDraftQuotationFromEnquiry();
  const analyse = useAnalyseEnquiry();
  const changeOwner = useChangeEnquiryOwner(id);
  const [ownerError, setOwnerError] = useState<{ text: string; stale: boolean } | null>(null);
  const [dialog, setDialog] = useState<null | "lost" | "cancel" | "followUp">(null);
  const r = enquiry.data;
  useBreadcrumb(r ? `${r.ref}${r.customer_name ? ` · ${r.customer_name}` : ""}` : null);

  const write = useRecordWrite<Requirement>({
    record: r,
    noun: t("nouns.enquiry"),
    fields: [
      { key: "incoterm", label: t("fields.incoterm") },
      { key: "incoterm_place", label: t("fields.namedPlace") },
      { key: "currency", label: t("fields.currency") },
      { key: "delivery_to", label: t("fields.requiredBy") },
      { key: "payment_terms", label: t("fields.paymentTerms") },
      { key: "notes", label: t("fields.notes") },
    ],
    save: (patch, ifMatch) => update.mutateAsync({ body: patch as never, version: Number(/\d+/.exec(ifMatch)?.[0] ?? r?.version ?? 0) }),
    reload: () => enquiriesApi.get(id),
    onSaved: () => void qc.invalidateQueries({ queryKey: ["orders"] }),
  });

  const actions = r ? enquiryActions(r, { canWrite: access.canWrite, canRestore: access.canRestore, aiEnabled: access.aiAnalysis.enabled }) : null;
  const step = r ? nextStep({ kind: "requirement", r }) : null;
  const next = useMemo(() => nextFollowUp(followUps.data?.items ?? []), [followUps.data]);
  const live = r ? latestRevision(r.quotations) : null;

  const draftQuotation = () =>
    draft.mutate(
      { id },
      {
        onSuccess: (q) => {
          toast(t("enquiry.quotationDrafted", { ref: q.ref }), { tone: "ok" });
          router.push(SALES_ROUTES.quotation(q.id));
        },
        onError: (err) => toast(errorText(err), { tone: "block" }),
      },
    );

  const runAnalysis = () =>
    analyse.mutate(id, {
      onSuccess: (result) =>
        result.status === "needs_review"
          ? toast(t("ai.analysisNeedsReview"), { tone: "warn" })
          : toast(t("analysis.done"), { tone: "ok" }),
      onError: (err) => toast(errorText(err), { tone: "block" }),
    });

  const runTransition = (to: Requirement["status"], reason?: string) =>
    transition.mutateAsync({ id, body: { to, reason: reason ?? null }, version: r?.version }).then(() => toast(t("pipeline.moved", { ref: r?.ref ?? "", status: tx(`status.${to}`) }), { tone: "ok" }));

  useShortcut(actions?.logFollowUp.allowed ? { id: "enquiry-follow-up", keys: "f", group: "records", label: t("actions.logFollowUp"), run: () => setDialog("followUp") } : null);

  if (isApiError(enquiry.error, "not_found")) notFound();

  const primary = (() => {
    if (!r || !actions || !step) return null;
    switch (step.kind) {
      case "analyse":
        return access.aiAnalysis.enabled
          ? { label: t("actions.analyse"), tone: "ai" as const, hidden: !access.canWrite, onClick: runAnalysis, disabledReason: actions.analyse.allowed ? null : actions.analyse.reason }
          : { label: t("actions.draftQuotation"), hidden: !access.canWrite, onClick: draftQuotation, disabledReason: actions.quote.allowed ? null : actions.quote.reason };
      case "draft_quotation":
        return { label: t("actions.draftQuotation"), hidden: !access.canWrite, onClick: draftQuotation, disabledReason: actions.quote.allowed ? null : actions.quote.reason };
      case "send_quotation":
        return live ? { label: t("actions.openQuotation"), href: SALES_ROUTES.quotation(live.id) } : null;
      case "follow_up":
        return { label: t("actions.logFollowUp"), hidden: !access.canWrite, onClick: () => setDialog("followUp"), shortcut: "F" };
      default:
        return live ? { label: t("actions.openQuotation"), href: SALES_ROUTES.quotation(live.id) } : null;
    }
  })();

  const readOnly = !r || !actions?.edit.allowed;
  const ownerEditable = !!r && canChangeOwner(r, access.canWrite);
  const saveOwner = (userId: string | null) => {
    if (!r) return;
    setOwnerError(null);
    changeOwner.mutate(
      { ownerUserId: userId, version: r.version },
      {
        onSuccess: (saved) => toast(saved.owner_user_id ? t("enquiry.owner.changed", { name: saved.owner_name ?? t("enquiry.owner.former") }) : t("enquiry.owner.cleared"), { tone: "ok" }),
        onError: (err) => {
          if (isApiError(err) && err.code === "owner_not_member") setOwnerError({ text: t("enquiry.owner.notMember"), stale: false });
          else if (isApiError(err, "precondition_failed")) setOwnerError({ text: t("enquiry.owner.stale"), stale: true });
          else setOwnerError({ text: errorText(err), stale: false });
        },
      },
    );
  };
  const value = r ? indicativeValue(r) : null;
  const subject = { type: "requirement" as const, id };

  return (
    <>
      <RecordPage
        screen="ENQ-03"
        noun={t("nouns.enquiry")}
        loading={enquiry.isLoading}
        error={enquiry.error}
        onRetry={() => enquiry.refetch()}
        back={{ label: t("titles.enquiries"), href: SALES_ROUTES.enquiries }}
        header={
          r
            ? {
                ref: r.ref,
                title: r.lines.length ? r.lines.map((l) => l.description).slice(0, 2).join(" · ") + (r.lines.length > 2 ? ` +${r.lines.length - 2}` : "") : t("enquiry.noLines"),
                party: r.customer_name ? { name: r.customer_name, role: t("fields.buyer") } : { name: t("common.prospect") },
                status: <SalesStatus status={r.status} />,
                facts: [
                  { label: t("cols.received"), value: <DateText value={r.received_at} mode="relative" /> },
                  { label: t("fields.source"), value: tx(`source.${r.source_channel}`) },
                  { label: t("enquiry.owner.label"), value: ownerState(r).kind === "member" ? ownerState(r).name : ownerState(r).kind === "former" ? t("enquiry.owner.former") : <NotStated /> },
                  { label: t("fields.destination"), value: <PlaceName port={r.destination_port} country={r.destination_country} /> },
                  { label: t("fields.incoterm"), value: r.incoterm ? `${r.incoterm}${r.incoterm_place ? ` ${r.incoterm_place}` : ""}` : <NotStated /> },
                  { label: t("fields.requiredBy"), value: r.delivery_to ? <DateText value={r.delivery_to} /> : <NotStated /> },
                  { label: t("enquiry.indicative"), value: value ? <span title={t("enquiry.indicativeHint")}>~ <Amount amount={value.amount} currency={value.currency} /></span> : <NotStated /> },
                ],
                primary,
                secondary: actions
                  ? [
                      { label: t("actions.logFollowUp"), hidden: !access.canWrite || !!r.archived_at, onClick: () => setDialog("followUp") },
                      { label: t("actions.markLost"), hidden: !access.canWrite || !actions.markLost.allowed, onClick: () => setDialog("lost") },
                      { label: t("actions.reopen"), hidden: !access.canWrite || !actions.reopen.allowed, onClick: () => void runTransition("new").catch((err) => toast(errorText(err), { tone: "block" })) },
                      { label: t("actions.cancelEnquiry"), tone: "danger" as const, hidden: !access.canWrite || !actions.cancel.allowed, onClick: () => setDialog("cancel") },
                    ]
                  : [],
              }
            : { ref: "", title: "" }
        }
        archive={
          r && actions?.archive.allowed
            ? {
                noun: t("nouns.enquiry"),
                reasons: [t("archiveReasons.duplicate"), t("archiveReasons.test"), t("archiveReasons.spam")],
                onConfirm: () => archive.mutateAsync({ id, version: r.version }),
                dependentHref: salesDependentHref,
                onDone: () => router.push(SALES_ROUTES.enquiries),
              }
            : undefined
        }
        archived={r?.archived_at ? { at: r.archived_at, canRestore: access.canRestore, onRestore: () => restore.mutateAsync(id) } : null}
        banners={
          r ? (
            <div className="flex flex-col gap-2">
              <ChainStrip links={salesChain({ requirement: r, quotation: live ? { id: live.id, ref: t("quotation.revision", { n: live.revision }), revision: 1, status: live.status } : null, current: "requirement" })} />
              {(r.status === "won" || r.status === "cancelled") && <Banner tone="neutral">{t("enquiry.closedBanner", { status: tx(`status.${r.status}`) })}</Banner>}
              {!access.aiAnalysis.enabled && !access.aiAnalysis.loading && <Banner tone="neutral">{t("ai.off")}</Banner>}
            </div>
          ) : undefined
        }
        tabs={
          r
            ? [
                {
                  id: "overview",
                  label: t("tabs.overview"),
                  content: (
                    <div className="flex flex-col gap-5">
                      <LeadPanel enquiry={r} onReload={() => void enquiry.refetch()} /> {/* #150 */}
                      <div className="flex flex-col gap-2" data-testid="enquiry-owner">
                        <OwnerField
                          className="w-full md:max-w-sm"
                          value={r.owner_user_id ?? null}
                          currentName={r.owner_name}
                          readOnly={!ownerEditable}
                          disabled={changeOwner.isPending}
                          onChange={saveOwner}
                          error={ownerError && !ownerError.stale ? ownerError.text : null}
                        />
                        {ownerError?.stale && (
                          <p role="alert" className="m-0 flex flex-wrap items-center gap-2 text-[12.5px] text-block-ink">
                            {ownerError.text}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setOwnerError(null);
                                void enquiry.refetch();
                              }}
                            >
                              {t("enquiry.owner.reload")}
                            </Button>
                          </p>
                        )}
                      </div>
                      <Section title={t("fields.lines")} description={readOnly ? undefined : t("enquiry.linesHint")}>
                        <EnquiryLines r={r} />
                      </Section>
                      <Section title={t("enquiry.terms")}>
                        <FieldList>
                          <InlineField label={t("fields.incoterm")} value={r.incoterm ?? ""} display={r.incoterm ?? <NotStated />} readOnly={readOnly} field={{ type: "select", options: INCOTERM_CODES.map((c) => ({ value: c, label: c })) }} onSave={(v) => write.save({ incoterm: (v || null) as Requirement["incoterm"] })} />
                          <InlineField label={t("fields.namedPlace")} value={r.incoterm_place ?? ""} display={r.incoterm_place ?? <NotStated />} readOnly={readOnly} onSave={(v) => write.save({ incoterm_place: v || null })} />
                          <InlineField label={t("fields.currency")} value={r.currency ?? ""} display={r.currency ?? <NotStated />} readOnly={readOnly} field={{ type: "text", pattern: { regex: "^[A-Z]{3}$", message: t("enquiry.currencyFormat") } }} onSave={(v) => write.save({ currency: v.toUpperCase() || null })} />
                          <InlineField label={t("fields.requiredBy")} value={r.delivery_to ?? ""} display={r.delivery_to ? <DateText value={r.delivery_to} /> : <NotStated />} readOnly={readOnly} field={{ type: "date" }} onSave={(v) => write.save({ delivery_to: v || null })} />
                          <InlineField label={t("fields.paymentTerms")} value={r.payment_terms ?? ""} display={r.payment_terms ?? <NotStated />} readOnly={readOnly} onSave={(v) => write.save({ payment_terms: v || null })} />
                          <InlineField label={t("enquiry.documentsRequested")} value={r.documents_requested.join(", ")} display={r.documents_requested.length ? r.documents_requested.join(", ") : <NotStated />} readOnly />
                          <InlineField label={t("fields.notes")} value={r.notes ?? ""} display={r.notes ? <span className="whitespace-pre-line">{r.notes}</span> : <NotStated />} readOnly={readOnly} field={{ type: "textarea", maxLength: 2000 }} onSave={(v) => write.save({ notes: v || null })} />
                        </FieldList>
                      </Section>
                    </div>
                  ),
                },
                {
                  id: "quotations",
                  label: t("tabs.quotations"),
                  count: r.quotations.length || null,
                  content: (
                    <Section title={t("tabs.quotations")}>
                      {r.quotations.length ? (
                        <ol className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                          {[...r.quotations]
                            .sort((a, b) => b.revision - a.revision)
                            .map((q) => (
                              <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                                <Link href={SALES_ROUTES.quotation(q.id)} className="flex items-center gap-2 font-medium text-ink hover:text-action">
                                  <span className="mono text-[13px]">{t("quotation.revision", { n: q.revision })}</span>
                                </Link>
                                <span className="flex items-center gap-4">
                                  <Amount amount={q.total_amount} currency={r.currency} size="sm" />
                                  <SalesStatus status={q.status} />
                                  <DateText value={q.created_at} />
                                </span>
                              </li>
                            ))}
                        </ol>
                      ) : (
                        <EmptyState compact drawing="doc" title={t("enquiry.noQuotations")} action={actions?.quote.allowed ? <Button size="sm" onClick={draftQuotation} loading={draft.isPending}>{t("actions.draftQuotation")}</Button> : undefined}>
                          {actions?.quote.allowed ? undefined : actions?.quote.reason}
                        </EmptyState>
                      )}
                    </Section>
                  ),
                },
                {
                  id: "follow-ups",
                  label: t("tabs.followUps"),
                  count: followUps.data?.items.length || null,
                  content: (
                    <Section
                      title={t("tabs.followUps")}
                      actions={
                        access.canWrite && !r.archived_at ? (
                          <Button size="sm" icon={<IconPlus size={14} />} onClick={() => setDialog("followUp")}>
                            {t("actions.logFollowUp")}
                          </Button>
                        ) : undefined
                      }
                    >
                      <FollowUpLog items={followUps.data?.items ?? []} loading={followUps.isLoading} />
                    </Section>
                  ),
                },
                ...(r.source_message_id
                  ? [
                      {
                        id: "messages",
                        label: t("tabs.messages"),
                        content: (
                          <Section title={t("tabs.messages")}>
                            <p className="m-0 text-[13px] text-ink-3">{t("enquiry.sourceMessage", { source: tx(`source.${r.source_channel}`) })}</p>
                            <Link href={`/inbox?message=${r.source_message_id}`} className="mt-2 inline-flex text-[13px] font-medium text-action hover:underline">
                              {t("enquiry.openInInbox")}
                            </Link>
                          </Section>
                        ),
                      },
                    ]
                  : []),
                { id: "files", label: t("tabs.files"), content: <FilesPanel subject={subject} readOnly={!access.canWrite || !!r.archived_at} /> },
                { id: "history", label: t("tabs.history"), content: <HistoryList subject={subject} /> },
              ]
            : []
        }
        rail={
          r && actions
            ? {
                deadlines: next ? [{ id: "follow-up", label: next.step ?? t("enquiry.nextFollowUp"), at: next.at }] : undefined,
                ai: access.aiAnalysis.enabled ? (
                  <AnalysisPanel enquiry={r} actions={actions} onDraftQuotation={draftQuotation} drafting={draft.isPending} onAnalyse={runAnalysis} analysing={analyse.isPending} />
                ) : undefined,
                related: r.quotations.map((q) => ({ id: q.id, ref: t("quotation.revision", { n: q.revision }), label: t("chain.quotation"), href: SALES_ROUTES.quotation(q.id), type: "quotation", status: <SalesStatus status={q.status} /> })),
                comments: <CommentsPanel subject={subject} compact readOnly={!access.canWrite} />,
                extra: <NextStepsPanel subjectType="requirement" subjectId={r.id} className="px-4 py-4" />,
              }
            : undefined
        }
      />
      {write.dialog}
      {r && (
        <>
          <ReasonDialog
            open={dialog === "lost"}
            onClose={() => setDialog(null)}
            request={{ title: t("lost.title", { ref: r.ref }), description: t("lost.description"), reasons: lostReasons(tx), confirmLabel: t("actions.markLost"), tone: "danger" }}
            onConfirm={(reason) => runTransition("lost", reason)}
          />
          <ReasonDialog open={dialog === "cancel"} onClose={() => setDialog(null)} request={{ title: t("cancelEnquiry.title", { ref: r.ref }), confirmLabel: t("actions.cancelEnquiry"), tone: "danger" }} onConfirm={(reason) => runTransition("cancelled", reason)} />
          <FollowUpDialog open={dialog === "followUp"} onClose={() => setDialog(null)} subject={{ type: "requirement", id: r.id, ref: r.ref }} />
        </>
      )}
    </>
  );
}

function EnquiryLines({ r }: { r: Requirement }) {
  const t = useSalesT();
  if (!r.lines.length) return <p className="m-0 text-[13px] text-ink-4">{t("enquiry.noLines")}</p>;
  return (
    <ScrollX label={t("fields.lines")} className="-mx-4 md:-mx-5">
      <table className="table-stack w-full min-w-[560px] border-collapse text-[13px]">
        <thead>
          <tr className="text-start text-[12px] text-ink-4">
            <th className="w-10 px-4 py-2 text-start font-medium md:ps-5">#</th>
            <th className="px-2 py-2 text-start font-medium">{t("fields.description")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("fields.quantity")}</th>
            <th className="px-2 py-2 text-start font-medium">{t("fields.packing")}</th>
            <th className="px-4 py-2 text-end font-medium md:pe-5">{t("fields.targetPrice")}</th>
          </tr>
        </thead>
        <tbody>
          {r.lines.map((l) => {
            const ai = Object.keys((l.analysis ?? {}) as object).length > 0;
            return (
              <tr key={l.id} className="border-t border-line-soft">
                <td data-stack="hide" className="px-4 py-2.5 tabular-nums text-ink-4 md:ps-5">{l.line_no}</td>
                <td data-stack="title" className="px-2 py-2.5">
                  <span className="flex items-center gap-1.5">
                    {ai && <AiMark size={12} />}
                    <span>{l.description}</span>
                  </span>
                  {(l.grade || l.specs) && <span className="block text-[12px] text-ink-4">{[l.grade, l.specs].filter(Boolean).join(" · ")}</span>}
                </td>
                <td data-label={t("fields.quantity")} className="px-2 py-2.5 text-end">{l.quantity && l.unit ? <Qty value={l.quantity} unit={l.unit} /> : <span className="text-[12.5px] font-medium text-warn-ink">{t("ai.notStated")}</span>}</td>
                <td data-label={t("fields.packing")} className="px-2 py-2.5 text-ink-3">{l.packing ?? <NotStated />}</td>
                <td data-label={t("fields.targetPrice")} className="px-4 py-2.5 text-end md:pe-5">{l.target_price ? <Amount amount={l.target_price} currency={r.currency} size="sm" /> : <NotStated />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollX>
  );
}

function FollowUpLog({ items, loading }: { items: { id: string; kind: string; kind_label?: string; summary: string; occurred_at: string; outcome: string | null; next_step: string | null; next_step_at: string | null; direction: string }[]; loading: boolean }) {
  const t = useSalesT();
  const tx = useSalesTx();
  if (loading) return <p className="m-0 text-[13px] text-ink-4">{t("common.loading")}</p>;
  if (!items.length) return <p className="m-0 text-[13px] text-ink-4">{t("empty.followUps")}</p>;
  const sorted = [...items].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  return (
    <ol className="m-0 flex list-none flex-col p-0">
      {sorted.map((i) => (
        <li key={i.id} className="relative flex gap-3 border-s border-line ps-4 pb-4 last:pb-0">
          <span aria-hidden="true" className="absolute -start-[4.5px] top-1.5 size-2 rounded-full bg-ink-5" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="flex flex-wrap items-baseline gap-x-2 text-[12px] text-ink-4">
              <span className="font-medium text-ink-2">{tx(`followUp.kinds.${i.kind}`)}</span>
              <span>{tx(`followUp.directions.${i.direction}`)}</span>
              <DateText value={i.occurred_at} mode="relative" />
            </span>
            <p className="m-0 text-[13.5px] text-ink">{i.summary}</p>
            {i.outcome && <p className="m-0 text-[12.5px] text-ink-3">{t("followUp.outcomeIs", { outcome: i.outcome })}</p>}
            {i.next_step && (
              <p className="m-0 text-[12.5px] text-ink-2">
                {t("followUp.nextIs", { step: i.next_step })}
                {i.next_step_at && (
                  <>
                    {" · "}
                    <DateText value={i.next_step_at} mode="relative" />
                  </>
                )}
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
