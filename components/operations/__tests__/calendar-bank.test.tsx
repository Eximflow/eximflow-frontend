import { Providers } from "@/components/ui/__tests__/helpers";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CalendarScreen } from "../calendar-screen";

const state = vi.hoisted(() => ({ finance: false, query: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("month=2026-12&view=agenda&kind=bank_maturity"),
  usePathname: () => "/calendar",
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock("@/lib/permissions", async (load) => ({
  ...(await load<typeof import("@/lib/permissions")>()),
  usePermission: (key: string) => key === "finance:read" && state.finance,
}));
vi.mock("@/lib/api/operations/hooks", async (load) => ({
  ...(await load<typeof import("@/lib/api/operations/hooks")>()),
  useCalendar: (args: unknown) => {
    state.query(args);
    return { data: { items: [{ id: "bank:1", kind: "bank_maturity", label: "Bill due", at: "2026-12-09T10:00:00Z", all_day: true, ref: "BILL-QA", subject_type: "bank_submission", subject_id: "bill-1" }] } };
  },
}));
vi.mock("@/components/shell/shortcuts", () => ({ useShortcut: vi.fn() }));
vi.mock("@/components/shell/panel", () => ({ PageHeader: () => null, PageBody: ({ children }: React.PropsWithChildren) => children }));
afterEach(() => { cleanup(); state.query.mockClear(); });

it.each([true, false])("restricts maturity filters and cached events with finance:read=%s", (finance) => {
  state.finance = finance;
  render(<CalendarScreen />, { wrapper: Providers });
  expect(state.query.mock.calls[0][0].kinds).toEqual(finance ? ["bank_maturity"] : undefined);
  if (finance) {
    expect(screen.getByRole("button", { name: "Bank submission maturity" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("link", { name: "BILL-QA" })).toHaveAttribute("href", "/bank-submissions/bill-1");
  } else {
    expect(screen.queryByText("Bank submission maturity")).toBeNull();
    expect(screen.queryByText("BILL-QA")).toBeNull();
    expect(screen.queryByText("Bill due")).toBeNull();
  }
});
