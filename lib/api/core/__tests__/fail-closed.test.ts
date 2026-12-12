import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function loadConfig(env: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import("@/lib/api/core/config");
}

describe("AC3: a production build is always http", () => {
  it("getApiMode() is http even when the env says mock", async () => {
    const config = await loadConfig({ NEXT_PUBLIC_DEPLOY_TARGET: "production", NEXT_PUBLIC_API_MODE: "mock" });
    expect(config.apiMode).toBe("http");
    expect(config.getApiMode()).toBe("http");
    expect(config.pickAdapter({ mock: "mock", http: "http" })).toBe("http");
  });

  it('setApiMode("mock") is ignored', async () => {
    const config = await loadConfig({ NEXT_PUBLIC_DEPLOY_TARGET: "production", NEXT_PUBLIC_API_MODE: "http" });
    config.setApiMode("mock");
    expect(config.getApiMode()).toBe("http");
    config.setApiMode(null);
    expect(config.getApiMode()).toBe("http");
  });

  it("typed operations call the network instead of mock handlers", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_TARGET", "production");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.test/api/v1");
    const config = await import("@/lib/api/core/config");
    const ops = await import("@/lib/api/core/ops");
    config.setApiMode("mock");
    const handler = vi.fn(() => ({ synthetic: true }));
    ops.defineMockOp("me", handler as never);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      await ops.callOp("me");
      expect(handler).not.toHaveBeenCalled();
      expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("https://api.example.test/api/v1/me");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("AC6: without a deploy target nothing changes", () => {
  it("mock is the default and setApiMode still overrides", async () => {
    const config = await loadConfig({ NEXT_PUBLIC_DEPLOY_TARGET: undefined, NEXT_PUBLIC_API_MODE: undefined });
    expect(config.apiMode).toBe("mock");
    expect(config.getApiMode()).toBe("mock");
    config.setApiMode("http");
    expect(config.getApiMode()).toBe("http");
    config.setApiMode(null);
    expect(config.getApiMode()).toBe("mock");
  });

  it("NEXT_PUBLIC_API_MODE=http still selects http in a demo build", async () => {
    const config = await loadConfig({ NEXT_PUBLIC_DEPLOY_TARGET: "demo", NEXT_PUBLIC_API_MODE: "http" });
    expect(config.getApiMode()).toBe("http");
  });
});
