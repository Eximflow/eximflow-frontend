import "@/components/ui/__tests__/helpers";
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { mockShipmentsApi } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import type { FreeTime } from "@/lib/api/shipments/types";
import { FreeTimeClocks } from "../parts/free-time-clocks";

// #94 SHP-03h: free-time clocks per container with per-diem cost.

afterEach(cleanup);

const clock = (over: Partial<FreeTime>): FreeTime => ({
  kind: "origin_detention",
  container_number: "SYNU1234567",
  starts_at: "2026-12-01T00:00:00Z",
  expires_at: "2026-12-12T00:00:00Z",
  last_free_day: "2026-12-12",
  free_days: 4,
  days_left: 1,
  days_over: 0,
  per_diem: null,
  cost_so_far: null,
  running: true,
  stopped_at: null,
  ...over,
});
const usd = (amount: string) => ({ amount, currency: "USD" });
const rowOf = (text: RegExp) => screen.getByText(text).closest("li") as HTMLElement;

describe("FreeTimeClocks", () => {
  it("ac1_origin_running_warn", () => {
    renderWithProviders(<FreeTimeClocks clocks={[clock({})]} />);
    const row = screen.getByRole("listitem");
    expect(row.textContent).toContain("Detention at origin · SYNU1234567 · 1 day left");
    expect(row).toHaveAttribute("data-tone", "warn");
    expect(within(row).getByText(/1 day left/).className).toContain("text-warn-ink");
  });

  it("ac1_more_than_two_days_is_neutral", () => {
    renderWithProviders(<FreeTimeClocks clocks={[clock({ kind: "combined", days_left: 5 })]} />);
    expect(screen.getByRole("listitem")).toHaveAttribute("data-tone", "neutral");
    expect(screen.getByRole("listitem").textContent).toContain("Free time at destination");
  });

  it("ac2_expired_cost", () => {
    renderWithProviders(<FreeTimeClocks clocks={[clock({ kind: "demurrage", days_left: -3, days_over: 3, per_diem: usd("75.00"), cost_so_far: usd("225.00") })]} />);
    const row = screen.getByRole("listitem");
    expect(row).toHaveAttribute("data-tone", "block");
    expect(row.textContent).toContain("Demurrage at destination");
    expect(row.textContent).toContain("3 days over");
    expect(row.textContent).toContain("USD 75.00/day · USD 225.00 so far");
    expect(within(row).getByText(/3 days over/).className).toContain("text-block-ink");
  });

  it("ac3_unknown_rate_and_total", () => {
    const { rerender } = renderWithProviders(<FreeTimeClocks clocks={[clock({ days_left: 6 })]} />);
    const row = rowOf(/6 days left/);
    expect(row.textContent).toContain("Rate unknown");
    expect(row.textContent).not.toMatch(/so far|\/day/);
    expect(screen.queryByText(/Cost so far, all containers/)).toBeNull();
    rerender(<FreeTimeClocks clocks={[clock({ days_left: 6 })]} total={usd("225.00")} />);
    expect(screen.getByText(/Cost so far, all containers: USD 225\.00/)).toBeInTheDocument();
  });

  it("ac5_accessible_tone", () => {
    renderWithProviders(
      <FreeTimeClocks
        clocks={[
          clock({}),
          clock({ container_number: "SYNU7654321", kind: "demurrage", days_over: 2, days_left: -2, per_diem: usd("75.00"), cost_so_far: usd("150.00") }),
          clock({ container_number: "SYNU1111111", running: false, stopped_at: "2026-12-05T00:00:00Z" }),
        ]}
      />,
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows[0].textContent).toContain("(ending soon)");
    expect(rows[1].textContent).toContain("(over the free time)");
    expect(rows[2].textContent).toContain("(stopped)");
    expect(document.body.textContent?.toLowerCase()).not.toContain("agent");
  });

  it("ac4_mock_fixtures_cover_origin_and_destination", async () => {
    const origin = await mockShipmentsApi.tracking(shipmentId(6));
    const dest = await mockShipmentsApi.tracking(shipmentId(3));
    const kinds = [...origin.free_time, ...dest.free_time].map((f) => f.kind);
    expect(kinds).toContain("origin_detention");
    expect(kinds).toContain("demurrage");
    expect(dest.free_time.some((f) => f.days_over === 3 && f.per_diem && f.cost_so_far)).toBe(true);
    expect((await mockShipmentsApi.tracking(shipmentId(12))).free_time.some((f) => f.per_diem === null)).toBe(true);
    expect(dest.free_time.some((f) => f.days_over === 3 && f.days_left === -3)).toBe(true);
    expect(dest.free_time.filter((f) => f.kind === "demurrage" || f.kind === "combined").length).toBeGreaterThan(1);
    expect(dest.free_time.some((f) => f.kind === "origin_detention" && !f.running)).toBe(true);
    expect(dest.free_time_cost_total).toEqual({ amount: "375.00", currency: "USD" });
    expect((await mockShipmentsApi.tracking(shipmentId(2))).free_time.every((f) => f.kind === "origin_detention" && f.running)).toBe(true);
  });

  it("masks per-diem, cost and total without finance access but keeps rate unknown", () => {
    renderWithProviders(<FreeTimeClocks hideAmounts clocks={[clock({ days_left: -3, days_over: 3, per_diem: usd("75.00"), cost_so_far: usd("225.00") }), clock({ container_number: "SYNU9999999", days_left: 6 })]} total={usd("225.00")} />);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/75\.00|225\.00/);
    expect(text).toContain("Rate unknown");
    expect(screen.getAllByText("Hidden for your role").length).toBeGreaterThanOrEqual(2);
  });

  it("shows the free days when known", () => {
    renderWithProviders(<FreeTimeClocks clocks={[clock({ free_days: 4 }), clock({ container_number: "SYNU2", free_days: 1 }), clock({ container_number: "SYNU3", free_days: null })]} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows[0].textContent).toContain("4 free days");
    expect(rows[1].textContent).toContain("1 free day");
    expect(rows[2].textContent).not.toContain("free day");
  });

  it("counts a negative days_left as expired, never as a negative number of days", () => {
    renderWithProviders(<FreeTimeClocks clocks={[clock({ days_left: -1, days_over: 0 })]} />);
    expect(screen.getByRole("listitem").textContent).not.toContain("-1");
  });
});
