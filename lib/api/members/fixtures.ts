import { DAY, fromNow } from "@/lib/api/core/mock";
import { fixtureId, memberUserId, membershipIdFor } from "@/lib/api/setup/mock-kit";
import { DEMO_IDENTITIES, type DemoSubject } from "@/lib/auth/demo";
import type { Invitation, Member } from "./logic";

const m = (user_id: string, full_name: string, email: string, role: Member["role"], status: Member["status"] = "active", limit: [string, string] | null = null): Member => ({
  membership_id: membershipIdFor(user_id),
  user_id,
  full_name,
  email,
  role,
  status,
  approval_limit_amount: limit?.[0] ?? null,
  approval_limit_currency: limit?.[1] ?? null,
});

const demo = (s: DemoSubject, limit: [string, string] | null = null): Member => {
  const d = DEMO_IDENTITIES[s];
  return m(d.userId, d.name, d.email, d.role, "active", limit);
};

/** Demo's team: the demo sign-in people (F0 core) plus colleagues in Brazil, the UAE, Vietnam and Germany. */
export function memberFixtures(): Member[] {
  return [
    demo("demo_owner"),
    demo("demo_admin"),
    demo("demo_ops", ["50000.00", "USD"]),
    demo("demo_ops2"),
    demo("demo_sales", ["25000.00", "USD"]),
    demo("demo_purchasing"),
    demo("demo_finance", ["150000.00", "USD"]),
    demo("demo_viewer"),
    m(memberUserId(9), "Sofia Almeida", "sofia.almeida@demo-exports.example", "sales", "active", ["25000.00", "USD"]),
    m(memberUserId(10), "Fatima Al-Hashimi", "fatima@demo-exports.example", "finance"),
    m(memberUserId(11), "Nguyen Thi Lan", "lan.nguyen@demo-exports.example", "purchasing"),
    m(memberUserId(12), "Lena Fischer", "lena.fischer@demo-exports.example", "sales", "disabled"),
  ];
}

const inv = (n: number, email: string, role: Invitation["role"], status: Invitation["status"], createdDaysAgo: number, extra: Partial<Invitation> = {}): Invitation => ({
  id: fixtureId(5, n),
  email,
  role,
  status,
  invited_by: DEMO_IDENTITIES.demo_owner.userId,
  created_at: fromNow(-createdDaysAgo * DAY),
  expires_at: fromNow((7 - createdDaysAgo) * DAY),
  accepted_at: null,
  revoked_at: null,
  delivery_error: null,
  ...extra,
});

export function invitationFixtures(): Invitation[] {
  return [
    inv(1, "chen.wei@demo-exports.example", "operations", "sent", 2),
    inv(2, "amara.diallo@demo-exports.example", "finance", "failed", 1, { delivery_error: "The mailbox doesn't exist (550 5.1.1)." }),
    inv(3, "jonas.berg@demo-exports.example", "sales", "sent", 12),
    inv(4, "sofia.almeida@demo-exports.example", "sales", "accepted", 90, { accepted_at: fromNow(-89 * DAY) }),
  ];
}
