import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { loadPlanFixture, loadPlanKey, pctToRatio, warningTone } from "../index";

const S = "5a1e0000-0000-4000-a000-000000000418";

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("load plan (#121)", () => {
  it("ac1_http_operation", async () => {
    const calls: { url: URL; method: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url: new URL(url), method: init.method ?? "GET" });
        return new Response(JSON.stringify(loadPlanFixture(S)), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const plan = await callOp("get_load_plan", { path: { shipment_id: S } });
    expect(`${calls[0].method} ${calls[0].url.pathname}`).toBe(`GET /api/v1/shipments/${S}/load-plan`);
    expect(plan.containers[0]).toMatchObject({ container_number: "SYNU1234567", packages: 20, gross_weight_kg: "27000.000" });
    expect(plan.containers[0].lines).toHaveLength(2);
    // Under the shipments domain: every container and packing-list write already invalidates it.
    expect(loadPlanKey(S)[0]).toBe("shipments");
  });

  it("ac5_mock_shape", async () => {
    setApiMode("mock");
    const plan = await callOp("get_load_plan", { path: { shipment_id: S } });
    expect(plan.shipment_id).toBe(S);
    expect(plan.unassigned_packages).toBeGreaterThan(0);
    const near = plan.containers.find((c) => c.warnings.includes("near_payload"))!;
    expect(near.capacity_source).toBe("typical");
    expect(pctToRatio(near.payload_utilisation_pct)).toBeGreaterThan(0.95);
    expect(pctToRatio(near.payload_utilisation_pct)).toBeLessThan(1);
    for (const c of plan.containers) {
      expect(typeof c.packages).toBe("number");
      expect(typeof c.gross_weight_kg).toBe("string");
      expect(Array.isArray(c.lines)).toBe(true);
    }
    expect(warningTone("over_payload")).toBe("block");
    expect(warningTone("near_payload")).toBe("warn");
    expect(pctToRatio(null)).toBeNull();
  });
});
