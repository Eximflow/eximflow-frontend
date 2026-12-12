import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockPackingListsApi } from "@/lib/api/packing-lists";
import { resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { Providers } from "@/components/ui/__tests__/helpers";
import { PackingListScreen } from "../packing-list-screen";

vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }) }));

beforeEach(() => {
  resetShipmentOps();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

describe("packing list: an edit typed while the post-save refetch is in flight", () => {
  it("stays in the grid and stays unsaved", async () => {
    render(<PackingListScreen refId="EXP-0418" />, { wrapper: Providers });
    await screen.findByText("From product packings");
    const marks = (await screen.findByRole("textbox", { name: /^Shipping marks/ })) as HTMLTextAreaElement;
    fireEvent.change(marks, { target: { value: "FIRST / MARKS" } });

    const real = mockPackingListsApi.get.bind(mockPackingListsApi);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const get = vi.spyOn(mockPackingListsApi, "get").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    const saveBtn = () => screen.getAllByRole("button", { name: "Save" })[0] as HTMLButtonElement;
    const save = vi.spyOn(mockPackingListsApi, "save");
    fireEvent.click(saveBtn());
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(save).toHaveBeenCalledTimes(1);
    fireEvent.change(marks, { target: { value: "SECOND / MARKS typed during the refetch" } });
    await act(async () => release());
    await waitFor(() => expect(saveBtn().getAttribute("aria-busy")).not.toBe("true"));
    await act(async () => {});
    expect(marks.value).toBe("SECOND / MARKS typed during the refetch");
    expect(saveBtn().disabled).toBe(false);
  });

  it("a plain save with no edit meanwhile leaves nothing unsaved", async () => {
    render(<PackingListScreen refId="EXP-0418" />, { wrapper: Providers });
    await screen.findByText("From product packings");
    const marks = (await screen.findByRole("textbox", { name: /^Shipping marks/ })) as HTMLTextAreaElement;
    fireEvent.change(marks, { target: { value: "PLAIN / MARKS" } });
    const saveBtn = () => screen.getAllByRole("button", { name: "Save" })[0] as HTMLButtonElement;
    const save = vi.spyOn(mockPackingListsApi, "save");
    fireEvent.click(saveBtn());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(saveBtn().disabled).toBe(true));
    expect(marks.value).toBe("PLAIN / MARKS");
  });

  it("Finalize does not go ahead without an edit typed during the save, and the old row errors are gone", async () => {
    render(<PackingListScreen refId="EXP-0418" />, { wrapper: Providers });
    await screen.findByText("From product packings");
    const marks = (await screen.findByRole("textbox", { name: /^Shipping marks/ })) as HTMLTextAreaElement;
    fireEvent.change(marks, { target: { value: "FIRST / MARKS" } });
    const real = mockPackingListsApi.get.bind(mockPackingListsApi);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const get = vi.spyOn(mockPackingListsApi, "get").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    const finalize = vi.spyOn(mockPackingListsApi, "finalize");
    const finalizeBtn = screen.getAllByRole("button", { name: "Finalize" })[0] as HTMLButtonElement;
    await waitFor(() => expect(finalizeBtn.disabled).toBe(false));
    fireEvent.click(finalizeBtn);
    await waitFor(() => expect(get).toHaveBeenCalled());
    fireEvent.change(marks, { target: { value: "SECOND / MARKS typed during the save" } });
    await act(async () => release());
    await act(async () => {});
    expect(finalize).not.toHaveBeenCalled();
    expect(marks.value).toBe("SECOND / MARKS typed during the save");
  });
});
