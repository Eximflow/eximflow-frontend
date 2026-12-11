import { afterEach, describe, expect, it, vi } from "vitest";
import { PREVIOUS_ORG_KEY, WORKSPACE_PICKER_PATH, leaveConsole, previousOrg, rememberPreviousOrg } from "../staff-org";

afterEach(() => sessionStorage.clear());

function deps(setActive: (org: string | null) => Promise<unknown> = async () => undefined) {
  const calls: string[] = [];
  return {
    calls,
    setActiveOrg: vi.fn(async (org: string | null) => {
      calls.push(`setActive:${org}`);
      return setActive(org);
    }),
    clearCache: vi.fn(() => calls.push("clear")),
    navigate: vi.fn((url: string) => calls.push(`go:${url}`)),
  };
}

describe("staff organisation round trip (#263 review fix 1)", () => {
  it("remembers the customer org before the switch, never the staff org or none", () => {
    rememberPreviousOrg(null, "org_staff");
    expect(previousOrg()).toBeNull();
    rememberPreviousOrg("org_staff", "org_staff");
    expect(previousOrg()).toBeNull();
    rememberPreviousOrg("org_customer", "org_staff");
    expect(sessionStorage.getItem(PREVIOUS_ORG_KEY)).toBe("org_customer");
  });

  it("open the app restores the previous org, clears the cache, then reloads /", async () => {
    rememberPreviousOrg("org_customer", "org_staff");
    const d = deps();
    await leaveConsole(d);
    expect(d.calls).toEqual(["setActive:org_customer", "clear", "go:/"]);
    expect(previousOrg()).toBeNull();
  });

  it("without a previous org the person goes to the workspace picker", async () => {
    const d = deps();
    await leaveConsole(d);
    expect(d.calls).toEqual(["setActive:null", "clear", `go:${WORKSPACE_PICKER_PATH}`]);
    expect(WORKSPACE_PICKER_PATH).toBe("/sign-in?continue=1&next=%2F");
  });

  it("a failed switch back still clears the cache and sends the person to the picker", async () => {
    rememberPreviousOrg("org_gone", "org_staff");
    const d = deps(async () => {
      throw new Error("not a member");
    });
    await leaveConsole(d);
    expect(d.calls).toEqual(["setActive:org_gone", "clear", `go:${WORKSPACE_PICKER_PATH}`]);
  });
});
