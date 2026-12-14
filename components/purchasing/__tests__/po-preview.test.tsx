import "@/components/ui/__tests__/helpers";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { poId } from "@/lib/api/purchasing/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { previewHtml } from "@/components/patterns/documents/data";
import * as salesDocuments from "@/lib/api/sales/documents";
import { PurchaseOrderPreviewScreen } from "../po-preview";

// Count the calls the preview makes (the real implementation still runs).
const calls = vi.hoisted(() => ({ ops: [] as string[] }));
vi.mock("@/lib/api/core/ops", async (orig) => {
  const m = await orig<typeof import("@/lib/api/core/ops")>();
  return {
    ...m,
    callOp: ((name: string, ...rest: never[]) => {
      calls.ops.push(name);
      return (m.callOp as (n: string, ...r: never[]) => unknown)(name, ...rest);
    }) as typeof m.callOp,
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  calls.ops.length = 0;
});

describe("PO-03 preview (FE #432)", () => {
  it("reads a generated copy by generated id without recomputing the order", async () => {
    const saved = vi.spyOn(salesDocuments, "fetchDocumentHtml").mockResolvedValue("<p>PO-26-0032 v1 INR 8,568,000.00</p>");
    try {
      const source = { generatedDocumentId: "saved-v1" };
      expect(await previewHtml(source)).toContain("PO-26-0032 v1 INR 8,568,000.00");
      expect(saved).toHaveBeenCalledWith(source, undefined, undefined);
      expect(calls.ops).not.toContain("preview_document");
    } finally {
      saved.mockRestore();
    }
  });

  it("asks for the document preview once, not once per hook that wanted it", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithProviders(<PurchaseOrderPreviewScreen id={poId(3)} />);
    await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy(), { timeout: 5000 });
    // Past the surface's 450 ms debounce, so a late second request would also show up.
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(calls.ops.filter((n) => n === "preview_document")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
  });

  it("tells a role that can't see supplier costs so, and does not ask for the preview", async () => {
    setApiMode("mock");
    setCurrentDemo("demo_viewer");
    renderWithProviders(<PurchaseOrderPreviewScreen id={poId(3)} />);
    expect(await screen.findByText("You don't have access to this", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText("Your role can't see costs and margins.")).toBeTruthy();
    expect(calls.ops.filter((n) => n === "preview_document")).toHaveLength(0);
  });
});
