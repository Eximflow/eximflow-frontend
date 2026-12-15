import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import type { Schema } from "@/lib/api/core/typed";
import { mockMe } from "@/lib/api/me/mock";
import { vendorBillFromApi } from "@/lib/api/payments/real-bills";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ShipmentCosts } from "../costs-screen";
import { VendorBillDialog } from "../vendor-bill-dialog";

// #79 CST-01 (Shipment costs segment) and CST-02 (the cost bill) on the real /vendor-bills API, against a stubbed backend.

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/costs",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => search,
}));
// jsdom has no layout width: show every column.
vi.mock("../../shared", async (orig) => ({ ...(await orig<typeof import("../../shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));

type Req = { method: string; path: string; query: URLSearchParams; body: Record<string, unknown> | undefined; headers: Headers };
type Route = (r: Req) => Response | undefined;
let requests: Req[] = [];
let route: Route = () => undefined;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });
const calls = (method: string, re: RegExp) => requests.filter((r) => r.method === method && re.test(r.path));

const alloc = (id: string, shipment_id: string, ref: string, amount: string): Schema<"VendorBillAllocationRead"> => ({ id, amount, created_at: "2026-12-10T04:00:00Z", created_by: null, note: null, sales_order_id: null, shipment_id, shipment_ref: ref, subject_type: "shipment" });
const line = (id: string, n: number, over: Partial<Schema<"VendorBillLineRead">>): Schema<"VendorBillLineRead"> => ({
  id,
  line_no: n,
  description: "Ocean freight",
  cost_category: "freight",
  purchase_order_line_id: null,
  product_id: null,
  quantity: "1.0000",
  unit: "C62",
  unit_price: "3400.0000",
  line_amount: "3400.0000",
  tax_amount: "0.0000",
  expected_amount: null,
  po_quantity: null,
  match_status: "not_applicable",
  match_status_label: "Not applicable",
  issues: [],
  allocations: [],
  ...over,
});
const bill = (over: Partial<Schema<"VendorBillDetail">> = {}): Schema<"VendorBillDetail"> =>
  ({
    id: "b1",
    ref: "VB/26/0001",
    kind: "service",
    supplier_id: "p-sea",
    supplier_name: "Seaways Forwarding",
    supplier_bill_number: "SW-26-1187",
    purchase_order_id: null,
    bill_date: "2026-12-05",
    due_date: null,
    currency: "USD",
    minor_units: 2,
    status: "draft",
    status_label: "Draft",
    status_reason: null,
    match_type: "none",
    match_status: "not_applicable",
    match_status_label: "Not applicable",
    matched_at: "2026-12-05T04:00:00Z",
    issues: [],
    subtotal_amount: "3680.0000",
    freight_amount: "0.0000",
    other_charges_amount: "0.0000",
    tax_amount: "50.4000",
    total_amount: "3730.4000",
    stated_total_amount: null,
    settled_amount: "0.0000",
    outstanding_amount: "3730.4000",
    allocated_amount: "3680.0000",
    unallocated_amount: "50.4000",
    approval_note: null,
    approved_at: null,
    approved_by: null,
    notes: null,
    archived_at: null,
    version: 3,
    created_at: "2026-12-10T04:00:00Z",
    updated_at: "2026-12-10T04:00:00Z",
    lines: [
      line("l1", 1, { allocations: [alloc("a1", "ship-418", "EXP-0418", "1700.0000"), alloc("a2", "ship-419", "EXP-0419", "1700.0000")] }),
      line("l2", 2, { description: "Terminal handling", cost_category: "port", line_amount: "280.0000", unit_price: "280.0000", tax_amount: "50.4000", allocations: [alloc("a3", "ship-418", "EXP-0418", "280.0000")] }),
    ],
    ...over,
  }) as Schema<"VendorBillDetail">;

const party = { id: "p-sea", legal_name: "Seaways Forwarding", display_name: null, country: "SG", roles: ["freight_forwarder"] };
const ship = (id: string, ref: string) => ({ id, ref, customer_id: "c1", customer_name: "Buyer" });

/** The screen in http mode against a stubbed backend (every request recorded). */
function serve(bills: Schema<"VendorBillDetail">[] = [bill()], custom: Route = () => undefined) {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  const me = mockMe();
  requests = [];
  route = custom;
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const r: Req = { method: init.method ?? "GET", path: url.pathname.replace(/^.*\/api\/v1/, ""), query: url.searchParams, body: init.body === undefined ? undefined : JSON.parse(String(init.body)), headers: new Headers(init.headers) };
      requests.push(r);
      const c = route(r);
      if (c) return c;
      if (r.path === "/me") return json(me);
      if (r.path === "/parties") return json({ items: [party], next_cursor: null });
      if (r.path === "/shipments") return json({ items: [ship("ship-418", "EXP-0418"), ship("ship-419", "EXP-0419")], next_cursor: null });
      if (r.method === "GET" && r.path === "/vendor-bills") return json({ items: bills.map(({ lines: _l, ...b }) => (void _l, b)), next_cursor: null });
      const one = /^\/vendor-bills\/([^/]+)(\/transitions)?$/.exec(r.path);
      if (one && r.method === "GET") return json(bills.find((x) => x.id === one[1]));
      if (one?.[2]) return json({ ...bills[0], status: (r.body as { to: string }).to, version: bills[0].version + 1 });
      if (r.method === "POST" && r.path === "/vendor-bills") return json({ ...bills[0], id: "b-new" }, 201);
      return json({ title: "Not found", status: 404 }, 404);
    }),
  );
}

beforeEach(() => {
  search = new URLSearchParams();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const render = () => renderWithProviders(<ShipmentCosts meta={null} />);

describe("ac1 the Shipment costs list", () => {
  it("lists service bills with category, vendor, ref, total, allocated/unallocated and status", async () => {
    serve();
    render();
    await screen.findByText("SW-26-1187");
    expect(calls("GET", /^\/vendor-bills$/)[0].query.get("kind")).toBe("service");
    const row = screen.getByText("SW-26-1187").closest<HTMLElement>("[role=row]")!;
    expect(within(row).getByText("Seaways Forwarding")).toBeTruthy();
    expect(within(row).getAllByText(/3,730\.40/).length).toBeGreaterThan(0);
    expect(within(row).getAllByText(/^50\.40/).length).toBeGreaterThan(0);
    expect(within(row).getByText("Draft")).toBeTruthy();
    // 3,680.00 of 3,730.40 is charged to shipments (a list row has no lines).
    expect(within(row).getByText(/3,680\.00 USD of 3,730\.40 USD allocated/)).toBeTruthy();
  });

  it("category, shipment and status filters go to the API", async () => {
    serve();
    search = new URLSearchParams("f=category:in:freight&f=shipment:in:ship-418&f=status:in:unpaid");
    render();
    await waitFor(() => expect(calls("GET", /^\/vendor-bills$/).length).toBeGreaterThan(0));
    const q = calls("GET", /^\/vendor-bills$/).at(-1)!.query;
    expect(q.get("kind")).toBe("service");
    expect(q.get("cost_category")).toBe("freight");
    expect(q.get("shipment_id")).toBe("ship-418");
    expect(q.getAll("status")).toEqual(["draft", "approved"]);
    // List rows carry no allocations: the shipment filter still keeps the row the API returned for it.
    expect(await screen.findByText("SW-26-1187")).toBeTruthy();
  });
});

describe("ac6 loading, empty, error and no-access states", () => {
  it("empty", async () => {
    serve([]);
    render();
    expect(await screen.findByText("No vendor bills yet")).toBeTruthy();
  });
  it("error offers retry", async () => {
    serve([bill()], (r) => (r.path === "/vendor-bills" ? json({ title: "Boom", status: 500 }, 500) : undefined));
    render();
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeTruthy();
  });
  it("a role without cost visibility reads Hidden for your role", async () => {
    serve([bill()], (r) => (r.path === "/vendor-bills" ? json({ title: "Forbidden", status: 403, code: "costs_hidden" }, 403) : undefined));
    render();
    expect(await screen.findByText("Hidden for your role")).toBeTruthy();
    expect(screen.queryByText("SW-26-1187")).toBeNull();
  });
  it("no access is a forbidden panel", async () => {
    serve([bill()], (r) => (r.path === "/vendor-bills" ? json({ title: "Forbidden", status: 403, code: "forbidden" }, 403) : undefined));
    render();
    expect(await screen.findByText(/don.t have access|no access|permission/i)).toBeTruthy();
  });
});

describe("CST-02 the cost bill drawer: approve and cancel (the supplier-bill pattern, no mismatch override)", () => {
  it("shows each line with what it is charged to, and approve calls transition_vendor_bill with If-Match", async () => {
    serve();
    search = new URLSearchParams("id=b1");
    render();
    const drawer = await screen.findByRole("dialog", { name: /SW-26-1187/ });
    expect(await within(drawer).findByText("Terminal handling")).toBeTruthy();
    expect(within(drawer).getAllByRole("link", { name: /EXP-0418/ })[0].getAttribute("href")).toBe("/shipments/EXP-0418");
    expect(within(drawer).queryByRole("button", { name: /Approve anyway|Mark disputed|Record paid/ })).toBeNull();
    fireEvent.click(within(drawer).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(calls("POST", /\/transitions$/)).toHaveLength(1));
    expect(calls("POST", /\/transitions$/)[0].body).toEqual({ to: "approved", reason: null });
    expect(calls("POST", /\/transitions$/)[0].headers.get("if-match")).toBe('W/"3"');
  });

  it("a 412 shows the standard changed-by-someone-else message", async () => {
    serve([bill()], (r) => (r.path.endsWith("/transitions") ? json({ title: "Precondition failed", status: 412 }, 412) : undefined));
    search = new URLSearchParams("id=b1");
    render();
    const drawer = await screen.findByRole("dialog", { name: /SW-26-1187/ });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Approve" }));
    expect(await within(drawer).findByText(/Someone else changed this/)).toBeTruthy();
  });

  it("cancel needs a reason", async () => {
    serve();
    search = new URLSearchParams("id=b1");
    render();
    const drawer = await screen.findByRole("dialog", { name: /SW-26-1187/ });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Cancel bill" }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel SW-26-1187" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel bill" }));
    expect(await within(dialog).findByText("Give a reason.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Billed twice" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel bill" }));
    await waitFor(() => expect(calls("POST", /\/transitions$/)).toHaveLength(1));
    expect(calls("POST", /\/transitions$/)[0].body).toEqual({ to: "cancelled", reason: "Billed twice" });
  });
});

describe("ac2 the cost bill form (CST-02)", () => {
  async function fillCreate() {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    renderWithProviders(<VendorBillDialog open onClose={() => {}} onSaved={onSaved} />);
    const dialog = await screen.findByRole("dialog", { name: "Add vendor bill" });
    await user.click(within(dialog).getByRole("combobox", { name: /Vendor/ }));
    await user.click(await screen.findByRole("option", { name: /Seaways Forwarding/ }));
    fireEvent.change(within(dialog).getByLabelText(/Bill no\./), { target: { value: "SW-26-1187" } });
    // Line 1: freight 3,400.00 charged 1,700.00 to each of two shipments.
    const l1 = () => within(screen.getAllByTestId("bill-line")[0]);
    await user.type(l1().getAllByLabelText("Amount")[0], "3400");
    await user.click(l1().getByRole("button", { name: "Add shipment" }));
    await user.click(l1().getByRole("button", { name: "Add shipment" }));
    const pick = async (i: number, label: string) => {
      await user.click(l1().getAllByRole("combobox", { name: /Shipment/ })[i]);
      await user.click(await screen.findByRole("option", { name: new RegExp(label) }));
    };
    await pick(0, "EXP-0418");
    await pick(1, "EXP-0419");
    const amounts = l1().getAllByLabelText("Amount");
    await user.clear(amounts[1]);
    await user.type(amounts[1], "1700");
    await user.clear(amounts[2]);
    await user.type(amounts[2], "1700");
    // Line 2: terminal handling 280.00 + tax 50.40 to the first shipment.
    await user.click(within(dialog).getByRole("button", { name: "Add charge" }));
    const l2 = () => within(screen.getAllByTestId("bill-line")[1]);
    await user.click(l2().getByRole("combobox", { name: /Category/ }));
    await user.click(await screen.findByRole("option", { name: /Port and terminal/ }));
    await user.type(l2().getByLabelText("Description"), "Terminal handling");
    await user.type(l2().getAllByLabelText("Amount")[0], "280");
    await user.type(l2().getByLabelText("Tax"), "50.40");
    await user.click(l2().getByRole("button", { name: "Add shipment" }));
    await user.click(l2().getAllByRole("combobox", { name: /Shipment/ })[0]);
    await user.click(await screen.findByRole("option", { name: /EXP-0418/ }));
    return { dialog, onSaved, user };
  }

  it("saves a forwarder bill with two lines and allocations to two shipments: create_vendor_bill with the service body and an Idempotency-Key", async () => {
    serve();
    const { dialog, onSaved, user } = await fillCreate();
    await user.click(within(dialog).getByRole("button", { name: "Add bill" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const post = calls("POST", /^\/vendor-bills$/)[0];
    expect(post.headers.get("idempotency-key")).toBeTruthy();
    expect(post.body).toMatchObject({
      kind: "service",
      supplier_id: "p-sea",
      supplier_bill_number: "SW-26-1187",
      lines: [
        { cost_category: "freight", amount: "3400", tax_amount: "0", allocations: [{ shipment_id: "ship-418", amount: "1700" }, { shipment_id: "ship-419", amount: "1700" }] },
        { cost_category: "port", description: "Terminal handling", amount: "280", tax_amount: "50.4", allocations: [{ shipment_id: "ship-418", amount: "280" }] },
      ],
    });
  });

  it("an allocation above its line shows the backend's allocation_exceeds_line message on that line", async () => {
    const message = "Line 2: the allocations add up to 300.00, more than the line's 280.00.";
    serve([bill()], (r) => (r.method === "POST" && r.path === "/vendor-bills" ? json({ title: "Unprocessable", status: 422, detail: message, details: { code: "allocation_exceeds_line", line: 2 } }, 422) : undefined));
    const { dialog, user } = await fillCreate();
    await user.click(within(dialog).getByRole("button", { name: "Add bill" }));
    const second = within(screen.getAllByTestId("bill-line")[1]);
    expect(await second.findByText(message)).toBeTruthy();
    expect(within(screen.getAllByTestId("bill-line")[0]).queryByText(message)).toBeNull();
  });
});

describe("ac3 editing allocations", () => {
  const saved = () => vendorBillFromApi(bill());

  it("calls put_vendor_bill_allocations for the changed line with If-Match; header fields and unchanged lines are not sent", async () => {
    serve([bill()], (r) => (r.method === "PUT" ? json(bill({ version: 4 })) : undefined));
    const user = userEvent.setup();
    const onSaved = vi.fn();
    renderWithProviders(<VendorBillDialog open onClose={() => {}} bill={saved()} onSaved={onSaved} />);
    const dialog = await screen.findByRole("dialog", { name: "Edit bill SW-26-1187" });
    // A saved bill's charges are fixed on the real API.
    expect((within(dialog).getAllByLabelText("Description")[0] as HTMLInputElement).disabled).toBe(true);
    const l2 = within(screen.getAllByTestId("bill-line")[1]);
    const amount = l2.getAllByLabelText("Amount")[1];
    await user.clear(amount);
    await user.type(amount, "200");
    await user.click(within(dialog).getByRole("button", { name: "Save bill" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const puts = calls("PUT", /allocations$/);
    expect(puts.map((r) => r.path)).toEqual(["/vendor-bills/b1/lines/l2/allocations"]);
    expect(puts[0].headers.get("if-match")).toBe('W/"3"');
    expect(puts[0].body).toEqual({ allocations: [{ shipment_id: "ship-418", amount: "200" }] });
    expect(calls("PATCH", /./)).toHaveLength(0);
  });

  it("a 412 shows the standard changed-by-someone-else state", async () => {
    serve([bill()], (r) => (r.method === "PUT" ? json({ title: "Precondition failed", status: 412 }, 412) : undefined));
    const user = userEvent.setup();
    renderWithProviders(<VendorBillDialog open onClose={() => {}} bill={saved()} />);
    const dialog = await screen.findByRole("dialog", { name: "Edit bill SW-26-1187" });
    const l2 = within(screen.getAllByTestId("bill-line")[1]);
    const amount = l2.getAllByLabelText("Amount")[1];
    await user.clear(amount);
    await user.type(amount, "200");
    await user.click(within(dialog).getByRole("button", { name: "Save bill" }));
    expect(await within(dialog).findByText(/Someone else changed this/)).toBeTruthy();
  });
});

describe("fix round: partial saves, 412, blocked and locked edits", () => {
  const saved = (b = bill()) => vendorBillFromApi(b);
  const edit = async (b: Schema<"VendorBillDetail">, onSaved = vi.fn()) => {
    const user = userEvent.setup();
    renderWithProviders(<VendorBillDialog open onClose={() => {}} bill={saved(b)} onSaved={onSaved} />);
    const dialog = await screen.findByRole("dialog", { name: "Edit bill SW-26-1187" });
    return { user, dialog, onSaved };
  };
  const setAmount = async (user: ReturnType<typeof userEvent.setup>, line: number, nth: number, value: string) => {
    const field = within(screen.getAllByTestId("bill-line")[line]).getAllByLabelText("Amount")[nth];
    await user.clear(field);
    await user.type(field, value);
  };

  const l1Saved = () =>
    bill({ version: 4, lines: bill().lines.map((l) => (l.id === "l1" ? { ...l, allocations: [alloc("a1", "ship-418", "EXP-0418", "1500.0000"), alloc("a2", "ship-419", "EXP-0419", "1700.0000")] } : l)) });

  it("PUT #1 succeeds, PUT #2 fails, the user corrects the line, and the retry sends only line 2 with the version the bill reached", async () => {
    const message = "Line 2: the allocations add up to 300.00, more than the line's 280.00.";
    let l2Puts = 0;
    let current = bill();
    serve([bill()], (r) => {
      if (r.method === "GET" && r.path === "/vendor-bills/b1") return json(current);
      if (r.method === "PUT" && r.path.endsWith("/l1/allocations")) {
        current = l1Saved();
        return json(current);
      }
      if (r.method === "PUT" && r.path.endsWith("/l2/allocations")) {
        l2Puts += 1;
        if (l2Puts === 1) return json({ title: "Unprocessable", status: 422, detail: message, details: { code: "allocation_exceeds_line", line: 2 } }, 422);
        return json({ ...l1Saved(), version: 5 });
      }
      return undefined;
    });
    const { user, dialog, onSaved } = await edit(bill());
    await setAmount(user, 0, 1, "1500");
    await setAmount(user, 1, 1, "250");
    await user.click(within(dialog).getByRole("button", { name: "Save bill" }));
    // The server refused line 2 after line 1 was saved: its words appear on line 2 only.
    expect(await within(screen.getAllByTestId("bill-line")[1]).findByText(message)).toBeTruthy();
    expect(within(screen.getAllByTestId("bill-line")[0]).queryByText(message)).toBeNull();
    await waitFor(() => expect(calls("GET", /^\/vendor-bills\/b1$/).length).toBeGreaterThan(1));
    await setAmount(user, 1, 1, "200");
    await user.click(within(dialog).getByRole("button", { name: "Save bill" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls("PUT", /\/l1\/allocations$/)).toHaveLength(1);
    expect(calls("PUT", /\/l2\/allocations$/).map((r) => r.headers.get("if-match"))).toEqual(['W/"4"', 'W/"4"']);
  });

  it("a line charged to more than its amount is stopped before anything is sent", async () => {
    serve([bill()]);
    const { user, dialog } = await edit(bill());
    await setAmount(user, 1, 1, "300"); // line 2 is 280.00
    await user.click(within(dialog).getByRole("button", { name: "Save bill" }));
    expect(await within(screen.getAllByTestId("bill-line")[1]).findByText("These allocations add up to more than the line's amount.")).toBeTruthy();
    expect(calls("PUT", /allocations$/)).toHaveLength(0);
    await setAmount(user, 1, 1, "280");
    expect(within(dialog).queryByText("These allocations add up to more than the line's amount.")).toBeNull();
    expect(calls("PUT", /allocations$/)).toHaveLength(0);
  });

  it("rejects INR 500.01 on a 500 draft and clears the warning for 333.33 + 166.67 before resubmitting", async () => {
    const draft = bill({
      currency: "INR", subtotal_amount: "500.0000", tax_amount: "0.0000", total_amount: "500.0000",
      outstanding_amount: "500.0000", allocated_amount: "0.0000", unallocated_amount: "500.0000",
      lines: [line("l1", 1, { line_amount: "500.0000", unit_price: "500.0000" })],
    });
    serve([draft]);
    const { user, dialog, onSaved } = await edit(draft);
    const row = within(screen.getByTestId("bill-line"));
    const add = async (i: number, label: string, value: string) => {
      await user.click(row.getByRole("button", { name: "Add shipment" }));
      await user.click(row.getAllByRole("combobox", { name: /Shipment/ })[i]);
      await user.click(await screen.findByRole("option", { name: new RegExp(label) }));
      await setAmount(user, 0, i + 1, value);
    };
    const warning = "These allocations add up to more than the line's amount.";
    await add(0, "EXP-0418", "500.01");
    await user.click(within(dialog).getByRole("button", { name: "Save bill" }));
    expect(await row.findByText(warning)).toBeTruthy();
    await setAmount(user, 0, 1, "333.33");
    await add(1, "EXP-0419", "166.67");
    await user.tab();
    expect(row.getByText("500.00 INR of 500.00 INR allocated")).toBeTruthy();
    expect(row.queryByText(warning)).toBeNull();
    expect(requests.filter((r) => r.method !== "GET")).toHaveLength(0);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("a blank line is not sent, and the backend's line number still lands on the right draft line", async () => {
    serve([bill()], (r) => (r.method === "POST" && r.path === "/vendor-bills" ? json({ title: "Unprocessable", status: 422, detail: "Line 2: nope", details: { code: "allocation_duplicate", line: 2 } }, 422) : undefined));
    const user = userEvent.setup();
    renderWithProviders(<VendorBillDialog open onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Add vendor bill" });
    await user.click(within(dialog).getByRole("combobox", { name: /Vendor/ }));
    await user.click(await screen.findByRole("option", { name: /Seaways Forwarding/ }));
    fireEvent.change(within(dialog).getByLabelText(/Bill no\./), { target: { value: "X-1" } });
    await user.type(within(screen.getAllByTestId("bill-line")[0]).getAllByLabelText("Amount")[0], "100");
    await user.click(within(dialog).getByRole("button", { name: "Add charge" })); // left blank
    await user.click(within(dialog).getByRole("button", { name: "Add charge" }));
    await user.type(within(screen.getAllByTestId("bill-line")[2]).getAllByLabelText("Amount")[0], "50");
    await user.click(within(dialog).getByRole("button", { name: "Add bill" }));
    // The second sent line is the third draft line.
    expect(await within(screen.getAllByTestId("bill-line")[2]).findByText("Line 2: nope")).toBeTruthy();
    expect(within(screen.getAllByTestId("bill-line")[1]).queryByText("Line 2: nope")).toBeNull();
  });

  it("a 412 offers Reload, which loads their version and starts the drafts again from it", async () => {
    let current = bill();
    serve([bill()], (r) => {
      if (r.method === "GET" && r.path === "/vendor-bills/b1") return json(current);
      if (r.method === "PUT") return json({ title: "Precondition failed", status: 412 }, 412);
      return undefined;
    });
    const { user, dialog } = await edit(bill());
    await setAmount(user, 1, 1, "200");
    await user.click(within(dialog).getByRole("button", { name: "Save bill" }));
    expect(await within(dialog).findByText(/Someone else changed this/)).toBeTruthy();
    current = bill({ version: 9, notes: "Theirs", lines: bill().lines.map((l) => (l.id === "l2" ? { ...l, allocations: [alloc("a9", "ship-419", "EXP-0419", "100.0000")] } : l)) });
    await user.click(within(dialog).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(within(dialog).queryByText(/Someone else changed this/)).toBeNull());
    expect((within(dialog).getByLabelText(/Notes/) as HTMLTextAreaElement).value).toBe("Theirs");
    expect((within(screen.getAllByTestId("bill-line")[1]).getAllByLabelText("Amount")[1] as HTMLInputElement).value).toBe("100.00");
  });

  it("an approved bill's header and currency are locked with a note, but its charges can still be re-allocated", async () => {
    serve([bill({ status: "approved", status_label: "Approved" })]);
    const { dialog } = await edit(bill({ status: "approved", status_label: "Approved" }));
    expect((within(dialog).getByLabelText(/Bill no\./) as HTMLInputElement).disabled).toBe(true);
    expect((within(dialog).getByLabelText(/Notes/) as HTMLTextAreaElement).disabled).toBe(true);
    expect(within(dialog).getByText(/Only a draft bill's details can be changed/)).toBeTruthy();
    expect(within(dialog).getByRole("combobox", { name: /Currency/ }).hasAttribute("disabled") || within(dialog).getByRole("combobox", { name: /Currency/ }).getAttribute("aria-disabled") === "true").toBe(true);
    expect((within(screen.getAllByTestId("bill-line")[0]).getAllByLabelText("Amount")[1] as HTMLInputElement).disabled).toBe(false);
  });
});
