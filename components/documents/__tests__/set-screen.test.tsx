import "@/components/ui/__tests__/helpers";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ApiError, etagFor, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, resetDocumentsMock, type DocumentSet } from "@/lib/api/documents";
import { mockRecordsApi } from "@/lib/api/documents/records";
import { DocumentSetScreen } from "../set-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/document-sets/x",
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
  vi.restoreAllMocks();
});

const fail = (status: number, details: Record<string, unknown>) => new ApiError({ title: "Request failed", status, details, detail: "server words" });

/** A buyer set on EXP-0421 (every document final), optionally merged. */
async function makeSet(merge: boolean): Promise<DocumentSet> {
  const set = await documentsApi.createDocumentSet({
    name: "Originals to Savanna",
    shipment_id: ids.shipment("EXP-0421"),
    purpose: "buyer",
    recipient_party_id: ids.party("savanna"),
    items: [{ document_id: ids.document("0421-ci"), originals: 3, copies: 1 }, { document_id: ids.document("0421-bl"), originals: 3 }, { document_id: ids.document("0421-sb"), copies: 2 }],
  });
  return merge ? documentsApi.mergeDocumentSet(set.id, { ifMatch: etagFor(set.version) }) : set;
}

async function open(set: DocumentSet) {
  render(
    <Providers>
      <DocumentSetScreen id={set.id} />
    </Providers>,
  );
  await screen.findByRole("list", { name: "Order in the merged PDF" }, { timeout: 5000 });
  await screen.findAllByText(/Commercial invoice/, {}, { timeout: 5000 });
}

const sendButton = () => screen.getByRole("button", { name: /^Send set to/ });

describe("document set screen on the real contract", () => {
  it("distinguishes source sheets from the merged PDF with its cover", async () => {
    await open(await makeSet(true));
    expect(await screen.findByText(/Source documents — /)).toBeVisible();
    expect(await screen.findByText(/Merged PDF including cover — /)).toBeVisible();
  });

  it("an edit made while the post-merge refetch is still in flight keeps the stale warning (flaky e2e #416)", async () => {
    const set = await makeSet(false);
    await open(set);
    const real = documentsApi.documentSet.bind(documentsApi);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    vi.spyOn(documentsApi, "documentSet").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    fireEvent.click(screen.getByRole("button", { name: "Merge into one PDF" }));
    await waitFor(() => expect((sendButton() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getAllByRole("button", { name: /^Remove / })[0]);
    expect(await screen.findByText("Changed since the last merge - merge again")).toBeTruthy();
    await act(async () => release());
    // The merge toast is shown after mutateAsync (and so the post-merge refetch) has settled.
    await screen.findByText("Merged Originals to Savanna into one PDF");
    expect(screen.getByText("Changed since the last merge - merge again")).toBeTruthy();
    expect((sendButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("distinguishes source sheets from the merged PDF with its cover", async () => {
    await open(await makeSet(true));
    expect(await screen.findByText(/Source documents — /)).toBeVisible();
    expect(await screen.findByText(/Merged PDF including cover — /)).toBeVisible();
  });

  it("an edit made while the merge request itself is in flight is flagged as changed after the merge", async () => {
    const set = await makeSet(false);
    await open(set);
    const real = documentsApi.mergeDocumentSet.bind(documentsApi);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    vi.spyOn(documentsApi, "mergeDocumentSet").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    fireEvent.click(screen.getByRole("button", { name: "Merge into one PDF" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Merge into one PDF" }).getAttribute("aria-busy")).toBe("true"));
    fireEvent.click(screen.getAllByRole("button", { name: /^Remove / })[0]);
    expect(await screen.findByText("Changed since the last merge - merge again")).toBeTruthy();
    await act(async () => release());
    await screen.findByText("Merged Originals to Savanna into one PDF");
    expect(screen.getByText("Changed since the last merge - merge again")).toBeTruthy();
    expect((sendButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("distinguishes source sheets from the merged PDF with its cover", async () => {
    await open(await makeSet(true));
    expect(await screen.findByText(/Source documents — /)).toBeVisible();
    expect(await screen.findByText(/Merged PDF including cover — /)).toBeVisible();
  });

  it("an edit made while the post-save refetch is still in flight stays unsaved", async () => {
    const set = await makeSet(false);
    await open(set);
    fireEvent.click(screen.getAllByRole("button", { name: /^Remove / })[0]);
    const real = documentsApi.documentSet.bind(documentsApi);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    vi.spyOn(documentsApi, "documentSet").mockImplementation(async (...a) => {
      await gate;
      return real(...a);
    });
    const saveBtn = () => screen.getAllByRole("button", { name: "Save set" })[0] as HTMLButtonElement;
    fireEvent.click(saveBtn());
    await waitFor(() => expect(saveBtn().getAttribute("aria-busy")).toBe("true"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Renamed while saving" } });
    await act(async () => release());
    await waitFor(() => expect(saveBtn().getAttribute("aria-busy")).toBeNull());
    await act(async () => {});
    expect(saveBtn().disabled).toBe(false);
  });

  it("ac2_stale_merge: changing items after a merge asks to merge again and keeps Send disabled", async () => {
    const set = await makeSet(true);
    await open(set);
    expect((sendButton() as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText("Changed since the last merge - merge again")).toBeNull();

    fireEvent.click(screen.getAllByRole("button", { name: /^Remove / })[0]);
    expect(await screen.findByText("Changed since the last merge - merge again")).toBeTruthy();
    expect((sendButton() as HTMLButtonElement).disabled).toBe(true);

    // Saving puts the set back to draft; it stays marked until it is merged again.
    fireEvent.click(screen.getAllByRole("button", { name: "Save set" })[0]);
    await screen.findByText(/^Saved/);
    expect(screen.getByText("Changed since the last merge - merge again")).toBeTruthy();
    expect((sendButton() as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Merge into one PDF" }));
    await waitFor(() => expect(screen.queryByText("Changed since the last merge - merge again")).toBeNull());
    await waitFor(() => expect((sendButton() as HTMLButtonElement).disabled).toBe(false));
  });

  it("ac3_error_codes: each code renders its own message; set_has_drafts lists the draft documents", async () => {
    const set = await makeSet(false);
    await open(set);
    const ci = ids.document("0421-ci");
    const pl = ids.document("0421-pl");
    const merges: [Record<string, unknown>, RegExp][] = [
      [{ code: "set_has_drafts", document_ids: [ci, pl] }, /^Bank presentations need final documents\. Finalise: Commercial invoice .*, Packing list .*\.$/],
      [{ code: "set_item_outdated", document_ids: [ci] }, /A newer version exists for: Commercial invoice/],
      [{ code: "set_item_not_pdf", document_ids: [pl] }, /aren't PDFs, so they can't be merged: Packing list/],
      [{ code: "set_not_merged" }, /Merge the set into one PDF before sending it\./],
      [{ code: "set_archived" }, /This set is archived\./],
      [{ code: "set_document_cost_bearing" }, /show supplier costs can't go in a set/],
      [{ code: "pdf_unavailable" }, /PDF service isn't available/],
      [{ code: "set_merge_failed" }, /couldn't be put together/],
    ];
    for (const [details, text] of merges) {
      vi.spyOn(documentsApi, "mergeDocumentSet").mockRejectedValueOnce(fail(409, details));
      fireEvent.click(await screen.findByRole("button", { name: "Merge into one PDF" }));
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(text));
    }
    // Saving: a document of another shipment, and a document twice.
    const saves: [Record<string, unknown>, RegExp][] = [
      [{ code: "set_document_foreign", document_ids: [ci] }, /belongs to a different shipment/],
      [{ code: "set_item_duplicate" }, /in the set twice/],
    ];
    fireEvent.click(screen.getAllByRole("button", { name: /^Remove / })[0]);
    for (const [details, text] of saves) {
      vi.spyOn(documentsApi, "updateDocumentSet").mockRejectedValueOnce(fail(422, details));
      fireEvent.click(screen.getAllByRole("button", { name: "Save set" })[0]);
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(text));
    }
  });

  it("ac4_send_state: shows what the backend answered and the recipient, never a bare sent claim", async () => {
    const set = await makeSet(true);
    await open(set);
    fireEvent.click(sendButton());
    const dialog = await screen.findByRole("dialog", { name: /^Send Originals to Savanna/ });
    await waitFor(() => expect(within(dialog).getAllByRole("checkbox").length).toBeGreaterThan(0));
    // The button names the outcome.
    const go = within(dialog).getByRole("button", { name: /^Send set to / });
    expect(go.textContent).toMatch(/Savanna/);
    const spy = vi.spyOn(documentsApi, "sendDocumentSet");
    fireEvent.click(go);
    const result = await screen.findByRole("dialog", { name: "Send result" });
    expect(spy).toHaveBeenCalledWith(set.id, expect.objectContaining({ channel: "email" }), expect.anything());
    expect(within(result).getByText(/^Queued for .*Savanna.*It leaves when the outbox sends it\./)).toBeTruthy();
    expect(within(result).getByText(/Status: Queued/)).toBeTruthy();
    expect(within(result).getByRole("button", { name: /Undo/ })).toBeTruthy();
    expect(within(result).queryByText(/^Sent to /)).toBeNull();
    expect(within(result).getByRole("link", { name: "Open Approvals" })).toBeTruthy();
  });

  it("ac4_send_state: says sent only when the backend's status is sent", async () => {
    const set = await makeSet(true);
    await open(set);
    const real = await documentsApi.sendDocumentSet(set.id, { recipient_party_id: ids.party("savanna"), recipient_contact_ids: ["c1"] });
    vi.spyOn(documentsApi, "sendDocumentSet").mockResolvedValueOnce({ ...real, status: "sent", status_label: "Sent" });
    fireEvent.click(sendButton());
    const dialog = await screen.findByRole("dialog", { name: /^Send Originals to Savanna/ });
    await waitFor(() => expect(within(dialog).getAllByRole("checkbox").length).toBeGreaterThan(0));
    fireEvent.click(within(dialog).getByRole("button", { name: /^Send set to / }));
    const result = await screen.findByRole("dialog", { name: "Send result" });
    expect(within(result).getByText(/^Sent to /)).toBeTruthy();
  });

  it("ac3_error_codes: the send dialog says when a way of sending isn't available", async () => {
    const set = await makeSet(true);
    await open(set);
    fireEvent.click(sendButton());
    const dialog = await screen.findByRole("dialog", { name: /^Send Originals to Savanna/ });
    await waitFor(() => expect(within(dialog).getAllByRole("checkbox").length).toBeGreaterThan(0));
    vi.spyOn(documentsApi, "sendDocumentSet").mockRejectedValueOnce(fail(422, { code: "channel_unavailable" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /^Send set to / }));
    await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toMatch(/That way of sending isn't available yet/));
  });

  it("first_contact: a contact never written to is named, and the send repeats with confirm_first_contact", async () => {
    const set = await makeSet(true);
    await open(set);
    const [primary, newcomer] = await mockRecordsApi.contacts(ids.party("savanna"));
    fireEvent.click(sendButton());
    const dialog = await screen.findByRole("dialog", { name: /^Send Originals to Savanna/ });
    await waitFor(() => expect(within(dialog).getAllByRole("checkbox").length).toBeGreaterThan(1));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: new RegExp(newcomer.name) }));
    const spy = vi.spyOn(documentsApi, "sendDocumentSet");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Send set to / }));
    const warn = await within(dialog).findByRole("alertdialog");
    expect(warn.textContent).toContain(newcomer.name);
    expect(warn.textContent).not.toContain(primary.name);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toMatchObject({ confirm_first_contact: false });
    expect(screen.queryByRole("dialog", { name: "Send result" })).toBeNull();
    fireEvent.click(within(warn).getByRole("button", { name: "Send anyway" }));
    await screen.findByRole("dialog", { name: "Send result" });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][1]).toMatchObject({ confirm_first_contact: true });
  });

  it("ac5_keyboard_reorder: Alt+Down and Alt+Up move an item without a pointer", async () => {
    const set = await makeSet(false);
    await open(set);
    const items = () => [...document.querySelectorAll<HTMLElement>("[data-set-item]")];
    const before = items().map((el) => el.getAttribute("aria-label")!.split(",")[0]);
    items()[0].focus();
    await act(async () => {
      fireEvent.keyDown(items()[0], { key: "ArrowDown", altKey: true });
    });
    const after = items().map((el) => el.getAttribute("aria-label")!.split(",")[0]);
    expect(after[1]).toBe(before[0]);
    expect(after[0]).toBe(before[1]);
    expect(items()[1].getAttribute("aria-label")).toMatch(/position 2/);
    await act(async () => {
      fireEvent.keyDown(items()[1], { key: "ArrowUp", altKey: true });
    });
    expect(items().map((el) => el.getAttribute("aria-label")!.split(",")[0])).toEqual(before);
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });
});
