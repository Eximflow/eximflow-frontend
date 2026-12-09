import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { etagOf } from "@/lib/api/core/etag";
import { defineMockOp } from "@/lib/api/core/ops";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { apiKeysMock } from "@/lib/api/api-keys";
import { apiKeysTable, registerApiKeyMockOps } from "@/lib/api/api-keys/mock";
import { problem, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ApiKeysScreen } from "../api-keys-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/api-keys", useSearchParams: () => new URLSearchParams() }));

const ERP_ID = "00000046-0000-4000-8000-000000000001";
const ERP_LABEL = "Read enquiries, quotations, sales orders and purchase orders";

let client: QueryClient;
function renderScreen() {
  // The app's own QueryClient defaults (gcTime 5 min), so "not in the cache" means what it says in the app.
  client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<ApiKeysScreen />, { wrapper: Wrapper });
}

const dialog = (name: string | RegExp) => screen.findByRole("dialog", { name });
const table = () => screen.findByRole("table", { name: "API keys" });
const rowOf = async (text: string) => {
  const cell = await within(await table()).findByText(text);
  return cell.closest('[role="row"]') as HTMLElement;
};
async function openDetail(name: string) {
  fireEvent.click(await within(await table()).findByText(name));
  return dialog(name);
}

/** Everything a cache or store could still hold, as text. */
function everywhere(): string {
  const queries = client.getQueryCache().getAll().map((q) => ({ key: q.queryKey, data: q.state.data, error: String(q.state.error ?? "") }));
  const mutations = client.getMutationCache().getAll().map((m) => ({ data: m.state.data, vars: m.state.variables, ctx: m.state.context, error: String(m.state.error ?? "") }));
  const storage: string[] = [];
  for (const s of [window.localStorage, window.sessionStorage]) for (let i = 0; i < s.length; i++) storage.push(`${s.key(i)}=${s.getItem(s.key(i)!)}`);
  return JSON.stringify({ queries, mutations, storage, url: window.location.href, title: document.title });
}

let clipboard: ReturnType<typeof vi.fn>;
let consoleSpies: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
  clipboard = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText: clipboard }, configurable: true });
  consoleSpies = (["log", "info", "debug", "warn", "error"] as const).map((m) => vi.spyOn(console, m));
});
afterEach(() => {
  setCurrentDemo(null);
  registerApiKeyMockOps();
  vi.restoreAllMocks();
});

describe("SET-19 API keys (#165)", () => {
  it("ac1_list_and_states", async () => {
    const view = renderScreen();
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    const erp = await rowOf("ERP sync");
    expect(within(erp).getByText("q7mx2kdl4ar9wb3t")).toBeTruthy();
    expect(within(erp).getByText("efk_q7mx2kdl4ar9wb3t")).toBeTruthy();
    await waitFor(() => expect(within(erp).getByText(new RegExp(ERP_LABEL))).toBeTruthy());
    expect(within(erp).getByText("Asha Mehta")).toBeTruthy();
    expect(within(erp).getByText("Active")).toBeTruthy();
    expect(within(await rowOf("BI dashboard")).getByText("Expired")).toBeTruthy();
    expect(within(await rowOf("h3vn6pc2tz7ks4ye")).getByText("Rotating")).toBeTruthy();
    await waitFor(() => expect(within(screen.getByRole("table", { name: "API keys" })).getByText("Lena Fischer (deactivated)")).toBeTruthy());
    // Revoked keys only on request.
    expect(within(await table()).queryByText("Old web shop")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Show revoked" }));
    const revoked = await rowOf("Old web shop");
    expect(within(revoked).getByText("Revoked")).toBeTruthy();
  });

  it("ac1_empty_and_error_states", async () => {
    apiKeysTable.replaceAll([]);
    const first = renderScreen();
    expect(await screen.findByText("No API keys yet")).toBeTruthy();
    first.unmount();
    defineMockOp("list_api_keys", () => {
      throw problem(500, "The server had a problem.");
    });
    renderScreen();
    expect(await screen.findByText("This didn't load")).toBeTruthy();
  });

  it("ac2_token_shown_once_then_gone", async () => {
    renderScreen();
    await table();
    fireEvent.click(await screen.findByRole("button", { name: "Create key" }));
    const form = await dialog("Create API key");
    fireEvent.change(within(form).getByRole("textbox", { name: /^Name/ }), { target: { value: "Customs broker" } });
    fireEvent.click(await within(form).findByRole("checkbox", { name: new RegExp(ERP_LABEL) }));
    fireEvent.click(within(form).getByRole("checkbox", { name: /Read shipments/ }));
    const create = vi.spyOn(apiKeysMock, "create");
    fireEvent.click(within(form).getByRole("button", { name: "Create key" }));

    const secret = await dialog("Copy your new key");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: "Customs broker", scopes: ["orders:read", "shipments:read"] }));
    expect(within(secret).getByText("Copy this key now. It won't be shown again.")).toBeTruthy();
    const token = secret.querySelector("[data-secret]")!.textContent!;
    expect(token).toMatch(/^efk_[a-z2-7]{16}\.[A-Za-z0-9_-]{43}$/);

    fireEvent.click(within(secret).getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(token));
    expect(await screen.findByText("Key copied")).toBeTruthy();

    // While open: the token is in the dialog only, never in a cache, storage or the URL.
    expect(everywhere()).not.toContain(token);

    // Only Done closes it: no close button, Esc (the dialog's cancel event) or backdrop click.
    expect(within(secret).queryByRole("button", { name: /close/i })).toBeNull();
    const esc = new Event("cancel", { cancelable: true });
    fireEvent(secret, esc);
    expect(esc.defaultPrevented).toBe(true);
    fireEvent.keyDown(secret, { key: "Escape" });
    fireEvent.click(secret);
    expect(screen.getByRole("dialog", { name: "Copy your new key" })).toBe(secret);
    expect(secret.querySelector("[data-secret]")!.textContent).toBe(token);

    fireEvent.click(within(secret).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Copy your new key" })).toBeNull());
    // The new key is listed by its public id only.
    expect(await within(await table()).findByText("Customs broker")).toBeTruthy();
    await act(async () => undefined);
    expect(document.documentElement.outerHTML).not.toContain(token);
    expect(everywhere()).not.toContain(token);
    expect(client.getMutationCache().getAll().every((m) => !JSON.stringify(m.state).includes(token))).toBe(true);
    for (const spy of consoleSpies) expect(JSON.stringify(spy.mock.calls)).not.toContain(token);
  });

  it("ac3_rotate_and_revoke", async () => {
    renderScreen();
    const drawer = await openDetail("ERP sync");
    fireEvent.click(within(drawer).getByRole("button", { name: "Rotate" }));
    const rotate = await dialog("Rotate ERP sync?");
    const hours = within(rotate).getByRole("textbox", { name: /Overlap in hours/ });
    expect((hours as HTMLInputElement).value).toBe("24");
    fireEvent.change(hours, { target: { value: "6" } });
    fireEvent.blur(hours);
    const spy = vi.spyOn(apiKeysMock, "rotate");
    fireEvent.click(within(rotate).getByRole("button", { name: "Rotate key" }));
    const secret = await dialog("Copy the new key for ERP sync");
    expect(spy).toHaveBeenCalledWith(ERP_ID, 6);
    const token = secret.querySelector("[data-secret]")!.textContent!;
    expect(token).toMatch(/^efk_/);
    expect(within(secret).getByText(/The old key keeps working until/)).toBeTruthy();
    fireEvent.click(within(secret).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "API keys" })).getAllByText("ERP sync")).toHaveLength(2));
    await waitFor(async () => expect(within(await rowOf("q7mx2kdl4ar9wb3t")).getByText("Rotating")).toBeTruthy());
    expect(document.documentElement.outerHTML).not.toContain(token);
    expect(everywhere()).not.toContain(token);

    // Revoke asks first, then the key is revoked (and hidden until "Show revoked").
    const price = await openDetail("Price list export");
    fireEvent.click(within(price).getByRole("button", { name: "Revoke" }));
    const confirm = await dialog("Revoke Price list export?");
    expect(within(confirm).getByText(/stop working at once/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole("button", { name: "Revoke key" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "API keys" })).queryByText("Price list export")).toBeNull());
    expect((await apiKeysMock.get("00000046-0000-4000-8000-000000000006")).state).toBe("revoked");
    fireEvent.click(screen.getByRole("switch", { name: "Show revoked" }));
    expect(within(await rowOf("Price list export")).getByText("Revoked")).toBeTruthy();
  });

  it("ac4_if_match_412", async () => {
    const update = vi.spyOn(apiKeysMock, "update");
    renderScreen();
    let drawer = await openDetail("ERP sync");
    fireEvent.click(within(drawer).getByRole("button", { name: "Edit" }));
    let form = await dialog("Edit ERP sync");
    fireEvent.change(within(form).getByRole("textbox", { name: /^Name/ }), { target: { value: "ERP sync (main)" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(ERP_ID, { name: "ERP sync (main)" }, etagOf({ version: 1 })));
    expect(await screen.findByText("Key updated")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit ERP sync" })).toBeNull());

    // Someone else changes it while this screen still holds version 2.
    drawer = await openDetail("ERP sync (main)");
    fireEvent.click(within(drawer).getByRole("button", { name: "Edit" }));
    form = await dialog("Edit ERP sync (main)");
    const row = apiKeysTable.find(ERP_ID);
    apiKeysTable.put({ ...row, version: row.version + 1 });
    fireEvent.change(within(form).getByRole("textbox", { name: /^Name/ }), { target: { value: "Mine" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await within(form).findByText("Someone changed this key; reload.")).toBeTruthy();
    expect(update).toHaveBeenLastCalledWith(ERP_ID, { name: "Mine" }, etagOf({ version: 2 }));
    fireEvent.click(within(form).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit ERP sync (main)" })).toBeNull());

    // Clearing the rate limit on edit is pointed out, not silently ignored.
    drawer = await openDetail("BI dashboard");
    fireEvent.click(within(drawer).getByRole("button", { name: "Edit" }));
    form = await dialog("Edit BI dashboard");
    const calls = update.mock.calls.length;
    fireEvent.change(within(form).getByRole("textbox", { name: /Requests per minute/ }), { target: { value: "" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await within(form).findByText("Enter a whole number from 1 to 6000.")).toBeTruthy();
    expect(update.mock.calls.length).toBe(calls);
    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit ERP sync (main)" })).toBeNull());
  });

  it("ac5_request_log_outcomes", async () => {
    renderScreen();
    const drawer = await openDetail("ERP sync");
    const log = await within(drawer).findByRole("table");
    await waitFor(() => expect(within(log).getAllByRole("row")).toHaveLength(51));
    fireEvent.click(within(drawer).getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(within(log).getAllByRole("row")).toHaveLength(65));
    for (const label of ["Allowed", "Not in the public API", "Missing scope", "IP not allowed", "Rate limited"]) expect(within(log).getAllByText(label).length).toBeGreaterThan(0);
    expect(within(drawer).queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("ac6_row_menu_has_no_write_actions_without_permission", async () => {
    const menuItems = async () => {
      const trigger = within(await rowOf("ERP sync")).getByRole("button", { name: /actions/i });
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
      fireEvent.keyDown(trigger, { key: "Enter" });
      await screen.findByRole("menuitem", { name: "Details" });
      return screen.getAllByRole("menuitem").map((m) => m.textContent);
    };
    const owner = renderScreen();
    await screen.findByRole("button", { name: "Create key" });
    expect(await menuItems()).toEqual(["Details", "Edit", "Rotate", "Revoke"]);
    owner.unmount();

    setCurrentDemo("demo_viewer");
    renderScreen();
    await screen.findByText("Only people who manage integrations can create or change keys.");
    expect(await menuItems()).toEqual(["Details"]);
  });

  it("ac6_no_write_without_permission", async () => {
    setCurrentDemo("demo_viewer");
    const view = renderScreen();
    await rowOf("ERP sync");
    expect(await screen.findByText("Only people who manage integrations can create or change keys.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create key" })).toBeNull();
    const drawer = await openDetail("ERP sync");
    for (const name of ["Edit", "Rotate", "Revoke"]) expect(within(drawer).queryByRole("button", { name })).toBeNull();
    view.unmount();

    defineMockOp("list_api_keys", () => {
      throw problem(403, "You need tenant:read.", { code: "permission_denied", details: { permission: "tenant:read" } });
    });
    renderScreen();
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "API keys" })).toBeNull();
  });
});
