import "@/components/ui/__tests__/helpers";
import { expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Providers } from "@/components/ui/__tests__/helpers";
import { exportFiltersFrom } from "@/lib/api/exports";
import { isoWeekOf, useShipmentsCalendar } from "@/lib/api/shipments";
import { CalendarView } from "../list/views";
import { addMonths, dayKey, monthStart } from "@/lib/dates";

vi.mock("@/lib/api/shipments", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api/shipments")>(),
  useShipmentsCalendar: vi.fn(() => ({})),
}));

it("keeps destination and ETD bounds for shipment export", () => {
  const filters = { destination_country: ["DE", "US"], etd_from: "2027-03-01", etd_to: "2027-03-31" };
  expect(exportFiltersFrom(filters)).toMatchObject(filters);
});

it("loads weeks for a navigated shipment month outside the initial window", async () => {
  render(<Providers><CalendarView filter={() => true} /></Providers>);
  fireEvent.click(screen.getByRole("button", { name: "Month" }));
  for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  const week = isoWeekOf(addMonths(monthStart(dayKey(Date.now())), 4));
  await waitFor(() => expect(vi.mocked(useShipmentsCalendar).mock.calls.map(([w]) => w)).toContain(week));
});
