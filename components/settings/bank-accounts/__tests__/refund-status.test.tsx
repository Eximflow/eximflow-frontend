import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { bankAccountsMock } from "@/lib/api/bank-accounts";
import { setMockRefundRules } from "@/lib/api/bank-accounts/mock";
import { setApiMode } from "@/lib/api/core";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { problem, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { BankAccountsScreen } from "../bank-accounts-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/bank-accounts", useSearchParams: () => new URLSearchParams() }));

function renderScreen() {
  const client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<BankAccountsScreen />, { wrapper: Wrapper });
}

const RULE_LABEL = "Bank account registered on ICEGATE for export incentives (IGST refund)";
const card = async (name: string) => (await screen.findByRole("heading", { name })).closest("article") as HTMLElement;

beforeEach(() => {
  resetSetupMocks();
  setMockActor(null);
  setMockRefundRules(null);
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

async function openDialog(name = "HDFC current (INR)") {
  const c = await card(name);
  await userEvent.click(await within(c).findByRole("button", { name: `Set refund status for ${name}` }));
  return screen.findByRole("dialog", { name: /Refund status of/ });
}

describe("SET-04 refund status (#366)", () => {
  it("ac1_finance_write_sets_validated_with_if_match", async () => {
    const spy = vi.spyOn(bankAccountsMock, "setRefundStatus");
    renderScreen();
    const c = await card("HDFC current (INR)");
    expect(await within(c).findByText(`Not set up for ${RULE_LABEL}`)).toBeInTheDocument();
    const dlg = await openDialog();
    await userEvent.click(within(dlg).getByRole("tab", { name: "Validated" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Save status" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Refund status of/ })).toBeNull());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toMatchObject({ status: "validated" });
    expect(spy.mock.calls[0][2]).toMatch(/^W\/"\d+"$/);
    expect(await within(await card("HDFC current (INR)")).findByText("Validated")).toBeInTheDocument();
    expect(await screen.findByText("Refund status of HDFC current (INR) saved")).toBeInTheDocument();
  });

  it("N1 an untouched save of an unchecked account sends no date and changes nothing", async () => {
    const spy = vi.spyOn(bankAccountsMock, "setRefundStatus");
    const a = (await bankAccountsMock.list()).items.find((x) => x.currency === "INR")!;
    await bankAccountsMock.setRefundStatus(a.id, { status: "registered", checked_on: null, note: null }, `W/"${a.version}"`);
    spy.mockClear();
    renderScreen();
    const dlg = await openDialog();
    await userEvent.click(within(dlg).getByRole("button", { name: "Save status" }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][1]).toEqual({ status: "registered", checked_on: null, note: null });
    expect((await bankAccountsMock.list()).items.find((x) => x.id === a.id)!.version).toBe(a.version + 1);
  });

  it("the dialog shows the rule, its sources as links and the expert note", async () => {
    renderScreen();
    const dlg = await openDialog();
    expect(within(dlg).getByText("ICEGATE: IEC-wise PFMS invalidated accounts report", { exact: false })).toBeInTheDocument();
    expect(within(dlg).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["https://example.org/refund-accounts/registration-guide", "https://example.org/refund-accounts/notice-45"]);
    expect(within(dlg).getByText("Not yet confirmed by an expert")).toBeInTheDocument();
  });

  it("ac5_422s_land_on_their_fields_and_412_gets_its_sentence", async () => {
    renderScreen();
    const spy = vi.spyOn(bankAccountsMock, "setRefundStatus");
    const dlg = await openDialog();
    await userEvent.click(within(dlg).getByRole("tab", { name: "Validated" }));
    spy.mockRejectedValueOnce(problem(422, "The date you checked can't be after today (2026-12-12).", { code: "refund_account_checked_on", details: { field: "checked_on" } }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Save status" }));
    expect(await within(dlg).findByText("The date you checked can't be after today (2026-12-12).")).toBeInTheDocument();
    spy.mockRejectedValueOnce(problem(422, "Only a INR account can be the X. Set this USD account to 'not registered' or choose another account.", { code: "refund_account_currency", details: { field: "status" } }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Save status" }));
    expect(await within(dlg).findByText(/Only a INR account can be the X/)).toBeInTheDocument();
    spy.mockRejectedValueOnce(problem(412, "Someone changed this record after you loaded it.", { code: "version_mismatch" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Save status" }));
    expect(await within(dlg).findByText("This account changed. Reload and try again.")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: /Refund status of/ })).toBeInTheDocument();
  });

  it("the date can't be set in the future", async () => {
    const spy = vi.spyOn(bankAccountsMock, "setRefundStatus");
    renderScreen();
    const dlg = await openDialog();
    await userEvent.click(within(dlg).getByRole("tab", { name: "Validated" }));
    const date = within(dlg).getByRole("textbox", { name: /Checked on/ });
    await userEvent.clear(date);
    await userEvent.type(date, "2999-01-01");
    fireEvent.blur(date);
    await userEvent.click(within(dlg).getByRole("button", { name: "Save status" }));
    await waitFor(() => expect(date).toHaveAttribute("aria-invalid", "true"));
    expect(date).toHaveFocus(); // N2
    expect(spy).not.toHaveBeenCalled();
  });

  it("ac6_other_currency_and_other_pack_show_nothing", async () => {
    renderScreen();
    const usd = await card("HDFC EEFC (USD)");
    await within(await card("HDFC current (INR)")).findByTestId("refund-status");
    expect(within(usd).queryByTestId("refund-status")).toBeNull();
    expect(within(usd).queryByRole("button", { name: /refund status/i })).toBeNull();
  });

  it("ac6_a_pack_without_the_rule_hides_everything", async () => {
    setMockRefundRules([]);
    renderScreen();
    await card("HDFC current (INR)");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("refund-status")).toBeNull();
    expect(screen.queryByRole("button", { name: /refund status/i })).toBeNull();
  });

  it("ac7_read_only_role_sees_the_chip_without_the_action", async () => {
    setCurrentDemo("demo_viewer");
    renderScreen();
    const c = await card("HDFC current (INR)");
    expect(await within(c).findByTestId("refund-status")).toBeInTheDocument();
    expect(within(c).queryByRole("button", { name: /refund status/i })).toBeNull();
  });

  it("an edit that voids a checked status says so and shows registered again", async () => {
    const a = (await bankAccountsMock.list()).items.find((x) => x.currency === "INR")!;
    await bankAccountsMock.setRefundStatus(a.id, { status: "validated", checked_on: null }, `W/"${a.version}"`);
    renderScreen();
    const c = await card("HDFC current (INR)");
    expect(await within(c).findByText("Validated")).toBeInTheDocument();
    await userEvent.click(within(c).getByRole("button", { name: "Actions for HDFC current (INR)" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const drawer = await screen.findByRole("dialog", { name: /Edit HDFC current/ });
    const bank = within(drawer).getByRole("textbox", { name: "Bank" });
    await userEvent.clear(bank);
    await userEvent.type(bank, "HDFC Bank Limited");
    await userEvent.click(within(drawer).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("The details of HDFC current (INR) changed. Check its refund status again.")).toBeInTheDocument();
    expect(await within(await card("HDFC current (INR)")).findByText("Registered, not checked")).toBeInTheDocument();
  });
});
