import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { etagOf } from "@/lib/api/core/etag";
import { defineMockOp } from "@/lib/api/core/ops";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { webhooksMock } from "@/lib/api/webhooks";
import { deliveriesTable, registerWebhookMockOps, webhooksTable } from "@/lib/api/webhooks/mock";
import { problem, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { WebhooksScreen } from "../webhooks-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/webhooks", useSearchParams: () => new URLSearchParams() }));

const ERP_ID = "00000052-0000-4000-8000-000000000001";
const ERP_URL = "https://hooks.example.com/eximflow";
const FIN_URL = "https://erp.example.com/webhooks/eximflow";
const CRM_URL = "https://crm.example.com/hooks/parties";
const OLD_URL = "https://old.example.com/hook";
const FAILED_DELIVERY = "00000053-0000-4000-8000-000000000003";

let client: QueryClient;
function renderScreen() {
  // The app's own QueryClient defaults (gcTime 5 min), so "not in the cache" means what it says in the app.
  client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<WebhooksScreen />, { wrapper: Wrapper });
}

const dialog = (name: string | RegExp) => screen.findByRole("dialog", { name });
// `hidden`: the list stays in the DOM (inert) behind an open drawer.
const table = () => screen.findByRole("table", { name: "Webhooks", hidden: true });
const rowOf = async (text: string) => {
  const cell = await within(await table()).findByText(text);
  return cell.closest('[role="row"]') as HTMLElement;
};
async function openDetail(url: string, title: string) {
  fireEvent.click(await within(await table()).findByText(url));
  return dialog(title);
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
  registerWebhookMockOps();
  vi.restoreAllMocks();
});

describe("SET-20 webhooks (#167)", () => {
  it("ac1_list_states", async () => {
    const view = renderScreen();
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    const erp = await rowOf(ERP_URL);
    expect(within(erp).getByText("ERP shipment sync")).toBeTruthy();
    expect(within(erp).getByText("3 events")).toBeTruthy();
    expect(within(erp).getByText("Operations")).toBeTruthy();
    expect(within(erp).getByText("Active")).toBeTruthy();
    const fin = await rowOf(FIN_URL);
    expect(within(fin).getByText("Disabled — failing")).toBeTruthy();
    expect(within(fin).getByText("Finance")).toBeTruthy();
    expect(within(fin).getByText(/^since /)).toBeTruthy();
    expect(within(await rowOf(CRM_URL)).getByText("Disabled")).toBeTruthy();
    expect(within(await rowOf("https://docs.example.com/inbound/eximflow")).getByText("Documentation desk")).toBeTruthy();
    // Archived only on request.
    expect(within(await table()).queryByText(OLD_URL)).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Show archived" }));
    expect(within(await rowOf(OLD_URL)).getByText("Archived")).toBeTruthy();
    view.unmount();

    // Empty and error states.
    webhooksTable.replaceAll([]);
    const empty = renderScreen();
    expect(await screen.findByText("No webhooks yet")).toBeTruthy();
    empty.unmount();
    defineMockOp("list_webhook_subscriptions", () => {
      throw problem(500, "The server had a problem.");
    });
    renderScreen();
    expect(await screen.findByText("This didn't load")).toBeTruthy();
  });

  it("ac2_secret_shown_once_then_gone", async () => {
    const user = userEvent.setup();
    // user-event installs its own clipboard; put the spy back.
    Object.defineProperty(navigator, "clipboard", { value: { writeText: clipboard }, configurable: true });
    renderScreen();
    await table();
    await user.click((await screen.findAllByRole("button", { name: "Add webhook" }))[0]);
    const form = await dialog("Add webhook");
    // Events come from list_webhook_events with their samples; the default role (Viewer) can't read invoices.
    const invoice = await within(form).findByRole("checkbox", { name: /An invoice was finalised/ });
    await waitFor(() => expect((invoice as HTMLInputElement).disabled).toBe(true));
    expect(within(form).getAllByText("Needs “See invoices, payments and costs”").length).toBeGreaterThan(0);
    expect(within(form).getByLabelText("Sample payload for shipment.created").textContent).toContain('"ref": "SHP-2026-0042"');

    fireEvent.change(within(form).getByRole("textbox", { name: /Endpoint URL/ }), { target: { value: "http://hooks.example.com/new" } });
    await user.click(within(form).getByRole("combobox", { name: /Acts as/ }));
    await user.click(await screen.findByRole("option", { name: "Operations" }));
    await user.click(within(form).getByRole("checkbox", { name: /A shipment was created/ }));
    await user.click(within(form).getByRole("checkbox", { name: /A document was finalised/ }));
    const create = vi.spyOn(webhooksMock, "create");
    await user.click(within(form).getByRole("button", { name: "Add webhook" }));
    expect(await within(form).findByText("Use an https:// address.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    fireEvent.change(within(form).getByRole("textbox", { name: /Endpoint URL/ }), { target: { value: "https://hooks.example.com/new" } });
    await user.click(within(form).getByRole("button", { name: "Add webhook" }));

    const secret = await dialog("Copy your signing secret");
    expect(create).toHaveBeenCalledWith({ url: "https://hooks.example.com/new", event_types: ["document.finalized", "shipment.created"], role: "operations" });
    expect(within(secret).getByText("Copy now, it won't be shown again.")).toBeTruthy();
    const value = secret.querySelector("[data-secret]")!.textContent!;
    expect(value).toMatch(/^whsec_/);
    fireEvent.click(within(secret).getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(value));
    expect(await screen.findByText("Secret copied")).toBeTruthy();
    expect(everywhere()).not.toContain(value);

    // Only Done closes it.
    expect(within(secret).queryByRole("button", { name: /close/i })).toBeNull();
    const esc = new Event("cancel", { cancelable: true });
    fireEvent(secret, esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(screen.getByRole("dialog", { name: "Copy your signing secret" })).toBe(secret);

    await user.click(within(secret).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Copy your signing secret" })).toBeNull());
    // The new subscription is listed; afterwards only the hint is shown.
    const row = await rowOf("https://hooks.example.com/new");
    expect(within(row).getByText("2 events")).toBeTruthy();
    await act(async () => undefined);
    expect(document.documentElement.outerHTML).not.toContain(value);
    expect(everywhere()).not.toContain(value);
    for (const spy of consoleSpies) expect(JSON.stringify(spy.mock.calls)).not.toContain(value);
  });

  it("ac3_edit_enable_disable_archive_rotate_test", async () => {
    const user = userEvent.setup();
    const update = vi.spyOn(webhooksMock, "update");
    const test = vi.spyOn(webhooksMock, "test");
    renderScreen();

    // Send test event (202 → toast).
    let drawer = await openDetail(ERP_URL, "ERP shipment sync");
    await user.click(within(drawer).getByRole("button", { name: "Send test event" }));
    expect(await screen.findByText("Test event queued")).toBeTruthy();
    expect(test).toHaveBeenCalledWith(ERP_ID);

    // Edit with If-Match.
    await user.click(within(drawer).getByRole("button", { name: "Edit" }));
    let form = await dialog("Edit webhook");
    fireEvent.change(within(form).getByRole("textbox", { name: /Description/ }), { target: { value: "ERP feed" } });
    await user.click(within(form).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(ERP_ID, { description: "ERP feed" }, etagOf({ version: 3 })));
    expect(await screen.findByText("Webhook updated")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit webhook" })).toBeNull());

    // 412: someone else changed it meanwhile → reload message.
    drawer = await openDetail(ERP_URL, "ERP feed");
    await user.click(within(drawer).getByRole("button", { name: "Edit" }));
    form = await dialog("Edit webhook");
    const stored = webhooksTable.find(ERP_ID);
    webhooksTable.put({ ...stored, version: stored.version + 1 });
    fireEvent.change(within(form).getByRole("textbox", { name: /Description/ }), { target: { value: "Mine" } });
    await user.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await within(form).findByText("Someone changed this webhook; reload.")).toBeTruthy();
    expect(update).toHaveBeenLastCalledWith(ERP_ID, { description: "Mine" }, etagOf({ version: 4 }));
    await user.click(within(form).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit webhook" })).toBeNull());

    // Rotate: new secret once, with the old one's overlap.
    drawer = await openDetail(ERP_URL, "ERP feed");
    await user.click(within(drawer).getByRole("button", { name: "Rotate secret" }));
    const rotate = await dialog("Rotate the signing secret?");
    const hours = within(rotate).getByRole("textbox", { name: /Overlap in hours/ });
    expect((hours as HTMLInputElement).value).toBe("24");
    fireEvent.change(hours, { target: { value: "6" } });
    fireEvent.blur(hours);
    const rotateSpy = vi.spyOn(webhooksMock, "rotateSecret");
    await user.click(within(rotate).getByRole("button", { name: "Rotate secret" }));
    const secret = await dialog("Copy the new signing secret");
    expect(rotateSpy).toHaveBeenCalledWith(ERP_ID, 6);
    const value = secret.querySelector("[data-secret]")!.textContent!;
    expect(within(secret).getByText(/Old secret valid until/)).toBeTruthy();
    await user.click(within(secret).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Copy the new signing secret" })).toBeNull());
    await act(async () => undefined);
    expect(document.documentElement.outerHTML).not.toContain(value);
    expect(everywhere()).not.toContain(value);

    // Disable by hand, then enable the auto-disabled (failing) one.
    drawer = await openDetail(ERP_URL, "ERP feed");
    await user.click(within(drawer).getByRole("button", { name: "Disable" }));
    expect(await screen.findByText("Webhook disabled")).toBeTruthy();
    await waitFor(async () => expect(within(await rowOf(ERP_URL)).getByText("Disabled")).toBeTruthy());
    fireEvent.keyDown(drawer, { key: "Escape" });
    drawer = await openDetail(FIN_URL, "Accounts receivable");
    expect(within(drawer).getByText(/Disabled — failing since/)).toBeTruthy();
    expect(within(drawer).queryByRole("button", { name: "Send test event" })).toBeNull();
    await user.click(within(drawer).getByRole("button", { name: "Enable" }));
    expect(await screen.findByText("Webhook enabled")).toBeTruthy();
    await waitFor(async () => expect(within(await rowOf(FIN_URL)).getByText("Active")).toBeTruthy());

    // Archive asks first; the row then hides until "Show archived".
    await user.click(within(drawer).getByRole("button", { name: "Archive" }));
    const confirm = await dialog("Archive this webhook?");
    expect(within(confirm).getByText(/stops for good/)).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "Archive webhook" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Webhooks", hidden: true })).queryByText(FIN_URL)).toBeNull());
    fireEvent.click(screen.getByRole("switch", { name: "Show archived" }));
    expect(within(await rowOf(FIN_URL)).getByText("Archived")).toBeTruthy();
  });

  it("ac4_deliveries_payload_redeliver", async () => {
    const user = userEvent.setup();
    // A payload with markup is shown as text, never as HTML.
    const failed = deliveriesTable.find(FAILED_DELIVERY);
    deliveriesTable.put({ ...failed, payload: { ...failed.payload, note: "<b data-x>bold</b>" } });
    renderScreen();
    const drawer = await openDetail(ERP_URL, "ERP shipment sync");
    const log = await within(drawer).findByRole("table", { name: "Deliveries" });
    await waitFor(() => expect(within(log).getAllByRole("row")).toHaveLength(51));
    await user.click(within(drawer).getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(within(log).getAllByRole("row")).toHaveLength(61));
    for (const label of ["Pending", "Retrying", "Failed", "Succeeded"]) expect(within(log).getAllByText(label).length).toBeGreaterThan(0);

    // Filter by status.
    await user.click(within(drawer).getByRole("combobox", { name: /Status/ }));
    await user.click(await screen.findByRole("option", { name: "Failed" }));
    await waitFor(() => expect(within(within(drawer).getByRole("table", { name: "Deliveries" })).getAllByRole("row")).toHaveLength(2));
    const row = within(within(drawer).getByRole("table", { name: "Deliveries" })).getAllByRole("row")[1];
    expect(within(row).getByText("3")).toBeTruthy();
    expect(within(row).getByText("502")).toBeTruthy();

    // Open it: payload as text and the attempt log.
    await user.click(within(row).getByRole("button", { name: "Open delivery shipment.track_changed" }));
    const payload = (await within(drawer).findByText(/"schema_version"/, { selector: "pre" })) as HTMLElement;
    expect(payload.textContent).toContain('"type": "shipment.track_changed"');
    expect(payload.textContent).toContain("<b data-x>bold</b>");
    expect(payload.children).toHaveLength(0);
    expect(drawer.querySelector("b[data-x]")).toBeNull();
    const attempts = within(drawer).getByRole("table", { name: "Attempts" });
    expect(within(attempts).getAllByRole("row")).toHaveLength(4);
    expect(within(attempts).getAllByText("Bad Gateway").length).toBe(3);

    const redeliver = vi.spyOn(webhooksMock, "redeliver");
    await user.click(within(drawer).getByRole("button", { name: "Redeliver" }));
    expect(await screen.findByText("Redelivery queued")).toBeTruthy();
    expect(redeliver).toHaveBeenCalledWith(FAILED_DELIVERY);
    await user.click(within(drawer).getByRole("button", { name: "Back to deliveries" }));
    expect(await within(drawer).findByRole("table", { name: "Deliveries" })).toBeTruthy();
  });

  it("ac2_role_picker_offers_only_roles_within_your_access", async () => {
    const user = userEvent.setup();
    // An admin lacks finance:write, bank:reveal and bank:verify, so Finance (and Owner) can't be picked.
    setCurrentDemo("demo_admin");
    renderScreen();
    await table();
    await user.click((await screen.findAllByRole("button", { name: "Add webhook" }))[0]);
    const form = await dialog("Add webhook");
    await user.click(within(form).getByRole("combobox", { name: /Acts as/ }));
    expect(await screen.findByRole("option", { name: "Operations" })).toBeTruthy();
    const names = screen.getAllByRole("option").map((o) => o.textContent);
    expect(names).toEqual(expect.arrayContaining(["Admin", "Sales", "Operations", "Purchasing", "Viewer"]));
    expect(names).not.toContain("Finance");
    expect(names).not.toContain("Owner");
    await user.keyboard("{Escape}");
    await user.click(within(form).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add webhook" })).toBeNull());

    // Editing a subscription that already acts as Finance keeps that role visible.
    const drawer = await openDetail(FIN_URL, "Accounts receivable");
    await user.click(within(drawer).getByRole("button", { name: "Edit" }));
    const edit = await dialog("Edit webhook");
    expect(within(edit).getByRole("combobox", { name: /Acts as/ }).textContent).toContain("Finance");
  });

  it("ac5_no_write_without_permission", async () => {
    const list = vi.spyOn(webhooksMock, "list");
    setCurrentDemo("demo_viewer");
    const view = renderScreen();
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Webhooks" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add webhook" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Show archived" })).toBeNull();
    expect(list).not.toHaveBeenCalled();
    view.unmount();

    // The server's 403 shows the same no-access state.
    setCurrentDemo("demo_owner");
    defineMockOp("list_webhook_subscriptions", () => {
      throw problem(403, "You need integrations:manage.", { code: "permission_denied", details: { permission: "integrations:manage" } });
    });
    renderScreen();
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Webhooks" })).toBeNull();
  });
});
