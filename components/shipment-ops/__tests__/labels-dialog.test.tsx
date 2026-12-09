import "@/components/ui/__tests__/helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { documentsApi } from "@/lib/api/documents";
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

function problem(status: number, code: string) {
  return new ApiError({ status, code, title: code, detail: "server text", type: "about:blank" } as never);
}

beforeEach(() => {
  resetShipmentOps();
  setApiMode("mock");
  window.localStorage.clear();
  push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
});

describe("labels dialog", () => {
  it("ac1_generate_body", async () => {
    const generate = vi.spyOn(documentsApi, "generate");
    open();
    fireEvent.click(await screen.findByRole("tab", { name: "Pallet" }));
    fireEvent.click(screen.getByRole("tab", { name: "6" }));
    fireEvent.change(screen.getByLabelText("Packages (optional)"), { target: { value: "1-30" } });
    fireEvent.click(screen.getByRole("button", { name: "Draft labels" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(preview).toHaveBeenCalled());
    expect(preview.mock.calls[0][0]).toEqual(labelsRequest(SHIPMENT, { ...DEFAULT_LABELS_CHOICE, pageSize: "100x150mm" }));
    expect(preview.mock.calls[0][0].options).toMatchObject({ page_size: "100x150mm", labels_per_page: 1 });
  });

  it("ac3_errors_and_disabled", async () => {
    const generate = vi.spyOn(documentsApi, "generate");
    generate.mockRejectedValueOnce(problem(409, "no_packing_list"));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Draft labels" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Save the packing list first.");
    generate.mockRejectedValueOnce(problem(422, "labels_too_many"));
    fireEvent.click(screen.getByRole("button", { name: "Draft labels" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("More than 2,000 labels - print a range."));
    generate.mockRejectedValueOnce(problem(422, "package_range_invalid"));
    fireEvent.click(screen.getByRole("button", { name: "Draft labels" }));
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
    view.unmount();
    render(
      <Providers>
        <PackingListScreen refId="EXP-0418" />
      </Providers>,
    );
    await waitFor(() => expect((screen.getByRole("button", { name: "Print labels" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("ac4_remembers_choice", async () => {
    const first = open();
    fireEvent.click(await screen.findByRole("tab", { name: "Pallet" }));
    fireEvent.click(screen.getByRole("tab", { name: "2" }));
    fireEvent.change(screen.getByLabelText("Packages (optional)"), { target: { value: "1-5" } });
    fireEvent.click(screen.getByRole("button", { name: "Draft labels" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    first.unmount();
    open();
    await waitFor(() => expect(screen.getByRole("tab", { name: "Pallet" }).getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByRole("tab", { name: "2" }).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByLabelText("Packages (optional)") as HTMLInputElement).value).toBe("1-5");
  });
});
