import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { salesOrderKeys } from "@/lib/api/sales-orders/hooks";
import type { SalesOrder } from "@/lib/api/sales";
import { CreditDecision } from "../orders/credit-decision";

const fake = vi.hoisted(() => ({ role: "owner", op: vi.fn() }));
vi.mock("@/lib/api/core/config", async (load) => ({ ...(await load<typeof import("@/lib/api/core/config")>()), getApiMode: () => "http" }));
vi.mock("@/lib/api/me/use-me", async (load) => ({ ...(await load<typeof import("@/lib/api/me/use-me")>()), useMe: () => ({ data: { role: fake.role } }) }));
vi.mock("@/lib/api/core/ops", async (load) => ({ ...(await load<typeof import("@/lib/api/core/ops")>()), callOp: fake.op }));
const order = { id: "held", ref: "SO-QA", version: 4, status: "draft", credit_hold: { status: "pending", reason: "over_limit" } } as SalesOrder;
afterEach(() => { cleanup(); fake.op.mockReset(); fake.role = "owner"; });

it.each(["approve", "reject"] as const)("waits for explicit %s and sends only one versioned decision", async (decision) => {
  const user = userEvent.setup();
  const result = { ...order, version: 5, status: decision === "approve" ? "confirmed" : "draft" };
  fake.op.mockResolvedValue(result);
  const { client } = renderWithProviders(<CreditDecision order={order} />);
  client.setQueryDefaults(salesOrderKeys.detail(order.id), { gcTime: Infinity });
  const name = decision === "approve" ? "Approve credit and confirm order" : "Reject credit request";
  await user.click(screen.getByRole("button", { name }));
  const dialog = await screen.findByRole("dialog");
  expect(fake.op).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name }));
  await waitFor(() => expect(client.getQueryData(salesOrderKeys.detail(order.id))).toEqual(result));
  expect(fake.op).toHaveBeenCalledTimes(1);
  expect(fake.op).toHaveBeenCalledWith("decide_credit", { path: { sales_order_id: "held" }, body: { decision }, ifMatch: 'W/"4"' });
});

it("hides decisions from viewers and after confirmation", () => {
  fake.role = "viewer";
  const { rerender } = renderWithProviders(<CreditDecision order={order} />);
  expect(screen.queryByRole("button")).toBeNull();
  fake.role = "owner";
  rerender(<CreditDecision order={{ ...order, status: "confirmed" }} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(fake.op).not.toHaveBeenCalled();
});
