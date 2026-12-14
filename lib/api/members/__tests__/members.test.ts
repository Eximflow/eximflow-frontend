import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_ACTOR, memberMembershipId, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { countByRole, initials, matchesMember, membersMock as m, parseInviteList, shownInvitationStatus } from "@/lib/api/members";
import { assignableRoles, roleChangeDiff } from "@/lib/api/roles";

beforeEach(() => resetSetupMocks());

const ARJUN = memberMembershipId(3);

describe("members logic", () => {
  it("parses a pasted invite list", async () => {
    const members = await m.list();
    const invitations = (await m.invitations()).items;
    const r = parseInviteList("New.Person@meridian.example, asha@meridian-exports.example; chen.wei@meridian.example\nnot-an-email new.person@meridian.example", { members, invitations });
    expect(r).toEqual({ duplicates: ["new.person@meridian.example"], valid: ["new.person@meridian.example"], invalid: ["not-an-email"], members: ["asha@meridian-exports.example"], invited: ["chen.wei@meridian.example"] });
  });
  it("shows lapsed invitations as expired, makes initials, searches", () => {
    expect(shownInvitationStatus({ status: "sent", expires_at: "2000-01-01T00:00:00Z" })).toBe("expired");
    expect(initials("Nguyen Thi Lan")).toBe("NL");
    expect(initials("fatima@meridian.example")).toBe("FA");
    expect(matchesMember({ full_name: "Fatima Al-Hashimi", email: "fatima@x", role: "finance" }, "fin fat")).toBe(true);
  });
  it("counts active people per role and explains role changes", async () => {
    const c = countByRole(await m.list());
    expect(c).toMatchObject({ owner: 1, sales: 2, viewer: 1 });
    expect(assignableRoles("admin")).not.toContain("owner");
    expect(assignableRoles("sales")).toEqual([]);
    const d = roleChangeDiff("sales", "finance");
    expect(d.gains).toContain("finance:write");
    expect(d.loses).toContain("trade:write");
  });
});

describe("members mock adapter", () => {
  it("changes a role and sets a personal limit", async () => {
    const r = await m.update(ARJUN, { role: "finance", approval_limit_amount: "60000", approval_limit_currency: "eur" });
    expect(r).toMatchObject({ role: "finance", approval_limit_amount: "60000", approval_limit_currency: "EUR" });
    const cleared = await m.update(ARJUN, { approval_limit_amount: null });
    expect(cleared.approval_limit_currency).toBeNull();
  });
  it("keeps one owner and reserves owner changes for owners", async () => {
    expect((await fails(m.update(DEFAULT_ACTOR.membership_id, { role: "admin" }))).code).toBe("last_owner");
    expect((await fails(m.update(DEFAULT_ACTOR.membership_id, { status: "disabled" }))).code).toBe("last_owner");
    setMockActor({ role: "admin", membership_id: memberMembershipId(2) });
    expect((await fails(m.update(ARJUN, { role: "owner" }))).status).toBe(403);
    expect((await fails(m.remove(DEFAULT_ACTOR.membership_id))).status).toBe(403);
    setMockActor({ role: "sales" });
    expect((await fails(m.update(ARJUN, { role: "viewer" }))).status).toBe(403);
  });
  it("refuses removing yourself; removes others", async () => {
    expect((await fails(m.remove(DEFAULT_ACTOR.membership_id))).code).toBe("remove_self");
    await m.remove(ARJUN);
    expect((await m.list()).some((x) => x.membership_id === ARJUN)).toBe(false);
  });
  it("invites once per email and revokes open invitations only", async () => {
    const i = await m.invite({ email: " Kwame.Mensah@Meridian.example ", role: "operations" });
    expect(i).toMatchObject({ email: "kwame.mensah@meridian.example", status: "sent" });
    expect((await fails(m.invite({ email: "kwame.mensah@meridian.example", role: "sales" }))).code).toBe("invitation_open");
    expect((await fails(m.invite({ email: "rahul@meridian-exports.example", role: "sales" }))).code).toBe("already_member");
    setMockActor({ role: "admin" });
    expect((await fails(m.invite({ email: "x@y.example", role: "owner" }))).status).toBe(403);
    setMockActor(null);
    expect((await m.revoke(i.id)).status).toBe("revoked");
    expect((await fails(m.revoke(i.id))).code).toBe("invitation_closed");
    // the lapsed one can be re-sent
    expect((await m.invite({ email: "jonas.berg@meridian.example", role: "sales" })).status).toBe("sent");
  });
  it("filters invitations by status", async () => {
    expect((await m.invitations({ status: ["failed"] })).items.map((i) => i.email)).toEqual(["amara.diallo@meridian.example"]);
  });
});

it("keeps only two outbound recipients and reports the duplicate and invalid entries", () => {
  const empty = { members: [], invitations: [] };
  const r = parseInviteList("a@test.example b@test.example A@test.example tester@@bad", empty);
  expect(r.valid).toEqual(["a@test.example", "b@test.example"]);
  expect(r.duplicates).toEqual(["a@test.example"]);
  expect(r.invalid).toEqual(["tester@@bad"]);
  expect(parseInviteList("tester@@bad", empty).valid).toHaveLength(0);
});
