"use client";

// SET-19 API keys: the namespace translator, scope labels from the server and the member cell.
import { useCallback, useMemo } from "react";
import type { ApiKey, ApiScope } from "@/lib/api/api-keys";
import { useApiScopes } from "@/lib/api/api-keys/hooks";
import { useMembers } from "@/lib/api/members/hooks";
import { useT } from "@/lib/i18n";
import type { Tx } from "../kit";

export function useApiKeysT() {
  const t = useT("api-keys");
  return { t, tx: t as unknown as Tx };
}

/** Scope key → the server's label (`list_api_scopes`), falling back to the key while the catalogue loads. */
export function useScopeLabel() {
  const scopes = useApiScopes();
  const labels = useMemo(() => new Map((scopes.data ?? []).map((s) => [s.key, s.label])), [scopes.data]);
  return useCallback((key: ApiScope) => labels.get(key) ?? key, [labels]);
}

/** Member name, greyed with "(deactivated)" when the member it acts as is switched off. */
export function MemberName({ member }: { member: ApiKey["member"] }) {
  const { t } = useApiKeysT();
  const members = useMembers();
  if (!member) return <span className="text-ink-4">{t("values.noMember")}</span>;
  const inactive = members.data?.find((m) => m.membership_id === member.id)?.status === "disabled";
  return inactive ? <span className="text-ink-4">{t("values.memberInactive", { name: member.name })}</span> : <span className="text-ink-2">{member.name}</span>;
}
