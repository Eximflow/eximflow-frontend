import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSalesMock, salesDb } from "@/lib/api/sales";
import { CUSTOMERS } from "@/lib/api/sales/fixtures/directory";
import { callOp } from "@/lib/api/core";
import { resetExportControlsMock } from "@/lib/api/export-controls";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { SalesOrderScreen } from "../order-screen";
import { ExportControlDialog } from "../export-control-dialog";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/sales",
}));

const AE = CUSTOMERS.find((c) => c.country === "AE")!;
const WAIT = { timeout: 4000 };

/** A draft/PI order to the UAE with one line described as `description` (the mock reads the description). */
function orderWith(description: string): string {
  const order = salesDb().salesOrders.list({ filter: (o) => o.status === "pi_issued" || o.status === "draft" })[0];
  const lines = order.lines.slice(0, 1).map((l) => ({ ...l, description }));
  salesDb().salesOrders.update(order.id, { customer_id: AE.id, currency: "USD", total_amount: "1000.00", lines } as never);
  return order.id;
}

beforeEach(() => {
  resetSalesMock();
  resetExportControlsMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => setCurrentDemo(null));

describe("export control panel on a sales order", () => {
  it("ac5_an_order_without_controlled_products_shows_nothing_new", async () => {
    const id = orderWith("Stainless steel mixing bowl");
    renderWithProviders(<SalesOrderScreen id={id} />);
    await screen.findByRole("button", { name: /^Confirm order$/ }, WAIT);
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByTestId("export-control-panel")).toBeNull();
  });

  it("ac1_ac4_a_5A002_product_to_AE_needs_a_decision_confirm_is_refused_then_a_covering_licence_clears_it", async () => {
    const id = orderWith("Synthetic encryption module");
    renderWithProviders(<SalesOrderScreen id={id} />);
    const panel = await screen.findByTestId("export-control-panel", undefined, WAIT);
    const row = within(panel).getByTestId("export-control-row");
    expect(row).toHaveTextContent("Needs decision");
    expect(row).toHaveTextContent("5A002");
    expect(panel).not.toHaveAttribute("data-attention");

    // AC4: confirming is refused with the server's problems; the panel is marked and lists the line.
    await userEvent.click(await screen.findByRole("button", { name: /^Confirm order$/ }));
    const confirm = await screen.findByRole("dialog");
    await userEvent.click(within(confirm).getByRole("button", { name: /^Confirm order$/ }));
    await waitFor(() => expect(screen.getByTestId("export-control-panel")).toHaveAttribute("data-attention", "true"), WAIT);
    expect(screen.getByTestId("export-control-row")).toHaveAttribute("data-flagged", "true");
    expect(screen.getByTestId("export-control-panel")).toHaveTextContent("Confirming was stopped by export control");
    expect(salesDb().salesOrders.get(id).status).not.toBe("confirmed");

    // AC1/AC2: decide with a licence; only a valid licence covering AE with balance can be picked.
    await userEvent.click(within(screen.getByTestId("export-control-row")).getByRole("button", { name: "Decide" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("radio", { name: "Licence required" }));
    const good = await within(dialog).findByRole("radio", { name: /D2026-014477/ }, WAIT);
    const exhausted = within(dialog).getByRole("radio", { name: /D2026-009120/ });
    expect(good).not.toBeDisabled();
    expect(exhausted).toBeDisabled();
    expect(dialog).toHaveTextContent("No balance left");
    const save = within(dialog).getByRole("button", { name: "Save decision" });
    expect(save).toBeDisabled();
    await userEvent.click(good);
    await userEvent.click(save);
    await waitFor(() => expect(screen.getByTestId("export-control-row")).toHaveAttribute("data-status", "ok"), WAIT);
    // The row names the licence by its number, not its id.
    await waitFor(() => expect(screen.getByTestId("export-control-row")).toHaveTextContent("Licence D2026-014477"), WAIT);

    await userEvent.click(await screen.findByRole("button", { name: /^Confirm order$/ }));
    const again = await screen.findByRole("dialog");
    await userEvent.click(within(again).getByRole("button", { name: /^Confirm order$/ }));
    await waitFor(() => expect(salesDb().salesOrders.get(id).status).toBe("confirmed"), WAIT);
  });

  it("a stopped confirmation is forgotten once the line is decided", async () => {
    const id = orderWith("Synthetic encryption module");
    renderWithProviders(<SalesOrderScreen id={id} />);
    await screen.findByTestId("export-control-panel", undefined, WAIT);
    await userEvent.click(await screen.findByRole("button", { name: /^Confirm order$/ }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Confirm order$/ }));
    await waitFor(() => expect(screen.getByTestId("export-control-panel")).toHaveAttribute("data-attention", "true"), WAIT);
    await userEvent.click(within(screen.getByTestId("export-control-row")).getByRole("button", { name: "Decide" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("radio", { name: "No licence needed" }));
    await userEvent.type(within(dialog).getByRole("textbox"), "Mass-market exception");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save decision" }));
    await waitFor(() => expect(screen.getByTestId("export-control-row")).toHaveAttribute("data-status", "ok"), WAIT);
    expect(screen.queryByText("Confirming was stopped by export control")).toBeNull();
    expect(screen.getByTestId("export-control-row")).not.toHaveAttribute("data-flagged");
    expect(screen.getByTestId("export-control-panel")).not.toHaveAttribute("data-attention");
  });

  it("replacing a decision sends If-Match; a stale one shows the reload message", async () => {
    const id = orderWith("Synthetic encryption module");
    const so = salesDb().salesOrders.get(id);
    const lineId = so.lines[0].id;
    const put = (reason: string, ifMatch?: string) => callOp("put_sales_order_line_export_control", { path: { order_id: id, line_id: lineId, regime: "ear" }, body: { licence_required: false, reason, override: false }, ifMatch });
    await put("First");
    const stale = await callOp("get_sales_order_export_control", { path: { order_id: id } });
    await put("Second", 'W/"1"'); // someone else replaced it: version 2
    renderWithProviders(<ExportControlDialog orderId={id} line={stale.lines[0]} regimeName="US EAR" country="AE" canDecide onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: "No licence needed" })).toBeChecked();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save decision" }));
    expect(await within(dialog).findByRole("alert", undefined, WAIT)).toHaveTextContent(/changed|reload/i);
  });

  it("an approver without trade:write can only override a flagged line, with a reason", async () => {
    const id = orderWith("Catch-all item for review");
    const lineId = salesDb().salesOrders.get(id).lines[0].id;
    const answers = { military_end_use: true, wmd_concern: false, sanctioned_end_user: false };
    await callOp("put_sales_order_line_export_control", { path: { order_id: id, line_id: lineId, regime: "ear" }, body: { licence_required: false, catch_all: answers, override: false } });
    const flagged = (await callOp("get_sales_order_export_control", { path: { order_id: id } })).lines[0];
    expect(flagged.status).toBe("catch_all_flagged");
    renderWithProviders(<ExportControlDialog orderId={id} line={flagged} regimeName="US EAR" country="AE" canDecide canWrite={false} onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByRole("radio").every((r) => r.hasAttribute("disabled") || r.getAttribute("aria-disabled") === "true")).toBe(true);
    const save = within(dialog).getByRole("button", { name: "Save decision" });
    expect(save).toBeDisabled();
    await userEvent.type(within(dialog).getByRole("textbox"), "Civil end use confirmed");
    await userEvent.click(save);
    await waitFor(async () => expect((await callOp("get_sales_order_export_control", { path: { order_id: id } })).lines[0].status).toBe("ok"), WAIT);
  });

  it("a decision of no licence needs a reason", async () => {
    const id = orderWith("Synthetic encryption module");
    renderWithProviders(<SalesOrderScreen id={id} />);
    await userEvent.click(await within(await screen.findByTestId("export-control-panel", undefined, WAIT)).findByRole("button", { name: "Decide" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("radio", { name: "No licence needed" }));
    const save = within(dialog).getByRole("button", { name: "Save decision" });
    expect(save).toBeDisabled();
    await userEvent.type(within(dialog).getByRole("textbox"), "Licence exception ENC applies");
    expect(save).toBeEnabled();
  });

  it("ac3_a_yes_to_a_catch_all_question_needs_an_approver", async () => {
    const line = { line_id: "l1", line_no: 1, product_id: "p1", regime: "ear", code: null, not_listed: true, status: "needs_decision", decision: null } as never;
    renderWithProviders(<ExportControlDialog orderId="so1" line={line} regimeName="US EAR" country="AE" canDecide={false} onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog");
    for (const [q, a] of [[/military end use/, "Yes"], [/weapons of mass destruction/, "No"], [/end user sanctioned/, "No"]] as const) {
      await userEvent.click(within(within(dialog).getByRole("radiogroup", { name: q })).getByRole("radio", { name: a }));
    }
    expect(dialog).toHaveTextContent("needs someone who can approve");
    expect(within(dialog).getByRole("button", { name: "Save decision" })).toBeDisabled();
  });

  it("ac3_an_approver_can_answer_yes_with_a_reason", async () => {
    const id = orderWith("Catch-all item for review");
    renderWithProviders(<SalesOrderScreen id={id} />);
    await userEvent.click(await within(await screen.findByTestId("export-control-panel", undefined, WAIT)).findByRole("button", { name: "Decide" }));
    const dialog = await screen.findByRole("dialog");
    for (const [q, a] of [[/military end use/, "Yes"], [/weapons of mass destruction/, "No"], [/end user sanctioned/, "No"]] as const) {
      await userEvent.click(within(within(dialog).getByRole("radiogroup", { name: q })).getByRole("radio", { name: a }));
    }
    const save = within(dialog).getByRole("button", { name: "Save decision" });
    expect(save).toBeDisabled();
    await userEvent.type(within(dialog).getByRole("textbox"), "Civil telecom operator, end-use statement on file");
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(screen.getByTestId("export-control-row")).toHaveAttribute("data-status", "ok"), WAIT);
  });
});
