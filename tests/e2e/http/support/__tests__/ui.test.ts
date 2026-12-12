import { describe, expect, it, vi } from "vitest";
import { signInSubject } from "../workspaces";

vi.mock("@playwright/test", () => ({
  expect: { configure: () => ({}) },
  test: { info: () => ({ project: { use: { baseURL: "http://localhost:3101" } } }) },
}));

describe("signIn: only subjects the app accepts", () => {
  it("Meridian people sign in as demo_<person>", () => {
    expect(signInSubject("meridian", "owner")).toBe("demo_owner");
    expect(signInSubject("meridian", "finance")).toBe("demo_finance");
  });

  it("Nordhafen is refused until the app accepts demo_eu_* (#60): no silent signed-out test", () => {
    expect(() => signInSubject("nordhafen", "owner")).toThrow(/does not accept the demo subject "demo_eu_owner"[^]*#60/);
  });

  it("signIn throws before setting any cookie", async () => {
    const { signIn } = await import("../ui");
    const addCookies = vi.fn();
    const page = { context: () => ({ addCookies }) } as unknown as Parameters<typeof signIn>[0];
    await expect(signIn(page, { workspace: "nordhafen", person: "ops" })).rejects.toThrow(/demo_eu_ops/);
    expect(addCookies).not.toHaveBeenCalled();
    await signIn(page, { workspace: "meridian", person: "owner" });
    expect(addCookies).toHaveBeenCalledWith([
      { name: "ef_demo_subject", value: "demo_owner", url: "http://localhost:3101" },
      { name: "ef_demo_org", value: "org_demo_meridian", url: "http://localhost:3101" },
    ]);
  });
});
