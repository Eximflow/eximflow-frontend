"use client";

// SET-20: the one-time signing secret. It lives only in the screen's state while this dialog is open; the dialog
// renders nothing once closed, so the secret leaves the DOM with it. It is never logged, stored or put in a URL.
import { useState } from "react";
import type { IssuedSecret } from "@/lib/api/webhooks";
import { formatDateTime } from "@/lib/format";
import { Button, Callout, Dialog, DialogBody, IconCopy } from "@/components/ui";
import { useWebhooksT } from "./shared";

export interface SecretView {
  issued: IssuedSecret;
  rotated?: boolean;
}

export function SecretDialog({ view, onClose, onCopied }: { view: SecretView | null; onClose: () => void; onCopied: () => void }) {
  const { t } = useWebhooksT();
  const [copyFailed, setCopyFailed] = useState(false);
  const close = () => {
    setCopyFailed(false);
    onClose();
  };
  const copy = async () => {
    if (!view) return;
    try {
      await navigator.clipboard.writeText(view.issued.secret);
      setCopyFailed(false);
      onCopied();
    } catch {
      // No logging: the error could carry the text we tried to copy.
      setCopyFailed(true);
    }
  };
  const oldUntil = view?.rotated ? view.issued.webhook.previous_secret_expires_at : null;
  return (
    <Dialog
      open={!!view}
      onClose={close}
      // The secret can't be shown again: no Esc, backdrop click or close button; only Done closes it.
      dismissible={false}
      size="md"
      title={view?.rotated ? t("secret.rotatedTitle") : t("secret.createdTitle")}
      description={view ? <bdi className="mono break-all">{view.issued.webhook.url}</bdi> : undefined}
      footer={
        <Button variant="primary" onClick={close}>
          {t("secret.done")}
        </Button>
      }
    >
      {view && (
        <DialogBody className="flex flex-col gap-3">
          <Callout tone="warn">{t("secret.warning")}</Callout>
          <div className="flex flex-col gap-1.5">
            <span id="webhook-secret-label" className="text-[12px] text-ink-4">
              {t("secret.label")}
            </span>
            <div className="flex items-stretch gap-2 max-md:flex-col">
              <code aria-labelledby="webhook-secret-label" data-secret="" className="mono min-w-0 flex-1 select-all break-all rounded-control border border-line bg-subtle px-3 py-2 text-[12.5px] text-ink">
                {view.issued.secret}
              </code>
              <Button icon={<IconCopy size={14} />} onClick={() => void copy()}>
                {t("secret.copy")}
              </Button>
            </div>
            {copyFailed && (
              <p role="alert" className="m-0 text-[12.5px] text-block-ink">
                {t("secret.copyFailed")}
              </p>
            )}
          </div>
          {oldUntil && <p className="m-0 text-[13px] text-ink-3">{t("secret.oldValidUntil", { date: formatDateTime(oldUntil) })}</p>}
        </DialogBody>
      )}
    </Dialog>
  );
}
