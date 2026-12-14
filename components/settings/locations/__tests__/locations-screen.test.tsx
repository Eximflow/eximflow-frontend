import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { LOCATION_PLANT } from "@/lib/api/locations/fixtures";
import { locationsTable } from "@/lib/api/locations/mock";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/settings/locations",
}));

const { LocationsScreen } = await import("../locations-screen");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

const renderScreen = () =>
  render(
    <Providers>
      <LocationsScreen />
    </Providers>,
  );

beforeEach(() => {
  resetSetupMocks();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("SET-05 branches and locations (#17)", () => {
  it("ac1_list_filters_and_states", async () => {
    const user = userEvent.setup();
    const view = renderScreen();
    expect(view.container.querySelector("[aria-busy='true']")).toBeTruthy();
    expect(await screen.findByText("Ankleshwar plant")).toBeTruthy();
    expect(screen.getByText(/Ankleshwar, Gujarat 393002/)).toBeTruthy();
    expect(screen.queryByText("Chennai branch (closed)")).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "Show archived" }));
    expect(await screen.findByText("Chennai branch (closed)")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Search by name, code or city" }), "hamburg");
    await waitFor(() => expect(screen.queryByText("Ankleshwar plant")).toBeNull());
    expect(await screen.findByText("Hamburg 3PL")).toBeTruthy();
    expect(screen.queryByText("Ankleshwar plant")).toBeNull();
    await user.type(screen.getByRole("textbox", { name: "Search by name, code or city" }), "zzz");
    expect(await screen.findByText("No sites match")).toBeTruthy();
  });

  it("ac1_empty_error_and_read_only", async () => {
    locationsTable.replaceAll([]);
    const { unmount } = renderScreen();
    expect(await screen.findByText("No sites yet")).toBeTruthy();
    unmount();
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async () => json({ title: "Server error", status: 500, detail: "Something broke." }, 500)));
    const again = renderScreen();
    expect(await screen.findByRole("alert", undefined, { timeout: 8000 })).toBeTruthy();
    again.unmount();
    vi.unstubAllGlobals();
    setApiMode("mock");
    resetSetupMocks();
    setCurrentDemo("demo_viewer");
    renderScreen();
    await screen.findByText("Ankleshwar plant");
    expect(screen.queryByRole("button", { name: "Add site" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull();
  });

  it("ac2_create_edit_and_archive_409", async () => {
    const user = userEvent.setup();
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderScreen();
    await screen.findByText("Ankleshwar plant");

    await user.click(screen.getByRole("button", { name: "Add site" }));
    const form = await screen.findByRole("dialog", { name: "Add site" });
    await user.click(within(form).getByRole("button", { name: "Add site" }));
    expect(await within(form).findAllByText(/Give the site|Enter|Choose|required/)).not.toHaveLength(0);
    await user.type(within(form).getByRole("textbox", { name: /Site name/ }), "Bhiwandi warehouse");
    await user.type(within(form).getByRole("textbox", { name: /Code/ }), "BHW-1");
    await user.type(within(form).getByRole("textbox", { name: /Street address/ }), "Gala 12, Sonale");
    await user.type(within(form).getByRole("textbox", { name: /City/ }), "Bhiwandi");
    await user.click(within(form).getByRole("button", { name: "Add site" }));
    expect(await screen.findByText("Bhiwandi warehouse")).toBeTruthy();
    const created = locationsTable.all().find((l) => l.code === "BHW-1")!;
    expect(created).toMatchObject({ kind: "warehouse", country: "IN", line1: "Gala 12, Sonale", city: "Bhiwandi", version: 1 });
    expect(created.entity_id).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stock", "warehouses"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stock", "location-names"] });
    invalidate.mockRestore();

    await user.click(screen.getByRole("button", { name: "Actions for Hamburg 3PL" }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const edit = await screen.findByRole("dialog", { name: "Edit Hamburg 3PL" });
    const city = within(edit).getByRole("textbox", { name: /City/ });
    await user.clear(city);
    await user.type(city, "Bremen");
    await user.click(within(edit).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(locationsTable.all().find((l) => l.code === "HAM-1")).toMatchObject({ city: "Bremen", version: 2 }));

    await user.click(screen.getByRole("button", { name: "Actions for Ankleshwar plant" }));
    await user.click(await screen.findByRole("menuitem", { name: "Archive" }));
    const confirm = await screen.findByRole("dialog", { name: "Archive Ankleshwar plant?" });
    await user.click(within(confirm).getByRole("button", { name: "Archive site" }));
    expect(await within(confirm).findByText("Open shipments")).toBeTruthy();
    expect(locationsTable.find(LOCATION_PLANT).archived_at).toBeNull();
  });

  it("ac3_detail_shows_registrations_read_only", async () => {
    const user = userEvent.setup();
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "Ankleshwar plant" }));
    const d = await screen.findByRole("dialog");
    expect(await within(d).findByText("24AAACM1234C1Z6")).toBeTruthy();
    expect(within(d).getByText("GJ-ANK-0042")).toBeTruthy();
    expect(within(d).getByRole("link", { name: "Manage registrations" })).toBeTruthy();
  });
});
