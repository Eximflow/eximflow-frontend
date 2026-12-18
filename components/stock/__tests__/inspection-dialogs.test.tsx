import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { mockStockApi, resetStockMock, stockKeys } from "@/lib/api/stock";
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
    // The version whose parameters were on screen (in force on the date) is sent.
    expect(body.spec_id).toEqual(expect.any(String));
    // Only the typed parameters are sent, and never an outcome.
    expect(body.results).toHaveLength(2);
    expect(JSON.stringify(body)).not.toMatch(/outcome/);
  });
});

describe("QC-01 complete and decide", () => {
  it("requires a reason and persists the linked lot hold before saving the decision", async () => {
    const lot = await mockStockApi.lot(lotId(1));
    const draft = await mockStockApi.createInspection({ product_id: lot.product_id, inspection_type: "incoming", lot_id: lot.id, results_source: "internal_lab", results: [] });
    const user = userEvent.setup();
    renderWithProviders(<InspectionDetailDialog id={draft.id} onClose={vi.fn()} />);
    await user.type(await screen.findByLabelText("Result for Water"), "0.5");
    await user.click(screen.getByRole("button", { name: "Complete inspection" }));
    await user.click(await screen.findByRole("combobox", { name: "Decision on the goods" }));
    await user.click(await screen.findByRole("option", { name: "On hold" }));
    expect(screen.getByRole("button", { name: "Save decision" })).toBeDisabled();
    expect(await screen.findByText("Say why the lot is on hold.")).toBeTruthy();
    expect(screen.getByLabelText(/Reason for the hold/)).toHaveAttribute("maxlength", "500");
    await user.type(screen.getByLabelText(/Reason for the hold/), "Pending retest");
    const hold = vi.spyOn(mockStockApi, "updateLot");
    const save = vi.spyOn(mockStockApi, "updateInspection").mockRejectedValueOnce(new Error("Decision unavailable"));
    await user.click(screen.getByRole("button", { name: "Save decision" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/QC status is now On hold/);
    expect((await mockStockApi.lot(lot.id)).status).toBe("on_hold");
    expect((await mockStockApi.inspection(draft.id)).disposition).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save decision" }));
    await waitFor(async () => expect(await mockStockApi.inspection(draft.id)).toMatchObject({ disposition: "on_hold", disposition_reason: "Pending retest" }));
    expect(await mockStockApi.lot(lot.id)).toMatchObject({ status: "on_hold", available_qty: "0", hold_reason: "Pending retest" });
    expect(hold).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(2);
  });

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

describe("QC-01 a refused save keeps what was typed", () => {
  it("shows the 412 message, keeps the typed result and the same dialog after the record is refetched", async () => {
    const made = await mockStockApi.createInspection({ product_id: (await mockStockApi.lot(lotId(1))).product_id, inspection_type: "incoming", lot_id: lotId(1), results_source: "internal_lab", results: [] });
    const user = userEvent.setup();
    renderWithProviders(<InspectionDetailDialog id={made.id} onClose={vi.fn()} />);
    const water = (await screen.findByLabelText("Result for Water")) as HTMLInputElement;
    await user.type(water, "0.07");
    // Someone else changes the record first: our version is stale.
    await mockStockApi.updateInspection(made.id, { notes: "changed elsewhere" }, made.version);
    await user.click(screen.getByRole("button", { name: "Save results" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    // The record is refetched with the new version; the field, and the dialog, are the same.
    await waitFor(() => expect((screen.getByLabelText("Result for Water") as HTMLInputElement).value).toBe("0.07"));
    expect(screen.getByLabelText("Result for Water")).toBe(water);
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});

it("locks QC results and remarks through the post-save refresh, then accepts a new edit without submitting it", async () => {
  const made = await mockStockApi.createInspection({ product_id: (await mockStockApi.lot(lotId(1))).product_id, inspection_type: "incoming", lot_id: lotId(1), results_source: "internal_lab", results: [] });
  const user = userEvent.setup();
  const save = vi.spyOn(mockStockApi, "updateInspection");
  renderWithProviders(<InspectionDetailDialog id={made.id} onClose={vi.fn()} />);
  const result = await screen.findByLabelText("Result for Water");
  const remarks = screen.getByLabelText("Remarks for Water");
  await user.type(result, "91");
  await user.type(remarks, "Sample 91");
  const get = mockStockApi.inspection.bind(mockStockApi);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const refresh = vi.spyOn(mockStockApi, "inspection").mockImplementationOnce(async (...args) => {
    await pending;
    return get(...args);
  });
  await user.click(screen.getByRole("button", { name: "Save results" }));
  try {
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(await screen.findByText("Out of specification")).toBeVisible();
    expect(result).toBeDisabled();
    expect(remarks).toBeDisabled();
  } finally {
    release();
  }
  await waitFor(() => expect(result).toBeEnabled());
  expect(remarks).toBeEnabled();
  expect(screen.getByRole("button", { name: "Save results" })).toBeDisabled();
  await user.clear(result);
  await user.type(result, "90");
  await user.clear(remarks);
  await user.type(remarks, "Sample 90");
  expect(result).toHaveValue("90");
  expect(remarks).toHaveValue("Sample 90");
  expect(screen.getByRole("button", { name: "Save results" })).toBeEnabled();
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0][2]).toBe(made.version);
});

it("keeps a remark without a result in the new inspection until corrected", async () => {
  const user = userEvent.setup();
  const create = vi.spyOn(mockStockApi, "createInspection");
  renderWithProviders(<InspectionDialog lotId={lotId(1)} onClose={vi.fn()} />);
  const remarks = await screen.findByLabelText("Remarks for Water");
  await user.type(remarks, "Repeat sample");
  const save = screen.getByRole("button", { name: "Save inspection" });
  expect(save).toBeDisabled();
  expect(screen.getByText("Enter a result or clear the remarks.")).toBeVisible();
  expect(create).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("Result for Water"), "0");
  await user.click(save);
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(create.mock.calls[0][0].results).toMatchObject([{ result: "0", remarks: "Repeat sample" }]);
});

it("blocks save and completion without losing an orphan remark or deleting a previous measurement", async () => {
  const made = await mockStockApi.createInspection({ product_id: (await mockStockApi.lot(lotId(1))).product_id, inspection_type: "incoming", lot_id: lotId(1), results_source: "internal_lab", results: [] });
  const user = userEvent.setup();
  const update = vi.spyOn(mockStockApi, "updateInspection");
  renderWithProviders(<InspectionDetailDialog id={made.id} onClose={vi.fn()} />);
  const remarks = await screen.findByLabelText("Remarks for Water");
  const result = screen.getByLabelText("Result for Water");
  const save = screen.getByRole("button", { name: "Save results" });
  const complete = screen.getByRole("button", { name: "Complete inspection" });
  await user.type(remarks, "Retest");
  await user.type(result, "  ");
  expect(save).toBeDisabled();
  expect(complete).toBeDisabled();
  expect(screen.getByText("Enter a result or clear the remarks.")).toBeVisible();
  expect(remarks).toHaveValue("Retest");
  expect(update).not.toHaveBeenCalled();
  await user.type(result, "3");
  await user.click(save);
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  await waitFor(() => expect(result).toHaveValue("3"));
  expect((await mockStockApi.inspection(made.id)).results).toContainEqual(expect.objectContaining({ result: "3", remarks: "Retest" }));
  await user.clear(result);
  expect(save).toBeDisabled();
  expect(complete).toBeDisabled();
  await user.clear(remarks);
  expect(save).toBeEnabled();
  await user.click(save);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update.mock.calls[1][1].results).toMatchObject([{ result: null }]);
});

it("keeps the opened inspection version when another editor saves during input", async () => {
  const made = await mockStockApi.createInspection({ product_id: (await mockStockApi.lot(lotId(1))).product_id, inspection_type: "incoming", lot_id: lotId(1), results_source: "internal_lab", results: [] });
  const user = userEvent.setup();
  const { client } = renderWithProviders(<InspectionDetailDialog id={made.id} onClose={vi.fn()} />);
  const field = await screen.findByLabelText("Result for Water");
  await user.type(field, "91");
  const remote = await mockStockApi.updateInspection(made.id, { notes: "Concurrent change" }, made.version);
  client.setQueryData(stockKeys.inspection(made.id), remote);
  const save = vi.spyOn(mockStockApi, "updateInspection");
  await user.click(screen.getByRole("button", { name: "Save results" }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][2]).toBe(made.version);
  await waitFor(() => expect(field).toBeEnabled());
  expect(field).toHaveValue("91");
  expect((await mockStockApi.inspection(made.id)).version).toBe(remote.version);
});
