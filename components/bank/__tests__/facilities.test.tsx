import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetTradeFinanceDb } from "@/lib/api/lc/mock-db";
import { bankSubmissionsMock as bankSubmissionsApi } from "@/lib/api/bank-submissions";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/settings/bank-facilities",
}));

const { BankFacilitiesScreen } = await import("../facilities");

const problem = (status: number, code: string, extra: Record<string, unknown> = {}) => new ApiError({ title: "Request failed", status, detail: `Server says ${code}.`, details: { code, ...extra } });

function renderScreen() {
  return render(
    <Providers>
      <BankFacilitiesScreen />
    </Providers>,
  );
}

const card = async (name: RegExp) => (await screen.findByRole("heading", { name })).closest("section") as HTMLElement;

beforeEach(() => {
  resetTradeFinanceDb();
  setApiMode("mock");
  setCurrentDemo("demo_finance");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

describe("BNK-05 bank facilities (#142)", () => {
  it("ac2_pack_labels", async () => {
    renderScreen();
    const pcfc = within(await card(/PCFC – USD/));
    // the server's kind_label, not a client lookup of the kind value
    expect(pcfc.getByText("PCFC")).toBeTruthy();
    expect(pcfc.getByText(/51\.00% used|51% used|51\.00/)).toBeTruthy();
    const pc = within(await card(/Export packing credit/));
    expect(pc.getByText("Packing credit")).toBeTruthy();
    expect(within(await card(/Foreign bill discounting/)).getByText("Bill discounting")).toBeTruthy();
  });

  it("ac3_excess_flow", async () => {
    const user = userEvent.setup();
    const add = vi.spyOn(bankSubmissionsApi, "addDrawdown");
    renderScreen();
    await user.click(within(await card(/PCFC – USD/)).getByRole("button", { name: "Record drawdown" }));
    const dlg = await screen.findByRole("dialog", { name: "Record drawdown" });
    await user.type(within(dlg).getByRole("textbox", { name: /Amount/ }), "400000");
    expect(await within(dlg).findByText(/This is more than the available/)).toBeTruthy();
    await user.click(within(dlg).getByRole("button", { name: "Record drawdown" }));
    expect(add).not.toHaveBeenCalled();
    await user.click(within(dlg).getByRole("button", { name: "Record anyway (bank allowed an excess)" }));
    expect(within(dlg).getByText(/recorded as an excess the bank allowed/)).toBeTruthy();
    await user.click(within(dlg).getByRole("button", { name: "Record drawdown" }));
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(add.mock.calls[0][1]).toMatchObject({ amount: "400000", allow_excess: true });
  });

  it("ac3_excess_offered_after_a_server_refusal_and_currency_mismatch_lands_on_the_amount", async () => {
    const user = userEvent.setup();
    const add = vi.spyOn(bankSubmissionsApi, "addDrawdown").mockRejectedValueOnce(problem(422, "facility_limit_exceeded")).mockRejectedValueOnce(problem(422, "drawdown_currency_mismatch"));
    renderScreen();
    await user.click(within(await card(/PCFC – USD/)).getByRole("button", { name: "Record drawdown" }));
    const dlg = await screen.findByRole("dialog", { name: "Record drawdown" });
    await user.type(within(dlg).getByRole("textbox", { name: /Amount/ }), "1000");
    await user.click(within(dlg).getByRole("button", { name: "Record drawdown" }));
    await user.click(await within(dlg).findByRole("button", { name: "Record anyway (bank allowed an excess)" }));
    await user.click(within(dlg).getByRole("button", { name: "Record drawdown" }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    expect(add.mock.calls[1][1]).toMatchObject({ allow_excess: true });
    expect(await within(dlg).findByText("This facility is in USD. Enter the amount in USD.")).toBeTruthy();
  });

  it("ac3_no_excess_option_without_finance_write", async () => {
    setCurrentDemo("demo_ops");
    renderScreen();
    await card(/PCFC – USD/);
    expect(screen.queryByRole("button", { name: "Record drawdown" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add facility" })).toBeNull();
  });

  it("ac4_archive_dependents", async () => {
    const user = userEvent.setup();
    const archive = vi.spyOn(bankSubmissionsApi, "archiveFacility").mockRejectedValue(
      problem(409, "facility_has_outstanding", { dependents: [{ subject_type: "bank_facility_drawdown", label: "Outstanding drawdowns", count: 1, refs: ["BS-26-0013 Savannah D/P"] }] }),
    );
    renderScreen();
    await user.click(within(await card(/Foreign bill discounting/)).getByRole("button", { name: "Archive" }));
    const confirm = await screen.findByRole("alertdialog").catch(() => screen.findByRole("dialog", { name: /Archive Foreign bill discounting/ }));
    await user.click(within(confirm).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(archive).toHaveBeenCalled());
    expect(archive.mock.calls[0][1]).toBe(1);
    expect(await screen.findByText("This facility can't be archived yet")).toBeTruthy();
    expect(within(screen.getByRole("dialog")).getByText(/Outstanding drawdowns/)).toBeTruthy();
  });

  it("ac5_states", async () => {
    const list = vi.spyOn(bankSubmissionsApi, "facilities");
    list.mockReturnValueOnce(new Promise(() => {}));
    const loading = renderScreen();
    expect(loading.container.querySelector(".skeleton")).toBeTruthy();
    loading.unmount();

    list.mockResolvedValueOnce({ items: [], next_cursor: null });
    const empty = renderScreen();
    expect(await screen.findByText("No bank facilities yet")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add facility" }).length).toBeGreaterThan(0);
    empty.unmount();

    list.mockRejectedValueOnce(problem(500, "boom"));
    renderScreen();
    expect(await screen.findByRole("button", { name: /Try again|Retry/ })).toBeTruthy();
  });
});
