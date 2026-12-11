"use client";

// LEAD-01: the one-time signing secret (and the intake URL). It lives only in the screen's state while this dialog is
// open; the dialog renders nothing once closed, so the secret leaves the DOM with it. Never logged, stored or put in a URL.
import { intakeUrl, type IssuedSecret } from "@/lib/api/lead-sources/logic";
import { Button, Callout, Dialog, DialogBody } from "@/components/ui";
import { CopyField, useLeadT } from "./shared";

export interface SecretView {
  issued: IssuedSecret;
  rotated?: boolean;
}

export function SecretDialog({ view, onClose, onCopied }: { view: SecretView | null; onClose: () => void; onCopied: () => void }) {
  const { t } = useLeadT();
  const signed = view?.issued.source.auth_mode === "hmac";
  return (
    <Dialog
      open={!!view}
      onClose={onClose}
      // The secret can't be shown again: no Esc, backdrop click or close button; only "I've saved it" closes it.
      dismissible={false}
      size="md"
      title={view?.rotated ? t("secret.rotatedTitle") : t("secret.createdTitle")}
      description={view ? <bdi>{view.issued.source.name}</bdi> : undefined}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t("secret.done")}
        </Button>
      }
    >
      {view && (
        <DialogBody className="flex flex-col gap-4">
          {signed ? <Callout tone="warn">{t("secret.warning")}</Callout> : <Callout tone="info">{t("secret.tokenOnly")}</Callout>}
          <CopyField id="lead-url" label={t("secret.urlLabel")} value={intakeUrl(view.issued.source)} copyLabel={t("secret.copyUrl")} failedText={t("secret.copyFailed")} onCopied={onCopied} />
          {signed && (
            <>
              <CopyField id="lead-secret" label={t("secret.label")} value={view.issued.secret} copyLabel={t("secret.copy")} failedText={t("secret.copyFailed")} onCopied={onCopied} />
              <p className="m-0 text-[13px] text-ink-3">{t("secret.howTo")}</p>
            </>
          )}
        </DialogBody>
      )}
    </Dialog>
  );
}
