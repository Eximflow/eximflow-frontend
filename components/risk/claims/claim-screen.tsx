"use client";

// CLM-02 Claim record
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Banner, RecordPage, SectionDrawer, useRecordWrite, type FieldSpec, type RecordAction, type RecordTab, StatusText } from "@/components/patterns";
import { Callout, Pill, RefChip, useToast } from "@/components/ui";
import { IconEdit } from "@/components/ui/icons";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { useT, type T } from "@/lib/i18n";
import { formatMoney } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { useMe } from "@/lib/api/me";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { versionOf } from "@/lib/api/core/etag";
import {
  claimsApi,
  claimsKeys,
  useAddEvidence,
  useAddRecovery,
  useArchiveClaim,
  useClaim,
  useDecideSettlement,
  useRemoveEvidence,
  useSettleClaim,
  useTransitionClaim,
  useUpdateClaim,
  type ClaimDetail,
  type ClaimStatus,
  type ClaimUpdate,
  type RootCause,
} from "@/lib/api/claims";
import { archiveRefusal, canEdit, claimDeadlines, isOpen, nextStatuses, statusTone, transitionIssues, type TransitionIssue } from "@/lib/api/claims/logic";
import { registerRiskDraftFixtures } from "@/lib/api/claims/drafts";
import { usePolicy } from "@/lib/api/risk";
import { ReasonDialog, useRiskCan } from "../kit";
import { AgreeDialog, RecoveryDialog, SettleDialog } from "./claim-dialogs";
import { AmountsCard, DeadlinesCard, DetailsPanel, EvidencePanel, HistoryPanel, RecoveriesPanel, RootCausePanel, SettlementPanel, StatusRail, SurveyPanel } from "./claim-sections";

registerRiskDraftFixtures();

const ACTION_KEY: Partial<Record<ClaimStatus, "lodge" | "survey" | "negotiate" | "agree" | "reject" | "withdraw">> = {
  lodged: "lodge",
  surveying: "survey",
  negotiating: "negotiate",
  agreed: "agree",
  rejected: "reject",
  withdrawn: "withdraw",
};

const ROOT_CAUSES: RootCause[] = ["packing", "production", "raw_material", "handling_in_transit", "carrier", "documentation", "buyer_side", "weather", "insolvency", "protracted_default", "unknown"];

export function ClaimScreen({ id }: { id: string }) {
  const t = useT("risk");
  const toast = useToast();
  const router = useRouter();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const me = useMe();
  const q = useClaim(id);
  const c = q.data;
  const canWrite = usePermission("trade:write");
  const canSettle = useRiskCan("claims:settle");
  const transition = useTransitionClaim(id);
  const update = useUpdateClaim(id);
  const settle = useSettleClaim(id);
  const decideSettlement = useDecideSettlement(id);
  const addRecovery = useAddRecovery(id);
  const addEvidence = useAddEvidence(id);
  const removeEvidence = useRemoveEvidence(id);
  const archive = useArchiveClaim();
  const policy = usePolicy(c?.policy_id);
  const [reasonFor, setReasonFor] = useState<ClaimStatus | null>(null);
  const [agreeing, setAgreeing] = useState(false);
  const [settling, setSettling] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [rejectingPayout, setRejectingPayout] = useState(false);
  const [editing, setEditing] = useState<"details" | "survey" | "root" | null>(null);

  useBreadcrumb(c ? `${c.ref} · ${c.counterparty.name}` : null);

  const write = useRecordWrite<ClaimDetail>({
    record: c,
    noun: t("claims.nounOne"),
    fields: [
      { key: "title", label: t("claims.col.title") },
      { key: "description", label: t("claims.col.description") },
      { key: "incident_date", label: t("claims.col.incident") },
      { key: "survey", label: t("claims.tabs.survey"), format: (v) => (v as ClaimDetail["survey"])?.surveyor ?? "" },
      { key: "root_cause", label: t("claims.tabs.rootCause") },
      { key: "corrective_action", label: t("claims.rootCause.corrective") },
    ],
    save: (patch, ifMatch) => update.mutateAsync({ patch: patch as ClaimUpdate, version: versionOf(ifMatch) ?? c?.version ?? 0 }),
    reload: () => claimsApi.get(id),
    onSaved: (r) => qc.setQueryData(claimsKeys.detail(id), r),
  });

  const editable = !!c && canWrite && canEdit(c);
  const deadlines = useMemo(() => (c ? claimDeadlines(c, { notice_days: policy.data?.marine?.notice_days, notification_days: policy.data?.credit?.notification_days, waiting_days: policy.data?.credit?.waiting_days }) : []), [c, policy.data]);
  const timeBarred = !!c && c.status === "draft" && deadlines.some((d) => d.hard && d.days_left < 0);

  /** Issues for a move, ignoring the reason (asked in a dialog) and, for Agree, the amount (asked in a dialog). */
  const issuesFor = (to: ClaimStatus): TransitionIssue[] => {
    if (!c) return [];
    const probe = to === "agreed" ? { ...c, agreed: c.agreed ?? c.assessed ?? c.claimed } : c;
    return transitionIssues(probe, { to: to as Exclude<ClaimStatus, "draft" | "settled">, reason: "x".repeat(20) });
  };
  const issueText = (i: TransitionIssue) => t(`claims.issues.transition.${i.code}`);

  const runTransition = async (to: ClaimStatus, reason?: string, version?: number) => {
    if (!c) return;
    try {
      await transition.mutateAsync({ body: { to: to as Exclude<ClaimStatus, "draft" | "settled">, reason: reason ?? null }, version: version ?? c.version });
      toast(t("claims.moved", { status: t(`claims.status.${to}`) }), { tone: "ok" });
    } catch (err) {
      if (isConflictError(err)) {
        toast(t("claims.conflict"), { tone: "warn" });
        void q.refetch();
        return;
      }
      if (reason !== undefined) throw err;
      toast(isApiError(err) && err.code ? t(`claims.issues.transition.${err.code as "not_allowed"}`) : errorText(err), { tone: "block" });
    }
  };

  const onMove = (to: ClaimStatus) => {
    if (to === "agreed") return setAgreeing(true);
    if (to === "rejected" || to === "withdrawn" || (to === "negotiating" && c?.status === "rejected")) return setReasonFor(to);
    void runTransition(to);
  };

  const moves = c && !c.archived_at && canWrite ? nextStatuses(c) : [];
  const forward = moves.filter((s) => s !== "rejected" && s !== "withdrawn");
  const actionLabel = (to: ClaimStatus) => (c?.status === "rejected" && to === "negotiating" ? t("claims.actions.dispute") : c?.status === "agreed" && to === "negotiating" ? t("claims.actions.reopen") : c?.status === "negotiating" && to === "surveying" ? t("claims.actions.backToSurvey") : t(`claims.actions.${ACTION_KEY[to] ?? "negotiate"}`));
  const actionFor = (to: ClaimStatus): RecordAction => {
    const issues = issuesFor(to);
    return { label: actionLabel(to), onClick: () => onMove(to), disabledReason: issues.length ? issueText(issues[0]) : null, tone: to === "rejected" || to === "withdrawn" ? "danger" : undefined, shortcut: to === "lodged" ? "L" : undefined };
  };

  let primary: RecordAction | null = null;
  const secondary: RecordAction[] = [];
  if (c && !c.archived_at) {
    if (c.status === "agreed" && !c.settlement) {
      primary = { label: t("claims.actions.settle"), onClick: () => setSettling(true), hidden: !canSettle };
    } else if (c.status === "settled" || (c.direction === "filed" && (c.status === "agreed" || c.status === "negotiating"))) {
      if (canSettle && (c.status === "settled" || c.direction === "filed")) secondary.push({ label: t("claims.actions.addRecovery"), onClick: () => setRecovering(true) });
    }
    const first = forward[0];
    if (!primary && first && !c.settlement_pending) primary = actionFor(first);
    for (const s of forward.slice(primary && first && primary.label === actionLabel(first) ? 1 : 0)) if (!c.settlement_pending) secondary.push(actionFor(s));
    for (const s of moves.filter((x) => x === "rejected" || x === "withdrawn")) secondary.push(actionFor(s));
  }
  if (c?.settlement_pending && canSettle) primary = { label: t("claims.actions.reviewPayout"), href: `/claims/${id}?tab=settlement` };
  if (timeBarred && primary?.label === t("claims.actions.lodge")) primary = null;

  useShortcut(editable ? { id: "claim-edit", keys: "e", group: "records", label: t("claims.shortcuts.edit"), run: () => setEditing("details") } : null);
  useShortcut(
    c?.status === "draft" && primary && !primary.disabledReason && canWrite
      ? { id: "claim-lodge", keys: "l", group: "records", label: t("claims.actions.lodge"), run: () => onMove("lodged") }
      : null,
  );

  const pendingIssues = c && c.status === "draft" ? issuesFor("lodged") : [];
  const approver = me.data?.full_name ?? "";

  const detailsFields: FieldSpec[] = [
    { name: "title", label: t("claims.col.title"), type: "text", required: true, span: 2, maxLength: 140 },
    { name: "description", label: t("claims.col.description"), type: "textarea", span: 2 },
    { name: "claimed", label: t("claims.fields.claimed"), type: "money", required: true, currencyField: "claimed_currency" },
    { name: "fx_rate", label: t("claims.details.fxRate"), type: "decimal", scale: 6, help: t("claims.details.fxHelp") },
    { name: "incident_date", label: t("claims.col.incident"), type: "date" },
    { name: "discovered_on", label: t("claims.col.discovered"), type: "date" },
    { name: "notified_on", label: c?.direction === "received" ? t("claims.col.notifiedUs") : t("claims.col.notified"), type: "date" },
    { name: "due_date", label: t("claims.col.dueDate"), type: "date", hidden: () => c?.kind !== "credit_insurance" },
    { name: "qty_value", label: t("claims.details.qtyAffected"), type: "decimal", scale: 3 },
    { name: "qty_unit", label: t("claims.details.qtyUnit"), type: "text", maxLength: 8 },
  ];
  const surveyFields: FieldSpec[] = [
    { name: "surveyor", label: t("claims.survey.surveyor"), type: "text", required: true, span: 2 },
    { name: "appointed_on", label: t("claims.survey.appointed"), type: "date" },
    { name: "inspected_on", label: t("claims.survey.inspected"), type: "date" },
    { name: "location", label: t("claims.survey.location"), type: "text", span: 2 },
    { name: "report_evidence_id", label: t("claims.survey.report"), type: "select", span: 2, options: (c?.evidence ?? []).map((e) => ({ value: e.id, label: e.file_name })) },
    { name: "assessed", label: t("claims.fields.assessed"), type: "money", currencyField: "assessed_currency", span: 2 },
    { name: "findings", label: t("claims.survey.findings"), type: "textarea", span: 2 },
  ];
  const rootFields: FieldSpec[] = [
    { name: "root_cause", label: t("claims.tabs.rootCause"), type: "select", required: true, options: ROOT_CAUSES.map((r) => ({ value: r, label: t(`claims.rootCause.${r}`) })), span: 2 },
    { name: "corrective_action", label: t("claims.rootCause.corrective"), type: "textarea", span: 2, help: t("claims.rootCause.correctiveHelp") },
  ];

  const tabs: RecordTab[] = c
    ? [
        {
          id: "overview",
          label: t("claims.tabs.overview"),
          content: (
            <div className="flex flex-col gap-4">
              <StatusRail claim={c} />
              {pendingIssues.length > 0 && canWrite && !c.archived_at && (
                <Callout tone="info" title={t("claims.toLodge")}>
                  <ul className="m-0 flex list-disc flex-col gap-0.5 ps-5">
                    {pendingIssues.map((i) => (
                      <li key={i.code}>{issueText(i)}</li>
                    ))}
                  </ul>
                </Callout>
              )}
              <div className="grid items-start gap-4 wide:grid-cols-2">
                <AmountsCard claim={c} policy={policy.data ?? null} />
                <DeadlinesCard deadlines={deadlines} />
              </div>
              <DetailsPanel claim={c} onEdit={editable ? () => setEditing("details") : undefined} />
            </div>
          ),
        },
        { id: "evidence", label: t("claims.tabs.evidence"), count: c.evidence.length, content: <EvidencePanel claim={c} readOnly={!editable} onAdd={(input) => addEvidence.mutateAsync(input)} onRemove={(eid) => removeEvidence.mutateAsync(eid)} /> },
        { id: "survey", label: t("claims.tabs.survey"), content: <SurveyPanel claim={c} onEdit={editable ? () => setEditing("survey") : undefined} /> },
        { id: "root-cause", label: t("claims.tabs.rootCause"), content: <RootCausePanel claim={c} onEdit={editable ? () => setEditing("root") : undefined} /> },
        {
          id: "settlement",
          label: t("claims.tabs.settlement"),
          content: (
            <SettlementPanel
              claim={c}
              canSettle={canSettle && !c.archived_at}
              approver={approver}
              onSettle={() => setSettling(true)}
              onApprove={async () => {
                try {
                  await decideSettlement.mutateAsync({ body: { decision: "approve" }, version: c.version });
                  toast(t("claims.settlementApproved"), { tone: "ok" });
                } catch (err) {
                  toast(isApiError(err) && err.code ? t(`claims.issues.approval.${err.code as "same_person"}`) : errorText(err), { tone: "block" });
                }
              }}
              onReject={() => setRejectingPayout(true)}
            />
          ),
        },
        { id: "recoveries", label: t("claims.tabs.recoveries"), count: c.recoveries.length || null, content: <RecoveriesPanel claim={c} onAdd={canSettle && !c.archived_at ? () => setRecovering(true) : undefined} /> },
        { id: "history", label: t("claims.tabs.history"), count: c.events.length, content: <HistoryPanel claim={c} /> },
      ]
    : [];

  const refusal = c ? archiveRefusal(c) : null;

  return (
    <>
      <RecordPage
        screen="CLM-02"
        noun={t("claims.nounOne")}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        back={{ label: t("claims.title"), href: "/claims" }}
        header={{
          ref: c?.ref ?? "",
          title: c?.title ?? "",
          party: c ? { name: c.counterparty.name, country: c.counterparty.country, role: t(`claims.counterpartyRole.${c.counterparty.role}`), href: c.counterparty.party_id ? `/parties/${c.counterparty.party_id}` : undefined } : null,
          status: c ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <StatusText tone={statusTone(c.status)}>{t(`claims.status.${c.status}`)}</StatusText>
              <Pill tone={c.direction === "received" ? "warn" : "neutral"}>{t(`claims.direction.${c.direction}`)}</Pill>
              <Pill>{t(`claims.kind.${c.kind}`)}</Pill>
            </span>
          ) : undefined,
          facts: c
            ? [
                { label: t("claims.fields.claimed"), value: <span className="tabular">{fmt(c.claimed)}</span> },
                ...(c.shipment_ref ? [{ label: t("claims.col.shipment"), value: <RefChip value={c.shipment_ref} href={c.shipment_id ? `/shipments/${c.shipment_ref}` : undefined} size="sm" /> }] : []),
                ...(c.invoice_ref ? [{ label: t("claims.col.invoice"), value: <span className="mono text-[13px]">{c.invoice_ref}</span> }] : []),
                ...(c.policy_no ? [{ label: t("claims.col.policy"), value: <RefChip value={c.policy_no} href="/settings/insurance" size="sm" /> }] : []),
                { label: t("claims.col.owner"), value: c.owner_name ?? "—" },
              ]
            : [],
          primary,
          secondary,
          more: editable ? [{ id: "edit", label: t("claims.actions.edit"), icon: <IconEdit size={14} />, hint: "E", onSelect: () => setEditing("details") }] : [],
        }}
        archive={
          c && canWrite
            ? {
                noun: t("claims.nounOne"),
                hidden: !!refusal,
                onConfirm: () => archive.mutateAsync({ id: c.id, version: c.version }),
                onDone: () => router.push("/claims"),
              }
            : undefined
        }
        archived={c?.archived_at ? { at: c.archived_at } : null}
        banners={
          c ? (
            <>
              {c.settlement_pending && <Banner tone="warn">{t("claims.approval.pendingBanner", { amount: c.settlement ? fmt(c.settlement.amount) : "", name: c.settlement?.proposed_by_name ?? "" })}</Banner>}
              {timeBarred && <Banner tone="block">{t("claims.timeBarredBanner")}</Banner>}
              {!isOpen(c) && !c.archived_at && <Banner tone="neutral">{outcome(c, t)}</Banner>}
            </>
          ) : undefined
        }
        tabs={tabs}
        rail={
          c
            ? {
                deadlines: deadlines.map((d) => ({ id: d.code, label: t(`claims.deadline.${d.code}`), at: d.due })),
                related: [
                  ...(c.shipment_ref ? [{ id: "shipment", ref: c.shipment_ref, label: t("claims.col.shipment"), type: "shipment", href: c.shipment_id ? `/shipments/${c.shipment_ref}` : undefined }] : []),
                  ...(c.sales_order_ref ? [{ id: "so", ref: c.sales_order_ref, label: t("claims.col.salesOrder"), type: "sales_order", href: `/sales/orders?q=${encodeURIComponent(c.sales_order_ref)}` }] : []),
                  ...(c.invoice_ref ? [{ id: "inv", ref: c.invoice_ref, label: t("claims.col.invoice"), type: "invoice", href: `/payments/invoices?q=${encodeURIComponent(c.invoice_ref)}` }] : []),
                  ...(c.settlement?.credit_note_ref ? [{ id: "cn", ref: c.settlement.credit_note_ref, label: t("claims.method.credit_note"), type: "credit_note", href: `/payments/invoices?q=${encodeURIComponent(c.settlement.credit_note_ref)}` }] : []),
                ],
              }
            : undefined
        }
      />
      {write.dialog}
      {c && (
        <>
          <ReasonDialog
            open={!!reasonFor}
            onClose={() => setReasonFor(null)}
            title={reasonFor ? actionLabel(reasonFor) : ""}
            description={reasonFor === "withdrawn" ? t("claims.reason.withdrawHelp") : reasonFor === "rejected" ? t("claims.reason.rejectHelp") : t("claims.reason.disputeHelp")}
            label={t("claims.reason.label")}
            tone={reasonFor === "rejected" || reasonFor === "withdrawn" ? "danger" : "default"}
            confirmLabel={reasonFor ? actionLabel(reasonFor) : ""}
            onConfirm={(reason) => runTransition(reasonFor as ClaimStatus, reason)}
          />
          <AgreeDialog
            open={agreeing}
            onClose={() => setAgreeing(false)}
            claim={c}
            onConfirm={async (agreed) => {
              const saved = c.agreed?.amount === agreed.amount ? c : await update.mutateAsync({ patch: { agreed }, version: c.version });
              await transition.mutateAsync({ body: { to: "agreed" }, version: saved.version });
              toast(t("claims.moved", { status: t("claims.status.agreed") }), { tone: "ok" });
            }}
          />
          <SettleDialog
            open={settling}
            onClose={() => setSettling(false)}
            claim={c}
            onConfirm={async (input) => {
              const r = await settle.mutateAsync({ body: input, version: c.version });
              toast(r.settlement_pending ? t("claims.settlementProposed") : t("claims.moved", { status: t("claims.status.settled") }), { tone: r.settlement_pending ? "info" : "ok" });
            }}
          />
          <RecoveryDialog
            open={recovering}
            onClose={() => setRecovering(false)}
            claim={c}
            onConfirm={async (input) => {
              await addRecovery.mutateAsync(input);
              toast(t("claims.recoveryAdded"), { tone: "ok" });
            }}
          />
          <ReasonDialog
            open={rejectingPayout}
            onClose={() => setRejectingPayout(false)}
            title={t("claims.actions.rejectPayout")}
            description={t("claims.reason.rejectPayoutHelp")}
            label={t("claims.reason.label")}
            tone="danger"
            confirmLabel={t("claims.actions.rejectPayout")}
            onConfirm={async (reason) => {
              await decideSettlement.mutateAsync({ body: { decision: "reject", reason }, version: c.version });
              toast(t("claims.settlementRejected"), { tone: "warn" });
            }}
          />
          <SectionDrawer
            open={editing === "details"}
            onClose={() => setEditing(null)}
            title={t("claims.details.edit")}
            fields={detailsFields}
            initial={{
              title: c.title,
              description: c.description ?? "",
              claimed: c.claimed.amount,
              claimed_currency: c.claimed.currency,
              fx_rate: c.fx_rate ?? "",
              incident_date: c.incident_date ?? "",
              discovered_on: c.discovered_on ?? "",
              notified_on: c.notified_on ?? "",
              due_date: c.due_date ?? "",
              qty_value: c.quantity_affected?.value ?? "",
              qty_unit: c.quantity_affected?.unit ?? "",
            }}
            onSave={(v) =>
              write.save({
                title: String(v.title ?? "").trim(),
                description: String(v.description ?? "").trim() || null,
                claimed: { amount: String(v.claimed ?? ""), currency: String(v.claimed_currency ?? c.claimed.currency) },
                fx_rate: v.fx_rate ? String(v.fx_rate) : null,
                incident_date: (v.incident_date as string) || null,
                discovered_on: (v.discovered_on as string) || null,
                notified_on: (v.notified_on as string) || null,
                due_date: c.kind === "credit_insurance" ? (v.due_date as string) || null : c.due_date,
                quantity_affected: v.qty_value ? { value: String(v.qty_value), unit: String(v.qty_unit || "KGM") } : null,
              } as Partial<ClaimDetail>)
            }
          />
          <SectionDrawer
            open={editing === "survey"}
            onClose={() => setEditing(null)}
            title={t("claims.survey.edit")}
            fields={surveyFields}
            initial={{
              surveyor: c.survey?.surveyor ?? "",
              appointed_on: c.survey?.appointed_on ?? "",
              inspected_on: c.survey?.inspected_on ?? "",
              location: c.survey?.location ?? "",
              report_evidence_id: c.survey?.report_evidence_id ?? "",
              assessed: (c.survey?.assessed_loss ?? c.assessed)?.amount ?? "",
              assessed_currency: c.claimed.currency,
              findings: c.survey?.findings ?? "",
            }}
            onSave={(v) => {
              const assessed = v.assessed ? { amount: String(v.assessed), currency: c.claimed.currency } : null;
              return write.save({
                survey: {
                  surveyor: String(v.surveyor ?? "").trim(),
                  appointed_on: (v.appointed_on as string) || null,
                  inspected_on: (v.inspected_on as string) || null,
                  location: String(v.location ?? "").trim() || null,
                  report_evidence_id: (v.report_evidence_id as string) || null,
                  assessed_loss: assessed,
                  findings: String(v.findings ?? "").trim() || null,
                },
                assessed,
              } as Partial<ClaimDetail>);
            }}
          />
          <SectionDrawer
            open={editing === "root"}
            onClose={() => setEditing(null)}
            title={t("claims.rootCause.edit")}
            fields={rootFields}
            initial={{ root_cause: c.root_cause ?? "", corrective_action: c.corrective_action ?? "" }}
            onSave={(v) => write.save({ root_cause: (v.root_cause as RootCause) || null, corrective_action: String(v.corrective_action ?? "").trim() || null } as Partial<ClaimDetail>)}
          />
        </>
      )}
    </>
  );
}

function fmt(m: { amount: string; currency: string }) {
  return formatMoney(m);
}

function outcome(c: ClaimDetail, t: T<"risk">): string {
  if (c.status === "settled") return t("claims.outcome.settled", { amount: c.settled ? formatMoney(c.settled) : "", method: c.settlement ? t(`claims.method.${c.settlement.method}`) : "" });
  if (c.status === "rejected") return t("claims.outcome.rejected", { reason: c.rejection_reason ?? "" });
  return t("claims.outcome.withdrawn", { reason: c.withdrawal_reason ?? "" });
}
