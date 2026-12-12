import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setApiMode } from "@/lib/api/core/config";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb, salesOrderDetail } from "@/lib/api/sales/mock/db";
import { salesOrdersMock } from "@/lib/api/sales-orders";
import { AmendDialog } from "../amend-dialog";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/sales" }));

const order = () => salesOrderDetail(salesDb().salesOrders.get(sid("so", 2)));
const TAX_COL = 6; // product, description, quantity, unit, unit price, discount, tax rate

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
  setCurrentDemo("demo_owner");
  vi.restoreAllMocks();
});

describe("amend dialog: tax rate", () => {
  it("ac4_amend_keeps_and_changes_rates", async () => {
    const so = order();
    const spy = vi.spyOn(salesOrdersMock, "amend");
    const onClose = vi.fn();
    renderWithProviders(<AmendDialog open onClose={onClose} so={so} fulfilment={undefined} />);

    // Each row shows its rate in a "Tax rate %" column; nothing has changed yet.
    expect(await screen.findByText("Tax rate %")).toBeTruthy();
    const grid = screen.getByRole("grid");
    const rows = screen.getAllByRole("row").slice(1);
    const cellOf = (r: number) => rows[r].querySelectorAll("[role=gridcell]")[TAX_COL] as HTMLElement;
    expect(cellOf(0).textContent).toContain("18");
    expect(screen.getByText("Nothing changed yet")).toBeTruthy();

    // Change only the first row's rate.
    grid.focus();
    for (let i = 0; i < TAX_COL; i++) fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.keyDown(grid, { key: "1" });
    const input = screen.getByRole("textbox", { name: /Tax rate %/ });
    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(screen.queryByText("Nothing changed yet")).toBeNull());

    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: "Buyer asked for a 12% line" } });
    fireEvent.click(screen.getByRole("button", { name: /^Amend/ }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    const lines = spy.mock.calls[0][1].changes.lines!;
    expect(lines).toHaveLength(so.lines.length);
    expect(lines[0].tax_rate_pct).toBe("12");
    lines.slice(1).forEach((l, i) => expect(l.tax_rate_pct).toBe(so.lines[i + 1].tax_rate_pct?.replace(/\.?0+$/, "") ?? null));
  });
});

describe("amend dialog: invalid rate", () => {
  it("a rate of 150 is refused: the API is not called and the message shows", async () => {
    const so = order();
    const spy = vi.spyOn(salesOrdersMock, "amend");
    renderWithProviders(<AmendDialog open onClose={vi.fn()} so={so} fulfilment={undefined} />);
    const grid = await screen.findByRole("grid");
    grid.focus();
    for (let i = 0; i < TAX_COL; i++) fireEvent.keyDown(grid, { key: "ArrowRight" });
    fireEvent.keyDown(grid, { key: "1" });
    const input = screen.getByRole("textbox", { name: /Tax rate %/ });
    fireEvent.change(input, { target: { value: "150" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: "Bad rate" } });
    fireEvent.click(screen.getByRole("button", { name: /^Amend/ }));
    expect(await screen.findAllByText("Enter a rate from 0 to 100 with up to 4 decimals")).not.toHaveLength(0);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("order lines table: tax rate", () => {
  it("shows the rate per line and Not stated for none", async () => {
    const draft = salesDb().salesOrders.list({ filter: (o) => o.status === "draft" })[0];
    const base = [...draft.lines, { ...draft.lines[0], id: "extra-line", line_no: draft.lines.length + 1 }];
    const lines = base.map((l, i) => ({ ...l, tax_rate_pct: i === 0 ? "18.0000" : i === 1 ? "0.0000" : null }));
    salesDb().salesOrders.update(draft.id, { lines } as never);
    const { SalesOrderScreen } = await import("../order-screen");
    renderWithProviders(<SalesOrderScreen id={draft.id} />);
    expect(await screen.findByText("Tax rate", undefined, { timeout: 4000 })).toBeTruthy();
    expect(screen.getAllByText("18%").length).toBeGreaterThan(0);
    expect(lines.length).toBeGreaterThan(2);
    expect(screen.getAllByText("0%").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Not stated").length).toBeGreaterThan(0);
  });
});
