import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { formatMoneyParts } from "@/lib/format";
import { CreditPanel } from "../credit-panel";

const op = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/core/config", async (load) => ({ ...(await load<typeof import("@/lib/api/core/config")>()), getApiMode: () => "http" }));
vi.mock("@/lib/api/core/ops", async (load) => ({ ...(await load<typeof import("@/lib/api/core/ops")>()), callOp: op }));
afterEach(() => { cleanup(); op.mockReset(); });

const order = { id: "draft-id", status: "draft", total_amount: "2500", currency: "USD" };
const current = {
  party_id: "buyer", base_currency: "INR", total: "0", status: "within_limit",
  limits: [{ id: "cap", currency: "INR", amount: "210000", base_amount: "210000" }],
};
const projected = { ...current, order_id: order.id, order_amount: "210000", total: "210000" };
const shown = (amount: string) => formatMoneyParts({ amount, currency: "INR" }).amount;
const value = (name: string) => screen.getByText(name).parentElement?.querySelector("dd")?.textContent;

it.each(["draft", "pi_issued"])("uses the converted %s total exactly once at the limit", async (status) => {
  op.mockResolvedValueOnce(current).mockResolvedValueOnce(projected);
  renderWithProviders(<CreditPanel partyId="buyer" order={{ ...order, status }} />);
  await waitFor(() => expect(value("After this order")).toContain(shown("210000")));
  expect(value("Open exposure")).toContain(shown("0"));
  expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "100");
  expect(screen.queryByText(/isn't added/)).toBeNull();
  expect(screen.queryByText("Over the buyer's credit limit")).toBeNull();
  expect(op).toHaveBeenCalledWith("get_exposure", { path: { party_id: "buyer" }, query: { order_id: order.id } });
});

it("keeps open exposure separate when the projected total exceeds the limit by a cent", async () => {
  op.mockResolvedValueOnce({ ...current, total: "0.01" }).mockResolvedValueOnce({ ...projected, total: "210000.01", status: "over_limit" });
  renderWithProviders(<CreditPanel partyId="buyer" order={order} />);
  await screen.findByText("Over the buyer's credit limit");
  expect(value("After this order")).toContain(shown("210000.01"));
  expect(value("Open exposure")).toContain(shown("0.01"));
});

it.each([{ order_id: null }, { order_id: "other" }, { party_id: "other" }, { order_amount: null }, { status: "unknown" }])("hides an unavailable or unrelated projection %j", async (patch) => {
  op.mockResolvedValueOnce(current).mockResolvedValueOnce({ ...projected, ...patch });
  renderWithProviders(<CreditPanel partyId="buyer" order={order} />);
  await screen.findByText(/isn't added/);
  expect(screen.queryByRole("meter")).toBeNull();
  expect(value("After this order")).not.toContain(shown("0"));
  expect(op).toHaveBeenCalledTimes(2);
});

it("never requests a projection for a redacted pending hold", async () => {
  op.mockResolvedValue(current);
  const credit_hold = { status: "pending", reason: "over_limit", amounts_visible: false };
  renderWithProviders(<CreditPanel partyId="buyer" order={{ ...order, credit_hold }} />);
  await screen.findByText("Held for credit approval");
  expect(op).toHaveBeenCalledTimes(1);
});
