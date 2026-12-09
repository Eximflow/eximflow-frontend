"use client";

// SET-19: rotate a key. The old key keeps working for the overlap (never past its own expiry); the new token
// goes to the screen's one-time dialog.
import { useState } from "react";
import { DEFAULT_OVERLAP_HOURS, type ApiKey, type IssuedSecret } from "@/lib/api/api-keys";
import { useRotateApiKey } from "@/lib/api/api-keys/hooks";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Dialog, DialogBody, NumberInput } from "@/components/ui";
import { useApiKeysT } from "./shared";

export function RotateDialog({ apiKey, max, onClose, onSecret }: { apiKey: ApiKey; max: number; onClose: () => void; onSecret: (issued: IssuedSecret, oldUntil: string) => void }) {
  const { t } = useApiKeysT();
  const errorText = useErrorText();
  const [hours, setHours] = useState(String(DEFAULT_OVERLAP_HOURS));
  const [error, setError] = useState<string | null>(null);
  const overlap = Number(hours || "0");
  const valid = Number.isInteger(overlap) && overlap >= 0 && overlap <= max;
  const rotate = useRotateApiKey((issued) => {
    let until = Date.now() + overlap * 3_600_000;
    if (apiKey.expires_at) until = Math.min(until, new Date(apiKey.expires_at).getTime());
    onSecret(issued, new Date(until).toISOString());
  });
  const submit = async () => {
    if (!valid) return;
    setError(null);
    try {
      await rotate.mutateAsync({ key: apiKey, overlapHours: overlap });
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
      title={t("rotate.title", { name: apiKey.name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={rotate.isPending}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="api-key-rotate" disabled={!valid} loading={rotate.isPending}>
            {t("rotate.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          id="api-key-rotate"
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="m-0 text-[13.5px] text-ink-3">{t("rotate.body")}</p>
          <NumberInput label={t("rotate.overlap")} value={hours} onChange={setHours} min="0" max={String(max)} scale={0} hint={t("rotate.overlapHelp", { max })} />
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
