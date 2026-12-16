import "@/components/ui/__tests__/helpers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { mockPackingListsApi, toWrite } from "@/lib/api/packing-lists";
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

it("a saved gross below computed net blocks both Finalize buttons and the shortcut until corrected", async () => {
  const id = SHIPMENT_IDS.s0418;
  const original = toWrite(await mockPackingListsApi.get(id));
  await mockPackingListsApi.save(id, { ...original, total_gross_weight_kg: "14300", override_reason: "Scale ticket" });
  const finalize = vi.spyOn(mockPackingListsApi, "finalize");
  render(<PackingListScreen refId="EXP-0418" />, { wrapper: Providers });
  await screen.findByText("From product packings");
  const errors = () => screen.queryAllByText("The gross total can't be below the net total.");
  const buttons = () => screen.getAllByRole("button", { name: "Finalize" }) as HTMLButtonElement[];
  expect(errors().length).toBeGreaterThan(0);
  expect(buttons().every((b) => b.disabled)).toBe(true);
  fireEvent.keyDown(document, { key: "Enter", ctrlKey: true });
  expect(finalize).not.toHaveBeenCalled();
  fireEvent.change(screen.getByPlaceholderText("15600"), { target: { value: "14400" } });
  await waitFor(() => expect(errors()).toHaveLength(0));
  expect(buttons().every((b) => !b.disabled)).toBe(true);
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
    const first = await save.mock.results[0].value;
    fireEvent.click(saveBtn());
    await waitFor(() => expect(saveBtn().disabled).toBe(true));
    expect(save.mock.calls[1][2]?.ifMatch).toBe(first.etag);
    expect((await mockPackingListsApi.get(SHIPMENT_IDS.s0418)).shipping_marks).toBe(marks.value);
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

it.each([false, true])("direct Finalize uses the saved revision and respects another edit (competing save: %s)", async (competing) => {
  const id = SHIPMENT_IDS.s0418;
  const before = (await mockPackingListsApi.get(id)).revision;
  const save = vi.spyOn(mockPackingListsApi, "save");
  const realFinalize = mockPackingListsApi.finalize.bind(mockPackingListsApi);
  const finalize = vi.spyOn(mockPackingListsApi, "finalize").mockImplementation(async (shipmentId, opts) => {
    if (competing) {
      const current = await mockPackingListsApi.get(id);
      await mockPackingListsApi.save(id, { ...toWrite(current), shipping_marks: "OTHER" }, { ifMatch: opts?.ifMatch });
    }
    return realFinalize(shipmentId, opts);
  });
  render(<PackingListScreen refId="EXP-0418" />, { wrapper: Providers });
  await screen.findByText("From product packings");
  const marks = await screen.findByRole("textbox", { name: /^Shipping marks/ });
  fireEvent.change(marks, { target: { value: "LOCAL MARKS" } });
  const btn = screen.getAllByRole("button", { name: "Finalize" })[0] as HTMLButtonElement;
  await waitFor(() => expect(btn.disabled).toBe(false));
  fireEvent.click(btn);
  await waitFor(() => expect(finalize).toHaveBeenCalledTimes(1));
  if (competing) {
    await screen.findByRole("dialog");
    expect(await mockPackingListsApi.get(id)).toMatchObject({ revision: before, shipping_marks: "OTHER", status: "draft" });
  } else {
    await waitFor(async () => expect(await mockPackingListsApi.get(id)).toMatchObject({ revision: before + 1, shipping_marks: "LOCAL MARKS", status: "final" }));
  }
  expect(save).toHaveBeenCalledTimes(competing ? 2 : 1);
  expect(finalize).toHaveBeenCalledTimes(1);
});

it.each([
  { action: "Save", dirty: true },
  { action: "Finalize", dirty: true },
  { action: "Finalize", dirty: false },
])("a refresh cannot rebase a packing list before $action (dirty: $dirty)", async ({ action, dirty }) => {
  const id = SHIPMENT_IDS.s0418;
  const initial = await mockPackingListsApi.save(id, { ...toWrite(await mockPackingListsApi.get(id)), shipping_marks: "INITIAL" });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><PackingListScreen refId="EXP-0418" /></QueryClientProvider>, { wrapper: Providers });
  const marks = await screen.findByRole("textbox", { name: /^Shipping marks/ }) as HTMLTextAreaElement;
  if (dirty) fireEvent.change(marks, { target: { value: "PENDING REVIEW" } });
  await mockPackingListsApi.save(id, { ...toWrite(initial.data), shipping_marks: "OTHER EDITOR" }, { ifMatch: initial.etag });
  await act(async () => { await qc.invalidateQueries(); });
  const save = vi.spyOn(mockPackingListsApi, "save");
  const finalize = vi.spyOn(mockPackingListsApi, "finalize");
  fireEvent.click(screen.getAllByRole("button", { name: action })[0]);
  await screen.findByRole("dialog");
  if (dirty) {
    expect(save.mock.calls[0][2]?.ifMatch).toBe(initial.etag);
    expect(finalize).not.toHaveBeenCalled();
  } else {
    expect(save).not.toHaveBeenCalled();
    expect(finalize.mock.calls[0][1]?.ifMatch).toBe(initial.etag);
  }
  expect(marks.value).toBe(dirty ? "PENDING REVIEW" : "INITIAL");
  expect(await mockPackingListsApi.get(id)).toMatchObject({ status: "draft", shipping_marks: "OTHER EDITOR" });
  fireEvent.click(screen.getByRole("button", { name: "Reload without my change" }));
  await waitFor(() => expect((screen.getByRole("textbox", { name: /^Shipping marks/ }) as HTMLTextAreaElement).value).toBe("OTHER EDITOR"));
});
