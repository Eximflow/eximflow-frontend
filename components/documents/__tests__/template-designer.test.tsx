import "@/components/ui/__tests__/helpers";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { resetDocumentsMock } from "@/lib/api/documents";
import { TemplateDesignerScreen } from "../template-designer";

vi.mock("next/navigation", async (orig) => ({ ...(await orig<object>()), useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push() {}, replace() {}, back() {} }), usePathname: () => "/x" }));

describe("TPL-04 designer in mock mode", () => {
  it("opens the seeded invoice as its layout (blocks, not the hand-edit choice)", async () => {
    resetDocumentsMock();
    render(
      <Providers>
        <TemplateDesignerScreen type="CI" />
      </Providers>,
    );
    expect(await screen.findByText(/\d+ blocks/, undefined, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByText(/edited after the designer saved it/)).toBeNull();
  });
});
