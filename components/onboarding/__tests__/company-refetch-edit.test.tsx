import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { workspaceMock } from "@/lib/api/workspace";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/onboarding" }));
vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermissions: () => ({ permissions: ["settings:manage", "tenant:read"], role: "owner", ready: true }) };
});

const { CompanyStep } = await import("../steps");

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

const nameField = () => screen.getByRole("textbox", { name: /^Trade name/ }) as HTMLInputElement;
const saveBtn = () => screen.getByRole("button", { name: "Save company details" }) as HTMLButtonElement;

describe("onboarding company step: a field edited while the post-save refetch is in flight", () => {
  it("stays unsaved: Save stays enabled and the typed text is kept", async () => {
    renderWithProviders(<CompanyStep />);
    await screen.findByRole("textbox", { name: /^Trade name/ });
    fireEvent.change(nameField(), { target: { value: "First trade name" } });
    await waitFor(() => expect(saveBtn().disabled).toBe(false));

    const real = workspaceMock.get.bind(workspaceMock);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const get = vi.spyOn(workspaceMock, "get").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    fireEvent.click(saveBtn());
    await waitFor(() => expect(get).toHaveBeenCalled());
    fireEvent.change(nameField(), { target: { value: "Second name typed during the refetch" } });
    await act(async () => release());
    await screen.findByText("Company details saved");
    await act(async () => {});
    expect(nameField().value).toBe("Second name typed during the refetch");
    expect(saveBtn().disabled).toBe(false);
  });

  it("a plain save with no edit meanwhile leaves nothing unsaved", async () => {
    renderWithProviders(<CompanyStep />);
    await screen.findByRole("textbox", { name: /^Trade name/ });
    fireEvent.change(nameField(), { target: { value: "Plain trade name" } });
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
    fireEvent.click(saveBtn());
    await screen.findByText("Company details saved");
    await waitFor(() => expect(saveBtn().disabled).toBe(true));
  });
});
