import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { downloadDraftPdf, downloadGeneratedPdf, useSalesDocumentHtml } from "@/lib/api/sales/documents";
import { QuotationPreviewScreen } from "../quotation-preview";

const state = vi.hoisted(() => ({
  data: { sent_at: "2026-12-14T09:00:00Z", status: "sent", revision: 2, ref: "QT-26-001", lines: [], document: null as { generated_document_id: string } | null },
  isFetching: false,
}));
vi.mock("@/lib/api/quotations", () => ({ useQuotation: () => state }));
vi.mock("@/lib/api/quotations/logic", () => ({ quotationActions: () => null }));
vi.mock("@/lib/api/me", () => ({ useMe: () => ({}) }));
vi.mock("../use-quote-address", () => ({ useQuoteAddress: () => ({ country: "DE" }) }));
vi.mock("../send-dialog", () => ({ SendQuotationDialog: () => null }));
vi.mock("../../shared", () => ({ useSalesT: () => (key: string) => key, useToday: () => "2026-12-14", useSalesAccess: () => ({}) }));
vi.mock("@/lib/api/core", async (load) => ({ ...(await load<typeof import("@/lib/api/core")>()), getApiMode: () => "http" }));
vi.mock("@/lib/api/sales/documents", () => ({
  useSalesDocumentHtml: vi.fn(() => ({ data: "<p>Quotation</p>" })),
  downloadDraftPdf: vi.fn(),
  downloadGeneratedPdf: vi.fn(),
}));
vi.mock("@/components/shell/focus-shell", () => ({ FocusBar: () => null }));
vi.mock("@/components/patterns", () => ({ ErrorPanel: () => <p>Unavailable</p> }));
vi.mock("@/lib/i18n/errors", () => ({ useErrorText: () => String }));
vi.mock("@/components/ui", async (load) => ({ ...(await load<typeof import("@/components/ui")>()), useToast: () => vi.fn() }));

it("previews status-only revisions by their own ID and keeps an issued copy authoritative", async () => {
  const view = render(<QuotationPreviewScreen id="second" />);
  const request = { type: "QUOTATION", quotation_id: "second" };
  expect(useSalesDocumentHtml).toHaveBeenLastCalledWith(request, "en");
  fireEvent.click(screen.getByRole("button", { name: "preview.download" }));
  expect(downloadDraftPdf).toHaveBeenCalledWith(request, "QT-26-001 r2.pdf", "en");

  await waitFor(() => expect(screen.getByRole("button", { name: "preview.download" })).toBeEnabled());
  state.data.status = "superseded";
  state.data.revision = 1;
  state.isFetching = true;
  view.rerender(<QuotationPreviewScreen id="first" />);
  expect(useSalesDocumentHtml).toHaveBeenLastCalledWith(null, "en");
  state.isFetching = false;
  view.rerender(<QuotationPreviewScreen id="first" />);
  expect(useSalesDocumentHtml).toHaveBeenLastCalledWith({ type: "QUOTATION", quotation_id: "first" }, "en");

  state.data.document = { generated_document_id: "stored" };
  view.rerender(<QuotationPreviewScreen id="first" />);
  expect(useSalesDocumentHtml).toHaveBeenLastCalledWith({ generatedDocumentId: "stored" }, "en");
  fireEvent.click(screen.getByRole("button", { name: "preview.download" }));
  await waitFor(() => expect(downloadGeneratedPdf).toHaveBeenCalledWith("stored", "QT-26-001.pdf"));
  expect(downloadDraftPdf).toHaveBeenCalledOnce();
});
