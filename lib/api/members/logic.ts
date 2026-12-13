/**
 * Users of the workspace (SET-06, ONB-03, ACC-03): members, invitations and the guards the backend applies
 * (`tenant_service`, `access_service`): only owners make or change owners, a workspace keeps one owner,
 * nobody removes themselves, one open invitation per email.
 */
import type { Schema } from "@/lib/api/core/typed";
import { ROLE_LABELS, type Role } from "@/lib/api/roles/logic";
import { tSetup } from "@/lib/api/setup/copy";

export type Member = Schema<"MemberRead">;
export type MemberUpdate = Schema<"MemberUpdate">;
export type MembershipStatus = Schema<"MembershipStatus">;
export type Invitation = Schema<"InvitationRead">;
export type InvitationCreate = Schema<"InvitationCreate">;
export type InvitationStatus = Schema<"InvitationStatus">;

export const OPEN_INVITATION_STATUSES: readonly InvitationStatus[] = ["pending", "sent"];
export const INVITATION_DAYS = 7;

export function isOpenInvitation(i: Pick<Invitation, "status" | "expires_at">, now = Date.now()): boolean {
  return OPEN_INVITATION_STATUSES.includes(i.status) && Date.parse(i.expires_at) > now;
}

/** The status to show: an open invitation past its date reads "expired". */
export function shownInvitationStatus(i: Pick<Invitation, "status" | "expires_at">, now = Date.now()): InvitationStatus {
  return OPEN_INVITATION_STATUSES.includes(i.status) && Date.parse(i.expires_at) <= now ? "expired" : i.status;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Parse a pasted list of emails ("a@x.com, b@y.com; c@z.com" or one per line) for bulk invites:
 * valid unique addresses, invalid ones, and those already members or invited.
 */
export function parseInviteList(text: string, existing: { members: readonly Member[]; invitations: readonly Invitation[] }, now = Date.now()) {
  const tokens = text.split(/[\s,;]+/).map(normaliseEmail).filter(Boolean);
  const seen = new Set<string>();
  const out = { duplicates: [] as string[], valid: [] as string[], invalid: [] as string[], members: [] as string[], invited: [] as string[] };
  const memberEmails = new Set(existing.members.filter((m) => m.status !== "disabled").map((m) => normaliseEmail(m.email)));
  const invited = new Set(existing.invitations.filter((i) => isOpenInvitation(i, now)).map((i) => normaliseEmail(i.email)));
  for (const t of tokens) {
    if (seen.has(t)) {
      out.duplicates.push(t);
      continue;
    }
    seen.add(t);
    if (!EMAIL.test(t)) out.invalid.push(t);
    else if (memberEmails.has(t)) out.members.push(t);
    else if (invited.has(t)) out.invited.push(t);
    else out.valid.push(t);
  }
  return out;
}

export function isEmail(value: string): boolean {
  return EMAIL.test(value.trim());
}

function activeOwners(members: readonly Member[]): Member[] {
  return members.filter((m) => m.role === "owner" && m.status !== "disabled");
}

export type Refusal = { code: string; message: string; status: 403 | 409 };

/** Can `actor` change `target` to `patch`? Null when allowed; else the server's refusal. */
export function roleChangeRefusal(actor: { role: Role; membership_id: string }, target: Member, patch: Pick<MemberUpdate, "role" | "status">, members: readonly Member[]): Refusal | null {
  const newRole = patch.role ?? target.role;
  if (newRole === "owner" && target.role !== "owner" && actor.role !== "owner") return { code: "owner_only", status: 403, message: tSetup("logic.users.make_owner") };
  if (target.role === "owner" && actor.role !== "owner" && (patch.role || patch.status)) return { code: "owner_only", status: 403, message: tSetup("logic.users.change_owner") };
  const losingOwner = target.role === "owner" && target.status !== "disabled" && (newRole !== "owner" || patch.status === "disabled");
  if (losingOwner && activeOwners(members).length <= 1) return { code: "last_owner", status: 409, message: tSetup("logic.users.last_owner") };
  return null;
}

export function removalRefusal(actor: { role: Role; membership_id: string }, target: Member, members: readonly Member[]): Refusal | null {
  if (target.membership_id === actor.membership_id) return { code: "remove_self", status: 409, message: tSetup("logic.users.remove_self") };
  if (target.role === "owner" && actor.role !== "owner") return { code: "owner_only", status: 403, message: tSetup("logic.users.remove_owner") };
  if (target.role === "owner" && target.status !== "disabled" && activeOwners(members).length <= 1) return { code: "last_owner", status: 409, message: tSetup("logic.users.last_owner") };
  return null;
}

export function inviteRefusal(actorRole: Role, input: InvitationCreate, members: readonly Member[], invitations: readonly Invitation[], now = Date.now()): Refusal | null {
  const email = normaliseEmail(input.email);
  if (input.role === "owner" && actorRole !== "owner") return { code: "owner_only", status: 403, message: tSetup("logic.users.invite_owner") };
  if (members.some((m) => normaliseEmail(m.email) === email && m.status === "active")) return { code: "already_member", status: 409, message: tSetup("logic.users.already_member", { email }) };
  if (invitations.some((i) => normaliseEmail(i.email) === email && isOpenInvitation(i, now))) return { code: "invitation_open", status: 409, message: tSetup("logic.users.invitation_open", { email }) };
  return null;
}

/** Initials for avatars: "Nguyen Thi Lan" → "NL", "fatima@x" → "FA". */
export function initials(nameOrEmail: string): string {
  const base = nameOrEmail.includes("@") ? nameOrEmail.split("@")[0].replace(/[._-]+/g, " ") : nameOrEmail;
  const parts = base.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Group members by role in display order, with counts (SET-06 table grouping, SET-07 counts). */
export function countByRole(members: readonly Member[]): Record<Role, number> {
  const out = Object.fromEntries(Object.keys(ROLE_LABELS).map((r) => [r, 0])) as Record<Role, number>;
  for (const m of members) if (m.status !== "disabled") out[m.role] += 1;
  return out;
}

/** "Search people": name or email, every word must match. */
export function matchesMember(m: Pick<Member, "full_name" | "email" | "role">, q: string): boolean {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = `${m.full_name} ${m.email} ${ROLE_LABELS[m.role]}`.toLowerCase();
  return words.every((w) => text.includes(w));
}
