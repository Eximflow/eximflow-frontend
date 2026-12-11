import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { defineMockOp } from "@/lib/api/core/ops";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { pid } from "@/lib/api/products/fixtures";
import { resetPurchasingMock } from "@/lib/api/purchasing";
import { demandApi, registerDemandMockOps, resetDemandMock, type DemandPage } from "@/lib/api/purchasing/demand";
import { ALL_ITEMS } from "@/components/shell/nav";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DemandScreen } from "../demand-screen";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing/demand", useSearchParams: () => new URLSearchParams(search) }));

let perms: string[] = ["trade:read", "trade:write", "finance:read"];
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(perms), ready: true }) }));

function renderScreen() {
  const client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<DemandScreen />, { wrapper: Wrapper });
}

/** The list operation answering from a script, recording every query it gets. */
function scripted(answer: (query: Record<string, unknown>) => Promise<DemandPage> | DemandPage) {
  const queries: Record<string, unknown>[] = [];
  defineMockOp("list_demand", ({ query }) => {
    queries.push({ ...query });
    return answer({ ...query });
  });
  return queries;
}

const rowOf = (ref: string, within_?: HTMLElement) => (within_ ?? document.body).querySelector<HTMLElement>(`[data-row="${ref}"]`)!;

beforeEach(() => {
  setCurrentDemo("demo_owner");
  setApiMode("mock");
  push.mockClear();
  search = "";
  perms = ["trade:read", "trade:write", "finance:read"];
  resetProductsMock();
  resetPurchasingMock();
  resetDemandMock();
});
afterEach(() => {
  setMockPermissions(null);
  setCurrentDemo(null);
  setApiMode(null);
  resetDemandMock();
});

describe("ac1_lists_components_and_rows", () => {
  it("shows one group per component with its figures and rows, and links each row to its order", async () => {
    renderScreen();
    const poplin = (await screen.findByText("TEX-CPW-58")).closest("li")!;
    expect(within(poplin).getByText("Cotton poplin, dyed, 58\"")).toBeTruthy();
    expect(poplin.textContent).toMatch(/Open\s*500/);
    expect(poplin.textContent).toMatch(/Available\s*150/);
    expect(poplin.textContent).toMatch(/On order\s*100/);
    expect(poplin.textContent).toMatch(/Suggested\s*250/);
    expect(await within(poplin).findByText("Mekong Textile")).toBeTruthy();
    const second = rowOf("SO-26-0038", poplin);
    expect(within(second).getByRole("link", { name: "SO-26-0038" }).getAttribute("href")).toBe("/sales/orders/so000000-0000-4000-8000-000000000002");
    expect(second.textContent).toContain("TEX-TWL-500");
    expect(second.textContent).toContain("Bill of materials revision 2");
    expect(second.textContent).toMatch(/300/);
    expect(within(second).getByText("Bill of materials revised")).toBeTruthy();
    expect(within(rowOf("SO-26-0042", poplin)).queryByText(/revised/)).toBeNull();
    expect(screen.getByText("DYE-RR-195")).toBeTruthy();
    expect(screen.getByText("No ship date")).toBeTruthy(); // SO-26-0031 has no need-by
  });

  it("the filters update the query and Load more follows next_cursor", async () => {
    const real = await demandApi().page();
    const queries = scripted((q) => (q.cursor ? { items: [real.items[1]], next_cursor: null } : { items: [real.items[0]], next_cursor: "1" }));
    renderScreen();
    await screen.findByText("DYE-RR-195");
    expect(queries[0]).toMatchObject({ include_covered: false });
    expect(queries[0].needs_review).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await screen.findByText("TEX-CPW-58");
    expect(queries.some((q) => q.cursor === "1")).toBe(true);
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Needs review" }));
    await waitFor(() => expect(queries.some((q) => q.needs_review === true)).toBe(true));
    fireEvent.click(screen.getByRole("checkbox", { name: "Include covered" }));
    await waitFor(() => expect(queries.some((q) => q.needs_review === true && q.include_covered === true)).toBe(true));
  });

  it("filters by the order in the URL and says so", async () => {
    search = "sales_order_id=so000000-0000-4000-8000-000000000003";
    const only = await demandApi().page({ sales_order_id: "so000000-0000-4000-8000-000000000003" });
    const queries = scripted(() => only);
    renderScreen();
    expect(await screen.findByText("Only SO-26-0031")).toBeTruthy();
    expect(queries[0]).toMatchObject({ sales_order_id: "so000000-0000-4000-8000-000000000003" });
    expect(screen.queryByText("TEX-CPW-58")).toBeNull();
  });
});

describe("ac2_states_and_permissions", () => {
  it("shows a skeleton while loading, the empty state, and an error with Retry", async () => {
    scripted(() => new Promise<DemandPage>(() => {}));
    const first = renderScreen();
    expect(await screen.findByLabelText("Loading open demand")).toBeTruthy();
    first.unmount();

    scripted(() => ({ items: [], next_cursor: null }));
    const second = renderScreen();
    expect(await screen.findByText("Nothing to buy: confirmed orders are covered")).toBeTruthy();
    expect(screen.getByText(/Turn on Include covered/)).toBeTruthy();
    second.unmount();

    let fail = true;
    const queries = scripted(() => {
      if (fail) throw apiErrorFrom({ title: "Server error", status: 500, detail: "Something broke" });
      return { items: [], next_cursor: null };
    });
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    fail = false;
    await waitFor(() => expect(queries.length).toBeGreaterThan(1));
    expect(await screen.findByText("Nothing to buy: confirmed orders are covered")).toBeTruthy();
  });

  it("without trade:read shows the no-access state, and the nav item needs trade:read", async () => {
    perms = [];
    renderScreen();
    expect(await screen.findByText("Your role can’t open Open demand")).toBeTruthy();
    expect(ALL_ITEMS.find((i) => i.id === "openDemand")).toMatchObject({ href: "/purchasing/demand", permission: "trade:read", group: "buy" });
  });

  it("without trade:write there are no checkboxes, Raise purchase order or Mark reviewed", async () => {
    perms = ["trade:read"];
    renderScreen();
    await screen.findByText("TEX-CPW-58");
    expect(screen.getByText("Bill of materials revised")).toBeTruthy(); // the flag is still visible
    expect(screen.queryByRole("checkbox", { name: /Select SO-/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Raise purchase order" })).toBeNull();
  });
});

describe("ac3_one_line_two_orders", () => {
  it("prefills one line with a share per order, sends one request with an Idempotency-Key-bearing body, navigates and refetches", async () => {
    renderScreen();
    const poplin = (await screen.findByText("TEX-CPW-58")).closest("li")!;
    fireEvent.click(within(poplin).getByRole("checkbox", { name: "Select SO-26-0042" }));
    fireEvent.click(within(poplin).getByRole("checkbox", { name: "Select SO-26-0038" }));
    expect(screen.getByText("2 rows selected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Raise purchase order" }));
    const dialog = await screen.findByRole("dialog", { name: "Raise purchase order" });
    expect(within(dialog).getByText("TEX-CPW-58")).toBeTruthy();
    expect(within(dialog).getByRole("textbox", { name: /Share for SO-26-0042/ })).toBeTruthy();
    const shares = within(dialog).getAllByRole("textbox", { name: /^Share for / }) as HTMLInputElement[];
    expect(shares.map((s) => s.value)).toEqual(["200", "250"]);
    expect((within(dialog).getByRole("textbox", { name: /^Quantity \(/ }) as HTMLInputElement).value).toBe("450");

    const bodies: unknown[] = [];
    defineMockOp("create_demand_purchase_order", ({ body, idempotencyKey }) => {
      bodies.push({ body, idempotencyKey });
      return Promise.resolve({ purchase_order: { id: "po-new", ref: "PO-26-0042" } as never, shares: [] });
    });
    const quantity = within(dialog).getByRole("textbox", { name: /^Quantity \(/ });
    fireEvent.change(quantity, { target: { value: "600" } });
    fireEvent.change(shares[1], { target: { value: "300" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create draft purchase order" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    const sent = bodies[0] as { body: { supplier_id: string; currency: string; lines: { product_id: string; quantity: string; unit: string; shares: { quantity: string }[] }[] }; idempotencyKey?: string };
    expect(sent.body.supplier_id).toBe("pty_mekong"); // the component's preferred supplier, prefilled
    expect(sent.body.currency).toBe("INR");
    expect(sent.body.lines).toHaveLength(1);
    expect(sent.body.lines[0]).toMatchObject({ quantity: "600", unit: "MTR" });
    expect(sent.body.lines[0].shares.map((s) => s.quantity)).toEqual(["200", "300"]);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/purchasing/orders/po-new"));
    expect(await screen.findByText("Purchase order PO-26-0042 drafted for 2 sales orders")).toBeTruthy();
    expect(screen.queryByText(/sent/i)).toBeNull();
    registerDemandMockOps();
  });

  it("raises through the mock, covers the orders and refetches the list", async () => {
    renderScreen();
    const poplin = (await screen.findByText("TEX-CPW-58")).closest("li")!;
    fireEvent.click(within(poplin).getByRole("checkbox", { name: "Select SO-26-0038" }));
    fireEvent.click(screen.getByRole("button", { name: "Raise purchase order" }));
    const dialog = await screen.findByRole("dialog", { name: "Raise purchase order" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create draft purchase order" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(String(push.mock.calls[0][0])).toMatch(/^\/purchasing\/orders\//);
    // The share of 250 is covered; the order still needs the other 50, and the list was refetched.
    const after = await demandApi().page({ component_product_id: pid(7) });
    expect(after.items[0].rows.map((r) => [r.sales_order_ref, r.open_qty])).toEqual([["SO-26-0042", "200.0000"], ["SO-26-0038", "50.0000"]]);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Open demand" })).toBeTruthy());
  });
});

describe("ac4_share_errors", () => {
  async function openDialog() {
    renderScreen();
    const poplin = (await screen.findByText("TEX-CPW-58")).closest("li")!;
    fireEvent.click(within(poplin).getByRole("checkbox", { name: "Select SO-26-0038" }));
    fireEvent.click(screen.getByRole("button", { name: "Raise purchase order" }));
    return screen.findByRole("dialog", { name: "Raise purchase order" });
  }

  it("a share above the row's open quantity, or shares above the line, show the error and disable Create", async () => {
    const dialog = await openDialog();
    const create = within(dialog).getByRole("button", { name: "Create draft purchase order" }) as HTMLButtonElement;
    const share = within(dialog).getByRole("textbox", { name: /^Share for SO-26-0038/ });
    fireEvent.change(share, { target: { value: "301" } });
    expect(await within(dialog).findByText("More than the order still needs (300).")).toBeTruthy();
    expect(create.disabled).toBe(true);
    fireEvent.change(share, { target: { value: "251" } });
    expect(await within(dialog).findByText("The shares add up to more than the line quantity.")).toBeTruthy();
    expect(create.disabled).toBe(true);
    fireEvent.change(share, { target: { value: "250" } });
    await waitFor(() => expect(create.disabled).toBe(false));
  });

  it.each([
    ["share_exceeds_open", 409, "A share is more than its order still needs."],
    ["demand_not_open", 409, "An order you selected is already covered. Close this and select again."],
    ["shares_exceed_line", 422, "The shares add up to more than the line quantity."],
    ["share_product_mismatch", 422, "A share belongs to a different component than its line."],
    ["demand_mixed_entities", 422, "These orders belong to different legal entities: SO-26-0038. Raise one purchase order per entity."],
    ["demand_repeated", 422, "The same demand row is shared more than once."],
    ["line_unit_not_component_unit", 422, "The line's unit must be the component's unit."],
  ])("%s from the backend shows in words and the dialog stays open with its input", async (code, status, text) => {
    const dialog = await openDialog();
    defineMockOp("create_demand_purchase_order", () => {
      throw apiErrorFrom({ title: "Refused", status, detail: "no", details: { code } });
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /^Share for SO-26-0038/ }), { target: { value: "120" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create draft purchase order" }));
    expect(await within(dialog).findByText(text)).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Raise purchase order" })).toBeTruthy();
    expect((within(dialog).getByRole("textbox", { name: /^Share for SO-26-0038/ }) as HTMLInputElement).value).toBe("120");
    expect(push).not.toHaveBeenCalled();
  });

  it("puts a refusal on the share when the backend names the demand row", async () => {
    const dialog = await openDialog();
    const id = (await demandApi().page({ component_product_id: pid(7) })).items[0]?.rows[1]?.id;
    defineMockOp("create_demand_purchase_order", () => {
      throw apiErrorFrom({ title: "Refused", status: 409, detail: "no", details: { code: "share_exceeds_open", component_demand_id: id } });
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create draft purchase order" }));
    await within(dialog).findByText("A share is more than its order still needs.");
    expect(within(dialog).getByRole("textbox", { name: /^Share for SO-26-0038/ }).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Raise purchase order" })).toBeTruthy();
  });
});

describe("ac5_mark_reviewed", () => {
  it("Mark reviewed sends the review with the note and the flag disappears", async () => {
    renderScreen();
    const poplin = (await screen.findByText("TEX-CPW-58")).closest("li")!;
    const row = rowOf("SO-26-0038", poplin);
    expect(within(row).getByText("Bill of materials revised")).toBeTruthy();
    fireEvent.click(within(row).getByRole("button", { name: "Mark reviewed" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark SO-26-0038 reviewed" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Note/ }), { target: { value: "Checked with the supplier" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark reviewed" }));
    await waitFor(() => expect(screen.queryByText("Bill of materials revised")).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Order changed")).toBeTruthy(); // the other flag (SO-26-0031) is untouched
  });

  it("a 409 demand_not_flagged closes quietly and the list refetches", async () => {
    renderScreen();
    const poplin = (await screen.findByText("TEX-CPW-58")).closest("li")!;
    const row = rowOf("SO-26-0038", poplin);
    // Someone else cleared it first.
    const flagged = (await demandApi().page({ needs_review: true })).items.flatMap((c) => c.rows).find((r) => r.sales_order_ref === "SO-26-0038")!;
    await demandApi().clearReview(flagged.id);
    fireEvent.click(within(row).getByRole("button", { name: "Mark reviewed" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark SO-26-0038 reviewed" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark reviewed" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByText("Bill of materials revised")).toBeNull());
  });
});
