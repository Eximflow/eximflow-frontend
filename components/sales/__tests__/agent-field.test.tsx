import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { resetPartiesMock } from "@/lib/api/parties";
import { resetSalesMock, salesDb } from "@/lib/api/sales";
import { CUSTOMERS } from "@/lib/api/sales/fixtures/directory";
import { useSalesOrder } from "@/lib/api/sales-orders";
import { commissionsMock } from "@/lib/api/commissions";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { AgentField } from "../orders/agent-field";

const WAIT = { timeout: 4000 };

function Harness({ id }: { id: string }) {
  const order = useSalesOrder(id);
  return order.data ? <AgentField so={order.data} /> : null;
}

const orderOf = (customer: number) => salesDb().salesOrders.list({ filter: (o) => o.customer_id === CUSTOMERS[customer]!.id && o.status === "confirmed" })[0]!;

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetSetupMocks();
  resetPartiesMock();
  resetSalesMock();
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

async function chooseRepresentative(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("combobox", undefined, WAIT));
  await user.click(await screen.findByRole("option", { name: /Gulf Trade Representatives Synthetic/ }, WAIT));
}

describe("sales representative on the order header", () => {
  it("ac3_auto_ambiguous_warning", async () => {
    const user = userEvent.setup();
    // No agreement matches a US buyer: the order says so and no commission is calculated.
    const us = orderOf(5);
    const view = renderWithProviders(<Harness id={us.id} />);
    await chooseRepresentative(user);
    expect(await screen.findByText("No active agreement matches this order; commission won't be calculated.", undefined, WAIT)).toBeInTheDocument();
    expect(salesDb().salesOrders.get(us.id)).toMatchObject({ agent_name: "Gulf Trade Representatives Synthetic", commission_agreement_id: null });
    view.unmount();

    // Two agreements cover the Dubai buyer: a chooser lists them, the pick is sent as the explicit agreement.
    const ae = orderOf(1);
    renderWithProviders(<Harness id={ae.id} />);
    await chooseRepresentative(user);
    const dialog = await screen.findByRole("dialog", undefined, WAIT);
    // The chooser names the representative just picked, not the one the order still carries.
    expect(dialog).toHaveTextContent("Gulf Trade Representatives Synthetic has more than one agreement");
    expect(within(dialog).getByRole("radio", { name: /GCC cover/ })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: /Dubai key account/ }));
    await user.click(within(dialog).getByRole("button", { name: "Use this agreement" }));
    expect(await screen.findByText("Agreement: Dubai key account", undefined, WAIT)).toBeInTheDocument();
    expect(salesDb().salesOrders.get(ae.id).commission_agreement_id).toBeTruthy();
    expect(screen.queryByText(/No active agreement matches/)).toBeNull();
  });

  it("ac3_a_single_matching_agreement_is_picked_without_asking", async () => {
    const user = userEvent.setup();
    const us = orderOf(5);
    // Re-activate the suspended US agreement: it is then the only one that covers the US buyer.
    const retainer = (await commissionsMock.list()).items.find((a) => a.name === "Per-order retainer")!;
    await commissionsMock.update(retainer.id, { status: "active" }, `W/"${retainer.version}"`);
    renderWithProviders(<Harness id={us.id} />);
    await chooseRepresentative(user);
    expect(await screen.findByText("Agreement: Per-order retainer", undefined, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ac3_a_stale_version_shows_the_conflict_state", async () => {
    const user = userEvent.setup();
    const us = orderOf(5);
    vi.spyOn(commissionsMock, "setOrderAgent").mockRejectedValueOnce(new ApiError({ title: "Precondition failed", status: 412, detail: "Changed", details: { current_version: 9 } }));
    renderWithProviders(<Harness id={us.id} />);
    await chooseRepresentative(user);
    expect(await screen.findByText(/Someone changed this order while you were editing/, undefined, WAIT)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reload order" }));
    await waitFor(() => expect(screen.queryByText(/Someone changed this order/)).toBeNull());
  });

  it("a role that can't write sees the name only", async () => {
    setCurrentDemo("demo_viewer");
    const us = orderOf(5);
    salesDb().salesOrders.update(us.id, { agent_id: "x", agent_name: "Gulf Trade Representatives Synthetic" } as never);
    renderWithProviders(<Harness id={us.id} />);
    expect(await screen.findByText("Gulf Trade Representatives Synthetic", undefined, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
