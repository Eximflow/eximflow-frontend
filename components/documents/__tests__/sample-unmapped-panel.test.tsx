import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ApiError, defineMockOp, setApiMode } from "@/lib/api/core";
import { documentsApi, resetDocumentsMock } from "@/lib/api/documents";
import { defaultCatalogue, defaultLayout } from "@/lib/api/documents/logic";
import { createTemplateFromSample, registerTemplateSampleMocks, resetTemplateSampleMock, type TemplateSampleRun } from "@/lib/api/documents/template-sample";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SampleUnmappedPanel } from "../sample-unmapped-panel";
import { TemplateDesignerScreen } from "../template-designer";

let query = "";
vi.mock("next/navigation", async (orig) => ({ ...(await orig<object>()), useSearchParams: () => new URLSearchParams(query), useRouter: () => ({ push() {}, replace() {}, back() {} }), usePathname: () => "/x" }));

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetTemplateSampleMock();
  resetMockGates();
  registerTemplateSampleMocks();
  setCurrentDemo("demo_owner");
  query = "";
});
afterEach(() => {
  vi.restoreAllMocks();
  setCurrentDemo(null);
});

async function draftRun(name = "alnoor-invoice.pdf"): Promise<TemplateSampleRun> {
  const doc = await documentsApi.upload({ file: new File(["%PDF-1.4 sample"], name, { type: "application/pdf" }), source: "manual" });
  return createTemplateFromSample({ document_id: doc.id, document_type_code: "CI", locale: "en", name: "Demo Noor invoice" }, "k");
}

const layout = defaultLayout("CI", "en");
const cat = defaultCatalogue();
const panel = (runId: string, compact = false) =>
  render(
    <Providers>
      <SampleUnmappedPanel runId={runId} layout={layout} cat={cat} readOnly={false} compact={compact} onAdd={() => {}} />
    </Providers>,
  );

describe("the unmapped values panel", () => {
  it("ac4_lists_unmapped_and_states: skeleton, each value with where and why, the empty line, and a one-line note on an error", async () => {
    const run = await draftRun();
    const { container, unmount } = panel(run.id);
    expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
    expect(await screen.findByText("Container seal no. as per BL")).toBeTruthy();
    expect(screen.getByText("Shipping marks: AN/DXB/26")).toBeTruthy();
    expect(screen.getAllByText("Page 1 · No matching field")).toHaveLength(2);
    unmount();

    // an Excel sample says the cell; the other reasons read in words
    defineMockOp("get_template_sample_run", async () => ({
      ...run,
      unmapped: [
        { text: "Seal", page: null, block_id: null, cell: "B7", reason: "key_not_allowed" },
        { text: "A very long remark", page: 2, block_id: null, cell: null, reason: "text_too_long" },
      ],
    }));
    const second = panel("any");
    expect(await screen.findByText("Cell B7 · Field not allowed in that block")).toBeTruthy();
    expect(screen.getByText("Page 2 · Too long for a label")).toBeTruthy();
    second.unmount();

    defineMockOp("get_template_sample_run", async () => ({ ...run, unmapped: [] }));
    const third = panel("none");
    expect(await screen.findByText("Every value in your sample found a field")).toBeTruthy();
    third.unmount();

    defineMockOp("get_template_sample_run", async () => {
      throw new ApiError({ title: "Not found", status: 404, detail: "gone", details: { code: "run_not_found" } });
    });
    panel("gone");
    expect(await screen.findByText(/isn't available/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add as field" })).toBeNull();
  });

  it("ac5_leave_out_is_session_only: Leave out says Hidden for now, can be shown again, and sends nothing", async () => {
    const run = await draftRun();
    const update = vi.spyOn(documentsApi, "updateTemplate");
    const create = vi.spyOn(documentsApi, "createTemplate");
    panel(run.id);
    await screen.findByText("Container seal no. as per BL");
    fireEvent.click(screen.getAllByRole("button", { name: "Leave out" })[0]);
    expect(screen.getByText("Hidden for now")).toBeTruthy();
    expect(screen.getByText("Hidden for now").parentElement?.textContent).not.toMatch(/saved/i);
    fireEvent.click(screen.getByRole("button", { name: "Show again" }));
    expect(screen.queryByText("Hidden for now")).toBeNull();
    expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("ac7_phone_sheet_trigger: on a phone the panel is one button, N values to map, that opens a sheet with 44 px targets", async () => {
    const run = await draftRun();
    panel(run.id, true);
    const trigger = await screen.findByRole("button", { name: "2 values to map" });
    expect(trigger.className).toContain("min-h-11");
    expect(screen.queryByText("Container seal no. as per BL")).toBeNull();
    fireEvent.click(trigger);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Container seal no. as per BL")).toBeTruthy();
    expect(within(sheet).getAllByRole("button", { name: "Add as field" })[0].className).toContain("touch:h-11");
    expect(within(sheet).getAllByRole("button", { name: "Leave out" })[0].className).toContain("touch:h-11");
  });
});

describe("mapping a value in the designer", () => {
  it("ac5_add_as_field_is_one_undo_step: the item is added with the value's text, the designer is unsaved, and one Undo removes it", async () => {
    const run = await draftRun();
    query = `template=${run.template!.id}&sample_run=${run.id}`;
    render(
      <Providers>
        <TemplateDesignerScreen type="CI" />
      </Providers>,
    );
    const save = async () => (await screen.findByRole("button", { name: /^Save( layout)?$/ })) as HTMLButtonElement;
    expect((await save()).disabled).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "2 values to map" }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Add as field" }))[0]);
    fireEvent.click(screen.getByRole("combobox", { name: "Field" }));
    fireEvent.click((await screen.findAllByRole("option"))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText(/^Added to /)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await screen.findByRole("button", { name: "1 value to map" });
    expect((await save()).disabled).toBe(false);

    const update = vi.spyOn(documentsApi, "updateTemplate");
    fireEvent.click(await save());
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const items = update.mock.calls[0][1].layout!.blocks.flatMap((b) => b.items ?? []);
    expect(items.some((i) => i.label === "Container seal no. as per BL" && i.on)).toBe(true);
  });

  it("ac5: one Undo takes the mapped item back out (unsaved again)", async () => {
    const run = await draftRun();
    query = `template=${run.template!.id}&sample_run=${run.id}`;
    render(
      <Providers>
        <TemplateDesignerScreen type="CI" />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "2 values to map" }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Add as field" }))[0]);
    fireEvent.click(screen.getByRole("combobox", { name: "Field" }));
    fireEvent.click((await screen.findAllByRole("option"))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const saveBtn = () => screen.getByRole("button", { name: /^Save( layout)?$/ }) as HTMLButtonElement;
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(saveBtn().disabled).toBe(true));
    // The panel follows the history: the value is back to be mapped, and Redo marks it added again.
    fireEvent.click(await screen.findByRole("button", { name: "2 values to map" }));
    expect(screen.queryByText(/^Added to /)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await screen.findByRole("button", { name: "1 value to map" });
  });
});
