"use client";

// SET-19: the one-time secret. The token lives only in the screen's state while this dialog is open; the dialog
// renders nothing once closed, so the token leaves the DOM with it. It is never logged, stored or put in a URL.
import { useState } from "react";
import type { IssuedSecret } from "@/lib/api/api-keys";
import { formatDateTime } from "@/lib/format";
import { Button, Callout, Dialog, DialogBody, IconCopy } from "@/components/ui";
import { useApiKeysT } from "./shared";

export interface SecretView {
  issued: IssuedSecret;
  /** Set after a rotation: when the old key stops working. */
  oldUntil?: string;
}

export function SecretDialog({ view, onClose, onCopied }: { view: SecretView | null; onClose: () => void; onCopied: () => void }) {
  const { t } = useApiKeysT();
  const [copyFailed, setCopyFailed] = useState(false);
  const close = () => {
    setCopyFailed(false);
    onClose();
  };
  const copy = async () => {
    if (!view) return;
    try {
      await navigator.clipboard.writeText(view.issued.token);
      setCopyFailed(false);
      onCopied();
    } catch {
      // No logging: the error could carry the text we tried to copy.
      setCopyFailed(true);
    }
  };
  return (
    <Dialog
      open={!!view}
      onClose={close}
      // The token can't be shown again: no Esc, backdrop click or close button; only Done closes it.
      dismissible={false}
      size="md"
      title={view?.oldUntil ? t("secret.rotatedTitle", { name: view.issued.key.name }) : t("secret.createdTitle")}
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
            <span id="api-key-secret-label" className="text-[12px] text-ink-4">
              {t("secret.label")}
            </span>
            <div className="flex items-stretch gap-2 max-md:flex-col">
              <code aria-labelledby="api-key-secret-label" data-secret="" className="mono min-w-0 flex-1 select-all break-all rounded-control border border-line bg-subtle px-3 py-2 text-[12.5px] text-ink">
                {view.issued.token}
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
          {view.oldUntil && <p className="m-0 text-[13px] text-ink-3">{t("secret.rotatedNote", { date: formatDateTime(view.oldUntil) })}</p>}
        </DialogBody>
      )}
    </Dialog>
  );
}
