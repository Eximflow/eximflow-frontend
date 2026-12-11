/**
 * Mock adapter for money at risk (HOM-04): the backend's permission rules (`finance:read` for the list,
 * `finance:write` for "check again") over the synthetic fixture. A refresh answers with the same shape and a new
 * `generated_at`.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { HOUR } from "@/lib/api/core/mock";
import { act, nowIso, requirePermission } from "@/lib/api/setup/mock-kit";
import type { MoneyAtRiskApi } from "./api";
import { moneyAtRiskFixture } from "./fixtures";

let checkedAt: string | null = null;
const lastChecked = () => (checkedAt ??= new Date(Date.now() - 3 * HOUR).toISOString());

/** Back to the first-load state (tests). */
export function resetMoneyAtRiskMock(): void {
  checkedAt = null;
}

export const moneyAtRiskMock: MoneyAtRiskApi = {
  list: ({ kinds = [] } = {}) =>
    act(() => {
      requirePermission("finance:read");
      return moneyAtRiskFixture(kinds, lastChecked());
    }),
  refresh: (kinds = []) =>
    act(() => {
      requirePermission("finance:write");
      checkedAt = nowIso();
      return moneyAtRiskFixture(kinds, checkedAt);
    }),
};

export function registerMoneyAtRiskMockOps(): void {
  defineMockOp("money_at_risk", ({ query }) => moneyAtRiskMock.list({ kinds: query?.kind ?? [], order: query?.order }));
  defineMockOp("refresh_money_at_risk", ({ query }) => moneyAtRiskMock.refresh(query?.kind ?? []));
}
registerMoneyAtRiskMockOps();
