import { renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSalesMock, salesDb } from "@/lib/api/sales";
import { salesOrderKeys, salesOrdersApi, proformaForm } from "@/lib/api/sales-orders";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { ToastProvider } from "@/components/ui/toast";
import { serverQuery } from "../list-query";
import { aiState } from "../enquiries/enquiries-screen";
import { proformaPaper } from "../orders/proforma-paper";
import { ReasonDialog } from "../reason-dialog";
import { useStageMoves } from "../stage-moves";
import { formatMoneyParts } from "@/lib/format";
import { PurchaseOrdersDialog } from "../orders/order-dialogs";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { CreditPanel } from "../credit-panel";
import { NewQuotationDialog } from "../quotations/new-quotation-dialog";
import { SalesOrderScreen } from "../orders/order-screen";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push }),
  usePathname: () => "/sales",
}));

beforeEach(() => {
  resetSalesMock();
  setCurrentDemo("demo_owner");
  push.mockReset();
});
afterEach(() => setCurrentDemo(null));

const t = ((k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k)) as never;

describe("list query (the server filters status, buyer and search only)", () => {
  it("sends status, a single buyer and the search; everything else stays on the client", () => {
    expect(
      serverQuery({
        q: "  savanna ",
        clauses: [
          { field: "status", op: "in", values: ["new", "quoted"] },
          { field: "buyer", op: "in", values: ["c1"] },
          { field: "received", op: "on", values: ["2026-12-02"] },
        ],
      }),
    ).toEqual({ q: "savanna", status: ["new", "quoted"], customer_id: "c1" });
    expect(serverQuery({ q: "", clauses: [{ field: "buyer", op: "in", values: ["a", "b"] }] })).toEqual({});
  });
});

describe("ENQ-01 AI state of a row", () => {
  it("reads 'needs review' for gaps, inferred or under-85% fields, 'read' otherwise", () => {
    expect(aiState({ analysis: {} } as never)).toBe("none");
    expect(aiState({ analysis: { quantity: { status: "stated", confidence: "0.97" } } } as never)).toBe("read");
    expect(aiState({ analysis: { currency: { status: "inferred", confidence: "0.95" } } } as never)).toBe("review");
    expect(aiState({ analysis: { incoterm: { status: "stated", confidence: "0.80" } } } as never)).toBe("review");
  });
});

describe("PI paper", () => {
  it("prints the advance from the percentage, rounded once in the order currency", async () => {
    const so = await salesOrdersApi.get("so000000-0000-4000-8000-000000000005");
    const form = { ...proformaForm(so), advance_mode: "pct" as const, advance_pct: "50" };
    const paper = proformaPaper(so, form, { t, tx: (k) => k, company: { name: "Meridian Exports", country: "IN" } });
    const advance = paper.totals.find((x) => x.label.startsWith("proforma.advancePct"));
    expect(so.total_amount).toBe("43590.00");
    expect(advance?.amount).toBe("21795.00");
    expect(paper.draft).toBe(true);
    expect(paper.lines).toHaveLength(so.lines.length);
  });
});

describe("ENQ-04 reason dialog", () => {
  it("keeps the confirm button disabled until a reason is picked or typed, then sends it", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<ReasonDialog open onClose={() => undefined} request={{ title: "Mark RFQ-1 lost", reasons: ["Price too high"], confirmLabel: "Mark lost", tone: "danger" }} onConfirm={onConfirm} />);
    const confirm = screen.getByRole("button", { name: "Mark lost" });
    expect(confirm).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Price too high" }));
    await userEvent.type(screen.getByRole("textbox"), "Competitor at 2.40");
    await userEvent.click(confirm);
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("Price too high — Competitor at 2.40"));
  });
});

describe("board drops (SAL-01, ENQ-01, QUO-01, SO-01)", () => {
  function wrapper({ children }: { children: ReactNode }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );
  }

  it("refuses moves across kinds and against the status table, in words", async () => {
    const { result } = renderHook(() => useStageMoves(), { wrapper });
    await waitFor(() => expect(result.current.canMove).toBe(true));
    const r = { kind: "quotation" as const, id: "q", ref: "QT-1", version: 1 };
    expect(result.current.check(r, "quotation:draft", "sales_order:draft")).toMatch(/^Cards stay in their own lane/);
    expect(result.current.check(r, "quotation:draft", "quotation:accepted")).toMatch(/can't move from Draft to Accepted/);
    expect(result.current.check(r, "quotation:sent", "quotation:accepted")).toMatch(/Convert the quotation/);
    expect(result.current.check(r, "quotation:sent", "quotation:expired")).toBeNull();
  });

  it("a draft quotation dropped on Sent opens the send flow instead of sending", async () => {
    const { result } = renderHook(() => useStageMoves(), { wrapper });
    await waitFor(() => expect(result.current.canMove).toBe(true));
    await result.current.onMove({ kind: "quotation", id: "q0000000-0000-4000-8000-000000000005", ref: "QT-26-0125", version: 1 }, "draft", "sent");
    expect(push).toHaveBeenCalledWith("/sales/quotations/q0000000-0000-4000-8000-000000000005?send=1");
    expect(salesDb().quotations.get("q0000000-0000-4000-8000-000000000005").status).toBe("draft");
  });

  it("a viewer can't move cards", async () => {
    setCurrentDemo("demo_viewer");
    const { result } = renderHook(() => useStageMoves(), { wrapper });
    await waitFor(() => expect(result.current.check({ kind: "requirement", id: "r", ref: "RFQ", version: 1 }, "new", "analysing")).toBe("Your role can view sales records but not change them."));
  });
});

describe("SO-08 credit panel", () => {
  it("shows limit, exposure and the order, and says when it goes over", async () => {
    renderWithProviders(<CreditPanel partyId="c0000000-0000-4000-8000-000000000004" order={{ id: "", total_amount: "500000.00", currency: "USD" }} />);
    expect(await screen.findByText("Credit check")).toBeInTheDocument();
    expect(screen.getByText("Over the buyer's credit limit")).toBeInTheDocument();
  });

  it("after a credit hold it says why and shows the buyer's live exposure numbers", async () => {
    renderWithProviders(<CreditPanel held partyId="c0000000-0000-4000-8000-000000000004" order={{ id: "", total_amount: "500000.00", currency: "USD" }} />);
    expect(await screen.findByText("Held for credit approval")).toBeInTheDocument();
    const x = await salesOrdersApi.creditExposure("c0000000-0000-4000-8000-000000000004");
    expect(screen.getByTestId("credit-panel").textContent).toContain(formatMoneyParts({ amount: x.total, currency: x.base_currency }).amount);
  });

  it("shows the converted 2500 USD hold at 84 INR with 0.01 excess", async () => {
    const excess = "0.01";
    const credit_hold = { status: "pending", reason: "over_limit", amounts_visible: true, currency: "INR", order_amount: "210000", exposure_amount: "210000", limit_amount: "209999.99", over_by: excess };
    renderWithProviders(<CreditPanel partyId="c0000000-0000-4000-8000-000000000004" order={{ id: "held", total_amount: "2500", currency: "USD", credit_hold }} />);
    const snapshot = await screen.findByTestId("credit-hold-amounts");
    const amount = (value: string) => formatMoneyParts({ amount: value, currency: "INR" }).amount;
    expect(snapshot.textContent).toContain(amount("210000"));
    expect(snapshot.textContent).toContain(amount(credit_hold.limit_amount));
    expect(snapshot.querySelector("dd:last-of-type")?.textContent).toContain(amount(excess));
    expect(snapshot.textContent).not.toContain(amount("420000"));
  });

  it.each([[false, "pending"], [true, "approved"], [true, "rejected"]] as const)("never shows hidden or inactive hold values (%s, %s)", async (amounts_visible, status) => {
    const credit_hold = { status, amounts_visible, reason: "over_limit", currency: "INR", exposure_amount: "87654321" };
    renderWithProviders(<CreditPanel partyId="c0000000-0000-4000-8000-000000000004" order={{ id: "held", total_amount: "2500", currency: "USD", credit_hold }} />);
    await screen.findByTestId("credit-panel");
    expect(screen.queryByTestId("credit-hold-amounts")).toBeNull();
    expect(document.body.textContent).not.toContain(formatMoneyParts({ amount: "87654321", currency: "INR" }).amount);
  });

  it("shows a missing-rate hold without claiming the credit limit was exceeded", async () => {
    const order = { id: "", total_amount: "29800", currency: "USD", credit_hold: { status: "pending", reason: "fx_rate_missing" } };
    renderWithProviders(<CreditPanel held partyId="c0000000-0000-4000-8000-000000000004" order={order} />);
    expect(await screen.findByText("Held for credit approval")).toBeInTheDocument();
    expect(screen.queryByText(/This order is over/)).toBeNull();
    expect(screen.getByText(/missing exchange rate/)).toBeInTheDocument();
  });

  it("AC3 confirming an order over the buyer's limit answers with a pending hold: the dialog stays open and shows the live exposure", async () => {
    const buyer = "c0000000-0000-4000-8000-000000000004";
    const order = salesDb().salesOrders.list({ filter: (o) => o.status === "pi_issued" || o.status === "draft" })[0];
    salesDb().salesOrders.update(order.id, { customer_id: buyer, currency: "USD", total_amount: "5000000.00" });
    const { client } = renderWithProviders(<SalesOrderScreen id={order.id} />);
    const states: string[] = [];
    const stop = client.getQueryCache().subscribe(() => {
      const cached = client.getQueryData<{ status: string }>(salesOrderKeys.detail(order.id));
      if (cached) states.push(cached.status);
    });
    await userEvent.click(await screen.findByRole("button", { name: /^Confirm order$/ }, { timeout: 4000 }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Confirm order$/ }));
    expect(await within(dialog).findByText("Held for credit approval", undefined, { timeout: 4000 })).toBeInTheDocument();
    stop();
    expect(states).not.toContain("confirmed");
    expect(salesDb().salesOrders.get(order.id).credit_hold?.status).toBe("pending");
    expect(salesDb().salesOrders.get(order.id).status).not.toBe("confirmed");
    const x = await salesOrdersApi.creditExposure(buyer);
    expect(within(dialog).getByTestId("credit-panel").textContent).toContain(formatMoneyParts({ amount: x.total, currency: x.base_currency }).amount);
  });
});

it("opens a party quotation without saving and creates exactly one draft on submit", async () => {
  const buyer = { id: "c0000000-0000-4000-8000-000000000004", legal_name: "Synthetic buyer", display_name: null, default_currency: "USD" };
  const before = salesDb().quotations.list({}).length;
  renderWithProviders(<NewQuotationDialog open initialBuyer={buyer} onClose={vi.fn()} />);
  const create = await screen.findByRole("button", { name: "Create quotation" });
  expect(salesDb().quotations.list({}).length).toBe(before);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/^Description/), "Synthetic goods");
  await user.type(screen.getByLabelText(/^Quantity/), "2");
  await user.type(screen.getByLabelText(/^Unit/), "kg");
  await user.click(create);
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  expect(salesDb().quotations.list({}).length).toBe(before + 1);
  const id = push.mock.calls[0][0].split("/").pop();
  expect(salesDb().quotations.get(id)).toMatchObject({ customer_id: buyer.id, currency: "USD" });
});

it("shows cancelled demand as a warning and prevents a purchase when all lines are cancelled", async () => {
  const so = await salesOrdersApi.get(sid("so", 8));
  const lines = so.lines.map((l) => ({ ...l, quantity: "8.25", cancelled_qty: "8.25" }));
  renderWithProviders(<PurchaseOrdersDialog open onClose={() => {}} so={{ ...so, lines }} />);
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getAllByText(/^Cancelled 8.25/)).toHaveLength(lines.length);
  expect(dialog.queryByText(/8.25 .* ×/)).toBeNull();
  expect(dialog.getByRole("button", { name: "Create purchase orders" })).toBeDisabled();
});
