import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { UnsavedWorkKeeper } from "@/components/shell/system-banners";
import { setApiMode } from "@/lib/api/core";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { documentsApi, resetDocumentsMock, type DocumentTemplate } from "@/lib/api/documents";
import { defaultLayout, staticLayoutSchema } from "@/lib/api/documents/logic";
import { layoutSource } from "@/lib/api/documents/logic/layout-source";
import { resetMockGates } from "@/lib/api/me/mock";
import { SESSION_EXPIRED_EVENT } from "@/lib/auth/token";
import { setCurrentDemo } from "@/lib/auth/demo";
import { TemplateDesignerScreen } from "../template-designer";

let query = "";
vi.mock("next/navigation", async (orig) => ({ ...(await orig<object>()), useSearchParams: () => new URLSearchParams(query), useRouter: () => ({ push() {}, replace() {}, back() {} }), usePathname: () => "/x" }));

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
  query = "";
  window.sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  setCurrentDemo(null);
});

const show = (type: "CI" | "PL" = "CI") =>
  render(
    <Providers>
      <UnsavedWorkKeeper />
      <TemplateDesignerScreen type={type} />
    </Providers>,
  );

const seeded = async () => (await documentsApi.templates("CI")).items.find((x) => x.name === "Meridian invoice")!;
const opened = async () => {
  const t = await seeded();
  query = `template=${t.id}`;
  show();
  await screen.findByText(/\d+ blocks/, undefined, { timeout: 5000 });
  await screen.findByRole("button", { name: /^Save( layout)?$/ });
  return t;
};
const block = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}, \\d+ of \\d+$`) });
const saveButton = () => screen.getByRole("button", { name: /^Save( layout)?$/ }) as HTMLButtonElement;
/** Picks the Title block and types its text. */
async function retitle(text: string) {
  fireEvent.click(block("Title"));
  fireEvent.change(await screen.findByLabelText("Title on the page"), { target: { value: text } });
}
const drafts = () => {
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  return Object.keys(JSON.parse(window.sessionStorage.getItem("ef.drafts") ?? "{}"));
};

describe("TPL-04 designer in mock mode", () => {
  it("opens the seeded invoice as its layout (blocks, not the hand-edit choice)", async () => {
    await opened();
    expect(screen.queryByText(/edited after the designer saved it/)).toBeNull();
    expect(screen.queryByText("Convert to a designer template")).toBeNull();
  });

  it("AC1: Save sends the layout only (new shape, no source) and the template reopens from it", async () => {
    const t = await opened();
    const update = vi.spyOn(documentsApi, "updateTemplate");
    expect(saveButton().disabled).toBe(true);
    await retitle("TAX INVOICE");
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(saveButton());
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const body = update.mock.calls[0][1];
    expect(Object.keys(body)).toEqual(["layout"]);
    expect(body.layout).toMatchObject({ version: 1, page: { size: "A4", margins_mm: 15 } });
    expect(body.layout).not.toHaveProperty("v");
    expect(body.layout).not.toHaveProperty("lang");
    const title = body.layout!.blocks.find((b) => b.kind === "title")!;
    expect(title.options).toEqual({ text: "TAX INVOICE" });
    expect(body.layout!.blocks.find((b) => b.kind === "lines")!.items![0].key).toBe("line.description");
    await screen.findByText(/Saved Meridian invoice/);
    const stored = await documentsApi.template(t.id);
    expect(stored.layout!.blocks.find((b) => b.kind === "title")!.options).toMatchObject({ text: "TAX INVOICE" });
    expect(stored.source).toContain("TAX INVOICE");
    expect(stored.source_generated).toBe(true);
    await waitFor(() => expect(saveButton().disabled).toBe(true));
  });

  it("AC4: the preview asks the server to render the layout, not a source", async () => {
    const preview = vi.spyOn(documentsApi, "previewTemplate");
    await opened();
    await waitFor(() => expect(preview).toHaveBeenCalled());
    const req = preview.mock.calls.at(-1)![0];
    expect(req.layout).toMatchObject({ version: 1 });
    expect(req).not.toHaveProperty("source");
    expect(req.locale).toBe("en");
    await retitle("PREVIEWED");
    await waitFor(() => expect(preview.mock.calls.at(-1)![0].layout!.blocks.find((b) => b.kind === "title")!.options).toEqual({ text: "PREVIEWED" }), { timeout: 3000 });
  });

  it("AC2: a template saved by the old designer offers Convert and converts on save", async () => {
    const legacy = await documentsApi.createTemplate({ document_type_code: "CI", name: "Old designer", locale: "es", variant: "old", source: layoutSource(defaultLayout("CI", "es")) });
    expect(legacy.layout).toBeNull();
    query = `template=${legacy.id}`;
    show();
    const convert = await screen.findByRole("button", { name: "Convert to a designer template" }, { timeout: 5000 });
    // Opening it is not unsaved work.
    expect(drafts().filter((k) => k.startsWith("template-layout-"))).toEqual([]);
    const update = vi.spyOn(documentsApi, "updateTemplate");
    fireEvent.click(convert);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(Object.keys(update.mock.calls[0][1])).toEqual(["layout"]);
    await screen.findByText(/Saved Old designer/);
    const stored = await documentsApi.template(legacy.id);
    expect(stored).toMatchObject({ source_generated: true, layout_version: 1 });
    expect(stored.layout!.blocks.find((b) => b.kind === "parties")!.items![0].key).toBe("seller");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Convert to a designer template" })).toBeNull());
  });

  it("AC3: the palette offers only the blocks the layout schema lists", async () => {
    const schema = staticLayoutSchema();
    schema.blocks = schema.blocks.filter((b) => b.kind !== "note" && b.kind !== "footer");
    vi.spyOn(documentsApi, "templateLayoutSchema").mockResolvedValue(schema);
    const t = await seeded();
    query = `template=${t.id}`;
    show();
    await screen.findByText(/\d+ blocks/, undefined, { timeout: 5000 });
    fireEvent.click(await screen.findByRole("button", { name: "Add a block" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).queryByRole("button", { name: "Add Note" })).toBeNull();
    expect(within(sheet).getByRole("button", { name: /Declaration/ })).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: /Footer/ })).toBeNull();
  });

  it("AC3: a value the server no longer prints is flagged, and goes only after a confirmation", async () => {
    const t = await seeded();
    const layout = structuredClone(t.layout!);
    layout.blocks.find((b) => b.kind === "meta")!.items!.push({ key: "doc.secret", label: "Secret ref", on: true });
    vi.spyOn(documentsApi, "template").mockResolvedValue({ ...t, layout } as DocumentTemplate);
    query = `template=${t.id}`;
    show();
    await screen.findByText(/\d+ blocks/, undefined, { timeout: 5000 });
    expect(await screen.findByText(/1 value is no longer available/)).toBeTruthy();
    fireEvent.click(block("Number and date"));
    expect(await screen.findByText("Secret ref")).toBeTruthy();
    expect(screen.getByText(/No longer available/)).toBeTruthy();
    const update = vi.spyOn(documentsApi, "updateTemplate");
    fireEvent.click(saveButton());
    const dialog = await screen.findByRole("dialog", { name: "Remove values that are no longer available?" });
    expect(update).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/Secret ref/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove and save" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1].layout!.blocks.find((b) => b.kind === "meta")!.items!.map((i) => i.key)).toEqual(["doc.number", "doc.date"]);
  });

  it("AC5: a 422 on an unknown option lands on its block, and the person's edits stay", async () => {
    const t = await opened();
    await retitle("MY EDIT");
    const index = (await documentsApi.template(t.id)).layout!.blocks.findIndex((b) => b.kind === "title");
    vi.spyOn(documentsApi, "updateTemplate").mockRejectedValue(
      apiErrorFrom({ title: "Validation failed", status: 422, detail: null, errors: [{ loc: ["body", "layout", "blocks", index, "options", "bogus"], msg: "Extra inputs are not permitted" }] }),
    );
    // Nothing is picked when the save is refused: the block it is about must be found by the mapping alone.
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByLabelText("Title on the page")).toBeNull());
    fireEvent.click(saveButton());
    // The Title block gets picked, its inspector holding the issue with the typed text still in place...
    const field = (await screen.findByLabelText("Title on the page")) as HTMLInputElement;
    expect(field.value).toBe("MY EDIT");
    const inspector = field.closest("section") ?? field.closest("div[class*='flex-col']")!.parentElement!;
    expect(within(inspector as HTMLElement).getAllByRole("alert").some((a) => /Extra inputs are not permitted/.test(a.textContent ?? ""))).toBe(true);
    expect(saveButton().disabled).toBe(false);
    // ...and the page shows it on the Title block itself.
    fireEvent.click(screen.getByRole("tab", { name: /Page/ }));
    expect(within(block("Title").closest("li")!).getByRole("alert").textContent).toMatch(/Extra inputs are not permitted/);
  });

  it("a layout read in the backend's exact shape (null align, every option present) opens clean", async () => {
    const t = await seeded();
    const layout = structuredClone(t.layout!) as { blocks: { align?: string | null; options?: Record<string, unknown> }[] };
    for (const b of layout.blocks) {
      b.align = b.align ?? null;
      b.options = { heading: null, text: null, stamp: null, columns: null, ...b.options };
    }
    vi.spyOn(documentsApi, "template").mockResolvedValue({ ...t, layout } as unknown as DocumentTemplate);
    query = `template=${t.id}`;
    show();
    await screen.findByText(/\d+ blocks/, undefined, { timeout: 5000 });
    await screen.findByRole("button", { name: /^Save( layout)?$/ });
    expect(saveButton().disabled).toBe(true);
  });

  it("a layout_key_unknown refusal reads the layout schema again", async () => {
    const schema = vi.spyOn(documentsApi, "templateLayoutSchema");
    const t = await opened();
    const before = schema.mock.calls.length;
    await retitle("X");
    const meta = (await documentsApi.template(t.id)).layout!.blocks.find((b) => b.kind === "meta")!;
    vi.spyOn(documentsApi, "updateTemplate").mockRejectedValue(
      apiErrorFrom({ title: "Validation failed", status: 422, detail: "'doc.date' is not a value the meta block can print.", details: { code: "layout_key_unknown", key: "doc.date", block: meta.id, kind: "meta" } }),
    );
    fireEvent.click(saveButton());
    await waitFor(() => expect(schema.mock.calls.length).toBeGreaterThan(before));
  });

  it("a layout_invalid that names a unique block's kind lands on that block", async () => {
    await opened();
    await retitle("Y");
    vi.spyOn(documentsApi, "updateTemplate").mockRejectedValue(
      apiErrorFrom({ title: "Validation failed", status: 422, detail: "The layout can't be used: the title block can't be aligned", details: { code: "layout_invalid", reason: "reason_no_align" } }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(saveButton());
    await screen.findByLabelText("Title on the page");
    fireEvent.click(screen.getByRole("tab", { name: /Page/ }));
    expect(within(block("Title").closest("li")!).getByRole("alert").textContent).toMatch(/can't be aligned/);
  });

  it("AC5: undo and redo still work, and unsaved work is kept for a session that ends", async () => {
    const t = await opened();
    expect(drafts().filter((k) => k.startsWith("template-layout-"))).toEqual([]);
    await retitle("CHANGED");
    expect(drafts()).toContain(`template-layout-${t.id}`);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(saveButton().disabled).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(saveButton().disabled).toBe(false));
  });

  it("a template written by hand still opens with the hand-written notice", async () => {
    const hand = await documentsApi.createTemplate({ document_type_code: "CI", name: "By hand", locale: "de", variant: "hand", source: "{{ doc.number }} {{ doc.date }} {{ buyer.name }} {{ totals.amount }} {{ terms.currency }} {{ transport.pol }} {{ transport.pod }}" });
    query = `template=${hand.id}`;
    show();
    expect(await screen.findByText("This template was written by hand", undefined, { timeout: 5000 })).toBeTruthy();
  });
});
