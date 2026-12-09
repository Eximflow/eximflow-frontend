import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { purchasingSettingsMock } from "@/lib/api/purchasing-settings";
import { purchasingSettingsTable, registerPurchasingSettingsMockOps } from "@/lib/api/purchasing-settings/mock";
import { problem, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { defineMockOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import { PurchasingScreen } from "../purchasing-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/purchasing", useSearchParams: () => new URLSearchParams() }));

let client: QueryClient;
function renderScreen() {
  client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<PurchasingScreen />, { wrapper: Wrapper });
}

const box = async (name: RegExp) => (await screen.findByRole("textbox", { name })) as HTMLInputElement;

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  setMockActor(null);
  registerPurchasingSettingsMockOps();
  vi.restoreAllMocks();
});

describe("SET-01 Purchasing settings (#168)", () => {
  it("ac1_shows_settings", async () => {
    const view = renderScreen();
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect((await box(/^Price tolerance/)).value).toBe("2.5");
    expect((await box(/^Quantity tolerance/)).value).toBe("0");
    expect((await box(/^Amount tolerance/)).value).toBe("1");
    expect((await box(/^Over-receipt allowed/)).value).toBe("5");
    expect((await box(/^Expiry alert/)).value).toBe("30");
    expect(screen.getByText(/Accept a supplier price up to this much above the purchase order/)).toBeTruthy();
    expect(screen.getByText(/The purchase order, goods receipt and bill must agree\./)).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Three-way", selected: true })).toBeTruthy();
  });

  it("ac1_error_state", async () => {
    defineMockOp("get_purchasing_settings", () => {
      throw problem(500, "The server had a problem.");
    });
    renderScreen();
    expect(await screen.findByText("This didn't load")).toBeTruthy();
  });

  it("ac2_save_if_match_412_422", async () => {
    renderScreen();
    const price = await box(/^Price tolerance/);
    const set = vi.spyOn(purchasingSettingsMock, "set");
    fireEvent.change(price, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("tab", { name: "Two-way" }));
    fireEvent.change(await box(/^Expiry alert/), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Purchasing settings saved.")).toBeTruthy();
    expect(set).toHaveBeenCalledWith({ price_tolerance_pct: "3", quantity_tolerance_pct: "0", amount_tolerance_pct: "1", over_receipt_pct: "5", default_match_type: "two_way", expiry_alert_days: 45 }, 'W/"3"');
    expect(purchasingSettingsTable.find("purchasing-settings").version).toBe(4);

    // 412: the record moved on after it was loaded.
    purchasingSettingsTable.put({ ...purchasingSettingsTable.find("purchasing-settings"), version: 9 });
    fireEvent.change(await box(/^Amount tolerance/), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText(/Someone changed these settings; reload/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByText(/Someone changed these settings/)).toBeNull());

    // 422 lands on its field.
    defineMockOp("set_purchasing_settings", () => {
      throw problem(422, "Too high.", { code: "invalid", errors: [{ loc: ["body", "over_receipt_pct"], msg: "Over-receipt can't be more than 50%.", type: "invalid" }] });
    });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Over-receipt can't be more than 50%.")).toBeTruthy();
  });

  it("ac2_blank_field_blocks_the_request", async () => {
    renderScreen();
    const set = vi.spyOn(purchasingSettingsMock, "set");
    fireEvent.change(await box(/^Price tolerance/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Enter a value.")).toBeTruthy();
    expect(set).not.toHaveBeenCalled();
  });

  it("ac3_read_only_without_permission", async () => {
    setCurrentDemo("demo_viewer");
    renderScreen();
    expect((await box(/^Price tolerance/)).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect(screen.getByText(/You can see these settings but not change them/)).toBeTruthy();
  });
});
