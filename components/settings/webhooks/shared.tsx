"use client";

// SET-20 webhooks: the namespace translator, event labels from the server and the role picker's options.
import { useCallback, useMemo } from "react";
import type { Permission } from "@/lib/api/roles/logic";
import { useRoles } from "@/lib/api/roles/hooks";
import { useWebhookEvents } from "@/lib/api/webhooks/hooks";
import { useT } from "@/lib/i18n";
import { usePermissions } from "@/lib/permissions";
import type { Option } from "@/components/ui/combobox";
import type { Tx } from "../kit";

export function useWebhooksT() {
  const t = useT("webhooks");
  return { t, tx: t as unknown as Tx };
}

/** Event key → the server's label (`list_webhook_events`), falling back to the key while the catalogue loads. */
export function useEventLabel() {
  const events = useWebhookEvents();
  const labels = useMemo(() => new Map((events.data ?? []).map((e) => [e.key, e.label])), [events.data]);
  return useCallback((key: string) => labels.get(key) ?? key, [labels]);
}

export interface RoleChoice {
  value: string;
  label: string;
  permissions: ReadonlySet<Permission>;
}

/**
 * The roles a subscription can act as, from `GET /roles` (read-only use of the roles module): every fixed role but
 * owner (ADR 0147 §1), then custom roles (`kind: custom`, `id`), offering only roles whose permissions are within
 * yours (the server refuses wider ones with 403 `role_wider_than_you`). The edit form keeps the current role visible.
 */
export function useRoleChoices() {
  const { t } = useWebhooksT();
  const roles = useRoles();
  const { permissions: mine } = usePermissions();
  const choices = useMemo<RoleChoice[]>(
    () =>
      (roles.data ?? [])
        .filter((r) => (r.kind === "custom" ? !!r.id && !r.archived_at : !!r.role && r.role !== "owner"))
        .map((r) => ({ value: r.kind === "custom" ? `custom:${r.id}` : `role:${r.role}`, label: r.label, permissions: new Set(r.permissions.map((p) => p.key)) }))
        .filter((c) => [...c.permissions].every((p) => mine.includes(p))),
    [roles.data, mine],
  );
  const options: Option[] = choices.map((c) => ({ value: c.value, label: c.label, group: c.value.startsWith("custom:") ? t("form.customRoles") : t("form.fixedRoles") }));
  return { choices, options, loading: roles.isPending };
}
