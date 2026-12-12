import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { guaranteesMock, resetGuaranteeDb } from "@/lib/api/guarantees";

let search = "";
const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/guarantees",
}));

const { GuaranteeRegister } = await import("../guarantee-register");

const renderRegister = () => render(<Providers><GuaranteeRegister /></Providers>);

beforeEach(() => {
  search = "";
  push.mockClear();
  replace.mockClear();
  resetGuaranteeDb();
  setApiMode("mock");
  setCurrentDemo("demo_finance");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

describe("GTE-01 guarantees register (#146)", () => {
  it("ac1_lists_guarantees_with_countdown_tones", async () => {
    renderRegister();
    const row = (await screen.findByText("BG-ADV-0007")).closest("[role=row], tr, li") as HTMLElement;
    expect(within(row).getByText("Given")).toBeTruthy();
    expect(within(row).getByText("Advance payment")).toBeTruthy();
    expect(within(row).getByText("Savannah Auto Parts Inc.")).toBeTruthy();
    expect(within(row).getByText("Active")).toBeTruthy();
    expect(within(row).getByText(/in 116 days/)).toBeTruthy();
    // 5 days left: block tone; 24 days: warn tone; 116: neutral
    const urgent = (await screen.findByText("BG-BID-0005")).closest("[role=row], tr, li") as HTMLElement;
    expect(within(urgent).getByText(/in 5 days/).className).toContain("text-block-ink");
    const soon = (await screen.findByText("BG-PRF-0003")).closest("[role=row], tr, li") as HTMLElement;
    expect(within(soon).getByText(/in 24 days/).className).toContain("text-warn-ink");
    expect(within(row).getByText(/in 116 days/).className).not.toMatch(/block-ink|warn-ink/);
  });

  it("ac1_expiring_within_30_days_filter", async () => {
    search = "qf=expiring";
    renderRegister();
    await screen.findByText("BG-BID-0005");
    expect(screen.getByRole("button", { name: /Expiring within 30 days/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("BG-PRF-0003")).toBeTruthy();
    // 116 days, a draft and a released one are not "expiring"
    expect(screen.queryByText("BG-ADV-0007")).toBeNull();
    expect(screen.queryByText("BG-CUS-0001")).toBeNull();
    expect(screen.queryByText("BG-PAY-0009")).toBeNull();
  });

  it("ac5_empty_error_and_no_access_states", async () => {
    vi.spyOn(guaranteesMock, "list").mockResolvedValueOnce({ items: [], next_cursor: null });
    const first = renderRegister();
    expect(await screen.findByText("No guarantees yet")).toBeTruthy();
    first.unmount();

    vi.spyOn(guaranteesMock, "list").mockRejectedValueOnce(new ApiError({ title: "Forbidden", status: 403, detail: "Your role doesn't allow this." }));
    renderRegister();
    await waitFor(() => expect(screen.queryByText("No guarantees yet")).toBeNull());
    expect(await screen.findByText(/finance:read|don't have access|doesn't allow/i)).toBeTruthy();
  });

  it("ac2_new_guarantee_drawer_checks_required_fields_before_sending", async () => {
    search = "new=1";
    const user = userEvent.setup();
    const create = vi.spyOn(guaranteesMock, "create");
    renderRegister();
    await user.click(await screen.findByRole("button", { name: "Save as draft" }));
    expect((await screen.findAllByText("Required")).length).toBeGreaterThan(2);
    expect(create).not.toHaveBeenCalled();
  });
});
