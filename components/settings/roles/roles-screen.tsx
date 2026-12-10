"use client";

// SET-07 Roles and permissions: one `list_roles` call; fixed roles read-only, custom roles (ADR 0145) editable.
import Link from "next/link";
import { useMemo, useState } from "react";
import { ALWAYS_GRANTED, PERMISSION_GROUPS, ROLE_DESCRIPTION_MAX, ROLE_NAME_MAX, callerHiddenFields, roleWithin, dependentMembers, grantablePermissions, hides, permissionKeys, splitRoles, withCallerHidden, type Permission, type Role } from "@/lib/api/roles/logic";
import type { AccessCatalogue, CustomRole, FieldClass, HiddenField, RoleInfo, SensitiveResource } from "@/lib/api/roles";
import { useAccessCatalogue, useArchiveCustomRole, useCreateCustomRole, useRoles, useUpdateCustomRole } from "@/lib/api/roles/hooks";
import { ApiError } from "@/lib/api/core/errors";
import { useMe } from "@/lib/api/me";
import { usePermissions } from "@/lib/permissions";
import { Button, Checkbox, ConfirmDialog, Drawer, Pill, Select, TextInput, Textarea } from "@/components/ui";
import { IconCheck, IconPlus, IconEdit, IconArchive } from "@/components/ui/icons";
import { useErrorText } from "@/lib/i18n/errors";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { DrawerBody, Panel, PanelHead, QueryGate, SettingsPage, useHas, useLabel, useSettingsT } from "../kit";
import { useRoleText } from "../users/users-screen";

const OTHER_GROUP = "other";

/** Permission rows for the matrix and the editor: the known groups, then anything else the server knows. */
function permissionGroups(extra: Iterable<Permission>): { key: string; permissions: Permission[] }[] {
  const known = new Set(PERMISSION_GROUPS.flatMap((g) => g.permissions));
  const rest = [...new Set(extra)].filter((p) => !known.has(p)).sort();
  return [...PERMISSION_GROUPS.map((g) => ({ key: g.key, permissions: [...g.permissions] })), ...(rest.length ? [{ key: OTHER_GROUP, permissions: rest }] : [])];
}

/** Permission and field labels: the catalogue's translation, else the server's English label. */
function useAccessText() {
  const { t } = useSettingsT();
  const label = useLabel();
  return {
    perm: (p: Permission, fallback?: string) => label("perm", p.replace(":", "_"), fallback ?? p),
    group: (key: string) => (key === OTHER_GROUP ? t("roles.permGroupOther") : t(`permGroups.${key}` as "permGroups.workspace")),
    fieldClass: (c: FieldClass, fallback?: string) => label("roles.fieldClass", c, fallback ?? c),
    hidden: (c: FieldClass) => label("roles.hidden", c, c),
    resource: (r: SensitiveResource, fallback?: string) => label("roles.resource", r, fallback ?? r),
  };
}

export function RolesScreen() {
  const { t } = useSettingsT();
  const role = useRoleText();
  const text = useAccessText();
  const has = useHas();
  const { permissions: mine } = usePermissions();
  const canManage = has("members:manage");
  const q = useRoles();
  const archive = useArchiveCustomRole();
  const toast = useToast();
  const errorText = useErrorText();
  const [editing, setEditing] = useState<CustomRole | "new" | null>(null);
  const [archiving, setArchiving] = useState<CustomRole | null>(null);
  const [archiveError, setArchiveError] = useState<{ message: string; members: number | null } | null>(null);
  const { fixed, custom } = useMemo(() => splitRoles(q.data ?? []), [q.data]);
  const me = useMe();
  const callerHidden = useMemo(() => callerHiddenFields(me.data?.hidden_fields, mine), [me.data?.hidden_fields, mine]);
  // Backend `is_within`: no permission the caller lacks, and hides at least what the caller can't see.
  const editable = (r: CustomRole) => canManage && roleWithin(r, mine, callerHidden);
  const closeArchive = () => {
    setArchiving(null);
    setArchiveError(null);
  };

  return (
    <SettingsPage
      screen="SET-07"
      title={t("sections.roles.label")}
      description={t("roles.intro")}
      actions={
        canManage ? (
          <Button variant="secondary" size="sm" icon={<IconPlus size={13} />} onClick={() => setEditing("new")}>
            {t("roles.newRole")}
          </Button>
        ) : null
      }
    >
      <QueryGate query={q} skeleton={<div className="skeleton h-[420px] rounded-card" />}>
        {() => (
          <>
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4" aria-label={t("roles.fixedTitle")}>
              {fixed.map((info) => {
                const r = info.role as Role;
                return (
                  <li key={r}>
                    <Panel className="flex h-full flex-col gap-1.5 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <span className="text-[14px] font-semibold text-ink">{role.name(r)}</span>
                          <Pill>{t("roles.kind.fixed")}</Pill>
                        </span>
                        <Link href={`/settings/users?q=${r}`} className="hit-y text-[12px] text-action hover:underline">
                          {t("roles.members", { count: info.member_count })}
                        </Link>
                      </div>
                      <p className="m-0 text-[12.5px] leading-[18px] text-ink-4">{role.description(r)}</p>
                      {info.sees_full_bank_details && <Pill className="mt-auto self-start">{t("roles.seesBank")}</Pill>}
                    </Panel>
                  </li>
                );
              })}
            </ul>
            <p className="m-0 -mt-2 text-[12px] text-ink-4">{t("roles.fixedReadOnly")}</p>
            <Matrix fixed={fixed} custom={custom} />

            <Panel as="section" aria-labelledby="custom-roles-h">
              <PanelHead title={<span id="custom-roles-h">{t("roles.customTitle")}</span>} meta={t("roles.customMeta")} />
              {custom.length === 0 ? (
                <p className="m-0 px-4 py-6 text-[13px] text-ink-4">{t("roles.customEmpty")}</p>
              ) : (
                <ul className="m-0 list-none divide-y divide-hairline p-0">
                  {custom.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-medium text-ink">{r.label}</span>
                          <Pill tone="info">{t("roles.kind.custom")}</Pill>
                          {hiddenClasses(r.hidden_fields ?? []).map(([c, everywhere]) => (
                            <Pill key={c} tone="warn">
                              {everywhere ? t("roles.hides", { what: text.hidden(c) }) : t("roles.hidesSome", { what: text.hidden(c) })}
                            </Pill>
                          ))}
                          <span className="text-[12px] text-ink-4">{t("roles.members", { count: r.member_count })}</span>
                        </div>
                        <p className="m-0 mt-0.5 text-[12.5px] text-ink-4">{r.description || t("roles.permCount", { count: r.permissions.length })}</p>
                        {canManage && !editable(r) && <p className="m-0 mt-0.5 text-[12px] text-ink-4">{t("roles.wider")}</p>}
                      </div>
                      {editable(r) && (
                        <div className="flex gap-1.5">
                          <Button size="sm" variant="ghost" icon={<IconEdit size={13} />} onClick={() => setEditing(r)}>
                            {t("common.edit")}
                          </Button>
                          <Button size="sm" variant="ghost" icon={<IconArchive size={13} />} onClick={() => setArchiving(r)}>
                            {t("common.archive")}
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </>
        )}
      </QueryGate>

      <CustomRoleDrawer editing={editing} fixed={fixed} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!archiving}
        onClose={closeArchive}
        tone="danger"
        title={t("roles.archiveTitle", { name: archiving?.label ?? "" })}
        confirmLabel={t("roles.archiveConfirm")}
        onConfirm={async () => {
          const r = archiving!;
          setArchiveError(null);
          try {
            await archive.mutateAsync(r);
            closeArchive();
            toast(t("common.archivedToast", { name: r.label }), { tone: "ok" });
          } catch (err) {
            // 409 has_dependents: keep the dialog open with the server's words and who still holds the role.
            if (err instanceof ApiError && err.status === 409) setArchiveError({ message: errorText(err), members: dependentMembers(err.problem.details as Record<string, unknown> | null) });
            else {
              closeArchive();
              toast(errorText(err), { tone: "block" });
            }
          }
        }}
      >
        {archiveError ? (
          <span role="alert" className="flex flex-col gap-1 text-block-ink">
            <span>{archiveError.message}</span>
            {archiveError.members ? <span>{t("roles.archiveBlocked", { count: archiveError.members })}</span> : null}
          </span>
        ) : archiving?.member_count ? (
          t("roles.archiveInUse", { count: archiving.member_count })
        ) : (
          t("roles.archiveBody")
        )}
      </ConfirmDialog>
    </SettingsPage>
  );
}

/** Field classes a role hides, and whether everywhere (true) or only on some records (false). */
function hiddenClasses(rules: readonly HiddenField[]): [FieldClass, boolean][] {
  const out = new Map<FieldClass, boolean>();
  for (const r of rules) out.set(r.field_class, (out.get(r.field_class) ?? false) || r.resource == null);
  return [...out.entries()];
}

/** Rows = permissions grouped; columns = roles (from the server). Scrolls sideways inside its box on small screens. */
function Matrix({ fixed, custom }: { fixed: RoleInfo[]; custom: CustomRole[] }) {
  const { t } = useSettingsT();
  const role = useRoleText();
  const text = useAccessText();
  const all = [...fixed, ...custom];
  const serverLabels = new Map(all.flatMap((r) => r.permissions.map((p) => [p.key, p.label] as const)));
  const groups = permissionGroups(serverLabels.keys());
  const cols = all.map((r) => {
    const set = new Set(permissionKeys(r));
    return { key: r.id ?? r.role ?? r.label, label: r.role && !r.id ? role.name(r.role) : r.label, has: (p: Permission) => set.has(p) };
  });
  return (
    <Panel as="section" aria-labelledby="matrix-h" className="overflow-hidden">
      <PanelHead title={<span id="matrix-h">{t("roles.matrixTitle")}</span>} meta={t("roles.matrixMeta")} />
      <div role="region" aria-labelledby="matrix-h" tabIndex={0} className="overflow-x-auto outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-action)]">
        <table className="w-full min-w-[760px] border-collapse text-[13px]">
          <caption className="sr-only">{t("roles.matrixTitle")}</caption>
          <thead>
            <tr className="border-b border-line-soft">
              <th scope="col" className="sticky start-0 z-[1] bg-panel px-4 py-2.5 text-start text-[12px] font-medium text-ink-4">
                {t("roles.permission")}
              </th>
              {cols.map((c) => (
                <th key={c.key} scope="col" className="px-2 py-2.5 text-center text-[12px] font-medium text-ink-3">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.key}>
              <tr>
                <th colSpan={cols.length + 1} scope="colgroup" className="eyebrow bg-subtle px-4 py-1.5 text-start text-ink-4">
                  {text.group(g.key)}
                </th>
              </tr>
              {g.permissions.map((p) => (
                <tr key={p} className="border-b border-hairline last:border-0 hover:bg-subtle/60">
                  <th scope="row" className="sticky start-0 z-[1] bg-panel px-4 py-2 text-start font-normal text-ink-2">
                    {text.perm(p, serverLabels.get(p))}
                  </th>
                  {cols.map((c) => (
                    <td key={c.key} className="px-2 py-2 text-center">
                      {c.has(p) ? (
                        <IconCheck size={14} className="inline text-ok-ink" aria-label={t("roles.yes")} />
                      ) : (
                        <span className="text-ink-6" aria-label={t("roles.no")}>
                          –
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Panel>
  );
}

function CustomRoleDrawer({ editing, fixed, onClose }: { editing: CustomRole | "new" | null; fixed: RoleInfo[]; onClose: () => void }) {
  const { t } = useSettingsT();
  const r = editing === "new" ? null : editing;
  const catalogue = useAccessCatalogue({ enabled: !!editing });
  return (
    <Drawer open={!!editing} onClose={onClose} title={r ? t("roles.editTitle", { name: r.label }) : t("roles.newRole")} description={t("roles.drawerBody")} size="md">
      {editing && (
        <DrawerBody>
          <QueryGate query={catalogue}>{() => <CustomRoleForm key={r?.id ?? "new"} role={r} fixed={fixed} catalogue={catalogue.data!} onDone={onClose} />}</QueryGate>
        </DrawerBody>
      )}
    </Drawer>
  );
}

type Draft = { name: string; description: string; permissions: Permission[]; hidden: HiddenField[] };

function CustomRoleForm({ role: existing, fixed, catalogue, onDone }: { role: CustomRole | null; fixed: RoleInfo[]; catalogue: AccessCatalogue; onDone: () => void }) {
  const { t } = useSettingsT();
  const role = useRoleText();
  const text = useAccessText();
  const me = useMe();
  const { permissions: mine } = usePermissions();
  const create = useCreateCustomRole();
  const update = useUpdateCustomRole();
  const errorText = useErrorText();
  const grantable = useMemo(() => grantablePermissions(catalogue.permissions, mine), [catalogue.permissions, mine]);
  // What the caller can't see stays hidden on any role they make (explicit rules plus what their permissions hide).
  const callerHidden = useMemo(() => callerHiddenFields(me.data?.hidden_fields, mine), [me.data?.hidden_fields, mine]);
  const starts = fixed.filter((r) => r.role && r.role !== "owner");
  const [start, setStart] = useState<string>(starts.some((r) => r.role === "sales") ? "sales" : (starts[0]?.role ?? ""));
  const startPermissions = (key: string) => permissionKeys(starts.find((r) => r.role === key) ?? { permissions: [] }).filter((p) => grantable.has(p));
  const [v, setV] = useState<Draft>(() =>
    existing
      ? { name: existing.label, description: existing.description, permissions: permissionKeys(existing), hidden: withCallerHidden(existing.hidden_fields ?? [], callerHidden) }
      : { name: "", description: "", permissions: startPermissions(start), hidden: callerHidden },
  );
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const busy = create.isPending || update.isPending;
  const labels = new Map(catalogue.permissions.map((p) => [p.key, p.label] as const));
  const groups = permissionGroups(catalogue.permissions.map((p) => p.key));
  const togglePerm = (p: Permission, on: boolean) => setV((x) => ({ ...x, permissions: on ? [...new Set([...x.permissions, p])] : x.permissions.filter((y) => y !== p) }));
  const setHidden = (h: HiddenField, on: boolean) =>
    setV((x) => {
      const others = x.hidden.filter((y) => !(y.field_class === h.field_class && (y.resource ?? null) === (h.resource ?? null)));
      return { ...x, hidden: withCallerHidden(on ? [...others, h] : others, callerHidden) };
    });
  const nameError = !tried ? null : !v.name.trim() ? t("roles.errors.name") : v.name.trim().length > ROLE_NAME_MAX ? t("roles.errors.nameLong", { max: ROLE_NAME_MAX }) : null;
  const descriptionError = tried && v.description.trim().length > ROLE_DESCRIPTION_MAX ? t("roles.errors.descriptionLong", { max: ROLE_DESCRIPTION_MAX }) : null;

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (!v.name.trim() || v.name.trim().length > ROLE_NAME_MAX || v.description.trim().length > ROLE_DESCRIPTION_MAX) return;
        setError(null);
        const body = { name: v.name.trim(), description: v.description.trim() || null, permissions: [...new Set([ALWAYS_GRANTED, ...v.permissions])], hidden_fields: withCallerHidden(v.hidden, callerHidden) };
        try {
          if (existing) await update.mutateAsync({ role: existing, patch: body });
          else await create.mutateAsync(body);
          onDone();
        } catch (err) {
          // 403 (wider than you) and 422 (owner-only permission, invalid rule) come back in the server's words.
          setError(errorText(err));
        }
      }}
    >
      <TextInput label={t("roles.fields.name")} value={v.name} onChange={(name) => setV((x) => ({ ...x, name }))} error={nameError} placeholder={t("roles.placeholders.name")} />
      <Textarea label={t("roles.fields.description")} value={v.description} onChange={(description) => setV((x) => ({ ...x, description }))} rows={2} maxLength={ROLE_DESCRIPTION_MAX} error={descriptionError} />
      {!existing && starts.length > 0 && (
        <Select
          label={t("roles.fields.basedOn")}
          value={start}
          onChange={(b) => {
            setStart(b);
            setV((x) => ({ ...x, permissions: startPermissions(b) }));
          }}
          options={starts.map((b) => ({ value: b.role!, label: role.name(b.role!) }))}
          hint={t("roles.help.basedOn")}
        />
      )}
      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-2 text-[13px] font-medium text-ink">{t("roles.fields.permissions")}</legend>
        {groups.map((g) => (
          <div key={g.key} className="flex flex-col gap-1.5">
            <div className="eyebrow text-ink-4">{text.group(g.key)}</div>
            <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              {g.permissions
                .filter((p) => labels.has(p))
                .map((p) => (
                  <Checkbox key={p} checked={p === ALWAYS_GRANTED || v.permissions.includes(p)} disabled={!grantable.has(p)} onChange={(on) => togglePerm(p, on)} label={text.perm(p, labels.get(p))} />
                ))}
            </div>
          </div>
        ))}
        <p className="m-0 text-[12px] text-ink-4">{t("roles.help.ownerOnly")}</p>
        <p className="m-0 text-[12px] text-ink-4">{t("roles.help.notYours")}</p>
      </fieldset>
      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-2 text-[13px] font-medium text-ink">{t("roles.fields.hidden")}</legend>
        {catalogue.field_classes.map(({ key, label }) => {
          const c = key as FieldClass;
          const everywhere = hides(v.hidden, c);
          const forced = hides(callerHidden, c);
          const resources = catalogue.resources.filter((r) => r.field_classes.includes(c));
          const some = v.hidden.filter((h) => h.field_class === c && h.resource != null).length;
          return (
            <div key={c} className="flex flex-col gap-1.5">
              <Checkbox
                checked={everywhere}
                disabled={forced}
                onChange={(on) => setHidden({ field_class: c, resource: null }, on)}
                label={text.fieldClass(c, label)}
                description={forced ? t("roles.hiddenYours") : t(`roles.hiddenHelp.${c}`)}
              />
              {!everywhere && resources.length > 0 && (
                <details className="ms-7 text-[12.5px]" open={some > 0}>
                  <summary className="hit-y cursor-pointer text-action">{some ? t("roles.hiddenSome", { count: some }) : t("roles.hiddenOnly")}</summary>
                  <div className="mt-1.5 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                    {resources.map((r) => (
                      <Checkbox
                        key={r.key}
                        checked={hides(v.hidden, c, r.key)}
                        disabled={hides(callerHidden, c, r.key)}
                        onChange={(on) => setHidden({ field_class: c, resource: r.key }, on)}
                        label={text.resource(r.key, r.label)}
                      />
                    ))}
                  </div>
                </details>
              )}
            </div>
          );
        })}
      </fieldset>
      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
      <div className={cn("sticky bottom-0 -mx-5 flex justify-end gap-2 border-t border-line-soft bg-panel/95 px-5 py-3 backdrop-blur")}>
        <Button variant="secondary" onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          {existing ? t("common.save") : t("roles.create")}
        </Button>
      </div>
    </form>
  );
}

