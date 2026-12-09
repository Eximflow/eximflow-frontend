import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockError } from "@/lib/api/core/mock";
import { documentsApi } from "@/lib/api/documents";
import { originCertificatesApi, resetOriginCertificatesMock, type OriginCertificate } from "@/lib/api/origin-certificates";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { OriginCertificateDrawer } from "../origin-certificate-drawer";
import { OriginCertificatesSection } from "../origin-certificates-section";

const SID = shipmentId(1);

function cert(over: Partial<OriginCertificate> = {}): OriginCertificate {
  return {
    id: "c1",
    shipment_id: SID,
    kind: "non_preferential",
    form_code: "COO-NP",
    form_name: "Certificate of Origin (chamber of commerce)",
    agreement_code: null,
    issuing_body_party_id: null,
    issuing_body_name: null,
    exporting_country: "IN",
    importing_country: "DE",
    status: "draft",
    applied_on: null,
    application_ref: null,
    certificate_no: null,
    issued_on: null,
    issued_document_id: null,
    reason: null,
    worksheet_ref: null,
    lines: [{ shipment_line_id: "l1", line_no: 1, description: "Acetate", hs_code: "2915", origin_country: "IN", origin_criterion: null }],
    version: 1,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    archived_at: null,
    ...over,
  };
}

const drawer = (certificate: OriginCertificate | null, canWrite = true) => (
  <Providers>
    <OriginCertificateDrawer open onClose={() => {}} shipmentId={SID} certificate={certificate} canWrite={canWrite} />
  </Providers>
);

beforeEach(() => {
  resetOriginCertificatesMock();
  setCurrentDemo("demo_ops");
});
afterEach(() => vi.restoreAllMocks());

describe("DOC-14 certificate of origin drawer", () => {
  it("ac2_form_source: lists the pack's forms (with To verify), and falls back to a free form name when there are none", async () => {
    const { unmount } = render(drawer(null));
    const picker = await screen.findByRole("combobox", { name: /^Form$/ });
    fireEvent.click(picker);
    expect(await screen.findByText("Certificate of Origin (chamber of commerce)")).toBeTruthy();
    expect(screen.getAllByText("To verify").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Form name")).toBeNull();
    unmount();

    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([]);
    render(drawer(null));
    expect(await screen.findByLabelText("Form name")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /^Form$/ })).toBeNull();
  });

  it("ac3_preferential_fields_and_lock: agreement and criterion only for preferential; issued is read-only with number and file", async () => {
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([]);
    const { unmount } = render(drawer(cert({ kind: "non_preferential" })));
    await screen.findByLabelText("Form name");
    expect(screen.queryByLabelText("Agreement")).toBeNull();
    expect(screen.queryByLabelText("Criterion")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Preferential" }));
    expect(await screen.findByLabelText("Agreement")).toBeTruthy();
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    expect((await screen.findAllByLabelText("Criterion")).length).toBe(1);
    unmount();

    render(drawer(cert({ status: "issued", certificate_no: "COC-2026-1182", issued_on: "2026-12-12", issued_document_id: "doc-9" })));
    const summary = await screen.findByTestId("origin-summary");
    expect(within(summary).getByText("COC-2026-1182")).toBeTruthy();
    expect(within(summary).getByRole("link", { name: "Open the certificate file" }).getAttribute("href")).toBe("/documents/doc-9");
    expect(screen.queryByRole("button", { name: "Save certificate" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel certificate" })).toBeNull();
    expect(screen.queryByLabelText("Form name")).toBeNull();
  });

  it("ac4_errors: only the valid next steps show, and a refusal reads as a message", async () => {
    render(drawer(cert({ status: "applied" })));
    expect(await screen.findByRole("button", { name: "Record issued" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel certificate" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark applied" })).toBeNull();

    const spy = vi.spyOn(originCertificatesApi, "transition").mockRejectedValue(mockError(409, "x", { code: "certificate_transition_invalid" }));
    fireEvent.click(screen.getByRole("button", { name: "Record issued" }));
    fireEvent.change(await screen.findByLabelText(/Certificate number/), { target: { value: "COC-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/not available from the certificate's current status/));
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), expect.objectContaining({ to: "issued", certificate_no: "COC-1" }));
  });

  it("ac4_errors: a rejected certificate can only be cancelled", async () => {
    render(drawer(cert({ status: "rejected", reason: "Wrong HS" })));
    expect(await screen.findByRole("button", { name: "Cancel certificate" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Record issued" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark applied" })).toBeNull();
  });

  it("ac4_errors: the new refusal codes read as their own messages", async () => {
    render(drawer(cert({ status: "applied" })));
    vi.spyOn(originCertificatesApi, "transition").mockRejectedValue(mockError(409, "x", { code: "issued_before_applied" }));
    fireEvent.click(await screen.findByRole("button", { name: "Record issued" }));
    fireEvent.change(await screen.findByLabelText(/Certificate number/), { target: { value: "N-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The issue date can't be before the application date.");
  });

  it("ac4_errors: recording an issued certificate uploads the file and sends its document id", async () => {
    const upload = vi.spyOn(documentsApi, "upload").mockResolvedValue({ id: "doc-77", supersedes_id: null, shipment_id: SID } as never);
    const transition = vi.spyOn(originCertificatesApi, "transition").mockResolvedValue(cert({ status: "issued" }));
    const { container } = render(drawer(cert({ status: "applied" })));
    fireEvent.click(await screen.findByRole("button", { name: "Record issued" }));
    fireEvent.change(await screen.findByLabelText(/Certificate number/), { target: { value: "COC-9" } });
    const input = await waitFor(() => {
      const el = document.querySelector<HTMLInputElement>('input[type="file"]');
      if (!el) throw new Error("no file input");
      return el;
    });
    fireEvent.change(input, { target: { files: [new File(["%PDF"], "coo.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText("coo.pdf")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(transition).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledWith(expect.objectContaining({ document_type_code: "COO_CERT", shipment_id: SID }), expect.anything());
    expect(transition).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), expect.objectContaining({ to: "issued", certificate_no: "COC-9", issued_document_id: "doc-77" }));
    expect(container).toBeTruthy();
  });

  it("saves unsaved edits on a draft before taking a step", async () => {
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([]);
    const order: string[] = [];
    vi.spyOn(originCertificatesApi, "update").mockImplementation(async (c) => (order.push("update"), cert({ version: c.version + 1 })));
    vi.spyOn(originCertificatesApi, "transition").mockImplementation(async () => (order.push("transition"), cert({ status: "cancelled" })));
    render(drawer(cert({ status: "draft" })));
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    fireEvent.change(await screen.findByLabelText("Form name"), { target: { value: "Renamed form" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel certificate" }));
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Not needed" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(order).toEqual(["update", "transition"]));
  });

  it("locks the kind once a pack form is chosen", async () => {
    render(drawer(null));
    fireEvent.click(await screen.findByRole("combobox", { name: /^Form$/ }));
    fireEvent.click(await screen.findByText("EUR.1 movement certificate"));
    expect((await screen.findByTestId("origin-kind-locked")).textContent).toBe("Preferential");
    expect(screen.queryByRole("tab", { name: "Non-preferential" })).toBeNull();
  });

  it("ac4_errors: a draft offers Mark applied and Cancel, and a reason is needed to cancel", async () => {
    render(drawer(cert({ status: "draft" })));
    expect(await screen.findByRole("button", { name: "Mark applied" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Record issued" })).toBeNull();
    const spy = vi.spyOn(originCertificatesApi, "transition");
    fireEvent.click(screen.getByRole("button", { name: "Cancel certificate" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText("Say why.")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("DOC-14 section states", () => {
  const section = (canWrite = true) => (
    <Providers>
      <OriginCertificatesSection shipmentId={SID} canWrite={canWrite} />
    </Providers>
  );

  it("ac5_states: loading shows placeholders only", () => {
    vi.spyOn(originCertificatesApi, "list").mockReturnValue(new Promise(() => {}));
    const { container } = render(section());
    expect(container.querySelector('[aria-hidden="true"]')).toBeTruthy();
    expect(screen.queryByText("No certificates of origin yet.")).toBeNull();
    expect(screen.queryByTestId("origin-row")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ac1_list: lists the demo certificates with kind, form, status and number, with an issuing body on the issued one", async () => {
    render(section());
    const rows = await screen.findAllByTestId("origin-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Non-preferential")).toBeTruthy();
    expect(within(rows[0]).getByText("Issued")).toBeTruthy();
    expect(within(rows[0]).getByText("No. COC-2026-1182")).toBeTruthy();
    expect(within(rows[1]).getByText("Applied")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Add certificate of origin" })).toBeTruthy();
    fireEvent.click(within(rows[0]).getByRole("button", { name: "View" }));
    expect(await screen.findByText("Gujarat Chamber of Commerce and Industry")).toBeTruthy();
  });

  it("ac5_states: empty, and no add button without documents:write", async () => {
    vi.spyOn(originCertificatesApi, "list").mockResolvedValue([]);
    render(section(false));
    expect(await screen.findByText("No certificates of origin yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add certificate of origin" })).toBeNull();
  });

  it("ac5_states: a refusal for the person's role says what is missing", async () => {
    vi.spyOn(originCertificatesApi, "list").mockRejectedValue(mockError(403, undefined, { permission: "shipments:read" }, "Forbidden"));
    render(section());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/shipments:read|permission|access/i);
    expect(alert.textContent).not.toMatch(/something went wrong/i);
  });

  it("ac5_states: a server error offers a retry", async () => {
    vi.spyOn(originCertificatesApi, "list").mockRejectedValue(mockError(500, undefined, undefined, "Server error"));
    render(section());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/wrong|try again|server/i);
    expect(within(alert).getByRole("button", { name: /retry|try again/i })).toBeTruthy();
  });
});
