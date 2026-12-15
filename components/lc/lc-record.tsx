"use client";

// LC-03 LC record: header with countdowns (latest shipment, presentation, expiry) and the next action by status;
// tabs Terms (LC-03a) · Required documents (LC-03b) · Scrutiny (LC-03c) · Amendments (LC-03d) ·
// Utilisation (LC-03e) · Presentations (LC-03f); dialogs LC-04, LC-05, LC-06.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Banner, Button, Callout, DateInput, TextInput, useToast } from "@/components/ui";
import { IconLink } from "@/components/ui/icons";
import { CommentsPanel, HistoryList, MoneyText, RecordPage, StatusText, type RecordAction } from "@/components/patterns";
import { firstLine, isEnded, lcCountdowns, lcUtilisedPct, useLcAmendments, useLcScrutiny, useLcUtilisation, useLetterOfCredit, useSubmitLcApplication, useTransitionLetterOfCredit, useUpdateLetterOfCredit, type LCStatus, type LetterOfCredit } from "@/lib/api/lc";
import { useShipmentInfo } from "@/lib/api/customs/lookup";
import { DayCount, PaddedDialog, errorCode, useToday } from "@/components/customs/shared";
import { formatDate, formatDecimal } from "@/lib/format";
import { LC_TONE } from "./labels";
import { TermsTab, useLcWrite } from "./terms-tab";
import { DocumentsTab } from "./documents-tab";
import { RequestAmendmentDialog, ScrutinyTab } from "./scrutiny-tab";
import { AmendmentsTab, RecordAmendmentDialog } from "./amendments-tab";
import { LinkLcDialog, UtilisationTab } from "./utilisation-tab";
import { PresentationsTab } from "./presentations-tab";

type Refusal = "illegal_transition" | "reason_required" | "has_drawings" | "open_drawings" | "not_expired";
const REFUSALS = new Set<string>(["illegal_transition", "reason_required", "has_drawings", "open_drawings", "not_expired"]);

export function LcRecord({ id }: { id: string }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const today = useToday();
  const router = useRouter();
  const canTrade = usePermission("trade:write");
  const canFinance = usePermission("finance:write");
  const q = useLetterOfCredit(id);
  const lc = q.data;
  // An import LC (we are the applicant) is a finance matter; an export LC we receive is trade work.
  const applicant = lc?.role === "applicant";
  const canWrite = applicant ? canFinance : canTrade;
  const scrutiny = useLcScrutiny(lc && !applicant ? id : null);
  const amendments = useLcAmendments(lc && !applicant ? id : null);
  const util = useLcUtilisation(lc && !applicant ? id : null);
  const utilisedPct = util.data?.utilised_pct ?? (lc ? lcUtilisedPct(lc) : null);
  const submit = useSubmitLcApplication(id);
  const [approvalId, setApprovalId] = useState<string | null>(null);
  const firstShipment = useShipmentInfo((lc?.links ?? []).find((l) => l.subject_type === "shipment")?.subject_id);
  const move = useTransitionLetterOfCredit(id);
  const write = useLcWrite(lc);
  const [dialog, setDialog] = useState<"request" | "amend" | "link" | "issued" | null>(null);
  useBreadcrumb(lc ? (lc.lc_number ?? lc.purchase_order_ref ?? t("shared.notStated")) : null);

  const ended = lc ? isEnded(lc.status) : false;
  const ro = !canWrite;

  const go = async (to: LCStatus, reason?: string) => {
    if (!lc) return;
    try {
      await move.mutateAsync({ body: { to, reason: reason ?? null }, version: lc.version });
      toast(t("transitions.done", { status: t(`status.${to}`) }), { tone: "ok" });
    } catch (err) {
      const code = errorCode(err);
      if (err instanceof ApiError && err.kind === "has_dependents") throw err;
      toast(code && REFUSALS.has(code) ? t(`transitions.refusals.${code as Refusal}`) : errorText(err), { tone: "block" });
      throw err;
    }
  };

  const submitApplication = async () => {
    if (!lc) return;
    try {
      const r = await submit.mutateAsync(lc.version);
      setApprovalId(r.approval_id);
      toast(t("application.sentForApproval"), { tone: "ok", description: t("application.sentForApprovalBody"), action: { label: t("application.openApproval"), onClick: () => router.push(`/approvals?id=${r.approval_id}`) } });
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    }
  };

  const savedAmend = (scrutiny.data?.items ?? []).filter((i) => i.decision === "amend" && !i.stale).length;
  const pendingAmendments = (amendments.data ?? []).filter((a) => a.status === "pending").length;
  const primary = ((): RecordAction | null => {
    if (!lc || ro || ended) return null;
    // An import LC has its own next actions (never the export ones: a bill, an amendment); a move back to issued sits with the other moves.
    if (applicant) {
      switch (lc.status) {
        case "application_draft":
          return { label: t("application.submit"), onClick: () => void submitApplication(), disabledReason: submit.isPending ? t("application.submitting") : approvalId ? t("application.sentForApproval") : null };
        case "applied":
          return { label: t("application.recordIssued"), onClick: () => setDialog("issued") };
        case "issued":
          return { label: t("received.record"), href: `/letters-of-credit/${lc.id}?tab=presentations` };
        default:
          return null;
      }
    }
    switch (lc.status) {
      case "draft_received":
      case "received":
        return { label: t("transitions.to.under_review"), onClick: () => void go("under_review").catch(() => undefined) };
      case "under_review":
        if (savedAmend > 0) return { label: t("scrutiny.requestAmendment", { count: savedAmend }), onClick: () => setDialog("request") };
        return { label: t("transitions.to.accepted"), onClick: () => void go("accepted").catch(() => undefined), disabledReason: scrutiny.data && !scrutiny.data.complete ? t("record.reviewFirst") : null };
      case "amendment_requested":
        return pendingAmendments ? { label: t("record.decideAmendment"), href: `/letters-of-credit/${lc.id}?tab=amendments` } : { label: t("amendments.record"), onClick: () => setDialog("amend") };
      case "accepted":
      case "utilized":
        return { label: t("presentations.new"), href: `/bank-submissions?new=1&lc=${lc.id}` };
      default:
        return null;
    }
  })();

  const primaryTarget = lc?.status === "received" || lc?.status === "draft_received" ? "under_review" : lc?.status === "under_review" && savedAmend === 0 ? "accepted" : null;
  const allMoves = (lc?.transitions ?? []).filter((s): s is Exclude<LCStatus, "draft_received" | "cancelled"> => s !== "cancelled" && s !== "draft_received" && s !== primaryTarget && !(lc?.status === "application_draft" && s === "applied") && !(lc?.status === "applied" && s === "issued"));
  // Forward moves are buttons; going back into review (rare) sits in the more menu.
  const backwards = lc && (lc.status === "accepted" || lc.status === "utilized") ? new Set<LCStatus>(["received", "under_review", "amendment_requested"]) : new Set<LCStatus>();
  const moves = allMoves.filter((s) => !backwards.has(s));
  const backMoves = allMoves.filter((s) => backwards.has(s));
  const countdowns = lc ? lcCountdowns(lc, today, firstShipment.data?.shippedOn ?? null) : [];

  return (
    <>
      <RecordPage
        screen="LC-03"
        noun={t("record.noun")}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        back={{ label: t("register.title"), href: "/letters-of-credit" }}
        header={
          lc
            ? {
                ref: lc.lc_number ?? lc.purchase_order_ref ?? t("shared.notStated"),
                title: (applicant ? (lc.beneficiary_party_name ?? firstLine(lc.beneficiary)) : firstLine(lc.applicant)) ?? lc.lc_number ?? t("shared.notStated"),
                party: bankName(lc.issuing_bank) ? { name: bankName(lc.issuing_bank)!, role: t("register.columns.issuingBank") } : null,
                status: <StatusText tone={LC_TONE[lc.status]}>{t(`status.${lc.status}`)}</StatusText>,
                facts: [
                  { label: t("register.columns.amount"), value: <MoneyText value={{ amount: lc.amount, currency: lc.currency }} /> },
                  { label: t("register.columns.balance"), value: <MoneyText value={util.data ? { amount: util.data.balance, currency: lc.currency } : lc.balance ? { amount: lc.balance, currency: lc.currency } : null} /> },
                  { label: t("register.columns.utilised"), value: utilisedPct == null ? t("shared.notStated") : <span className="mono">{formatDecimal(utilisedPct, 2)}%</span> },
                  ...countdowns.map((c) => ({
                    label: t(`countdown.${c.key}`),
                    value: (
                      <span className="flex flex-col leading-tight">
                        <span>{formatDate(c.on)}</span>
                        <DayCount days={c.days} tone={c.tone} />
                      </span>
                    ),
                  })),
                ],
                primary,
                secondary: [
                  ...moves.map<RecordAction>((to) => ({ label: t(`transitions.to.${to}`), hidden: ro, onClick: () => void go(to).catch(() => undefined) })),
                  { label: t("links.add"), icon: <IconLink size={14} />, hidden: ro || ended || applicant, onClick: () => setDialog("link") },
                ],
                more: ro ? [] : backMoves.map((to) => ({ id: `move-${to}`, label: t(`transitions.to.${to}`), onSelect: () => void go(to).catch(() => undefined) })),
              }
            : { ref: "", title: "" }
        }
        archive={
          lc && !ro
            ? {
                // Stays mounted while the optimistic move flips the status, so a refusal can list the bills.
                hidden: ended,
                mode: "cancel",
                noun: t("record.noun"),
                reasonRequired: true,
                reasons: [t("record.cancelReasons.buyerCancelled"), t("record.cancelReasons.replaced"), t("record.cancelReasons.notUsed")],
                onConfirm: (reason) => go("cancelled", reason),
                dependentHref: (_d, ref) => `/bank-submissions?q=${encodeURIComponent(ref)}`,
              }
            : undefined
        }
        banners={
          <>
            {lc && ended ? <Banner tone="info">{t("record.ended", { status: t(`status.${lc.status}`), reason: lc.status_reason ?? "" })}</Banner> : lc && ro ? <Banner tone="info">{t("record.readOnly")}</Banner> : undefined}
            {lc && applicant && approvalId && (
              <Banner tone="info">
                {t("application.sentForApproval")}{" "}
                <Link href={`/approvals?id=${approvalId}`} className="text-action hover:underline">
                  {t("application.openApproval")}
                </Link>
              </Banner>
            )}
          </>
        }
        tabs={
          lc
            ? [
                { id: "terms", label: t("tabs.terms"), content: <TermsTab lc={lc} readOnly={ro} write={write} /> },
                ...(applicant
                  ? []
                  : [{ id: "documents", label: t("tabs.documents"), count: lc.documents?.length ?? 0, content: <DocumentsTab lc={lc} /> }]),
                ...(applicant ? [] : [{ id: "scrutiny", label: t("tabs.scrutiny"), count: scrutiny.data?.summary.pending || null, content: <ScrutinyTab lc={lc} readOnly={ro} onRequestAmendment={() => setDialog("request")} /> },
                  { id: "amendments", label: t("tabs.amendments"), count: amendments.data?.length ?? lc.amendment_count, content: <AmendmentsTab lc={lc} readOnly={ro} onRecord={() => setDialog("amend")} /> },
                  { id: "utilisation", label: t("tabs.utilisation"), content: <UtilisationTab today={today} lc={lc} readOnly={ro} onLink={() => setDialog("link")} /> },
                ]),
                { id: "presentations", label: t("tabs.presentations"), count: applicant ? null : (util.data?.drawings.length ?? null), content: <PresentationsTab lc={lc} readOnly={ro} /> },
                { id: "history", label: t("tabs.history"), content: <HistoryList subject={{ type: "letter_of_credit", id }} /> },
              ]
            : []
        }
        rail={
          lc
            ? {
                deadlines: countdowns.map((c) => ({ id: c.key, label: t(`countdown.${c.key}`), at: c.on, done: false, place: c.key === "expiry" ? (lc.expiry_place ?? undefined) : undefined })),
                related: (lc.links ?? []).map((l) => ({ id: l.id ?? l.subject_id, ref: l.ref ?? "", label: l.subject_type === "shipment" ? t("links.shipment") : t("links.salesOrder"), type: l.subject_type, href: l.subject_type === "shipment" ? `/shipments/${l.ref}` : `/sales/orders/${l.subject_id}` })),
                comments: <CommentsPanel subject={{ type: "letter_of_credit", id }} compact readOnly={ro} />,
              }
            : undefined
        }
      />
      {write.dialog}
      {lc && (
        <>
          <RequestAmendmentDialog open={dialog === "request"} onClose={() => setDialog(null)} lc={lc} onMarkRequested={() => go("amendment_requested")} />
          <RecordAmendmentDialog open={dialog === "amend"} onClose={() => setDialog(null)} lc={lc} />
          <LinkLcDialog open={dialog === "link"} onClose={() => setDialog(null)} lc={lc} />
          <RecordIssuedDialog open={dialog === "issued"} onClose={() => setDialog(null)} lc={lc} />
        </>
      )}
    </>
  );
}


/** The bank's name from a SWIFT party field: the first line that isn't a BIC ("GPBKAEADXXX"). */
function bankName(text: string | null | undefined): string | null {
  const lines = (text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(l)) ?? lines[0] ?? null;
}

/** "Record issued": the bank's LC number and issue date, then the move to Issued. */
function RecordIssuedDialog({ open, onClose, lc }: { open: boolean; onClose: () => void; lc: LetterOfCredit }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const update = useUpdateLetterOfCredit(lc.id);
  const move = useTransitionLetterOfCredit(lc.id);
  const [number, setNumber] = useState(lc.lc_number ?? "");
  const [date, setDate] = useState<string | null>(lc.issue_date ?? null);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = update.isPending || move.isPending;
  const save = async () => {
    setTried(true);
    setError(null);
    if (!number.trim() || !date) return;
    try {
      const saved = await update.mutateAsync({ body: { lc_number: number.trim(), issue_date: date }, version: lc.version });
      await move.mutateAsync({ body: { to: "issued" }, version: saved.version });
      toast(t("transitions.done", { status: t("status.issued") }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorCode(err) === "issue_details_required" ? t("application.issueDetailsRequired") : errorText(err));
    }
  };
  return (
    <PaddedDialog
      open={open}
      onClose={onClose}
      title={t("application.recordIssued")}
      description={t("application.recordIssuedBody")}
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            {t("application.recordIssuedSave")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 md:grid-cols-2">
          <TextInput label={t("terms.fields.lc_number")} value={number} onChange={setNumber} required maxLength={35} autoComplete="off" error={tried && !number.trim() ? t("application.required") : undefined} />
          <DateInput label={t("terms.fields.issue_date")} value={date} onChange={setDate} required error={tried && !date ? t("application.required") : undefined} />
        </div>
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}
