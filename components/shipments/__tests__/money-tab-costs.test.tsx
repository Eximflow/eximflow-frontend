import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import type { Schema } from "@/lib/api/core/typed";
import { mockMe } from "@/lib/api/me/mock";
import { mockShipmentsApi, resetShipmentsMock, type ShipmentDetail } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { setCurrentDemo } from "@/lib/auth/demo";
import { MoneyTab } from "../tabs/money-tab";
import { ShipmentRecordContext, type ShipmentRecordCtx } from "../record/context";

// #79 SHP-03i: the Money tab's cost table on GET /shipments/{id}/costs (http mode, stubbed backend).

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/shipments/EXP-0418/money", useSearchParams: () => new URLSearchParams() }));

let detail: ShipmentDetail;
beforeAll(async () => {
  detail = await mockShipmentsApi.get(shipmentId(1));
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
  resetShipmentsMock();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });
const item = (over: Partial<Schema<"ShipmentCostItemRead">>): Schema<"ShipmentCostItemRead"> => ({
  id: "c1",
  category: "freight",
  category_label: "Freight",
  description: "Ocean freight",
  costed: { amount: "3400.00", currency: "USD" },
  actual: { amount: "3400.00", currency: "USD" },
  fx_rate: "83.33",
  party_name: "Seaways Forwarding",
  source_ref: "SW-26-1187",
  vendor_bill_id: "vb-1",
  ...over,
});
const costs = (over: Partial<Schema<"ShipmentCostsRead">> = {}): Schema<"ShipmentCostsRead"> => ({
  shipment_id: detail?.id,
  visible: true,
  base_currency: "INR",
  value_fx_rate: "83.33",
  unconverted: false,
  totals: { costed_base: "283322.00", actual_base: "283322.00" },
  items: [item({}), item({ id: "c2", category: "port", category_label: "Port charges", description: "Terminal handling", costed: null, actual: { amount: "280.00", currency: "USD" }, vendor_bill_id: null, source_ref: null })],
  ...over,
});

function show(body: Schema<"ShipmentCostsRead">) {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  const me = mockMe();
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string) => {
      const path = new URL(String(u), "http://localhost").pathname.replace(/^.*\/api\/v1/, "");
      if (path === "/me") return json(me);
      if (path.endsWith("/costs")) return json(body);
      return json({ items: [], next_cursor: null });
    }),
  );
  const ctx: ShipmentRecordCtx = { routeKey: detail.ref, id: detail.id, detail, summary: undefined, canWrite: true, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${detail.ref}/${tab}`, open: vi.fn() };
  return renderWithProviders(
    <ShipmentRecordContext.Provider value={ctx}>
      <MoneyTab />
    </ShipmentRecordContext.Provider>,
  );
}

describe("ac4 the cost table", () => {
  it("shows costed vs actual per category with the backend's labels, bill links and totals in the base currency", async () => {
    show(costs());
    const table = await screen.findByRole("table", { name: /Costs/ });
    expect(within(table).getByText(/^Freight/)).toBeTruthy();
    expect(within(table).getByText(/^Port charges/)).toBeTruthy();
    expect(within(table).getByRole("link", { name: "SW-26-1187" }).getAttribute("href")).toBe("/payments/costs?id=vb-1");
    const totals = within(table).getByTestId("cost-totals");
    expect(within(totals).getByText(/Total in INR/)).toBeTruthy();
    expect(within(totals).getAllByText(/2,83,322\.00/).length).toBe(2);
    expect(screen.queryByText(/no exchange rate/)).toBeNull();
  });

  it("says so when some amounts have no exchange rate and aren't in the totals", async () => {
    show(costs({ unconverted: true, totals: { costed_base: "283322.00", actual_base: null } }));
    await screen.findByRole("table", { name: /Costs/ });
    expect(await screen.findByText("Some amounts have no exchange rate and aren't in the totals")).toBeTruthy();
  });

  it("reads Hidden for your role when the costs aren't visible", async () => {
    show(costs({ visible: false, items: [], totals: { costed_base: null, actual_base: null } }));
    await waitFor(() => expect(screen.getAllByText("Hidden for your role").length).toBeGreaterThan(0));
    expect(screen.queryByRole("table", { name: /Costs/ })).toBeNull();
  });
});
