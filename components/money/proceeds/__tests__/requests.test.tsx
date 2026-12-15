import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { callOp } from "@/lib/api/core/ops";
import { setApiMode } from "@/lib/api/core/config";
import type { Schema } from "@/lib/api/core/typed";
import { mockMe } from "@/lib/api/me/mock";
import { useRealisations } from "@/lib/api/proceeds";
import { proceedsMock } from "@/lib/api/proceeds/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { RealisationScreen } from "../realisation-screen";
import { RequestsScreen } from "../requests-screen";

// #98 RLS-05 realisation requests on the real API (list, create, draft the letter, send for approval, the bank's decision), against a stubbed backend.

let search = new URLSearchParams();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/realisation/requests",
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => search,
}));
// jsdom has no layout width: show every column.
vi.mock("../../shared", async (orig) => ({ ...(await orig<typeof import("../../shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));

type Req = { method: string; path: string; query: URLSearchParams; body: Record<string, unknown> | undefined; headers: Headers };
type Route = (r: Req) => Response | undefined;
type Request = Schema<"RealisationRequestRead">;
let requests: Req[] = [];
let list: Request[] = [];
let packs: { home: string; items: unknown[] };
let detail: Record<string, unknown>;
let realisations: unknown;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });
const calls = (method: string, re: RegExp) => requests.filter((r) => r.method === method && re.test(r.path));

const request = (over: Partial<Request> = {}): Request => ({
  id: "rq1",
  ref: "RRQ/26-27/0001",
  kind: "extension",
  kind_label: "Extension of time",
  status: "draft",
  status_label: "Draft",
  entity_id: "e1",
  pack_code: "IN",
  authority: "Authorised dealer bank",
  invoice_ids: ["i1"],
  invoices: [],
  credit_note_ids: [],
  realisation_ids: ["r1"],
  declaration_refs: ["SB 1234567"],
  reason: "Buyer's bank holds the payment",
  requested_date: "2027-06-30",
  extended_deadline: null,
  amount: null,
  currency: "USD",
  outstanding: "48600.00",
  letter_document_id: null,
  approval_id: null,
  bank_reference: null,
  decided_on: null,
  decision_note: null,
  warnings: [],
  version: 1,
  created_at: "2026-12-10T04:00:00Z",
  updated_at: "2026-12-10T04:00:00Z",
  ...over,
});

const bank = { id: "bank-1", legal_name: "Harbour Bank", display_name: null, country: "IN", roles: ["bank"], tax_ids: [] };
const contact = { id: "c-1", party_id: "bank-1", name: "Asha Rao", title: "Trade desk", email: "asha@harbour.example", phone: null, is_primary: true };

/** The screens in http mode against a stubbed backend (every request recorded). */
async function serve(initial: Request[] = [request()], opts: { rules?: string[]; route?: Route } = {}) {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  const me = mockMe();
  const all = await callOp("list_country_packs");
  const IN = (await callOp("get_country_pack", { path: { code: "IN" } })) as unknown as { realisation: { requests: { kind: string }[] } };
  const rules = opts.rules ?? ["extension", "write_off", "reduction"];
  detail = { ...IN, realisation: { ...IN.realisation, requests: IN.realisation.requests.filter((r) => rules.includes(r.kind)) } };
  packs = all as typeof packs;
  realisations = await proceedsMock.realisations({ status: ["open"], limit: 50 });
  list = [...initial];
  requests = [];
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const r: Req = { method: init.method ?? "GET", path: url.pathname.replace(/^.*\/api\/v1/, ""), query: url.searchParams, body: init.body === undefined ? undefined : JSON.parse(String(init.body)), headers: new Headers(init.headers) };
      requests.push(r);
      const c = opts.route?.(r);
      if (c) return c;
      if (r.path === "/me") return json(me);
      if (r.path === "/country-packs") return json(packs);
      if (r.path === "/country-packs/IN") return json(detail);
      if (r.path === "/realisations") return json(realisations);
      if (r.path === "/parties") return json({ items: [bank], next_cursor: null });
      if (r.path === "/parties/bank-1") return json(bank);
      if (r.path === "/parties/bank-1/contacts") return json([contact]);
      if (r.method === "GET" && r.path === "/realisation-requests") return json({ items: list, next_cursor: null });
      if (r.method === "POST" && r.path === "/realisation-requests") {
        const made = request({ id: "rq-new", ref: "RRQ/26-27/0002", realisation_ids: (r.body?.realisation_ids as string[]) ?? [], requested_date: (r.body?.requested_date as string) ?? null, reason: String(r.body?.reason) });
        list = [made, ...list];
        return json(made, 201);
      }
      const one = /^\/realisation-requests\/([^/]+)(\/letter|\/send)?$/.exec(r.path);
      if (one) {
        const cur = list.find((x) => x.id === one[1])!;
        let next = cur;
        if (one[2] === "/letter") next = { ...cur, letter_document_id: "doc-1", version: cur.version + 1 };
        else if (one[2] === "/send") next = { ...cur, approval_id: "apr-1", version: cur.version + 1 };
        else if (r.method === "PATCH") next = { ...cur, ...(r.body as object), status: (r.body?.status as Request["status"]) ?? cur.status, status_label: "Approved by the bank", version: cur.version + 1 } as Request;
        list = list.map((x) => (x.id === cur.id ? next : x));
        return json(next, one[2] === "/send" ? 202 : 200);
      }
      return json({ title: "Not found", status: 404 }, 404);
    }),
  );
}

beforeEach(() => {
  search = new URLSearchParams();
  push.mockClear();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

/** A mounted reader of the register: the records whose deadlines a decision moves. */
function RecordDeadlines() {
  const q = useRealisations({ status: ["open"], limit: 50 });
  return (
    <ul aria-label="records">
      {q.items.slice(0, 1).map((r) => (
        <li key={r.id}>{`deadline ${r.deadline}`}</li>
      ))}
    </ul>
  );
}

const openMenu = async (ref: string) => {
  await userEvent.click(await screen.findByRole("button", { name: new RegExp(`Actions for ${ref.replace(/\//g, "\\/")}`) }));
};

describe("ac1 raise a request from an overdue record", () => {
  it("Ask the bank: Extension opens the form on that kind and creates the request as a draft", async () => {
    await serve([]);
    const first = ((realisations as { items: { id: string; invoice_id: string; deadline: string }[] }).items)[0];
    search = new URLSearchParams(`new=1&realisation=${first.id}&kind=extension`);
    renderWithProviders(<RequestsScreen />);
    const dialog = await screen.findByRole("dialog", { name: "Request extension or write-off" });
    // The form opens on the asked kind: a deadline, not an amount.
    expect(within(dialog).queryByLabelText(/^Amount to write off/)).toBeNull();
    const date = within(dialog).getByLabelText(/^New deadline asked for/);
    fireEvent.change(date, { target: { value: "30 Dec 2031" } });
    fireEvent.blur(date);
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), "Buyer's bank holds the payment pending a review.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Draft the letter" }));
    await waitFor(() => expect(calls("POST", /^\/realisation-requests$/)).toHaveLength(1));
    const post = calls("POST", /^\/realisation-requests$/)[0];
    expect(post.body).toMatchObject({ kind: "extension", realisation_ids: [first.id], invoice_ids: [first.invoice_id], requested_date: "2031-12-30" });
    expect(post.headers.get("idempotency-key")).toBeTruthy();
    expect(await screen.findByText("RRQ/26-27/0002 drafted")).toBeTruthy();
    const row = (await screen.findByText("RRQ/26-27/0002", { selector: "span" })).closest<HTMLElement>("[role=row]")!;
    expect(within(row).getByText("Draft")).toBeTruthy();
  });

  const setDeadlines = (deadline: string) => {
    const page = realisations as { items: { deadline: string | null }[] };
    page.items = page.items.map((r) => ({ ...r, deadline }));
  };

  it("an overdue record offers one Ask the bank action per kind the pack allows", async () => {
    await serve([], { rules: ["extension"] });
    setDeadlines("2020-01-31");
    renderWithProviders(<RealisationScreen />);
    const actions = await screen.findAllByRole("button", { name: /^Actions for/ });
    await userEvent.click(actions[0]);
    expect(await screen.findByRole("menuitem", { name: "Ask the bank: Extension of time" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Ask the bank: Write-off/ })).toBeNull();
  });

  it("a record that is not overdue has no Ask the bank action", async () => {
    await serve([]);
    setDeadlines("2099-01-31");
    renderWithProviders(<RealisationScreen />);
    const actions = await screen.findAllByRole("button", { name: /^Actions for/ });
    await userEvent.click(actions[0]);
    await screen.findByRole("menuitem", { name: /Open invoice|invoice/i });
    expect(screen.queryByRole("menuitem", { name: /Ask the bank/ })).toBeNull();
  });
});

describe("ac5 kinds come from the pack", () => {
  it("kinds the pack has no rule for are hidden in the form", async () => {
    await serve([], { rules: ["extension", "write_off"] });
    search = new URLSearchParams("new=1");
    renderWithProviders(<RequestsScreen />);
    const dialog = await screen.findByRole("dialog", { name: "Request extension or write-off" });
    expect(within(dialog).getByText("Extension of time")).toBeTruthy();
    expect(within(dialog).getByText("Write-off")).toBeTruthy();
    expect(within(dialog).queryByText("Reduction in value")).toBeNull();
  });

  it("a pack with no rules says so and offers no new request", async () => {
    await serve([], { rules: [] });
    renderWithProviders(<RequestsScreen />);
    expect((await screen.findAllByText("Your country pack has no request rules yet")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Request extension or write-off" })).toBeNull();
  });
});

describe("ac2 draft the letter, send for approval", () => {
  it("Draft letter calls the letter operation and opens the document", async () => {
    await serve();
    renderWithProviders(<RequestsScreen />);
    await openMenu("RRQ/26-27/0001");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Draft letter" }));
    await waitFor(() => expect(calls("POST", /^\/realisation-requests\/rq1\/letter$/)).toHaveLength(1));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/documents/doc-1"));
  });

  it("Send picks the bank and contacts, sends with If-Match, and the row waits for approval", async () => {
    await serve([request({ letter_document_id: "doc-1", version: 2 })]);
    renderWithProviders(<RequestsScreen />);
    await openMenu("RRQ/26-27/0001");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Send for approval" }));
    const dialog = await screen.findByRole("dialog", { name: /Send RRQ\/26-27\/0001 to the bank/ });
    await userEvent.click(within(dialog).getByRole("combobox", { name: /Bank/ }));
    await userEvent.click(await screen.findByRole("option", { name: /Harbour Bank/ }));
    await userEvent.click(within(dialog).getByRole("combobox", { name: /Send to/ }));
    await userEvent.click(await screen.findByRole("option", { name: /Asha Rao/ }));
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send for approval" }));
    await waitFor(() => expect(calls("POST", /^\/realisation-requests\/rq1\/send$/)).toHaveLength(1));
    const send = calls("POST", /\/send$/)[0];
    expect(send.body).toMatchObject({ bank_party_id: "bank-1", contact_ids: ["c-1"] });
    expect(send.headers.get("if-match")).toBe('W/"2"');
    expect(await screen.findByText("Sent for approval")).toBeTruthy();
    expect(await screen.findByText("Waiting for approval")).toBeTruthy();
  });
});

describe("ac3 warnings", () => {
  it("an above-limit warning shows with the pack's source link", async () => {
    const warning: Schema<"RequestWarningRead"> = {
      code: "above_pack_limit",
      message: "x",
      limit: "extension_months",
      label: "Extension the bank can grant",
      measure: "months",
      limit_value: "12",
      unit: "months",
      actual: "18",
      invoice_ref: null,
      sources: ["https://rbi.example/master-direction"],
      accessed_on: "2026-12-01",
      verified: true,
    };
    await serve([request({ warnings: [warning] })]);
    renderWithProviders(<RequestsScreen />);
    expect((await screen.findAllByText(/Above the limit the bank usually allows/)).length).toBeGreaterThan(0);
    const link = screen.getAllByRole("link", { name: /^source/ })[0];
    expect(link.getAttribute("href")).toBe("https://rbi.example/master-direction");
  });
});

describe("ac4 the bank's decision", () => {
  it("Record approval PATCHes status, date and reference with If-Match; the records refetch and show the new deadline", async () => {
    await serve([request({ status: "sent", status_label: "Sent to the bank", letter_document_id: "doc-1", approval_id: "apr-1", version: 4 })], {
      // The backend moves the record's deadline when an extension is approved.
      route: (r) => {
        if (r.method === "PATCH" && r.path === "/realisation-requests/rq1" && r.body?.status === "approved") {
          const page = realisations as { items: { deadline: string }[] };
          page.items[0] = { ...page.items[0], deadline: "2027-06-30" };
        }
        return undefined;
      },
    });
    const first = (realisations as { items: { deadline: string }[] }).items[0];
    renderWithProviders(
      <>
        <RequestsScreen />
        <RecordDeadlines />
      </>,
    );
    expect(await screen.findByText(`deadline ${first.deadline}`)).toBeTruthy();
    await openMenu("RRQ/26-27/0001");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Record approval" }));
    const dialog = await screen.findByRole("dialog", { name: "Record approval" });
    // The bank's reference is required to approve.
    await userEvent.click(within(dialog).getByRole("button", { name: "Record approval" }));
    expect(await within(dialog).findByText("Enter the bank's reference")).toBeTruthy();
    expect(calls("PATCH", /realisation-requests/)).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText(/Bank's reference/), "SYN-AD-7781");
    const before = calls("GET", /^\/realisations$/).length;
    await userEvent.click(within(dialog).getByRole("button", { name: "Record approval" }));
    await waitFor(() => expect(calls("PATCH", /^\/realisation-requests\/rq1$/)).toHaveLength(1));
    const patch = calls("PATCH", /rq1$/)[0];
    expect(patch.body).toMatchObject({ status: "approved", bank_reference: "SYN-AD-7781" });
    expect(patch.body?.decided_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(patch.headers.get("if-match")).toBe('W/"4"');
    // The mounted register refetched and shows the moved deadline.
    expect(await screen.findByText("deadline 2027-06-30")).toBeTruthy();
    expect(calls("GET", /^\/realisations$/).length).toBeGreaterThan(before);
  });
});

describe("refused sends read in our words", () => {
  it("letter_not_final says to finalise the letter first and links to the document", async () => {
    await serve([request({ letter_document_id: "doc-1", version: 2 })], {
      route: (r) => (r.method === "POST" && r.path === "/realisation-requests/rq1/send" ? json({ title: "Conflict", status: 409, code: "letter_not_final", detail: "The letter is still a draft." }, 409) : undefined),
    });
    renderWithProviders(<RequestsScreen />);
    await openMenu("RRQ/26-27/0001");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Send for approval" }));
    const dialog = await screen.findByRole("dialog", { name: /Send RRQ\/26-27\/0001 to the bank/ });
    await userEvent.click(within(dialog).getByRole("combobox", { name: /Bank/ }));
    await userEvent.click(await screen.findByRole("option", { name: /Harbour Bank/ }));
    await userEvent.click(within(dialog).getByRole("combobox", { name: /Send to/ }));
    await userEvent.click(await screen.findByRole("option", { name: /Asha Rao/ }));
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send for approval" }));
    expect(await within(dialog).findByText(/Finalise the letter first/)).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "Open the letter" }).getAttribute("href")).toBe("/documents/doc-1");
  });
});

describe("states", () => {
  it("empty and error", async () => {
    await serve([]);
    const { unmount } = renderWithProviders(<RequestsScreen />);
    expect(await screen.findByText("No requests")).toBeTruthy();
    unmount();
    await serve([], { route: (r) => (r.method === "GET" && r.path === "/realisation-requests" ? json({ title: "Boom", status: 500 }, 500) : undefined) });
    renderWithProviders(<RequestsScreen />);
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeTruthy();
  });
});

it("filters by the linked realisation on the server and shows only its exact ID even with an older server", async () => {
  await serve([]);
  const rows = (realisations as { items: { id: string; invoice_ref: string }[] }).items;
  const target = rows[0];
  const other = rows.find((r) => r.invoice_ref !== target.invoice_ref)!;
  search = new URLSearchParams({ id: target.id });
  renderWithProviders(<RealisationScreen />);
  expect(await screen.findByText(target.invoice_ref)).toBeVisible();
  expect(screen.queryByText(other.invoice_ref)).toBeNull();
  expect(calls("GET", /^\/realisations$/).some((req) => req.query.get("realisation_id") === target.id)).toBe(true);
  expect(screen.getByRole("link", { name: "Show all" })).toHaveAttribute("href", "/payments/realisation");
  expect(screen.queryByRole("dialog")).toBeNull();
});
