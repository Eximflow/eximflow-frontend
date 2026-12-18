import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core";
import { defineMockOp } from "@/lib/api/core/ops";
import { jobWorkApi } from "@/lib/api/job-work/api";
import { registerJobWorkMockOps, resetJobWorkMock } from "@/lib/api/job-work/mock";
import { preconditionFailed, setMockPermissions } from "@/lib/api/products/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { BillsSection } from "../bills-section";
import { JobWorkRecord } from "../job-work-record";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing/job-work/x", useSearchParams: () => new URLSearchParams() }));

let perms = ["trade:read", "trade:write", "costs:read"];
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(perms), ready: true }) }));

const draft = "0000007a-0000-7000-8000-000000000001";
const partly = "0000007a-0000-7000-8000-000000000002";
const issued = "0000007a-0000-7000-8000-000000000003";

beforeEach(() => {
  setCurrentDemo("demo_owner");
  setApiMode("mock");
  perms = ["trade:read", "trade:write", "costs:read"];
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  resetJobWorkMock();
  registerJobWorkMockOps();
  setMockPermissions(null);
});

/** A record action: a header button, or an item of the More actions menu when it doesn't fit. */
async function act(name: string) {
  await screen.findByTestId("jw-balance");
  const direct = screen.queryAllByRole("button", { name });
  if (direct.length) return fireEvent.click(direct[0]);
  const more = screen.getByRole("button", { name: "More actions" });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
  fireEvent.keyDown(more, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

/** Types into a combobox and picks the option with that text. */
async function pick(scope: HTMLElement, name: RegExp | string, query: string | null, optionText: RegExp | string = query ?? "") {
  const input = within(scope).getByRole("combobox", { name });
  if (query === null) fireEvent.click(input);
  else {
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: query } });
  }
  const option = await waitFor(() => {
    const o = screen.queryAllByRole("option").find((x) => (typeof optionText === "string" ? (x.textContent ?? "").includes(optionText) : optionText.test(x.textContent ?? "")));
    if (!o) throw new Error(`no option ${String(optionText)}`);
    return o;
  });
  fireEvent.click(option);
}

describe("ac2_balance_and_receipts", () => {
  it("shows the balance with a warn tone and the loss percentage when loss is above the allowed", async () => {
    renderWithProviders(<JobWorkRecord id={partly} />);
    const balance = await screen.findByTestId("jw-balance");
    expect(balance.getAttribute("data-result")).toBe("warn");
    expect(balance.textContent).toMatch(/3\.8/);
    expect(balance.textContent).toMatch(/above the 3% allowed/);
    expect((await screen.findAllByTestId("jw-receipt")).length).toBe(1);
  });

  it("shows an ok balance for an order with nothing lost beyond the allowance", async () => {
    renderWithProviders(<JobWorkRecord id={issued} />);
    const balance = await screen.findByTestId("jw-balance");
    expect(balance.getAttribute("data-result")).not.toBe("warn");
  });
});

describe("ac2_receive_drawer", () => {
  const openReceive = async () => {
    renderWithProviders(<JobWorkRecord id={issued} />);
    await act("Receive");
    return screen.findByRole("dialog");
  };

  it("refuses a blank or zero material used with a field error and sends nothing", async () => {
    const drawer = await openReceive();
    const line = within(drawer).getByTestId("receipt-line-1");
    fireEvent.change(within(line).getByLabelText(/^Quantity/), { target: { value: "4000" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Record receipt" }));
    expect(await within(line).findByText("Enter a quantity above zero.")).toBeTruthy();
    fireEvent.change(within(line).getByLabelText(/Material used/), { target: { value: "0" } });
    expect(within(line).getByText("Enter a quantity above zero.")).toBeTruthy();
    expect((await jobWorkApi.get(issued)).receipts.length).toBe(0);
  });

  it("records output and scrap, then shows the new receipt, the new status and the warn balance with the loss percentage", async () => {
    const drawer = await openReceive();
    const one = within(drawer).getByTestId("receipt-line-1");
    fireEvent.change(within(one).getByLabelText(/^Quantity/), { target: { value: "4700" } });
    fireEvent.change(within(one).getByLabelText(/Material used/), { target: { value: "4700" } });
    fireEvent.change(within(one).getByLabelText(/Lost in process/), { target: { value: "150" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Add a line" }));
    const two = within(drawer).getByTestId("receipt-line-2");
    await pick(two, /^Kind/, null, "Scrap");
    await pick(two, /^Product/, "Poplin", /Poplin|poplin/);
    fireEvent.change(within(two).getByLabelText(/^Quantity/), { target: { value: "30" } });
    fireEvent.change(within(two).getByLabelText(/Material used/), { target: { value: "30" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Record receipt" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const after = await jobWorkApi.get(issued);
    expect(after.receipts.length).toBe(1);
    expect(after.receipts[0].lines.map((l) => l.kind)).toEqual(["output", "scrap"]);
    expect(after.status).toBe("partly_received");
    const balance = await screen.findByTestId("jw-balance");
    await waitFor(() => expect(balance.getAttribute("data-result")).toBe("warn"));
    expect(balance.textContent).toMatch(/above the 2% allowed/);
    expect(balance.textContent).toMatch(/3\.06|3\.1/);
    expect((await screen.findAllByTestId("jw-receipt")).length).toBe(1);
    expect(screen.getAllByText("Partly received").length).toBeGreaterThan(0);
  });
});

describe("ac1_issue_material", () => {
  it("lists the material issued with its lot and challan", async () => {
    renderWithProviders(<JobWorkRecord id={issued} />);
    const rows = await screen.findAllByTestId("jw-issue-row");
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toMatch(/CH-2612\/007/);
  });

  it("filters the lots to the chosen product and rejects a quantity above the lot's free stock with the free quantity named", async () => {
    renderWithProviders(<JobWorkRecord id={draft} />);
    await act("Issue material");
    const drawer = await screen.findByRole("dialog");
    await pick(drawer, /^Product/, "Black pepper", /Black pepper 550 GL/);
    await pick(drawer, /From lot/, null, /free/);
    fireEvent.change(within(drawer).getByLabelText(/Quantity/), { target: { value: "99999999" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Issue material" }));
    expect(await within(drawer).findByText(/has only .* free/)).toBeTruthy();
  });

  it("issues material from a lot and shows it on the order", async () => {
    renderWithProviders(<JobWorkRecord id={draft} />);
    await act("Issue material");
    const drawer = await screen.findByRole("dialog");
    await pick(drawer, /^Product/, "Black pepper", /Black pepper 550 GL/);
    await pick(drawer, /From lot/, null, /free/);
    fireEvent.change(within(drawer).getByLabelText(/Quantity/), { target: { value: "100" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Issue material" }));
    await waitFor(async () => expect((await jobWorkApi.get(draft)).issues.length).toBe(1));
    expect((await jobWorkApi.get(draft)).status).toBe("issued");
  });
});

describe("ac3_vendor_bills", () => {
  it("distinguishes restricted bill details from an order with no links", async () => {
    const order = await jobWorkApi.get(partly);
    expect(order.vendor_bill_ids).toHaveLength(1);
    renderWithProviders(<BillsSection order={{ ...order, costs_visible: true, bills: [] }} canWrite onConflict={vi.fn()} />);
    expect(screen.getByText(/Bills are hidden for your role/)).toBeVisible();
    expect(screen.queryByText("No bills linked yet.")).toBeNull();
    expect(screen.queryByTestId("jw-bill")).toBeNull();
  });

  it("lists linked bills with a link that opens the bill record", async () => {
    renderWithProviders(<JobWorkRecord id={partly} />);
    const bills = await screen.findAllByTestId("jw-bill");
    expect(bills.length).toBe(1);
    expect(bills[0].textContent).toMatch(/KS-0462/);
    const link = within(bills[0]).getAllByRole("link")[0];
    expect(link.getAttribute("href")).toMatch(/^\/payments\/costs\?segment=shipment&id=/);
  });

  it("links a service bill of the job worker and opens its record", async () => {
    renderWithProviders(<JobWorkRecord id={issued} />);
    await screen.findByTestId("jw-balance");
    fireEvent.click(await screen.findByRole("button", { name: "Link a bill" }));
    const dialog = await screen.findByRole("dialog");
    await pick(dialog, /^Bill/, null, /CW-2307/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Link a bill" }));
    const bill = await screen.findByTestId("jw-bill");
    expect(bill.textContent).toMatch(/CW-2307/);
    expect(within(bill).getAllByRole("link")[0].getAttribute("href")).toMatch(/^\/payments\/costs\?segment=shipment&id=vb_mock_5$/);
    expect((await jobWorkApi.get(issued)).vendor_bill_ids).toEqual(["vb_mock_5"]);
  });

  it("only offers the job worker's service bills", async () => {
    renderWithProviders(<JobWorkRecord id={issued} />);
    await screen.findByTestId("jw-balance");
    fireEvent.click(await screen.findByRole("button", { name: "Link a bill" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("combobox", { name: /^Bill/ }));
    await waitFor(() => expect(screen.queryAllByRole("option").length).toBeGreaterThan(0));
    const texts = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(texts.some((x) => x.includes("CW-2291"))).toBe(false);
    expect(texts.some((x) => x.includes("CW-2307"))).toBe(true);
  });

  it("unlinks a bill", async () => {
    renderWithProviders(<JobWorkRecord id={partly} />);
    await screen.findAllByTestId("jw-bill");
    fireEvent.click(screen.getByRole("button", { name: /^Unlink / }));
    await waitFor(() => expect(screen.queryAllByTestId("jw-bill").length).toBe(0));
  });

  it("hides the bills for a role without costs", async () => {
    perms = ["trade:read"];
    setMockPermissions(["trade:read"]);
    renderWithProviders(<JobWorkRecord id={partly} />);
    await screen.findByTestId("jw-balance");
    expect(screen.queryAllByTestId("jw-bill").length).toBe(0);
    expect(screen.getByText("Bills are hidden for your role.")).toBeTruthy();
  });
});

describe("ac2_receive_location", () => {
  it("asks for where the goods are received when no material left from a lot, and sends the warehouse chosen", async () => {
    const o = await jobWorkApi.create({ job_worker_id: (await jobWorkApi.get(issued)).job_worker_id, process: "Cleaning", output_product_id: (await jobWorkApi.get(issued)).output_product_id, output_quantity: "100", output_unit: "MTR", allowed_loss_pct: "2" });
    await jobWorkApi.issue(o.id, { product_id: o.output_product_id, quantity: "100", unit: "MTR", goods_class: "input", issued_on: "2020-01-01" }, o.version);
    renderWithProviders(<JobWorkRecord id={o.id} />);
    await act("Receive");
    const drawer = await screen.findByRole("dialog");
    const line = within(drawer).getByTestId("receipt-line-1");
    fireEvent.change(within(line).getByLabelText(/^Quantity/), { target: { value: "90" } });
    fireEvent.change(within(line).getByLabelText(/Material used/), { target: { value: "90" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Record receipt" }));
    expect(await within(drawer).findByText("Choose where the goods are received.")).toBeTruthy();
    expect((await jobWorkApi.get(o.id)).receipts.length).toBe(0);
    await pick(drawer, /Receive into/, null, /·/);
    fireEvent.click(within(drawer).getByRole("button", { name: "Record receipt" }));
    await waitFor(async () => expect((await jobWorkApi.get(o.id)).receipts.length).toBe(1));
  });
});

describe("ac4_transitions_and_edit", () => {
  it("shows the conflict banner when saving an edit of a draft hits a 412, and closes the form", async () => {
    defineMockOp("update_job_work_order", async () => {
      throw preconditionFailed("stale", "The order changed.");
    });
    renderWithProviders(<JobWorkRecord id={draft} />);
    await act("Edit");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Someone changed this order/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("offers Edit only on a draft order", async () => {
    const { unmount } = renderWithProviders(<JobWorkRecord id={draft} />);
    expect(await screen.findByRole("button", { name: "Edit" })).toBeTruthy();
    unmount();
    renderWithProviders(<JobWorkRecord id={issued} />);
    await screen.findByTestId("jw-balance");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("asks for a reason before cancelling and then moves the order", async () => {
    renderWithProviders(<JobWorkRecord id={draft} />);
    await act("Cancel order");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel order" }));
    expect(await within(dialog).findByText("Give a reason")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Job worker closed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel order" }));
    await waitFor(async () => expect((await jobWorkApi.get(draft)).status).toBe("cancelled"));
  });

  it("shows the conflict banner when the server answers 412", async () => {
    defineMockOp("transition_job_work_order", async () => {
      throw preconditionFailed("stale", "The order changed.");
    });
    renderWithProviders(<JobWorkRecord id={issued} />);
    await act("Start processing");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Start processing" }));
    expect(await screen.findByText(/Someone changed this order/)).toBeTruthy();
  });
});
