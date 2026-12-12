"use client";

import { useQueryClient } from "@tanstack/react-query";
import { alertKeys, type AlertItem, type SnoozeWhen } from "@/lib/api/alerts";
import { useAssignAlert, useSnoozeAlert, useUnsnoozeAlert } from "@/lib/api/alerts/hooks";
import { isApiError } from "@/lib/api/core/errors";
import { permissionText, usePatternsT } from "@/components/patterns";
import { useToast } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { useAlertsT } from "./use-alerts-t";

/** The error codes a dialog shows inline, in the server's words. */
const INLINE = new Set(["snooze_range", "assignee_not_member"]);

export type WriteResult = { ok: true; item: AlertItem } | { ok: false; inline: string | null };

/**
 * The three writes with their toasts and error rules, shared by the row, the snooze menu and the dialogs.
 * 403: a toast naming the missing permission. 404 `alert_not_found`: "This alert no longer applies" and the list
 * refetches. 422 `snooze_range` / `assignee_not_member`: returned as `inline` for the dialog to show. Nothing is
 * announced as done before the server answers 200.
 */
export function useAlertActions() {
  const t = useAlertsT();
  const pt = usePatternsT();
  const toast = useToast();
  const client = useQueryClient();
  const snooze = useSnoozeAlert();
  const unsnooze = useUnsnoozeAlert();
  const assign = useAssignAlert();

  const fail = (e: unknown): { ok: false; inline: string | null } => {
    if (isApiError(e, "forbidden")) {
      const needed = e.problem.details?.permission;
      // The server's 403 body does not name the permission; without it the line stays neutral.
      toast(typeof needed === "string" ? permissionText(pt, needed) : t("forbidden"), { tone: "block" });
      return { ok: false, inline: null };
    }
    if (isApiError(e) && (e.code === "alert_not_found" || e.kind === "not_found")) {
      toast(t("gone"), { tone: "warn" });
      void client.invalidateQueries({ queryKey: alertKeys.all });
      return { ok: false, inline: null };
    }
    if (isApiError(e) && e.code && INLINE.has(e.code)) return { ok: false, inline: e.message };
    toast(e instanceof Error ? e.message : String(e), { tone: "block" });
    return { ok: false, inline: null };
  };

  const undoSnooze = async (key: string) => {
    try {
      await unsnooze.unsnooze(key);
      toast(t("snooze.undone"), { tone: "info" });
    } catch (e) {
      fail(e);
    }
  };

  return {
    busy: snooze.isPending || unsnooze.isPending || assign.isPending,
    /** Snooze for `days` or until an instant; on 200 the toast offers Undo (which sends the DELETE). */
    snooze: async (item: Pick<AlertItem, "key">, when: SnoozeWhen): Promise<WriteResult> => {
      try {
        const updated = await snooze.snooze(item.key, when);
        const until = updated.snoozed_until;
        toast(t("snooze.done", { date: until ? formatDate(until, { day: "numeric", month: "short", year: "numeric" }) : "" }), { tone: "ok", undo: () => void undoSnooze(item.key) });
        return { ok: true, item: updated };
      } catch (e) {
        return fail(e);
      }
    },
    /** Assign to a member, or take the alert off its person with `null`. */
    assign: async (item: Pick<AlertItem, "key">, userId: string | null): Promise<WriteResult> => {
      try {
        const updated = await assign.assign(item.key, userId);
        toast(userId ? t("assign.done", { name: updated.assignee_name ?? "" }) : t("assign.cleared"), { tone: "ok" });
        return { ok: true, item: updated };
      } catch (e) {
        return fail(e);
      }
    },
  };
}
