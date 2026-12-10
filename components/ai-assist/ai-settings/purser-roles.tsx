// AIA-06 "Who can use Purser" (under the Purser switch), and the not-for-your-role state of the composer
"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { isApiError } from "@/lib/api/core/errors";
import { useAiSettings, useSaveAiSettings, type AiWorkspaceSettings } from "@/lib/api/autonomy";
import { splitRoles, type RoleInfo } from "@/lib/api/roles";
import { useRoles } from "@/lib/api/roles/hooks";
import type { Schema } from "@/lib/api/core/typed";
import { Button, ButtonLink, Checkbox, RadioGroup, Skeleton, useToast } from "@/components/ui";
import { ErrorPanel } from "@/components/patterns";
import { StaleDialog, isStale } from "../shared";

type Role = Schema<"Role">;
type Mode = "everyone" | "chosen";

/** Ids of the custom roles a 422 `custom_role_not_found` names. */
function missingIds(err: unknown): string[] {
  if (!isApiError(err) || err.code !== "custom_role_not_found") return [];
  const ids = err.problem.details?.ids;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
}

export function PurserRoles() {
  const settings = useAiSettings();
  const roles = useRoles();
  if (settings.isLoading || roles.isLoading) {
    return (
      <div data-testid="purser-roles-loading" className="border-t border-line-soft px-5 py-4" aria-hidden="true">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mt-3 h-24" />
      </div>
    );
  }
  if (settings.error || roles.error) {
    return (
      <div className="border-t border-line-soft px-5 py-4">
        <ErrorPanel
          error={settings.error ?? roles.error}
          onRetry={() => {
            void settings.refetch();
            void roles.refetch();
          }}
        />
      </div>
    );
  }
  if (!settings.data) return null;
  return <PurserRolesForm data={settings.data} roles={roles.data ?? []} onReload={() => void settings.refetch()} />;
}

function PurserRolesForm({ data, roles, onReload }: { data: AiWorkspaceSettings; roles: RoleInfo[]; onReload: () => void }) {
  const t = useT("purser");
  const toast = useToast();
  const errorText = useErrorText();
  const canManage = usePermission("settings:manage");
  const save = useSaveAiSettings();

  const [mode, setMode] = useState<Mode>(data.purser_roles == null ? "everyone" : "chosen");
  const [fixed, setFixed] = useState<Set<Role>>(new Set<Role>(["owner", ...(data.purser_roles ?? [])]));
  const [custom, setCustom] = useState<Set<string>>(new Set(data.purser_custom_role_ids));
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [stale, setStale] = useState(false);

  // A save (or a reload after a conflict) brings a new version: start again from what the server holds.
  const [seen, setSeen] = useState(data.version);
  if (seen !== data.version) {
    setSeen(data.version);
    setMode(data.purser_roles == null ? "everyone" : "chosen");
    setFixed(new Set<Role>(["owner", ...(data.purser_roles ?? [])]));
    setCustom(new Set(data.purser_custom_role_ids));
    setGone(new Set());
  }

  const split = useMemo(() => splitRoles(roles), [roles]);

  // Ids the server refused: shown with Remove whatever the mode (in "Only these roles" the live ones show on their own row).
  const orphans = [...gone].filter((id) => mode !== "chosen" || !split.custom.some((r) => r.id === id));
  const readOnly = !canManage;
  const toggleFixed = (r: Role, on: boolean) => setFixed((s) => new Set(on ? [...s, r] : [...s].filter((x) => x !== r)));
  const toggleCustom = (id: string, on: boolean) => {
    setCustom((s) => new Set(on ? [...s, id] : [...s].filter((x) => x !== id)));
    setGone((g) => new Set([...g].filter((x) => x !== id)));
  };

  const onSave = () =>
    save.mutate(
      {
        version: data.version,
        body: {
          daily_auto_cap: data.daily_auto_cap,
          anomaly_hold: data.anomaly_hold,
          digest: data.digest,
          desk_case_budget_usd: data.desk_case_budget_usd,
          purser_roles: mode === "everyone" ? null : [...fixed],
          // "Everyone" leaves the custom roles as they are (omitted = unchanged), so a stored dead id cannot block it.
          ...(mode === "everyone" ? {} : { purser_custom_role_ids: [...custom] }),
        },
      },
      {
        onSuccess: () => toast(t("switches.purserRoles.saved"), { tone: "ok" }),
        onError: (e) => {
          const ids = missingIds(e);
          if (ids.length) setGone(new Set(ids));
          else if (isStale(e)) setStale(true);
          else toast(errorText(e), { tone: "block" });
        },
      },
    );

  const rowClass = "flex items-center rounded-control px-1";
  const checkClass = "min-h-11 flex-1 items-center";
  return (
    <div data-testid="purser-roles" className="flex flex-col gap-4 border-t border-line-soft px-5 py-4">
      <div>
        <h3 className="m-0 text-[13.5px] font-medium text-ink">{t("switches.purserRoles.title")}</h3>
        <p className="m-0 mt-0.5 text-[12.5px] leading-[18px] text-ink-3">{t("switches.purserRoles.description")}</p>
        {readOnly && <p className="m-0 mt-1.5 text-[12px] text-ink-4">{t("switches.purserRoles.readOnly")}</p>}
      </div>
      <RadioGroup<Mode>
        label={t("switches.purserRoles.title")}
        value={mode}
        onChange={setMode}
        disabled={readOnly}
        options={[
          { value: "everyone", label: t("switches.purserRoles.everyone"), description: t("switches.purserRoles.everyoneHint") },
          { value: "chosen", label: t("switches.purserRoles.chosen"), description: t("switches.purserRoles.chosenHint") },
        ]}
      />
      {mode === "chosen" && (
        <div className="flex flex-col gap-3">
          <ul aria-label={t("switches.purserRoles.fixedLabel")} className="m-0 grid list-none grid-cols-1 gap-0.5 p-0">
            {split.fixed.map((r) => {
              const role = r.role as Role;
              const owner = role === "owner";
              return (
                <li key={role} className={rowClass}>
                  <Checkbox
                    className={checkClass}
                    checked={owner || fixed.has(role)}
                    onChange={(on) => toggleFixed(role, on)}
                    disabled={owner || readOnly}
                    label={r.label}
                    description={owner ? t("switches.purserRoles.ownerHint") : undefined}
                  />
                </li>
              );
            })}
          </ul>
          {split.custom.length > 0 && (
            <ul aria-label={t("switches.purserRoles.customLabel")} className="m-0 grid list-none grid-cols-1 gap-0.5 p-0">
              {split.custom.map((r) => (
                <li key={r.id} className={cn(rowClass, "flex-wrap gap-x-3")}>
                  <Checkbox className={checkClass} checked={custom.has(r.id)} onChange={(on) => toggleCustom(r.id, on)} disabled={readOnly} label={r.label} invalid={gone.has(r.id)} />
                  {gone.has(r.id) && (
                    <span role="alert" className="text-[12px] text-block-ink">
                      {t("switches.purserRoles.roleGone")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {orphans.length > 0 && (
        <ul aria-label={t("switches.purserRoles.customLabel")} className="m-0 grid list-none grid-cols-1 gap-0.5 p-0">
              {orphans.map((id) => (
                  <li key={id} className={cn(rowClass, "min-h-11 gap-3")}>
                    <span role="alert" className="text-[12px] text-block-ink">
                      {t("switches.purserRoles.roleGone")}
                    </span>
                    {!readOnly && (
                      <Button size="sm" variant="ghost" onClick={() => toggleCustom(id, false)}>
                        {t("switches.purserRoles.remove")}
                      </Button>
                    )}
                  </li>
                ))}
        </ul>
      )}
      {!readOnly && (
        <div>
          <Button variant="primary" onClick={onSave} loading={save.isPending} disabled={save.isPending}>
            {t("switches.purserRoles.save")}
          </Button>
        </div>
      )}
      <StaleDialog
        open={stale}
        onClose={() => setStale(false)}
        onReload={onReload}
        noun={t("switches.purserRoles.noun")}
      />
    </div>
  );
}

/** Shown in place of the question box when the person's role isn't switched on for Purser. */
export function PurserNotForRole({ compact }: { compact?: boolean }) {
  const t = useT("purser");
  const canManage = usePermission("settings:manage");
  return (
    <div role="status" data-testid="purser-not-for-role" className={cn("flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-subtle text-[13px] text-ink-3", compact ? "px-3 py-2.5" : "px-4 py-3")}>
      <span className="min-w-0 flex-1">{t("access.notForRole")}</span>
      {canManage && (
        <ButtonLink href="/settings/ai" variant="secondary" size="sm">
          {t("common.aiSettings")}
        </ButtonLink>
      )}
    </div>
  );
}
