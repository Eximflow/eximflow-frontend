"use client";

// LC-03f (import LC): the supplier's presentations our bank notified us of. Record one, decide it (accept, or
// refuse with a reason), then make accepted documents payable on a due date. Accepting discrepant documents
// commits payment, so it is never automatic: it goes to Approvals and the LC page links there.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, DateInput, MoneyInput, Textarea, TextInput, useToast } from "@/components/ui";
import { IconPlus } from "@/components/ui/icons";
import { DateText, MoneyText, StatusText } from "@/components/patterns";
import { Panel, PaddedDialog, ReasonDialog, errorCode } from "@/components/customs/shared";
import {
  isPresentationUnderReview,
  presentationMoves,
  useDecidePresentationReceived,
  useMakePresentationPayable,
  usePresentationsReceived,
  useRecordPresentationReceived,
  type LetterOfCredit,
  type PresentationDiscrepancy,
  type PresentationReceived,
  type PresentedDocument,
} from "@/lib/api/lc";
import { PRESENTATION_TONE } from "./labels";

/** "CI 3, BL 3" → [{type: "CI", count: 3}, …]; entries without a count count once. */
export function parseDocuments(text: string): PresentedDocument[] {
  return text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = /^(.*?)[\s:x×]+(\d{1,3})$/.exec(s);
      return { type: (m ? m[1] : s).trim().slice(0, 64), count: m ? Math.max(1, Number(m[2])) : 1 };
    });
}

/** One discrepancy per line. */
export function parseDiscrepancies(text: string): PresentationDiscrepancy[] {
  return text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((description) => ({ description: description.slice(0, 1000) }));
}

export function PresentationsReceived({ lc, readOnly }: { lc: LetterOfCredit; readOnly: boolean }) {
  const t = useT("lc");
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const list = usePresentationsReceived(lc.id);
  const decide = useDecidePresentationReceived(lc.id);
  const [recording, setRecording] = useState(false);
  const [refusing, setRefusing] = useState<PresentationReceived | null>(null);
  const [payable, setPayable] = useState<PresentationReceived | null>(null);
  const canRecord = !readOnly && lc.status === "issued";

  const openApproval = (id: string) => ({ label: t("received.openApproval"), onClick: () => router.push(`/approvals?id=${id}`) });
  const refuse = (code: string | undefined, err: unknown) => (code === "presentation_not_decidable" ? t("received.refusals.presentation_not_decidable") : code === "reason_required" ? t("received.refusals.reason_required") : errorText(err));

  const accept = async (p: PresentationReceived) => {
    try {
      const r = await decide.mutateAsync({ presentation: p, decision: "accept" });
      if (isPresentationUnderReview(r)) toast(t("received.sentForApproval"), { tone: "ok", description: t("received.sentForApprovalBody"), action: openApproval(r.approval_id) });
      else toast(t("received.accepted"), { tone: "ok" });
    } catch (err) {
      toast(refuse(errorCode(err), err), { tone: "block" });
    }
  };

  return (
    <>
      <Panel
        title={t("received.title")}
        bodyClassName="px-0 py-0 md:px-0"
        actions={
          canRecord ? (
            <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setRecording(true)}>
              {t("received.record")}
            </Button>
          ) : undefined
        }
      >
        {list.isLoading ? (
          <div className="skeleton m-4 h-24 rounded-card" />
        ) : list.error ? (
          <div className="px-4 py-4 md:px-5">
            <Callout tone="block">{errorText(list.error)}</Callout>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => void list.refetch()}>
              {t("received.retry")}
            </Button>
          </div>
        ) : (list.data ?? []).length === 0 ? (
          <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("received.none")}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
            {(list.data ?? []).map((p) => {
              const moves = presentationMoves(p);
              return (
                <li key={p.id} className="flex flex-col gap-2 px-4 py-3 md:px-5" data-presentation={p.reference}>
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <span className="mono text-[13px] font-medium text-ink">{p.reference}</span>
                    <MoneyText value={{ amount: p.amount, currency: p.currency }} />
                    <StatusText tone={PRESENTATION_TONE[p.status]}>{t(`received.status.${p.status}`)}</StatusText>
                  </div>
                  <p className="m-0 text-[12.5px] text-ink-3">
                    {t("received.notified")} <DateText value={p.notified_on} />
                    {p.discrepant && <span className="ms-2 text-block-ink">{t("received.discrepancies", { count: p.discrepancies.length })}</span>}
                    {p.decision_due_on && p.status === "received" && (
                      <span className="ms-2">
                        {t("received.decideBy")} <DateText value={p.decision_due_on} />
                      </span>
                    )}
                    {p.due_date && (
                      <span className="ms-2">
                        {t("received.payableOn")} <DateText value={p.due_date} />
                      </span>
                    )}
                  </p>
                  {p.discrepancies.length > 0 && (
                    <ul className="m-0 list-disc ps-5 text-[12.5px] text-ink-2">
                      {p.discrepancies.map((d, i) => (
                        <li key={i}>{d.description}</li>
                      ))}
                    </ul>
                  )}
                  {p.decision_reason && <p className="m-0 text-[12.5px] text-ink-3">{t("received.reason", { reason: p.decision_reason })}</p>}
                  {p.status === "under_review" && p.approval_id && (
                    <p className="m-0 text-[12.5px]">
                      <Link href={`/approvals?id=${p.approval_id}`} className="text-action hover:underline">
                        {t("received.waitingApproval")}
                      </Link>
                    </p>
                  )}
                  {p.outgoing_payment_id && (
                    <p className="m-0 text-[12.5px]">
                      {lc.purchase_order_id ? (
                        <Link href={`/purchasing/orders/${lc.purchase_order_id}?tab=advances#payment-${p.outgoing_payment_id}`} className="mono text-action hover:underline">
                          {t("received.payment", { ref: p.outgoing_payment_ref ?? "" })}
                        </Link>
                      ) : (
                        <span className="mono">{t("received.payment", { ref: p.outgoing_payment_ref ?? "" })}</span>
                      )}
                    </p>
                  )}
                  {!readOnly && (moves.decide || moves.payable) && (
                    <div className="flex flex-wrap gap-2">
                      {moves.decide && (
                        <>
                          <Button size="sm" variant="primary" onClick={() => void accept(p)} loading={decide.isPending && decide.variables?.presentation.id === p.id}>
                            {p.discrepant ? t("received.acceptDiscrepancies") : t("received.accept")}
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => setRefusing(p)}>
                            {t("received.refuse")}
                          </Button>
                        </>
                      )}
                      {moves.payable && (
                        <Button size="sm" variant="primary" onClick={() => setPayable(p)}>
                          {t("received.makePayable")}
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <RecordDialog lc={lc} open={recording} onClose={() => setRecording(false)} />
      <ReasonDialog
        open={!!refusing}
        onClose={() => setRefusing(null)}
        title={t("received.refuseTitle")}
        description={refusing ? t("received.refuseBody", { reference: refusing.reference }) : undefined}
        label={t("received.refuseReason")}
        confirmLabel={t("received.refuse")}
        onConfirm={async (reason) => {
          if (!refusing) return;
          try {
            await decide.mutateAsync({ presentation: refusing, decision: "refuse", reason });
            toast(t("received.refused"), { tone: "ok" });
          } catch (err) {
            toast(refuse(errorCode(err), err), { tone: "block" });
            throw err;
          }
        }}
      />
      <PayableDialog lc={lc} presentation={payable} onClose={() => setPayable(null)} />
    </>
  );
}

function RecordDialog({ lc, open, onClose }: { lc: LetterOfCredit; open: boolean; onClose: () => void }) {
  const t = useT("lc");
  const toast = useToast();
  const errorText = useErrorText();
  const record = useRecordPresentationReceived(lc.id);
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState<{ amount: string; currency: string } | null>(null);
  const [notified, setNotified] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(null);
  const [docs, setDocs] = useState("");
  const [discrepancies, setDiscrepancies] = useState("");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = amount ?? { amount: "", currency: lc.currency };

  const close = () => {
    setReference("");
    setAmount(null);
    setNotified(null);
    setDue(null);
    setDocs("");
    setDiscrepancies("");
    setTried(false);
    setError(null);
    onClose();
  };
  const save = async () => {
    setTried(true);
    setError(null);
    if (!reference.trim() || !money.amount || !notified) return;
    try {
      await record.mutateAsync({ reference: reference.trim(), amount: money.amount, currency: money.currency, notified_on: notified, decision_due_on: due, documents: parseDocuments(docs), discrepancies: parseDiscrepancies(discrepancies) });
      toast(t("received.recorded"), { tone: "ok" });
      close();
    } catch (err) {
      setError(errorText(err));
    }
  };
  const missing = t("received.required");
  return (
    <PaddedDialog
      open={open}
      onClose={close}
      title={t("received.record")}
      description={t("received.recordBody")}
      dismissible={!record.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={record.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={record.isPending}>
            {t("received.recordSave")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 md:grid-cols-2">
          <TextInput label={t("received.reference")} value={reference} onChange={setReference} required maxLength={64} autoComplete="off" error={tried && !reference.trim() ? missing : undefined} />
          <MoneyInput label={t("received.amount")} value={money} onChange={setAmount} currencyLocked error={tried && !money.amount ? missing : undefined} />
          <DateInput label={t("received.notifiedOn")} value={notified} onChange={setNotified} required error={tried && !notified ? missing : undefined} />
          <DateInput label={t("received.decisionDue")} value={due} onChange={setDue} optional />
        </div>
        <TextInput label={t("received.documents")} value={docs} onChange={setDocs} hint={t("received.documentsHint")} optional autoComplete="off" />
        <Textarea label={t("received.discrepanciesLabel")} value={discrepancies} onChange={setDiscrepancies} hint={t("received.discrepanciesHint")} optional rows={3} />
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}

function PayableDialog({ lc, presentation, onClose }: { lc: LetterOfCredit; presentation: PresentationReceived | null; onClose: () => void }) {
  const t = useT("lc");
  const toast = useToast();
  const errorText = useErrorText();
  const make = useMakePresentationPayable(lc.id);
  const [due, setDue] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setDue(null);
    setTried(false);
    setError(null);
    onClose();
  };
  const save = async () => {
    setTried(true);
    setError(null);
    if (!presentation || !due) return;
    try {
      await make.mutateAsync({ presentation, dueDate: due });
      toast(t("received.madePayable"), { tone: "ok" });
      close();
    } catch (err) {
      const code = errorCode(err);
      setError(code === "supplier_required" || code === "presentation_not_payable" || code === "due_date_required" ? t(`received.refusals.${code}`) : errorText(err));
    }
  };
  return (
    <PaddedDialog
      open={!!presentation}
      onClose={close}
      title={t("received.makePayable")}
      description={presentation ? t("received.payableBody", { reference: presentation.reference }) : undefined}
      dismissible={!make.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={make.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={make.isPending}>
            {t("received.makePayable")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <DateInput label={t("received.dueDate")} value={due} onChange={setDue} required error={tried && !due ? t("received.required") : undefined} />
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}
