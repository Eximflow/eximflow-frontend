import { describe, expect, it } from "vitest";
import { maskIp, sessionFromClerk, sortSessions } from "@/lib/api/security";

describe("security logic: Clerk sessions (#11)", () => {
  it("maskIp keeps the first two IPv4 octets", () => {
    expect(maskIp("103.21.4.5")).toBe("103.21.•••.•••");
    expect(maskIp(" 49.36.12.7 ")).toBe("49.36.•••.•••");
  });

  it("maskIp keeps the first two IPv6 groups", () => {
    expect(maskIp("2401:4900:1c2a:5f::1")).toBe("2401:4900:•••");
    expect(maskIp("2401::1")).toBe("2401:•••");
    expect(maskIp("2401:4900::5f:1")).toBe("2401:4900:•••");
    // Nothing before "::": no prefix to show.
    expect(maskIp("::1")).toBe("");
    expect(maskIp("fe80::1c2a:5f%en0")).toBe("fe80:•••");
  });

  it("maskIp applies the IPv4 rule to IPv4-mapped IPv6", () => {
    expect(maskIp("::ffff:103.21.4.5")).toBe("103.21.•••.•••");
    expect(maskIp("::FFFF:49.36.12.7")).toBe("49.36.•••.•••");
  });

  it("maskIp returns empty for missing or odd input", () => {
    expect(maskIp(undefined)).toBe("");
    expect(maskIp(null)).toBe("");
    expect(maskIp("")).toBe("");
    expect(maskIp("not-an-ip")).toBe("");
  });

  it("sessionFromClerk maps the spec example", () => {
    const row = sessionFromClerk(
      {
        id: "sess_2",
        lastActiveAt: new Date("2026-12-09T07:10:00Z"),
        latestActivity: { deviceType: "iPhone", browserName: "Safari", browserVersion: "18.1", city: "Mumbai", country: "IN", ipAddress: "49.36.12.7" },
      },
      "sess_1",
    );
    expect(row).toEqual({ id: "sess_2", device: "iPhone", browser: "Safari 18", location: "Mumbai, IN", ip_masked: "49.36.•••.•••", last_active_at: "2026-12-09T07:10:00.000Z", current: false });
  });

  it("sessionFromClerk leaves missing fields empty and marks the current session", () => {
    const row = sessionFromClerk({ id: "sess_1", lastActiveAt: new Date("2026-12-09T07:10:00Z"), latestActivity: null }, "sess_1");
    expect(row).toMatchObject({ device: "", browser: "", location: "", ip_masked: "", current: true });
    expect(sessionFromClerk({ id: "s", lastActiveAt: new Date(0), latestActivity: { country: "AE", browserName: "Edge" } }, null)).toMatchObject({ location: "AE", browser: "Edge", current: false });
  });

  it("sortSessions puts the current session first, then the most recent", () => {
    const at = (iso: string) => new Date(iso);
    const rows = [
      sessionFromClerk({ id: "old", lastActiveAt: at("2026-12-01T00:00:00Z") }, "me"),
      sessionFromClerk({ id: "me", lastActiveAt: at("2026-11-01T00:00:00Z") }, "me"),
      sessionFromClerk({ id: "new", lastActiveAt: at("2026-12-08T00:00:00Z") }, "me"),
    ];
    expect(sortSessions(rows).map((r) => r.id)).toEqual(["me", "new", "old"]);
  });
});
