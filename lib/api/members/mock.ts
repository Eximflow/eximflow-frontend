import { defineMockOp } from "@/lib/api/core/ops";
import { DAY } from "@/lib/api/core/mock";
import { isDecimal } from "@/lib/api/setup/decimal";
import { act, audit, diffOf, invalidField, mockActor, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { ROLE_LABELS } from "@/lib/api/roles/logic";
import { customRolesTable } from "@/lib/api/roles/mock";
import type { MembersApi } from "./api";
import { invitationFixtures, memberFixtures } from "./fixtures";
import { INVITATION_DAYS, inviteRefusal, normaliseEmail, OPEN_INVITATION_STATUSES, removalRefusal, roleChangeRefusal, shownInvitationStatus, type Invitation, type Member } from "./logic";

export const membersTable = mockTable(memberFixtures, "Member", (r) => r.membership_id);
export const invitationsTable = mockTable(invitationFixtures, "Invitation");

function refuse(r: { status: number; message: string; code: string } | null) {
  if (r) throw problem(r.status, r.message, { code: r.code });
}

const shown = (i: Invitation): Invitation => ({ ...i, status: shownInvitationStatus(i) });

export const membersMock: MembersApi = {
  list: () => respond(membersTable.all()),
  update: (id, body) =>
    act(() => {
      requirePermission("members:manage");
      const target = membersTable.find(id);
      const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as typeof body;
      refuse(roleChangeRefusal(mockActor(), target, { role: patch.role ?? undefined, status: patch.status ?? undefined }, membersTable.all()));
      if (patch.approval_limit_amount != null) {
        if (!isDecimal(patch.approval_limit_amount) || String(patch.approval_limit_amount).startsWith("-")) throw invalidField("approval_limit_amount", "Enter the limit as an amount, like 25000.");
        if (!(patch.approval_limit_currency ?? target.approval_limit_currency)) throw invalidField("approval_limit_currency", "Choose the limit's currency.");
      }
      // custom roles (FE #18, ADR 0145 §4): set or clear `custom_role`; owners never hold one.
      const role = patch.role ?? target.role;
      let custom_role = role === "owner" ? null : (target.custom_role ?? null);
      if (patch.custom_role_id != null) {
        if (role === "owner") throw problem(409, "Owners always have full access; they can't be given a custom role.", { code: "owner_fixed_role" });
        const r = customRolesTable.maybe(patch.custom_role_id);
        if (!r) throw problem(422, "Role not found.", { code: "role_not_found" });
        if (r.archived_at) throw problem(409, "This role is archived.", { code: "role_archived" });
        custom_role = { id: r.id, name: r.name };
      } else if ("custom_role_id" in patch) custom_role = null;
      // end custom roles
      const next: Member = {
        ...target,
        role,
        custom_role,
        status: patch.status ?? target.status,
        approval_limit_amount: "approval_limit_amount" in patch ? (patch.approval_limit_amount == null ? null : String(patch.approval_limit_amount)) : target.approval_limit_amount,
        approval_limit_currency: "approval_limit_amount" in patch && patch.approval_limit_amount == null ? null : (patch.approval_limit_currency ?? target.approval_limit_currency)?.toUpperCase() ?? null,
      };
      membersTable.put(next);
      const diffs = diffOf(
        { role: target.role, custom_role: target.custom_role?.name ?? null, status: target.status, approval_limit: target.approval_limit_amount && `${target.approval_limit_amount} ${target.approval_limit_currency}` },
        { role: next.role, custom_role: next.custom_role?.name ?? null, status: next.status, approval_limit: next.approval_limit_amount && `${next.approval_limit_amount} ${next.approval_limit_currency}` },
      );
      if (diffs.length) audit({ subject_type: "membership", subject_id: id, action: "update", summary: `Changed ${next.full_name}'s access`, diffs });
      return next;
    }),
  remove: (id) =>
    act(() => {
      requirePermission("members:manage");
      const target = membersTable.find(id);
      refuse(removalRefusal(mockActor(), target, membersTable.all()));
      membersTable.remove(id);
      audit({ subject_type: "membership", subject_id: id, action: "delete", summary: `Removed ${target.full_name} from the workspace` });
    }),
  async invitations(query = {}) {
    requirePermission("members:manage");
    const rows = invitationsTable
      .all()
      .map(shown)
      .filter((i) => !query.status?.length || (query.status as readonly string[]).includes(i.status))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  invite: (body) =>
    act(() => {
      requirePermission("members:manage");
      const email = normaliseEmail(body.email);
      refuse(inviteRefusal(mockActor().role, { ...body, email }, membersTable.all(), invitationsTable.all()));
      const now = Date.now();
      const row: Invitation = { id: mockUuid(), email, role: body.role, status: "sent", invited_by: mockActor().user_id, created_at: new Date(now).toISOString(), expires_at: new Date(now + INVITATION_DAYS * DAY).toISOString(), accepted_at: null, revoked_at: null, delivery_error: null };
      invitationsTable.insert(row);
      audit({ subject_type: "invitation", subject_id: row.id, action: "create", summary: `Invited ${email} as ${ROLE_LABELS[body.role]}` });
      return row;
    }),
  revoke: (id) =>
    act(() => {
      requirePermission("members:manage");
      const row = shown(invitationsTable.find(id));
      if (!OPEN_INVITATION_STATUSES.includes(row.status)) throw problem(409, `This invitation is already ${row.status}.`, { code: "invitation_closed" });
      const next: Invitation = { ...row, status: "revoked", revoked_at: nowIso() };
      invitationsTable.put(next);
      audit({ subject_type: "invitation", subject_id: id, action: "update", summary: `Revoked the invitation for ${row.email}` });
      return next;
    }),
};

export function registerMembersMockOps(): void {
  defineMockOp("list_members", () => membersMock.list());
  defineMockOp("update_member", ({ path, body }) => membersMock.update(path!.member_id, body!));
  defineMockOp("remove_member", async ({ path }) => {
    await membersMock.remove(path!.member_id);
    return undefined as never;
  });
  defineMockOp("list_invitations", ({ query }) => membersMock.invitations(query));
  defineMockOp("create_invitation", ({ body }) => membersMock.invite(body!));
  defineMockOp("revoke_invitation", ({ path }) => membersMock.revoke(path!.invitation_id));
}
registerMembersMockOps();
