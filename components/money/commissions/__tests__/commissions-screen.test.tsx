import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import type { Schema } from "@/lib/api/core/typed";
import { mockMe } from "@/lib/api/me/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { CommissionsScreen } from "../commissions-screen";

// #144 AGT-02 Commissions payable on the real /commissions API, against a stubbed backend.

let search = new URLSearchParams();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/commissions",
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => search,
}));
// jsdom has no layout width: show every column.
vi.mock("../../shared", async (orig) => ({ ...(await orig<typeof import("../../shared")>()), useFittedColumns: <T,>(columns: T[], drop: readonly string[], selectable?: boolean) => {
    fitCalls.push({ drop: [...drop], selectable });
    return columns;
  } }));
const fitCalls: { drop: string[]; selectable?: boolean }[] = [];

type Accrual = Schema<"CommissionAccrualRead">;
type Req = { method: string; path: string; query: URLSearchParams; body: Record<string, unknown> | undefined; headers: Headers };
let requests: Req[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });
const calls = (method: string, path: string) => requests.filter((r) => r.method === method && r.path === path);

const GULF = "00000000-0000-4000-8000-0000000000a1";
const NILE = "00000000-0000-4000-8000-0000000000a2";
const accrual = (n: number, over: Partial<Accrual> = {}): Accrual => ({
  id: `00000000-0000-4000-8000-00000000c${String(n).padStart(3, "0")}`,
  agent_id: GULF,
  agent_name: "Gulf Trade Representatives Synthetic",
  agreement_id: "00000000-0000-4000-8000-0000000000b1",
  amount: "475.0000",
  basis_amount: "9500.0000",
  costs_visible: true,
  created_at: `2026-12-0${n}T04:00:00Z`,
  currency: "USD",
  invoice_id: `00000000-0000-4000-8000-00000000d${String(n).padStart(3, "0")}`,
  invoice_number: `INV-26-010${n}`,
  order_ref: `SO-26-004${n}`,
  outgoing_payment_id: null,
  sales_order_id: `00000000-0000-4000-8000-00000000e${String(n).padStart(3, "0")}`,
  source_event: "payment_allocated",
  status: "accrued",
  ...over,
});
const summaryRow = (over: Partial<Schema<"CommissionSummaryRow">> = {}): Schema<"CommissionSummaryRow"> => ({
  agent_id: GULF,
  agent_name: "Gulf Trade Representatives Synthetic",
  currency: "USD",
  accrued: "950.0000",
  in_settlement: "0.0000",
  settled: "1425.0000",
  costs_visible: true,
  ...over,
});

const OWED = [accrual(1), accrual(2)];
let items: Accrual[] = [];
let summary: Schema<"CommissionSummaryRow">[] = [];
let statefulSummary = false;
let override: ((r: Req) => Response | undefined) | null = null;

function serve(rows: Accrual[] = OWED, sums: Schema<"CommissionSummaryRow">[] = [summaryRow()], custom: ((r: Req) => Response | undefined) | null = null) {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  const me = mockMe();
  items = rows.map((r) => ({ ...r }));
  summary = sums;
  override = custom;
  statefulSummary = false;
  requests = [];
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const r: Req = { method: init.method ?? "GET", path: url.pathname.replace(/^.*\/api\/v1/, ""), query: url.searchParams, body: init.body === undefined ? undefined : JSON.parse(String(init.body)), headers: new Headers(init.headers) };
      requests.push(r);
      const c = override?.(r);
      if (c) return c;
      if (r.path === "/me") return json(me);
      if (r.method === "GET" && r.path === "/commissions") {
        const status = r.query.get("status");
        const agent = r.query.get("agent_id");
        return json({ items: items.filter((i) => (!status || i.status === status) && (!agent || i.agent_id === agent)), next_cursor: null });
      }
      if (r.method === "GET" && r.path === "/commissions/summary") {
        if (statefulSummary) {
          const owedNow = items.filter((i) => i.status === "accrued").reduce((n, i) => n + Number(i.amount), 0);
          const onPayment = items.filter((i) => i.status === "in_settlement").reduce((n, i) => n + Number(i.amount), 0);
          return json([{ ...summary[0], accrued: owedNow.toFixed(4), in_settlement: onPayment.toFixed(4) }]);
        }
        return json(summary);
      }
      if (r.method === "POST" && r.path === "/commissions/settle") {
        const ids = (r.body as { accrual_ids: string[] }).accrual_ids;
        const done = items.filter((i) => ids.includes(i.id)).map((i) => ({ ...i, status: "in_settlement" as const, outgoing_payment_id: "00000000-0000-4000-8000-0000000000f1" }));
        items = items.map((i) => done.find((d) => d.id === i.id) ?? i);
        return json({ outgoing_payment_id: "00000000-0000-4000-8000-0000000000f1", accruals: done }, 201);
      }
      return json({ title: "Not found", status: 404 }, 404);
    }),
  );
}

beforeEach(() => {
  fitCalls.length = 0;
  search = new URLSearchParams();
  push.mockClear();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const render = () => renderWithProviders(<CommissionsScreen />);
const rowOf = (ref: string) => screen.getByText(ref).closest<HTMLElement>("[role=row]")!;
const tick = (ref: string) => userEvent.click(within(rowOf(ref)).getByRole("checkbox"));
const settleButton = () => screen.getByRole("button", { name: "Settle" });

describe("ac1 http: summary and accruals load, filters and paging", () => {
  it("loads the summary cards and the accruals", async () => {
    serve();
    render();
    await screen.findByText("SO-26-0041");
    expect(calls("GET", "/commissions/summary")).toHaveLength(1);
    expect(calls("GET", "/commissions")[0].query.get("limit")).toBe("100");
    const card = screen.getByLabelText("Gulf Trade Representatives Synthetic · USD");
    expect(within(card).getByText(/950\.00/)).toBeTruthy();
    expect(within(card).getByText("In settlement")).toBeTruthy();
    expect(within(card).getByText(/1,425\.00/)).toBeTruthy();
    const row = rowOf("SO-26-0041");
    expect(within(row).getByText("INV-26-0101")).toBeTruthy();
    expect(within(row).getAllByText(/475\.00/).length).toBeGreaterThan(0);
    expect(within(row).getByText("Accrued")).toBeTruthy();
  });

  it("sends the agent and status filters to the API", async () => {
    serve();
    search = new URLSearchParams(`f=rep:in:${GULF}&f=status:in:in_settlement`);
    render();
    await waitFor(() => expect(calls("GET", "/commissions").length).toBeGreaterThan(0));
    const q = calls("GET", "/commissions")[0].query;
    expect(q.get("agent_id")).toBe(GULF);
    expect(q.get("status")).toBe("in_settlement");
  });

  it("pages with the cursor", async () => {
    serve(OWED, [summaryRow()], (r) => (r.method === "GET" && r.path === "/commissions" ? json(r.query.get("cursor") ? { items: [accrual(3)], next_cursor: null } : { items: OWED, next_cursor: "c2" }) : undefined));
    render();
    await screen.findByText("SO-26-0041");
    // The table asks for the next page by itself once the rows fit the viewport.
    await screen.findByText("SO-26-0043");
    expect(calls("GET", "/commissions").some((r) => r.query.get("cursor") === "c2")).toBe(true);
  });
});

describe("ac2_selection_rules", () => {
  const MIXED = [accrual(1), accrual(2), accrual(3, { currency: "EUR", amount: "120.0000" }), accrual(4, { agent_id: NILE, agent_name: "Nile Valley Sales Synthetic" }), accrual(5, { status: "settled" }), accrual(6, { amount: "-475.0000" })];

  it("enables Settle for accrued rows of one agent and currency", async () => {
    serve(MIXED);
    render();
    await screen.findByText("SO-26-0041");
    await tick("SO-26-0041");
    await tick("SO-26-0042");
    expect((settleButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("disables Settle with a reason for a mixed agent, mixed currency, a non-accrued row or a zero total", async () => {
    serve(MIXED);
    render();
    await screen.findByText("SO-26-0041");
    await tick("SO-26-0041");
    await tick("SO-26-0044");
    expect((settleButton() as HTMLButtonElement).disabled).toBe(true);
    expect(settleButton().getAttribute("title")).toBe("Select items of one sales representative at a time.");
    await tick("SO-26-0044");
    await tick("SO-26-0043");
    expect(settleButton().getAttribute("title")).toBe("Select items in one currency at a time.");
    await tick("SO-26-0043");
    await tick("SO-26-0045");
    expect(settleButton().getAttribute("title")).toBe("Only accrued items can be settled. Deselect the others.");
    await tick("SO-26-0045");
    await tick("SO-26-0046");
    expect(settleButton().getAttribute("title")).toBe("These items add up to nothing to pay. Select more items.");
    expect(calls("POST", "/commissions/settle")).toHaveLength(0);
  });

  it("offers no selection without finance:write", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_finance");
    const base = mockMe();
    const readOnly = { ...base, role: "finance", permissions: base.permissions.filter((p: string) => p !== "finance:write") };
    serve(OWED, [summaryRow()], (r) => (r.path === "/me" ? json(readOnly) : undefined));
    render();
    await screen.findByText("SO-26-0041");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });
});

describe("ac3_settle", () => {
  it("settles with an Idempotency-Key, toasts the drafted payment with a link, and the rows read In settlement", async () => {
    serve();
    render();
    await screen.findByText("SO-26-0041");
    await tick("SO-26-0041");
    await tick("SO-26-0042");
    await userEvent.click(settleButton());
    await screen.findByText("Drafted payment to Gulf Trade Representatives Synthetic: USD 950.00");
    const post = calls("POST", "/commissions/settle");
    expect(post).toHaveLength(1);
    expect(post[0].body).toEqual({ accrual_ids: OWED.map((o) => o.id) });
    expect(post[0].headers.get("Idempotency-Key")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "View payments" }));
    expect(push).toHaveBeenCalledWith("/payments");
    await waitFor(() => expect(within(rowOf("SO-26-0041")).getByText("In settlement")).toBeTruthy());
    expect(within(rowOf("SO-26-0042")).getByText("In settlement")).toBeTruthy();
  });

  it("shows the server's refusal and keeps the selection", async () => {
    serve(OWED, [summaryRow()], (r) => (r.method === "POST" && r.path === "/commissions/settle" ? json({ title: "Conflict", status: 409, detail: "Only commission that is owed can be settled. Some of these items are already on a payment, settled or taken back.", details: { code: "accrual_not_settleable" } }, 409) : undefined));
    render();
    await screen.findByText("SO-26-0041");
    await tick("SO-26-0041");
    await userEvent.click(settleButton());
    await screen.findByText(/Only commission that is owed can be settled/);
    expect(screen.getByText("1 selected")).toBeTruthy();
  });
});

describe("ac4_reversals_and_hidden", () => {
  it("shows a reversal negative with its reason", async () => {
    serve([accrual(1, { amount: "-80.0000", currency: "EUR", source_event: "credit_note" })], [summaryRow({ currency: "EUR", accrued: "-80.0000" })]);
    render();
    await screen.findByText("SO-26-0041");
    const row = rowOf("SO-26-0041");
    expect(within(row).getByText(/[-−]80\.00/)).toBeTruthy();
    expect(within(row).getByText("Reversed by credit note on invoice INV-26-0101")).toBeTruthy();
  });

  it("shows Hidden for your role where the amounts are withheld, and cannot settle them", async () => {
    serve([accrual(1, { amount: null, basis_amount: null, costs_visible: false })], [summaryRow({ accrued: null, in_settlement: null, settled: null, costs_visible: false })]);
    render();
    await screen.findByText("SO-26-0041");
    expect(within(rowOf("SO-26-0041")).getAllByText("Hidden for your role").length).toBeGreaterThan(0);
    expect(within(screen.getByLabelText("Gulf Trade Representatives Synthetic · USD")).getAllByText("Hidden for your role")).toHaveLength(3);
    await tick("SO-26-0041");
    expect(settleButton().getAttribute("title")).toBe("Amounts are hidden for your role.");
  });

  it("shows the no-access state on a 403", async () => {
    serve(OWED, [summaryRow()], (r) => (r.method === "GET" && r.path.startsWith("/commissions") ? json({ title: "Forbidden", status: 403, detail: "Your role can't see this.", details: { permission: "finance:read" } }, 403) : undefined));
    render();
    await screen.findByText("You don't have access to this");
    expect(screen.queryByText("SO-26-0041")).toBeNull();
  });
});

describe("ac5_states", () => {
  it("loading shows a skeleton, empty explains itself, errors offer a retry", async () => {
    serve([], []);
    const { unmount } = render();
    expect(screen.getByRole("status", { name: /Loading/ })).toBeTruthy();
    await screen.findByText("No commission yet");
    unmount();

    let fail = true;
    serve(OWED, [summaryRow()], (r) => (fail && r.method === "GET" && r.path === "/commissions" ? json({ title: "Server error", status: 500, detail: "Something broke." }, 500) : undefined));
    render();
    const retry = await screen.findByRole("button", { name: /try again/i });
    fail = false;
    fireEvent.click(retry);
    await screen.findByText("SO-26-0041");
  });
});

describe("ac5 mock mode", () => {
  it("the demo shows the summary and settles two owed items of one representative and currency", async () => {
    resetSetupMocks();
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    render();
    await screen.findByText("INV-26-0101");
    const card = await screen.findByLabelText("Gulf Trade Representatives Synthetic · USD");
    expect(within(card).getByText(/950\.00/)).toBeTruthy();
    expect(within(card).getByText(/1,425\.00/)).toBeTruthy();
    await tick("SO-26-0042");
    await tick("SO-26-0043");
    await userEvent.click(settleButton());
    await screen.findByText("Drafted payment to Gulf Trade Representatives Synthetic: USD 950.00");
    await waitFor(() => expect(within(rowOf("SO-26-0042")).getByText("In settlement")).toBeTruthy());
    const after = screen.getByLabelText("Gulf Trade Representatives Synthetic · USD");
    expect(within(after).getByText(/1,425\.00/)).toBeTruthy();
  });
});

describe("fix round (review of #144)", () => {
  it("settling refreshes the summary cards and the outgoing payments", async () => {
    serve();
    statefulSummary = true;
    const { client } = render();
    const spy = vi.spyOn(client, "invalidateQueries");
    await screen.findByText("SO-26-0041");
    const card = screen.getByRole("listitem", { name: "Gulf Trade Representatives Synthetic · USD" });
    expect(within(card).getByText(/950\.00/)).toBeTruthy();
    await tick("SO-26-0041");
    await tick("SO-26-0042");
    await userEvent.click(settleButton());
    await screen.findByText("Drafted payment to Gulf Trade Representatives Synthetic: USD 950.00");
    await waitFor(() => expect(calls("GET", "/commissions/summary").length).toBeGreaterThan(1));
    await waitFor(() => expect(within(card).getAllByText(/0\.00/).length).toBeGreaterThan(0));
    expect(within(screen.getByTestId(`summary-${GULF}-USD-in_settlement`)).getByText(/950\.00/)).toBeTruthy();
    expect(within(screen.getByTestId(`summary-${GULF}-USD-accrued`)).queryByText(/950\.00/)).toBeNull();
    expect(spy.mock.calls.some(([f]) => JSON.stringify((f as { queryKey: unknown }).queryKey) === JSON.stringify(["outgoing-payments"]))).toBe(true);
  });

  it("fits the table with the representative column and the checkbox column", async () => {
    serve();
    render();
    await screen.findByText("SO-26-0041");
    expect(fitCalls.at(-1)).toEqual({ drop: ["rep", "basis", "created_at"], selectable: true });
  });

  it("a hidden reversal still says why", async () => {
    serve([accrual(1, { amount: null, basis_amount: null, costs_visible: false, source_event: "credit_note" })], [summaryRow({ accrued: null, in_settlement: null, settled: null, costs_visible: false })]);
    render();
    await screen.findByText("SO-26-0041");
    const row = rowOf("SO-26-0041");
    expect(within(row).getAllByText("Hidden for your role").length).toBeGreaterThan(0);
    expect(within(row).getByText("Reversed by credit note on invoice INV-26-0101")).toBeTruthy();
  });

  it("a positive credit-note item says the note changed", async () => {
    serve([accrual(1, { amount: "30.0000", source_event: "credit_note_adjusted" })]);
    render();
    await screen.findByText("SO-26-0041");
    expect(within(rowOf("SO-26-0041")).getByText("Credit note on invoice INV-26-0101 changed")).toBeTruthy();
  });

  it("names the credit note and links to it on its invoice", async () => {
    const note = { source_event: "credit_note", amount: "-80.0000", reversed_by_note_id: "00000000-0000-4000-8000-00000000f001", reversed_by_note_number: "CN-26-0004" };
    serve([accrual(1, note)]);
    render();
    await screen.findByText("SO-26-0041");
    const link = within(rowOf("SO-26-0041")).getByRole("link", { name: "Reversed by credit note CN-26-0004" });
    expect(link.getAttribute("href")).toBe("/payments/invoices/00000000-0000-4000-8000-00000000d001?tab=notes");
  });

  it("shows the credit note number without a link when the id is null, and the invoice wording when both are null", async () => {
    serve([accrual(1, { source_event: "credit_note", amount: "-80.0000", reversed_by_note_id: null, reversed_by_note_number: "CN-26-0004" }), accrual(2, { source_event: "credit_note", amount: "-80.0000", reversed_by_note_id: null, reversed_by_note_number: null })]);
    render();
    await screen.findByText("SO-26-0041");
    const first = within(rowOf("SO-26-0041"));
    expect(first.getByText("Reversed by credit note CN-26-0004")).toBeTruthy();
    expect(first.queryByRole("link", { name: /credit note/ })).toBeNull();
    const second = within(rowOf("SO-26-0042"));
    expect(second.getByText("Reversed by credit note on invoice INV-26-0102")).toBeTruthy();
    expect(second.queryByRole("link", { name: /credit note/ })).toBeNull();
  });

  it("sends the filter to the API only when one value is chosen", async () => {
    const NILE_ROW = accrual(2, { agent_id: NILE, agent_name: "Nile Valley Sales Synthetic" });
    serve([accrual(1), NILE_ROW, accrual(3, { status: "settled" })], [summaryRow(), summaryRow({ agent_id: NILE, agent_name: "Nile Valley Sales Synthetic" })]);
    search = new URLSearchParams(`f=rep:in:${GULF},${NILE}&f=status:in:accrued,settled`);
    render();
    await screen.findByText("SO-26-0041");
    const q = calls("GET", "/commissions")[0].query;
    expect(q.get("agent_id")).toBeNull();
    expect(q.get("status")).toBeNull();
    // both representatives' rows and both statuses show
    expect(screen.getByText("SO-26-0042")).toBeTruthy();
    expect(screen.getByText("SO-26-0043")).toBeTruthy();
  });

  it("a failed summary shows an error with a retry that reloads both lists", async () => {
    let fail = true;
    serve(OWED, [summaryRow()], (r) => (fail && r.method === "GET" && r.path === "/commissions/summary" ? json({ title: "Server error", status: 500, detail: "Summary broke." }, 500) : undefined));
    render();
    await screen.findByText("SO-26-0041");
    const retry = await screen.findByRole("button", { name: /try again/i });
    const before = calls("GET", "/commissions").length;
    fail = false;
    await userEvent.click(retry);
    await screen.findByRole("listitem", { name: "Gulf Trade Representatives Synthetic · USD" });
    expect(calls("GET", "/commissions").length).toBeGreaterThan(before);
  });

  it("names the representative generically when the API has no name", async () => {
    serve([accrual(1, { agent_name: null })], [summaryRow({ agent_name: null })]);
    render();
    await screen.findByText("SO-26-0041");
    await tick("SO-26-0041");
    await userEvent.click(settleButton());
    await screen.findByText("Drafted payment to Sales representative: USD 475.00");
  });
});
