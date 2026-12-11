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
import { leadSourcesMock } from "@/lib/api/lead-sources";
import { leadSourcesTable, registerLeadSourceMockOps } from "@/lib/api/lead-sources/mock";
import { problem, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { LeadSourcesScreen } from "../lead-sources-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/lead-sources", useSearchParams: () => new URLSearchParams() }));

const WEBSITE = "00000061-0000-4000-8000-000000000001";

let client: QueryClient;
function renderScreen() {
  client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<LeadSourcesScreen />, { wrapper: Wrapper });
}

const dialog = (name: string | RegExp) => screen.findByRole("dialog", { name });
const table = () => screen.findByRole("table", { name: "Lead sources", hidden: true });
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
  registerLeadSourceMockOps();
  vi.restoreAllMocks();
});

describe("LEAD-01 lead sources (#150)", () => {
  it("ac5_list_states_loading_empty_error_no_access", async () => {
    const view = renderScreen();
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    const website = await rowOf("Website form");
    expect(within(website).getByText("Website")).toBeTruthy();
    expect(within(website).getByText("Active")).toBeTruthy();
    const marketplace = await rowOf("IndiaMART");
    expect(within(marketplace).getByText("Marketplace · indiamart")).toBeTruthy();
    expect(within(await rowOf("Alibaba inquiries")).getByText("Disabled")).toBeTruthy();
    expect(within(await rowOf("Alibaba inquiries")).getByText("No leads yet")).toBeTruthy();
    expect(within(await table()).queryByText("Old landing page")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Show archived" }));
    expect(within(await rowOf("Old landing page")).getByText("Archived")).toBeTruthy();
    view.unmount();

    leadSourcesTable.replaceAll([]);
    const empty = renderScreen();
    expect(await screen.findByText("No lead sources yet")).toBeTruthy();
    empty.unmount();

    defineMockOp("list_lead_sources", () => {
      throw problem(500, "The server had a problem.");
    });
    const failed = renderScreen();
    expect(await screen.findByText("This didn't load")).toBeTruthy();
    failed.unmount();
    registerLeadSourceMockOps();

    // Without settings:manage the screen says so and never asks for the list.
    setCurrentDemo("demo_viewer");
    const list = vi.spyOn(leadSourcesMock, "list");
    renderScreen();
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
    expect(list).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Add lead source" })).toBeNull();
  });

  it("ac1_create_shows_url_and_secret_once_and_warns_about_token_mode", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: clipboard }, configurable: true });
    renderScreen();
    await table();
    await user.click((await screen.findAllByRole("button", { name: "Add lead source" }))[0]);
    const form = await dialog("Add a lead source");
    const create = vi.spyOn(leadSourcesMock, "create");

    // Signed is the default and carries no warning; token mode warns.
    expect(within(form).queryByText(/Weaker security/)).toBeNull();
    await user.click(within(form).getByRole("combobox", { name: /How leads are checked/ }));
    await user.click(await screen.findByRole("option", { name: "Token in the URL (weaker)" }));
    expect(within(form).getByText(/Weaker security: anyone who learns the intake URL/)).toBeTruthy();
    await user.click(within(form).getByRole("combobox", { name: /How leads are checked/ }));
    await user.click(await screen.findByRole("option", { name: "Signed (recommended)" }));
    expect(within(form).queryByText(/Weaker security/)).toBeNull();

    // A name is required.
    await user.click(within(form).getByRole("button", { name: "Add source" }));
    expect(await within(form).findByText("Enter a name for this source.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    fireEvent.change(within(form).getByRole("textbox", { name: /^Name/ }), { target: { value: "Trade show form" } });
    await user.click(within(form).getByRole("button", { name: "Add source" }));

    const secret = await dialog("Lead source added");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: "Trade show form", kind: "website", auth_mode: "hmac", enabled: true, field_map: expect.objectContaining({ contact_name: "name", email: "email" }) }));
    expect(within(secret).getByText(/Copy the secret now/)).toBeTruthy();
    const url = secret.querySelector('[data-copy-value="lead-url"]')!.textContent!;
    expect(url).toMatch(/\/lead-intake\/lsk_/);
    const value = secret.querySelector('[data-copy-value="lead-secret"]')!.textContent!;
    expect(value).toMatch(/^lss_/);
    fireEvent.click(within(secret).getByRole("button", { name: /^Copy$/ }));
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(value));
    expect(await screen.findByText("Copied")).toBeTruthy();
    expect(everywhere()).not.toContain(value);

    // Only "I've saved it" closes it.
    expect(within(secret).queryByRole("button", { name: /close/i })).toBeNull();
    const esc = new Event("cancel", { cancelable: true });
    fireEvent(secret, esc);
    expect(esc.defaultPrevented).toBe(true);
    await user.click(within(secret).getByRole("button", { name: "I've saved it" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Lead source added" })).toBeNull());
    expect(within(await rowOf("Trade show form")).getByText("Website")).toBeTruthy();
    await act(async () => undefined);
    expect(document.documentElement.outerHTML).not.toContain(value);
    expect(everywhere()).not.toContain(value);
    for (const spy of consoleSpies) expect(JSON.stringify(spy.mock.calls)).not.toContain(value);
  });

  it("ac1_token_source_shows_only_the_url_and_has_no_rotate", async () => {
    const user = userEvent.setup();
    renderScreen();
    await table();
    await user.click((await screen.findAllByRole("button", { name: "Add lead source" }))[0]);
    const form = await dialog("Add a lead source");
    fireEvent.change(within(form).getByRole("textbox", { name: /^Name/ }), { target: { value: "Partner portal" } });
    await user.click(within(form).getByRole("combobox", { name: /How leads are checked/ }));
    await user.click(await screen.findByRole("option", { name: "Token in the URL (weaker)" }));
    await user.click(within(form).getByRole("button", { name: "Add source" }));
    const secret = await dialog("Lead source added");
    expect(within(secret).getByText(/no signing secret to keep/)).toBeTruthy();
    expect(secret.querySelector('[data-copy-value="lead-secret"]')).toBeNull();
    await user.click(within(secret).getByRole("button", { name: "I've saved it" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Lead source added" })).toBeNull());
    const drawer = await openDetail("Partner portal");
    expect(within(drawer).queryByRole("button", { name: "Rotate secret" })).toBeNull();
    expect(drawer.querySelector('[data-copy-value="lead-detail-url"]')!.textContent).toMatch(/\/lead-intake\/lsk_/);
  });

  it("ac2_field_mapping_presets_fill_and_save", async () => {
    const user = userEvent.setup();
    renderScreen();
    await table();
    await user.click((await screen.findAllByRole("button", { name: "Add lead source" }))[0]);
    const form = await dialog("Add a lead source");
    const key = (field: string) => within(form).getByRole("textbox", { name: `Their key: ${field}` }) as HTMLInputElement;
    // The generic form is the starting point.
    expect(key("Contact name").value).toBe("name");
    expect(key("Reference").value).toBe("id");
    // The IndiaMART preset fills the map and chooses a marketplace source checked by token.
    await user.click(within(form).getByRole("combobox", { name: /Start from/ }));
    await user.click(await screen.findByRole("option", { name: "IndiaMART" }));
    expect(key("Contact name").value).toBe("RESPONSE.SENDER_NAME");
    expect(key("Quantity").value).toBe("");
    expect(within(form).getByRole("combobox", { name: /Type/ }).textContent).toContain("Marketplace");
    expect((within(form).getByRole("textbox", { name: /Marketplace name/ }) as HTMLInputElement).value).toBe("indiamart");
    expect(within(form).getByText(/Weaker security/)).toBeTruthy();
    // Edit one key by hand, then save: the mapping is what the editor shows.
    fireEvent.change(key("Phone"), { target: { value: "RESPONSE.PHONE_2" } });
    fireEvent.change(within(form).getByRole("textbox", { name: /^Name/ }), { target: { value: "IndiaMART second account" } });
    const create = vi.spyOn(leadSourcesMock, "create");
    await user.click(within(form).getByRole("button", { name: "Add source" }));
    await dialog("Lead source added");
    expect(create).toHaveBeenCalledTimes(1);
    const body = create.mock.calls[0][0];
    expect(body).toMatchObject({ kind: "marketplace", marketplace: "indiamart", auth_mode: "token" });
    expect(body.field_map).toMatchObject({ contact_name: "RESPONSE.SENDER_NAME", phone: "RESPONSE.PHONE_2", source_ref: "RESPONSE.UNIQUE_QUERY_ID" });
    expect(body.field_map).not.toHaveProperty("quantity");
    await user.click(screen.getByRole("button", { name: "I've saved it" }));
  });

  it("ac2_a_mapping_with_no_field_is_refused_before_it_is_sent", async () => {
    const user = userEvent.setup();
    renderScreen();
    await table();
    await user.click((await screen.findAllByRole("button", { name: "Add lead source" }))[0]);
    const form = await dialog("Add a lead source");
    fireEvent.change(within(form).getByRole("textbox", { name: /^Name/ }), { target: { value: "Empty map" } });
    for (const box of within(form).getAllByRole("textbox", { name: /^Their key:/ })) fireEvent.change(box, { target: { value: "" } });
    const create = vi.spyOn(leadSourcesMock, "create");
    await user.click(within(form).getByRole("button", { name: "Add source" }));
    expect(await within(form).findByText("Map at least one field.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("switching a token source to signed makes a secret and shows it once", async () => {
    const user = userEvent.setup();
    const rotate = vi.spyOn(leadSourcesMock, "rotateSecret");
    renderScreen();
    const drawer = await openDetail("IndiaMART");
    await user.click(within(drawer).getByRole("button", { name: "Edit" }));
    const form = await dialog("Edit lead source");
    await user.click(within(form).getByRole("combobox", { name: /How leads are checked/ }));
    await user.click(await screen.findByRole("option", { name: "Signed (recommended)" }));
    await user.click(within(form).getByRole("button", { name: "Save" }));
    const secret = await dialog("New signing secret");
    expect(rotate).toHaveBeenCalledTimes(1);
    const value = secret.querySelector('[data-copy-value="lead-secret"]')!.textContent!;
    expect(value).toMatch(/^lss_/);
    await user.click(within(secret).getByRole("button", { name: "I've saved it" }));
    await act(async () => undefined);
    expect(everywhere()).not.toContain(value);
    // Changing something else on a token source rotates nothing.
    rotate.mockClear();
    const again = await openDetail("Alibaba inquiries");
    await user.click(within(again).getByRole("button", { name: "Edit" }));
    const f2 = await dialog("Edit lead source");
    fireEvent.change(within(f2).getByRole("textbox", { name: /^Name/ }), { target: { value: "Alibaba leads" } });
    await user.click(within(f2).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit lead source" })).toBeNull());
    expect(rotate).not.toHaveBeenCalled();
  });

  it("ac3_edit_uses_if_match_enable_rotate_and_archive", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: clipboard }, configurable: true });
    const update = vi.spyOn(leadSourcesMock, "update");
    renderScreen();
    let drawer = await openDetail("Website form");
    expect(drawer.querySelector('[data-copy-value="lead-detail-url"]')!.textContent).toMatch(/\/lead-intake\/lsk_synthetic01/);
    expect(within(drawer).queryByText(/lss_/)).toBeNull();
    fireEvent.click(within(drawer).getByRole("button", { name: "Copy URL" }));
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(expect.stringMatching(/\/lead-intake\/lsk_synthetic01/)));

    // Edit sends If-Match with the version and only the changed field.
    await user.click(within(drawer).getByRole("button", { name: "Edit" }));
    let form = await dialog("Edit lead source");
    fireEvent.change(within(form).getByRole("textbox", { name: /^Name/ }), { target: { value: "Main website form" } });
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(WEBSITE, { name: "Main website form" }, etagOf({ version: 2 })));
    expect(await screen.findByText("Saved")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit lead source" })).toBeNull());

    // 412: someone changed it meanwhile -> reload message.
    drawer = await openDetail("Main website form");
    await user.click(within(drawer).getByRole("button", { name: "Edit" }));
    form = await dialog("Edit lead source");
    const stored = leadSourcesTable.find(WEBSITE);
    leadSourcesTable.put({ ...stored, version: stored.version + 1 });
    fireEvent.change(within(form).getByRole("textbox", { name: /^Name/ }), { target: { value: "Mine" } });
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByText(/Someone changed this source/)).toBeTruthy();
    await user.click(within(form).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit lead source" })).toBeNull());

    // Rotate: asks first, then the new secret is shown once.
    drawer = await openDetail("Main website form");
    await user.click(within(drawer).getByRole("button", { name: "Rotate secret" }));
    const rotate = await dialog("Rotate the signing secret?");
    expect(within(rotate).getByText(/old one stops working at once/)).toBeTruthy();
    const rotateSpy = vi.spyOn(leadSourcesMock, "rotateSecret");
    await user.click(within(rotate).getByRole("button", { name: "Rotate secret" }));
    const secret = await dialog("New signing secret");
    expect(rotateSpy).toHaveBeenCalledWith(WEBSITE);
    const value = secret.querySelector('[data-copy-value="lead-secret"]')!.textContent!;
    expect(value).toMatch(/^lss_/);
    await user.click(within(secret).getByRole("button", { name: "I've saved it" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New signing secret" })).toBeNull());
    await act(async () => undefined);
    expect(document.documentElement.outerHTML).not.toContain(value);
    expect(everywhere()).not.toContain(value);

    // Switch off, then archive (asks first); the row then hides until "Show archived".
    drawer = await openDetail("Main website form");
    await user.click(within(drawer).getByRole("button", { name: "Switch off" }));
    expect(await screen.findByText("Lead source switched off")).toBeTruthy();
    await waitFor(async () => expect(within(await rowOf("Main website form")).getByText("Disabled")).toBeTruthy());
    await user.click(within(drawer).getByRole("button", { name: "Archive" }));
    const confirm = await dialog("Archive this lead source?");
    expect(within(confirm).getByText(/intake URL stops answering/)).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Lead sources", hidden: true })).queryByText("Main website form")).toBeNull());
    fireEvent.click(screen.getByRole("switch", { name: "Show archived" }));
    expect(within(await rowOf("Main website form")).getByText("Archived")).toBeTruthy();
  });
});
