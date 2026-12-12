import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ApiError, setApiMode } from "@/lib/api/core";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { resetPartiesMock, partiesApi } from "@/lib/api/parties";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import { commissionsMock } from "@/lib/api/commissions";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { PartyRecordScreen } from "../party-record";
import { PartyCommission } from "../party-commission";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/parties",
}));

const WAIT = { timeout: 4000 };
const AGENT = PARTY_IDS["gulf-reps"]!;

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetPartiesMock();
  resetSetupMocks();
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode(null);
});

async function renderTab() {
  const party = await partiesApi.get(AGENT);
  renderWithProviders(<PartyCommission party={party} readOnly={false} />);
  return party;
}

describe("Commission tab on the party record", () => {
  it("ac1_tab_only_for_agents", async () => {
    const view = renderWithProviders(<PartyRecordScreen id={AGENT} />);
    expect(await screen.findByRole("tab", { name: /Commission/ }, WAIT)).toBeInTheDocument();
    view.unmount();
    renderWithProviders(<PartyRecordScreen id={PARTY_IDS["al-noor"]!} />);
    await screen.findByRole("tab", { name: /Terms/ }, WAIT);
    expect(screen.queryByRole("tab", { name: /Commission/ })).toBeNull();
  });

  it("ac1_lists_the_agreements_with_scope_terms_and_status", async () => {
    await renderTab();
    const row = (await screen.findByText("GCC cover", undefined, WAIT)).closest("li")!;
    expect(row).toHaveTextContent("AE, SA, OM, KW");
    expect(row).toHaveTextContent("2.5% of FOB value");
    expect(row).toHaveTextContent("When the buyer pays");
    expect(row).toHaveTextContent("Active");
    const key = screen.getByText("Dubai key account").closest("li")!;
    expect(key).toHaveTextContent("Demo Noor Trading LLC");
    expect(key).toHaveTextContent("3% of invoice value");
    expect(key).toHaveTextContent("When the invoice is final");
    expect(screen.getByText("Per-order retainer").closest("li")).toHaveTextContent("Suspended");
  });

  it("ac2_basis_fields_and_errors", async () => {
    const user = userEvent.setup();
    await renderTab();
    await user.click(await screen.findByRole("button", { name: "Add agreement" }, WAIT));
    const drawer = await screen.findByRole("dialog");
    // A percentage basis shows the rate, a fixed basis the amount and currency.
    expect(within(drawer).getByLabelText(/^Rate/)).toBeInTheDocument();
    expect(within(drawer).queryByLabelText(/^Amount/)).toBeNull();
    await user.selectOptions(within(drawer).getByLabelText(/^Commission basis/), "fixed_per_order");
    expect(within(drawer).queryByLabelText(/^Rate/)).toBeNull();
    expect(within(drawer).getByLabelText(/^Amount/)).toBeInTheDocument();
    expect(within(drawer).getByText("Currency")).toBeInTheDocument();
    // Client checks first.
    await user.type(within(drawer).getByLabelText(/^Agreement name/), "Fixed pilot");
    await user.click(within(drawer).getByRole("button", { name: "Save agreement" }));
    expect(await within(drawer).findByText("Enter the amount")).toBeInTheDocument();
    // Switching back to a percentage sends the rate and no amount or currency.
    const create = vi.spyOn(commissionsMock, "create");
    await user.selectOptions(within(drawer).getByLabelText(/^Commission basis/), "fob_value");
    await user.type(within(drawer).getByLabelText(/^Rate/), "2");
    await user.click(within(drawer).getByRole("button", { name: "Save agreement" }));
    await waitFor(() => expect(create).toHaveBeenCalled(), WAIT);
    expect(create.mock.calls[0]![0]).toMatchObject({ agent_id: AGENT, name: "Fixed pilot", basis: "fob_value", rate_pct: "2", amount: null, currency: null });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), WAIT);
    expect(await screen.findByText("Fixed pilot")).toBeInTheDocument();
  });

  it("ac2_a_server_code_is_shown_on_its_field", async () => {
    const user = userEvent.setup();
    await renderTab();
    vi.spyOn(commissionsMock, "create").mockRejectedValueOnce(
      new ApiError({ title: "Unprocessable", status: 422, detail: "A percentage basis takes a rate and no amount or currency.", details: { code: "basis_fields_invalid" } }),
    );
    await user.click(await screen.findByRole("button", { name: "Add agreement" }, WAIT));
    const drawer = await screen.findByRole("dialog");
    await user.type(within(drawer).getByLabelText(/^Agreement name/), "Server says no");
    await user.type(within(drawer).getByLabelText(/^Rate/), "2");
    await user.click(within(drawer).getByRole("button", { name: "Save agreement" }));
    const rate = await within(drawer).findByLabelText(/^Rate/, undefined, WAIT);
    await waitFor(() => expect(rate).toHaveAttribute("aria-invalid", "true"), WAIT);
    expect(within(drawer).getByText(/takes a rate/)).toBeInTheDocument();
  });

  it("ac2_party_role_mismatch_is_shown_on_the_representative_field", async () => {
    const user = userEvent.setup();
    await renderTab();
    vi.spyOn(commissionsMock, "create").mockRejectedValueOnce(new ApiError({ title: "Unprocessable", status: 422, detail: "This party isn't a sales representative.", details: { code: "party_role_mismatch" } }));
    await user.click(await screen.findByRole("button", { name: "Add agreement" }, WAIT));
    const drawer = await screen.findByRole("dialog");
    await user.type(within(drawer).getByLabelText(/^Agreement name/), "Wrong role");
    await user.type(within(drawer).getByLabelText(/^Rate/), "2");
    await user.click(within(drawer).getByRole("button", { name: "Save agreement" }));
    expect(await within(drawer).findByText("This party isn't a sales representative.", undefined, WAIT)).toBeInTheDocument();
  });

  it("a refused write shows the no-access copy in the drawer", async () => {
    const user = userEvent.setup();
    await renderTab();
    vi.spyOn(commissionsMock, "create").mockRejectedValueOnce(new ApiError({ title: "Forbidden", status: 403, detail: "No", details: { code: "costs_hidden" } }));
    await user.click(await screen.findByRole("button", { name: "Add agreement" }, WAIT));
    const drawer = await screen.findByRole("dialog");
    await user.type(within(drawer).getByLabelText(/^Agreement name/), "No access");
    await user.type(within(drawer).getByLabelText(/^Rate/), "2");
    await user.click(within(drawer).getByRole("button", { name: "Save agreement" }));
    expect(await within(drawer).findByText(/don't have access to change commission terms/, undefined, WAIT)).toBeInTheDocument();
  });

  it("ac2_archive_in_use_shows_the_orders_that_still_use_it", async () => {
    const user = userEvent.setup();
    vi.spyOn(commissionsMock, "archive").mockRejectedValueOnce(
      new ApiError({ title: "Conflict", status: 409, detail: "In use", details: { code: "agreement_in_use", sales_orders: ["SO-26-0042"] } }),
    );
    await renderTab();
    await user.click(await screen.findByRole("button", { name: "Archive GCC cover" }, WAIT));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Archive agreement" }));
    expect(await within(dialog).findByText("Open orders still use this agreement")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("SO-26-0042");
  });

  it("ac4_hidden_for_role", async () => {
    setCurrentDemo("demo_viewer");
    await renderTab();
    const row = (await screen.findByText("GCC cover", undefined, WAIT)).closest("li")!;
    expect(within(row).getByText("Hidden for your role")).toBeInTheDocument();
    expect(row).not.toHaveTextContent("2.5%");
    expect(screen.queryByRole("button", { name: "Add agreement" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit GCC cover/ })).toBeNull();
    expect(screen.getByText(/hidden for your role, so you can't add or change agreements/)).toBeInTheDocument();
  });

  it("ac4_no_access_state_on_403", async () => {
    vi.spyOn(commissionsMock, "list").mockRejectedValueOnce(new ApiError({ title: "Forbidden", status: 403, detail: "No", details: { code: "permission_denied" } }));
    await renderTab();
    expect(await screen.findByText(/don't have access/i, undefined, WAIT)).toBeInTheDocument();
  });
});
