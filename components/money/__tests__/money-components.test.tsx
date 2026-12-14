import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { invoicesApi, type InvoiceDetail } from "@/lib/api/invoices";
import { moneyDirectory } from "@/lib/api/payments";
import { db, resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { toPaymentBody } from "../receipts/record-receipt";
import { NoteDialog } from "../invoices/note-dialog";
import type { TableColumn } from "@/components/patterns";
import { StatusPill, TableMoney, fitColumns, inValues, moneyLabel, toTone } from "../shared";

vi.mock("next/navigation", () => ({
  usePathname: () => "/payments",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

let qc: QueryClient;
function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("money shared helpers", () => {
  it("reads `in` clauses from filters and quick chips, deduplicated", () => {
    const clauses = [
      { field: "status", op: "in", values: ["open"] },
      { field: "status", op: "in", values: ["open", "partially_paid"] },
      { field: "due_date", op: "next_days", values: ["7"] },
    ];
    expect(inValues(clauses, "status")).toEqual(["open", "partially_paid"]);
    expect(inValues(clauses, "bucket")).toBeUndefined();
  });

  it("labels amounts exactly with the ISO code, never rounding", () => {
    expect(moneyLabel("1250.5", "USD")).toMatch(/1,250\.50\s?USD/);
    expect(moneyLabel("4860000", "JPY")).toMatch(/48,60,000|4,860,000/);
    expect(moneyLabel(null, "USD")).toBe("");
  });

  it("maps the backend's muted tone to neutral", () => {
    expect(toTone("muted")).toBe("neutral");
    expect(toTone("block")).toBe("block");
  });

  it("shows Hidden for your role instead of an amount, a dash for none", () => {
    const { rerender } = render(<TableMoney amount="100.00" currency="USD" visible={false} />);
    expect(screen.getByText(/Hidden for your role/)).toBeTruthy();
    rerender(<TableMoney amount={null} currency="USD" />);
    expect(screen.getByText("—")).toBeTruthy();
  });

  it("status text carries the label", () => {
    render(<StatusPill tone="ok">Paid</StatusPill>);
    expect(screen.getByText("Paid")).toBeTruthy();
  });
});

describe("directory (mock)", () => {
  it("serves customers, orders, shipments and bank accounts that line up with the money mock", async () => {
    const [customers, orders, shipments, accounts] = await Promise.all([moneyDirectory.customers(), moneyDirectory.salesOrders(), moneyDirectory.shipments(), moneyDirectory.bankAccounts()]);
    expect(customers.map((c) => c.country)).toEqual(expect.arrayContaining(["DE", "AE", "BR", "KE", "VN", "US", "GB", "JP"]));
    const invoice = db().invoices[0];
    expect(customers.some((c) => c.id === invoice.customer_id)).toBe(true);
    expect(orders.some((o) => o.id === invoice.sales_order_id)).toBe(true);
    expect(shipments.every((s) => s.customer_name)).toBe(true);
    expect(new Set(accounts.map((a) => a.currency))).toEqual(new Set(["USD", "EUR", "GBP", "INR"]));
  });
});

describe("INV-03 credit note dialog", () => {
  async function invoice(ref: string): Promise<InvoiceDetail> {
    const id = db().invoices.find((i) => i.ref === ref)!.id;
    return invoicesApi.get(id);
  }

  it("previews the balance and refuses a credit larger than what is owed, in the backend's words", async () => {
    const inv = await invoice("INV-2026-0149");
    const onClose = vi.fn();
    render(<NoteDialog invoice={inv} kind="credit" open onClose={onClose} />, { wrapper: Providers });
    const amount = screen.getByLabelText(/^Amount/);
    fireEvent.change(amount, { target: { value: "20000" } });
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: "Quality claim" } });
    fireEvent.click(screen.getByRole("button", { name: "Issue credit note" }));
    expect(await screen.findByText(/A credit note can't be more than is still owed/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.change(amount, { target: { value: "500" } });
    expect(await screen.findByText("Still to come in")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Issue credit note" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const after = await invoicesApi.get(inv.id);
    expect(after.outstanding_amount).toBe("10300.00");
  });

  it("refuses notes on a draft invoice before sending", async () => {
    const draft = db().invoices.find((i) => i.status === "draft")!;
    const inv = await invoicesApi.get(draft.id);
    render(<NoteDialog invoice={inv} kind="debit" open onClose={() => undefined} />, { wrapper: Providers });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: "Courier" } });
    fireEvent.click(screen.getByRole("button", { name: "Issue debit note" }));
    expect(await screen.findByText("Finalise the invoice before adding notes to it.")).toBeTruthy();
  });
});

describe("fitColumns (tables that fit tablets and laptops)", () => {
  type R = { id: string };
  const cols: TableColumn<R>[] = [
    { id: "ref", header: "Ref", kind: "ref", width: 150, hideable: false },
    { id: "party", header: "Customer", kind: "party", width: 200 },
    { id: "issued", header: "Issued", kind: "date", width: 130 },
    { id: "due", header: "Due", kind: "date", width: 130 },
    { id: "total", header: "Total", kind: "money", width: 150 },
    { id: "owed", header: "Still owed", kind: "money", width: 150 },
    { id: "status", header: "Status", kind: "status", width: 130 },
    { id: "notes", header: "Notes", hidden: true },
  ];
  const visible = (cs: TableColumn<R>[]) => cs.filter((c) => !c.hidden).map((c) => c.id);
  const width = (cs: TableColumn<R>[]) => cs.filter((c) => !c.hidden).reduce((n, c) => n + (c.width ?? 0), 0);

  it("leaves a table that fits alone", () => {
    expect(fitColumns(cols, 1400, ["issued", "total"])).toBe(cols);
  });

  it("narrows before it drops, by at most 15%", () => {
    // 1040 of columns; room 1000 - 60 = 940 fits once the flexible ones give ~11%.
    const out = fitColumns(cols, 1000, ["issued", "total"]);
    expect(visible(out)).toEqual(["ref", "party", "issued", "due", "total", "owed", "status"]);
    expect(width(out)).toBeLessThanOrEqual(940);
    expect(out.find((c) => c.id === "ref")?.width).toBe(150);
  });

  it("drops the least important columns first, then narrows the rest; reference chips keep their width", () => {
    const out = fitColumns(cols, 760, ["issued", "total"], true);
    expect(visible(out)).toEqual(["ref", "party", "due", "owed", "status"]);
    expect(out.find((c) => c.id === "ref")?.width).toBe(150);
    expect(width(out)).toBeLessThanOrEqual(760 - 44 - 60);
    expect(out.find((c) => c.id === "notes")?.hidden).toBe(true);
  });

  it("never narrows a column below a quarter off or below its minimum", () => {
    const out = fitColumns(cols.map((c) => (c.id === "party" ? { ...c, minWidth: 190 } : c)), 500, []);
    expect(out.find((c) => c.id === "party")?.width).toBe(190);
    expect(out.find((c) => c.id === "total")?.width).toBe(Math.floor(150 * 0.75));
  });
});

it("snapshots only the currently selected receipt payer and keeps the bank remitter separate", () => {
  const customers = [{ id: "a", name: "Buyer A" }, { id: "b", name: "Buyer B" }];
  const body = (payer_party_id: string) => toPaymentBody({
    payer_party_id, remitter_text: "Bank text", amount: "175.45", currency: "USD",
    value_date: "2026-12-14", bank_account_id: "", bank_charges: "", bank_reference: "",
    converted: false, converted_amount: "", converted_currency: "", fx_rate: "", fx_rate_date: null,
  }, "manual", null, customers);
  expect(body("b")).toMatchObject({ payer_party_id: "b", payer_name: "Buyer B", remitter_text: "Bank text" });
  expect(body("a").payer_name).toBe("Buyer A");
  expect(body("")).toMatchObject({ payer_party_id: null, payer_name: null, remitter_text: "Bank text" });
  expect(body("missing")).toMatchObject({ payer_party_id: "missing", payer_name: null });
});
