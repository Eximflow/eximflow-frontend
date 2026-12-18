"use client";

import { useApproval } from "@/lib/api/approvals/hooks";
import type { Approval } from "@/lib/api/approvals/types";
import { useAiT } from "../shared";

export function DeliveryStatus({ approval }: { approval: Approval }) {
  const { t, tx } = useAiT();
  const current = useApproval(approval.outbox_status === "pending" || approval.outbox_status === "dispatching" ? approval.id : null, true);
  const state = current.data?.outbox_status ?? approval.outbox_status;
  if (state === "sent") return t("approvals.undo.sent");
  if (state === "failed") return <span role="alert">{t("approvals.tray.failed")}</span>;
  if (state === "cancelled") return tx("statuses.cancelled");
  if (state === "pending" || state === "dispatching") return t("approvals.tray.pending");
  return tx(`statuses.${approval.status}`);
}
