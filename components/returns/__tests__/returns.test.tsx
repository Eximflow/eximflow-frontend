import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import * as ops from "@/lib/api/core/ops";
import { callOp } from "@/lib/api/core/ops";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { resetReturnsMock } from "@/lib/api/returns";
import { sid, uid } from "@/lib/api/shipments/mock/ids";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setTokenSource } from "@/lib/auth/token";
import "@/lib/api/shipments"; // registers the shipments mock the returns mock reads
import { ReturnGoodsDrawer } from "../return-drawer";
import { ReturnScreen } from "../return-screen";
import { ReturnsScreen } from "../returns-screen";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/returns",
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));

let client: QueryClient;
function renderIt(node: ReactNode) {
  client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(node, { wrapper: Wrapper });
}

const SHIPPED_ID = sid("sh", 13); // EXP-0412: 40 drums of dye, 1000 KGM; seeded return RET-26-0003 already took 400 KGM
const OPEN_CREDIT = uid("return:3"); // open, credit note, goods come back
const AGREED_REPLACEMENT = uid("return:2"); // agreed, replacement, nothing comes back
const IN_TRANSIT = uid("return:1"); // in transit, with re-import IMP-0031

beforeEach(() => {
  setApiMode("mock");
  resetReturnsMock();
  setCurrentDemo("demo_owner");
  nav.query = "";
  nav.push.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

const shipment = () => callOp("get_shipment", { path: { shipment_id: SHIPPED_ID } });
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code);
const physicalReturn = (resolution: "replacement" | "credit_note" = "replacement") =>
  shipment().then((s) =>
    callOp("create_return", {
      body: { shipment_id: s.id, buyer_id: s.customer_id, resolution, physical_return: true, lines: [{ shipment_line_id: s.lines[0].id, quantity: "10", unit: s.lines[0].quantity_unit, reason: "damage" }] },
    }),
  );

describe("AC1 return goods from a shipment", () => {
  it("shows each line with what is still returnable, then creates the return and opens its record", async () => {
    const s = await shipment();
    renderIt(<ReturnGoodsDrawer shipment={s} open onClose={vi.fn()} />);
    const line = await screen.findByRole("checkbox", { name: /Reactive Red 195/ });
    // 1000 KGM shipped, 400 already returned by RET-26-0003
    expect(await screen.findByText(/Shipped 1000 KGM · returnable 600/)).toBeInTheDocument();
    fireEvent.click(line);
    fireEvent.change(await screen.findByLabelText(/^Quantity/), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("combobox", { name: /^Reason/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Damage" }));
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: "Drums dented" } });
    fireEvent.click(screen.getByRole("switch", { name: /Goods come back/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open return" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    const made = (await callOp("list_returns", { query: { shipment_id: SHIPPED_ID } })).items.find((r) => r.ref === "RET-26-0004")!;
    expect(nav.push).toHaveBeenCalledWith(`/returns/${made.id}`);
    expect(made).toMatchObject({ status: "open", resolution: "credit_note", physical_return: true });
    expect(made.lines[0]).toMatchObject({ quantity: "25", unit: "KGM", reason: "damage", note: "Drums dented" });
  });

  it("refuses more than is returnable, and puts the server's quantity_exceeds_shipped on the line", async () => {
    const s = await shipment();
    renderIt(<ReturnGoodsDrawer shipment={s} open onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: /Reactive Red 195/ }));
    fireEvent.change(await screen.findByLabelText(/^Quantity/), { target: { value: "700" } });
    fireEvent.click(screen.getByRole("button", { name: "Open return" }));
    expect(await screen.findByText("Only 600 KGM can still come back.")).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();

    // Someone returns 500 more after this drawer loaded: the server says 100 are left.
    await callOp("create_return", { body: { shipment_id: s.id, buyer_id: s.customer_id, resolution: "repair", physical_return: false, lines: [{ shipment_line_id: s.lines[0].id, quantity: "500", unit: "KGM", reason: "quality" }] } });
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "550" } });
    fireEvent.click(screen.getByRole("button", { name: "Open return" }));
    expect(await screen.findByText("Only 100 KGM can still come back.")).toBeInTheDocument();
  });

  it("sends an Idempotency-Key with the create (http mode)", async () => {
    const s = await shipment();
    setApiMode("http");
    const release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    const seen: { url: string; method: string; key: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const method = init.method ?? "GET";
        seen.push({ url, method, key: new Headers(init.headers).get("Idempotency-Key") });
        const body = method === "POST" ? { id: "r-1", ref: "RET-26-0009" } : { items: [], next_cursor: null };
        return new Response(JSON.stringify(body), { status: method === "POST" ? 201 : 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    renderIt(<ReturnGoodsDrawer shipment={s} open onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: /Reactive Red 195/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Open return" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/returns/r-1"));
    const post = seen.find((c) => c.method === "POST" && c.url.endsWith("/returns"))!;
    expect(post.key).toMatch(/\S{8,}/);
    release();
    vi.unstubAllGlobals();
  });
});

const withInvoice = (id: string, version: number) => callOp("update_return", { path: { return_id: id }, body: { invoice_id: uid("invoice:1") }, ifMatch: `W/"${version}"` });

describe("AC2 agree a credit-note return", () => {
  it("books the credit note and shows its number as a link to the invoice", async () => {
    await withInvoice(OPEN_CREDIT, 1);
    renderIt(<ReturnScreen id={OPEN_CREDIT} />);
    await screen.findByText("RET-26-0003");
    fireEvent.click(screen.getByRole("button", { name: "Agree" }));
    expect(await screen.findByText("Credit note CN-26-0008 created")).toBeInTheDocument();
    const link = await screen.findByRole("link", { name: "CN-26-0008" });
    expect(link).toHaveAttribute("href", `/payments/invoices/${uid("invoice:1")}`);
    expect(screen.getByText("Agreed")).toBeInTheDocument();
  });

  it("says so when no invoice is linked yet (the server's credit_note_not_possible)", async () => {
    renderIt(<ReturnScreen id={OPEN_CREDIT} />);
    await screen.findByText("RET-26-0003");
    fireEvent.click(screen.getByRole("button", { name: "Agree" }));
    expect(await screen.findByText(/Link the invoice first/)).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
  });

  it("without finance:write the Agree action is disabled and says why", async () => {
    setCurrentDemo("demo_sales");
    renderIt(<ReturnScreen id={OPEN_CREDIT} />);
    const agree = await screen.findByRole("button", { name: "Agree" });
    expect(agree).toBeDisabled();
    expect(agree).toHaveAttribute("title", expect.stringMatching(/needs finance access/));
    expect(screen.getAllByText(/Agreeing a credit note needs finance access/).length).toBeGreaterThan(0);
  });

  it("the mock enforces the same rule as the API (403 permission_denied)", async () => {
    setCurrentDemo("demo_sales");
    expect(await code(callOp("agree_return", { path: { return_id: OPEN_CREDIT }, ifMatch: 'W/"1"' }))).toBe("permission_denied");
  });
});

describe("AC3 re-import shipment", () => {
  it("is offered only for goods that come back, creates the shipment and links it", async () => {
    // nothing comes back on the agreed replacement return
    const first = renderIt(<ReturnScreen id={AGREED_REPLACEMENT} />);
    await screen.findByText("RET-26-0002");
    expect(screen.queryByRole("button", { name: "Create re-import shipment" })).not.toBeInTheDocument();
    expect(screen.queryByText("Re-import shipment")).not.toBeInTheDocument();
    first.unmount();

    const made = await physicalReturn();
    await callOp("agree_return", { path: { return_id: made.id }, ifMatch: 'W/"1"' });
    renderIt(<ReturnScreen id={made.id} />);
    await screen.findByText(made.ref);
    fireEvent.click(await screen.findByRole("button", { name: "Create re-import shipment" }));
    expect(await screen.findByText(/Re-import shipment IMP-0032 created/)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "IMP-0032" })).toHaveAttribute("href", "/shipments/IMP-0032");
    expect(screen.queryByRole("button", { name: "Create re-import shipment" })).not.toBeInTheDocument();
  });

  it("an open return can't create one yet (reimport_not_agreed) and a second one is refused (reimport_exists)", async () => {
    const made = await physicalReturn();
    expect(await code(callOp("create_reimport_shipment", { path: { return_id: made.id }, ifMatch: 'W/"1"' }))).toBe("reimport_not_agreed");
    expect(await code(callOp("create_reimport_shipment", { path: { return_id: IN_TRANSIT }, ifMatch: 'W/"4"' }))).toBe("reimport_exists");
    expect(await code(callOp("create_reimport_shipment", { path: { return_id: AGREED_REPLACEMENT }, ifMatch: 'W/"2"' }))).toBe("reimport_not_applicable");
  });

  it("an in-transit return already shows its re-import shipment", async () => {
    renderIt(<ReturnScreen id={IN_TRANSIT} />);
    expect(await screen.findByRole("link", { name: "IMP-0031" })).toHaveAttribute("href", "/shipments/IMP-0031");
    expect(screen.queryByRole("button", { name: "Create re-import shipment" })).not.toBeInTheDocument();
  });
});

describe("AC4 transitions follow the server", () => {
  it("moves a physical return in transit, received and closed", async () => {
    renderIt(<ReturnScreen id={IN_TRANSIT} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark received" }));
    expect(await screen.findByText("Return received")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Close return" }));
    await waitFor(() => expect(screen.getByText("Closed")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Close return" })).not.toBeInTheDocument();
  });

  it("shows the server's notice for a move it refuses", async () => {
    renderIt(<ReturnScreen id={IN_TRANSIT} />);
    const next = await screen.findByRole("button", { name: "Mark received" });
    const real = ops.callOpLoose;
    vi.spyOn(ops, "callOpLoose").mockImplementation(((id: never, init: never) =>
      id === ("transition_return" as never) ? Promise.reject(mockError(409, "A return that is cancelled can’t be moved to received.", { code: "transition_not_allowed" })) : real(id, init)) as typeof ops.callOpLoose);
    fireEvent.click(next);
    expect(await screen.findByText(/can’t be moved to received/)).toBeInTheDocument();
  });

  it("cancelling asks for a reason, and sends it", async () => {
    renderIt(<ReturnScreen id={AGREED_REPLACEMENT} />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel return" }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this return?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel return" }));
    expect(await within(dialog).findByText("Say why you are cancelling this return.")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Why is it cancelled/), { target: { value: "Buyer accepted a discount" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel return" }));
    await waitFor(() => expect(screen.getByText("Cancelled")).toBeInTheDocument());
    expect((await callOp("get_return", { path: { return_id: AGREED_REPLACEMENT } })).status_reason).toBe("Buyer accepted a discount");
  });

  it("a stale version (412) shows the conflict state with Reload", async () => {
    renderIt(<ReturnScreen id={OPEN_CREDIT} />);
    const agree = await screen.findByRole("button", { name: "Agree" });
    await withInvoice(OPEN_CREDIT, 1); // someone else linked the invoice after this screen loaded
    fireEvent.click(agree);
    expect(await screen.findByText("Changed by someone else")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByText("Changed by someone else")).not.toBeInTheDocument());
    fireEvent.click(await screen.findByRole("button", { name: "Agree" }));
    expect(await screen.findByText(/Credit note CN-26-\d+ created/)).toBeInTheDocument();
  });
});

describe("AC5 list, filters and states", () => {
  it("lists the returns with buyer, shipment, resolution and status", async () => {
    renderIt(<ReturnsScreen />);
    const table = await screen.findByRole("table", { name: "Returns" });
    const row = (await within(table).findByText("RET-26-0003")).closest('[role="row"]') as HTMLElement;
    expect(row).toHaveTextContent("EXP-0412");
    expect(row).toHaveTextContent("Credit note");
    expect(row).toHaveTextContent("Open");
    expect(within(table).getByText("RET-26-0002").closest('[role="row"]')).toHaveTextContent("Agreed");
    expect(within(table).getByText("RET-26-0001").closest('[role="row"]')).toHaveTextContent("In transit");
  });

  it("filters by status from the URL", async () => {
    nav.query = "f=status:in:agreed";
    renderIt(<ReturnsScreen />);
    const table = await screen.findByRole("table", { name: "Returns" });
    await within(table).findByText("RET-26-0002");
    expect(within(table).queryByText("RET-26-0003")).not.toBeInTheDocument();
    expect(within(table).queryByText("RET-26-0001")).not.toBeInTheDocument();
  });

  it("filters by buyer and by shipment from the URL", async () => {
    nav.query = `f=buyer:in:${encodeURIComponent((await callOp("get_return", { path: { return_id: IN_TRANSIT } })).buyer_id)}`;
    renderIt(<ReturnsScreen />);
    const table = await screen.findByRole("table", { name: "Returns" });
    await within(table).findByText("RET-26-0001");
    expect(within(table).queryByText("RET-26-0002")).not.toBeInTheDocument();
    expect(within(table).queryByText("RET-26-0003")).not.toBeInTheDocument();
  });

  it("the mock list takes the server's status, buyer and shipment filters", async () => {
    expect((await callOp("list_returns", { query: { status: "open" } })).items.map((r) => r.ref)).toEqual(["RET-26-0003"]);
    expect((await callOp("list_returns", { query: { shipment_id: SHIPPED_ID } })).items.map((r) => r.ref)).toEqual(["RET-26-0003"]);
    expect((await callOp("list_returns", { query: { buyer_id: (await callOp("get_return", { path: { return_id: AGREED_REPLACEMENT } })).buyer_id } })).items.map((r) => r.ref)).toEqual(["RET-26-0002"]);
  });

  it("shows the empty, error and no-access states", async () => {
    const real = ops.callOpLoose;
    const spy = vi.spyOn(ops, "callOpLoose");
    spy.mockImplementation(((id: never, init: never) => (id === ("list_returns" as never) ? Promise.resolve({ items: [], next_cursor: null }) : real(id, init))) as typeof ops.callOpLoose);
    const a = renderIt(<ReturnsScreen />);
    expect(await screen.findByText("No returns yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open shipments" })).toHaveAttribute("href", "/shipments");
    a.unmount();

    spy.mockImplementation(((id: never, init: never) => (id === ("list_returns" as never) ? Promise.reject(mockError(500, "boom")) : real(id, init))) as typeof ops.callOpLoose);
    const b = renderIt(<ReturnsScreen />);
    expect(await screen.findByRole("button", { name: /Try again|Retry/ })).toBeInTheDocument();
    b.unmount();

    spy.mockImplementation(((id: never, init: never) => (id === ("list_returns" as never) ? Promise.reject(mockError(403, "No access", { code: "forbidden" })) : real(id, init))) as typeof ops.callOpLoose);
    renderIt(<ReturnsScreen />);
    expect(await screen.findByText(/don.t have access|no access|isn.t available to your role|can.t/i)).toBeInTheDocument();
  });

  it("the record an unknown return is a not-found state", async () => {
    renderIt(<ReturnScreen id="no-such-return" />);
    expect(await screen.findByText("This record doesn't exist")).toBeInTheDocument();
    expect(screen.getByText("We couldn't find that return.")).toBeInTheDocument();
  });
});
