"use client";

import { useMemo, useState } from "react";
import { useMembers } from "@/lib/api/reference";
import type { AlertItem } from "@/lib/api/alerts";
import { Button, Dialog, DialogBody, Select } from "@/components/ui";
import type { AlertsT } from "./use-alerts-t";
import { useAlertActions } from "./use-alert-actions";

type Member = { user_id: string; full_name: string; email?: string; status?: string };

/** The active members, by name: the people an alert can be assigned to. */
export function useAssignableMembers(): { options: { value: string; label: string; hint?: string }[]; loading: boolean } {
  const members = useMembers();
  const options = useMemo(
    () =>
      ((members.data ?? []) as Member[])
        .filter((m) => (m.status ?? "active") === "active")
        .map((m) => ({ value: m.user_id, label: m.full_name, hint: m.email }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [members.data],
  );
  return { options, loading: members.isLoading };
}

/**
 * Assign an alert to an active member, or take it off its person. The member is told in the app; nothing is sent
 * from here. The server's `assignee_not_member` message shows inline. The success toast comes after the 200.
 */
export function AssignDialog({ item, t, onClose }: { item: Pick<AlertItem, "key" | "title" | "assignee_user_id" | "assignee_name">; t: AlertsT; onClose: () => void }) {
  const actions = useAlertActions();
  const { options, loading } = useAssignableMembers();
  const [who, setWho] = useState(item.assignee_user_id ?? "");
  const [error, setError] = useState<string | null>(null);

  const send = async (userId: string | null) => {
    setError(null);
    const res = await actions.assign(item, userId);
    if (res.ok) onClose();
    else if (res.inline) setError(res.inline);
    else onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("assign.title")}
      description={item.title}
      size="sm"
      dismissible={!actions.busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={actions.busy}>
            {t("cancel")}
          </Button>
          {item.assignee_user_id && (
            <Button variant="secondary" onClick={() => void send(null)} disabled={actions.busy}>
              {t("assign.unassign")}
            </Button>
          )}
          <Button variant="primary" onClick={() => void send(who)} disabled={!who || loading} loading={actions.busy}>
            {t("assign.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <Select
          label={t("assign.member")}
          value={who}
          onChange={(v) => {
            setWho(v);
            setError(null);
          }}
          options={options}
          placeholder={t("assign.placeholder")}
          error={error}
        />
      </DialogBody>
    </Dialog>
  );
}
