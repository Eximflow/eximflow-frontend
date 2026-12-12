import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  vi.useFakeTimers({ shouldAdvanceTime: true });
  setApiMode("mock");
  resetSalesMock();
  setCurrentDemo("demo_owner");
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

const autosave = () => act(async () => void vi.advanceTimersByTime(1300));

async function open() {
  const draft = salesDb().quotations.list({ filter: (q) => q.status === "draft" })[0];
  renderWithProviders(<QuotationScreen id={draft.id} />);
  return (await screen.findByLabelText("Notes", {}, { timeout: 5000 })) as HTMLTextAreaElement;
}

describe("quote editor: an edit typed while the post-save refetch is in flight", () => {
  it("stays unsaved and autosaves again with the newer text, never overlapping the running save", async () => {
    const notes = await open();
    const update = vi.spyOn(quotationsMock, "update");

    fireEvent.change(notes, { target: { value: "First note" } });
    // Hold the refetch that follows the first autosave.
    const real = quotationsMock.get.bind(quotationsMock);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const get = vi.spyOn(quotationsMock, "get").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    await autosave();
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(get).toHaveBeenCalled());
    fireEvent.change(notes, { target: { value: "Second note typed during the refetch" } });
    // The save is still running: its timer must not start a second save on the old version.
    await autosave();
    expect(update).toHaveBeenCalledTimes(1);
    await act(async () => release());
    await autosave();
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1][1].notes).toBe("Second note typed during the refetch");
    expect(notes.value).toBe("Second note typed during the refetch");
  });

  it("a plain save with no edit meanwhile leaves nothing unsaved", async () => {
    const notes = await open();
    const update = vi.spyOn(quotationsMock, "update");
    fireEvent.change(notes, { target: { value: "Only note" } });
    await autosave();
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await screen.findByText("All changes saved", {}, { timeout: 5000 });
    await autosave();
    expect(update).toHaveBeenCalledTimes(1);
  });
});
