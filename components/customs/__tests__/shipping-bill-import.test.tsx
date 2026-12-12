import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { DOCUMENTS_MOCK_IDS, mockDocumentsApi, resetDocumentsMock, settleMockExtractions } from "@/lib/api/documents";
import "@/lib/api/documents/adapter";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import "@/lib/api/customs/adapter";
import type { DeclarationProposal } from "@/lib/api/customs/declaration-proposal";
import { mockPropose, registerDeclarationProposalMockOps } from "@/lib/api/customs/declaration-proposal-mock";
import { sid } from "@/lib/api/customs/directory";
import { customsMock, resetCustomsDb } from "@/lib/api/customs/mock";
import { ShippingBillImport } from "../shipping-bill-import";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/customs/jobs/x", useSearchParams: () => new URLSearchParams() }));
const perms = vi.hoisted(() => ({ value: ["trade:write", "documents:write"] as string[] }));
vi.mock("@/lib/permissions", async (orig) => ({ ...(await orig<typeof import("@/lib/permissions")>()), usePermission: (p: string) => perms.value.includes(p) }));

/** EXP-0431 has no declaration yet (EXP-0418 already has a completed one). */
const EXP_0431 = sid("sh", 2);
const EXP_0412 = sid("sh", 7);
const pdf = () => new File(["%PDF-1.4 synthetic"], "SB 4821937.pdf", { type: "application/pdf" });
const WAIT = { timeout: 8_000 };

beforeEach(() => {
  resetCustomsDb();
  resetDocumentsMock();
  resetMockGates();
  setApiMode("mock");
  setCurrentDemo(null);
  perms.value = ["trade:write", "documents:write"];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  registerDeclarationProposalMockOps();
  resetMockGates();
  setApiMode(null);
  setCurrentDemo(null);
});

async function open(shipmentId = EXP_0431) {
  render(
    <Providers>
      <ShippingBillImport shipmentId={shipmentId} />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Import filed shipping bill" }));
}

async function start(shipmentId = EXP_0431) {
  await open(shipmentId);
  const input = await waitFor(() => {
    const el = document.querySelector('input[type="file"]');
    if (!el) throw new Error("no drop zone yet");
    return el as HTMLInputElement;
  });
  fireEvent.change(input, { target: { files: [pdf()] } });
}

/** "Check and record" once it is enabled (an update waits for the recorded declaration to load). */
async function recordButton() {
  const button = await screen.findByRole("button", { name: "Check and record" }, WAIT);
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false), WAIT);
  return button;
}

const override = (fn: (documentId: string) => Promise<DeclarationProposal>) => defineMockOp("propose_customs_declaration", ({ body }) => fn(body!.document_id));
const fail = (status: number, code: string) => mockError(status, "x", { code }, "Problem");

describe("import the filed shipping bill (#253)", () => {
  it("ac1_uploads_export_decl_and_waits", async () => {
    const upload = vi.spyOn(mockDocumentsApi, "upload");
    await start(sid("sh", 6));
    expect(await screen.findByText("Reading the shipping bill…")).toBeTruthy();
    const docs = await callOp("list_documents", { query: {} });
    const doc = docs.items.find((d) => d.original_filename === "SB 4821937.pdf")!;
    expect(doc).toMatchObject({ document_type_code: "EXPORT_DECL", source: "received" });
    expect(doc.shipment_id).toBe(DOCUMENTS_MOCK_IDS.shipment("EXP-0409"));
    const link = screen.getByRole("link", { name: "Type the values instead" });
    expect(link.getAttribute("href")).toBe(`/documents/${doc.id}`);
    // the document opens in a new tab, so the flow stays where it is
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(upload.mock.calls[0]![0]).toMatchObject({ document_type_code: "EXPORT_DECL" });
    expect(upload.mock.calls[0]![1]?.idempotencyKey).toBeTruthy();
    // still reading: nothing proposed yet
    expect(screen.queryByText("Proposed values")).toBeNull();
  });

  it("ac2_shows_proposal_sources_not_read_issues", async () => {
    await start();
    await screen.findByText("Reading the shipping bill…");
    settleMockExtractions();
    expect(await screen.findByText("Proposed values", {}, WAIT)).toBeTruthy();
    expect(screen.getByText("4821937")).toBeTruthy();
    expect(screen.getByText("“SB No. 4821937”", { exact: false })).toBeTruthy();
    expect(screen.getAllByText("Read by AI").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Checked").length).toBeGreaterThan(0);
    expect(screen.getByText(/^Not read: /).textContent).toMatch(/LUT/i);
    expect(screen.getByText(/Check the RoDTEP amount/)).toBeTruthy();
    // item numbers are 1-based, as the backend names them
    expect(screen.getByText(/^Item 1: /, { selector: "span.font-medium" }).textContent).toMatch(/^Item 1: .*:$/);
    expect(screen.getByText("Item 1: Black pepper whole")).toBeTruthy();
    expect(screen.getByText("Checks for India")).toBeTruthy();
    expect(screen.getByText("Black pepper whole", { exact: false })).toBeTruthy();
  });

  it("ac2_error_codes", async () => {
    setMockWorkspaceAi(false);
    const sentences: Record<string, RegExp> = {
      document_not_export_declaration: /isn't the filed shipping bill/,
      document_without_shipment: /isn't linked to a shipment/,
      no_export_declaration_type: /no export declaration type/,
    };
    for (const [code, re] of Object.entries(sentences)) {
      override(async () => {
        throw fail(422, code);
      });
      await start();
      fireEvent.click(await screen.findByRole("button", { name: "Propose the declaration" }));
      expect((await screen.findByRole("alert")).textContent).toMatch(re);
      cleanup();
      resetDocumentsMock();
    }
    // a 409 while it is still being read keeps the waiting state
    override(async () => {
      throw fail(409, "document_reading");
    });
    await start();
    fireEvent.click(await screen.findByRole("button", { name: "Propose the declaration" }));
    expect(await screen.findByText("Reading the shipping bill…")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ac3_mismatches_and_igst_tag", async () => {
    setMockWorkspaceAi(false);
    await start();
    fireEvent.click(await screen.findByRole("button", { name: "Propose the declaration" }));
    expect(await screen.findByText("Item 1: Quantity — Shipping bill 950 KGS · Invoice 1000 KGS · Blocking")).toBeTruthy();
    expect(screen.getByText("Invoice number — Shipping bill SYN-2026-0471 · Invoice SYN-2026-0417 · Blocking")).toBeTruthy();
    // the label already names the item: it is shown as is, once
    expect(screen.getByText("Declaration item 2 (not on the invoice) — Shipping bill Cumin seeds · Invoice not stated · Check")).toBeTruthy();
    expect(screen.queryByText(/Item 1: Item 1/)).toBeNull();
    expect(screen.getByText(/Compared with the commercial invoice/)).toBeTruthy();
    expect(screen.getAllByText("Holds up the IGST refund")).toHaveLength(1);
    expect(screen.queryByText("Matches the invoice")).toBeNull();
    cleanup();
    resetDocumentsMock();
    override(async (id) => ({ ...(await mockPropose(id)), mismatches: [] }));
    await start();
    fireEvent.click(await screen.findByRole("button", { name: "Propose the declaration" }));
    expect(await screen.findByText("Matches the invoice")).toBeTruthy();
    expect(screen.queryByText("Holds up the IGST refund")).toBeNull();
  });

  it("ac4_create_prefills_editor_and_records", async () => {
    setMockWorkspaceAi(false);
    const create = vi.spyOn(customsMock, "create");
    await start();
    fireEvent.click(await screen.findByRole("button", { name: "Propose the declaration" }));
    fireEvent.click(await recordButton());
    const editor = await screen.findByRole("dialog", { name: /Record/ });
    expect(await within(editor).findByText("Values read from the shipping bill")).toBeTruthy();
    await waitFor(() => expect((within(editor).getAllByDisplayValue("4821937")[0] as HTMLInputElement).value).toBe("4821937"));
    expect(editor.textContent).toContain("Black pepper whole");
    fireEvent.click(within(editor).getByRole("button", { name: "Save declaration" }));
    expect(await screen.findByText("Incentive claims update from the recorded shipping bill", {}, WAIT)).toBeTruthy();
    expect(create).toHaveBeenCalledTimes(1);
    const [body, opts] = create.mock.calls[0]!;
    expect(body).toMatchObject({ shipment_id: EXP_0431, type_code: "SHIPPING_BILL", number: "4821937", currency: "USD", value: "12400.00" });
    expect(body.lines).toHaveLength(1);
    expect(opts?.idempotencyKey).toBeTruthy();
    expect(screen.getAllByText("Shipping bill 4821937 recorded").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "See incentive claims" }).getAttribute("href")).toBe("/payments/incentives");
  });

  it("ac5_update_if_match_and_412", async () => {
    setMockWorkspaceAi(false);
    const draft = (await customsMock.list({ shipment_id: EXP_0412 })).items.find((d) => d.status === "draft")!;
    // the proposal was made against an older version: saving gets a 412, the proposal runs again
    let calls = 0;
    override(async (id) => {
      calls += 1;
      const p = await mockPropose(id);
      return calls === 1 ? { ...p, existing_version: draft.version - 1 } : p;
    });
    const update = vi.spyOn(customsMock, "update");
    await start(EXP_0412);
    fireEvent.click(await screen.findByRole("button", { name: "Propose the declaration" }));
    fireEvent.click(await recordButton());
    const editor = await screen.findByRole("dialog", { name: /Shipping bill/ });
    expect(await within(editor).findByText("Changes from the shipping bill: 6 fields")).toBeTruthy();
    fireEvent.click(within(editor).getByRole("button", { name: /Save/ }));
    expect(await screen.findByText("The declaration changed; review the shipping bill again", {}, WAIT)).toBeTruthy();
    expect(update.mock.calls[0]![2]).toBe(draft.version - 1);
    expect(calls).toBe(2);
    // the second proposal carries the current version: it saves
    fireEvent.click(await recordButton());
    fireEvent.click(within(await screen.findByRole("dialog", { name: /Shipping bill/ })).getByRole("button", { name: /Save/ }));
    expect(await screen.findByText("Incentive claims update from the recorded shipping bill", {}, WAIT)).toBeTruthy();
    expect(update.mock.calls[1]![2]).toBe(draft.version);
    expect(update.mock.calls[1]![1]).toMatchObject({ number: "4821937" });
  });

  it("ac5_nothing_to_change", async () => {
    setMockWorkspaceAi(false);
    override(async (id) => ({ ...(await mockPropose(id)), update: {} }));
    await start(EXP_0412);
    fireEvent.click(await screen.findByRole("button", { name: "Propose the declaration" }));
    expect(await screen.findByText("The recorded shipping bill already matches this file")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check and record" })).toBeNull();
  });

  it("ac6_hidden_without_permission", async () => {
    // no trade:write, or no documents:write (the upload needs it): the Declarations tab is unchanged
    for (const held of [["trade:read"], ["trade:write"], ["documents:write"]]) {
      perms.value = held;
      const view = render(
        <Providers>
          <ShippingBillImport shipmentId={EXP_0431} />
        </Providers>,
      );
      await new Promise((r) => setTimeout(r, 150));
      expect(screen.queryByRole("button", { name: "Import filed shipping bill" })).toBeNull();
      view.unmount();
    }
  });

  it("ac6_ai_off_manual", async () => {
    setMockWorkspaceAi(false);
    await start();
    expect(await screen.findByText("Type the values on the document, then come back to propose")).toBeTruthy();
    expect(screen.queryByText("Reading the shipping bill…")).toBeNull();
    expect(screen.getByRole("link", { name: "Open the document" }).getAttribute("href")).toMatch(/^\/documents\/.+/);
    fireEvent.click(screen.getByRole("button", { name: "Propose the declaration" }));
    expect(await screen.findByText("Proposed values")).toBeTruthy();
    expect(screen.queryByText("Read by AI")).toBeNull();
  });

  it("comes back later: a shipping bill already uploaded starts the same proposal after a remount", async () => {
    setMockWorkspaceAi(false);
    await start();
    expect(await screen.findByText("Type the values on the document, then come back to propose")).toBeTruthy();
    cleanup(); // the person went off to type the values on the document and came back
    await open();
    fireEvent.click(await screen.findByRole("button", { name: /SB 4821937\.pdf/ }));
    expect(await screen.findByText("Proposed values")).toBeTruthy();
    expect(screen.getByText("4821937")).toBeTruthy();
    // no second copy was uploaded
    const docs = await callOp("list_documents", { query: {} });
    expect(docs.items.filter((d) => d.original_filename === "SB 4821937.pdf")).toHaveLength(1);
  });

  it("asking again while the file is still read stops on close and on unmount", async () => {
    setMockWorkspaceAi(false);
    let calls = 0;
    override(async () => {
      calls += 1;
      throw fail(409, "document_reading");
    });
    await start();
    fireEvent.click(await screen.findByRole("button", { name: "Propose the declaration" }));
    expect(await screen.findByText("Reading the shipping bill…")).toBeTruthy();
    expect(calls).toBe(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    await new Promise((r) => setTimeout(r, 2_000));
    expect(calls).toBe(1);
    cleanup();
    resetDocumentsMock();
    await start();
    fireEvent.click(await screen.findByRole("button", { name: "Propose the declaration" }));
    await screen.findByText("Reading the shipping bill…");
    expect(calls).toBe(2);
    cleanup();
    await new Promise((r) => setTimeout(r, 2_000));
    expect(calls).toBe(2);
  });
});
