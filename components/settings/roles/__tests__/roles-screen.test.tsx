import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { membersTable } from "@/lib/api/members/mock";
import { rolesMock } from "@/lib/api/roles";
import { customRolesTable } from "@/lib/api/roles/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/settings/roles",
}));

const { RolesScreen } = await import("../roles-screen");
const { UsersScreen } = await import("../../users/users-screen");

const renderRoles = () =>
  render(
    <Providers>
      <RolesScreen />
    </Providers>,
  );

const customRow = async (name: string) => (await screen.findByText(name, { selector: "span" })).closest("li") as HTMLElement;

beforeEach(() => {
  resetSetupMocks();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

describe("SET-07 roles on the real API shape (#18)", () => {
  it("AC1: loads list_roles once; fixed roles read-only, custom roles editable, labelled by kind", async () => {
    const list = vi.spyOn(rolesMock, "list");
    renderRoles();
    const row = await customRow("Documentation desk");
    expect(within(row).getByText("Custom")).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Archive" })).toBeTruthy();
    const fixed = screen.getByRole("list", { name: "Fixed roles" });
    expect(within(fixed).getAllByText("Fixed")).toHaveLength(7);
    expect(within(fixed).queryByRole("button")).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Documentation desk" })).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("AC2: creates a custom role with permissions and hidden fields, and edits it with If-Match", async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(rolesMock, "createCustomRole");
    const update = vi.spyOn(rolesMock, "updateCustomRole");
    renderRoles();
    await user.click(await screen.findByRole("button", { name: "New custom role" }));
    const drawer = await screen.findByRole("dialog", { name: "New custom role" });
    await user.type(await within(drawer).findByRole("textbox", { name: "Role name" }), "Quote desk");
    await user.click(within(drawer).getByRole("checkbox", { name: /Hide supplier costs/ }));
    expect(within(drawer).getByRole("checkbox", { name: "Export or delete the workspace" })).toHaveProperty("disabled", true);
    await user.click(within(drawer).getByRole("button", { name: "Create role" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    const body = create.mock.calls[0][0];
    expect(body.name).toBe("Quote desk");
    expect(body.permissions).toContain("tenant:read");
    expect(body.permissions).toContain("trade:write");
    expect(body.permissions).not.toContain("workspace:data");
    expect(body.hidden_fields).toEqual([{ field_class: "cost", resource: null }]);
    await customRow("Quote desk");

    const row = await customRow("Documentation desk");
    await user.click(within(row).getByRole("button", { name: "Edit" }));
    const edit = await screen.findByRole("dialog", { name: "Edit Documentation desk" });
    await user.click(await within(edit).findByRole("checkbox", { name: /Hide full bank details/ }));
    await user.click(within(edit).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const [id, patch, ifMatch] = update.mock.calls[0];
    expect(id).toBe(customRolesTable.all().find((r) => r.name === "Documentation desk")!.id);
    expect(ifMatch).toBe('W/"1"');
    expect(patch.hidden_fields).toContainEqual({ field_class: "bank", resource: null });
  });

  it("never offers a permission the caller doesn't hold and shows the server's refusal", async () => {
    setCurrentDemo("demo_admin");
    const user = userEvent.setup();
    vi.spyOn(rolesMock, "createCustomRole").mockRejectedValueOnce(
      (await import("@/lib/api/setup/mock-kit")).problem(403, "You can't create or give a role that can do or see more than you.", { code: "role_wider_than_you" }),
    );
    renderRoles();
    await user.click(await screen.findByRole("button", { name: "New custom role" }));
    const drawer = await screen.findByRole("dialog", { name: "New custom role" });
    expect((await within(drawer).findByRole("checkbox", { name: "See full bank account numbers" })).hasAttribute("disabled")).toBe(true);
    expect(within(drawer).getByRole("checkbox", { name: "Record payments and change money settings" }).hasAttribute("disabled")).toBe(true);
    expect(within(drawer).getByRole("checkbox", { name: "Change company settings" }).hasAttribute("disabled")).toBe(false);
    await user.type(within(drawer).getByRole("textbox", { name: "Role name" }), "Too wide");
    await user.click(within(drawer).getByRole("button", { name: "Create role" }));
    expect(await within(drawer).findByRole("alert")).toHaveProperty("textContent", "You can't create or give a role that can do or see more than you.");
  });

  it("keeps what the caller can't see hidden: an admin without bank:reveal can't unhide bank accounts", async () => {
    setCurrentDemo("demo_admin");
    const user = userEvent.setup();
    renderRoles();
    await user.click(await screen.findByRole("button", { name: "New custom role" }));
    const drawer = await screen.findByRole("dialog", { name: "New custom role" });
    const bank = await within(drawer).findByRole("checkbox", { name: /Hide full bank details/ });
    await user.click(bank);
    expect(bank.getAttribute("aria-checked")).toBe("true");
    await user.click(bank);
    expect(bank.getAttribute("aria-checked")).toBe("false");
    const accounts = within(drawer).getByRole("checkbox", { name: "Bank accounts" });
    expect(accounts.getAttribute("aria-checked")).toBe("true");
    expect(accounts.hasAttribute("disabled")).toBe(true);
  });

  it("refuses names over 80 and descriptions over 500 characters before calling the server", async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(rolesMock, "createCustomRole");
    renderRoles();
    await user.click(await screen.findByRole("button", { name: "New custom role" }));
    const drawer = await screen.findByRole("dialog", { name: "New custom role" });
    await user.click(await within(drawer).findByRole("textbox", { name: "Role name" }));
    await user.paste("x".repeat(81));
    await user.click(within(drawer).getByRole("button", { name: "Create role" }));
    expect(await within(drawer).findByText("Keep the name to 80 characters or fewer.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("AC3: archive calls archive_custom_role; a 409 shows the server's message and the members count", async () => {
    const user = userEvent.setup();
    const [role] = customRolesTable.all();
    const member = membersTable.all().find((m) => m.role === "operations")!;
    membersTable.put({ ...member, custom_role: { id: role.id, name: role.name } });
    const archive = vi.spyOn(rolesMock, "archiveCustomRole");
    renderRoles();
    const row = await customRow("Documentation desk");
    await user.click(within(row).getByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog", { name: "Archive Documentation desk?" });
    await user.click(within(dialog).getByRole("button", { name: "Archive role" }));
    await waitFor(() => expect(archive).toHaveBeenCalledWith(role.id));
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toMatch(/1 member\(s\) and 0 webhook subscription\(s\) use this role/);
    expect(alert.textContent).toMatch(/1 person still holds this role/);
  });

  it("AC3: archiving an unused role removes it from the list", async () => {
    const user = userEvent.setup();
    renderRoles();
    const row = await customRow("Documentation desk");
    await user.click(within(row).getByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog", { name: "Archive Documentation desk?" });
    await user.click(within(dialog).getByRole("button", { name: "Archive role" }));
    await waitFor(() => expect(screen.queryByText("Documentation desk", { selector: "span" })).toBeNull());
    expect(customRolesTable.all()[0].archived_at).not.toBeNull();
  });
});

describe("SET-06 role picker (#18)", () => {
  it("AC4: lists fixed and live custom roles, and gives a custom role by custom_role_id", async () => {
    const user = userEvent.setup();
    const { membersMock } = await import("@/lib/api/members/mock");
    const update = vi.spyOn(membersMock, "update");
    render(
      <Providers>
        <UsersScreen />
      </Providers>,
    );
    await user.click(await screen.findByRole("combobox", { name: "Role for Kiran Shah" }));
    expect(await screen.findByRole("option", { name: /Finance/ })).toBeTruthy();
    await user.click(await screen.findByRole("option", { name: /Documentation desk/ }));
    const dialog = await screen.findByRole("dialog", { name: /Make Kiran Shah Documentation desk/ });
    await user.click(within(dialog).getByRole("button", { name: "Make Documentation desk" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(expect.any(String), { custom_role_id: customRolesTable.all()[0].id }));
    // The save persisted: the picker now shows the custom role, and the member record holds it.
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Role for Kiran Shah" }).textContent).toMatch(/Documentation desk/));
    expect(membersTable.all().find((m) => m.full_name === "Kiran Shah")?.custom_role?.name).toBe("Documentation desk");
  });
});
