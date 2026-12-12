import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { mockStockApi, resetStockMock } from "@/lib/api/stock";
import { lotId } from "@/lib/api/stock/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { InspectionDetailDialog } from "../inspection-detail-dialog";
import { InspectionDialog } from "../inspection-dialog";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/stock", useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(["trade:read", "trade:write"]), ready: true }) }));

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  setMockPermissions(null);
  resetProductsMock();
  resetStockMock();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("QC-01 record an inspection", () => {
  it("takes the product and batch from the lot, one result per spec parameter, and offers no pass/fail picker", async () => {
    const spy = vi.spyOn(mockStockApi, "createInspection");
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<InspectionDialog lotId={lotId(1)} onClose={onClose} />);
    expect(await screen.findByText("IPA-2609-01 · CHM-IPA-99")).toBeTruthy();
    expect(screen.queryByRole("radio", { name: /pass|fail/i })).toBeNull();
    expect(screen.queryByRole("combobox", { name: /^Result$/ })).toBeNull();
    await user.type(await screen.findByLabelText("Result for Water"), "0.05");
    await user.type(screen.getByLabelText("Result for Purity (GC)"), "99.95");
    await user.click(screen.getByRole("button", { name: "Save inspection" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const body = spy.mock.calls[0][0];
    expect(body).toMatchObject({ product_id: expect.any(String), lot_id: lotId(1), batch_number: "NS/IPA/0919", inspection_type: "incoming", results_source: "internal_lab" });
    expect(body.spec_id ?? null).toBeNull();
    // Only the typed parameters are sent, and never an outcome.
    expect(body.results).toHaveLength(2);
    expect(JSON.stringify(body)).not.toMatch(/outcome/);
  });
});

describe("QC-01 complete and decide", () => {
  it("completes a draft, then records a disposition; failed goods need a reason to accept", async () => {
    const made = await mockStockApi.createInspection({ product_id: (await mockStockApi.lot(lotId(1))).product_id, inspection_type: "incoming", lot_id: lotId(1), results_source: "internal_lab", results: [] });
    const spy = vi.spyOn(mockStockApi, "updateInspection");
    const user = userEvent.setup();
    renderWithProviders(<InspectionDetailDialog id={made.id} onClose={vi.fn()} />);
    expect(await screen.findByText("Incomplete")).toBeTruthy();
    await user.type(await screen.findByLabelText("Result for Water"), "0.5");
    await user.click(screen.getByRole("button", { name: "Complete inspection" }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][1]).toMatchObject({ status: "completed", results: [expect.objectContaining({ result: "0.5" })] });
    expect(spy.mock.calls[0][2]).toBe(made.version);
    // The record reloads as completed: the backend's label for the failed result, and the decision form.
    expect(await screen.findByText("Out of specification")).toBeTruthy();
    await user.click(await screen.findByRole("combobox", { name: "Decision on the goods" }));
    await user.click(await screen.findByRole("option", { name: "Accepted" }));
    expect(await screen.findByText("Accepting goods that did not pass needs a reason.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save decision" }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText(/^Reason/), "Buyer agreed in writing");
    await user.click(screen.getByRole("button", { name: "Save decision" }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][1]).toEqual({ disposition: "accepted", disposition_reason: "Buyer agreed in writing" });
  });
});
