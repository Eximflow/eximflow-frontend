"use client";

// LEAD-01: rotate the signing secret. The old one stops working at once; the new one goes to the screen's one-time dialog.
import { useState } from "react";
import type { IssuedSecret, LeadSource } from "@/lib/api/lead-sources/logic";
import { useRotateLeadSecret } from "@/lib/api/lead-sources/hooks";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Dialog, DialogBody } from "@/components/ui";
import { useLeadT } from "./shared";

export function RotateDialog({ source, onClose, onSecret }: { source: LeadSource; onClose: () => void; onSecret: (issued: IssuedSecret) => void }) {
  const { t } = useLeadT();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const rotate = useRotateLeadSecret(onSecret);
  const submit = async () => {
    setError(null);
    try {
      await rotate.mutateAsync(source);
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
      description={<bdi>{source.name}</bdi>}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={rotate.isPending}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={rotate.isPending}>
            {t("rotate.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-3">
        <p className="m-0 text-[13.5px] text-ink-3">{t("rotate.body")}</p>
        {error && (
          <p role="alert" className="m-0 text-[12.5px] text-block-ink">
            {error}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}
