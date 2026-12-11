import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { defineMockOp } from "@/lib/api/core/ops";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { resetPurchasingMock } from "@/lib/api/purchasing";
import { resetDemandMock } from "@/lib/api/purchasing/demand";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ProcurementPanel } from "../procurement-panel";

const SO_A = "so000000-0000-4000-8000-000000000001";
const SO_C = "so000000-0000-4000-8000-000000000008";
const SO_NONE = "so000000-0000-4000-8000-000000000009";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/sales/orders", useSearchParams: () => new URLSearchParams() }));
let perms = ["trade:read", "trade:write"];
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(perms), ready: true }) }));

function renderPanel(soId: string, extra?: ReactNode) {
  const client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(
    <>
      {extra}
      <ProcurementPanel soId={soId} />
    </>,
    { wrapper: Wrapper },
  );
}

beforeEach(() => {
  setCurrentDemo("demo_owner");
  setApiMode("mock");
  perms = ["trade:read", "trade:write"];
  resetProductsMock();
  resetPurchasingMock();
  resetDemandMock();
});
afterEach(() => {
  setMockPermissions(null);
  setCurrentDemo(null);
  setApiMode(null);
  resetDemandMock();
});

describe("ac6_coverage_and_rows", () => {
  it("shows the coverage with a bar, the component rows and a link to the order's open demand", async () => {
    renderPanel(SO_A);
    expect(await screen.findByText("Procurement coverage 33.3%")).toBeTruthy();
    const meter = screen.getByRole("meter", { name: "Procurement coverage" });
    expect(meter.getAttribute("aria-valuenow")).toBe("33.3");
    expect(screen.getByRole("link", { name: "Open demand" }).getAttribute("href")).toBe(`/purchasing/demand?sales_order_id=${SO_A}`);
    const rows = await screen.findAllByRole("listitem");
    expect(rows).toHaveLength(3);
    // The order's rows are named by their component once the demand list arrives.
    await waitFor(() => expect(screen.getByText("TEX-CPW-58")).toBeTruthy());
    expect(screen.getAllByText("DYE-RR-195")).toHaveLength(2);
    const poplin = screen.getByText("TEX-CPW-58").closest("li")!;
    expect(poplin.textContent).toMatch(/200/); // required and open
    expect(within(poplin).queryByText(/revised|changed/)).toBeNull();
  });

  it("names rows by their component (asking for up to 200) and never passes the finished product's SKU off as the component", async () => {
    const queries: Record<string, unknown>[] = [];
    defineMockOp("list_demand", ({ query }) => {
      queries.push({ ...query });
      return { items: [], next_cursor: null };
    });
    renderPanel(SO_A);
    expect(await screen.findAllByText("Component for TEX-TWL-500")).toHaveLength(3);
    expect(queries[0]).toMatchObject({ sales_order_id: SO_A, include_covered: true, limit: 200 });
    expect(screen.queryByText("TEX-TWL-500")).toBeNull();
  });

  it("a flagged row shows its reason and Mark reviewed clears it (with trade:write only)", async () => {
    renderPanel(SO_C);
    expect(await screen.findByText("Order changed")).toBeTruthy();
    expect(screen.getByText("No ship date")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark SO-26-0040 reviewed" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark reviewed" }));
    await waitFor(() => expect(screen.queryByText("Order changed")).toBeNull());
  });

  it("without trade:write the flag shows but cannot be cleared", async () => {
    perms = ["trade:read"];
    renderPanel(SO_C);
    expect(await screen.findByText("Order changed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
  });

  it("a failed or slow load stays inside the panel and leaves the rest of the tab alone", async () => {
    defineMockOp("sales_order_procurement", () => {
      throw apiErrorFrom({ title: "Server error", status: 500, detail: "Something broke" });
    });
    const first = renderPanel(SO_A, <p>Purchase orders list</p>);
    expect(await screen.findByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(screen.getByText("Purchase orders list")).toBeTruthy();
    first.unmount();

    defineMockOp("sales_order_procurement", () => new Promise(() => {}));
    renderPanel(SO_A, <p>Purchase orders list</p>);
    expect(screen.getByText("Purchase orders list")).toBeTruthy();
    expect(screen.queryByText(/Procurement coverage/)).toBeNull();
  });
});

describe("ac6_null_coverage", () => {
  it("coverage_pct null says there is nothing to buy and shows no bar", async () => {
    renderPanel(SO_NONE);
    expect(await screen.findByText("No components to buy for this order")).toBeTruthy();
    expect(screen.queryByRole("meter")).toBeNull();
    expect(screen.queryByText(/Procurement coverage/)).toBeNull();
  });

  it("coverage_pct 0.0 shows 0%, not the null text", async () => {
    defineMockOp("sales_order_procurement", () => ({ sales_order_id: SO_A, coverage_pct: "0.0", rows: [] }));
    renderPanel(SO_A);
    expect(await screen.findByText("Procurement coverage 0.0%")).toBeTruthy();
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("0");
    expect(screen.queryByText("No components to buy for this order")).toBeNull();
  });
});
