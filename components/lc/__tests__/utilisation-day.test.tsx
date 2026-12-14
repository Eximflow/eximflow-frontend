import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { dayKey } from "@/lib/dates";
import type { LetterOfCredit } from "@/lib/api/lc";
import { UtilisationTab } from "../utilisation-tab";

vi.mock("@/lib/api/lc", async (load) => ({
  ...(await load<typeof import("@/lib/api/lc")>()),
  useUnlinkLetterOfCredit: () => ({}),
  useLcUtilisation: () => ({
    data: {
      currency: "USD", amount: "100", balance: "100", maximum_amount: "100", minimum_full_drawing: "100",
      drawn_amount: "0", settled_amount: "0", utilised_pct: "83.3300", drawings: [],
      latest_shipment_date: "2026-12-31", expiry_date: "2027-02-15",
      days_to_latest_shipment: 18, days_to_expiry: 64,
    },
  }),
}));

it("advances both counts at workspace midnight even with a cached UTC snapshot", () => {
  const tab = (instant: string) => (
    <UtilisationTab today={dayKey(instant, "Asia/Kolkata")} lc={{ id: "lc" } as LetterOfCredit} readOnly onLink={() => {}} />
  );
  const view = render(tab("2026-12-13T18:29:59Z"));
  expect(screen.getByText("in 64 days")).toBeInTheDocument();
  expect(screen.getByText("in 18 days")).toBeInTheDocument();
  for (const at of ["2026-12-13T18:30:00Z", "2026-12-14T00:00:00Z"]) {
    view.rerender(tab(at));
    expect(screen.getByText("in 63 days")).toBeInTheDocument();
    expect(screen.getByText("in 17 days")).toBeInTheDocument();
  }
});

it("shows utilisation to two decimal places without scaling percentage points", () => {
  render(<UtilisationTab today="2026-12-14" lc={{ id: "lc" } as LetterOfCredit} readOnly onLink={() => {}} />);
  expect(screen.getByText("83.33% utilised")).toBeInTheDocument();
  expect(screen.queryByText(/83\.3300%/)).not.toBeInTheDocument();
});
