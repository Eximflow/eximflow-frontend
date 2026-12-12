/**
 * Mock adapter for the owner dashboard (HOM-04): the backend's permission rule (`finance:read` or `trade:read`,
 * money only with `finance:read`) over the synthetic fixture.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { missingPermissionText } from "@/lib/api/roles/logic";
import { act, actorCan, problem } from "@/lib/api/setup/mock-kit";
import type { OwnerDashboardApi, OwnerProfitApi } from "./api";
import { ownerDashboardFixture, ownerProfitFixture } from "./fixtures";

export const ownerDashboardMock: OwnerDashboardApi = {
  get: (period = "month") =>
    act(() => {
      const money = actorCan("finance:read");
      if (!money && !actorCan("trade:read")) throw problem(403, missingPermissionText("finance:read"), { code: "permission_denied", details: { permission: "finance:read", permissions: ["finance:read", "trade:read"] } });
      return ownerDashboardFixture(period, money);
    }),
};

export function registerOwnerDashboardMockOps(): void {
  defineMockOp("owner_dashboard", ({ query }) => ownerDashboardMock.get(query?.period ?? "month"));
}
registerOwnerDashboardMockOps();

/** Same permission rule as the dashboard: `trade:read` sees counts and refs, `finance:read` sees the money. */
export const ownerProfitMock: OwnerProfitApi = {
  get: (period = "month") =>
    act(() => {
      const money = actorCan("finance:read");
      if (!money && !actorCan("trade:read")) throw problem(403, missingPermissionText("finance:read"), { code: "permission_denied", details: { permission: "finance:read", permissions: ["finance:read", "trade:read"] } });
      return ownerProfitFixture(period, money);
    }),
};

export function registerOwnerProfitMockOps(): void {
  defineMockOp("owner_profit", ({ query }) => ownerProfitMock.get(query?.period ?? "month"));
}
registerOwnerProfitMockOps();
