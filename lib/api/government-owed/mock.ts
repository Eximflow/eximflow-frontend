/**
 * Mock adapter for owed by the government (HOM-04): the backend's permission rule (`finance:read`) over the
 * synthetic fixture, filtered by `group` like the server.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { act, requirePermission } from "@/lib/api/setup/mock-kit";
import type { GovernmentOwedApi } from "./api";
import { governmentOwedFixture } from "./fixtures";

export const governmentOwedMock: GovernmentOwedApi = {
  list: (groups = []) =>
    act(() => {
      requirePermission("finance:read");
      return governmentOwedFixture(groups);
    }),
};

export function registerGovernmentOwedMockOps(): void {
  defineMockOp("owed_by_government", ({ query }) => governmentOwedMock.list(query?.group ?? []));
}
registerGovernmentOwedMockOps();
