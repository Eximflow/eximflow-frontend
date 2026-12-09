import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { ENTITY_HK, ENTITY_IN } from "@/lib/api/entities/fixtures";
import { entitiesTable, entitySeriesTable } from "@/lib/api/entities/mock";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => "/settings/entities",
}));

const { EntitiesScreen } = await import("../entities-screen");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

function renderScreen() {
  return render(
    <Providers>
      <EntitiesScreen />
    </Providers>,
  );
}

beforeEach(() => {
  resetSetupMocks();
  nav.search = "";
  nav.replace.mockReset();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

/** The table (or card list) row for an entity code. */
const rowOf = async (code: string) => (await screen.findByText(code)).closest("[role=row], li") as HTMLElement;

describe("SET-18 legal entities (#166)", () => {
  it("ac1_list_states", async () => {
    const user = userEvent.setup();
    const view = renderScreen();
    expect(view.container.querySelector("[aria-busy='true'], .skeleton")).toBeTruthy();
    const inRow = within(await rowOf("SYN-IN"));
    expect(inRow.getByText("Default")).toBeTruthy();
    expect(inRow.getByText("Synthetic Exports Pvt Ltd")).toBeTruthy();
    expect(inRow.getByText("India")).toBeTruthy();
    expect(inRow.getByText("INR")).toBeTruthy();
    const hkRow = within(await rowOf("SYN-HK"));
    expect(hkRow.getByText("HKD")).toBeTruthy();
    expect(hkRow.queryByText("Default")).toBeNull();
    // Archived entities stay out of the list until asked for.
    expect(screen.queryByText("SYN-OLD")).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "Show archived" }));
    expect(await screen.findByText("SYN-OLD")).toBeTruthy();
  });

  it("ac1_empty_and_error_states", async () => {
    entitiesTable.replaceAll([]);
    const { unmount } = renderScreen();
    expect(await screen.findByText("No legal entities yet")).toBeTruthy();
    unmount();
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async () => json({ title: "Server error", status: 500, detail: "Something broke." }, 500)));
    renderScreen();
    expect(await screen.findByRole("alert", undefined, { timeout: 8000 })).toBeTruthy();
  });

  it("ac1_read_only_without_settings_manage", async () => {
    setCurrentDemo("demo_viewer");
    renderScreen();
    await rowOf("SYN-IN");
    expect(screen.queryByRole("button", { name: "Add legal entity" })).toBeNull();
    expect(screen.getByText("Owners and admins change legal entities.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Actions for/ })).toBeNull();
  });

  it("ac2_create_edit_default_delete_409", async () => {
    const user = userEvent.setup();
    renderScreen();
    await rowOf("SYN-HK");

    // Create: per-field problems first, then a good entity.
    await user.click(screen.getByRole("button", { name: "Add legal entity" }));
    const form = await screen.findByRole("dialog", { name: "Add legal entity" });
    await user.click(within(form).getByRole("button", { name: "Add entity" }));
    expect(await within(form).findAllByText(/is required|Enter the|Choose/)).not.toHaveLength(0);
    await user.type(within(form).getByRole("textbox", { name: /Entity code/ }), "SYN-AE");
    await user.type(within(form).getByRole("textbox", { name: /Legal name/ }), "Synthetic Gulf FZE");
    await user.click(within(form).getByRole("combobox", { name: /Country/ }));
    await user.click(await screen.findByRole("option", { name: /United Arab Emirates/ }));
    await user.click(within(form).getByRole("combobox", { name: /Base currency/ }));
    await user.click(await screen.findByRole("option", { name: /AED/ }));
    await user.click(within(form).getByRole("button", { name: "Add entity" }));
    expect(await screen.findByText("SYN-AE")).toBeTruthy();
    const created = entitiesTable.all().find((e) => e.code === "SYN-AE")!;
    expect(created).toMatchObject({ country: "AE", base_currency: "AED", is_default: false, version: 1 });

    // Edit sends If-Match: a second save would be refused if the version were stale.
    await user.click(within(await rowOf("SYN-HK")).getByRole("button", { name: "Actions for SYN-HK" }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const edit = await screen.findByRole("dialog", { name: "Edit SYN-HK" });
    const name = within(edit).getByRole("textbox", { name: /Legal name/ });
    await user.clear(name);
    await user.type(name, "Synthetic Trading (HK) Limited");
    await user.click(within(edit).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Synthetic Trading (HK) Limited")).toBeTruthy();
    expect(entitiesTable.find(ENTITY_HK).version).toBe(2);

    // Make default moves the badge.
    await user.click(within(await rowOf("SYN-HK")).getByRole("button", { name: "Actions for SYN-HK" }));
    await user.click(await screen.findByRole("menuitem", { name: "Make default" }));
    await waitFor(() => expect(within(screen.getByText("SYN-HK").closest("[role=row], li") as HTMLElement).getByText("Default")).toBeTruthy());
    expect(entitiesTable.find(ENTITY_IN).is_default).toBe(false);

    // Delete: refused while the entity has records (the backend's reason is shown), allowed when it has none.
    await user.click(within(await rowOf("SYN-IN")).getByRole("button", { name: "Actions for SYN-IN" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    const confirm = await screen.findByRole("dialog", { name: "Remove SYN-IN?" });
    await user.click(within(confirm).getByRole("button", { name: "Remove entity" }));
    expect(await within(confirm).findByText(/has records/)).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));

    await user.click(within(await rowOf("SYN-AE")).getByRole("button", { name: "Actions for SYN-AE" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Remove SYN-AE?" })).getByRole("button", { name: "Remove entity" }));
    await waitFor(() => expect(screen.queryByText("SYN-AE")).toBeNull());
    expect(entitiesTable.find(created.id).archived_at).toBeTruthy();
  });

  it("ac3_numbering_series", async () => {
    const user = userEvent.setup();
    renderScreen();
    await user.click(await rowOf("SYN-HK"));
    const drawer = await screen.findByRole("dialog", { name: "SYN-HK" });
    // Profile: registrations and counts.
    expect(await within(drawer).findByText("Business registration number")).toBeTruthy();
    expect(within(drawer).getByText("12345678-000")).toBeTruthy();
    expect(within(drawer).getByText("bank account")).toBeTruthy();
    await user.click(within(drawer).getByRole("tab", { name: "Numbering" }));
    expect(await within(drawer).findByText("Commercial invoices")).toBeTruthy();
    await user.click(within(drawer).getByRole("button", { name: "Edit Commercial invoices numbering" }));
    const tpl = await within(drawer).findByRole("textbox", { name: "Template" });
    await user.clear(tpl);
    await user.type(tpl, "HKX-{{yyyy}-{{seq:5}");
    // Live preview follows the template.
    expect(await within(drawer).findAllByText(/HKX-\d{4}-\d{5}/)).not.toHaveLength(0);
    await user.click(within(drawer).getByRole("button", { name: "Save series" }));
    expect(await within(drawer).findByText("HKX-{yyyy}-{seq:5}")).toBeTruthy();
    expect(entitySeriesTable.find(`${ENTITY_HK}:invoice`)).toMatchObject({ template: "HKX-{yyyy}-{seq:5}", version: 2 });
    // The other entity's series is untouched.
    expect(entitySeriesTable.find(`${ENTITY_IN}:invoice`).template).toBe("SYN/{fy}/{seq:4}");
  });

  it("ac3_set_up_a_series_the_entity_does_not_have_yet", async () => {
    const user = userEvent.setup();
    renderScreen();
    await user.click(await rowOf("SYN-HK"));
    const drawer = await screen.findByRole("dialog", { name: "SYN-HK" });
    await user.click(await within(drawer).findByRole("tab", { name: "Numbering" }));
    // Every document series is listed; those without an entity series say they use the workspace's.
    expect((await within(drawer).findAllByText("Uses the workspace series")).length).toBeGreaterThan(5);
    expect(entitySeriesTable.maybe(`${ENTITY_HK}:purchase_order`)).toBeUndefined();
    await user.click(within(drawer).getByRole("button", { name: "Set up Purchase orders numbering for this entity" }));
    const tpl = await within(drawer).findByRole("textbox", { name: "Template" });
    await user.clear(tpl);
    await user.type(tpl, "HKPO-{{seq:4}");
    await user.click(within(drawer).getByRole("button", { name: "Save series" }));
    await waitFor(() => expect(entitySeriesTable.maybe(`${ENTITY_HK}:purchase_order`)).toMatchObject({ template: "HKPO-{seq:4}", version: 1 }));
    expect(await within(drawer).findByText("HKPO-{seq:4}")).toBeTruthy();
  });

  it("ac2_a_stale_version_is_refetched_so_the_retry_works", async () => {
    const user = userEvent.setup();
    renderScreen();
    await rowOf("SYN-HK");
    // A colleague saves first: the list on screen is now one version behind.
    const hk = entitiesTable.find(ENTITY_HK);
    entitiesTable.put({ ...hk, version: hk.version + 1 });
    await user.click(within(await rowOf("SYN-HK")).getByRole("button", { name: "Actions for SYN-HK" }));
    await user.click(await screen.findByRole("menuitem", { name: "Make default" }));
    await waitFor(() => expect(entitiesTable.find(ENTITY_HK).is_default).toBe(false));
    // The failed write refetched the list; the second try carries the current version and succeeds.
    await user.click(within(await rowOf("SYN-HK")).getByRole("button", { name: "Actions for SYN-HK" }));
    await user.click(await screen.findByRole("menuitem", { name: "Make default" }));
    await waitFor(() => expect(entitiesTable.find(ENTITY_HK).is_default).toBe(true));
  });

  it("ac4_group_summary_gated", async () => {
    // Finance can read the group; the tab is offered and shows per-entity and consolidated figures.
    setCurrentDemo("demo_finance");
    nav.search = "tab=group";
    const { unmount } = renderScreen();
    expect(await screen.findByRole("tab", { name: "Group" })).toBeTruthy();
    await screen.findByText("Consolidated");
    // The backend's consolidated figure, formatted (never summed here): the grouping follows the workspace's locale.
    expect((await screen.findAllByText(/5,210,000|52,10,000/)).length).toBeGreaterThan(0);
    expect(screen.getByText(/without inter-company trades, as of/)).toBeTruthy();
    expect(screen.getByText("SYN-HK")).toBeTruthy();
    expect(screen.getAllByText(/HK\$380,000\.00|HKD 380,000\.00|380,000\.00/).length).toBeGreaterThan(0);
    unmount();
    // Without finance:read the tab isn't offered, and a link to it falls back to the list.
    setCurrentDemo("demo_viewer");
    renderScreen();
    await rowOf("SYN-IN");
    expect(screen.queryByRole("tab", { name: "Group" })).toBeNull();
    expect(screen.queryByText("Consolidated")).toBeNull();
  });

  it("ac5_intercompany_links", async () => {
    const user = userEvent.setup();
    setCurrentDemo("demo_viewer");
    nav.search = "tab=intercompany";
    renderScreen();
    expect(await screen.findByRole("tab", { name: "Inter-company trades" })).toBeTruthy();
    const so = await screen.findByRole("link", { name: "Open sales order SO-2026-0112" });
    expect(so.getAttribute("href")).toMatch(/^\/sales\/orders\//);
    expect(screen.getByRole("link", { name: "Open purchase order PO-2026-0207" }).getAttribute("href")).toMatch(/^\/purchasing\/orders\//);
    expect(screen.getAllByRole("link", { name: /^Open sales order/ })).toHaveLength(3);
    // Filter by entity: a call per choice.
    await user.click(screen.getByRole("combobox", { name: "Show trades for" }));
    await user.click(await screen.findByRole("option", { name: "SYN-HK" }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: /^Open sales order/ })).toHaveLength(3));
    // Tabs write the URL.
    await user.click(screen.getByRole("tab", { name: "Entities" }));
    expect(nav.replace).toHaveBeenCalledWith("/settings/entities", { scroll: false });
  });

  it("ac5_filter_sends_entity_id", async () => {
    setApiMode("http");
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const u = new URL(url, "http://x");
        const p = u.pathname.replace(/^\/api\/v1/, "");
        seen.push(p + u.search);
        if (p === "/me") return json((await import("@/lib/api/me/mock")).mockMe());
        if (p === "/entities") return json({ items: [{ id: ENTITY_IN, code: "SYN-IN" }, { id: ENTITY_HK, code: "SYN-HK" }], next_cursor: null });
        return json({ items: [], next_cursor: null });
      }),
    );
    const user = userEvent.setup();
    setCurrentDemo("demo_viewer");
    nav.search = "tab=intercompany";
    renderScreen();
    await user.click(await screen.findByRole("combobox", { name: "Show trades for" }));
    await user.click(await screen.findByRole("option", { name: "SYN-HK" }));
    await waitFor(() => expect(seen.some((s) => s.startsWith("/entities/intercompany-links") && s.includes(`entity_id=${ENTITY_HK}`))).toBe(true));
    void callOp;
  });
});
