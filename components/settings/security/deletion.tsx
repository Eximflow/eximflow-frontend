"use client";

// SET-17 Delete workspace: typed confirmation, the 30-day grace period and the banner across Settings.
import { useState } from "react";
import { canCancelDeletion, deletionConfirmed, graceDaysLeft, DELETE_GRACE_DAYS } from "@/lib/api/workspace";
import { useCancelDeletion, useDeletionRequest, useRequestDeletion, useWorkspace } from "@/lib/api/workspace/hooks";
import { formatDate } from "@/lib/format";
import { Button, Dialog, DialogFooter, TextInput, Callout } from "@/components/ui";
import { Banner } from "@/components/patterns";
import { IconAlert } from "@/components/ui/icons";
import { useErrorText } from "@/lib/i18n/errors";
import { useHas, useRun, useSettingsT } from "../kit";
import { RetentionSummary } from "./retention-summary";

/** Block banner while a deletion is scheduled (owners see Cancel). */
export function DeletionBanner() {
  const { t } = useSettingsT();
  const has = useHas();
  const owner = has("workspace:data");
  const q = useDeletionRequest({ enabled: owner });
  const cancel = useCancelDeletion();
  const run = useRun();
  const r = q.data;
  if (!owner || !r || r.kind !== "delete" || !["scheduled", "running"].includes(r.status)) return null;
  const days = graceDaysLeft(r) ?? 0;
  return (
    <div className="px-4 pt-4 md:px-7">
      <Banner
        tone="block"
        icon={<IconAlert size={14} />}
        action={
          canCancelDeletion(r) ? (
            <Button
              size="sm"
              variant="secondary"
              loading={cancel.isPending}
              onClick={() =>
                run(() => cancel.mutateAsync(undefined), {
                  success: t("delete.cancelled"),
                })
              }
            >
              {t("delete.cancel")}
            </Button>
          ) : undefined
        }
      >
        {r.status === "running"
          ? t("delete.running")
          : t("delete.scheduled", {
              date: formatDate(r.scheduled_for ?? ""),
              count: days,
            })}
      </Banner>
      {/* #36: what the law keeps after deletion, once a deletion is scheduled (the API has no preview before: FE #285) */}
      {r.retention_summary && <div className="mt-3"><RetentionSummary items={r.retention_summary} /></div>}
    </div>
  );
}

export function DeleteWorkspaceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useSettingsT();
  const ws = useWorkspace();
  const request = useRequestDeletion();
  const errorText = useErrorText();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const name = ws.data?.name ?? "";
  const ok = !!name && deletionConfirmed(name, typed);
  const close = () => {
    setTyped("");
    setError(null);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("delete.title")}
      description={t("delete.description", { days: DELETE_GRACE_DAYS })}
      dismissible={!request.isPending}
      footer={
        <DialogFooter>
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="dangerSolid"
            disabled={!ok}
            loading={request.isPending}
            onClick={async () => {
              setError(null);
              try {
                await request.mutateAsync(typed);
                close();
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            {t("delete.confirm")}
          </Button>
        </DialogFooter>
      }
    >
      <div className="flex flex-col gap-4">
        <ul className="m-0 flex list-disc flex-col gap-1.5 ps-5 text-[13px] leading-5 text-ink-3">
          <li>{t("delete.point1", { days: DELETE_GRACE_DAYS })}</li>
          <li>{t("delete.point2")}</li>
          <li>{t("delete.point3")}</li>
        </ul>
        <Callout tone="warn">{t("delete.exportFirst")}</Callout>
        <TextInput label={t("delete.typeName", { name })} value={typed} onChange={setTyped} autoComplete="off" error={error} />
      </div>
    </Dialog>
  );
}
