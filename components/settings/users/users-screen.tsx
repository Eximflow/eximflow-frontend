"use client";

// SET-06 Users: members (role, approval limit, status), invitations, bulk invite.
import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { initials, matchesMember, parseInviteList, roleChangeRefusal, removalRefusal, shownInvitationStatus, type Invitation, type Member } from "@/lib/api/members";
import { useInvitations, useInvite, useMembers, useRemoveMember, useRevokeInvitation, useUpdateMember } from "@/lib/api/members/hooks";
import { assignableRoles, callerHiddenFields, permissionDiff, permissionKeys, permissionsFor, roleWithin, splitRoles, ROLE_ORDER, type Role, type Permission } from "@/lib/api/roles/logic";
import type { CustomRole } from "@/lib/api/roles";
import { useRoles } from "@/lib/api/roles/hooks";
import { effectiveLimit } from "@/lib/api/approval-limits";
import { useApprovalLimits } from "@/lib/api/approval-limits/hooks";
import { useMe } from "@/lib/api/me";
import { usePermissions } from "@/lib/permissions";
import { DataTable, MoneyText, SectionDrawer, type TableColumn } from "@/components/patterns";
import { Avatar, Button, ConfirmDialog, Dialog, DialogFooter, Drawer, Segmented, Select, TextInput, Textarea, CurrencyPicker } from "@/components/ui";
import { IconPlus, IconSearch } from "@/components/ui/icons";
import { formatDate, formatRelative } from "@/lib/format";
import { cn } from "@/lib/cn";
// entities (FE #166): member entity scope
import { useMemberEntitiesBlock } from "../entities/member-entities";
import { DrawerBody, Panel, ReadOnlyNote, SettingsPage, str, useHas, useRun, useSettingsT, StatusLabel } from "../kit";

type Tab = "members" | "invitations";

export function useRoleText() {
  const { tx } = useSettingsT();
  return {
    name: (r: Role) => tx(`roleNames.${r}`),
    description: (r: Role) => tx(`roleDescriptions.${r}`),
    perm: (p: Permission) => tx(`perm.${p.replace(":", "_")}`),
  };
}

export function UsersScreen() {
  const { t } = useSettingsT();
  const has = useHas();
  const canManage = has("members:manage");
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab: Tab = params.get("tab") === "invitations" ? "invitations" : "members";
  const members = useMembers();
  const invitations = useInvitations({}, { enabled: canManage });
  const [inviting, setInviting] = useState(false);
  const openCount = (invitations.data ?? []).filter((i) => ["pending", "sent", "failed"].includes(shownInvitationStatus(i))).length;
  const setTab = (next: Tab) => {
    const sp = new URLSearchParams(params.toString());
    if (next === "members") sp.delete("tab");
    else sp.set("tab", next);
    router.replace(`${path}${sp.size ? `?${sp}` : ""}`, { scroll: false });
  };
  return (
    <SettingsPage
      screen="SET-06"
      title={t("sections.users.label")}
      description={t("users.intro")}
      actions={
        canManage ? (
          <Button variant="primary" size="sm" icon={<IconPlus size={13} />} onClick={() => setInviting(true)}>
            {t("users.invite")}
          </Button>
        ) : null
      }
    >
      {!canManage && <ReadOnlyNote>{t("users.readOnly")}</ReadOnlyNote>}
      {canManage && (
        <Segmented
          label={t("users.tabs.label")}
          value={tab}
          onChange={setTab}
          items={[
            { key: "members", label: t("users.tabs.members"), count: members.data?.filter((m) => m.status !== "disabled").length },
            { key: "invitations", label: t("users.tabs.invitations"), count: openCount || undefined },
          ]}
          className="self-start"
        />
      )}
      {tab === "members" || !canManage ? <MembersTable canManage={canManage} /> : <InvitationsTable onInvite={() => setInviting(true)} />}
      <InviteDrawer open={inviting} onClose={() => setInviting(false)} onSent={() => setTab("invitations")} />
    </SettingsPage>
  );
}

function MembersTable({ canManage }: { canManage: boolean }) {
  const { t } = useSettingsT();
  const role = useRoleText();
  const me = useMe();
  const q = useMembers();
  const limits = useApprovalLimits();
  const update = useUpdateMember();
  const remove = useRemoveMember();
  const run = useRun();
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  // role picker (FE #18): `custom` set = give the member that custom role; their fixed role stays.
  const [changing, setChanging] = useState<{ member: Member; to: Role; custom?: CustomRole } | null>(null);
  const [limitFor, setLimitFor] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const all = useMemo(() => q.data ?? [], [q.data]);
  const actor = all.find((m) => m.user_id === me.data?.user_id);
  const actorRef = { role: (me.data?.role ?? "viewer") as Role, membership_id: actor?.membership_id ?? "" };
  const rows = useMemo(
    () => all.filter((m) => matchesMember(m, search)).sort((a, b) => Number(a.status === "disabled") - Number(b.status === "disabled") || ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.full_name.localeCompare(b.full_name)),
    [all, search],
  );
  const options = assignableRoles(actorRef.role);
  // role picker (FE #18): live custom roles the actor may give (never more than they hold themselves)
  const roles = useRoles();
  const { permissions: myPermissions } = usePermissions();
  const customRoles = useMemo(() => splitRoles(roles.data ?? []).custom, [roles.data]);
  const myHidden = useMemo(() => callerHiddenFields(me.data?.hidden_fields, myPermissions), [me.data?.hidden_fields, myPermissions]);
  // Backend `is_within`: no permission the actor lacks, and hides at least what the actor can't see.
  const customOptions = options.length ? customRoles.filter((r) => roleWithin(r, myPermissions, myHidden)) : [];
  const pickerValue = (m: Member) => (m.custom_role ? `custom:${m.custom_role.id}` : m.role);
  const roleLabel = (m: Member) => m.custom_role?.name ?? role.name(m.role);
  const permsOf = (m: Member): Iterable<Permission> => {
    const c = m.custom_role && customRoles.find((r) => r.id === m.custom_role!.id);
    return c ? permissionKeys(c) : permissionsFor(m.role);
  };
  const pick = (m: Member, v: string) => {
    if (v === pickerValue(m)) return;
    if (v.startsWith("custom:")) {
      const custom = customRoles.find((r) => `custom:${r.id}` === v);
      if (custom) setChanging({ member: m, to: m.role, custom });
    } else setChanging({ member: m, to: v as Role });
  };
  const targetName = (c: { to: Role; custom?: CustomRole }) => c.custom?.label ?? role.name(c.to);
  // end role picker
  // entities (FE #166)
  const entityScope = useMemberEntitiesBlock(canManage);
  // end entities

  const columns: TableColumn<Member>[] = [
    {
      id: "person",
      header: t("users.col.person"),
      value: (m) => m.full_name,
      width: 280,
      card: "title",
      cell: (m) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar name={m.full_name} size="sm" />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 truncate font-medium text-ink">
              {m.full_name}
              {m.user_id === me.data?.user_id && <span className="text-[12px] font-normal text-ink-4">({t("common.you")})</span>}
            </span>
            <span className="block truncate text-[12px] text-ink-4">{m.email}</span>
          </span>
        </span>
      ),
    },
    {
      id: "role",
      header: t("users.col.role"),
      value: (m) => m.role,
      width: 190,
      card: "badge",
      cell: (m) => {
        const editable = canManage && m.status !== "disabled" && options.length > 0 && (m.role !== "owner" || actorRef.role === "owner");
        if (!editable) return <span className="text-ink-2">{roleLabel(m)}</span>;
        // Owners never hold a custom role (ADR 0145 §5), so their picker lists fixed roles only.
        const custom = m.role === "owner" ? [] : customOptions;
        const held = m.custom_role && !custom.some((r) => r.id === m.custom_role!.id) ? [{ value: pickerValue(m), label: m.custom_role.name, group: t("roles.pickerCustom") }] : [];
        const fixedGroup = custom.length || held.length ? t("roles.pickerFixed") : undefined;
        const opts = [
          ...[...new Set([m.role, ...options])].map((r) => ({ value: r as string, label: role.name(r), group: fixedGroup })),
          ...custom.map((r) => ({ value: `custom:${r.id}`, label: r.label, group: t("roles.pickerCustom") })),
          ...held,
        ];
        return <Select size="sm" label={t("users.roleFor", { name: m.full_name })} labelHidden value={pickerValue(m)} options={opts} onChange={(v) => pick(m, v)} />;
      },
    },
    {
      id: "limit",
      header: t("users.col.limit"),
      value: (m) => m.approval_limit_amount ?? "",
      width: 240,
      card: "meta",
      cell: (m) => {
        const e = effectiveLimit(m, limits.data);
        if (e.source === "owner") return <span className="text-ink-3">{t("users.noLimit")}</span>;
        if (!e.limit) return <span className="text-ink-4">{t("users.limitNone")}</span>;
        return (
          <span className="flex items-baseline gap-1.5">
            <MoneyText value={e.limit} />
            <span className="whitespace-nowrap text-[11.5px] text-ink-4">{e.source === "role" ? t("users.fromRole") : t("users.personal")}</span>
          </span>
        );
      },
    },
    {
      id: "status",
      header: t("users.col.status"),
      value: (m) => m.status,
      width: 130,
      cell: (m) => <StatusLabel tone={m.status === "active" ? "ok" : m.status === "disabled" ? "neutral" : "warn"}>{t(`users.status.${m.status}`)}</StatusLabel>,
    },
    ...(entityScope.shown ? [entityScope.column] : []), // entities (FE #166)
  ];

  const diff = changing ? permissionDiff(permsOf(changing.member), changing.custom ? permissionKeys(changing.custom) : permissionsFor(changing.to)) : null;
  const refusal = changing ? roleChangeRefusal(actorRef, changing.member, { role: changing.to }, all) : null;

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5">
        <TextInput label={t("users.search")} labelHidden value={search} onChange={setSearch} placeholder={t("users.searchPlaceholder")} leading={<IconSearch size={14} />} clearable className="w-full sm:w-[280px]" />
        <span className="text-[12.5px] text-ink-4">{t("users.count", { count: all.filter((m) => m.status === "active").length })}</span>
      </div>
      <DataTable
        label={t("sections.users.label")}
        rows={rows}
        columns={columns}
        getRowId={(m) => m.membership_id}
        loading={q.isPending}
        fill={false}
        rowActions={
          canManage
            ? (m) => {
                const self = m.membership_id === actorRef.membership_id;
                const disableRefusal = roleChangeRefusal(actorRef, m, { status: m.status === "disabled" ? "active" : "disabled" }, all);
                return [
                  { id: "limit", label: t("users.setLimit"), onSelect: () => setLimitFor(m), hidden: m.role === "owner" },
                  ...entityScope.action(m), // entities (FE #166)
                  {
                    id: "status",
                    label: m.status === "disabled" ? t("users.reactivate") : t("users.deactivate"),
                    hidden: self || !!disableRefusal,
                    onSelect: () =>
                      run(() => update.mutateAsync({ member: m, patch: { status: m.status === "disabled" ? "active" : "disabled" } }), {
                        success: m.status === "disabled" ? t("users.reactivated", { name: m.full_name }) : t("users.deactivated", { name: m.full_name }),
                      }),
                  },
                  { id: "remove", label: t("users.remove"), tone: "danger", hidden: !!removalRefusal(actorRef, m, all), onSelect: () => setRemoving(m) },
                ].filter((x) => !x.hidden) as { id: string; label: string; onSelect: () => void; tone?: "danger" }[];
              }
            : undefined
        }
        empty={<p className="m-0 px-4 py-10 text-center text-[13px] text-ink-4">{t("users.noMatch")}</p>}
      />

      <Dialog
        open={!!changing}
        onClose={() => setChanging(null)}
        title={changing ? t("users.changeRoleTitle", { name: changing.member.full_name, role: targetName(changing) }) : ""}
        description={changing ? (changing.custom ? changing.custom.description || undefined : role.description(changing.to)) : undefined}
        footer={
          <DialogFooter>
            <Button variant="secondary" onClick={() => setChanging(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={!!refusal}
              loading={update.isPending}
              onClick={async () => {
                const c = changing!;
                setChanging(null);
                const patch = c.custom ? { custom_role_id: c.custom.id } : c.member.custom_role ? { role: c.to, custom_role_id: null } : { role: c.to };
                await run(() => update.mutateAsync({ member: c.member, patch }), { success: t("users.roleChanged", { name: c.member.full_name, role: targetName(c) }) });
              }}
            >
              {changing ? t("users.changeRoleConfirm", { role: targetName(changing) }) : ""}
            </Button>
          </DialogFooter>
        }
      >
        {refusal ? (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {refusal.code === "last_owner" ? t("users.refusals.lastOwner") : t("users.refusals.ownerOnly")}
          </p>
        ) : (
          diff && (
            <div className="grid gap-4 sm:grid-cols-2">
              <PermList title={t("users.gains")} tone="ok" items={diff.gains.map(role.perm)} empty={t("users.nothing")} />
              <PermList title={t("users.loses")} tone="block" items={diff.loses.map(role.perm)} empty={t("users.nothing")} />
            </div>
          )
        )}
      </Dialog>

      <SectionDrawer
        key={limitFor?.membership_id ?? "none"}
        open={!!limitFor}
        onClose={() => setLimitFor(null)}
        title={limitFor ? t("users.limitTitle", { name: limitFor.full_name }) : ""}
        fields={[
          { name: "amount", label: t("users.limitAmount"), type: "decimal", scale: 2, min: "0", help: t("users.limitHelp", { role: limitFor ? role.name(limitFor.role) : "" }) },
          { name: "currency", label: t("users.limitCurrency"), type: "custom", render: (p) => <CurrencyPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} /> },
        ]}
        initial={{ amount: limitFor?.approval_limit_amount ?? "", currency: limitFor?.approval_limit_currency ?? limits.data?.role_limits[0]?.currency ?? "USD" }}
        onSave={async (v) => {
          const amount = str(v.amount);
          await update.mutateAsync({ member: limitFor!, patch: amount ? { approval_limit_amount: amount, approval_limit_currency: str(v.currency) } : { approval_limit_amount: null, approval_limit_currency: null } });
        }}
      />

      {entityScope.dialog /* entities (FE #166) */}
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        tone="danger"
        title={t("users.removeTitle", { name: removing?.full_name ?? "" })}
        confirmLabel={t("users.removeConfirm")}
        onConfirm={async () => {
          const m = removing!;
          setRemoving(null);
          await run(() => remove.mutateAsync(m), { success: t("users.removed", { name: m.full_name }) });
        }}
      >
        {t("users.removeBody")}
      </ConfirmDialog>
    </Panel>
  );
}

function PermList({ title, items, tone, empty }: { title: string; items: string[]; tone: "ok" | "block"; empty: string }) {
  return (
    <div>
      <div className={cn("mb-1.5 text-[12.5px] font-semibold", tone === "ok" ? "text-ok-ink" : "text-block-ink")}>{title}</div>
      {items.length ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px] text-ink-2">
          {items.map((i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden="true" className={cn("mt-[7px] size-1.5 shrink-0 rounded-full", tone === "ok" ? "bg-ok" : "bg-block")} />
              {i}
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-[13px] text-ink-4">{empty}</p>
      )}
    </div>
  );
}

function InvitationsTable({ onInvite }: { onInvite: () => void }) {
  const { t, tx } = useSettingsT();
  const role = useRoleText();
  const q = useInvitations();
  const revoke = useRevokeInvitation();
  const invite = useInvite();
  const run = useRun();
  const rows = useMemo(() => [...(q.data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)), [q.data]);
  const tone = (s: Invitation["status"]) => (s === "accepted" ? "ok" : s === "failed" ? "block" : s === "sent" || s === "pending" ? "warn" : "neutral");
  const columns: TableColumn<Invitation>[] = [
    { id: "email", header: t("users.col.email"), value: (i) => i.email, width: 280, card: "title", cell: (i) => <span className="flex items-center gap-2.5"><Avatar name={initials(i.email)} size="sm" /><span className="truncate">{i.email}</span></span> },
    { id: "role", header: t("users.col.role"), value: (i) => i.role, width: 150, cell: (i) => role.name(i.role) },
    {
      id: "status",
      header: t("users.col.status"),
      value: (i) => shownInvitationStatus(i),
      width: 220,
      card: "badge",
      cell: (i) => {
        const s = shownInvitationStatus(i);
        return (
          <span className="flex min-w-0 flex-col">
            <StatusLabel tone={tone(s)}>{tx(`users.invitationStatus.${s}`)}</StatusLabel>
            {s === "failed" && i.delivery_error && <span className="truncate text-[11.5px] text-block-ink" title={i.delivery_error}>{i.delivery_error}</span>}
          </span>
        );
      },
    },
    { id: "sent", header: t("users.col.sent"), value: (i) => i.created_at, width: 140, card: "meta", cell: (i) => <span className="text-ink-3" title={formatDate(i.created_at)}>{formatRelative(i.created_at)}</span> },
    { id: "expires", header: t("users.col.expires"), value: (i) => i.expires_at, width: 140, cell: (i) => (["pending", "sent"].includes(shownInvitationStatus(i)) ? <span className="text-ink-3">{formatRelative(i.expires_at)}</span> : <span className="text-ink-5">—</span>) },
  ];
  return (
    <Panel className="overflow-hidden">
      <DataTable
        label={t("users.tabs.invitations")}
        rows={rows}
        columns={columns}
        getRowId={(i) => i.id}
        loading={q.isPending}
        fill={false}
        rowMuted={(i) => ["revoked", "expired"].includes(shownInvitationStatus(i))}
        rowActions={(i) => {
          const s = shownInvitationStatus(i);
          const out: { id: string; label: string; onSelect: () => void; tone?: "danger" }[] = [];
          if (s === "failed" || s === "expired" || s === "revoked")
            out.push({ id: "resend", label: t("users.resend"), onSelect: () => run(() => invite.mutateAsync({ email: i.email, role: i.role }), { success: t("users.resent", { email: i.email }) }) });
          if (s === "pending" || s === "sent" || s === "failed") out.push({ id: "revoke", label: t("users.revoke"), tone: "danger", onSelect: () => run(() => revoke.mutateAsync(i), { success: t("users.revoked", { email: i.email }) }) });
          return out;
        }}
        empty={
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <div className="text-[14px] font-medium text-ink">{t("users.noInvitations")}</div>
            <Button size="sm" variant="primary" onClick={onInvite}>
              {t("users.invite")}
            </Button>
          </div>
        }
      />
    </Panel>
  );
}

/** Bulk invite: paste addresses, pick a role, see what will happen per address before sending. */
export function InviteDrawer({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent?: () => void }) {
  const { t } = useSettingsT();
  return (
    <Drawer open={open} onClose={onClose} title={t("users.inviteTitle")} description={t("users.inviteBody")} size="sm">
      {open && (
        <DrawerBody>
          <InviteForm
            onDone={() => {
              onClose();
              onSent?.();
            }}
            onCancel={onClose}
          />
        </DrawerBody>
      )}
    </Drawer>
  );
}

export function InviteForm({ onDone, onCancel, compact }: { onDone?: () => void; onCancel?: () => void; compact?: boolean }) {
  const { t } = useSettingsT();
  const role = useRoleText();
  const me = useMe();
  const members = useMembers();
  const invitations = useInvitations();
  const invite = useInvite();
  const run = useRun();
  const [text, setText] = useState("");
  const [r, setR] = useState<Role>("operations");
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => parseInviteList(text, { members: members.data ?? [], invitations: invitations.data ?? [] }), [text, members.data, invitations.data]);
  const roles = assignableRoles((me.data?.role ?? "viewer") as Role);
  const send = async () => {
    setBusy(true);
    let sent = 0;
    for (const email of parsed.valid) {
      const ok = await run(() => invite.mutateAsync({ email, role: r }));
      if (ok) sent += 1;
    }
    setBusy(false);
    if (sent) {
      await run(async () => undefined, { success: t("users.sentCount", { count: sent }) });
      setText("");
      onDone?.();
    }
  };
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed.valid.length) void send();
      }}
    >
      <Textarea label={t("users.emails")} value={text} onChange={setText} rows={compact ? 3 : 5} placeholder={t("users.emailsPlaceholder")} hint={t("users.emailsHint")} />
      <div className="flex flex-col gap-1.5">
        <Select label={t("users.roleLabel")} value={r} onChange={(v) => setR(v as Role)} options={roles.map((x) => ({ value: x, label: role.name(x) }))} />
        <p className="m-0 text-[12.5px] leading-[18px] text-ink-4">{role.description(r)}</p>
      </div>
      {text.trim() && (
        <ul aria-live="polite" className="m-0 flex list-none flex-col gap-1 rounded-control bg-subtle p-3 text-[12.5px]">
          {parsed.valid.length > 0 && <Line tone="ok" text={t("users.parse.valid", { count: parsed.valid.length })} />}
          {parsed.duplicates.length > 0 && <Line tone="neutral" text={t("users.parse.duplicates", { count: parsed.duplicates.length, list: [...new Set(parsed.duplicates)].join(", ") })} />}
          {parsed.invalid.length > 0 && <Line tone="block" text={t("users.parse.invalid", { list: parsed.invalid.join(", ") })} />}
          {parsed.members.length > 0 && <Line tone="neutral" text={t("users.parse.members", { list: parsed.members.join(", ") })} />}
          {parsed.invited.length > 0 && <Line tone="neutral" text={t("users.parse.invited", { list: parsed.invited.join(", ") })} />}
        </ul>
      )}
      <div className={cn("flex gap-2", compact ? "justify-start" : "justify-end")}>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
        <Button type="submit" variant="primary" disabled={!parsed.valid.length} loading={busy}>
          {parsed.valid.length ? t("users.sendN", { count: parsed.valid.length }) : t("users.sendNone")}
        </Button>
      </div>
    </form>
  );
}

function Line({ tone, text }: { tone: "ok" | "block" | "neutral"; text: string }) {
  return (
    <li>
      <StatusLabel tone={tone} className="font-normal text-ink-2">
        {text}
      </StatusLabel>
    </li>
  );
}
