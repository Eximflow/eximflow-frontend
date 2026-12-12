import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { resetSalesMock, salesDb } from "@/lib/api/sales/mock/db";
import { quotationsMock } from "@/lib/api/quotations";
import { QuotationScreen } from "../quotation-screen";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/sales",
  notFound: () => {
    throw new Error("not found");
  },
}));

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
  setCurrentDemo("demo_owner");
  vi.restoreAllMocks();
});

describe("quote editor: an edit typed while the post-save refetch is in flight", () => {
  it("stays unsaved and autosaves again with the newer text", async () => {
    const draft = salesDb().quotations.list({ filter: (q) => q.status === "draft" })[0];
    renderWithProviders(<QuotationScreen id={draft.id} />);
    const notes = (await screen.findByLabelText("Notes", {}, { timeout: 5000 })) as HTMLTextAreaElement;
    const update = vi.spyOn(quotationsMock, "update");

    fireEvent.change(notes, { target: { value: "First note" } });
    // Autosave fires 1.2 s after the last change; hold the refetch that follows it.
    const real = quotationsMock.get.bind(quotationsMock);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const get = vi.spyOn(quotationsMock, "get").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1), { timeout: 5000 });
    await waitFor(() => expect(get).toHaveBeenCalled());
    fireEvent.change(notes, { target: { value: "Second note typed during the refetch" } });
    await act(async () => release());
    // The newer text is saved by the next autosave, not lost.
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2), { timeout: 5000 });
    expect(update.mock.calls[1][1].notes).toBe("Second note typed during the refetch");
    expect(notes.value).toBe("Second note typed during the refetch");
  });
});
