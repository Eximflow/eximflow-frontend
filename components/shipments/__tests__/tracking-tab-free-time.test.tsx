import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { mockShipmentsApi, resetShipmentsMock, type ShipmentDetail } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { setCurrentDemo } from "@/lib/auth/demo";
import { TrackingTab } from "../tabs/tracking-tab";
import { ShipmentRecordContext, type ShipmentRecordCtx } from "../record/context";

// #94: the tracking tab lists the free-time clocks of mock shipment 3 and the total.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/shipments/EXP-0402/tracking", useSearchParams: () => new URLSearchParams() }));

let detail: ShipmentDetail;
beforeAll(async () => {
  detail = await mockShipmentsApi.get(shipmentId(3));
});
afterEach(() => {
  cleanup();
  setCurrentDemo(null);
  resetShipmentsMock();
});

function show(canFinance: boolean) {
  const ctx: ShipmentRecordCtx = { routeKey: detail.ref, id: detail.id, detail, summary: undefined, canWrite: true, canFinance, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn() };
  return renderWithProviders(
    <ShipmentRecordContext.Provider value={ctx}>
      <TrackingTab />
    </ShipmentRecordContext.Provider>,
  );
}

describe("tracking tab free time", () => {
  it("lists origin and destination clocks with the total", async () => {
    show(true);
    const box = await screen.findByTestId("free-time-clocks");
    await waitFor(() => expect(box.textContent).toContain("Cost so far, all containers: USD 375.00"));
    expect(box.textContent).toContain("Detention at origin");
    expect(box.textContent).toContain("Demurrage at destination");
    expect(box.textContent).toContain("Free time at destination");
    expect(box.textContent).toContain("USD 75.00/day · USD 225.00 so far · 7 free days");
  });

  it("masks the amounts without finance access", async () => {
    show(false);
    const box = await screen.findByTestId("free-time-clocks");
    expect(box.textContent).not.toMatch(/75\.00|225\.00|375\.00/);
    expect(box.textContent).toContain("Hidden for your role");
  });
});
