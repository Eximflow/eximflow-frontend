"use client";

// ENQ-05 Log follow-up — a call, email, meeting or note with the next step and its date.
import { useState } from "react";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, DateInput, Dialog, DialogBody, NumberInput, Segmented, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { useLogFollowUp } from "@/lib/api/enquiries";
import type { InteractionCreate, InteractionKind } from "@/lib/api/sales/types";
import { useSalesT, useSalesTx, useToday } from "../shared";

const KINDS: InteractionKind[] = ["call", "email", "whatsapp", "meeting", "visit", "follow_up", "note"];
type Direction = NonNullable<InteractionCreate["direction"]>;

function localNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function FollowUpDialog({ open, onClose, subject }: { open: boolean; onClose: () => void; subject: { type: "requirement" | "quotation"; id: string; ref: string } }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const toast = useToast();
  const errorText = useErrorText();
  const today = useToday();
  const log = useLogFollowUp();
  const [kind, setKind] = useState<InteractionKind>("call");
  const [direction, setDirection] = useState<Direction>("outbound");
  const [when, setWhen] = useState(localNow);
  const [duration, setDuration] = useState("");
  const [summary, setSummary] = useState("");
  const [outcome, setOutcome] = useState("");
  const [nextStep, setNextStep] = useState("");
  const [nextAt, setNextAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const reset = () => {
    setKind("call");
    setDirection("outbound");
    setWhen(localNow());
    setDuration("");
    setSummary("");
    setOutcome("");
    setNextStep("");
    setNextAt(null);
    setError(null);
    setTried(false);
  };

  const submit = async () => {
    setTried(true);
    if (!summary.trim()) return;
    setError(null);
    try {
      await log.mutateAsync({
        subject_type: subject.type,
        subject_id: subject.id,
        kind,
        direction,
        create_task: false,
        occurred_at: new Date(when).toISOString(),
        duration_minutes: duration ? Number.parseInt(duration, 10) : null,
        summary: summary.trim(),
        outcome: outcome.trim() || null,
        next_step: nextStep.trim() || null,
        // The next step is due at 09:00 on that day in the person's zone.
        next_step_at: nextAt ? new Date(`${nextAt}T09:00`).toISOString() : null,
      });
      toast(t("followUp.logged", { ref: subject.ref }), { tone: "ok" });
      reset();
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={t("followUp.title", { ref: subject.ref })}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={log.isPending}>
            {t("actions.saveFollowUp")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          noValidate
          className="flex flex-col gap-4"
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
          <div className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-ink-2">{t("followUp.kind")}</span>
            <Segmented label={t("followUp.kind")} value={kind} onChange={setKind} items={KINDS.map((k) => ({ key: k, label: tx(`followUp.kinds.${k}`) }))} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Select label={t("followUp.direction")} value={direction} onChange={(v) => setDirection(v as Direction)} options={(["outbound", "inbound", "internal"] as const).map((d) => ({ value: d, label: tx(`followUp.directions.${d}`) }))} />
            <TextInput label={t("followUp.when")} type="datetime-local" value={when} onChange={setWhen} />
            <NumberInput label={t("followUp.duration")} optional value={duration} onChange={setDuration} scale={0} min="0" suffix={t("followUp.minutes")} />
          </div>
          <Textarea label={t("followUp.summary")} required value={summary} onChange={setSummary} maxLength={2000} rows={3} error={tried && !summary.trim() ? t("followUp.summaryRequired") : undefined} />
          <TextInput label={t("followUp.outcome")} optional value={outcome} onChange={setOutcome} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <TextInput label={t("followUp.nextStep")} optional value={nextStep} onChange={setNextStep} placeholder={t("followUp.nextStepHint")} />
            <DateInput label={t("followUp.nextAt")} optional value={nextAt} onChange={setNextAt} min={today} />
          </div>
          {error && (
            <p role="alert" className="m-0 text-[13px] text-block-ink">
              {error}
            </p>
          )}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </DialogBody>
    </Dialog>
  );
}
