import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/messages/en/onboarding.json";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { problem, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { CLOSED_BATCH_ID, mockFile, OPEN_BATCH_ID } from "@/lib/api/onboarding-import/fixtures";
import { FILE_REASONS, onboardingImportMock, POLL_MS, registerOnboardingImportMockOps } from "@/lib/api/onboarding-import";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/settings/data/onboarding-import",
}));
vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermissions: () => ({ permissions: ["master:write", "tenant:read"], role: "owner", ready: true }) };
});

const { FilesPanel } = await import("../files-panel");
const oi = en.onboardingImport;

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  resetSetupMocks();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  registerOnboardingImportMockOps();
});

const pdf = (name: string, body = name) => new File([body], name, { type: "application/pdf" });
const rows = () => screen.queryAllByTestId("onboarding-file");
const rowOf = (name: string) => rows().find((r) => within(r).queryByText(name))!;

function drop(container: HTMLElement, files: File[]) {
  const input = container.querySelector<HTMLInputElement>("input[type=file]")!;
  fireEvent.change(input, { target: { files } });
}

/** Wrap the real mock operations so a test can count calls and still get the mock's answers. */
function spy() {
  const calls = { batch: 0, files: 0, upload: [] as number[], close: [] as (string | undefined)[] };
  defineMockOp("get_onboarding_import", ({ path }) => {
    calls.batch++;
    return onboardingImportMock.get(path!.onboarding_import_id);
  });
  defineMockOp("list_onboarding_files", ({ path, query }) => {
    calls.files++;
    return onboardingImportMock.files(path!.onboarding_import_id, query);
  });
  defineMockOp("upload_onboarding_files", ({ path, form }) => {
    calls.upload.push(form!.getAll("files").length);
    return onboardingImportMock.upload(path!.onboarding_import_id, form);
  });
  defineMockOp("close_onboarding_import", ({ path, ifMatch }) => {
    calls.close.push(ifMatch);
    return onboardingImportMock.close(path!.onboarding_import_id, ifMatch);
  });
  return calls;
}

describe("IMX-05 files: upload (AC3)", () => {
  it("ac3_upload_errors_in_words: 23 dropped files go up as 20 + 3 and every row shows once, in upload order", async () => {
    const calls = spy();
    const { container } = renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    const names = Array.from({ length: 23 }, (_, i) => `scan-${String(i).padStart(2, "0")}.pdf`);
    drop(container, names.map((n) => pdf(n)));
    await waitFor(() => expect(rows()).toHaveLength(5 + 23));
    expect(calls.upload).toEqual([20, 3]);
    expect(rows().slice(5).map((r) => within(r).getByText(/scan-\d+\.pdf/).textContent)).toEqual(names);
    expect(await screen.findByText("23 files added")).toBeInTheDocument();
  });

  it("ac3_upload_errors_in_words: a repeated file shows once; an empty file is named with its reason; an unsupported one is listed as unreadable", async () => {
    const { container } = renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    drop(container, [pdf("twice.pdf", "same"), pdf("twice.pdf", "same"), pdf("blank.pdf", ""), new File(["w"], "memo.docx")]);
    expect(await screen.findByText(`blank.pdf was not added: ${oi.reason.empty}`)).toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(5 + 2));
    expect(rows().filter((r) => within(r).queryByText("twice.pdf"))).toHaveLength(1);
    expect(within(rowOf("memo.docx")).getByText(oi.reason.unsupported_type)).toBeInTheDocument();
    expect(within(rowOf("memo.docx")).getByText("Failed")).toBeInTheDocument();
  });

  it("ac3_upload_errors_in_words: too many files, closed batch and no files show in words", async () => {
    const { container } = renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    defineMockOp("upload_onboarding_files", () => {
      throw problem(422, "backend english", { code: "onboarding_import_too_many_files" });
    });
    drop(container, [pdf("a.pdf")]);
    expect(await screen.findByText(oi.upload.error.onboarding_import_too_many_files)).toBeInTheDocument();
    defineMockOp("upload_onboarding_files", () => {
      throw problem(409, "backend english", { code: "onboarding_import_closed" });
    });
    drop(container, [pdf("b.pdf")]);
    expect(await screen.findByText(oi.upload.error.onboarding_import_closed)).toBeInTheDocument();
    expect(screen.queryByText(oi.upload.error.onboarding_import_too_many_files)).toBeNull();
    defineMockOp("upload_onboarding_files", () => {
      throw problem(422, "backend english", { code: "no_files" });
    });
    drop(container, [pdf("c.pdf")]);
    expect(await screen.findByText(oi.upload.error.no_files)).toBeInTheDocument();
    expect(screen.getByText("1 file was not uploaded.")).toBeInTheDocument();
  });

  it("the picker offers the readable types, a dropped file of another type is still sent", async () => {
    const calls = spy();
    const { container } = renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    expect(container.querySelector("input[type=file]")).toHaveAttribute("accept", ".pdf,.png,.jpg,.jpeg,.tif,.tiff,.xlsx,.csv,.xml");
    drop(container, [new File(["x"], "legacy.docx")]);
    await waitFor(() => expect(calls.upload).toEqual([1]));
  });
});

describe("IMX-05 files: reading progress (AC4)", () => {
  it("ac4_polls_while_reading: the batch and files refetch every 3 s while reading, and stop when reading is false", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = spy();
    renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    expect(calls.batch).toBe(1);
    expect(rowOf("buyers.xlsx")).toHaveAttribute("data-status", "reading");
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS - 100));
    expect(calls.batch).toBe(1);
    // 3 s: the batch and the files are read again; the files finish, the batch still said "reading" a moment ago.
    await act(() => vi.advanceTimersByTimeAsync(200));
    await waitFor(() => expect(calls.batch).toBe(2));
    await waitFor(() => expect(rowOf("buyers.xlsx")).toHaveAttribute("data-status", "read"));
    expect(screen.getByRole("button", { name: oi.batch.finish })).toBeDisabled();
    // Next poll: the batch says reading is over.
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    await waitFor(() => expect(calls.batch).toBe(3));
    await waitFor(() => expect(screen.getByRole("button", { name: oi.batch.finish })).toBeEnabled());
    // Reading is over: the files were read once more, then nothing.
    await act(() => vi.advanceTimersByTimeAsync(200));
    const settled = { batch: calls.batch, files: calls.files };
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 4));
    expect(calls.batch).toBe(settled.batch);
    expect(calls.files).toBe(settled.files);
  });

  it("ac4_polls_while_reading: each file shows its status, the record count and its reason", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    expect(within(rowOf("tally-masters.xml")).getByText("Reading…")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 200));
    await waitFor(() => expect(within(rowOf("tally-masters.xml")).getByText("Read · 12 records")).toBeInTheDocument());
    expect(within(rowOf("buyers.xlsx")).getByText("Read")).toBeInTheDocument();
    expect(within(rowOf("INV-2025-118.pdf")).getByText("Add by hand")).toBeInTheDocument();
    expect(within(rowOf("INV-2025-118.pdf")).getByText(oi.reason.ai_off)).toBeInTheDocument();
    expect(within(rowOf("notes.docx")).getByText(oi.reason.unsupported_type)).toBeInTheDocument();
  });

  it("ac4_every_reason_has_words: every FileReason has a catalogue sentence, shown without the backend's message", async () => {
    expect(Object.keys(oi.reason).filter((k) => k !== "unknown").sort()).toEqual([...FILE_REASONS].sort());
    const files = [...FILE_REASONS.map((reason, i) => mockFile(OPEN_BATCH_ID, 300 + i, `r-${reason}.pdf`, { status: reason === "ai_off" || reason === "budget_reached" || reason === "spreadsheet_kind_unclear" ? "needs_manual" : "failed", reason, message: null })), mockFile(OPEN_BATCH_ID, 330, "future.pdf", { status: "failed", reason: "brand_new_code" as never, message: "A brand new backend sentence" }), mockFile(OPEN_BATCH_ID, 331, "bare.pdf", { status: "failed", reason: "brand_new_code" as never, message: null })];
    defineMockOp("list_onboarding_files", () => ({ items: files, next_cursor: null }));
    renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("r-ai_off.pdf");
    for (const reason of FILE_REASONS) expect(within(rowOf(`r-${reason}.pdf`)).getByText((oi.reason as Record<string, string>)[reason]!)).toBeInTheDocument();
    expect(within(rowOf("future.pdf")).getByText("A brand new backend sentence")).toBeInTheDocument();
    expect(within(rowOf("bare.pdf")).getByText(oi.reason.unknown)).toBeInTheDocument();
    expect(within(rowOf("r-too_large.pdf")).getByText("Failed")).toBeInTheDocument();
    expect(within(rowOf("r-no_text.pdf")).queryByText(oi.file.needsManualHint)).toBeNull();
  });
});

describe("IMX-05 files: AI off (AC5)", () => {
  it("ac5_ai_off_banner: with AI off the info banner shows, uploads still work, ai_off files say add by hand, no AI mark anywhere", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { container } = renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    const banner = await screen.findByTestId("onboarding-import-ai-off");
    expect(banner).toHaveTextContent("Reading PDFs and scans is off for now. Spreadsheets and Tally exports still work; PDFs will be listed for adding by hand.");
    expect(banner).toHaveTextContent(oi.ai.reason.feature_off_for_workspace);
    drop(container, [pdf("new-invoice.pdf")]);
    await screen.findByText("new-invoice.pdf");
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    await waitFor(() => expect(within(rowOf("new-invoice.pdf")).getByText("Reading PDFs is off — add these by hand")).toBeInTheDocument());
    expect(container.querySelector("[data-ai-mark]")).toBeNull();
    expect(document.querySelector("[data-ai-mark]")).toBeNull();
  });

  it("ac5_ai_off_banner: with the feature on there is no banner and PDFs are read", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await callOp("set_ai_feature", { path: { key: "onboarding_import" }, body: { enabled: true } });
    renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    expect(screen.queryByTestId("onboarding-import-ai-off")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    await waitFor(() => expect(within(rowOf("INV-2025-118.pdf")).getByText(/^Read · /)).toBeInTheDocument());
  });
});

describe("IMX-05 files: spreadsheets and files (AC6)", () => {
  it("ac6_spreadsheet_links_to_wizard: a read spreadsheet links to the wizard with its import and this batch to return to", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("buyers.xlsx");
    expect(within(rowOf("buyers.xlsx")).queryByRole("link", { name: "Map columns" })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 200));
    const link = await within(rowOf("buyers.xlsx")).findByRole("link", { name: "Map columns" });
    const url = new URL(link.getAttribute("href")!, "http://x");
    expect(url.pathname).toBe("/settings/data/import");
    expect(url.searchParams.get("import")).toMatch(/^[0-9a-f-]{36}$/);
    expect(url.searchParams.get("return")).toBe(`/settings/data/onboarding-import/${OPEN_BATCH_ID}`);
    expect(within(rowOf("tally-masters.xml")).queryByRole("link", { name: "Map columns" })).toBeNull();
  });

  it("ac6_spreadsheet_links_to_wizard: Open file downloads through the content route as a blob; a file that wasn't kept says so", async () => {
    const created: Blob[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => (created.push(b), "blob:mock"), revokeObjectURL: () => {} }));
    renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    fireEvent.click(within(rowOf("INV-2025-118.pdf")).getByRole("button", { name: "Open file" }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(created).toHaveLength(1);
    expect(created[0]).toBeInstanceOf(Blob);
    expect(within(rowOf("INV-2025-118.pdf")).queryByRole("alert")).toBeNull();
    fireEvent.click(within(rowOf("notes.docx")).getByRole("button", { name: "Open file" }));
    expect(await within(rowOf("notes.docx")).findByText("This file wasn't kept")).toBeInTheDocument();
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });
});

describe("IMX-05 files: finish (AC7)", () => {
  it("ac7_close_if_match_and_states: disabled while reading, then sends If-Match from the batch's version and shows Finished with no upload", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = spy();
    renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    const finish = screen.getByRole("button", { name: oi.batch.finish });
    expect(finish).toBeDisabled();
    expect(screen.getByText(oi.batch.finishWait)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 200));
    await waitFor(() => expect(screen.getByRole("button", { name: oi.batch.finish })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: oi.batch.finish }));
    await waitFor(() => expect(calls.close).toEqual(['W/"1"']));
    expect(await screen.findByText(oi.batch.finishedNote)).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-import-upload")).toBeNull();
    expect(screen.queryByRole("button", { name: oi.batch.finish })).toBeNull();
    expect(screen.getAllByText("Finished").length).toBeGreaterThan(0);
  });

  it("ac7_close_if_match_and_states: 409 onboarding_import_reading and 412 show in words", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithProviders(<FilesPanel id={OPEN_BATCH_ID} />);
    await screen.findByText("INV-2025-118.pdf");
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 200));
    await waitFor(() => expect(screen.getByRole("button", { name: oi.batch.finish })).toBeEnabled());
    defineMockOp("close_onboarding_import", () => {
      throw problem(409, "backend english", { code: "onboarding_import_reading" });
    });
    fireEvent.click(screen.getByRole("button", { name: oi.batch.finish }));
    expect(await screen.findByText(oi.batch.closeReading)).toBeInTheDocument();
    defineMockOp("close_onboarding_import", () => {
      throw problem(412, "backend english", { code: "version_mismatch" });
    });
    fireEvent.click(screen.getByRole("button", { name: oi.batch.finish }));
    expect(await screen.findByText(oi.batch.closeChanged)).toBeInTheDocument();
    expect(screen.queryByText(oi.batch.closeReading)).toBeNull();
  });

  it("ac7_close_if_match_and_states: a finished batch from the list is read-only: Finished, no drop zone, no Finish button", async () => {
    renderWithProviders(<FilesPanel id={CLOSED_BATCH_ID} />);
    expect(await screen.findByText(oi.batch.finishedNote)).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-import-upload")).toBeNull();
    expect(screen.queryByRole("button", { name: oi.batch.finish })).toBeNull();
    expect(screen.getAllByText("Finished").length).toBeGreaterThan(0);
    await waitFor(() => expect(rows()).toHaveLength(2));
  });
});
