import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { memberMembershipId, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { ENTITY_HK, ENTITY_IN } from "@/lib/api/entities/fixtures";
import { memberScopeTable } from "@/lib/api/entities/mock";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/settings/users",
}));

const { UsersScreen } = await import("../users-screen");

function renderScreen() {
  return render(
    <Providers>
      <UsersScreen />
    </Providers>,
  );
}

const rowOf = async (name: string) => (await screen.findByText(name)).closest("[role=row], li") as HTMLElement;

beforeEach(() => {
  resetSetupMocks();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("SET-06 member entity scope (#166)", () => {
  it("ac6_member_scope", async () => {
    const user = userEvent.setup();
    renderScreen();
    // The row says "All entities" or the codes; owners are never limited and have no control.
    const kiran = await rowOf("Kiran Shah");
    expect(await within(kiran).findByText("SYN-HK")).toBeTruthy();
    const owner = await rowOf("Asha Mehta");
    expect(within(owner).getByText("All entities")).toBeTruthy();
    await user.click(within(owner).getByRole("button", { name: /Actions for Asha Mehta/ }));
    expect(screen.queryByRole("menuitem", { name: "Set entities" })).toBeNull();
    await user.keyboard("{Escape}");
    const priya = await rowOf("Priya Nair");
    expect(await within(priya).findByText("All entities")).toBeTruthy();

    // Limit Priya to one entity.
    await user.click(within(priya).getByRole("button", { name: /Actions for Priya Nair/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Set entities" }));
    const dialog = await screen.findByRole("dialog", { name: "Entities for Priya Nair" });
    expect(within(dialog).getByRole("radio", { name: /All entities/ }).getAttribute("aria-checked")).toBe("true");
    await user.click(within(dialog).getByRole("radio", { name: /Only the entities I choose/ }));
    expect(within(dialog).getByRole("button", { name: "Save entities" }).hasAttribute("disabled")).toBe(true);
    await user.click(within(dialog).getByRole("checkbox", { name: /SYN-IN/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save entities" }));
    await waitFor(() => expect(memberScopeTable.maybe(memberMembershipId(3))?.entity_ids).toEqual([ENTITY_IN]));
    expect(await within(await rowOf("Priya Nair")).findByText("SYN-IN")).toBeTruthy();

    // Widen Kiran back to everything: an empty list is "all".
    await user.click(within(await rowOf("Kiran Shah")).getByRole("button", { name: /Actions for Kiran Shah/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Set entities" }));
    const again = await screen.findByRole("dialog", { name: "Entities for Kiran Shah" });
    expect(await within(again).findByRole("checkbox", { name: /SYN-HK/ })).toBeTruthy();
    await user.click(within(again).getByRole("radio", { name: /All entities/ }));
    await user.click(within(again).getByRole("button", { name: "Save entities" }));
    await waitFor(() => expect(memberScopeTable.maybe(memberMembershipId(5))?.entity_ids).toEqual([]));
    expect(await within(await rowOf("Kiran Shah")).findByText("All entities")).toBeTruthy();
    void ENTITY_HK;
  });

  it("ac6_no_control_without_members_manage", async () => {
    setCurrentDemo("demo_viewer");
    renderScreen();
    const kiran = await rowOf("Kiran Shah");
    expect(await within(kiran).findByText("SYN-HK")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Actions for/ })).toBeNull();
  });
});
