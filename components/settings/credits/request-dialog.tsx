"use client";

// SET-16: ask the EximFlow team for more credits. Exported for the app-wide banners (#264).
import { useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useRequestCredits } from "@/lib/api/credits/hooks";
import { useErrorText } from "@/lib/i18n/errors";
import { useT } from "@/lib/i18n";
import { Button, Dialog, DialogBody, Textarea, useToast } from "@/components/ui";

const MAX_REASON = 500;

export function RequestCreditsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT("settings");
  const toast = useToast();
  const errorText = useErrorText();
  const request = useRequestCredits();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const empty = reason.trim() === "";

  const close = () => {
    setReason("");
    setError(null);
    setTouched(false);
    onClose();
  };
  const submit = async () => {
    setTouched(true);
    if (empty) return;
    setError(null);
    try {
      await request.request(reason.trim());
      toast(t("credits.dialog.sent"), { tone: "ok" });
      close();
    } catch (err) {
      const code = isApiError(err) ? err.code : undefined;
      setError(code === "credit_request_open" ? t("credits.dialog.open") : code === "credits_not_enabled" ? t("credits.dialog.notEnabled") : errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      dismissible={!request.isPending}
      size="sm"
      title={t("credits.dialog.title")}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={request.isPending}>
            {t("credits.dialog.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="credits-request" loading={request.isPending}>
            {t("credits.dialog.send")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          id="credits-request"
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="m-0 text-[13.5px] text-ink-3">{t("credits.dialog.body")}</p>
          <Textarea label={t("credits.dialog.reason")} value={reason} onChange={setReason} maxLength={MAX_REASON} required error={touched && empty ? t("credits.dialog.required") : undefined} />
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
