import "@/components/ui/__tests__/helpers";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockGates } from "@/lib/api/me/mock";
import { resetDocumentsMock } from "@/lib/api/documents";
import { usePermissions } from "@/lib/permissions";
import { TemplateTypeScreen } from "../template-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/templates/CI", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo(null);
});

function Ready({ children }: { children: ReactNode }) {
  const { ready } = usePermissions();
  return (
    <>
      {ready && <span data-testid="permissions-ready" />}
      {children}
    </>
  );
}

const show = () =>
  render(
    <Providers>
      <Ready>
        <TemplateTypeScreen type="CI" />
      </Ready>
    </Providers>,
  );

describe("buyer variants list on the template screen", () => {
  it("shows Add buyer to someone who can manage settings", async () => {
    setCurrentDemo("demo_owner");
    show();
    await screen.findByTestId("permissions-ready");
    expect(await screen.findByRole("button", { name: /Add buyer/ })).toBeTruthy();
  });

  it("hides Add buyer from a viewer, who still sees the list", async () => {
    setCurrentDemo("demo_viewer");
    show();
    await screen.findByTestId("permissions-ready");
    expect(await screen.findByText("Buyer variants")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add buyer/ })).toBeNull();
  });
});
