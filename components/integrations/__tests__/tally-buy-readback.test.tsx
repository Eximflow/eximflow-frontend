import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockMe } from "@/lib/api/me/mock";
import { fixtureId, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import type { SyncItem, TallyReview } from "@/lib/api/tally";
import { mappingsFixture, reviewFixtures, supplierGstinMissingFixture, syncLogFixtures } from "@/lib/api/tally/fixtures";
import { mockTallyStatus } from "@/lib/api/tally/mock";
import { TallyScreen } from "../tally-screen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/integrations/tally",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

type Req = { method: string; path: string; query: URLSearchParams; body: unknown; ifMatch: string | null };
type Route = (r: Req) => Response | undefined;
let requests: Req[] = [];
let reviews: TallyReview[] = [];

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json", ...headers } });
const problem = (status: number, code: string, detail: string) => json({ title: detail, status, detail, details: { code } }, status);

const PARTY = { id: fixtureId(20, 7), legal_name: "Demo Hanse Foods GmbH", display_name: null, country: "DE", roles: ["customer"], tax_ids: [], default_currency: null, language: null };
const PRODUCT = { id: fixtureId(21, 7), name: "Black Pepper 500g", sku: "BP-500", hs_code: null, unit: "kg", is_dg: false };

/** The screen in http mode against a stubbed backend: Tally operations from the typed fixtures, reviews from `reviews`. */
async function serve(persona: DemoSubject, opts: { log?: SyncItem[]; country?: string; route?: Route; reviews?: TallyReview[] } = {}) {
  setApiMode("mock");
  setCurrentDemo(persona);
  const me = mockMe();
  const meBody = opts.country ? { ...me, tenant: { ...me.tenant, country: opts.country } } : me;
  const status = await mockTallyStatus();
  const log = opts.log ?? syncLogFixtures();
  const mappings = mappingsFixture();
  reviews = opts.reviews ?? reviewFixtures();
  requests = [];
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const path = url.pathname.replace(/^.*\/api\/v1/, "");
      const r: Req = { method: init.method ?? "GET", path, query: url.searchParams, body: init.body === undefined ? undefined : JSON.parse(String(init.body)), ifMatch: new Headers(init.headers).get("If-Match") };
      requests.push(r);
      const custom = opts.route?.(r);
      if (custom) return custom;
      const key = `${r.method} ${path}`;
      if (key === "GET /me") return json(meBody);
      if (key === "GET /integrations/tally") return json(status);
      if (key === "GET /integrations/tally/mappings") return json(mappings, 200, { ETag: `W/"${mappings.version}"` });
      if (key === "PUT /integrations/tally/mappings") return json({ ...mappings, ...(r.body as object), version: mappings.version + 1 });
      if (key === "GET /integrations/tally/sync-log") {
        const kind = r.query.get("kind");
        return json({ items: log.filter((i) => !kind || i.kind === kind), next_cursor: null });
      }
      if (key === "GET /integrations/tally/reviews") {
        const st = r.query.get("status") ?? "open";
        return json({ items: reviews.filter((x) => x.status === st), next_cursor: null });
      }
      const resolve = /^POST \/integrations\/tally\/reviews\/([^/]+)\/resolve$/.exec(key);
      if (resolve) {
        const body = r.body as { action: "link" | "ignore"; party_id?: string; product_id?: string; tally_name?: string };
        reviews = reviews.map((x) => (x.id === resolve[1] ? { ...x, status: body.action === "ignore" ? "ignored" : "linked", resolved_at: new Date().toISOString() } : x));
        return json(reviews.find((x) => x.id === resolve[1]));
      }
      if (key === "GET /parties") return json({ items: [PARTY], next_cursor: null });
      if (key === `GET /parties/${PARTY.id}`) return json(PARTY);
      if (key === "GET /products") return json({ items: [PRODUCT], next_cursor: null });
      if (key === "GET /integrations/tally/bridge-keys") return json({ items: [], next_cursor: null });
      return json({ title: "Not found", status: 404 }, 404);
    }),
  );
}

const resolveCalls = () => requests.filter((r) => r.method === "POST" && r.path.endsWith("/resolve"));

beforeEach(() => resetSetupMocks());
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const renderTally = () => renderWithProviders(<TallyScreen />);
const mappingForm = () => screen.findByRole("form", { name: "Mapping" });
const reviewsPanel = () => screen.findByRole("region", { name: /Matches to review/ });

describe("TLY-01 buy side (AC1, AC2)", () => {
  it("ac1_purchase_mapping_fields_load_and_save", async () => {
    await serve("demo_owner");
    renderTally();
    const form = await mappingForm();
    const group = await within(form).findByRole("group", { name: "Purchases and payments" });
    for (const label of ["Purchases ledger", "Expenses ledger (service bills)", "Input IGST ledger", "Input CGST ledger", "Input SGST ledger", "Supplier group", "Purchase voucher type", "Payment voucher type"]) {
      expect(within(group).getByLabelText(label)).toBeTruthy();
    }
    // An Indian workspace has the IGST, CGST and SGST trio, not the single input tax ledger.
    expect(within(group).queryByLabelText("Input tax ledger")).toBeNull();
    expect((within(group).getByLabelText("Supplier group") as HTMLInputElement).value).toBe("Sundry Creditors");
    expect((within(group).getByLabelText("Purchase voucher type") as HTMLInputElement).value).toBe("Purchase");
    expect((within(group).getByLabelText("Payment voucher type") as HTMLInputElement).value).toBe("Payment");
    expect((within(group).getByLabelText("Purchases ledger") as HTMLInputElement).value).toBe("Purchases");

    // Change one of them; the PUT carries it, the existing fields and the loaded version in If-Match.
    const supplier = within(group).getByLabelText("Supplier group");
    await userEvent.click(supplier);
    await userEvent.click(await screen.findByRole("option", { name: "Sundry Debtors" }));
    fireEvent.click(screen.getByRole("button", { name: "Save mapping" }));
    await waitFor(() => expect(requests.some((r) => r.method === "PUT")).toBe(true));
    const put = requests.find((r) => r.method === "PUT")!;
    expect(put.ifMatch).toBe('W/"4"');
    expect(put.body).toMatchObject({ supplier_group: "Sundry Debtors", purchase_ledger: "Purchases", expense_ledger: "Freight & Services", input_igst_ledger: "Input IGST", input_cgst_ledger: "Input CGST", input_sgst_ledger: "Input SGST", purchase_voucher_type: "Purchase", payment_voucher_type: "Payment", sales_ledger: "Export Sales (LUT)", sales_voucher_type: "Sales" });
    await screen.findByText("Mapping saved");
  });

  it("ac1 a non-Indian workspace has one input tax ledger, and a 422 lands on its field", async () => {
    await serve("demo_owner", {
      country: "AE",
      route: (r) => (r.method === "PUT" ? json({ title: "Unprocessable", status: 422, detail: "That ledger isn't in Tally.", details: { field: "input_tax_ledger" } }, 422) : undefined),
    });
    renderTally();
    const group = await within(await mappingForm()).findByRole("group", { name: "Purchases and payments" });
    expect(within(group).getByLabelText("Input tax ledger")).toBeTruthy();
    for (const gone of ["Input IGST ledger", "Input CGST ledger", "Input SGST ledger"]) expect(within(group).queryByLabelText(gone)).toBeNull();
    const field = within(group).getByLabelText("Input tax ledger");
    await userEvent.click(field);
    await userEvent.click(await screen.findByRole("option", { name: "Input IGST" }));
    fireEvent.click(screen.getByRole("button", { name: "Save mapping" }));
    await within(group).findByText("That ledger isn't in Tally.");
    expect(within(group).getByLabelText("Input tax ledger").getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText("Mapping saved")).toBeNull();
  });

  it("ac2_sync_log_new_kinds", async () => {
    await serve("demo_owner", { log: [...syncLogFixtures(), supplierGstinMissingFixture()] });
    renderTally();
    const log = await screen.findByRole("region", { name: "Sync log" });
    const kind = within(log).getByRole("combobox", { name: "Type" });
    // The kind filter lists both new kinds and sends them as `kind=`.
    fireEvent.click(kind);
    expect(await screen.findByRole("option", { name: "Purchase vouchers" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Payment vouchers" })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: "Purchase vouchers" }));
    await waitFor(() => expect(requests.some((r) => r.path === "/integrations/tally/sync-log" && r.query.get("kind") === "purchase_voucher")).toBe(true));
    // The problem comes with the item's own text, and Retry is on it for finance:write.
    const row = (await within(log).findAllByTestId("tally-log-row")).find((x) => within(x).queryByText("BILL-0042"))!;
    expect(within(row).getByText("Sunrise Packaging has no GSTIN: add it to the supplier, or post this bill in Tally by hand.")).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Retry" })).toBeTruthy();
    fireEvent.click(within(log).getByRole("combobox", { name: "Type" }));
    fireEvent.click(await screen.findByRole("option", { name: "Payment vouchers" }));
    await waitFor(() => expect(requests.some((r) => r.path === "/integrations/tally/sync-log" && r.query.get("kind") === "payment_voucher")).toBe(true));
    await within(log).findByText("OPAY-0017");
  });

  it("ac2 a member without finance:read gets the no-access screen, not the sync log", async () => {
    await serve("demo_viewer", { log: [supplierGstinMissingFixture()] });
    renderTally();
    // The viewer has no finance:read, so no Tally request runs and the problem text never shows.
    await screen.findByText(/permission/i);
    expect(screen.queryByText(/has no GSTIN/)).toBeNull();
  });
});

describe("TLY-01 matches to review (AC3, AC4, AC5)", () => {
  it("ac3_reviews_list_states", async () => {
    await serve("demo_owner");
    renderTally();
    const panel = await reviewsPanel();
    expect(await within(panel).findByRole("heading", { name: "Matches to review (2)" })).toBeTruthy();
    const rows = await within(panel).findAllByTestId("tally-review-row");
    expect(rows).toHaveLength(2);
    const ledger = rows.find((r) => within(r).queryByText("Patel Traders"))!;
    expect(within(ledger).getByText("In Sundry Debtors")).toBeTruthy();
    expect(within(ledger).getByText("Ledger")).toBeTruthy();
    expect(within(ledger).getByText("Several possible matches")).toBeTruthy();
    expect(within(ledger).getByText("2 candidates")).toBeTruthy();
    expect(within(ledger).getByText("Patel Traders · PATEL TRADERS")).toBeTruthy();
    const stock = rows.find((r) => within(r).queryByText("Cumin Seed 1kg"))!;
    expect(within(stock).getByText("Stock item")).toBeTruthy();
    expect(within(stock).getByText("No longer in Tally")).toBeTruthy();
    // Resolved ones load on demand: linked and ignored, without actions.
    expect(requests.some((r) => r.path.endsWith("/reviews") && r.query.get("status") === "linked")).toBe(false);
    fireEvent.click(within(panel).getByRole("switch", { name: "Show resolved" }));
    await within(panel).findByText("Gulf Star");
    expect(requests.some((r) => r.path.endsWith("/reviews") && r.query.get("status") === "linked")).toBe(true);
    expect(requests.some((r) => r.path.endsWith("/reviews") && r.query.get("status") === "ignored")).toBe(true);
    const done = within(panel).getAllByTestId("tally-review-row").find((r) => within(r).queryByText("Gulf Star"))!;
    expect(within(done).getByText("Linked")).toBeTruthy();
    expect(within(done).queryByRole("button")).toBeNull();
  });

  it("ac3 empty, error and read-only states", async () => {
    await serve("demo_owner", { reviews: [] });
    renderTally();
    expect(await within(await reviewsPanel()).findByText(/Nothing to review/)).toBeTruthy();
    expect(await within(await reviewsPanel()).findByRole("heading", { name: "Matches to review (0)" })).toBeTruthy();
    cleanup();

    await serve("demo_owner", { route: (r) => (r.path.endsWith("/reviews") ? json({ title: "Server error", status: 500 }, 500) : undefined) });
    renderTally();
    const failing = await screen.findByRole("region", { name: /Matches to review/ });
    await waitFor(() => expect(within(failing).getByRole("button", { name: /Try again|Retry/ })).toBeTruthy());
    cleanup();

    // demo_admin has finance:read but not finance:write: the list, no actions.
    await serve("demo_admin");
    renderTally();
    const panel = await reviewsPanel();
    await within(panel).findAllByTestId("tally-review-row");
    expect(within(panel).queryByRole("button", { name: "Link" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Ignore" })).toBeNull();
  });

  it("ac3 loading shows a busy placeholder", async () => {
    await serve("demo_owner", { route: (r) => (r.path.endsWith("/reviews") ? new Response(new ReadableStream({ start() {} }), { status: 200 }) : undefined) });
    renderTally();
    const panel = await reviewsPanel();
    expect(panel.querySelector('[aria-busy="true"]')).toBeTruthy();
  });

  it("ac4_resolve_link_and_ignore", async () => {
    await serve("demo_owner");
    renderTally();
    let panel = await reviewsPanel();
    let rows = await within(panel).findAllByTestId("tally-review-row");

    // Ambiguous ledger: the candidates come first, then a party search; pick PATEL TRADERS.
    fireEvent.click(within(rows.find((r) => within(r).queryByText("Patel Traders"))!).getByRole("button", { name: "Link" }));
    const dialog = await screen.findByRole("dialog", { name: "Link “Patel Traders”" });
    const group = within(dialog).getByRole("radiogroup", { name: "Possible matches" });
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    expect(within(dialog).getByLabelText("Or search for another customer or supplier")).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Link" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(group).getByRole("radio", { name: "PATEL TRADERS" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Link" }));
    await waitFor(() => expect(resolveCalls()).toHaveLength(1));
    expect(resolveCalls()[0].path).toBe(`/integrations/tally/reviews/${reviewFixtures()[0].id}/resolve`);
    expect(resolveCalls()[0].body).toEqual({ action: "link", party_id: fixtureId(20, 5) });
    await screen.findByText("Linked to PATEL TRADERS");
    // The row leaves the open list on 200.
    await waitFor(() => expect(within(panel).queryByText("Patel Traders")).toBeNull());
    expect(within(panel).getByRole("heading", { name: "Matches to review (1)" })).toBeTruthy();

    // Missing stock item: no Tally stock names to point at (only a count), so Ignore only.
    panel = await reviewsPanel();
    rows = within(panel).getAllByTestId("tally-review-row");
    expect(within(rows[0]).queryByRole("button", { name: "Link" })).toBeNull();
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Ignore" }));
    await waitFor(() => expect(resolveCalls()).toHaveLength(2));
    expect(resolveCalls()[1].body).toEqual({ action: "ignore" });
    await screen.findByText("Ignored");
    await within(panel).findByText(/Nothing to review/);
  });

  it("ac4 a stock item with several matches links a product; a missing ledger links a Tally name", async () => {
    const [ledger, , done] = reviewFixtures();
    const stock: TallyReview = { ...reviewFixtures()[1], id: fixtureId(55, 10), reason: "ambiguous", tally_name: "Turmeric 1kg", candidates: [{ id: PRODUCT.id, name: "Turmeric Powder 1kg" }, { id: fixtureId(21, 8), name: "Turmeric Finger 1kg" }] };
    const missingLedger: TallyReview = { ...ledger, id: fixtureId(55, 11), reason: "missing", tally_name: "Old Name Traders", candidates: [], party_id: fixtureId(20, 1) };
    await serve("demo_owner", { reviews: [stock, missingLedger, done] });
    renderTally();
    const panel = await reviewsPanel();
    const rows = await within(panel).findAllByTestId("tally-review-row");

    fireEvent.click(within(rows.find((r) => within(r).queryByText("Turmeric 1kg"))!).getByRole("button", { name: "Link" }));
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Or search for another product")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("radio", { name: "Turmeric Powder 1kg" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Link" }));
    await waitFor(() => expect(resolveCalls()).toHaveLength(1));
    expect(resolveCalls()[0].body).toEqual({ action: "link", product_id: PRODUCT.id });
    await screen.findByText("Linked to Turmeric Powder 1kg");

    fireEvent.click(within(await reviewsPanel()).getAllByTestId("tally-review-row").map((r) => within(r).queryByRole("button", { name: "Link" })).find(Boolean)!);
    dialog = await screen.findByRole("dialog", { name: "Link “Old Name Traders”" });
    expect(within(dialog).getByText("This name is no longer in Tally. Pick the name it has there now.")).toBeTruthy();
    await userEvent.click(within(dialog).getByLabelText("Name in Tally"));
    await userEvent.click(await screen.findByRole("option", { name: "Domestic Sales" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Link" }));
    await waitFor(() => expect(resolveCalls()).toHaveLength(2));
    expect(resolveCalls()[1].body).toEqual({ action: "link", tally_name: "Domestic Sales" });
    await screen.findByText("Linked to Domestic Sales");
  });

  it("ac4 searching for a customer links that party", async () => {
    await serve("demo_owner");
    renderTally();
    const rows = await within(await reviewsPanel()).findAllByTestId("tally-review-row");
    fireEvent.click(within(rows.find((r) => within(r).queryByText("Patel Traders"))!).getByRole("button", { name: "Link" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByLabelText("Or search for another customer or supplier"));
    await userEvent.click(await screen.findByRole("option", { name: /Demo Hanse Foods GmbH/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Link" }));
    await waitFor(() => expect(resolveCalls()).toHaveLength(1));
    expect(resolveCalls()[0].body).toEqual({ action: "link", party_id: PARTY.id });
    await screen.findByText("Linked to Demo Hanse Foods GmbH");
  });

  it("ac4 a missing ledger with no exported names can't be linked until names are refreshed", async () => {
    const missingLedger: TallyReview = { ...reviewFixtures()[0], reason: "missing", candidates: [] };
    await serve("demo_owner", {
      reviews: [missingLedger],
      route: (r) => (r.method === "GET" && r.path === "/integrations/tally/mappings" ? json({ ...mappingsFixture(), tally: { ledgers: [], groups: [], voucher_types: [], stock_items_count: 0 } }, 200, { ETag: 'W/"4"' }) : undefined),
    });
    renderTally();
    const rows = await within(await reviewsPanel()).findAllByTestId("tally-review-row");
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Link" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Refresh names from Tally first")).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Link" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("ac5_resolve_errors_inline", async () => {
    let failure: Response | null = null;
    await serve("demo_owner", { route: (r) => (r.method === "POST" && r.path.endsWith("/resolve") && failure ? failure.clone() : undefined) });
    renderTally();
    const panel = await reviewsPanel();
    const open = async () => {
      const rows = await within(panel).findAllByTestId("tally-review-row");
      fireEvent.click(within(rows.find((r) => within(r).queryByText("Patel Traders"))!).getByRole("button", { name: "Link" }));
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(within(dialog).getAllByRole("radio")[0]);
      return dialog;
    };
    const attempt = async (res: Response, text: string) => {
      failure = res;
      const dialog = await open();
      fireEvent.click(within(dialog).getByRole("button", { name: "Link" }));
      const alert = await within(dialog).findByRole("alert");
      expect(alert.textContent).toBe(text);
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await attempt(problem(409, "party_already_linked", "Already linked."), "That record is already linked to another Tally name");
    await attempt(problem(409, "product_already_linked", "Already linked."), "That record is already linked to another Tally name");
    await attempt(problem(422, "tally_name_unknown", "Unknown name."), "That name isn't in the latest names from Tally: refresh names first");
    await attempt(problem(403, "permission_denied", "No."), "You don't have permission to link or ignore Tally names.");
    await attempt(problem(409, "ledger_already_linked", "Taken."), "That Tally name is already linked to another record");
    await attempt(problem(409, "stock_item_already_linked", "Taken."), "That Tally name is already linked to another record");
    // 409 review_closed: the dialog closes with a toast, and the list is fetched again.
    const before = requests.filter((r) => r.method === "GET" && r.path.endsWith("/reviews")).length;
    failure = problem(409, "review_closed", "Someone already resolved this.");
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole("button", { name: "Link" }));
    await screen.findByText("Someone already resolved this");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(requests.filter((r) => r.method === "GET" && r.path.endsWith("/reviews")).length).toBeGreaterThan(before));
    // Nothing was reported as done.
    expect(screen.queryByText(/^Linked to/)).toBeNull();
  });
});

describe("TLY-01 phone and mock (AC6)", () => {
  it("ac6_phone_and_mock", async () => {
    await serve("demo_owner");
    renderTally();
    const form = await mappingForm();
    // The mapping groups are one column (two from md up) and nothing is given a fixed width that would scroll sideways.
    const group = await within(form).findByRole("group", { name: "Purchases and payments" });
    expect(group.className).toContain("md:grid-cols-2");
    expect(group.className).not.toMatch(/(^|\s)grid-cols-2/);
    expect(group.className).toContain("min-w-0");
    // Review rows stack on a phone (a grid with columns only from md up), actions fill the width, and every action is a regular button (44 px target on touch).
    const rows = await within(await reviewsPanel()).findAllByTestId("tally-review-row");
    for (const row of rows) {
      expect(row.className).toContain("md:grid-cols-");
      expect(row.className).not.toMatch(/(^|\s)grid-cols-/);
      expect(row.className).toContain("min-w-0");
    }
    const actions = within(rows[0]).getAllByRole("button")[0].parentElement!;
    expect(actions.className).toContain("max-md:[&>button]:flex-1");
    expect(rows[0].querySelector(".\\[overflow-wrap\\:anywhere\\]")).toBeTruthy();
    for (const b of within(rows[0]).getAllByRole("button")) expect(b.className).toMatch(/(^|\s)hit(\s|$)/);
  });

  it("ac6 mock mode serves the reviews and the new sync kinds", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    renderTally();
    const panel = await reviewsPanel();
    const rows = await within(panel).findAllByTestId("tally-review-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Patel Traders")).toBeTruthy();
    expect(within(rows[1]).getByText("Cumin Seed 1kg")).toBeTruthy();
    const log = await screen.findByRole("region", { name: "Sync log" });
    await within(log).findByText("BILL-0040");
    await within(log).findByText("OPAY-0017");
    fireEvent.click(within(panel).getByRole("switch", { name: "Show resolved" }));
    await within(panel).findByText("Gulf Star");
  });
});
