import "@/components/ui/__tests__/helpers";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { mockError } from "@/lib/api/core/mock";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, mockDocumentsApi, resetDocumentsMock, type GeneratedDocument } from "@/lib/api/documents";
import { messageOf } from "@/lib/api/approvals/logic";
import { messagesApi } from "@/lib/api/messages";
import { MessagePreview } from "@/components/ai-ops/approvals/preview";
import { Composer } from "@/components/messages/composer";
import { DocumentEditorScreen } from "../document-editor";
import { DocumentsScreen } from "../documents-screen";
import { changedFieldLabel } from "@/lib/api/documents/logic";
import { DroppedChangesNote, OutOfDateBanner, useChangedFieldWords, useOutOfDateFlags } from "../out-of-date";

const nav = vi.hoisted(() => ({ search: "", push: vi.fn(), replace: vi.fn() }));
const perm = vi.hoisted(() => ({ deny: new Set<string>() }));
vi.mock("@/lib/permissions", async (orig) => {
  const actual = await orig<typeof import("@/lib/permissions")>();
  return { ...actual, usePermission: (p: Parameters<typeof actual.usePermission>[0]) => (perm.deny.has(p as string) ? false : actual.usePermission(p)) };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/documents",
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
  nav.search = "";
  nav.push.mockClear();
  nav.replace.mockClear();
  window.sessionStorage.clear();
  perm.deny.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  setCurrentDemo(null);
  setApiMode(null);
});

const docId = (key: string) => ids.document(key);
const genOf = (key: string) => ids.generatedOf(docId(key))!;
const renderEditor = (key: string) =>
  render(
    <Providers>
      <DocumentEditorScreen id={docId(key)} />
    </Providers>,
  );

/** The generated document the editor reads, with the flags the ticket's example uses. */
function stubGenerated(key: string, patch: Partial<GeneratedDocument>) {
  const real = mockDocumentsApi.generated.bind(mockDocumentsApi);
  vi.spyOn(mockDocumentsApi, "generated").mockImplementation(async (id, opts) => {
    const g = await real(id, opts);
    return g.id === genOf(key) ? { ...g, ...patch } : g;
  });
}

it("shows the actual document language without requesting a restricted template for operations", async () => {
  setCurrentDemo("demo_ops");
  const template = vi.spyOn(documentsApi, "template");
  stubGenerated("0415-ci", { template_id: "workspace-template", locale: "en" });
  renderEditor("0415-ci");
  expect(await screen.findByText(/Prints in English/)).toBeVisible();
  expect(template).not.toHaveBeenCalled();
  expect(screen.queryByText(/EximFlow standard template/)).toBeNull();
});

describe("DOC-04 banner (#229)", () => {
  it("ac2_banner: names the changed fields in words, when it was checked, and collapses past six", async () => {
    stubGenerated("0415-ci", {
      out_of_date: true,
      changed_fields: ["master.consignee_lines.0", "master.lines.1.quantity", "master.lines"],
      staleness_checked_at: new Date(Date.now() - 2 * 60_000).toISOString(),
    });
    renderEditor("0415-ci");
    const banner = await screen.findByTestId("out-of-date-banner");
    expect(within(banner).getByText("The data behind this document changed after it was issued.")).toBeTruthy();
    expect(within(banner).getByText("Consignee")).toBeTruthy();
    expect(within(banner).getByText("Line 2 · quantity")).toBeTruthy();
    expect(within(banner).getByText("Lines")).toBeTruthy();
    expect(within(banner).getByText("Checked 2 min ago")).toBeTruthy();
    expect(within(banner).queryByText(/more$/)).toBeNull();
    expect(within(banner).getByRole("button", { name: "Reissue" })).toBeTruthy();
  });

  it("ac2_banner: more than six paths show six and '+N more', which expands on click", () => {
    const paths = Array.from({ length: 9 }, (_, i) => `master.lines.${i}.quantity`);
    render(
      <Providers>
        <OutOfDateBanner generated={{ changed_fields: paths, staleness_checked_at: null }} onReissue={() => {}} />
      </Providers>,
    );
    expect(screen.getAllByText(/^Line \d · quantity$/)).toHaveLength(6);
    expect(screen.queryByText(/^Checked/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "+3 more" }));
    expect(screen.getAllByText(/^Line \d · quantity$/)).toHaveLength(9);
    expect(screen.getByRole("button", { name: "Show fewer" })).toBeTruthy();
  });

  it("an empty path list still shows the banner, without the list; never claims 'up to date'", async () => {
    stubGenerated("0415-ci", { out_of_date: true, changed_fields: [], staleness_checked_at: null });
    renderEditor("0415-ci");
    const banner = await screen.findByTestId("out-of-date-banner");
    expect(within(banner).queryByText("Changed:")).toBeNull();
    expect(banner.textContent).not.toMatch(/up to date/i);
  });

  it("a version that is not issued and current shows no banner and no Reissue", async () => {
    stubGenerated("0421-ci-v1", { out_of_date: true, changed_fields: ["master.lines"] });
    renderEditor("0421-ci-v1");
    await screen.findByText(/Commercial invoice INV\/0421\/26/);
    await waitFor(() => expect(screen.queryByTestId("out-of-date-banner")).toBeNull());
    expect(screen.queryByRole("button", { name: "Reissue" })).toBeNull();
  });
});

describe("reissue (#229)", () => {
  it("ac3_reissue_flow: confirms with If-Match, an Idempotency-Key and the date; opens the new draft; lists what was dropped", async () => {
    const spy = vi.spyOn(mockDocumentsApi, "reissue");
    // 0421-ci is issued and current with one manual change (the buyer's PO number), not flagged: Reissue is in the menu
    renderEditor("0421-ci");
    await screen.findByText(/Commercial invoice INV\/0421\/26/);
    expect(screen.queryByTestId("out-of-date-banner")).toBeNull();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reissue" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Drafts a new version from today's data. Your manual changes to this version are not carried over.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    const g = await documentsApi.generated(genOf("0421-ci"));
    expect(spy).toHaveBeenCalledTimes(1);
    const [id, body, opts] = spy.mock.calls[0];
    expect(id).toBe(genOf("0421-ci"));
    expect(body).toEqual({ doc_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(opts).toEqual({ ifMatch: `W/"${g.version}"`, idempotencyKey: expect.any(String) });
    expect(opts.idempotencyKey).toMatch(/[0-9a-f-]{8,}/);
    expect(await screen.findByText("New version drafted")).toBeTruthy();
    const target = nav.push.mock.calls[0][0] as string;
    expect(target).toMatch(/^\/documents\/[^/]+\/edit$/);
    const newDocId = target.split("/")[2];
    expect(newDocId).not.toBe(docId("0421-ci"));

    // the new draft: a note in words, dismissible
    render(
      <Providers>
        <DroppedChangesNote key={newDocId} documentId={newDocId} />
      </Providers>,
    );
    const note = await screen.findByTestId("dropped-changes-note");
    expect(note.textContent).toContain("Not carried over: Buyer's PO number.");
    expect(note.textContent).toContain("Re-apply any that still matter.");
    fireEvent.click(within(note).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("dropped-changes-note")).toBeNull();
  });

  it("ac3_reissue_flow: from the banner, the chosen date goes in the request and the draft opens", async () => {
    const spy = vi.spyOn(mockDocumentsApi, "reissue");
    renderEditor("0415-ci");
    const banner = await screen.findByTestId("out-of-date-banner");
    fireEvent.click(within(banner).getByRole("button", { name: "Reissue" }));
    const dialog = await screen.findByRole("dialog");
    const date = within(dialog).getByLabelText("Document date") as HTMLInputElement;
    fireEvent.change(date, { target: { value: "2026-12-10" } });
    fireEvent.blur(date);
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    expect(spy.mock.calls[0][1]).toEqual({ doc_date: "2026-12-10" });
    // as the backend: the old version's row stays issued, its Document stops being current
    expect((await mockDocumentsApi.generated(spy.mock.calls[0][0])).status).toBe("issued");
    expect((await mockDocumentsApi.get(docId("0415-ci"))).is_current).toBe(false);
  });

  it.each([
    [409, "document_not_issued", "Only an issued document can be reissued. Finalise this draft instead."],
    [409, "document_superseded", "A newer version of this document exists. Open the latest one."],
    [422, "reissue_not_supported", "This type of document can't be reissued."],
    [409, "forwarder_required", "Choose a forwarder on the shipment first, then reissue."],
    [409, "reissue_unchanged", "Nothing has changed since this document was issued, so there is nothing to reissue."],
  ])("ac4_reissue_errors: %s %s says the plain sentence and goes nowhere", async (status, code, sentence) => {
    vi.spyOn(mockDocumentsApi, "reissue").mockRejectedValue(mockError(status, "server words", { code }));
    renderEditor("0415-ci");
    const banner = await screen.findByTestId("out-of-date-banner");
    fireEvent.click(within(banner).getByRole("button", { name: "Reissue" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain(sentence);
    expect(nav.push).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("ac4_reissue_errors: a stale If-Match says the document changed and offers Reload", async () => {
    vi.spyOn(mockDocumentsApi, "reissue").mockRejectedValue(mockError(412, "stale", { current_version: 5 }));
    const generatedCalls = vi.spyOn(mockDocumentsApi, "generated");
    renderEditor("0415-ci");
    const banner = await screen.findByTestId("out-of-date-banner");
    fireEvent.click(within(banner).getByRole("button", { name: "Reissue" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("This document changed since you opened it.");
    expect(nav.push).not.toHaveBeenCalled();
    const before = generatedCalls.mock.calls.length;
    fireEvent.click(within(dialog).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(generatedCalls.mock.calls.length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("DOC-01 badge and filter (#229)", () => {
  const renderList = () =>
    render(
      <Providers>
        <DocumentsScreen />
      </Providers>,
    );
  /** The table row holding both the type and the number (a received certificate shares INV/0415/26). */
  const rowOf = async (type: string, number: string) => {
    await screen.findAllByText(number);
    return (await waitFor(() => {
      const row = screen.getAllByRole("row").find((r) => r.textContent?.includes(type) && r.textContent.includes(number));
      expect(row).toBeTruthy();
      return row;
    })) as HTMLElement;
  };

  it("ac1_badge_and_filter: asks for out_of_date=true once, badges only the flagged rows, and the chip narrows to them", async () => {
    const spy = vi.spyOn(mockDocumentsApi, "generatedList");
    renderList();
    const flagged = await rowOf("Commercial invoice", "INV/0415/26");
    await waitFor(() => expect(within(flagged).getByText("Out of date")).toBeTruthy());
    const calls = spy.mock.calls.filter(([f]) => f.out_of_date === true);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0][0]).toMatchObject({ out_of_date: true });
    // an issued document nobody changed has no badge, and nothing says it is up to date
    const fresh = await rowOf("Shipping instruction", "SI/0409/26");
    expect(within(fresh).queryByText("Out of date")).toBeNull();
    expect(document.body.textContent).not.toMatch(/up to date/i);
    // the chip writes ?stale=1
    fireEvent.click(screen.getByRole("button", { name: "Out of date", pressed: false }));
    expect(nav.replace).toHaveBeenCalledWith(expect.stringContaining("stale=1"), expect.anything());
  });

  it("ac1_badge_and_filter: ?stale=1 shows only flagged rows", async () => {
    nav.search = "stale=1";
    renderList();
    await screen.findAllByText("INV/0415/26");
    expect(screen.getAllByText("PL/0409/26").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryAllByText("SI/0409/26")).toHaveLength(0));
    expect(screen.getByRole("button", { name: "Out of date", pressed: true })).toBeTruthy();
  });

  it("ac1_badge_and_filter: with none flagged the filter says so and offers all documents", async () => {
    nav.search = "stale=1";
    vi.spyOn(mockDocumentsApi, "generatedList").mockResolvedValue({ items: [], next_cursor: null });
    renderList();
    expect(await screen.findByText("No out-of-date documents")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all documents" }));
    expect(nav.replace).toHaveBeenCalledWith(expect.not.stringContaining("stale"), expect.anything());
  });
});

describe("states and permissions (#229)", () => {
  it("ac6_states_and_permissions: a slow flag query never blocks the list", async () => {
    vi.spyOn(mockDocumentsApi, "generatedList").mockImplementation(() => new Promise(() => {}));
    render(
      <Providers>
        <DocumentsScreen />
      </Providers>,
    );
    expect((await screen.findAllByText("INV/0415/26")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Out of date", { selector: "span" })).toBeNull();
  });

  it("ac6_states_and_permissions: a failing flag query hides badges silently (logged once), and the banner area stays empty", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(mockDocumentsApi, "generatedList").mockRejectedValue(mockError(500, "boom"));
    const { unmount } = render(
      <Providers>
        <DocumentsScreen />
      </Providers>,
    );
    expect((await screen.findAllByText("INV/0415/26")).length).toBeGreaterThan(0);
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Out of date", { selector: "span" })).toBeNull();
    unmount();
    // DOC-04: the document's own read fails -> nothing in the banner area
    vi.spyOn(mockDocumentsApi, "generated").mockRejectedValue(mockError(500, "boom"));
    renderEditor("0415-ci");
    await screen.findByText(/Commercial invoice INV\/0415\/26/);
    expect(screen.queryByTestId("out-of-date-banner")).toBeNull();
  });

  it("ac6_states_and_permissions: without documents:write the badge and banner show but not Reissue", async () => {
    setCurrentDemo("demo_viewer");
    stubGenerated("0415-ci", { out_of_date: true, changed_fields: ["master.lines"] });
    renderEditor("0415-ci");
    const banner = await screen.findByTestId("out-of-date-banner");
    expect(within(banner).getByText("Lines")).toBeTruthy();
    expect(within(banner).queryByRole("button", { name: "Reissue" })).toBeNull();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "More actions" }));
    expect((await screen.findAllByRole("menuitem")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("menuitem", { name: "Reissue" })).toBeNull();
  });

  it("ac6_states_and_permissions: without trade:read the flags are not requested", async () => {
    const spy = vi.spyOn(mockDocumentsApi, "generatedList");
    function Probe() {
      const { flags, loading } = useOutOfDateFlags(null, false);
      return <span data-testid="probe">{flags.size}:{String(loading)}</span>;
    }
    render(
      <Providers>
        <Probe />
      </Providers>,
    );
    expect((await screen.findByTestId("probe")).textContent).toBe("0:false");
    await act(async () => {});
    expect(spy).not.toHaveBeenCalled();
  });

  it("ac6_states_and_permissions: the list's own no-access error still shows the existing no-access state", async () => {
    vi.spyOn(mockDocumentsApi, "list").mockRejectedValue(mockError(403, undefined, { code: "forbidden" }, "Forbidden"));
    render(
      <Providers>
        <DocumentsScreen />
      </Providers>,
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Out of date", { selector: "span" })).toBeNull();
  });
});

describe("sends (#229)", () => {
  it("ac5_sends_show_out_of_date: the approval preview marks attachments named in out_of_date_document_ids", () => {
    const payload = { body: "Please find attached.", attachments: ["doc-a", "doc-b"], attachment_names: ["Invoice.pdf", "Packing list.pdf"], out_of_date_document_ids: ["doc-a"] };
    const approval = { payload, scan_findings: [] } as never;
    render(
      <Providers>
        <MessagePreview approval={approval} message={messageOf(payload)!} editing={false} draft={null} onDraft={() => {}} channelLabel={null} />
      </Providers>,
    );
    const a = screen.getByText("Invoice.pdf").closest("li") as HTMLElement;
    const b = screen.getByText("Packing list.pdf").closest("li") as HTMLElement;
    expect(within(a).getByText("Out of date")).toBeTruthy();
    expect(within(b).queryByText("Out of date")).toBeNull();
  });

  it("ac5_sends_show_out_of_date: the composer warns about a flagged attachment and Send stays enabled", async () => {
    const hex = (ns: string) => [...ns.slice(0, 4).padEnd(4, "-")].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").slice(0, 8);
    const SHIP = `${hex("shp")}-0000-4000-8000-${(418).toString(16).padStart(12, "0")}`; // the messages mock's EXP-0418
    const options = await messagesApi.attachments({ type: "shipment", id: SHIP });
    expect(options.length).toBeGreaterThan(0);
    const flagged = options[0];
    vi.spyOn(mockDocumentsApi, "generatedList").mockResolvedValue({ items: [{ id: "g", document_id: flagged.id, out_of_date: true } as GeneratedDocument], next_cursor: null });
    render(
      <Providers>
        <Composer mode={{ kind: "record", subject: { type: "shipment", id: SHIP } }} onClose={() => {}} />
      </Providers>,
    );
    const send = (await screen.findByRole("button", { name: /^Send/ })) as HTMLButtonElement;
    const enabledBefore = !send.disabled;
    expect(screen.queryByTestId("composer-out-of-date")).toBeNull();
    fireEvent.click(await screen.findByRole("checkbox", { name: new RegExp(flagged.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }));
    const warn = await screen.findByTestId("composer-out-of-date");
    expect(warn.textContent).toContain(`${flagged.name} is out of date. Reissue it first, or send as is.`);
    expect(!(screen.getByRole("button", { name: /^Send/ }) as HTMLButtonElement).disabled).toBe(enabledBefore);
  });
});

describe("review fixes (#229)", () => {
  const renderList = () =>
    render(
      <Providers>
        <DocumentsScreen />
      </Providers>,
    );

  it("the generate dialog's refusals keep the generate copy (the reissue sentences are the reissue dialog's own)", async () => {
    const { GenerateDialog } = await import("../generate-dialog");
    vi.spyOn(mockDocumentsApi, "preview").mockRejectedValue(mockError(409, "Pick a forwarder on the shipment first.", { code: "forwarder_required" }));
    render(
      <Providers>
        <GenerateDialog open onClose={() => {}} initial={{ type: "CI", recordId: ids.shipment("EXP-0409") }} />
      </Providers>,
    );
    // #249 gave the generate dialog its own catalogue sentence for forwarder_required.
    expect(await screen.findByText(/neither a forwarder nor a booked carrier/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/then reissue/i);
  });

  it("reissue_unchanged (the document hasn't changed) answers its own sentence from the mock", async () => {
    const g = await mockDocumentsApi.generated(genOf("0409-si"));
    await expect(mockDocumentsApi.reissue(g.id, {}, { ifMatch: `W/"${g.version}"` })).rejects.toMatchObject({ status: 409, code: "reissue_unchanged" });
    // labels and realisation requests are never reissued
    const { REISSUE_NOT_SUPPORTED } = await import("@/lib/api/documents/logic");
    expect([...REISSUE_NOT_SUPPORTED].sort()).toEqual(["LABELS", "REALISATION_REQUEST"]);
  });

  it("with show-older on, the old version after a reissue shows no badge (only current documents are badged)", async () => {
    const g = await mockDocumentsApi.generated(genOf("0415-ci"));
    await mockDocumentsApi.reissue(g.id, {}, { ifMatch: `W/"${g.version}"` });
    // the backend leaves the old row flagged: the list must not badge a version that is no longer current
    expect((await mockDocumentsApi.generatedList({ out_of_date: true }, {})).items.some((x) => x.document_id === docId("0415-ci"))).toBe(true);
    nav.search = "older=1";
    renderList();
    await waitFor(() => expect(screen.getAllByRole("row").some((r) => r.textContent?.includes("Commercial invoice") && r.textContent.includes("INV/0415/26"))).toBe(true));
    await waitFor(() => expect(screen.getAllByTestId("out-of-date-badge").length).toBeGreaterThan(0)); // other flagged documents still show
    const ci = screen.getAllByRole("row").filter((r) => r.textContent?.includes("Commercial invoice") && r.textContent.includes("INV/0415/26"));
    expect(ci.length).toBeGreaterThan(1);
    for (const row of ci) expect(within(row).queryByTestId("out-of-date-badge")).toBeNull();
  });

  it("ac6_states_and_permissions: without trade:read DOC-01 never asks for flags, hides the chip and ignores ?stale=1", async () => {
    perm.deny.add("trade:read");
    nav.search = "stale=1";
    const spy = vi.spyOn(mockDocumentsApi, "generatedList");
    renderList();
    expect((await screen.findAllByText("PL/0409/26")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Out of date" })).toBeNull();
    expect(screen.queryByText("No out-of-date documents")).toBeNull();
    expect(spy.mock.calls.some(([f]) => f.out_of_date === true)).toBe(false);
  });

  it("ac6_states_and_permissions: with ?stale=1 and a failed flag query the list says it couldn't check, and Retry asks again", async () => {
    nav.search = "stale=1";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const spy = vi.spyOn(mockDocumentsApi, "generatedList").mockRejectedValue(mockError(500, "boom"));
    renderList();
    expect(await screen.findByText("Couldn't check which documents are out of date")).toBeTruthy();
    expect(screen.queryByText("No out-of-date documents")).toBeNull();
    const before = spy.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(before));
  });

  it("the dropped-changes note deletes its stored paths once read and keeps showing them", async () => {
    window.sessionStorage.setItem("eximflow:reissue-dropped:doc-x", JSON.stringify(["master.lines.0.marks"]));
    render(
      <Providers>
        <DroppedChangesNote key="doc-x" documentId="doc-x" />
      </Providers>,
    );
    expect((await screen.findByTestId("dropped-changes-note")).textContent).toContain("Line 1 · marks");
    await waitFor(() => expect(window.sessionStorage.getItem("eximflow:reissue-dropped:doc-x")).toBeNull());
    expect(screen.getByTestId("dropped-changes-note")).toBeTruthy();
  });

  it("no snake_case reaches the screen for real backend paths", () => {
    const sample = ["master.seller.name", "master.buyer.address.line1", "master.buyer.address.postal_code", "master.consignee_lines.1", "master.lines.3.hs_code", "master.lines.0.net_weight", "master.currency", "master.pol", "master.place_of_receipt", "master.totals.amount", "master.bank.name", "master.signatory.name", "master.lc.number", "master.packing.packages", "master.invoice_number", "master.invoice_date", "master.pi_number", "master.pi_date", "master.shipment_ref", "master.latest_ship_date", "doc_date", "master.booking.etd", "master.booking.eta", "master.booking.voyage_no", "master.booking.carrier", "master.booking.forwarder", "master.booking.vessel_name", "master.containers.0.number", "master.containers.0.seals", "master.containers.1.size_type", "master.buyer.tax_ids", "master.buyer.address.city", "master.buyer.address.region"];
    function Probe() {
      const words = useChangedFieldWords();
      return <ul>{sample.map((p) => <li key={p}>{changedFieldLabel(p, words)}</li>)}</ul>;
    }
    render(
      <Providers>
        <Probe />
      </Providers>,
    );
    const labels = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(labels).toHaveLength(sample.length);
    for (const l of labels) expect(l, l).not.toMatch(/[a-z]_[a-z]|\b(line1|line2|lc|pol|pod|etd|eta)\b/);
    expect(labels[1]).toBe("Buyer · address · address line 1");
  });
});
