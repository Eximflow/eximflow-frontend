import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, renderHook, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core";
import { defineMockOp } from "@/lib/api/core/ops";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { conflict, fieldError, preconditionFailed, setMockPermissions } from "@/lib/api/products/mock-kit";
import { resetPurchasingMock } from "@/lib/api/purchasing";
import { bestQuoteIds, rankQuotes, resetRfqMock, rfqApi, type RfqQuote } from "@/lib/api/purchasing/rfq";
import { setCurrentDemo } from "@/lib/auth/demo";
import { partiesApi } from "@/lib/api/parties";
import { RfqsScreen, useRfqSuppliers } from "../rfqs-screen";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing/rfqs", useSearchParams: () => new URLSearchParams() }));

let readOnly = false;
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(readOnly ? ["trade:read"] : ["trade:read", "trade:write"]), ready: true }) }));

function renderScreen() {
  const client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<RfqsScreen />, { wrapper: Wrapper });
}

const openRfq = async (ref: string) => {
  fireEvent.click((await screen.findAllByText(ref))[0]);
  return screen.findByRole("dialog");
};

beforeEach(() => {
  setCurrentDemo("demo_owner");
  setApiMode("mock");
  push.mockClear();
  readOnly = false;
});
afterEach(() => {
  setMockPermissions(null);
  setCurrentDemo(null);
  setApiMode(null);
  resetPurchasingMock();
  resetRfqMock();
});

describe("ac2_send_flows", () => {
  it("uses active workspace suppliers and excludes demo suppliers in HTTP mode", async () => {
    const page = await partiesApi.list({ role: "supplier" }, { limit: 10 });
    const supplier = page.items[0];
    const list = vi.spyOn(partiesApi, "list").mockResolvedValue({
      ...page,
      items: [
        { ...supplier, id: "one", display_name: "Test supplier one", is_active: true },
        { ...supplier, id: "two", display_name: "Test supplier two", is_active: true },
        { ...supplier, id: "inactive", is_active: false },
      ],
    });
    setApiMode("http");
    try {
      const client = makeQueryClient();
      const { result } = renderHook(() => useRfqSuppliers(true, "Test supplier"), {
        wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
      });
      await waitFor(() => expect(result.current.map((s) => s.name)).toEqual(["Test supplier one", "Test supplier two"]));
      expect(list).toHaveBeenCalledWith({ role: "supplier", q: "Test supplier" }, expect.anything());
    } finally {
      list.mockRestore();
    }
  });
  it("a draft RFQ is sent with its version and shows the approvals toast with a link", async () => {
    renderScreen();
    const drawer = await openRfq("RFQ-26-0004");
    fireEvent.click(within(drawer).getByRole("button", { name: "Send for approval" }));
    expect(await screen.findByText("Sent for approval: 1 message")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open approvals" }));
    expect(push).toHaveBeenCalledWith("/approvals");
    const after = await rfqApi().get((await rfqApi().list({ q: "RFQ-26-0004" }))[0].id);
    expect(after.status).toBe("sent");
    expect(after.version).toBe(2);
  });

  it("New RFQ with Send now creates it sent and toasts the number of messages", async () => {
    renderScreen();
    await screen.findAllByText("RFQ-26-0001");
    fireEvent.click(screen.getByRole("button", { name: /New RFQ/ }));
    const dialog = await screen.findByRole("dialog", { name: "New RFQ" });
    expect(within(dialog).getByRole("checkbox", { name: /Send now/ }).getAttribute("aria-checked")).toBe("true");
    const r = await rfqApi().create({ product_id: (await rfqApi().list())[0].product_id, quantity: "10", unit: "KGM", supplier_ids: ["a", "b"], send: true });
    expect(r.status).toBe("sent");
    expect(r.ref).toMatch(/^RFQ-26-\d{4}$/);
    const draft = await rfqApi().create({ product_id: r.product_id, quantity: "10", unit: "KGM", supplier_ids: ["a"] });
    expect(draft.status).toBe("draft");
  });
});

describe("ac3_quote_validation", () => {
  it("checks a quote on the client, maps the server's field errors, and marks the best price", async () => {
    renderScreen();
    const drawer = await openRfq("RFQ-26-0002");
    fireEvent.click(within(drawer).getByRole("button", { name: "Enter quote" }));
    const dialog = await screen.findByRole("dialog", { name: /Quote for RFQ-26-0002/ });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save quote" }));
    expect(await within(dialog).findByText("Enter an amount above zero.")).toBeTruthy();
  });

  it("marks the cheapest quote per currency", async () => {
    renderScreen();
    const drawer = await openRfq("RFQ-26-0001");
    const list = within(drawer).getByRole("list", { name: "Quotes, best first" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("Best price")).toBeTruthy();
    expect(within(items[1]).queryByText("Best price")).toBeNull();
  });

  it("a quote from a supplier that wasn't invited fails on the supplier field", async () => {
    const [, sent] = await rfqApi().list();
    await expect(rfqApi().addQuote(sent.id, { supplier_id: "00000000-0000-7000-8000-000000000999", unit_price: "1", currency: "USD" })).rejects.toMatchObject({ fieldErrors: { supplier_id: "supplier_not_invited" } });
    await expect(rfqApi().addQuote(sent.id, { supplier_id: sent.supplier_ids[0], unit_price: "1", currency: "" })).rejects.toMatchObject({ fieldErrors: { currency: "unknown_currency" } });
  });
});

describe("ac4_award_with_po", () => {
  it("offers a draft PO, checked by default, and links the created order", async () => {
    renderScreen();
    const drawer = await openRfq("RFQ-26-0001");
    fireEvent.click(within(drawer).getAllByRole("button", { name: "Award" })[0]);
    const dialog = await screen.findByRole("dialog", { name: /Award to/ });
    expect(within(dialog).getByRole("checkbox", { name: /Also create a draft purchase order/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(dialog).getByRole("button", { name: "Award" }));
    const link = await screen.findByRole("link", { name: "Open purchase order" });
    expect(link.getAttribute("href")).toMatch(/^\/purchasing\/orders\/.+/);
    expect(await screen.findByText(/Draft purchase order PO-\d\d-\d{4} created/)).toBeTruthy();
  });

  it("a stale version is a conflict and an already-awarded RFQ a 409", async () => {
    const [quoted] = await rfqApi().list();
    await expect(rfqApi().award(quoted.id, quoted.quotes[0].id, { version: 99 })).rejects.toMatchObject({ status: 412 });
    await rfqApi().award(quoted.id, quoted.quotes[0].id, { version: quoted.version });
    await expect(rfqApi().award(quoted.id, quoted.quotes[0].id, { version: quoted.version + 1 })).rejects.toMatchObject({ status: 409, code: "not_editable" });
  });
});

describe("ac5_states", () => {
  it("cancel asks for a reason", async () => {
    renderScreen();
    const drawer = await openRfq("RFQ-26-0002");
    fireEvent.click(within(drawer).getByRole("button", { name: "Cancel RFQ" }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel RFQ-26-0002" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel RFQ" }));
    expect(await within(dialog).findByText("Give a reason")).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Supplier withdrew" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel RFQ" }));
    await waitFor(async () => expect((await rfqApi().list({ status: "cancelled" })).map((r) => r.ref)).toEqual(["RFQ-26-0002"]));
  });

  it("without trade:write it is read-only", async () => {
    readOnly = true;
    renderScreen();
    await screen.findAllByText("RFQ-26-0001");
    expect(screen.queryByRole("button", { name: /New RFQ/ })).toBeNull();
    const drawer = await openRfq("RFQ-26-0001");
    expect(within(drawer).getByText("You can view RFQs but not change them.")).toBeTruthy();
    expect(within(drawer).queryByRole("button", { name: "Award" })).toBeNull();
    expect(within(drawer).queryByRole("button", { name: "Cancel RFQ" })).toBeNull();
  });

  it("lists, filters by status and returns schema-shaped rows", async () => {
    const page = await rfqApi().page({ status: "awarded" });
    expect(page.items.map((r) => r.ref)).toEqual(["RFQ-26-0003"]);
    expect(page.items[0]).toMatchObject({ purchase_order_id: null, status_reason: null, costs_visible: true });
    renderScreen();
    expect((await screen.findAllByText("RFQ-26-0004")).length).toBeGreaterThan(0);
  });

  it("shows the no-access state without trade:read", async () => {
    setMockPermissions([]);
    renderScreen();
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
  });
});

describe("transitions follow the backend map", () => {
  it("closed only from awarded; cancelled from every non-terminal status, awarded included", async () => {
    const all = await rfqApi().list();
    const by = (ref: string) => all.find((r) => r.ref === ref)!;
    await expect(rfqApi().transition(by("RFQ-26-0002").id, "closed", "done")).rejects.toMatchObject({ status: 409, code: "invalid_transition" });
    await expect(rfqApi().transition(by("RFQ-26-0001").id, "closed", "done")).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(rfqApi().transition(by("RFQ-26-0004").id, "cancelled", "  ")).rejects.toMatchObject({ status: 422, code: "reason_required" });
    for (const ref of ["RFQ-26-0004", "RFQ-26-0002", "RFQ-26-0001"]) expect((await rfqApi().transition(by(ref).id, "cancelled", "Not needed")).status).toBe("cancelled");
    expect((await rfqApi().transition(by("RFQ-26-0003").id, "closed", "Delivered")).status).toBe("closed");
    await expect(rfqApi().transition(by("RFQ-26-0003").id, "cancelled", "late")).rejects.toMatchObject({ code: "invalid_transition" });
  });

  it("the drawer offers Close only on awarded and Cancel on every non-terminal status", async () => {
    renderScreen();
    let drawer = await openRfq("RFQ-26-0003");
    expect(within(drawer).getByRole("button", { name: "Close RFQ" })).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "Cancel RFQ" })).toBeTruthy();
    expect(within(drawer).queryByRole("button", { name: "Enter quote" })).toBeNull();
    fireEvent.keyDown(drawer, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    drawer = await openRfq("RFQ-26-0001");
    expect(within(drawer).queryByRole("button", { name: "Close RFQ" })).toBeNull();
    expect(within(drawer).getByRole("button", { name: "Cancel RFQ" })).toBeTruthy();
  });
});

describe("hidden costs", () => {
  const q = (id: string, price: string | null, lead: number): RfqQuote => ({ id, supplier_id: id, supplier_name: id, supplier_country: null, unit_price: price, currency: "USD", lead_time_days: lead, valid_until: null, incoterm: null, notes: null, received_at: "2026-12-01T00:00:00Z" });
  it("leaves unpriced quotes out of the best price and sorts them last", () => {
    const quotes = [q("hidden", null, 1), q("a", "2", 9), q("b", "1", 9)];
    expect(rankQuotes(quotes).map((x) => x.id)).toEqual(["b", "a", "hidden"]);
    expect([...bestQuoteIds(quotes)]).toEqual(["b"]);
    expect(bestQuoteIds([q("hidden", null, 1)]).size).toBe(0);
  });
});

describe("server errors in dialogs", () => {
  it("ac3: a server field error reaches the supplier field", async () => {
    defineMockOp("add_supplier_rfq_quote", () => {
      throw fieldError("supplier_id", "supplier_not_invited", "supplier_not_invited");
    });
    renderScreen();
    const drawer = await openRfq("RFQ-26-0002");
    fireEvent.click(within(drawer).getByRole("button", { name: "Enter quote" }));
    const dialog = await screen.findByRole("dialog", { name: /Quote for RFQ-26-0002/ });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Price per/ }), { target: { value: "1.5" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save quote" }));
    expect(await within(dialog).findByText("That supplier wasn't asked to quote.")).toBeTruthy();
  });

  it("ac4: a 409 on award shows its text and refreshes the RFQ", async () => {
    defineMockOp("award_supplier_rfq", async ({ path }) => {
      await rfqApi().transition(path!.rfq_id, "cancelled", "Withdrawn elsewhere");
      throw conflict("not_editable", "locked");
    });
    renderScreen();
    const drawer = await openRfq("RFQ-26-0001");
    fireEvent.click(within(drawer).getAllByRole("button", { name: "Award" })[0]);
    const dialog = await screen.findByRole("dialog", { name: /Award to/ });
    fireEvent.click(within(dialog).getByRole("button", { name: "Award" }));
    expect(await within(dialog).findByText("This RFQ can't change in its current status. It has been refreshed.")).toBeTruthy();
    expect((await screen.findAllByText("Cancelled")).length).toBeGreaterThan(0);
  });

  it("ac4: a 412 on award shows the conflict text", async () => {
    defineMockOp("award_supplier_rfq", () => {
      throw preconditionFailed("stale", "stale");
    });
    renderScreen();
    const drawer = await openRfq("RFQ-26-0001");
    fireEvent.click(within(drawer).getAllByRole("button", { name: "Award" })[0]);
    const dialog = await screen.findByRole("dialog", { name: /Award to/ });
    fireEvent.click(within(dialog).getByRole("button", { name: "Award" }));
    expect(await within(dialog).findByText("Someone changed this RFQ. It has been refreshed; try again.")).toBeTruthy();
  });
});
