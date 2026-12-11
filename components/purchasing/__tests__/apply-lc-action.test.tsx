import "@/components/ui/__tests__/helpers";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockPurchasingApi, resetPurchasingMock } from "@/lib/api/purchasing";
import { poId } from "@/lib/api/purchasing/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { PurchaseOrderScreen } from "../order-record";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing/orders", useSearchParams: () => new URLSearchParams() }));
let perms = ["trade:read", "trade:write", "finance:write"];
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(perms), ready: true }) }));

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetPurchasingMock();
  perms = ["trade:read", "trade:write", "finance:write"];
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
});

async function applyVisible() {
  await screen.findAllByRole("heading", { level: 1 });
  await screen.findAllByText(/Receive|Preview/);
  if (!screen.queryByText("Apply for an LC")) {
    const more = screen.queryAllByRole("button", { name: "More actions" })[0];
    if (more) await userEvent.setup().click(more);
  }
  return !!(await screen.findByText("Apply for an LC", {}, { timeout: 800 }).catch(() => null));
}

describe("Apply for an LC on the purchase order", () => {
  it("is offered on an import order that is past draft", async () => {
    renderWithProviders(<PurchaseOrderScreen id={poId(5)} />);
    expect(await applyVisible()).toBe(true);
  });

  it("is hidden on an export order", async () => {
    renderWithProviders(<PurchaseOrderScreen id={poId(2)} />);
    expect(await applyVisible()).toBe(false);
  });

  it("is hidden on a draft import order", async () => {
    const source = await mockPurchasingApi.get(poId(5));
    const po = await mockPurchasingApi.create({ supplier_id: source.supplier_id, currency: "EUR", trade_direction: "import", trade_flow: "direct", lines: source.lines.map((l) => ({ product_id: l.product_id, description: l.description, quantity: l.quantity, unit: l.unit, unit_price: l.unit_price ?? undefined, discount_pct: "0" })) } as never);
    expect(po.status).toBe("draft");
    renderWithProviders(<PurchaseOrderScreen id={po.id} />);
    expect(await applyVisible()).toBe(false);
  });

  it("is hidden without finance:write", async () => {
    perms = ["trade:read", "trade:write"];
    renderWithProviders(<PurchaseOrderScreen id={poId(5)} />);
    expect(await applyVisible()).toBe(false);
  });
});
