"use client";

// CUS-02 Checklist tab: "Draft note to broker" under a returned checklist's corrections. The note is a fixed
// template filled from the corrections; it waits in Approvals and nothing reaches the broker until a person
// approves it there.
import Link from "next/link";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { Button, ButtonLink, Textarea, useToast } from "@/components/ui";
import { useDraftCorrectionNote, type Checklist, type CorrectionNote } from "@/lib/api/customs";
import { PaddedDialog, errorCode } from "./shared";


export function CorrectionNoteButton({ shipmentId, checklist, isLatest, readOnly, brokerId }: { shipmentId: string; checklist: Checklist; isLatest: boolean; readOnly: boolean; brokerId: string | null }) {
  const t = useT("customs");
  const errorText = useErrorText();
  const toast = useToast();
  const canWrite = usePermission("trade:write");
  const draft = useDraftCorrectionNote(shipmentId);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState("");
  const [result, setResult] = useState<CorrectionNote | null>(null);
  const [error, setError] = useState<{ code?: string; text: string } | null>(null);

  if (checklist.status !== "returned" || !isLatest || readOnly || !canWrite) return null;

  const submit = async () => {
    setError(null);
    try {
      const r = await draft.mutateAsync({ versionNo: checklist.version_no, note: closing });
      setResult(r);
      setOpen(false);
      toast(t(r.created ? "checklist.correctionNote.drafted" : "checklist.correctionNote.alreadyDrafted"), { tone: "ok" });
    } catch (err) {
      const code = errorCode(err);
      setError({ code, text: code === "broker_missing" || code === "broker_contact_missing" || code === "checklist_not_returned" || code === "correction_note_too_long" ? t(`checklist.correctionNote.errors.${code}`) : errorText(err) });
    }
  };

  const close = () => {
    setOpen(false);
    setError(null);
  };

  if (result) {
    const lines: Record<string, string> = {
      approved: t("checklist.correctionNote.statusLine.approved"),
      edited_and_approved: t("checklist.correctionNote.statusLine.edited_and_approved"),
      rejected: t("checklist.correctionNote.statusLine.rejected"),
      expired: t("checklist.correctionNote.statusLine.expired"),
      cancelled: t("checklist.correctionNote.statusLine.cancelled"),
    };
    return (
      <div className="flex flex-col gap-1.5">
        <ButtonLink href={`/approvals?id=${encodeURIComponent(result.approval_id)}`} variant="secondary" className="h-11 w-full justify-center md:h-8 md:w-auto md:self-start">
          {t("checklist.correctionNote.open")}
        </ButtonLink>
        <p className="m-0 text-[12px] text-ink-4">{result.status === "pending" ? t(`checklist.correctionNote.to.${result.channel}`) : (lines[result.status] ?? t("checklist.correctionNote.status", { status: result.status }))}</p>
      </div>
    );
  }

  return (
    <>
      <Button variant="secondary" className="h-11 w-full justify-center md:h-8 md:w-auto md:self-start" onClick={() => setOpen(true)} loading={draft.isPending}>
        {t("checklist.correctionNote.draft")}
      </Button>
      <PaddedDialog
        open={open}
        onClose={close}
        title={t("checklist.correctionNote.title")}
        description={t("checklist.correctionNote.description")}
        dismissible={!draft.isPending}
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={draft.isPending}>
              {t("checklist.correctionNote.cancel")}
            </Button>
            <Button variant="primary" onClick={() => void submit()} loading={draft.isPending}>
              {t("checklist.correctionNote.submit")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Textarea label={t("checklist.correctionNote.closingLine")} hint={t("checklist.correctionNote.closingHint")} value={closing} onChange={setClosing} rows={3} maxLength={2000} autoFocus />
          {error && (
            <div role="alert" className="flex flex-col gap-2 text-[13px] text-block-ink">
              <p className="m-0">{error.text}</p>
              {error.code === "broker_missing" && (
                <ButtonLink href={`/customs/jobs/${shipmentId}`} size="sm" variant="secondary" className="self-start" onClick={close}>
                  {t("checklist.correctionNote.goToJob")}
                </ButtonLink>
              )}
              {error.code === "broker_contact_missing" && brokerId && (
                <Link href={`/parties/${brokerId}/overview`} className="text-action">
                  {t("checklist.correctionNote.openBroker")}
                </Link>
              )}
            </div>
          )}
        </div>
      </PaddedDialog>
    </>
  );
}
