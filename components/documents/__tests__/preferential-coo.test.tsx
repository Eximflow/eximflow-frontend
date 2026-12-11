import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockError } from "@/lib/api/core/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { ENTITY_IN } from "@/lib/api/entities/fixtures";
import { entitiesTable } from "@/lib/api/entities/mock";
import { originCertificatesApi, resetOriginCertificatesMock, type OriginCertificate, type OriginFormSpec } from "@/lib/api/origin-certificates";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { OriginCertificateDrawer } from "../origin-certificate-drawer";
import { OriginCertificatesSection } from "../origin-certificates-section";

// The generate dialog is its own screen; here we only check what it is opened with.
vi.mock("../generate-dialog", () => ({
  GenerateDialog: ({ initial }: { initial: { type?: string; kind?: string; recordId?: string } }) => <div data-testid="generate-dialog" data-type={initial.type} data-kind={initial.kind} data-record={initial.recordId} />,
}));

const SID = shipmentId(1);
const form = (code: string, name: string, over: Partial<OriginFormSpec> = {}): OriginFormSpec => ({ code, name, kind: "preferential", agreement_code: code, issuing_body_kind: "export_inspection_council", verified: false, criteria: [], self_certified: false, ...over });
const NONPREF = form("IN-NONPREF", "Certificate of origin (non-preferential)", { kind: "non_preferential", agreement_code: null, verified: true });
const KR = form("IN-KR-CEPA", "Certificate of origin, India-Korea CEPA", { criteria: ["WO", "CTH", "RVC35"] });
const APTA = form("APTA", "Certificate of origin, APTA");
const REX = form("REX-EU", "Statement on origin (EU GSP)", { agreement_code: "EU-GSP", criteria: ["P", "W"], self_certified: true });

function cert(over: Partial<OriginCertificate> = {}): OriginCertificate {
  return {
    id: "c1",
    shipment_id: SID,
    kind: "preferential",
    form_code: "IN-KR-CEPA",
    form_name: KR.name,
    agreement_code: "IN-KR-CEPA",
    issuing_body_party_id: null,
    issuing_body_name: null,
    exporting_country: "IN",
    importing_country: "KR",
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
const section = (canWrite = true) => (
  <Providers>
    <OriginCertificatesSection shipmentId={SID} canWrite={canWrite} />
  </Providers>
);
const optionNames = () => screen.getAllByRole("option").map((o) => o.textContent ?? "");

beforeEach(() => {
  resetOriginCertificatesMock();
  resetSetupMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.restoreAllMocks();
  setCurrentDemo(null);
});

describe("preferential certificate of origin (#227)", () => {
  it("ac1_picker_order_and_default: the pack's order stands, the first preferential form is preselected, statements are grouped apart", async () => {
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([NONPREF, KR, APTA]);
    const first = render(drawer(null));
    const picker = await screen.findByRole("combobox", { name: /^Form$/ });
    await waitFor(() => expect(picker.textContent).toContain(KR.name));
    expect((await screen.findByTestId("origin-kind-locked")).textContent).toBe("Preferential");
    expect((screen.getByLabelText("Agreement") as HTMLInputElement).value).toBe("IN-KR-CEPA");
    fireEvent.click(picker);
    await screen.findAllByRole("option");
    expect(optionNames().map((n) => n.replace(/To verify/, "").trim())).toEqual([NONPREF.name, KR.name, APTA.name]);
    first.unmount();

    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([NONPREF, REX, KR]);
    render(drawer(null));
    const again = await screen.findByRole("combobox", { name: /^Form$/ });
    await waitFor(() => expect(again.textContent).toContain(KR.name));
    fireEvent.click(again);
    await screen.findAllByRole("option");
    expect(screen.getByText("Statement on origin (REX)")).toBeTruthy();
    expect(optionNames().map((n) => n.replace(/To verify/, "").trim())).toEqual([NONPREF.name, KR.name, REX.name]);
  });

  it("ac2_criteria_picker_and_unknown_error: a Select of the form's codes, free text when it lists none, and the refused line says what is allowed", async () => {
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([NONPREF, KR, APTA]);
    const create = vi.spyOn(originCertificatesApi, "create").mockRejectedValue(mockError(422, "x", { code: "origin_criterion_unknown", line_no: 1, criterion: "ZZ", allowed: ["WO", "CTH", "RVC35"] }));
    render(drawer(null));
    await waitFor(() => expect(screen.getByRole("combobox", { name: /^Form$/ }).textContent).toContain(KR.name));
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    const criterion = await screen.findByRole("combobox", { name: /^Criterion/ });
    expect(criterion.textContent).toContain("Leave for the origin worksheet");
    fireEvent.click(criterion);
    await screen.findAllByRole("option");
    expect(optionNames()).toEqual(["Leave for the origin worksheet", "WO", "CTH", "RVC35"]);
    fireEvent.click(screen.getByRole("option", { name: "WO" }));
    fireEvent.click(screen.getByRole("button", { name: "Create certificate" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(await screen.findByText("Use one of: WO, CTH, RVC35")).toBeTruthy();

    // a form that lists no criteria keeps the free text input
    fireEvent.click(screen.getByRole("combobox", { name: /^Form$/ }));
    fireEvent.click(await screen.findByRole("option", { name: new RegExp(APTA.name) }));
    expect(await screen.findByRole("textbox", { name: "Criterion" })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /^Criterion/ })).toBeNull();
  });

  it("ac3_statement_on_origin: every line needs a criterion first, rex_number_required links to the REX registration, the saved row drafts the invoice", async () => {
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([KR, REX]);
    const create = vi.spyOn(originCertificatesApi, "create").mockRejectedValue(mockError(422, "x", { code: "rex_number_required", form_code: "REX-EU" }));
    const { unmount } = render(drawer(null));
    const picker = await screen.findByRole("combobox", { name: /^Form$/ });
    await waitFor(() => expect(picker.textContent).toContain(KR.name));
    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole("option", { name: new RegExp(REX.name.replace(/[()]/g, "\\$&")) }));
    expect(await screen.findByTestId("origin-prints-on-invoice")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /Issuing body/ })).toBeNull();
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    // no "leave for the worksheet" option on a statement, and nothing is sent before every line has its criterion
    const criterion = await screen.findByRole("combobox", { name: /^Criterion/ });
    fireEvent.click(screen.getByRole("button", { name: "Create certificate" }));
    expect(await screen.findByText("Choose the origin criterion for this line.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(criterion);
    await screen.findAllByRole("option");
    expect(optionNames()).toEqual(["P", "W"]);
    fireEvent.click(screen.getByRole("option", { name: "P" }));
    fireEvent.click(screen.getByRole("button", { name: "Create certificate" }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(SID, expect.objectContaining({ form_code: "REX-EU", issuing_body_party_id: null, lines: [expect.objectContaining({ origin_criterion: "P" })] }), expect.anything()));
    const link = await screen.findByRole("link", { name: "Add the REX number" });
    // the shipment's own entity isn't exposed yet: with several legal entities the person picks it on the next screen
    await waitFor(() => expect(link.getAttribute("href")).toBe("/settings/registrations?new=REX"));
    unmount();

    vi.spyOn(originCertificatesApi, "list").mockResolvedValue([cert({ form_code: "REX-EU", form_name: REX.name, agreement_code: "EU-GSP" })]);
    render(section());
    const row = await screen.findByTestId("origin-row");
    await waitFor(() => expect(within(row).getByText("Prints on the commercial invoice")).toBeTruthy());
    expect(within(row).queryByRole("button", { name: "Draft certificate" })).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Draft commercial invoice" }));
    const dialog = await screen.findByTestId("generate-dialog");
    expect(dialog.dataset).toMatchObject({ type: "CI", kind: "shipment", record: SID });
  });

  it("ac4_draft_and_worksheet_links: a preferential certificate drafts the certificate, and each line with a product links to its origin worksheet", async () => {
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([NONPREF, KR]);
    vi.spyOn(originCertificatesApi, "list").mockResolvedValue([cert(), cert({ id: "c2", kind: "non_preferential", form_code: "IN-NONPREF", form_name: NONPREF.name, agreement_code: null })]);
    render(section());
    const rows = await screen.findAllByTestId("origin-row");
    expect(within(rows[1]).queryByRole("button", { name: "Draft certificate" })).toBeNull();
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Draft certificate" }));
    const dialog = await screen.findByTestId("generate-dialog");
    expect(dialog.dataset).toMatchObject({ type: "COO", kind: "shipment", record: SID });
    // nothing is made until the person confirms in the dialog (the dialog is the only thing opened)
    expect(within(rows[0]).queryByText(/issued by EximFlow/i)).toBeNull();
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Edit" }));
    const links = await screen.findAllByRole("link", { name: "Origin worksheet" });
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) expect(l.getAttribute("href")).toMatch(/^\/products\/[^/?]+\?tab=origin$/);
  });

  it("ac7_states_and_permissions: forms loading and error, a read-only role, the REX link needs settings:manage, and a changed certificate says so", async () => {
    // loading
    vi.spyOn(originCertificatesApi, "forms").mockReturnValue(new Promise(() => {}));
    const loading = render(drawer(null));
    expect(await screen.findByTestId("origin-forms-loading")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /^Form$/ })).toBeNull();
    loading.unmount();

    // error with a retry
    const forms = vi.spyOn(originCertificatesApi, "forms").mockRejectedValue(mockError(500, undefined, undefined, "Server error"));
    const failed = render(drawer(null));
    const alert = await screen.findByRole("alert");
    forms.mockResolvedValue([NONPREF, KR]);
    fireEvent.click(within(alert).getByRole("button", { name: /retry|try again/i }));
    expect(await screen.findByRole("combobox", { name: /^Form$/ })).toBeTruthy();
    failed.unmount();

    // no forms: a free form name (#129)
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([]);
    const free = render(drawer(null));
    expect(await screen.findByLabelText("Form name")).toBeTruthy();
    free.unmount();

    // read-only: no Draft buttons
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([NONPREF, KR, REX]);
    vi.spyOn(originCertificatesApi, "list").mockResolvedValue([cert()]);
    const readOnly = render(section(false));
    expect(await screen.findByTestId("origin-row")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Draft certificate" })).toBeNull();
    readOnly.unmount();

    // a role without settings:manage gets the message but no link to add the REX number
    setCurrentDemo("demo_ops");
    const ops = render(drawer(cert({ form_code: "REX-EU", form_name: REX.name, agreement_code: "EU-GSP", lines: [] })));
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    const criterion = await screen.findByRole("combobox", { name: /^Criterion/ });
    fireEvent.click(criterion);
    fireEvent.click(await screen.findByRole("option", { name: "P" }));
    vi.spyOn(originCertificatesApi, "update").mockRejectedValue(mockError(422, "x", { code: "rex_number_required", form_code: "REX-EU" }));
    fireEvent.click(screen.getByRole("button", { name: "Save certificate" }));
    expect(await screen.findByText("Add the company's REX number before making a statement on origin.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Add the REX number" })).toBeNull();
    ops.unmount();

    // 412: someone else saved first
    setCurrentDemo("demo_owner");
    vi.spyOn(originCertificatesApi, "update").mockRejectedValue(mockError(412, "x", { current_version: 3 }, "Precondition failed"));
    render(drawer(cert()));
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Save certificate" }));
    expect(await screen.findByText(/Someone else changed this certificate/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload certificate" })).toBeTruthy();
  });
  it("fix round: the REX link prefills the entity only when there is exactly one", async () => {
    entitiesTable.replaceAll(entitiesTable.all().filter((e) => e.id === ENTITY_IN));
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([REX]);
    vi.spyOn(originCertificatesApi, "update").mockRejectedValue(mockError(422, "x", { code: "rex_number_required", form_code: "REX-EU" }));
    render(drawer(cert({ form_code: "REX-EU", form_name: REX.name, agreement_code: "EU-GSP", lines: [] })));
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    fireEvent.click(await screen.findByRole("combobox", { name: /^Criterion/ }));
    fireEvent.click(await screen.findByRole("option", { name: "P" }));
    fireEvent.click(screen.getByRole("button", { name: "Save certificate" }));
    const link = await screen.findByRole("link", { name: "Add the REX number" });
    await waitFor(() => expect(link.getAttribute("href")).toBe(`/settings/registrations?new=REX&entity=${ENTITY_IN}`));
  });

  it("fix round: switching form flips the kind and clears the agreement; a W criterion carries its HS heading; a line error goes when the line changes", async () => {
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([NONPREF, KR, REX]);
    const create = vi.spyOn(originCertificatesApi, "create").mockRejectedValue(mockError(422, "x", { code: "origin_criterion_unknown", line_no: 1, criterion: "ZZ", allowed: ["WO"] }));
    render(drawer(null));
    const picker = await screen.findByRole("combobox", { name: /^Form$/ });
    await waitFor(() => expect(picker.textContent).toContain(KR.name));
    expect((screen.getByLabelText("Agreement") as HTMLInputElement).value).toBe("IN-KR-CEPA");
    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole("option", { name: new RegExp(NONPREF.name.replace(/[()]/g, "\\$&")) }));
    expect((await screen.findByTestId("origin-kind-locked")).textContent).toBe("Non-preferential");
    expect(screen.queryByLabelText("Agreement")).toBeNull();
    fireEvent.click(screen.getByRole("combobox", { name: /^Form$/ }));
    fireEvent.click(await screen.findByRole("option", { name: new RegExp(KR.name) }));
    expect((await screen.findByTestId("origin-kind-locked")).textContent).toBe("Preferential");
    expect((screen.getByLabelText("Agreement") as HTMLInputElement).value).toBe("IN-KR-CEPA");

    // a refusal sits on its line and goes when the line changes
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Create certificate" }));
    expect(await screen.findByText("Use one of: WO")).toBeTruthy();
    fireEvent.click(screen.getByRole("combobox", { name: /^Criterion/ }));
    fireEvent.click(await screen.findByRole("option", { name: "CTH" }));
    expect(screen.queryByText("Use one of: WO")).toBeNull();
    // a refusal naming no line on screen shows once, above the actions
    create.mockRejectedValue(mockError(422, "x", { code: "origin_criterion_unknown", line_no: 99, criterion: "ZZ", allowed: ["WO"] }));
    fireEvent.click(screen.getByRole("button", { name: "Create certificate" }));
    expect((await screen.findByText("That criterion is not on this form. Pick one from the list.")).tagName).toBe("SPAN");

    // GSP W: the HS heading is sent with it
    fireEvent.click(screen.getByRole("combobox", { name: /^Form$/ }));
    fireEvent.click(await screen.findByRole("option", { name: new RegExp(REX.name.replace(/[()]/g, "\\$&")) }));
    fireEvent.click(await screen.findByRole("combobox", { name: /^Criterion/ }));
    fireEvent.click(await screen.findByRole("option", { name: "W" }));
    fireEvent.change(await screen.findByLabelText(/HS heading/), { target: { value: "6109" } });
    create.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Create certificate" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][1].lines[0]).toMatchObject({ origin_criterion: "W 6109" });
  });

  it("fix round: a saved statement drafts the invoice from its drawer, and no Draft button shows while the forms load", async () => {
    vi.spyOn(originCertificatesApi, "forms").mockResolvedValue([KR, REX]);
    const first = render(drawer(cert({ form_code: "REX-EU", form_name: REX.name, agreement_code: "EU-GSP" })));
    fireEvent.click(await screen.findByRole("button", { name: "Draft commercial invoice" }));
    expect((await screen.findByTestId("generate-dialog")).dataset).toMatchObject({ type: "CI", record: SID });
    first.unmount();

    vi.spyOn(originCertificatesApi, "forms").mockReturnValue(new Promise(() => {}));
    vi.spyOn(originCertificatesApi, "list").mockResolvedValue([cert({ form_code: "REX-EU", form_name: REX.name })]);
    render(section());
    expect(await screen.findByTestId("origin-row")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Draft / })).toBeNull();
  });
});
