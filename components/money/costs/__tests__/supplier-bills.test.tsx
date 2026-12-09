import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockMe } from "@/lib/api/me/mock";
import { resetSupplierBillMock, supplierBillsApi, type SupplierBillDetail } from "@/lib/api/supplier-bills";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import { SupplierBillsScreen } from "../supplier-bills-screen";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/costs",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => search,
}));

// jsdom has no layout width: show every column.
vi.mock("../../shared", async (orig) => ({ ...(await orig<typeof import("../../shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));

type Req = { method: string; path: string; query: URLSearchParams; body: unknown; headers: Headers };
type Route = (r: Req) => Response | undefined;
let requests: Req[] = [];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

/** Bills from the mock, then the screen in http mode against a stubbed backend (every request recorded). */
async function serve(persona: DemoSubject, opts: { route?: Route; bills?: SupplierBillDetail[] } = {}) {
  setApiMode("mock");
  setCurrentDemo(persona);
  const me = mockMe();
  const bills = opts.bills ?? (await Promise.all((await supplierBillsApi.list()).items.map((b) => supplierBillsApi.get(b.id))));
  requests = [];
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const path = url.pathname.replace(/^.*\/api\/v1/, "");
      const r: Req = { method: init.method ?? "GET", path, query: url.searchParams, body: init.body === undefined ? undefined : JSON.parse(String(init.body)), headers: new Headers(init.headers) };
      requests.push(r);
      const custom = opts.route?.(r);
      if (custom) return custom;
      if (path === "/me") return json(me);
      if (path === "/parties") return json({ items: [], next_cursor: null });
      if (r.method === "GET" && path === "/vendor-bills") return json({ items: bills.map(({ lines: _l, ...b }) => (void _l, b)), next_cursor: null });
      const one = /^\/vendor-bills\/([^/]+)(\/match|\/transitions)?$/.exec(path);
      if (one) {
        const b = bills.find((x) => x.id === one[1])!;
        if (!one[2]) return json(b);
        const body = r.body as { to?: string; reason?: string } | undefined;
        return json(one[2] === "/transitions" ? { ...b, status: body?.to, version: b.version + 1 } : { ...b, version: b.version + 1 });
      }
      return json({ title: "Not found", status: 404 }, 404);
    }),
  );
  return bills;
}

const render = () => renderWithProviders(<SupplierBillsScreen meta={null} />);
const calls = (method: string, re: RegExp) => requests.filter((r) => r.method === method && re.test(r.path));

beforeEach(() => {
  resetSupplierBillMock();
  search = new URLSearchParams();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("CST-01 Supplier bills segment (AC1)", () => {
  it("ac1_lists_supplier_bills_from_list_vendor_bills_with_ref_bill_no_po_total_settled_match_and_status", async () => {
    const bills = await serve("demo_owner");
    render();
    await screen.findByText("NB-8812");
    const list = calls("GET", /^\/vendor-bills$/)[0];
    expect(list.query.get("kind")).toBe("goods");
    const row = screen.getByText("NB-8812").closest<HTMLElement>("[role=row]")!;
    const first = bills.find((b) => b.supplier_bill_number === "NB-8812")!;
    expect(within(row).getByText(first.ref)).toBeTruthy();
    expect(within(row).getByText(first.purchase_order_ref!)).toBeTruthy();
    expect(within(row).getByText("Matched")).toBeTruthy();
    expect(within(row).getByText("Approved")).toBeTruthy();
    expect(within(row).getByText(/6,850\.00/)).toBeTruthy();
    // The mismatch bill reads as one.
    const bad = screen.getByText("CW-2291").closest<HTMLElement>("[role=row]")!;
    expect(within(bad).getByText("Mismatch")).toBeTruthy();
    expect(within(bad).getByText("Draft")).toBeTruthy();
  });

  it("ac1_filters_go_to_the_api_as_status_match_status_supplier_and_due_by", async () => {
    await serve("demo_owner");
    search = new URLSearchParams("f=status:in:draft,approved&f=match:in:mismatch&f=supplier:in:pty_1&f=due:between:2026-12-01,2026-12-31");
    render();
    await waitFor(() => expect(calls("GET", /^\/vendor-bills$/).length).toBeGreaterThan(0));
    const q = calls("GET", /^\/vendor-bills$/).at(-1)!.query;
    expect(q.get("kind")).toBe("goods");
    expect(q.getAll("status")).toEqual(["draft", "approved"]);
    expect(q.getAll("match_status")).toEqual(["mismatch"]);
    expect(q.get("supplier_id")).toBe("pty_1");
    expect(q.get("due_by")).toBe("2026-12-31");
  });

  it("ac1_empty_state", async () => {
    await serve("demo_owner", { bills: [] });
    render();
    expect(await screen.findByText("No supplier bills yet")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add supplier bill" }).length).toBeGreaterThan(0);
  });

  it("ac1_error_state_offers_retry", async () => {
    await serve("demo_owner", { route: (r) => (r.path === "/vendor-bills" ? json({ title: "Boom", status: 500 }, 500) : undefined) });
    render();
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeTruthy();
  });

  it("ac1_no_access_is_a_forbidden_panel", async () => {
    await serve("demo_owner", { route: (r) => (r.path === "/vendor-bills" ? json({ title: "Forbidden", status: 403, code: "forbidden" }, 403) : undefined) });
    render();
    expect(await screen.findByText(/don.t have access|no access|permission/i)).toBeTruthy();
  });
});

describe("CST-02 Supplier bill (AC3)", () => {
  it("ac3_rematch_calls_match_vendor_bill_and_lists_the_issues_with_their_labels", async () => {
    const bills = await serve("demo_owner");
    const bad = bills.find((b) => b.supplier_bill_number === "CW-2291")!;
    search = new URLSearchParams(`id=${bad.id}`);
    render();
    const drawer = await screen.findByRole("dialog", { name: new RegExp(bad.ref) });
    for (const i of bad.issues) expect((await within(drawer).findAllByText(i.label)).length).toBeGreaterThan(0);
    fireEvent.click(within(drawer).getByRole("button", { name: "Re-match" }));
    await waitFor(() => expect(calls("POST", /\/match$/)).toHaveLength(1));
    expect(calls("POST", /\/match$/)[0].headers.get("if-match")).toBe(`W/"${bad.version}"`);
  });

  it("ac3_approve_calls_transition_vendor_bill_to_approved", async () => {
    const bills = await serve("demo_owner");
    const ok = bills.find((b) => b.supplier_bill_number === "KS-0457")!;
    search = new URLSearchParams(`id=${ok.id}`);
    render();
    const drawer = await screen.findByRole("dialog", { name: new RegExp(ok.ref) });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(calls("POST", /\/transitions$/)).toHaveLength(1));
    expect(calls("POST", /\/transitions$/)[0].body).toEqual({ to: "approved", reason: null });
  });

  it("ac3_approving_a_mismatch_needs_a_reason", async () => {
    const bills = await serve("demo_owner");
    const bad = bills.find((b) => b.supplier_bill_number === "CW-2291")!;
    search = new URLSearchParams(`id=${bad.id}`);
    render();
    const drawer = await screen.findByRole("dialog", { name: new RegExp(bad.ref) });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Approve anyway" }));
    const dialog = await screen.findByRole("dialog", { name: /Approve .* despite the mismatch/ });
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve anyway" }));
    expect(await within(dialog).findByText("Give a reason.")).toBeTruthy();
    expect(calls("POST", /\/transitions$/)).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Supplier agreed a price rise" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve anyway" }));
    await waitFor(() => expect(calls("POST", /\/transitions$/)).toHaveLength(1));
    expect(calls("POST", /\/transitions$/)[0].body).toEqual({ to: "approved", reason: "Supplier agreed a price rise" });
  });

  it("ac3_cancel_requires_a_reason_then_calls_transition_vendor_bill", async () => {
    const bills = await serve("demo_owner");
    const ok = bills.find((b) => b.supplier_bill_number === "KS-0457")!;
    search = new URLSearchParams(`id=${ok.id}`);
    render();
    const drawer = await screen.findByRole("dialog", { name: new RegExp(ok.ref) });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Cancel bill" }));
    const dialog = await screen.findByRole("dialog", { name: `Cancel ${ok.ref}` });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel bill" }));
    expect(await within(dialog).findByText("Give a reason.")).toBeTruthy();
    expect(calls("POST", /\/transitions$/)).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Ordered twice" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel bill" }));
    await waitFor(() => expect(calls("POST", /\/transitions$/)).toHaveLength(1));
    expect(calls("POST", /\/transitions$/)[0].body).toEqual({ to: "cancelled", reason: "Ordered twice" });
  });
});

describe("Hidden amounts (AC6)", () => {
  it("ac6_a_role_without_cost_visibility_reads_hidden_for_your_role_on_the_list", async () => {
    await serve("demo_owner", { route: (r) => (r.path === "/vendor-bills" ? json({ title: "Forbidden", status: 403, code: "costs_hidden" }, 403) : undefined) });
    render();
    expect(await screen.findByText("Hidden for your role")).toBeTruthy();
    expect(screen.queryByText("NB-8812")).toBeNull();
  });

  it("ac6_amounts_the_api_leaves_null_read_hidden_for_your_role_in_the_drawer", async () => {
    const bills = await serve("demo_owner");
    const hiddenBills = bills.map((b) => ({ ...b, total_amount: null, outstanding_amount: null, settled_amount: null })) as unknown as SupplierBillDetail[];
    await serve("demo_owner", { bills: hiddenBills });
    search = new URLSearchParams(`id=${hiddenBills[0].id}`);
    render();
    const drawer = await screen.findByRole("dialog", { name: new RegExp(hiddenBills[0].ref) });
    expect((await within(drawer).findAllByText("Hidden for your role")).length).toBeGreaterThan(0);
  });
});

describe("Review fixes", () => {
  it("issue_severity_uses_the_backends_values_and_tones", async () => {
    const bills = await serve("demo_owner");
    const b = bills.find((x) => x.supplier_bill_number === "KS-0457")!;
    const issues = [
      { code: "price_over", label: "Price above the order", severity: "mismatch", detail: {} },
      { code: "qty_within", label: "Quantity within tolerance", severity: "within_tolerance", detail: {} },
      { code: "price_under", label: "Price below the order", severity: "info", detail: {} },
    ];
    await serve("demo_owner", { bills: [{ ...b, issues }] as unknown as SupplierBillDetail[] });
    search = new URLSearchParams(`id=${b.id}`);
    render();
    const drawer = await screen.findByRole("dialog", { name: new RegExp(b.ref) });
    const cls = async (label: string) => (await within(drawer).findAllByText(label))[0].className;
    expect(await cls("Price above the order")).toContain("block");
    expect(await cls("Quantity within tolerance")).toContain("warn");
    const info = await cls("Price below the order");
    expect(info).not.toContain("block");
    expect(info).not.toContain("warn");
  });

  it("approve_that_comes_back_409_bill_mismatch_refetches_and_asks_for_a_reason", async () => {
    const bills = await serve("demo_owner");
    const ok = bills.find((x) => x.supplier_bill_number === "KS-0457")!;
    let mismatched = false;
    const bad = { ...bills.find((x) => x.supplier_bill_number === "CW-2291")!, id: ok.id, version: ok.version + 1 };
    await serve("demo_owner", {
      bills: [ok],
      route: (r) => {
        if (r.method === "POST" && r.path.endsWith("/transitions") && !(r.body as { reason?: string }).reason) {
          mismatched = true;
          return json({ title: "Conflict", status: 409, code: "bill_mismatch", detail: "No match" }, 409);
        }
        if (r.method === "GET" && r.path === `/vendor-bills/${ok.id}` && mismatched) return json(bad);
        return undefined;
      },
    });
    search = new URLSearchParams(`id=${ok.id}`);
    render();
    const drawer = await screen.findByRole("dialog", { name: new RegExp(ok.ref) });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Approve" }));
    await screen.findByRole("dialog", { name: /despite the mismatch/ });
    expect(calls("GET", new RegExp(`^/vendor-bills/${ok.id}$`)).length).toBeGreaterThan(1);
  });

  it("expected_amount_reads_as_money", async () => {
    const bills = await serve("demo_owner");
    const b = bills.find((x) => x.supplier_bill_number === "CW-2291")!;
    search = new URLSearchParams(`id=${b.id}`);
    render();
    const drawer = await screen.findByRole("dialog", { name: new RegExp(b.ref) });
    expect((await within(drawer).findAllByText(/Order says .*[0-9],[0-9]/)).length).toBeGreaterThan(0);
  });
});
