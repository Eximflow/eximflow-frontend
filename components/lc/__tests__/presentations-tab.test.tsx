import "@/components/ui/__tests__/helpers";
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import * as ops from "@/lib/api/core/ops";
import * as lookup from "@/lib/api/customs/lookup";
import { lettersOfCreditApi, resetTradeFinanceDb } from "@/lib/api/lc";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { PresentationsTab } from "../presentations-tab";

beforeEach(() => {
  resetTradeFinanceDb();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

it("renders an under-review LC with a timestamp from the shipment API and no presentations", async () => {
  const lc = await lettersOfCreditApi.get(LC_IDS.busan);
  setApiMode("http");
  vi.spyOn(ops, "callOp").mockResolvedValueOnce({ pol: "INMAA", etd: "2026-12-13T20:00:00Z" } as never);
  const shipment = await lookup.getShipment("shipment");
  setApiMode("mock");
  vi.spyOn(lookup, "useShipmentInfo").mockReturnValue({ data: shipment } as ReturnType<typeof lookup.useShipmentInfo>);
  renderWithProviders(<PresentationsTab lc={lc} readOnly={false} />);
  expect(await screen.findByText("No documents presented under this LC yet.")).toBeTruthy();
  expect(shipment?.shippedOn).toBe("2026-12-14");
  expect(screen.queryByText("New bank submission")).toBeNull();
  expect(screen.getByText(/Accept this LC/)).toBeTruthy();
});

it("shows existing drawings and the new submission link for an accepted LC", async () => {
  const lc = await lettersOfCreditApi.get(LC_IDS.alNoor);
  renderWithProviders(<PresentationsTab lc={lc} readOnly={false} />);
  expect(await screen.findByText("BS-26-0011")).toBeTruthy();
  expect(screen.getByText("BS-26-0015")).toBeTruthy();
  expect(screen.getByRole("link", { name: "New bank submission" }).getAttribute("href")).toContain(lc.id);
});
