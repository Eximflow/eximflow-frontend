"use client";

// Who may edit or archive a logged call or meeting, and the sentences for its write errors.
import { useCallback } from "react";
import { useT } from "@/lib/i18n";
import { errorText } from "@/lib/i18n/errors";
import { ApiError } from "@/lib/api/core/errors";
import { useOp } from "@/lib/api/core/hooks";
import { INTERACTION_EDIT_DAYS } from "@/lib/api/messages/logic";
import type { Interaction } from "@/lib/api/messages/types";
import { usePermission } from "@/lib/permissions";

export function canEditInteraction(i: Pick<Interaction, "created_by" | "created_at" | "archived_at">, meId: string | undefined, now = Date.now()): boolean {
  return !!meId && i.created_by === meId && !i.archived_at && now - Date.parse(i.created_at) <= INTERACTION_EDIT_DAYS * 86_400_000;
}

export function canArchiveInteraction(i: Pick<Interaction, "created_by" | "archived_at">, meId: string | undefined, isManager: boolean): boolean {
  return !i.archived_at && ((!!meId && i.created_by === meId) || isManager);
}

/** Who I am and whether I manage settings, for the row actions. */
export function useInteractionActor(): { meId: string | undefined; isManager: boolean } {
  const me = useOp("me", undefined, { staleTime: 5 * 60_000 });
  const isManager = usePermission("settings:manage");
  return { meId: me.data?.user_id, isManager };
}

/** One sentence for an interaction write that failed: author, edit window, removed and stale-version errors have their own copy. */
export function useInteractionErrorText(): (err: unknown) => string {
  const t = useT("inbox");
  const c = useT("common");
  return useCallback(
    (err: unknown) => {
      if (err instanceof ApiError) {
        if (err.code === "interaction_not_author") return t("interaction.errors.notAuthor");
        if (err.code === "interaction_edit_window_closed") return t("interaction.errors.windowClosed");
        if (err.code === "interaction_archived") return t("interaction.errors.archived");
        if (err.status === 412 || err.status === 428) return t("interaction.errors.changed");
      }
      return errorText(c, err);
    },
    [t, c],
  );
}
