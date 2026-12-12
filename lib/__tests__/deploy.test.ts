import { afterEach, describe, expect, it, vi } from "vitest";
import { assertProductionBuildConfig, productionBuildProblems, resolveDeployTarget } from "@/lib/deploy";

const VALID = {
  NEXT_PUBLIC_DEPLOY_TARGET: "production",
  NEXT_PUBLIC_API_MODE: "http",
  NEXT_PUBLIC_API_URL: "https://api.example.test/api/v1",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_Y2xlcmsuZXhhbXBsZS50ZXN0JA",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("deploy target", () => {
  it("is production only for the exact value; unset and demo are demo (AC6)", () => {
    expect(resolveDeployTarget("production")).toBe("production");
    expect(resolveDeployTarget(undefined)).toBe("demo");
    expect(resolveDeployTarget("demo")).toBe("demo");
  });

  it("reads NEXT_PUBLIC_DEPLOY_TARGET at load", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_TARGET", "production");
    const mod = await import("@/lib/deploy");
    expect(mod.deployTarget).toBe("production");
    expect(mod.isProductionDeploy).toBe(true);
  });

  it("defaults to demo when unset (AC6)", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_TARGET", undefined);
    const mod = await import("@/lib/deploy");
    expect(mod.deployTarget).toBe("demo");
    expect(mod.isProductionDeploy).toBe(false);
  });
});

describe("AC1: production build guard", () => {
  it("accepts a valid production configuration", () => {
    expect(productionBuildProblems(VALID)).toEqual([]);
    expect(() => assertProductionBuildConfig(VALID)).not.toThrow();
  });

  it("has no rules for demo or unset targets (AC6)", () => {
    expect(productionBuildProblems({})).toEqual([]);
    expect(productionBuildProblems({ NEXT_PUBLIC_DEPLOY_TARGET: "demo", NEXT_PUBLIC_SHOW_CATALOGUE: "1" })).toEqual([]);
  });

  it("refuses a production build with API mode unset, listing every failed rule", () => {
    expect(() => assertProductionBuildConfig({ NEXT_PUBLIC_DEPLOY_TARGET: "production" })).toThrow(
      'Production build refused:\n - NEXT_PUBLIC_API_MODE must be "http" (got nothing)\n - NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY must be a live key (pk_live_…)\n - NEXT_PUBLIC_API_URL must be set to the backend\'s /api/v1 URL',
    );
  });

  it("refuses API mode mock", () => {
    expect(productionBuildProblems({ ...VALID, NEXT_PUBLIC_API_MODE: "mock" })).toEqual(['NEXT_PUBLIC_API_MODE must be "http" (got "mock")']);
  });

  it("refuses a missing or test Clerk key", () => {
    const rule = "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY must be a live key (pk_live_…)";
    expect(productionBuildProblems({ ...VALID, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: undefined })).toEqual([rule]);
    expect(productionBuildProblems({ ...VALID, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_abc" })).toEqual([rule]);
  });

  it("refuses either catalogue flag", () => {
    expect(productionBuildProblems({ ...VALID, NEXT_PUBLIC_SHOW_CATALOGUE: "1", NEXT_PUBLIC_DEV_CATALOGUE: "1" })).toEqual([
      "NEXT_PUBLIC_SHOW_CATALOGUE must not be 1 (the dev catalogue never ships)",
      "NEXT_PUBLIC_DEV_CATALOGUE must not be 1 (the dev catalogue never ships)",
    ]);
  });

  it("refuses an unknown target so a typo never builds a demo by accident", () => {
    expect(productionBuildProblems({ NEXT_PUBLIC_DEPLOY_TARGET: "prod" })).toEqual(['NEXT_PUBLIC_DEPLOY_TARGET must be "production" or "demo" (got "prod")']);
  });

  it("is wired into next.config.ts at config load", async () => {
    for (const [k, v] of Object.entries({ ...VALID, NEXT_PUBLIC_API_MODE: "mock" })) vi.stubEnv(k, v);
    await expect(import("../../next.config")).rejects.toThrow(/Production build refused:\n - NEXT_PUBLIC_API_MODE must be "http" \(got "mock"\)/);
  });

  it("next.config.ts loads for a valid production config and for demo", async () => {
    for (const [k, v] of Object.entries(VALID)) vi.stubEnv(k, v);
    await expect(import("../../next.config")).resolves.toHaveProperty("default");
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_TARGET", undefined);
    await expect(import("../../next.config")).resolves.toHaveProperty("default");
  });
});

function notFoundDigest(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return (e as { digest?: string }).digest;
  }
  return undefined;
}

describe("AC5: dev catalogue is 404 in a production build", () => {
  it("the (dev) layout calls notFound() in production, even with the catalogue flag", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_TARGET", "production");
    vi.stubEnv("NEXT_PUBLIC_SHOW_CATALOGUE", "1");
    const { default: DevLayout } = await import("@/app/(dev)/layout");
    expect(notFoundDigest(() => DevLayout({ children: null }))).toMatch(/404/);
  });

  it("the catalogue sample PDF route is 404 in production", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_TARGET", "production");
    vi.stubEnv("NEXT_PUBLIC_DEV_CATALOGUE", "1");
    const { GET } = await import("@/app/(dev)/ui/sample.pdf/route");
    expect(notFoundDigest(() => GET())).toMatch(/404/);
  });

  it("stays reachable in local development (AC6)", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_TARGET", undefined);
    const { default: DevLayout } = await import("@/app/(dev)/layout");
    expect(DevLayout({ children: "catalogue" })).toBe("catalogue");
    const { GET } = await import("@/app/(dev)/ui/sample.pdf/route");
    expect(GET().headers.get("Content-Type")).toBe("application/pdf");
  });
});
