import "@/components/ui/__tests__/helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { documentsApi } from "@/lib/api/documents";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { shipmentId } from "@/lib/api/documents/mock/ids";
import { resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { Providers } from "@/components/ui/__tests__/helpers";
import { PackingListScreen } from "../packing-list-screen";
import { LabelsDialog, labelsRequest, DEFAULT_LABELS_CHOICE } from "../labels-dialog";

const push = vi.fn();
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }) }));

const SHIPMENT = shipmentId("EXP-0418");

function open() {
  return render(
    <Providers>
      <LabelsDialog open onClose={() => {}} shipmentId={SHIPMENT} />
    </Providers>,
  );
}

/** The Draft/Preview buttons wait for the signed-in person's permissions. */
async function enabled(name: string) {
  const b = (await screen.findByRole("button", { name })) as HTMLButtonElement;
  await waitFor(() => expect(b.disabled).toBe(false));
  return b;
}

function problem(status: number, code: string) {
  return new ApiError({ status, code, title: code, detail: "server text", type: "about:blank" } as never);
}

beforeEach(() => {
  resetShipmentOps();
  setApiMode("mock");
  setCurrentDemo("demo_ops");
  window.localStorage.clear();
  push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setCurrentDemo(null);
  setApiMode(null);
});

describe("labels dialog", () => {
  it("ac1_generate_body", async () => {
    const generate = vi.spyOn(documentsApi, "generate");
    open();
    fireEvent.click(await screen.findByRole("tab", { name: "Pallet" }));
    fireEvent.click(screen.getByRole("tab", { name: "6" }));
    fireEvent.change(screen.getByLabelText("Packages (optional)"), { target: { value: "1-30" } });
    fireEvent.click(await enabled("Draft labels"));
    await waitFor(() => expect(generate).toHaveBeenCalled());
    expect(generate.mock.calls[0][0]).toMatchObject({ type: "LABELS", shipment_id: SHIPMENT, options: { per: "pallet", page_size: "A4", labels_per_page: 6, package_range: "1-30" } });
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/documents\/.+\/edit$/)));
  });

  it("ac2_preview_and_page_size", async () => {
    const preview = vi.spyOn(documentsApi, "preview").mockResolvedValue("<p>labels</p>");
    open();
    expect(await screen.findByRole("tab", { name: "8" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "100 x 150 mm thermal" }));
    expect(screen.queryByRole("tab", { name: "8" })).toBeNull();
    fireEvent.click(await enabled("Preview"));
    await waitFor(() => expect(preview).toHaveBeenCalled());
    expect(preview.mock.calls[0][0]).toEqual(labelsRequest(SHIPMENT, { ...DEFAULT_LABELS_CHOICE, pageSize: "100x150mm" }));
    expect(preview.mock.calls[0][0].options).toMatchObject({ page_size: "100x150mm", labels_per_page: 1 });
  });

  it("ac3_errors_and_disabled", async () => {
    const generate = vi.spyOn(documentsApi, "generate");
    generate.mockRejectedValueOnce(problem(409, "no_packing_list"));
    open();
    fireEvent.click(await enabled("Draft labels"));
    expect((await screen.findByRole("alert")).textContent).toContain("Save the packing list first.");
    generate.mockRejectedValueOnce(problem(422, "labels_too_many"));
    fireEvent.click(await enabled("Draft labels"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("More than 2,000 labels - print a range."));
    generate.mockRejectedValueOnce(problem(422, "package_range_invalid"));
    fireEvent.click(await enabled("Draft labels"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("package range isn't valid"));
    expect(push).not.toHaveBeenCalled();
  });

  it("ac3_action_disabled_without_packing_list", async () => {
    const view = render(
      <Providers>
        <PackingListScreen refId="EXP-0421" />
      </Providers>,
    );
    const none = await screen.findByRole("button", { name: "Print labels" });
    await waitFor(() => expect((none as HTMLButtonElement).disabled).toBe(true));
    expect(none.getAttribute("title")).toBe("Save the packing list first");
    expect((await screen.findByTestId("labels-hint")).textContent).toContain("Save the packing list first");
    view.unmount();
    render(
      <Providers>
        <PackingListScreen refId="EXP-0418" />
      </Providers>,
    );
    await waitFor(() => expect((screen.getByRole("button", { name: "Print labels" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("ac1_screen_drafts_with_ops_shipment_id", async () => {
    const generate = vi.spyOn(documentsApi, "generate");
    render(
      <Providers>
        <PackingListScreen refId="EXP-0418" />
      </Providers>,
    );
    const btn = await screen.findByRole("button", { name: "Print labels" });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(btn);
    fireEvent.change(await screen.findByLabelText("Packages (optional)"), { target: { value: "1-30" } });
    fireEvent.click(await enabled("Draft labels"));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/documents\/.+\/edit$/)));
    expect(generate.mock.calls[0][0]).toMatchObject({ type: "LABELS", shipment_id: SHIPMENT_IDS.s0418 });
  });

  it("mock raises the backend's label errors", async () => {
    await expect(documentsApi.generate({ type: "LABELS", shipment_id: SHIPMENT_IDS.s0421, ai_assist: false, options: { per: "package", page_size: "A4", labels_per_page: 4 } })).rejects.toMatchObject({ code: "no_packing_list" });
    const base = { type: "LABELS", shipment_id: SHIPMENT_IDS.s0418, ai_assist: false } as const;
    await expect(documentsApi.generate({ ...base, options: { per: "package", page_size: "A4", labels_per_page: 4, package_range: "1-9999" } })).rejects.toMatchObject({ code: "package_range_invalid" });
    await expect(documentsApi.generate({ ...base, options: { per: "package", page_size: "A4", labels_per_page: 4, package_range: "abc" } })).rejects.toMatchObject({ code: "package_range_invalid" });
    const ok = await documentsApi.generate({ ...base, options: { per: "package", page_size: "A4", labels_per_page: 8, package_range: "1-16" } });
    expect(ok.document_type_code).toBe("LABELS");
  });

  it("a viewer can preview but not draft", async () => {
    setCurrentDemo("demo_viewer");
    open();
    await enabled("Preview");
    expect((screen.getByRole("button", { name: "Draft labels" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/can't draft documents/)).toBeTruthy();
  });

  it("ac4_remembers_choice", async () => {
    const first = open();
    fireEvent.click(await screen.findByRole("tab", { name: "Pallet" }));
    fireEvent.click(screen.getByRole("tab", { name: "2" }));
    fireEvent.change(screen.getByLabelText("Packages (optional)"), { target: { value: "1-5" } });
    fireEvent.click(await enabled("Draft labels"));
    await waitFor(() => expect(push).toHaveBeenCalled());
    first.unmount();
    open();
    await waitFor(() => expect(screen.getByRole("tab", { name: "Pallet" }).getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByRole("tab", { name: "2" }).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByLabelText("Packages (optional)") as HTMLInputElement).value).toBe("");
  });
});
