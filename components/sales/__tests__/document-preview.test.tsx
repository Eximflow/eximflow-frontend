import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SalesDocumentPreview } from "../document-preview";
import { downloadDraftPdf, downloadGeneratedPdf, useSalesDocumentHtml } from "@/lib/api/sales/documents";

vi.mock("@/lib/api/core", async (load) => ({ ...(await load<typeof import("@/lib/api/core")>()), getApiMode: () => "http" }));
vi.mock("@/lib/api/sales/documents", () => ({
  useSalesDocumentHtml: vi.fn(() => ({ isLoading: true })),
  downloadDraftPdf: vi.fn(),
  downloadGeneratedPdf: vi.fn(),
}));
vi.mock("@/components/shell/focus-shell", () => ({ FocusBar: () => null }));
vi.mock("../shared", () => ({ useSalesT: () => (key: string) => key }));
vi.mock("@/lib/i18n/errors", () => ({ useErrorText: () => String }));
vi.mock("@/components/ui", async (load) => ({ ...(await load<typeof import("@/components/ui")>()), useToast: () => vi.fn() }));

it("never renders a draft while resolving a stored quotation, even across revisions", async () => {
  const preview = (loading: boolean, id: string | null) => (
    <SalesDocumentPreview screen="QUO-04" title="Quote" backHref="/" paper={null} loading={loading}
      generatedDocumentId={id} request={{ type: "QUOTATION", quotation_id: "q" }} downloadName="quote.pdf" />
  );
  const button = () => screen.getByRole("button", { name: "preview.download" });
  const view = render(preview(true, null));
  for (const id of ["v1", "v1", "v2"]) {
    view.rerender(preview(true, null));
    expect(button()).toBeDisabled();
    fireEvent.click(button());
    expect(useSalesDocumentHtml).toHaveBeenLastCalledWith(null, "en");
    view.rerender(preview(false, id));
    expect(useSalesDocumentHtml).toHaveBeenLastCalledWith({ generatedDocumentId: id }, "en");
    fireEvent.click(button());
    await waitFor(() => expect(button()).toBeEnabled());
  }
  expect(vi.mocked(downloadGeneratedPdf).mock.calls.map(([id]) => id)).toEqual(["v1", "v1", "v2"]);
  expect(downloadDraftPdf).not.toHaveBeenCalled();
  view.rerender(preview(false, null));
  fireEvent.click(button());
  await waitFor(() => expect(downloadDraftPdf).toHaveBeenCalledOnce());
});
