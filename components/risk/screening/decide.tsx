"use client";

// SCR-01 / PTY-03: the permission gate for screening decisions and the dialog that records one. Clearing and
// confirming need `screening:decide` (owners, finance); authorising a confirmed match needs `screening:authorise`
// (owners) and the licence or legal basis. The backend's 403/422 text shows under the field it concerns.
import { useEffect, useId, useState, type ReactNode } from "react";
import { Button, Dialog, DialogBody, Textarea, TextInput } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { isApiError } from "@/lib/api/core/errors";
import type { MatchDecide, MatchDecision, ScreeningMatch } from "@/lib/api/risk";
import { AUTHORISATION_REFERENCE_MAX, DECISION_REASON_MIN } from "@/lib/api/risk/logic";
import { useResetOnOpen, useRiskCan } from "../kit";

export type ScreeningPermission = "screening:decide" | "screening:authorise";

/**
 * `<Can>` for the screening permissions: the signed-in person's permissions from /me; in mock mode the demo role's
 * (the shared role map doesn't carry the screening permissions yet, see `riskPermissionsFor`).
 */
export function ScreeningCan({ permission, fallback = null, children }: { permission: ScreeningPermission; fallback?: ReactNode; children: ReactNode }) {
  return <>{useRiskCan(permission) ? children : fallback}</>;
}

/** Which decisions the signed-in person may take. */
export function useDecisionRights(): Record<MatchDecision, boolean> {
  const decide = useRiskCan("screening:decide");
  const authorise = useRiskCan("screening:authorise");
  return { cleared: decide, confirmed: decide, authorised: authorise };
}

export function DecideDialog({
  open,
  match,
  decision,
  party,
  onClose,
  onDecide,
}: {
  open: boolean;
  match: ScreeningMatch | null;
  decision: MatchDecision | null;
  party: string;
  onClose: () => void;
  onDecide: (body: MatchDecide) => Promise<unknown>;
}) {
  const t = useT("risk");
  const errorText = useErrorText();
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<{ reason?: string; reference?: string } | null>(null);
  const fieldId = useId();
  useResetOnOpen(open, () => {
    setReason("");
    setReference("");
    setTouched(false);
    setError(null);
  });
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => (document.getElementById(fieldId) as HTMLTextAreaElement | null)?.focus());
    return () => cancelAnimationFrame(id);
  }, [open, fieldId]);

  const authorising = decision === "authorised";
  const short = reason.trim().length < DECISION_REASON_MIN;
  const noRef = authorising && !reference.trim();

  const submit = async () => {
    if (!decision) return;
    setTouched(true);
    if (short || noRef) return;
    setBusy(true);
    setError(null);
    try {
      await onDecide({ decision, reason: reason.trim(), ...(authorising ? { authorisation_reference: reference.trim() } : {}) });
      onClose();
    } catch (err) {
      const fields = isApiError(err) ? err.fieldErrors : {};
      if (fields.authorisation_reference) setError({ reference: fields.authorisation_reference });
      else setError({ reason: fields.reason ?? errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const title = decision === "authorised" ? t("screening.decide.authoriseTitle") : decision === "confirmed" ? t("screening.decide.confirmTitle") : t("screening.decide.clearTitle");
  const help = decision === "authorised" ? t("screening.decide.authoriseHelp") : decision === "confirmed" ? t("screening.decide.confirmHelp") : t("screening.decide.clearHelp");
  const label = decision === "authorised" ? t("screening.actions.authorise") : decision === "confirmed" ? t("screening.actions.confirm") : t("screening.actions.clear");

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={help}
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("kit.cancel")}
          </Button>
          <Button variant={decision === "confirmed" ? "dangerSolid" : "primary"} loading={busy} onClick={submit}>
            {label}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          }}
        >
          {match && (
            <div className="rounded-control bg-subtle px-3 py-2 text-[13px]">
              <span className="text-ink-4">{t("screening.compare.ours")}:</span> <span dir="auto">{match.screened_name || party}</span>
              <br />
              <span className="text-ink-4">{t(`screening.nameKind.${match.matched_name_kind}`)}:</span> <span dir="auto">{match.matched_name}</span>
            </div>
          )}
          <Textarea
            id={fieldId}
            label={t("screening.decide.reasonLabel")}
            value={reason}
            onChange={setReason}
            rows={3}
            required
            maxLength={2000}
            hint={t("screening.decide.reasonHelp")}
            error={touched && short ? t("kit.reasonShort", { min: DECISION_REASON_MIN }) : error?.reason || undefined}
          />
          {authorising && (
            <TextInput
              label={t("screening.decide.referenceLabel")}
              value={reference}
              onChange={setReference}
              required
              maxLength={AUTHORISATION_REFERENCE_MAX}
              hint={t("screening.decide.referenceHelp")}
              error={touched && noRef ? t("screening.issues.authorisation_reference_required") : error?.reference || undefined}
            />
          )}
        </form>
      </DialogBody>
    </Dialog>
  );
}
