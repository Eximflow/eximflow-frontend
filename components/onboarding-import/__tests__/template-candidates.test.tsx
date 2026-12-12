import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/messages/en/onboarding.json";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { problem, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { mockAiFeatures, resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { CLOSED_BATCH_ID, OPEN_BATCH_ID } from "@/lib/api/onboarding-import/fixtures";
import { registerOnboardingImportMockOps, registerTemplateMockOps, type TemplateCandidate } from "@/lib/api/onboarding-import";

const h = vi.hoisted(() => ({ perms: [] as string[], dialog: vi.fn() }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/settings/data/onboarding-import",
}));
vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermissions: () => ({ permissions: h.perms, role: "owner", ready: true }) };
});
// FE #238's dialog has its own tests; here only what this screen hands to it is checked.
vi.mock("@/components/documents/from-sample-dialog", () => ({
  FromSampleDialog: (props: { type: string; file?: File | null; onClose: () => void }) => {
    h.dialog(props);
    return (
      <div role="dialog" data-testid="from-sample-dialog" data-type={props.type} data-filename={props.file?.name} data-mime={props.file?.type}>
        <button onClick={props.onClose}>Close dialog</button>
      </div>
    );
  },
}));

const { TemplateCandidates } = await import("../template-candidates");
const t = en.onboardingImport.templates;

vi.setConfig({ testTimeout: 30_000 });

const ID = CLOSED_BATCH_ID;
const candidate = (doc_type: string, files: number, filename: string, n = 1): TemplateCandidate => ({ doc_type, files, sample_file_id: `0193d500-0000-4000-8000-00000000000${n}`, filename, page_count: 1 });
const TWO = [candidate("commercial_invoice", 38, "INV-2025-118.pdf", 1), candidate("packing_list", 35, "PL-2025-118.pdf", 2)];
const serve = (items: TemplateCandidate[]) => defineMockOp("list_template_candidates", () => ({ items }));
const batch = (reading = false, ai = true) => ({ id: ID, reading, ai: { enabled: ai } });

beforeEach(() => {
  resetSetupMocks();
  resetMockGates();
  h.perms = ["master:write", "settings:manage", "tenant:read"];
  h.dialog.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  registerOnboardingImportMockOps();
  registerTemplateMockOps();
  defineMockOp("list_ai_features", () => mockAiFeatures());
});

describe("IMX-05 suggested templates", () => {
  it("ac1_candidates_and_states: type name, file count and sample filename with Open file; skeleton; error with retry; empty is hidden; reading says suggestions come later", async () => {
    let calls = 0;
    let fail = true;
    defineMockOp("list_template_candidates", () => {
      calls++;
      if (fail) throw problem(500, "Boom");
      return { items: TWO };
    });
    renderWithProviders(<TemplateCandidates batch={batch()} />);
    expect(await screen.findByTestId("template-candidates-loading")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: t.title })).toBeInTheDocument();
    // error: one line with a retry
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(t.error)).toBeInTheDocument();
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: t.retry }));
    const rows = await screen.findAllByTestId("template-candidate");
    expect(calls).toBe(2);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("Commercial invoice", { exact: true })).toBeInTheDocument();
    expect(within(rows[0]!).getByText("38 files look like this", { exact: true })).toBeInTheDocument();
    expect(within(rows[0]!).getByText("INV-2025-118.pdf", { exact: true })).toBeInTheDocument();
    expect(within(rows[0]!).getByRole("button", { name: "Open file INV-2025-118.pdf" })).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Packing list", { exact: true })).toBeInTheDocument();
    expect(within(rows[1]!).getByText("35 files look like this", { exact: true })).toBeInTheDocument();
    expect(document.querySelector("[data-ai-mark]")).toBeTruthy();
  });

  it("ac1_candidates_and_states: nothing to suggest after reading hides the section; while reading it says when suggestions appear and asks nothing", async () => {
    serve([]);
    const done = renderWithProviders(<TemplateCandidates batch={batch()} />);
    await waitFor(() => expect(done.container.querySelector("[data-testid=template-candidates-loading]")).toBeNull());
    await waitFor(() => expect(done.container.querySelector("[data-testid=template-candidates]")).toBeNull());
    cleanup();
    let calls = 0;
    defineMockOp("list_template_candidates", () => {
      calls++;
      return { items: TWO };
    });
    renderWithProviders(<TemplateCandidates batch={batch(true)} />);
    expect(screen.getByText(t.reading)).toBeInTheDocument();
    expect(screen.queryByTestId("template-candidate")).toBeNull();
    await act(async () => {});
    expect(calls).toBe(0);
    cleanup();
    // AI reading off for the batch: there is never anything to suggest, so not even the reading line shows.
    const off = renderWithProviders(<TemplateCandidates batch={batch(true, false)} />);
    await act(async () => {});
    expect(off.container.querySelector("[data-testid=template-candidates]")).toBeNull();
    expect(calls).toBe(0);
  });

  it("ac1_candidates_and_states: the list is fetched again when reading finishes", async () => {
    let calls = 0;
    defineMockOp("list_template_candidates", () => {
      calls++;
      return { items: TWO };
    });
    const view = renderWithProviders(<TemplateCandidates batch={batch(true)} />);
    await act(async () => {});
    expect(calls).toBe(0);
    view.rerender(<TemplateCandidates batch={batch(false)} />);
    await screen.findAllByTestId("template-candidate");
    expect(calls).toBe(1);
    view.rerender(<TemplateCandidates batch={batch(true)} />);
    view.rerender(<TemplateCandidates batch={batch(false)} />);
    await waitFor(() => expect(calls).toBe(2));
  });

  it("ac1_candidates_and_states: a candidate whose type has no compose type is not shown", async () => {
    serve([candidate("bill_of_lading", 5, "BL.pdf", 3), TWO[0]!]);
    renderWithProviders(<TemplateCandidates batch={batch()} />);
    expect(await screen.findAllByTestId("template-candidate")).toHaveLength(1);
    expect(screen.queryByText("BL.pdf")).toBeNull();
  });

  it("ac2_opens_from_sample_with_file: the content is fetched as a blob and the dialog opens with the mapped type and a File named after the candidate", async () => {
    // In mock mode the content comes from the mock batch: the sample is one of its files.
    const files = (await callOp("list_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID } })).items;
    serve([{ ...TWO[1]!, sample_file_id: files[1]!.id, filename: "PL-2025-118.pdf" }]);
    renderWithProviders(<TemplateCandidates batch={{ id: OPEN_BATCH_ID, reading: false, ai: { enabled: true } }} />);
    const button = await screen.findByRole("button", { name: `Make a template from this: Packing list, PL-2025-118.pdf` });
    fireEvent.click(button);
    const dialog = await screen.findByTestId("from-sample-dialog");
    expect(dialog).toHaveAttribute("data-type", "PL");
    expect(dialog).toHaveAttribute("data-filename", "PL-2025-118.pdf");
    expect(dialog).toHaveAttribute("data-mime", "application/pdf");
    const props = h.dialog.mock.calls.at(-1)![0] as { file: File };
    expect(props.file).toBeInstanceOf(File);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByTestId("from-sample-dialog")).toBeNull();
  });

  it("ac2_opens_from_sample_with_file: a file that was not kept shows the upload-a-sample sentence and opens nothing", async () => {
    const files = (await callOp("list_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID } })).items;
    const notes = files.find((f) => f.filename === "notes.docx")!;
    serve([{ ...TWO[0]!, sample_file_id: notes.id, filename: "notes.pdf" }]);
    renderWithProviders(<TemplateCandidates batch={{ id: OPEN_BATCH_ID, reading: false, ai: { enabled: true } }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Make a template from this: Commercial invoice, notes.pdf" }));
    expect(await screen.findByText("This file wasn't kept. Upload a sample on the template page instead.")).toBeInTheDocument();
    expect(screen.queryByTestId("from-sample-dialog")).toBeNull();
  });

  it("ac3_gates: without settings:manage the button is replaced by the ask-an-admin sentence; with form_drafts off it shows the gate's manual line", async () => {
    serve(TWO);
    h.perms = ["master:write", "tenant:read"];
    renderWithProviders(<TemplateCandidates batch={batch()} />);
    const rows = await screen.findAllByTestId("template-candidate");
    expect(within(rows[0]!).getByText(t.askAdmin)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Make a template from this/ })).toBeNull();
    cleanup();

    h.perms = ["master:write", "settings:manage", "tenant:read"];
    setMockWorkspaceAi(false);
    renderWithProviders(<TemplateCandidates batch={batch()} />);
    const off = await screen.findAllByTestId("template-candidate");
    await waitFor(() => expect(within(off[0]!).getByTestId("template-candidate-manual")).toHaveTextContent("Fill in the form yourself."));
    expect(screen.queryByRole("button", { name: /^Make a template from this/ })).toBeNull();
    cleanup();

    // Only the form_drafts switch is off (the workspace's AI is on): the gate keys on that feature.
    resetMockGates();
    const real = await callOp("list_ai_features");
    defineMockOp("list_ai_features", () => ({ ...real, features: real.features.map((f) => (f.key === "form_drafts" ? { ...f, enabled: false } : f)) }));
    renderWithProviders(<TemplateCandidates batch={batch()} />);
    const one = await screen.findAllByTestId("template-candidate");
    await waitFor(() => expect(within(one[0]!).getByTestId("template-candidate-manual")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /^Make a template from this/ })).toBeNull();
    cleanup();
    defineMockOp("list_ai_features", () => mockAiFeatures());

    resetMockGates();
    renderWithProviders(<TemplateCandidates batch={batch()} />);
    expect(await screen.findAllByRole("button", { name: /^Make a template from this/ })).toHaveLength(2);
  });

  it("ac3_gates: without master:write the section is not rendered and no call is made", async () => {
    let calls = 0;
    defineMockOp("list_template_candidates", () => {
      calls++;
      return { items: TWO };
    });
    h.perms = ["tenant:read"];
    const { container } = renderWithProviders(<TemplateCandidates batch={batch()} />);
    await act(async () => {});
    expect(container.querySelector("[data-testid=template-candidates]")).toBeNull();
    expect(calls).toBe(0);
  });
});
