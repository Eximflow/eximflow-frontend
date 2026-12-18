"use client";

// INB-05 / ENQ-05: edit a logged call or meeting (its author, within 7 days). Saves with If-Match.
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { getLocaleContext } from "@/lib/locale-context";
import type { ApiError } from "@/lib/api/core";
import type { Interaction } from "@/lib/api/messages";
import { useUpdateInteraction } from "@/lib/api/messages/hooks";
import { Button, DateTimeInput, Dialog, NumberInput, TextInput, Textarea, useToast } from "@/components/ui";
import { useInteractionErrorText } from "./interaction-access";

export function EditInteractionDialog({ interaction: i, onClose }: { interaction: Interaction; onClose: () => void }) {
  const t = useT("inbox");
  const toast = useToast();
  const errText = useInteractionErrorText();
  const update = useUpdateInteraction();
  const tz = getLocaleContext().timeZone;
  const [when, setWhen] = useState<string | null>(i.occurred_at);
  const [duration, setDuration] = useState(i.duration_minutes == null ? "" : String(i.duration_minutes));
  const [summary, setSummary] = useState(i.summary);
  const [outcome, setOutcome] = useState(i.outcome ?? "");
  const [next, setNext] = useState(i.next_step ?? "");
  const [nextAt, setNextAt] = useState<string | null>(i.next_step_at ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [whenDateReady, setWhenDateReady] = useState(true);
  const [whenTimeReady, setWhenTimeReady] = useState(true);
  const [nextDateReady, setNextDateReady] = useState(true);
  const [nextTimeReady, setNextTimeReady] = useState(true);
  const incomplete = !whenDateReady || !whenTimeReady || !nextDateReady || (!!nextAt && !nextTimeReady);

  const submit = () => {
    if (incomplete) return;
    const e: Record<string, string> = {};
    if (!summary.trim()) e.summary = t("log.errors.summary");
    if (!when) e.occurred_at = t("log.errors.when");
    else if (Date.parse(when) > Date.now() + 86_400_000) e.occurred_at = t("log.errors.future");
    const mins = duration.trim() === "" ? null : Number(duration);
    if (mins !== null && (!Number.isInteger(mins) || mins < 0 || mins > 1440)) e.duration_minutes = t("log.errors.duration");
    if (nextAt && !next.trim()) e.next_step = t("log.errors.nextStep");
    setErrors(e);
    if (Object.keys(e).length || !when) return;
    update.mutate(
      { id: i.id, version: i.version, body: { occurred_at: when, duration_minutes: mins, summary: summary.trim(), outcome: outcome.trim() || null, next_step: next.trim() || null, ...(nextAt !== (i.next_step_at ?? null) ? { next_step_at: nextAt } : {}) } },
      {
        onSuccess: () => {
          toast(t("interaction.saved", { kind: i.kind_label }), { tone: "ok" });
          onClose();
        },
        onError: (err) => {
          const fe = (err as ApiError).fieldErrors ?? {};
          if (Object.keys(fe).length) setErrors(fe);
          else toast(errText(err), { tone: "block" });
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("interaction.editTitle", { kind: i.kind_label })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={update.isPending} disabled={incomplete}>
            {t("interaction.save")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        data-screen="INB-05"
        onSubmit={(ev) => {
          ev.preventDefault();
          submit();
        }}
        className="flex flex-col gap-4 px-5 py-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
          <DateTimeInput label={t("log.when")} value={when} onDateReady={setWhenDateReady} onTimeReady={setWhenTimeReady} onChange={setWhen} timeZone={tz} error={errors.occurred_at} />
          <NumberInput label={t("log.duration")} value={duration} onChange={setDuration} min="0" max="1440" suffix={t("log.minutes")} error={errors.duration_minutes} optional />
        </div>
        <Textarea label={t("log.summary")} required value={summary} onChange={setSummary} rows={3} error={errors.summary} autoFocus />
        <TextInput label={t("log.outcome")} optional value={outcome} onChange={setOutcome} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextInput label={t("log.next")} optional value={next} onChange={setNext} error={errors.next_step} />
          <DateTimeInput label={t("log.nextAt")} value={nextAt} onDateReady={setNextDateReady} onTimeReady={setNextTimeReady} onChange={setNextAt} timeZone={tz} />
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
