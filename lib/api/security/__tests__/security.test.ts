import { beforeEach, describe, expect, it } from "vitest";
import { fixtureId, mockAuditRows, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { otherSessions, regionLabel, securityMock as m, setMockSessionTwoFactor } from "@/lib/api/security";

beforeEach(() => resetSetupMocks());

describe("security", () => {
  it("ac5_mock_matches_the_contract_shape", async () => {
    const p = await m.policy();
    expect(Object.keys(p).sort()).toEqual(["require_two_factor", "session_two_factor", "sso"]);
    expect(p).toMatchObject({ require_two_factor: false, session_two_factor: true });
    expect(typeof p.sso).toBe("string");
    expect(regionLabel("in-west-1")).toBe("India (Mumbai)");
    expect(regionLabel("xx-1")).toBe("xx-1");
    const before = mockAuditRows().length;
    expect(await m.savePolicy({ require_two_factor: true })).toMatchObject({ require_two_factor: true, session_two_factor: true });
    expect(mockAuditRows().length).toBe(before + 1);
    await m.savePolicy({ require_two_factor: true }); // same value: no audit
    expect(mockAuditRows().length).toBe(before + 1);
    expect((await m.savePolicy({ require_two_factor: false })).require_two_factor).toBe(false);
  });
  it("ac5_mock_refuses_enabling_without_own_second_factor", async () => {
    setMockSessionTwoFactor(false);
    expect((await m.policy()).session_two_factor).toBe(false);
    const e = await fails(m.savePolicy({ require_two_factor: true }));
    expect(e.status).toBe(409);
    expect(e.code).toBe("two_factor_enable_first");
    expect((await m.policy()).require_two_factor).toBe(false);
    resetSetupMocks();
    expect((await m.policy()).session_two_factor).toBe(true);
  });
  it("ac5_mock_refuses_true_without_own_second_factor_even_when_already_on", async () => {
    await m.savePolicy({ require_two_factor: true });
    setMockSessionTwoFactor(false);
    const e = await fails(m.savePolicy({ require_two_factor: true }));
    expect(e.status).toBe(409);
    expect(e.code).toBe("two_factor_enable_first");
    expect((await m.savePolicy({ require_two_factor: false })).require_two_factor).toBe(false);
  });
  it("ac4_mock_save_needs_settings_manage", async () => {
    setMockActor({ role: "admin" });
    expect((await m.savePolicy({ require_two_factor: true })).require_two_factor).toBe(true);
    setMockActor({ role: "viewer" });
    expect((await fails(m.savePolicy({ require_two_factor: false }))).status).toBe(403);
    expect((await m.policy()).require_two_factor).toBe(true);
  });
  it("revokes other sessions, not this one", async () => {
    const s = await m.sessions();
    expect(otherSessions(s)).toHaveLength(2);
    await m.revokeSession(fixtureId(58, 3));
    expect((await m.sessions()).length).toBe(2);
    expect((await fails(m.revokeSession(fixtureId(58, 1)))).code).toBe("current_session");
  });
});
