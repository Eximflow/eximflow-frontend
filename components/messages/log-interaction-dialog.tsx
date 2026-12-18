// INB-05 Log call or meeting (dialog): /inbox?log=<type>:<id>[&party=][&return=], or from a thread's more menu.
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n";
import { formatDateTime } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { getLocaleContext } from "@/lib/locale-context";
import { useErrorText } from "@/lib/i18n/errors";
import type { ApiError, SubjectType } from "@/lib/api/core";
import { Button, Checkbox, DateTimeInput, Dialog, NumberInput, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { useThread } from "@/lib/api/inbox/hooks";
import type { Interaction, InteractionKind } from "@/lib/api/messages";
import { EditInteractionDialog } from "./edit-interaction-dialog";
import { InteractionRow } from "./interaction-row";
import { useInteractions, useLogInteraction, useRecipients, useRecordParty } from "@/lib/api/messages/hooks";

const KINDS: InteractionKind[] = ["call", "meeting", "visit", "email", "whatsapp", "follow_up", "note"];
type Direction = "outbound" | "inbound" | "internal";

export function LogInteractionDialog({ subject: given, partyId: givenParty, onClose }: { subject: { type: SubjectType; id: string }; partyId?: string | null; onClose: () => void }) {
  const t = useT("inbox");
  const toast = useToast();
  const errorText = useErrorText();
  // From a conversation, the call is logged on its party (or the record it's filed on).
  const thread = useThread(given.type === "message_thread" ? given.id : null);
  const subject: { type: SubjectType; id: string } | null =
    given.type !== "message_thread" ? given : thread.data ? (thread.data.party_id ? { type: "party", id: thread.data.party_id } : thread.data.shipment_id ? { type: "shipment", id: thread.data.shipment_id } : null) : null;
  const recordParty = useRecordParty(subject && !givenParty ? subject : null);
  const partyId = givenParty ?? (subject?.type === "party" ? subject.id : (recordParty.data ?? null));
  const contacts = useRecipients(partyId);
  const [showArchived, setShowArchived] = useState(false);
  const recent = useInteractions(subject, 50, showArchived);
  const router = useRouter();
  const canSeeArchived = usePermission("records:archived");
  const log = useLogInteraction();
  const tz = getLocaleContext().timeZone;
  const [kind, setKind] = useState<InteractionKind>("call");
  const [direction, setDirection] = useState<Direction>("outbound");
  const [contact, setContact] = useState("");
  const [when, setWhen] = useState<string | null>(() => new Date().toISOString());
  const [duration, setDuration] = useState("");
  const [summary, setSummary] = useState("");
  const [outcome, setOutcome] = useState("");
  const [next, setNext] = useState("");
  const [nextAt, setNextAt] = useState<string | null>(null);
  const [editing, setEditing] = useState<Interaction | null>(null);
  const [createTask, setCreateTask] = useState(false);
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
    if (Object.keys(e).length || !subject || !when) return;
    log.mutate(
      { subject_type: subject.type, subject_id: subject.id, kind, direction, create_task: createTask && !!nextAt, contact_id: contact || null, occurred_at: when, duration_minutes: mins, summary: summary.trim(), outcome: outcome.trim() || null, next_step: next.trim() || null, next_step_at: nextAt },
      {
        onSuccess: (saved) => {
          const done = t("log.done", { kind: t(`log.kindLabels.${kind}`) });
          if (saved.task_id) {
            const taskId = saved.task_id;
            const step = saved.next_step || t("log.followUpTitle", { kind: saved.kind_label });
            toast(t("log.doneWithTask", { kind: t(`log.kindLabels.${kind}`), step, when: saved.next_step_at ? formatDateTime(saved.next_step_at) : "" }), { tone: "ok", action: { label: t("log.viewTask"), onClick: () => router.push(`/tasks?task=${encodeURIComponent(taskId)}`) } });
          } else toast(done, { tone: "ok" });
          onClose();
        },
        onError: (err) => {
          const fe = (err as ApiError).fieldErrors ?? {};
          if (Object.keys(fe).length) setErrors(fe);
          else toast(errorText(err), { tone: "block" });
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("log.title")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={log.isPending} disabled={!subject || incomplete}>
            {t("log.submit", { kind: t(`log.kinds.${kind}`) })}
          </Button>
        </>
      }
    >
      <form
        noValidate
        data-screen="INB-05"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
        className="flex flex-col gap-4 px-5 py-4"
      >
        {given.type === "message_thread" && thread.data && !subject && <p className="m-0 text-[13px] text-warn-ink">{t("log.noRecord")}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select label={t("log.kind")} value={kind} onChange={(v) => setKind(v as InteractionKind)} options={KINDS.map((k) => ({ value: k, label: t(`log.kindLabels.${k}`) }))} />
          <Select label={t("log.direction")} value={direction} onChange={(v) => setDirection(v as Direction)} options={(["outbound", "inbound", "internal"] as const).map((k) => ({ value: k, label: t(`log.directions.${k}`) }))} />
          <Select label={t("log.contact")} value={contact} onChange={setContact} options={[{ value: "", label: t("log.noContact") }, ...(contacts.data ?? []).map((c) => ({ value: c.id, label: c.name, hint: c.role ?? undefined }))]} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
          <DateTimeInput label={t("log.when")} value={when} onDateReady={setWhenDateReady} onTimeReady={setWhenTimeReady} onChange={setWhen} timeZone={tz} error={errors.occurred_at} />
          <NumberInput label={t("log.duration")} value={duration} onChange={setDuration} min="0" max="1440" suffix={t("log.minutes")} error={errors.duration_minutes} optional />
        </div>
        <Textarea label={t("log.summary")} required value={summary} onChange={setSummary} rows={3} error={errors.summary} placeholder={t("log.summaryPlaceholder")} autoFocus />
        <TextInput label={t("log.outcome")} optional value={outcome} onChange={setOutcome} placeholder={t("log.outcomePlaceholder")} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextInput label={t("log.next")} optional value={next} onChange={setNext} error={errors.next_step} placeholder={t("log.nextPlaceholder")} />
          <DateTimeInput label={t("log.nextAt")} value={nextAt} onDateReady={setNextDateReady} onTimeReady={setNextTimeReady} onChange={(v) => {
              setNextAt(v);
              if (!v) setCreateTask(false);
            }} timeZone={tz} />
        </div>
        <Checkbox checked={createTask && !!nextAt} onChange={setCreateTask} disabled={!nextAt} label={t("log.createTask")} description={nextAt ? t("log.createTaskHint") : t("log.createTaskNeedsDate")} />
        {(recent.items.length > 0 || showArchived) && (
          <section className="flex flex-col gap-1.5 border-t border-line-soft pt-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="eyebrow m-0">{t("log.recent")}</h3>
              {canSeeArchived && <Checkbox checked={showArchived} onChange={setShowArchived} label={t("interaction.showArchived")} />}
            </div>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {recent.items.slice(0, 3).map((i) => (
                <InteractionRow key={i.id} interaction={i} onEdit={setEditing} />
              ))}
            </ul>
          </section>
        )}
        <button type="submit" hidden />
      </form>
      {editing && <EditInteractionDialog interaction={editing} onClose={() => setEditing(null)} />}
    </Dialog>
  );
}
