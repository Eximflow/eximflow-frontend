"use client";

// One logged call or meeting (INB-05, "My calls and meetings"): what happened, who logged it, the next step, and
// Edit / Archive for the people allowed to (author within 7 days; author or settings managers).
import Link from "next/link";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { formatDateTime } from "@/lib/format";
import { recordHref } from "@/lib/api/operations/logic";
import type { Interaction } from "@/lib/api/messages/types";
import { useArchiveInteraction } from "@/lib/api/messages/hooks";
import { Button, Dialog, useToast } from "@/components/ui";
import { IconArchive, IconEdit } from "@/components/ui/icons";
import { subjectKey } from "@/components/operations/activity-row";
import { EditInteractionDialog } from "./edit-interaction-dialog";
import { canArchiveInteraction, canEditInteraction, useInteractionActor, useInteractionErrorText } from "./interaction-access";

/** `onEdit`: the host opens the edit dialog (needed inside another `<form>`, where a nested dialog would also submit it). */
export function InteractionRow({ interaction: i, showRecord, onEdit }: { interaction: Interaction; showRecord?: boolean; onEdit?: (i: Interaction) => void }) {
  const t = useT("inbox");
  const home = useT("home");
  const toast = useToast();
  const errText = useInteractionErrorText();
  const { meId, isManager } = useInteractionActor();
  const archive = useArchiveInteraction();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const edit = canEditInteraction(i, meId);
  const canArchive = canArchiveInteraction(i, meId, isManager);
  const href = showRecord ? recordHref(i.subject_type, i.subject_id) : null;
  const date = formatDateTime(i.occurred_at);
  const kind = t(`log.kinds.${i.kind}`);
  const record = home(`activity.subject.${subjectKey(i.subject_type)}`);

  return (
    <li className="flex flex-col gap-1 rounded-control px-2 py-2 text-[12.5px] hover:bg-subtle" data-interaction={i.id}>
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="font-medium text-ink-2">{i.kind_label}</span>
        <span className="text-ink-4">{date}</span>
        {i.created_by_name && <span className="text-ink-4">{t("interaction.by", { name: i.created_by_name })}</span>}
        {i.archived_at && <span className="text-ink-4">{t("interaction.archived")}</span>}
        <span className="ms-auto flex items-center gap-1">
          {edit && (
            <Button size="sm" variant="ghost" icon={<IconEdit size={13} />} aria-label={t("interaction.editLabel", { kind: i.kind_label, date })} onClick={() => (onEdit ? onEdit(i) : setEditing(true))}>
              {t("interaction.edit")}
            </Button>
          )}
          {canArchive && (
            <Button size="sm" variant="ghost" icon={<IconArchive size={13} />} aria-label={t("interaction.archiveLabel", { kind: i.kind_label, date })} onClick={() => setConfirming(true)}>
              {t("interaction.archive")}
            </Button>
          )}
        </span>
      </div>
      <span className="text-ink-3">{i.summary}</span>
      {i.outcome && <span className="text-ink-4">{t("interaction.outcome", { outcome: i.outcome })}</span>}
      {i.next_step && (
        <span className="text-ink-4">
          {t("interaction.next", { step: i.next_step })}
          {i.next_step_at ? ` · ${formatDateTime(i.next_step_at)}` : ""}
          {i.task_id && (
            <>
              {" · "}
              <Link href={`/tasks?task=${encodeURIComponent(i.task_id)}`} className="text-ink-3 hover:text-action">
                {t("interaction.viewTask")}
              </Link>
            </>
          )}
        </span>
      )}
      {href && (
        <Link href={href} aria-label={t("interaction.openRecordLabel", { record, kind: i.kind_label, date })} className="w-fit text-[11.5px] text-ink-3 hover:text-action">
          {t("interaction.openRecord")}
        </Link>
      )}
      {editing && <EditInteractionDialog interaction={i} onClose={() => setEditing(false)} />}
      {confirming && (
        <Dialog
          open
          onClose={() => setConfirming(false)}
          title={t("interaction.confirmTitle", { kind })}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="dangerSolid"
                loading={archive.isPending}
                onClick={() =>
                  archive.mutate(
                    { id: i.id, version: i.version },
                    {
                      onSuccess: () => {
                        setConfirming(false);
                        toast(t("interaction.archivedToast", { kind: i.kind_label }), { tone: "ok" });
                      },
                      onError: (err) => {
                        setConfirming(false);
                        toast(errText(err), { tone: "block" });
                      },
                    },
                  )
                }
              >
                {t("interaction.confirmAction", { kind })}
              </Button>
            </>
          }
        >
          <p className="m-0 px-5 py-4 text-[13.5px] text-ink-2">{t("interaction.confirmBody")}</p>
        </Dialog>
      )}
    </li>
  );
}
