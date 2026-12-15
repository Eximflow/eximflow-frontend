import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ComplianceScreen } from "../compliance-screen";

const state = vi.hoisted(() => ({ loading: false }));
vi.mock("../../shared", () => ({
  IncentiveTabs: () => null,
  useProceedsT: () => (key: string) => key,
  useSetParams: () => vi.fn(),
  useUrlFlag: (key: string) => [key === "view" ? "calendar" : null],
  useWorkspaceDay: () => ({ today: "2026-12-15" }),
}));
vi.mock("@/lib/use-now", () => ({ useNow: () => Date.UTC(2026, 11, 15, 12) }));
vi.mock("@/components/compliance/export-licences/link-card", () => ({ ExportLicencesLinkCard: () => null }));
vi.mock("@/lib/api/incentives", () => ({
  calendarBuckets: () => ({ overdue: [], this_week: [], this_month: [], later: [] }),
  useComplianceCalendar: ({ from, to }: { from: string; to: string }) => ({
    isLoading: state.loading,
    data: { items: !state.loading && from <= "2027-03-31" && to >= "2027-03-31"
      ? [{ id: "lut", kind: "registration_renewal", due_on: "2027-03-31", title: "LUT renewal", href: "/settings/registrations" }] : [] },
  }),
}));

it("keeps month navigation through empty ranges and loading until a future renewal", () => {
  const view = render(<ComplianceScreen />);
  const next = () => fireEvent.click(screen.getByRole("button", { name: /next month/i }));
  expect(screen.queryByText("LUT renewal")).toBeNull();
  next();
  state.loading = true;
  view.rerender(<ComplianceScreen />);
  state.loading = false;
  view.rerender(<ComplianceScreen />);
  expect(screen.getByText("January 2027")).toBeVisible();
  next();
  next();
  expect(screen.getByText("March 2027")).toBeVisible();
  expect(screen.getByText("LUT renewal")).toBeVisible();
});
