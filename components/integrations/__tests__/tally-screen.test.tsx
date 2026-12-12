import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockMe } from "@/lib/api/me/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import type { BridgeKey, SyncItem, TallyStatus } from "@/lib/api/tally";
import { bridgeKeyFixtures, mappingsFixture, syncLogFixtures } from "@/lib/api/tally/fixtures";
import { mockTallyStatus } from "@/lib/api/tally/mock";
import { TallyScreen } from "../tally-screen";
import { IntegrationsScreen } from "../integrations-screen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/integrations/tally",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

type Req = { method: string; path: string; query: URLSearchParams; body: unknown };
type Route = (r: Req) => Response | undefined;
let requests: Req[] = [];

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json", ...headers } });

/**
 * The screen in http mode against a stubbed backend: `/me` for the persona, the Tally operations from the
 * typed fixtures (`overrides` swaps parts, `route` answers a request first). Every request is recorded.
 */
async function serve(persona: DemoSubject, opts: { status?: Partial<TallyStatus>; log?: SyncItem[]; keys?: BridgeKey[]; route?: Route } = {}) {
  setApiMode("mock");
  setCurrentDemo(persona);
  const me = mockMe();
  const status = { ...(await mockTallyStatus()), ...opts.status };
  const log = opts.log ?? syncLogFixtures();
  const keys = opts.keys ?? bridgeKeyFixtures();
  const mappings = mappingsFixture();
  requests = [];
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init: RequestInit = {}) => {
      const url = new URL(String(u), "http://localhost");
      const path = url.pathname.replace(/^.*\/api\/v1/, "");
      const r: Req = { method: init.method ?? "GET", path, query: url.searchParams, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) };
      requests.push(r);
      const custom = opts.route?.(r);
      if (custom) return custom;
      const key = `${r.method} ${path}`;
      if (key === "GET /me") return json(me);
      if (key === "GET /integrations") return json({ providers: [] });
      if (key === "GET /integrations/tally") return json(status);
      if (key === "GET /integrations/tally/mappings") return json(mappings, 200, { ETag: `W/"${mappings.version}"` });
      if (key === "PUT /integrations/tally/mappings") return json({ ...mappings, ...(r.body as object), version: mappings.version + 1 });
      if (key === "GET /integrations/tally/sync-log") return json({ items: log, next_cursor: null });
      if (key === "POST /integrations/tally/masters/refresh") return json({ item: log[0], created: true }, 202);
      const retry = /^POST \/integrations\/tally\/sync-log\/([^/]+)\/retry$/.exec(key);
      if (retry) return json({ ...log.find((i) => i.id === retry[1])!, status: "pending", can_retry: false });
      if (key === "GET /integrations/tally/bridge-keys") return json({ items: keys, next_cursor: null });
      if (key === "POST /integrations/tally/bridge-keys") return json({ ...keys[0], id: "new-key", label: (r.body as { label: string }).label, hint: "eftb_newkey01", token: "eftb_SECRET_once_only_123" }, 201);
      return json({ title: "Not found", status: 404 }, 404);
    }),
  );
}

const tallyRequests = () => requests.filter((r) => r.path.startsWith("/integrations/tally"));

function renderTally() {
  return renderWithProviders(<TallyScreen />);
}

beforeEach(() => resetSetupMocks());
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("TLY-01 status (AC1)", () => {
  it("ac1_status_shows_connection_bridges_counts_and_missing_mappings", async () => {
    await serve("demo_owner");
    renderTally();
    const status = await screen.findByRole("region", { name: "Connection" });
    await within(status).findByText("ACCOUNTS-PC-02");
    expect(within(status).getByText("CA-LAPTOP")).toBeTruthy();
    expect(within(status).getAllByTestId("tally-bridge")).toHaveLength(2);
    // One warning, on the bridge whose company isn't open.
    const closed = within(status).getAllByText(/The company isn't open in Tally on this computer/);
    expect(closed).toHaveLength(1);
    expect(closed[0].closest("li")!.textContent).toContain("CA-LAPTOP");
    expect(within(status).getByText("Bridge 1.4.2")).toBeTruthy();
    expect(within(status).getByText("TallyPrime 5.1")).toBeTruthy();
    expect(within(status).getAllByText("Online").length).toBeGreaterThan(0);
    expect(within(status).getByText("Meridian Exports Pvt Ltd (2026-27)")).toBeTruthy();
    const fact = (label: string) => within(status).getByText(label).parentElement!.textContent;
    expect(fact("Waiting to send")).toBe("Waiting to send2"); // pending 1 + leased 1
    expect(fact("Needs attention")).toBe("Needs attention2");
    expect(fact("Failed")).toBe("Failed1");
    expect(fact("In Tally")).toBe("In Tally2");
    expect(within(status).getByText(/^Last sent/)).toBeTruthy();
    expect(within(status).getByText("Choose the bank charges ledger in Tally settings, then this is sent by itself.")).toBeTruthy();
    cleanup();

    const words = { not_set_up: "Not set up", waiting_for_bridge: "Waiting for the bridge", offline: "Offline", online: "Online" } as const;
    for (const [connection, label] of Object.entries(words)) {
      await serve("demo_owner", { status: { connection: connection as TallyStatus["connection"], company: null } });
      renderTally();
      const region = await screen.findByRole("region", { name: "Connection" });
      await waitFor(() => expect(within(region).getAllByText(label).length).toBeGreaterThan(0));
      expect(within(region).getByText("Not set")).toBeTruthy();
      cleanup();
    }
  });

  it("ac1_not_set_up_shows_setup_steps", async () => {
    await serve("demo_owner", { status: { connection: "not_set_up", bridges: [], active_keys: 0, last_seen_at: null } });
    renderTally();
    const setup = await screen.findByRole("region", { name: "Set up the Tally bridge" });
    const status = screen.getByRole("region", { name: "Connection" });
    expect(setup.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(setup).getAllByRole("listitem")).toHaveLength(3);
    expect(within(setup).getByText(/XML server on port 9000/)).toBeTruthy();
    expect(within(status).getByText("No Tally bridge has connected yet.")).toBeTruthy();
    expect(document.querySelector('a[href*="/downloads/"]')).toBeNull();
    // Only one copy of the steps.
    expect(screen.getAllByRole("region", { name: "Set up the Tally bridge" })).toHaveLength(1);
  });
});

describe("TLY-01 mapping (AC2)", () => {
  it("ac2_field_error_from_422_shows_under_field", async () => {
    const detail = "A ledger name can use only these fields: country, currency, display_name, legal_name.";
    await serve("demo_owner", {
      route: (r) => (r.method === "PUT" ? json({ title: "Unprocessable", status: 422, detail, details: { code: "template_tokens", field: "party_ledger_template" } }, 422) : undefined),
    });
    renderTally();
    const input = await screen.findByLabelText("Customer ledger name");
    fireEvent.change(input, { target: { value: "{name}" } });
    fireEvent.click(screen.getByRole("button", { name: "Save mapping" }));
    await screen.findByText(detail);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const put = requests.find((r) => r.method === "PUT")!;
    expect((put.body as { party_ledger_template: string }).party_ledger_template).toBe("{name}");
  });

  it("shows the conflict text on 412 and saves with If-Match otherwise", async () => {
    let first = true;
    await serve("demo_owner", {
      route: (r) => {
        if (r.method !== "PUT" || !first) return undefined;
        first = false;
        return json({ title: "Precondition failed", status: 412, detail: "stale" }, 412);
      },
    });
    renderTally();
    const input = await screen.findByLabelText("Customer ledger name");
    fireEvent.change(input, { target: { value: "{display_name}" } });
    fireEvent.click(screen.getByRole("button", { name: "Save mapping" }));
    await screen.findByText("Someone else changed the mapping. Reload to see it, then make your change again.");
    fireEvent.click(screen.getByRole("button", { name: "Save mapping" }));
    await waitFor(() => expect(requests.filter((r) => r.method === "PUT")).toHaveLength(2));
  });

  it("ac2_finance_read_only_member_sees_read_only_form", async () => {
    // demo_admin: finance:read and integrations:manage, not finance:write.
    await serve("demo_admin");
    renderTally();
    const form = await screen.findByRole("form", { name: "Mapping" });
    await within(form).findByLabelText("Customer ledger name");
    expect(within(form).queryByRole("button", { name: "Save mapping" })).toBeNull();
    for (const box of within(form).getAllByRole("combobox")) expect((box as HTMLInputElement).disabled).toBe(true);
    expect((within(form).getByLabelText("Customer ledger name") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/Changing the mapping needs permission/)).toBeTruthy();
    // Retry and keys stay available to them.
    await screen.findAllByRole("button", { name: "Retry" });
    expect(screen.getByRole("region", { name: "Bridge keys" })).toBeTruthy();
    // The mapping's picker lists the Tally ledgers.
    expect(within(form).getByLabelText("GST ledger")).toBeTruthy();
  });
});

describe("TLY-01 sync log (AC3)", () => {
  it("ac3_retry_only_when_can_retry", async () => {
    await serve("demo_owner");
    renderTally();
    const log = await screen.findByRole("region", { name: "Sync log" });
    await within(log).findAllByTestId("tally-log-row");
    const rows = within(log).getAllByTestId("tally-log-row");
    const fixtures = syncLogFixtures();
    rows.forEach((row, i) => expect(!!within(row).queryByRole("button", { name: "Retry" })).toBe(fixtures[i].can_retry));
    // Status labels and messages come from the server.
    expect(within(log).getByText("Replaced by a newer version")).toBeTruthy();
    expect(within(log).getByText("Group 'Export Debtors ' does not exist")).toBeTruthy();
    const failed = rows[3];
    expect(within(failed).getByRole("link", { name: "Hanseatic Chemie GmbH" }).getAttribute("href")).toContain(fixtures[3].source_id);
    fireEvent.click(within(failed).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(requests.some((r) => r.method === "POST" && r.path.endsWith(`/sync-log/${fixtures[3].id}/retry`))).toBe(true));
    const retry = requests.find((r) => r.path.endsWith("/retry"))!;
    expect(retry.body).toBeUndefined();

    // Filters go to the server as query params.
    fireEvent.click(within(log).getByRole("tab", { name: "Failed" }));
    await waitFor(() => expect(requests.some((r) => r.path === "/integrations/tally/sync-log" && r.query.get("status") === "failed")).toBe(true));
  });

  it("ac3_in_doubt_offers_already_in_tally", async () => {
    await serve("demo_owner");
    renderTally();
    const log = await screen.findByRole("region", { name: "Sync log" });
    const buttons = await within(log).findAllByRole("button", { name: "It's already in Tally" });
    expect(buttons).toHaveLength(1);
    const row = buttons[0].closest("li")!;
    expect(row.textContent).toContain("INV/26-27/0211");
    expect(within(row).getByRole("button", { name: "Retry" })).toBeTruthy();
    fireEvent.click(buttons[0]);
    const dialog = await screen.findByRole("dialog", { name: "Mark INV/26-27/0211 as already in Tally?" });
    expect(requests.some((r) => r.path.endsWith("/retry"))).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark as in Tally" }));
    await waitFor(() => expect(requests.some((r) => r.path.endsWith("/retry"))).toBe(true));
    expect(requests.find((r) => r.path.endsWith("/retry"))!.body).toEqual({ confirm_in_tally: true });
  });
});

describe("TLY-01 bridge keys (AC4)", () => {
  it("ac4_new_key_token_shown_once_then_gone", async () => {
    await serve("demo_owner");
    const { client } = renderTally();
    const keys = await screen.findByRole("region", { name: "Bridge keys" });
    await within(keys).findAllByTestId("tally-key");
    expect(within(keys).getByText("Expiring")).toBeTruthy();
    fireEvent.click(within(keys).getByRole("button", { name: "New key" }));
    const create = await screen.findByRole("dialog", { name: "New bridge key" });
    fireEvent.change(within(create).getByLabelText("Name"), { target: { value: "Accounts PC" } });
    fireEvent.click(within(create).getByRole("button", { name: "Create key" }));
    const shown = await screen.findByRole("dialog", { name: "Your new bridge key" });
    expect(within(shown).getByText("eftb_SECRET_once_only_123")).toBeTruthy();
    expect(within(shown).getByText(/you won't see it again/)).toBeTruthy();
    const post = requests.find((r) => r.method === "POST" && r.path === "/integrations/tally/bridge-keys")!;
    expect(post.body).toEqual({ label: "Accounts PC" });
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.click(within(shown).getByRole("button", { name: "Copy key" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("eftb_SECRET_once_only_123"));
    fireEvent.click(within(shown).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByText("eftb_SECRET_once_only_123")).toBeNull());
    // Never cached: no query and no mutation still holds it.
    await waitFor(() => expect(client.getMutationCache().getAll().some((m) => JSON.stringify(m.state.data ?? null).includes("SECRET"))).toBe(false));
    const cached = JSON.stringify([client.getQueryCache().getAll().map((q) => q.state.data), client.getMutationCache().getAll().map((m) => m.state.data)]);
    expect(cached).not.toContain("SECRET");
    expect(JSON.stringify({ ...localStorage })).not.toContain("SECRET");
    // Opening the dialog again shows no secret, only the form.
    fireEvent.click(within(keys).getByRole("button", { name: "New key" }));
    await screen.findByRole("dialog", { name: "New bridge key" });
    expect(screen.queryByText("eftb_SECRET_once_only_123")).toBeNull();
  });

  it("ac4_no_keys_section_without_integrations_manage", async () => {
    await serve("demo_finance");
    renderTally();
    await screen.findByRole("region", { name: "Connection" });
    await screen.findByRole("form", { name: "Mapping" });
    expect(screen.queryByRole("region", { name: "Bridge keys" })).toBeNull();
    expect(requests.some((r) => r.path.includes("/bridge-keys"))).toBe(false);
    // finance:write may still retry and save.
    expect(await screen.findAllByRole("button", { name: "Retry" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Save mapping" })).toBeTruthy();
  });
});

describe("no access and the Integrations tile (AC5)", () => {
  it("ac5_viewer_sees_no_access_without_requests", async () => {
    await serve("demo_viewer");
    renderTally();
    await screen.findByText("You don't have access to this");
    await waitFor(() => expect(requests.some((r) => r.path === "/me")).toBe(true));
    expect(tallyRequests()).toEqual([]);
  });

  it("ac5_tile_shows_status_without_sync_now", async () => {
    await serve("demo_owner");
    renderWithProviders(<IntegrationsScreen />);
    const tile = await screen.findByRole("region", { name: "Tally" });
    await within(tile).findByText("Online");
    expect(within(tile).getByText(/Meridian Exports Pvt Ltd \(2026-27\)/)).toBeTruthy();
    expect(within(tile).getByText("1 failed")).toBeTruthy();
    expect(within(tile).getByText("2 need a look")).toBeTruthy();
    expect(within(tile).getByRole("link", { name: "Tally settings" }).getAttribute("href")).toBe("/integrations/tally");
    expect(screen.queryByRole("button", { name: /Sync now/ })).toBeNull();
    cleanup();

    await serve("demo_viewer");
    renderWithProviders(<IntegrationsScreen />);
    const viewerTile = await screen.findByRole("region", { name: "Tally" });
    await waitFor(() => expect(requests.some((r) => r.path === "/me")).toBe(true));
    expect(within(viewerTile).getByRole("link", { name: "Tally settings" })).toBeTruthy();
    expect(within(viewerTile).queryByText("Online")).toBeNull();
    expect(tallyRequests()).toEqual([]);
    expect(screen.queryByRole("button", { name: /Sync now/ })).toBeNull();
  });
});

describe("Integrations tile counts (AC5)", () => {
  const counts = { pending: 0, leased: 0, succeeded: 4, cancelled: 0, superseded: 0 };
  it("shows failures only when nothing needs a look", async () => {
    await serve("demo_owner", { status: { counts: { ...counts, failed: 2, needs_attention: 0 } } });
    renderWithProviders(<IntegrationsScreen />);
    const tile = await screen.findByRole("region", { name: "Tally" });
    await within(tile).findByText("2 failed");
    expect(within(tile).queryByText(/need(s)? a look/)).toBeNull();
  });
  it("shows the needs-a-look count only when nothing failed", async () => {
    await serve("demo_owner", { status: { counts: { ...counts, failed: 0, needs_attention: 1 } } });
    renderWithProviders(<IntegrationsScreen />);
    const tile = await screen.findByRole("region", { name: "Tally" });
    await within(tile).findByText("1 needs a look");
    expect(within(tile).queryByText(/failed/)).toBeNull();
  });
});

describe("states (AC7)", () => {
  it("ac7_empty_and_error_states", async () => {
    await serve("demo_owner", { log: [], keys: [] });
    renderTally();
    await screen.findByText("Nothing sent to Tally yet");
    await screen.findByText("No keys yet");
    cleanup();

    await serve("demo_owner", { route: (r) => (r.path === "/integrations/tally/sync-log" || r.path === "/integrations/tally/bridge-keys" ? json({ title: "Server error", status: 500 }, 500) : undefined) });
    renderTally();
    const log = await screen.findByRole("region", { name: "Sync log" });
    await within(log).findByRole("button", { name: /try again/i });
    const keys = screen.getByRole("region", { name: "Bridge keys" });
    await within(keys).findByRole("button", { name: /try again/i });
  });
});
