import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { mockShipmentsApi, resetShipmentsMock, shipmentMockRecord, type ShipmentDetail } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { destinationRequirementsFor } from "@/lib/api/shipments/mock/fixtures";
import { DestinationRequirements } from "../compliance/destination-requirements";
import { ShipmentRecordContext, type ShipmentRecordCtx } from "../record/context";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/shipments/EXP-0418/compliance", useSearchParams: () => new URLSearchParams() }));

const ctxOf = (detail: ShipmentDetail): ShipmentRecordCtx => ({ routeKey: detail.ref, id: detail.id, detail, summary: undefined, canWrite: true, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn() });

async function show(n: number, country?: string) {
  if (country) shipmentMockRecord(shipmentId(n)).requirements.push(...destinationRequirementsFor(country, new Date().toISOString()));
  const detail = await mockShipmentsApi.get(shipmentId(n));
  render(
    <Providers>
      <ShipmentRecordContext.Provider value={ctxOf(detail)}>
        <DestinationRequirements />
      </ShipmentRecordContext.Provider>
    </Providers>,
  );
}

beforeAll(() => resetShipmentsMock());
afterEach(() => resetShipmentsMock());

describe("DestinationRequirements", () => {
  it("AC1: an IN to EG shipment shows ACID under References, blocking Ready to ship; a valid value marks it received", async () => {
    await show(1, "EG");
    expect(await screen.findByText("References")).toBeTruthy();
    expect(screen.getByText("Advance Cargo Information (ACID) number")).toBeTruthy();
    expect(screen.getByText("Blocks: Ready to ship")).toBeTruthy();
    const input = screen.getByLabelText("ACID number");
    fireEvent.change(input, { target: { value: "12345" } });
    fireEvent.click(screen.getByRole("button", { name: "Enter reference" }));
    expect(await screen.findByText(/doesn't look right/)).toBeTruthy();
    fireEvent.change(input, { target: { value: "1234567890123456789" } });
    fireEvent.click(screen.getByRole("button", { name: "Enter reference" }));
    await waitFor(() => expect(screen.getByText("1234567890123456789")).toBeTruthy());
    expect(screen.getByText("Received")).toBeTruthy();
    expect(screen.queryByText("Blocks: Ready to ship")).toBeNull();
  });

  it("AC2: registration rows show held or missing with the right link", async () => {
    await show(3);
    expect(await screen.findByText("Registrations")).toBeTruthy();
    expect(screen.getByText("Missing")).toBeTruthy();
    expect(screen.getAllByText("Rule to verify").length).toBeGreaterThan(0);
    const link = screen.getByRole("link", { name: "Open the party's KYC" });
    expect(link.getAttribute("href")).toMatch(/^\/parties\//);
  });

  it("AC3: statement rows show the printed text", async () => {
    await show(5);
    expect(await screen.findByText("Printed statements")).toBeTruthy();
    expect(screen.getByText(/treated and marked according to ISPM 15/)).toBeTruthy();
  });

  it("AC5: says so when the destination asks for nothing more", async () => {
    await show(4);
    expect(await screen.findByText("The destination asks for nothing beyond documents.")).toBeTruthy();
  });
});
