"use client";

// One logged call or meeting (INB-05, ENQ-05 record history, "My calls and meetings"): what happened, who logged it,
// the next step, and Edit / Archive for the people allowed to (author within 7 days; author or settings managers).
import Link from "next/link";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { formatDateTime } from "@/lib/format";
import { recordHref } from "@/lib/api/operations";
import type { Interaction } from "@/lib/api/messages";
import { useArchiveInteraction } from "@/lib/api/messages/hooks";
import { Button, useToast } from "@/components/ui";
import { IconArchive, IconEdit } from "@/components/ui/icons";
import { EditInteractionDialog } from "./edit-interaction-dialog";
import { canArchiveInteraction, canEditInteraction, useInteractionActor, useInteractionErrorText } from "./interaction-access";

/** `onEdit`: the host opens the edit dialog (needed inside another `<form>`, where a nested dialog would also submit it). */
export function InteractionRow({ interaction: i, showRecord, now, onEdit }: { interaction: Interaction; showRecord?: boolean; now?: number; onEdit?: (i: Interaction) => void }) {
  const t = useT("inbox");
  const toast = useToast();
  const errText = useInteractionErrorText();
  const { meId, isManager } = useInteractionActor();
  const archive = useArchiveInteraction();
  const [editing, setEditing] = useState(false);
  const edit = canEditInteraction(i, meId, now);
  const canArchive = canArchiveInteraction(i, meId, isManager);
  const href = showRecord ? recordHref(i.subject_type, i.subject_id) : null;

  return (
    <li className="flex flex-col gap-1 rounded-control px-2 py-2 text-[12.5px] hover:bg-subtle" data-interaction={i.id}>
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="font-medium text-ink-2">{i.kind_label}</span>
        <span className="text-ink-4">{formatDateTime(i.occurred_at)}</span>
        {i.created_by_name && <span className="text-ink-4">{t("interaction.by", { name: i.created_by_name })}</span>}
        {i.archived_at && <span className="text-ink-4">{t("interaction.archived")}</span>}
        <span className="ms-auto flex items-center gap-1">
          {edit && (
            <Button size="sm" variant="ghost" icon={<IconEdit size={13} />} onClick={() => (onEdit ? onEdit(i) : setEditing(true))}>
              {t("interaction.edit")}
            </Button>
          )}
          {canArchive && (
            <Button
              size="sm"
              variant="ghost"
              icon={<IconArchive size={13} />}
              loading={archive.isPending}
              onClick={() =>
                archive.mutate(
                  { id: i.id, version: i.version },
                  {
                    onSuccess: () => toast(t("interaction.archivedToast", { kind: i.kind_label }), { tone: "ok" }),
                    onError: (err) => toast(errText(err), { tone: "block" }),
                  },
                )
              }
            >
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
        <Link href={href} className="w-fit text-[11.5px] text-ink-3 hover:text-action">
          {t("interaction.openRecord")}
        </Link>
      )}
      {editing && <EditInteractionDialog interaction={i} onClose={() => setEditing(false)} />}
    </li>
  );
}
