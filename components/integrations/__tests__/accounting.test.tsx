import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockMe } from "@/lib/api/me/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import type { AccountingMappings, AccountingProvider, AccountingStatus, AccountingSyncItem } from "@/lib/api/accounting";
import { mappingsFixture, optionsFixture, syncLogFixtures } from "@/lib/api/accounting/fixtures";
import { notConnected } from "@/lib/api/accounting";
import { AccountingScreen, safeTarget } from "../accounting-screen";
import { IntegrationsScreen } from "../integrations-screen";

let search = "";
const replace = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/integrations/accounting/xero",
  useRouter: () => ({ push, replace, prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

type Req = { method: string; path: string; query: URLSearchParams; headers: Record<string, string>; body: unknown };
type Route = (r: Req) => Response | undefined;
let requests: Req[] = [];

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json", ...headers } });
const problem = (status: number, detail: string, code: string, details: Record<string, unknown> = {}) => json({ title: "Problem", status, detail, details: { code, ...details } }, status);

const status = (provider: AccountingProvider, over: Partial<AccountingStatus> = {}): AccountingStatus => ({
  provider,
  status: "connected",
  external_org_name: "Meridian Exports Ltd",
  connected_at: new Date(Date.now() - 20 * 86_400_000).toISOString(),
  counts: { pending: 1, waiting: 1, failed: 1, done_today: 14 },
  last_success_at: new Date(Date.now() - 14 * 60_000).toISOString(),
  ...over,
});

interface World {
  statuses?: Partial<Record<AccountingProvider, AccountingStatus | null>>;
  log?: AccountingSyncItem[];
  mappings?: AccountingMappings;
  route?: Route;
}

/**
 * The screens in http mode against a stubbed backend: `/me` for the persona and the accounting operations from the
 * typed fixtures (`null` status = 404 `provider_not_connected`). Every request is recorded.
 */
async function serve(persona: DemoSubject, w: World = {}) {
  setApiMode("mock");
  setCurrentDemo(persona);
  const me = mockMe();
  const statuses = w.statuses ?? { xero: status("xero") };
  const log = w.log ?? syncLogFixtures();
  const mappings = w.mappings ?? mappingsFixture("xero");
  requests = [];
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const path = url.pathname.replace(/^.*\/api\/v1/, "");
      const r: Req = { method: init.method ?? "GET", path, query: url.searchParams, headers: (init.headers ?? {}) as Record<string, string>, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) };
      requests.push(r);
      const custom = w.route?.(r);
      if (custom) return custom;
      const key = `${r.method} ${path}`;
      if (key === "GET /me") return json(me);
      if (key === "GET /integrations") return json({ providers: [] });
      if (key === "GET /integrations/tally") return json({ connection: "not_set_up", company: null, bridges: [], counts: { pending: 0, leased: 0, succeeded: 0, failed: 0, needs_attention: 0, cancelled: 0, superseded: 0 }, missing_mappings: [], enabled: false, active_keys: 0, last_seen_at: null, last_success_at: null, masters_synced_at: null });
      if (key === "GET /bank-accounts") return json({ items: [], next_cursor: null });
      const m = /^(GET|DELETE|POST|PUT) \/integrations\/accounting\/([a-z_]+)(\/.*)?$/.exec(key);
      if (!m) return json({ title: "Not found", status: 404 }, 404);
      const provider = m[2] as AccountingProvider;
      const rest = m[3] ?? "";
      const own = statuses[provider];
      if (rest === "" && m[1] === "GET") return own ? json(own) : problem(404, "Connect this ledger first.", "provider_not_connected");
      if (rest === "/connect") return json({ redirect_url: `https://login.${provider}.example/authorize?state=synthetic` });
      if (rest === "" && m[1] === "DELETE") return new Response(null, { status: 204 });
      if (rest === "/options") return json(optionsFixture(provider));
      if (rest === "/mappings" && m[1] === "GET") return json(mappings, 200, { ETag: `W/"${mappings.version}"` });
      if (rest === "/mappings" && m[1] === "PUT") return json({ ...mappings, ...(r.body as object), version: mappings.version + 1 });
      if (rest === "/sync-log") return json({ items: r.query.get("status") ? log.filter((i) => i.status === r.query.get("status")) : log, next_cursor: null });
      const retry = /^\/sync-log\/([^/]+)\/retry$/.exec(rest);
      if (retry) return json({ ...log.find((i) => i.id === retry[1])!, status: "pending", error_message: null });
      return json({ title: "Not found", status: 404 }, 404);
    }),
  );
}

const accountingRequests = () => requests.filter((r) => r.path.startsWith("/integrations/accounting"));

beforeEach(() => {
  resetSetupMocks();
  search = "";
  replace.mockClear();
  push.mockClear();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const card = (name: string) => screen.getByRole("heading", { name, level: 3 }).closest("article")!;

describe("SET-13 cards (AC1)", () => {
  it("ac1_card_status", async () => {
    await serve("demo_owner", { statuses: { xero: status("xero"), quickbooks: null, zoho_books: status("zoho_books", { status: "needs_reconnect", external_org_name: "Meridian Exports Pvt Ltd", counts: { pending: 0, waiting: 0, failed: 0, done_today: 0 } }) } });
    renderWithProviders(<IntegrationsScreen />);
    const xero = card("Xero");
    await within(xero).findByText("Connected");
    expect(within(xero).getByText("14 synced today")).toBeTruthy();
    expect(within(xero).getByText("1 waiting for a mapping")).toBeTruthy();
    expect(within(xero).getByText("Meridian Exports Ltd")).toBeTruthy();
    expect(within(xero).getByRole("link", { name: /Open/ }).getAttribute("href")).toBe("/integrations/accounting/xero");

    const qb = card("QuickBooks Online");
    await within(qb).findByText("Not connected");
    expect(within(qb).getByRole("link", { name: /Set up QuickBooks Online/ }).getAttribute("href")).toBe("/integrations/accounting/quickbooks");

    const zoho = card("Zoho Books");
    await within(zoho).findByText("Needs reconnecting");
    expect(within(zoho).getByText("Reconnect Zoho Books to keep syncing")).toBeTruthy();
    expect(within(zoho).getByRole("link", { name: /Open/ }).getAttribute("href")).toBe("/integrations/accounting/zoho_books");
    // No longer "Coming soon".
    for (const c of [xero, qb, zoho]) expect(within(c).queryByText("Coming soon")).toBeNull();
  });

  it("ac1_cards_without_finance_read_make_no_accounting_calls", async () => {
    await serve("demo_viewer");
    renderWithProviders(<IntegrationsScreen />);
    await waitFor(() => expect(requests.some((r) => r.path === "/me")).toBe(true));
    expect(within(card("Xero")).getByRole("link", { name: /Set up Xero/ })).toBeTruthy();
    expect(accountingRequests()).toEqual([]);
  });
});

describe("connect and return (AC2)", () => {
  it("ac2_connect_and_return", async () => {
    await serve("demo_owner", { statuses: { quickbooks: null } });
    const assign = vi.fn();
    Object.defineProperty(window, "location", { value: { ...window.location, assign }, configurable: true, writable: true });
    renderWithProviders(<AccountingScreen provider="quickbooks" />);
    const status = await screen.findByRole("region", { name: "Connection" });
    await waitFor(() => expect(within(status).getAllByText("Not connected").length).toBeGreaterThan(0));
    expect(screen.queryByRole("form", { name: "Mapping" })).toBeNull();
    fireEvent.click(within(status).getByRole("button", { name: "Connect QuickBooks Online" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://login.quickbooks.example/authorize?state=synthetic"));
    expect(requests.some((r) => r.method === "POST" && r.path === "/integrations/accounting/quickbooks/connect")).toBe(true);
  });

  it("ac2_return_connected_shows_success", async () => {
    search = "connected=1";
    await serve("demo_owner", { statuses: { xero: status("xero") } });
    renderWithProviders(<AccountingScreen provider="xero" />);
    await screen.findByText("Xero connected");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/integrations/accounting/xero"));
  });

  it("ac2_return_error_is_readable", async () => {
    search = "error=oauth_state_invalid";
    await serve("demo_owner", { statuses: { xero: status("xero") } });
    renderWithProviders(<AccountingScreen provider="xero" />);
    await screen.findByText("The sign-in link expired or was already used. Connect again.");
    expect(screen.getByText("Xero wasn't connected")).toBeTruthy();
  });

  it("ac2_return_codes_match_the_backend_callback", async () => {
    const words: Record<string, string> = {
      oauth_denied: "Access wasn't allowed on the sign-in page. Connect again and allow access.",
      oauth_exchange_failed: "The provider's sign-in page didn't accept the connection. Connect again.",
      oauth_failed: "The connection couldn't be completed. Try connecting again.",
      accounting_already_connected: "Disconnect the other books first, then connect these.",
      unknown_provider: "This isn't a book-keeping service EximFlow connects to.",
    };
    for (const [code, text] of Object.entries(words)) {
      search = `error=${code}`;
      await serve("demo_owner");
      renderWithProviders(<AccountingScreen provider="xero" />);
      await screen.findByText(text);
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/integrations/accounting/xero"));
      cleanup();
    }
  });

  it("ac2_unknown_return_code_is_never_echoed", async () => {
    search = "error=%3Cb%3Eevil%3C%2Fb%3E";
    await serve("demo_owner");
    renderWithProviders(<AccountingScreen provider="xero" />);
    await screen.findByText("Something went wrong while connecting. Try again.");
    expect(screen.queryByText(/evil/)).toBeNull();
  });

  it("ac2_only_https_or_same_origin_paths_are_followed", () => {
    expect(safeTarget("https://login.example/authorize?x=1")?.kind).toBe("external");
    expect(safeTarget("/integrations/accounting/xero?connected=1")?.kind).toBe("internal");
    for (const bad of ["//evil.example/x", "/\\evil.example", "http://login.example", "javascript:alert(1)", "data:text/html,x", "not a url"]) expect(safeTarget(bad)).toBeNull();
  });

  it("ac2_needs_reconnect_banner_with_connect_button", async () => {
    await serve("demo_owner", { statuses: { xero: status("xero", { status: "needs_reconnect" }) } });
    renderWithProviders(<AccountingScreen provider="xero" />);
    await screen.findByText("Reconnect Xero to keep syncing");
    expect(screen.getByRole("button", { name: "Reconnect Xero" })).toBeTruthy();
  });
});

describe("mapping (AC3)", () => {
  it("ac3_mappings_if_match", async () => {
    await serve("demo_owner");
    const user = userEvent.setup();
    renderWithProviders(<AccountingScreen provider="xero" />);
    const form = await screen.findByRole("form", { name: "Mapping" });
    // Options come from list_accounting_options; the saved choice shows.
    await waitFor(() => expect(requests.some((r) => r.path === "/integrations/accounting/xero/options")).toBe(true));
    expect((within(form).getByLabelText("Export sales") as HTMLInputElement).value).toBe("Export sales");
    // The waiting entries that start sending are counted next to the save button.
    expect(within(form).getByText("1 entry is waiting for a mapping and starts sending when you save.")).toBeTruthy();
    const save = within(form).getByRole("button", { name: "Save and send 1 waiting entry" });
    expect((save as HTMLButtonElement).disabled).toBe(true);

    await user.click(within(form).getByLabelText("Credit notes"));
    await user.click(await screen.findByRole("option", { name: /Sales returns/ }));
    expect((save as HTMLButtonElement).disabled).toBe(false);
    await user.click(save);
    await waitFor(() => expect(requests.some((r) => r.method === "PUT")).toBe(true));
    const put = requests.find((r) => r.method === "PUT")!;
    expect(put.path).toBe("/integrations/accounting/xero/mappings");
    expect(put.headers["If-Match"]).toBe('W/"3"');
    const body = put.body as { accounts: Record<string, { external_id: string; external_name: string }> };
    expect(body.accounts.credit_notes).toEqual({ external_id: "xero-acc-220", external_name: "Sales returns" });
    expect(body.accounts.export_sales.external_id).toBe("xero-acc-200");
    await screen.findByText("Mapping saved");
  });

  it("ac3_missing_codes_are_shown_in_words", async () => {
    await serve("demo_owner", { mappings: { ...mappingsFixture("xero"), missing: ["account:credit_notes", "tax:default", "bank_account:default", "item:sales", "mystery:thing"] } });
    renderWithProviders(<AccountingScreen provider="xero" />);
    const form = await screen.findByRole("form", { name: "Mapping" });
    const note = await within(form).findByText("Still to map");
    const list = note.closest("[role=note]")!;
    for (const text of ["Credit notes", "Invoices without a tax treatment", "Any other bank account", "Goods sold on invoices", "mystery:thing"]) expect(within(list as HTMLElement).getByText(text)).toBeTruthy();
    expect(within(list as HTMLElement).queryByText("account:credit_notes")).toBeNull();
  });

  it("ac3_stale_version_offers_reload", async () => {
    await serve("demo_owner", { route: (r) => (r.method === "PUT" ? problem(412, "stale", "version_mismatch") : undefined) });
    const user = userEvent.setup();
    renderWithProviders(<AccountingScreen provider="xero" />);
    const form = await screen.findByRole("form", { name: "Mapping" });
    await user.click(within(form).getByLabelText("Debit notes"));
    await user.click(await screen.findByRole("option", { name: /Debit adjustments/ }));
    await user.click(within(form).getByRole("button", { name: /^Save/ }));
    await screen.findByText("Someone changed this mapping after you loaded it. Reload to see their version.");
    expect(within(form).getByRole("button", { name: "Reload" })).toBeTruthy();
  });
});

describe("sync log (AC4)", () => {
  it("ac4_sync_log_retry", async () => {
    await serve("demo_owner");
    renderWithProviders(<AccountingScreen provider="xero" />);
    const log = await screen.findByRole("region", { name: "Sync log" });
    const rows = await within(log).findAllByTestId("accounting-log-row");
    expect(rows).toHaveLength(7);
    // Readable errors from the server; Retry only for failed and waiting entries.
    expect(within(log).getByText("Xero refused this: the contact name already exists.")).toBeTruthy();
    expect(within(log).getByText("Map the 'credit_notes' account to a Xero account.")).toBeTruthy();
    const fixtures = syncLogFixtures();
    rows.forEach((row, i) => {
      const retry = within(row).getByRole("button", { name: /Retry/ }) as HTMLButtonElement;
      expect(retry.disabled).toBe(!["failed", "waiting"].includes(fixtures[i].status));
    });
    const failed = rows[3];
    fireEvent.click(within(failed).getByRole("button", { name: /Retry/ }));
    await waitFor(() => expect(requests.some((r) => r.method === "POST" && r.path === `/integrations/accounting/xero/sync-log/${fixtures[3].id}/retry`)).toBe(true));
    // The filter goes to the server.
    fireEvent.click(within(log).getByRole("tab", { name: "Failed" }));
    await waitFor(() => expect(requests.some((r) => r.path === "/integrations/accounting/xero/sync-log" && r.query.get("status") === "failed")).toBe(true));
  });

  it("ac4_item_not_retryable_maps_to_a_message", async () => {
    await serve("demo_owner", { route: (r) => (r.path.endsWith("/retry") ? problem(409, "Only entries that failed or are waiting can be sent again.", "item_not_retryable") : undefined) });
    renderWithProviders(<AccountingScreen provider="xero" />);
    const log = await screen.findByRole("region", { name: "Sync log" });
    const rows = await within(log).findAllByTestId("accounting-log-row");
    fireEvent.click(within(rows[3]).getByRole("button", { name: /Retry/ }));
    await screen.findByText("This entry can't be sent again. It may already be sent or cancelled.");
  });
});

describe("one ledger and permissions (AC5)", () => {
  it("ac5_one_ledger_names_the_one_to_disconnect", async () => {
    await serve("demo_owner", {
      statuses: { zoho_books: null, xero: status("xero") },
      route: (r) => (r.method === "POST" && r.path.endsWith("/zoho_books/connect") ? problem(409, "Xero is already connected as this workspace's books. Disconnect it before connecting Zoho Books: two ledgers would book everything twice.", "accounting_already_connected", { provider: "xero" }) : undefined),
    });
    renderWithProviders(<AccountingScreen provider="zoho_books" />);
    const status_ = await screen.findByRole("region", { name: "Connection" });
    fireEvent.click(await within(status_).findByRole("button", { name: "Connect Zoho Books" }));
    await within(status_).findByText("Disconnect Xero first");
    expect(within(status_).getByText(/Xero is already connected as this workspace's books/)).toBeTruthy();
    expect(within(status_).getByRole("link", { name: "Open Xero" }).getAttribute("href")).toBe("/integrations/accounting/xero");
  });

  it("ac5_member_without_manage_sees_a_read_only_page", async () => {
    // demo_finance: finance:read, not integrations:manage.
    await serve("demo_finance");
    renderWithProviders(<AccountingScreen provider="xero" />);
    const form = await screen.findByRole("form", { name: "Mapping" });
    await screen.findByText(/need permission to manage integrations/);
    expect(within(form).queryByRole("button", { name: /^Save/ })).toBeNull();
    for (const box of within(form).getAllByRole("combobox")) expect((box as HTMLInputElement).disabled).toBe(true);
    const log = await screen.findByRole("region", { name: "Sync log" });
    await within(log).findAllByTestId("accounting-log-row");
    expect(within(log).queryByRole("button", { name: /Retry/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Disconnect" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Connect/ })).toBeNull();
  });

  it("ac5_options_forbidden_never_replaces_the_mapping", async () => {
    await serve("demo_finance", { route: (r) => (r.path.endsWith("/options") ? problem(403, "Your role doesn't allow this.", "permission_denied") : undefined) });
    renderWithProviders(<AccountingScreen provider="xero" />);
    const form = await screen.findByRole("form", { name: "Mapping" });
    expect((within(form).getByLabelText("Export sales") as HTMLInputElement).value).toBe("Export sales");
    // Read-only members never ask for the provider's lists.
    expect(requests.some((r) => r.path.endsWith("/options"))).toBe(false);
  });

  it("ac5_options_error_for_a_manager_keeps_the_form", async () => {
    await serve("demo_owner", { route: (r) => (r.path.endsWith("/options") ? problem(409, "Sign in again.", "provider_needs_reconnect") : undefined) });
    renderWithProviders(<AccountingScreen provider="xero" />);
    const form = await screen.findByRole("form", { name: "Mapping" });
    await screen.findByText("The list of Xero accounts couldn't be loaded.");
    expect(within(form).getByLabelText("Export sales")).toBeTruthy();
  });

  it("ac5_viewer_sees_no_access_without_requests", async () => {
    await serve("demo_viewer");
    renderWithProviders(<AccountingScreen provider="xero" />);
    await screen.findByText("You don't have access to this");
    expect(accountingRequests()).toEqual([]);
  });

  it("ac5_disconnect_asks_first", async () => {
    await serve("demo_owner");
    renderWithProviders(<AccountingScreen provider="xero" />);
    const status_ = await screen.findByRole("region", { name: "Connection" });
    fireEvent.click(await within(status_).findByRole("button", { name: "Disconnect" }));
    const dialog = await screen.findByRole("dialog", { name: "Disconnect Xero?" });
    expect(requests.some((r) => r.method === "DELETE")).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(requests.some((r) => r.method === "DELETE" && r.path === "/integrations/accounting/xero")).toBe(true));
  });
});

describe("mock mode (AC6)", () => {
  it("ac6_mock_mode_works_for_all_three_providers", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    for (const [provider, label] of [["xero", "Xero"], ["quickbooks", "QuickBooks Online"], ["zoho_books", "Zoho Books"]] as const) {
      resetSetupMocks();
      const { unmount } = renderWithProviders(<AccountingScreen provider={provider} />);
      const status_ = await screen.findByRole("region", { name: "Connection" });
      if (provider === "xero") {
        await screen.findByRole("form", { name: "Mapping" });
        await screen.findByRole("region", { name: "Sync log" });
      } else {
        await within(status_).findByRole("button", { name: `Connect ${label}` });
        expect(notConnected(provider).status).toBe("not_connected");
      }
      unmount();
    }
  });
});
