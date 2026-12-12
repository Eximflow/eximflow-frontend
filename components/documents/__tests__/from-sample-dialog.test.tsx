import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ApiError, defineMockOp, etagFor, setApiMode } from "@/lib/api/core";
import { documentsApi, resetDocumentsMock, type DocumentRead } from "@/lib/api/documents";
import { createTemplateFromSample, registerTemplateSampleMocks, resetTemplateSampleMock } from "@/lib/api/documents/template-sample";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { FromSampleDialog, FromSampleEntry } from "../from-sample-dialog";
import { TemplateDesignerScreen } from "../template-designer";

let query = "";
const push = vi.fn();
vi.mock("next/navigation", async (orig) => ({ ...(await orig<object>()), useSearchParams: () => new URLSearchParams(query), useRouter: () => ({ push, replace() {}, back() {} }), usePathname: () => "/x" }));

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetTemplateSampleMock();
  resetMockGates();
  registerTemplateSampleMocks();
  setCurrentDemo("demo_owner");
  query = "";
  push.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  setCurrentDemo(null);
});

const pdf = (name = "alnoor-invoice.pdf") => new File(["%PDF-1.4 sample"], name, { type: "application/pdf" });
const show = (ui: React.ReactNode) => render(<Providers>{ui}</Providers>);
const fail = (status: number, code: string) => new ApiError({ title: "Request failed", status, detail: "server words", details: { code } });

describe("TPL-02 entry", () => {
  it("ac1_button_needs_permission_and_ai: shown to a manager with AI on; absent without settings:manage; with AI off the template manual line stands in", async () => {
    const owner = show(<FromSampleEntry type="CI" showManual />);
    expect(await screen.findByRole("button", { name: "Create from a sample" })).toBeTruthy();
    expect(screen.queryByTestId("from-sample-manual")).toBeNull();
    owner.unmount();

    setCurrentDemo("demo_viewer");
    const viewer = show(<FromSampleEntry type="CI" showManual />);
    await new Promise((r) => setTimeout(r, 60));
    expect(screen.queryByRole("button", { name: "Create from a sample" })).toBeNull();
    expect(screen.queryByTestId("from-sample-manual")).toBeNull();
    viewer.unmount();

    setCurrentDemo("demo_owner");
    setMockWorkspaceAi(false);
    show(<FromSampleEntry type="CI" showManual />);
    // The gate's own manual line is about forms; this page's manual twin is the standard template.
    expect((await screen.findByTestId("from-sample-manual")).textContent).toBe("Copy a standard template and edit it in the designer.");
    expect(screen.queryByRole("button", { name: "Create from a sample" })).toBeNull();
  });

  it("ac1: the designer's start choice offers it to a manager of a hand-written template, and not to a viewer", async () => {
    const hand = await documentsApi.createTemplate({ document_type_code: "CI", name: "By hand", locale: "de", variant: "hand", source: "{{ doc.number }} {{ doc.date }} {{ buyer.name }} {{ totals.amount }} {{ terms.currency }} {{ transport.pol }} {{ transport.pod }}" });
    query = `template=${hand.id}`;
    const owner = show(<TemplateDesignerScreen type="CI" />);
    expect(await screen.findByText("This template was written by hand", undefined, { timeout: 5000 })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Create from a sample" })).toBeTruthy();
    owner.unmount();

    setCurrentDemo("demo_viewer");
    show(<TemplateDesignerScreen type="CI" />);
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("button", { name: "Create from a sample" })).toBeNull();
  });
});

describe("the dialog", () => {
  it("ac2_upload_wait_draft_navigate: uploads, waits for the pages, drafts once with an Idempotency-Key, then opens the designer", async () => {
    const real = documentsApi.get.bind(documentsApi);
    const upload = vi.spyOn(documentsApi, "upload");
    let polls = 0;
    const get = vi.spyOn(documentsApi, "get").mockImplementation(async (id, o) => {
      const doc = await real(id, o);
      polls += 1;
      return { ...doc, render_status: polls < 3 ? (polls === 1 ? "pending" : "rendering") : "ready" } as typeof doc;
    });
    const calls: { key?: string; body: unknown }[] = [];
    defineMockOp("create_template_from_sample", async (init) => {
      calls.push({ key: init.idempotencyKey || undefined, body: init.body });
      registerTemplateSampleMocks();
      return createTemplateFromSample(init.body as never, init.idempotencyKey as string);
    });
    show(<FromSampleDialog type="CI" file={pdf()} pollMs={5} onClose={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Name (optional)"), { target: { value: "Demo Noor invoice" } });
    fireEvent.click(screen.getByRole("button", { name: "Create template" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][0]).toMatchObject({ source: "manual" });
    expect(get.mock.calls.length).toBeGreaterThanOrEqual(3);
    const steps = within(screen.getByRole("list", { name: "Progress" })).getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual(["Uploading", "Preparing pages", "Drafting from your sample"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].key).toMatch(/\S{8,}/);
    expect(calls[0].body).toMatchObject({ document_type_code: "CI", locale: "en", name: "Demo Noor invoice" });
    const url = String(push.mock.calls[0][0]);
    expect(url).toMatch(/^\/settings\/templates\/ci\/design\?template=[^&]+&sample_run=[^&]+$/);
  });

  it("ac2: a Word or Excel sample skips the page wait", async () => {
    const doc = { id: "d1", original_filename: "format.docx", render_status: "pending" } as DocumentRead;
    vi.spyOn(documentsApi, "upload").mockResolvedValue(doc);
    const get = vi.spyOn(documentsApi, "get");
    const seen: unknown[] = [];
    defineMockOp("create_template_from_sample", async (init) => {
      seen.push(init.body);
      return { id: "run-x", template: { id: "tpl-x" } } as never;
    });
    const word = new File(["x"], "format.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    show(<FromSampleDialog type="CI" file={word} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Create template" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/settings/templates/ci/design?template=tpl-x&sample_run=run-x"));
    expect(get).not.toHaveBeenCalled();
    expect(screen.queryByText("Preparing pages")).toBeNull();
    expect(seen[0]).toMatchObject({ document_id: "d1" });
  });

  it("ac3_error_codes_in_words: each answer reads as its sentence, the file stays and nothing navigates", async () => {
    const cases: [number, string, RegExp][] = [
      [422, "sample_format_unsupported", /This kind of file can't be used\. Upload a PDF, a photo or scan, a Word file \(\.docx\) or an Excel file \(\.xlsx\)\./],
      [422, "sample_too_long", /Use a sample of 10 pages or fewer\./],
      [409, "document_not_ready", /The file is still being prepared\. Try again in a moment\./],
      [422, "draft_failed", /We couldn't draft a template from this sample\. Try a clearer copy, or start from a standard template\./],
      [503, "draft_deferred", /Drafting isn't available right now\. Nothing was saved; try again in a few minutes\./],
      [404, "document_not_found", /The uploaded file is no longer available\. Upload it again\./],
    ];
    show(<FromSampleDialog type="CI" file={pdf()} onClose={() => {}} />);
    for (const [status, code, text] of cases) {
      defineMockOp("create_template_from_sample", async () => {
        throw fail(status, code);
      });
      fireEvent.click(await screen.findByRole("button", { name: /^(Create template|Try again)$/ }));
      expect((await screen.findByRole("alert")).textContent).toMatch(text);
      expect(screen.getByText("alnoor-invoice.pdf")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Choose another file" })).toBeTruthy();
      await screen.findByRole("button", { name: "Try again" });
    }
    expect(push).not.toHaveBeenCalled();
  });

  it("ac3: ai_feature_disabled shows the gate's reason; a render that failed says the file couldn't be opened", async () => {
    show(<FromSampleDialog type="CI" file={pdf()} pollMs={5} onClose={() => {}} />);
    defineMockOp("create_template_from_sample", async () => {
      throw fail(409, "ai_feature_disabled");
    });
    setMockWorkspaceAi(false);
    fireEvent.click(await screen.findByRole("button", { name: "Create template" }));
    expect((await screen.findByRole("alert")).textContent).toBe("server words");
    setMockWorkspaceAi(true);
    const real = documentsApi.get.bind(documentsApi);
    vi.spyOn(documentsApi, "get").mockImplementation(async (id, o) => ({ ...(await real(id, o)), render_status: "failed" }) as never);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/This file couldn't be opened\. Try another copy\./));
    expect(push).not.toHaveBeenCalled();
  });

  it("Cancel works while the pages are prepared, and nothing is requested after the dialog closes", async () => {
    const real = documentsApi.get.bind(documentsApi);
    const get = vi.spyOn(documentsApi, "get").mockImplementation(async (id, o) => ({ ...(await real(id, o)), render_status: "rendering" }) as never);
    const onClose = vi.fn();
    const view = show(<FromSampleDialog type="CI" file={pdf()} pollMs={10} onClose={onClose} />);
    fireEvent.click(await screen.findByRole("button", { name: "Create template" }));
    await waitFor(() => expect(get).toHaveBeenCalled());
    const cancel = screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(false);
    fireEvent.click(cancel);
    expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount();
    const seen = get.mock.calls.length;
    await new Promise((r) => setTimeout(r, 80));
    expect(get.mock.calls.length).toBe(seen);
    expect(push).not.toHaveBeenCalled();
  });

  it("Choose another file clears the sample", async () => {
    defineMockOp("create_template_from_sample", async () => {
      throw fail(422, "sample_too_long");
    });
    show(<FromSampleDialog type="CI" file={pdf()} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Create template" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Choose another file" }));
    await waitFor(() => expect(screen.queryByText("alnoor-invoice.pdf")).toBeNull());
    expect(screen.getByText("Drop a sample here or choose a file")).toBeTruthy();
  });
});

describe("publishing a drafted template from the designer", () => {
  async function drafted() {
    const doc = await documentsApi.upload({ file: pdf(), source: "manual" });
    const run = await createTemplateFromSample({ document_id: doc.id, document_type_code: "CI", locale: "en", name: "Demo Noor invoice" }, "k");
    query = `template=${run.template!.id}&sample_run=${run.id}`;
    show(<TemplateDesignerScreen type="CI" />);
    await screen.findByRole("button", { name: "Turn on" }, { timeout: 5000 });
    return run;
  }

  it("shows the drafted-from-a-sample label while the template is off", async () => {
    await drafted();
    expect(screen.getByText("Drafted from your sample · Off")).toBeTruthy();
  });

  it("ac6_turn_on_if_match: sends is_active (and is_default) with the version as If-Match", async () => {
    const run = await drafted();
    const update = vi.spyOn(documentsApi, "updateTemplate");
    fireEvent.click(screen.getByRole("checkbox", { name: /Make it the default for/ }));
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][0]).toBe(run.template!.id);
    expect(update.mock.calls[0][1]).toEqual({ is_active: true, is_default: true });
    expect(update.mock.calls[0][2]).toEqual({ ifMatch: etagFor(run.template!.version) });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull());
    expect((await documentsApi.template(run.template!.id)).is_active).toBe(true);
  });

  it("ac6: a 412 says it changed under the person", async () => {
    await drafted();
    vi.spyOn(documentsApi, "updateTemplate").mockRejectedValueOnce(new ApiError({ title: "Precondition failed", status: 412, detail: "stale" }));
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Changed by someone else — reload");
    const read = vi.spyOn(documentsApi, "template");
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(read).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("ac6: both publish buttons wait for unsaved changes to be saved", async () => {
    await drafted();
    expect((screen.getByRole("button", { name: "Turn on" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: /values? to map/ }, { timeout: 5000 }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Add as field" }))[0]);
    fireEvent.click(screen.getByRole("combobox", { name: "Field" }));
    fireEvent.click((await screen.findAllByRole("option"))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect((screen.getByRole("button", { name: "Turn on" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Save as buyer variant" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Save your changes first")).toBeTruthy();
  });

  it("ac6_variant_presets_template: the buyer variant dialog opens on the drafted template and sends its id", async () => {
    const run = await drafted();
    const create = vi.spyOn(documentsApi, "createVariant");
    fireEvent.click(screen.getByRole("button", { name: "Save as buyer variant" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Demo Noor invoice")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Buyer" }));
    fireEvent.click((await within(dialog).findAllByRole("option")).find((o) => !o.hasAttribute("aria-disabled") || o.getAttribute("aria-disabled") === "false")!);
    fireEvent.click(within(dialog).getByRole("button", { name: /^Add settings$|^Save settings$|Create/ }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][1]).toMatchObject({ template_id: run.template!.id });
  });
});
