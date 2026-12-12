import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { setApiMode } from "@/lib/api/core";
import { masterListsMock } from "@/lib/api/master-lists/mock";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import type { MasterListKind } from "@/lib/api/master-lists";
import { MasterListTab } from "../lists/master-list-tab";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/lists", useSearchParams: () => new URLSearchParams() }));

function renderTab(kind: MasterListKind) {
  const client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<MasterListTab kind={kind} />, { wrapper: Wrapper });
}

beforeEach(() => {
  resetSetupMocks();
  setMockActor(null);
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

async function openRow(code: string) {
  const cell = await screen.findByText(code, { selector: "span.mono" });
  await userEvent.click(cell);
}

describe("SET-10 in use (BE #896)", () => {
  it("ac5_archive_in_use", async () => {
    renderTab("package_types");
    const row = (await screen.findAllByText("JBG", { selector: "span.mono" }))[0].closest("tr, [role=row], li, article") as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: /actions/i }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Archive" }));
    const dlg = await screen.findByRole("dialog", { name: /Archive JBG/ });
    await userEvent.click(within(dlg).getByRole("button", { name: "Archive entry" }));
    // the dialog stays open with the server's sentence (it carries the count) and the hint
    expect(await within(dlg).findByText("2 open records use JBG. Finish or change them first, then archive it.")).toBeInTheDocument();
    expect(within(dlg).getByText("Archive it after those records are finished, or leave it in use and add a new entry.")).toBeInTheDocument();
    // the entry stays in the list
    expect((await masterListsMock.list("package_types")).items.map((e) => e.code)).toContain("JBG");
    expect(screen.getAllByText("JBG", { selector: "span.mono" }).length).toBeGreaterThan(0);
  });

  it("ac6_edit_in_use_banner_and_field", async () => {
    renderTab("units");
    await openRow("DR200");
    const drawer = await screen.findByRole("dialog", { name: /Edit DR200/ });
    const factor = within(drawer).getByLabelText(/How many of the base unit/);
    fireEvent.change(factor, { target: { value: "0.5" } });
    await userEvent.click(within(drawer).getByRole("button", { name: "Save changes" }));
    expect(await within(drawer).findByText("3 records use DR200, so its code and conversion can't change. Add a new entry instead.")).toBeInTheDocument();
    await waitFor(() => expect(factor).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByRole("dialog", { name: /Edit DR200/ })).toBeInTheDocument();
  });

  it("ac6_name_only_edit_saves", async () => {
    renderTab("units");
    await openRow("DR200");
    const drawer = await screen.findByRole("dialog", { name: /Edit DR200/ });
    const name = within(drawer).getByRole("textbox", { name: /^Name/ });
    await userEvent.clear(name);
    await userEvent.type(name, "Drum of 200 litres, steel");
    await userEvent.click(within(drawer).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Edit DR200/ })).toBeNull());
    expect((await masterListsMock.list("units")).items.find((e) => e.code === "DR200")?.name).toBe("Drum of 200 litres, steel");
  });
});

describe("SET-10 permissions (AC7)", () => {
  it("ac7_actions_absent_without_settings_manage", async () => {
    setCurrentDemo("demo_viewer");
    renderTab("package_types");
    await screen.findAllByText("JBG", { selector: "span.mono" });
    expect(screen.queryByRole("button", { name: "Add package type" })).toBeNull();
    expect(screen.queryByRole("button", { name: /actions/i })).toBeNull();
  });

  it("lets an older 9 to 16 character code change its name (the code is left out of the update)", async () => {
    const jbg = (await masterListsMock.list("package_types")).items.find((e) => e.code === "CRF")!;
    const { masterListsTable } = await import("@/lib/api/master-lists/mock");
    masterListsTable.put({ ...jbg, code: "CRATE-FUMIGATED", version: jbg.version });
    renderTab("package_types");
    await openRow("CRATE-FUMIGATED");
    const drawer = await screen.findByRole("dialog", { name: /Edit CRATE-FUMIGATED/ });
    const name = within(drawer).getByRole("textbox", { name: /^Name/ });
    await userEvent.clear(name);
    await userEvent.type(name, "Wooden crate, fumigated, 2 t");
    await userEvent.click(within(drawer).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Edit CRATE-FUMIGATED/ })).toBeNull());
    expect((await masterListsMock.list("package_types")).items.find((e) => e.code === "CRATE-FUMIGATED")?.name).toBe("Wooden crate, fumigated, 2 t");
  });
});
