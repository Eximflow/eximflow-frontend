import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockSession, MOCK_MEMBERS } from "@/lib/api/operations/mock-kit";
import { resetInboxMock } from "@/lib/api/inbox";
import { threadsSeed } from "@/lib/api/inbox/seed";
import { casesApi, casesMock, resetCasesMock } from "@/lib/api/cases";
import { PARTY } from "@/lib/api/messages/seed";
import { SEED_THREAD } from "@/lib/api/cases/seed";
import { CasesScreen } from "../cases-screen";
import { CaseScreen } from "../case-screen";
import { CaseResponseTargets } from "../case-settings";
import { ThreadCaseAction } from "../open-case";

let search = "";
vi.mock("next/navigation", () => ({
  usePathname: () => "/cases",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  notFound: () => {
    throw new Error("not found");
  },
}));

beforeEach(() => {
  search = "";
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetCasesMock();
  resetInboxMock();
  mockSession.reset();
});
afterEach(() => {
  cleanup();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

const seeded = async (q: string) => (await casesApi.list({ q })).items[0];
const cell = (row: Element) => row.textContent ?? "";

describe("AC1 · opening a case from an inbox conversation", () => {
  const thread = () => threadsSeed()[0].detail; // a party, no case yet

  it("creates the case and the thread shows its link; a second attempt shows the existing case", async () => {
    const t = thread();
    renderWithProviders(<ThreadCaseAction thread={{ id: t.id, subject: t.subject, party_id: t.party_id }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Open a case" }));
    const dialog = await screen.findByRole("dialog", { name: "Open a case" });
    expect(within(dialog).getByLabelText("Subject")).toHaveValue(t.subject!);
    await userEvent.click(within(dialog).getByRole("button", { name: "Open case" }));
    const link = await screen.findByRole("link", { name: /Open case CASE-26-\d{4}/ });
    expect(link).toHaveAttribute("href", expect.stringMatching(/^\/cases\//));
    expect(screen.queryByRole("button", { name: "Open a case" })).toBeNull();
    // The API refuses a second case; a fresh mount of the thread shows the case that exists.
    await expect(casesApi.createFromThread(t.id, { category: "other", priority: "normal" })).rejects.toMatchObject({ status: 409, code: "thread_already_has_case" });
    cleanup();
    renderWithProviders(<ThreadCaseAction thread={{ id: t.id, subject: t.subject, party_id: t.party_id }} />);
    expect(await screen.findByRole("link", { name: /Open case CASE-26-\d{4}/ })).toBeInTheDocument();
  });

  it("a conversation that already has a case shows its link instead of the button", async () => {
    renderWithProviders(<ThreadCaseAction thread={{ id: SEED_THREAD.bl, subject: "BL draft v2", party_id: PARTY.busan }} />);
    expect(await screen.findByRole("link", { name: "Open case CASE-26-0001" })).toHaveAttribute("href", expect.stringContaining("/cases/"));
    expect(screen.queryByRole("button", { name: "Open a case" })).toBeNull();
  });

  it("when the API answers 409 thread_already_has_case the dialog closes and says so", async () => {
    const t = thread();
    renderWithProviders(<ThreadCaseAction thread={{ id: t.id, subject: t.subject, party_id: t.party_id }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Open a case" }));
    // Someone else opens the case while the dialog is open.
    await casesApi.createFromThread(t.id, { category: "quality", priority: "normal" });
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Open a case" })).getByRole("button", { name: "Open case" }));
    expect(await screen.findByText("This conversation already has a case.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByRole("link", { name: /Open case CASE-26-\d{4}/ })).toBeInTheDocument();
  });

  it("is disabled without a party, and hidden for people who can only read", async () => {
    renderWithProviders(<ThreadCaseAction thread={{ id: "t-x", subject: "x", party_id: null }} />);
    expect(await screen.findByRole("button", { name: "Open a case" })).toBeDisabled();
    cleanup();
    setCurrentDemo("demo_viewer");
    renderWithProviders(<ThreadCaseAction thread={{ id: "t-x", subject: "x", party_id: "p" }} />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Open a case" })).toBeNull());
  });
});

describe("AC2 · the list", () => {
  it("shows the columns, and overdue in the block tone", async () => {
    renderWithProviders(<CasesScreen />);
    const table = await screen.findByRole("table");
    for (const h of ["Case", "Subject", "Party", "Priority", "Owner", "Due", "Status"]) expect(within(table).getByRole("columnheader", { name: new RegExp(`^${h}`) })).toBeInTheDocument();
    const row = (await screen.findByText("Moisture above spec on cumin seed")).closest("[role=row], tr")!;
    expect(cell(row)).toContain("CASE-26-0002");
    const overdue = row.querySelector('[data-overdue="true"]');
    expect(overdue).not.toBeNull();
    expect(overdue).toHaveAttribute("data-tone", "block");
    expect(overdue!.className).toContain("text-block-ink");
    const other = (await screen.findByText("Revised ETA for ethyl acetate drums")).closest("[role=row], tr")!;
    expect(other.querySelector('[data-overdue="true"]')).toBeNull();
  });

  it("Overdue narrows to the overdue cases, Mine to the signed-in person's", async () => {
    search = "qf=overdue";
    renderWithProviders(<CasesScreen />);
    expect(await screen.findByText("Moisture above spec on cumin seed")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Revised ETA for ethyl acetate drums")).toBeNull());
    cleanup();
    search = "qf=mine";
    renderWithProviders(<CasesScreen />);
    expect(await screen.findByText("Moisture above spec on cumin seed")).toBeInTheDocument(); // owner 0 = the owner
    await waitFor(() => expect(screen.queryByText("BL draft consignee wrong")).toBeNull()); // owner 1
  });

  it("filters by status from the URL and searches by number or subject", async () => {
    search = "f=status:in:resolved,closed";
    renderWithProviders(<CasesScreen />);
    expect(await screen.findByText("Price list for next quarter")).toBeInTheDocument();
    expect(screen.queryByText("Revised ETA for ethyl acetate drums")).toBeNull();
    cleanup();
    search = "q=ETA";
    renderWithProviders(<CasesScreen />);
    expect(await screen.findByText("Revised ETA for ethyl acetate drums")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("BL draft consignee wrong")).toBeNull());
  });

  it("empty and error states", async () => {
    vi.spyOn(casesMock, "list").mockResolvedValueOnce({ items: [], next_cursor: null });
    renderWithProviders(<CasesScreen />);
    expect(await screen.findByText("No cases yet")).toBeInTheDocument();
    cleanup();
    vi.spyOn(casesMock, "list").mockRejectedValue(Object.assign(new Error("Your role doesn't allow this."), { name: "ApiError", status: 403, kind: "forbidden" }));
    renderWithProviders(<CasesScreen />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});

describe("AC3 · the record", () => {
  it("changing owner and priority sends If-Match with the version the person saw", async () => {
    const c = await seeded("Revised ETA");
    const update = vi.spyOn(casesMock, "update");
    renderWithProviders(<CaseScreen id={c.id} />);
    expect(await screen.findByRole("heading", { name: /Revised ETA/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("combobox", { name: "Priority" }));
    await userEvent.click(await screen.findByRole("option", { name: "Urgent" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenLastCalledWith(c.id, { priority: "urgent" }, `W/"${c.version}"`);
    await userEvent.click(screen.getByRole("combobox", { name: "Owner" }));
    await userEvent.click(await screen.findByRole("option", { name: MOCK_MEMBERS[3].name }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1][1]).toEqual({ owner_id: MOCK_MEMBERS[3].id });
    expect(update.mock.calls[1][2]).toBe(`W/"${c.version + 1}"`);
  });

  it("links a record and unlinks it", async () => {
    const c = await seeded("Revised ETA");
    renderWithProviders(<CaseScreen id={c.id} />);
    await userEvent.click(await screen.findByRole("button", { name: "Link a record" }));
    const dialog = await screen.findByRole("dialog", { name: "Link a record" });
    await userEvent.click(await within(dialog).findByRole("button", { name: /EXP-0402/ }));
    const chips = await screen.findByRole("list", { name: "Linked records" });
    await waitFor(() => expect(within(chips).getByText("EXP-0402")).toBeInTheDocument());
    expect(within(chips).getByRole("link", { name: "EXP-0402" })).toHaveAttribute("href", expect.stringContaining("/shipments/"));
    await userEvent.click(within(chips).getByRole("button", { name: "Unlink EXP-0402" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Linked records" })).queryByText("EXP-0402")).toBeNull());
    expect((await casesApi.get(c.id)).links.some((l) => l.ref === "EXP-0402")).toBe(false);
  });

  it("resolving needs a note", async () => {
    const c = await seeded("Revised ETA");
    const transition = vi.spyOn(casesMock, "transition");
    renderWithProviders(<CaseScreen id={c.id} />);
    await userEvent.click(await screen.findByRole("button", { name: "Resolve with note" }));
    const dialog = await screen.findByRole("dialog", { name: "Resolve CASE-26-0004" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Resolve case" }));
    expect(await within(dialog).findByText("Say what was done before resolving")).toBeInTheDocument();
    expect(transition).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(/What was done/), { target: { value: "Corrected BL draft v2 sent" } });
    await userEvent.click(within(dialog).getByRole("button", { name: "Resolve case" }));
    await waitFor(() => expect(transition).toHaveBeenCalledWith(c.id, { to: "resolved", resolution_note: "Corrected BL draft v2 sent" }, `W/"${c.version}"`));
    expect(await screen.findByText("Corrected BL draft v2 sent")).toBeInTheDocument();
  });

  it("waiting on the party moves the case without a note", async () => {
    const c = await seeded("Revised ETA");
    renderWithProviders(<CaseScreen id={c.id} />);
    await userEvent.click(await screen.findByRole("button", { name: "Waiting on party" }));
    await waitFor(async () => expect((await casesApi.get(c.id)).status).toBe("waiting_on_party"));
  });

  it("read-only roles see the case without controls; a closed case is read-only", async () => {
    const c = await seeded("Revised ETA");
    setCurrentDemo("demo_viewer");
    renderWithProviders(<CaseScreen id={c.id} />);
    expect(await screen.findByText("Your role can read cases but not change them.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Link a record" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Resolve with note" })).toBeNull();
    cleanup();
    setCurrentDemo("demo_owner");
    const closed = await seeded("Change of consignee");
    renderWithProviders(<CaseScreen id={closed.id} />);
    expect(await screen.findByText("This case is closed. Reopen it to change it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Link a record" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeInTheDocument();
  });
});

describe("AC4 · response targets", () => {
  it("people who manage settings edit and save them", async () => {
    const save = vi.spyOn(casesMock, "updateSettings");
    renderWithProviders(<CaseResponseTargets />);
    const urgent = await screen.findByRole("textbox", { name: /Response target for Urgent cases/ });
    expect(urgent).toHaveValue("4");
    fireEvent.change(urgent, { target: { value: "2" } });
    await userEvent.click(screen.getByRole("button", { name: "Save targets" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ response_hours: { urgent: 2, high: 24, normal: 48, low: 120 } }, 'W/"1"'));
    expect(await screen.findByText("Response targets saved")).toBeInTheDocument();
  });

  it("rejects hours outside 1 to 1,440 before calling the API", async () => {
    const save = vi.spyOn(casesMock, "updateSettings");
    renderWithProviders(<CaseResponseTargets />);
    fireEvent.change(await screen.findByRole("textbox", { name: /Response target for High cases/ }), { target: { value: "2000" } });
    await userEvent.click(screen.getByRole("button", { name: "Save targets" }));
    expect(await screen.findByText("Use whole hours from 1 to 1,440")).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it("is read-only for everyone else", async () => {
    setCurrentDemo("demo_viewer");
    renderWithProviders(<CaseResponseTargets />);
    expect(await screen.findByText("Only people who manage settings can change response targets.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Response target for Urgent cases/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save targets" })).toBeNull();
  });
});
