import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { mockError } from "@/lib/api/core/mock";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, resetDocumentsMock, type DocumentSet } from "@/lib/api/documents";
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
});
afterEach(() => {
  vi.restoreAllMocks();
  setCurrentDemo(null);
  setApiMode(null);
});

/** The seeded draft set on EXP-0415: invoice and packing list out of date, shipping instruction not. */
const SET = () => ids.set("0415-buyer");
const ACTION = "Reissue out-of-date documents";

async function open() {
  render(
    <Providers>
      <DocumentSetScreen id={SET()} />
    </Providers>,
  );
  const list = await screen.findByRole("list", { name: "Order in the merged PDF" }, { timeout: 5000 });
  await screen.findAllByText(/Commercial invoice/, {}, { timeout: 5000 });
  return list;
}

const action = () => screen.queryByRole("button", { name: ACTION });
const rowsOf = (list: HTMLElement) => within(list).getAllByRole("listitem");

async function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: ACTION }));
  return screen.findByRole("dialog", { name: ACTION });
}

describe("set reissue (DOC-10, #247)", () => {
  it("ac1_items_show_out_of_date: two of three items show Out of date with their changed fields in words, and the action shows", async () => {
    const list = await open();
    const rows = rowsOf(list);
    expect(rows).toHaveLength(3);
    const badged = rows.filter((r) => within(r).queryByTestId("out-of-date-badge"));
    expect(badged).toHaveLength(2);
    expect(within(badged[0]).getByText("Commercial invoice INV/0415/26")).toBeTruthy();
    expect(within(badged[0]).getByText("Out of date")).toBeTruthy();
    // paths become words: consignee_lines.0, lines.0.quantity, payment_terms
    for (const w of ["Consignee", "Line 1 · quantity", "Payment terms"]) expect(within(badged[0]).getByText(w)).toBeTruthy();
    expect(within(badged[1]).getByText("Packing list PL/0415/26")).toBeTruthy();
    expect(within(badged[1]).getByText("Notify party")).toBeTruthy();
    // the shipping instruction has no badge
    expect(within(rows[2]).queryByTestId("out-of-date-badge")).toBeNull();
    expect(screen.getByText("2 documents in this set are out of date.")).toBeTruthy();
    expect(action()).toBeTruthy();
    // warn tokens, never the word "agent", and nothing claims the rest is up to date
    expect(document.body.textContent).not.toMatch(/agent|up to date/i);
  });

  it("ac1_items_show_out_of_date: more than six changed fields show six and '+N more', which expands", async () => {
    const real = documentsApi.documentSet.bind(documentsApi);
    vi.spyOn(documentsApi, "documentSet").mockImplementation(async (...a) => {
      const s = await real(...a);
      s.items[0].changed_fields = ["master.buyer", "master.incoterm", "master.currency", "master.pol_name", "master.pod_name", "master.mode", "master.payment_terms", "master.marks"];
      return s;
    });
    const list = await open();
    const first = rowsOf(list)[0];
    expect(within(first).getByText("+2 more")).toBeTruthy();
    expect(within(first).queryByText("Marks")).toBeNull();
    fireEvent.click(within(first).getByRole("button", { name: "+2 more" }));
    expect(within(first).getByText("Marks")).toBeTruthy();
    expect(within(first).getByRole("button", { name: "Show fewer" })).toBeTruthy();
  });

  it("ac2_reissue_flow: confirm lists the documents, calls with If-Match and an Idempotency-Key, then the set is a draft with new drafts in place", async () => {
    const before = await documentsApi.documentSet(SET());
    const spy = vi.spyOn(documentsApi, "reissueDocumentSet");
    await open();
    const dialog = await openDialog();
    expect(within(dialog).getByText(/^2 documents will be redrafted from today's data\. Your manual changes to them are not carried over\. The set goes back to draft\.$/)).toBeTruthy();
    const names = within(within(dialog).getByRole("list", { name: "Documents to redraft" })).getAllByRole("listitem").map((l) => l.textContent);
    expect(names).toEqual(["Commercial invoice INV/0415/26", "Packing list PL/0415/26"]);
    expect(within(dialog).getByText("Nothing is sent by this action.")).toBeTruthy();
    // nothing happens until it is confirmed
    expect(spy).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue documents" }));

    expect(await screen.findByText("Redrafted 2 documents")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(SET(), { ifMatch: `W/"${before.version}"`, idempotencyKey: expect.stringMatching(/\S{8,}/) });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // the set shows draft; the swapped items keep their positions and show the hint; nothing is out of date any more
    const rows = rowsOf(screen.getByRole("list", { name: "Order in the merged PDF" }));
    expect(rows.map((r) => /Commercial invoice|Packing list|Shipping instruction/.exec(r.textContent ?? "")?.[0])).toEqual(["Commercial invoice", "Packing list", "Shipping instruction"]);
    expect(within(rows[0]).getByText("New draft: finalise before merging")).toBeTruthy();
    expect(within(rows[1]).getByText("New draft: finalise before merging")).toBeTruthy();
    expect(within(rows[2]).queryByText("New draft: finalise before merging")).toBeNull();
    expect(screen.queryAllByTestId("out-of-date-badge")).toHaveLength(0);
    expect(action()).toBeNull();
    // the stored set is the swapped one
    const after = await documentsApi.documentSet(SET());
    expect(after.status).toBe("draft");
    expect(after.items[0].document_id).not.toBe(before.items[0].document_id);
  });

  it("ac2_reissue_flow: unsaved edits are saved first, so the call carries the version the person sees", async () => {
    const before = await documentsApi.documentSet(SET());
    const spy = vi.spyOn(documentsApi, "reissueDocumentSet");
    await open();
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Copies to follow" } });
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue documents" }));
    await screen.findByText("Redrafted 2 documents");
    expect(spy).toHaveBeenCalledWith(SET(), expect.objectContaining({ ifMatch: `W/"${before.version + 1}"` }));
    expect((await documentsApi.documentSet(SET())).note).toBe("Copies to follow");
  });

  it("ac3_errors: 409 nothing_out_of_date says so and the set is read again", async () => {
    const read = vi.spyOn(documentsApi, "documentSet");
    vi.spyOn(documentsApi, "reissueDocumentSet").mockRejectedValue(mockError(409, "server words", { code: "nothing_out_of_date" }));
    await open();
    const reads = read.mock.calls.length;
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue documents" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Nothing in this set is out of date");
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(reads));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ac3_errors: 409 reissue_unchanged without a document is a set-level answer: the dialog closes, the page says so, focus lands there", async () => {
    const read = vi.spyOn(documentsApi, "documentSet");
    vi.spyOn(documentsApi, "reissueDocumentSet").mockRejectedValue(mockError(409, "server words", { code: "reissue_unchanged" }));
    await open();
    const reads = read.mock.calls.length;
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue documents" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Nothing changed in these documents since they were issued, so there is nothing to redraft");
    await waitFor(() => expect(document.activeElement).toBe(alert));
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(reads));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ac3_errors: a 412 moves focus to Reload", async () => {
    vi.spyOn(documentsApi, "reissueDocumentSet").mockRejectedValue(mockError(412, "stale", { current_version: 9 }));
    await open();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue documents" }));
    const reload = await within(dialog).findByRole("button", { name: "Reload" });
    await waitFor(() => expect(document.activeElement).toBe(reload));
  });

  it("ac1_items_show_out_of_date: the dialog counts the items the backend flags (it flags only issued, current ones)", async () => {
    const real = documentsApi.documentSet.bind(documentsApi);
    vi.spyOn(documentsApi, "documentSet").mockImplementation(async (...a) => {
      const s = await real(...a);
      Object.assign(s.items[1], { final: false, out_of_date: false, changed_fields: [] }); // not issued: the backend does not flag it (BE #1045)
      return s;
    });
    await open();
    expect(screen.getByText("1 document in this set is out of date.")).toBeTruthy();
    const dialog = await openDialog();
    expect(within(within(dialog).getByRole("list", { name: "Documents to redraft" })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("ac2_no_client_rule: the UI trusts the backend flag, so a flagged item counts even when its row reads not final or not current", async () => {
    const real = documentsApi.documentSet.bind(documentsApi);
    vi.spyOn(documentsApi, "documentSet").mockImplementation(async (...a) => {
      const s = await real(...a);
      s.items[1].final = false; // the old client rule would have dropped this one
      return s;
    });
    await open();
    expect(screen.getByText("2 documents in this set are out of date.")).toBeTruthy();
    const dialog = await openDialog();
    expect(within(within(dialog).getByRole("list", { name: "Documents to redraft" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("ac3_errors: a failing item's refusal names that item, nothing changes and the dialog stays for another try", async () => {
    const set = await documentsApi.documentSet(SET());
    const ci = set.items[0].document_id;
    const pl = set.items[1].document_id;
    const reissue = vi.spyOn(documentsApi, "reissueDocumentSet");
    reissue.mockRejectedValueOnce(mockError(422, "server words", { code: "reissue_not_supported", document_id: pl }, "Validation failed"));
    reissue.mockRejectedValueOnce(mockError(409, "server words", { code: "document_superseded", document_id: ci }));
    const list = await open();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue documents" }));
    await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("Packing list PL/0415/26 wasn't redrafted: This type of document can't be reissued."));
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue documents" }));
    await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("Commercial invoice INV/0415/26 wasn't redrafted: A newer version of this document exists. Open the latest one."));
    // nothing changed: still two badges in the set, still a draft with the action, no toast
    expect(within(list).getAllByTestId("out-of-date-badge")).toHaveLength(2);
    expect(screen.queryByText(/^Redrafted/)).toBeNull();
    expect((await documentsApi.documentSet(SET())).version).toBe(set.version);
  });

  it("ac3_errors: 412 says the set changed and offers Reload, which shows the latest", async () => {
    const read = vi.spyOn(documentsApi, "documentSet");
    vi.spyOn(documentsApi, "reissueDocumentSet").mockRejectedValue(mockError(412, "stale", { current_version: 9 }));
    await open();
    const reads = read.mock.calls.length;
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reissue documents" }));
    await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("This set changed since you opened it. Reload to see the latest."));
    expect(within(dialog).queryByRole("button", { name: "Reissue documents" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(read.mock.calls.length).toBeGreaterThan(reads);
  });

  it("ac4_permissions_and_locked_sets: a role without documents:write sees the badges but no action", async () => {
    setCurrentDemo("demo_viewer");
    const list = await open();
    expect(within(list).getAllByTestId("out-of-date-badge")).toHaveLength(2);
    expect(screen.getByText("2 documents in this set are out of date.")).toBeTruthy();
    expect(action()).toBeNull();
  });

  it.each([["awaiting_approval"], ["sent"]] as const)("ac4_permissions_and_locked_sets: a set that is %s shows the badges but no action", async (status) => {
    const real = documentsApi.documentSet.bind(documentsApi);
    vi.spyOn(documentsApi, "documentSet").mockImplementation(async (...a): Promise<DocumentSet> => ({ ...(await real(...a)), status }));
    const list = await open();
    expect(within(list).getAllByTestId("out-of-date-badge")).toHaveLength(2);
    expect(action()).toBeNull();
  });

  it("ac4_permissions_and_locked_sets: an archived set shows the badges but no action", async () => {
    const real = documentsApi.documentSet.bind(documentsApi);
    vi.spyOn(documentsApi, "documentSet").mockImplementation(async (...a) => ({ ...(await real(...a)), archived_at: new Date().toISOString() }));
    const list = await open();
    expect(within(list).getAllByTestId("out-of-date-badge")).toHaveLength(2);
    expect(action()).toBeNull();
  });

  it("ac4_permissions_and_locked_sets: a set with nothing flagged shows neither band nor action", async () => {
    const real = documentsApi.documentSet.bind(documentsApi);
    vi.spyOn(documentsApi, "documentSet").mockImplementation(async (...a) => {
      const s = await real(...a);
      return { ...s, items: s.items.map((i) => ({ ...i, out_of_date: false, changed_fields: [] })) };
    });
    await open();
    expect(screen.queryByTestId("set-out-of-date")).toBeNull();
    expect(screen.queryAllByTestId("out-of-date-badge")).toHaveLength(0);
    expect(action()).toBeNull();
  });

  it("ac4_permissions_and_locked_sets: loading and error states are the screen's own", async () => {
    vi.spyOn(documentsApi, "documentSet").mockRejectedValue(mockError(500, "boom"));
    render(
      <Providers>
        <DocumentSetScreen id={SET()} />
      </Providers>,
    );
    expect(await screen.findByRole("button", { name: /retry|try again/i }, { timeout: 5000 })).toBeTruthy();
    expect(action()).toBeNull();
  });
});

it("retains the register warning in the source picker and after reselecting the invoice", async () => {
  const list = await open();
  const invoice = screen.getByRole("checkbox", { name: /Commercial invoice/i });
  const source = within(invoice.closest("li")!);
  expect(await source.findByText("Out of date")).toBeTruthy();
  fireEvent.click(invoice);
  expect(rowsOf(list)).toHaveLength(2);
  fireEvent.click(invoice);
  expect(within(rowsOf(list)[2]).getByText("Out of date")).toBeTruthy();
});
