/**
 * Mock adapter for the owner dashboard (HOM-04): the backend's permission rule (`finance:read` or `trade:read`,
 * money only with `finance:read`) over the synthetic fixture.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { missingPermissionText } from "@/lib/api/roles/logic";
import { act, actorCan, problem } from "@/lib/api/setup/mock-kit";
import type { OwnerDashboardApi } from "./api";
import { ownerDashboardFixture } from "./fixtures";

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
