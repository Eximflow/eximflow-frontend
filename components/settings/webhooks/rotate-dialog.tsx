"use client";

// SET-20: rotate the signing secret. The old secret also signs for the overlap; the new one goes to the screen's
// one-time dialog.
import { useState } from "react";
import { DEFAULT_OVERLAP_HOURS, MAX_OVERLAP_HOURS, type IssuedSecret, type Webhook } from "@/lib/api/webhooks";
import { useRotateWebhookSecret } from "@/lib/api/webhooks/hooks";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Dialog, DialogBody, NumberInput } from "@/components/ui";
import { useWebhooksT } from "./shared";

export function RotateDialog({ webhook, onClose, onSecret }: { webhook: Webhook; onClose: () => void; onSecret: (issued: IssuedSecret) => void }) {
  const { t } = useWebhooksT();
  const errorText = useErrorText();
  const [hours, setHours] = useState(String(DEFAULT_OVERLAP_HOURS));
  const [error, setError] = useState<string | null>(null);
  const overlap = Number(hours || "0");
  const valid = Number.isInteger(overlap) && overlap >= 0 && overlap <= MAX_OVERLAP_HOURS;
  const rotate = useRotateWebhookSecret(onSecret);
  const submit = async () => {
    if (!valid) return;
    setError(null);
    try {
      await rotate.mutateAsync({ webhook, overlapHours: overlap });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!rotate.isPending}
      size="sm"
      title={t("rotate.title")}
      description={<bdi className="mono break-all">{webhook.url}</bdi>}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={rotate.isPending}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="webhook-rotate" disabled={!valid} loading={rotate.isPending}>
            {t("rotate.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          id="webhook-rotate"
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="m-0 text-[13.5px] text-ink-3">{t("rotate.body")}</p>
          <NumberInput label={t("rotate.overlap")} value={hours} onChange={setHours} min="0" max={String(MAX_OVERLAP_HOURS)} scale={0} hint={t("rotate.overlapHelp", { max: MAX_OVERLAP_HOURS })} />
          {error && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {error}
            </p>
          )}
        </form>
      </DialogBody>
    </Dialog>
  );
}
