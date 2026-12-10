import "@/components/ui/__tests__/helpers";
import "@/lib/api/members/mock"; // the Settings team is the workspace's member list, as the backend would have it
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES, setCurrentDemo } from "@/lib/auth/demo";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb } from "@/lib/api/sales/mock/db";
import { enquiriesMock } from "@/lib/api/enquiries";
import { EnquiriesScreen } from "../enquiries-screen";
import { EnquiryScreen } from "../enquiry-screen";
import { NewEnquiryDialog } from "../new-enquiry-dialog";

let search = "";
vi.mock("next/navigation", () => ({
  usePathname: () => "/sales/enquiries",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  notFound: () => {
    throw new Error("not found");
  },
}));

const ME = DEMO_IDENTITIES.demo_owner.userId;
const KIRAN = DEMO_IDENTITIES.demo_sales.userId;
/** Real members of the demo workspace (the Settings team the pickers list). */
const ARJUN = { user_id: KIRAN, full_name: "Kiran Shah" };
const SOFIA = { user_id: DEMO_IDENTITIES.demo_ops.userId, full_name: "Priya Nair" };
const LOST = sid("r", 10); // lost, unassigned
const NEW = sid("r", 4); // new, owned by me

beforeEach(() => {
  search = "";
  window.history.replaceState(null, "", "/sales/enquiries");
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetSalesMock();
});
afterEach(() => {
  cleanup();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

const lastQuery = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.at(-1)![0] as Record<string, unknown>;

describe("ENQ-01 owner filters and column", () => {
  it("ac1_owner_filters_send_owner_param", async () => {
    const list = vi.spyOn(enquiriesMock, "list");
    const board = vi.spyOn(enquiriesMock, "board");

    // "My enquiries" → owner=me (waits for who I am, then asks the server).
    search = "qf=mine";
    const mine = renderWithProviders(<EnquiriesScreen />);
    await waitFor(() => expect(lastQuery(list).owner).toBe("me"));
    expect(await screen.findAllByText("Asha Mehta")).not.toHaveLength(0);
    expect(screen.queryByText("Kiran Shah")).toBeNull();
    mine.unmount();

    // "Unassigned" → owner=none; the Owner column says so.
    list.mockClear();
    search = "qf=unassigned";
    const none = renderWithProviders(<EnquiriesScreen />);
    await waitFor(() => expect(lastQuery(list).owner).toBe("none"));
    expect(await screen.findAllByText("Unassigned")).not.toHaveLength(0);
    expect(screen.queryByText("Asha Mehta")).toBeNull();
    none.unmount();

    // The Owner filter (a member) → owner=<user_id>.
    list.mockClear();
    search = `f=owner:in:${KIRAN}`;
    const member = renderWithProviders(<EnquiriesScreen />);
    await waitFor(() => expect(lastQuery(list).owner).toBe(KIRAN));
    expect(await screen.findAllByText("Kiran Shah")).not.toHaveLength(0);
    member.unmount();

    // The board sends the same owner with group_by=stage.
    search = "v=board&qf=mine";
    renderWithProviders(<EnquiriesScreen />);
    await waitFor(() => expect(board).toHaveBeenCalled());
    await waitFor(() => expect(lastQuery(board)).toMatchObject({ owner: "me", group_by: "stage" }));
  });

  it("shows 'Former member' when the owner left the workspace", async () => {
    salesDb().requirements.update(NEW, { owner_user_id: sid("u", 77), owner_name: null });
    renderWithProviders(<EnquiriesScreen />);
    expect(await screen.findAllByText("Former member")).not.toHaveLength(0);
  });
});

describe("ENQ-02 owner on create", () => {
  const fillAndSubmit = async (user: ReturnType<typeof userEvent.setup>) => {
    const dialog = await screen.findByRole("dialog", { name: "New enquiry" });
    await user.type(within(dialog).getByRole("textbox", { name: /Describe the item|Description/ }), "Steel bowls");
    await user.click(within(dialog).getByRole("combobox", { name: /Buyer/ }));
    await user.click(await screen.findByRole("option", { name: /Rheinland/ }));
    return dialog;
  };

  it("ac2_create_sends_owner", async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(enquiriesMock, "create");
    renderWithProviders(<NewEnquiryDialog open onClose={() => {}} />);
    const dialog = await fillAndSubmit(user);

    // Defaults to me.
    const owner = within(dialog).getByRole("combobox", { name: "Owner" });
    await waitFor(() => expect(owner).toHaveTextContent("Asha Mehta"));
    // Another member.
    await user.click(owner);
    await user.click(await screen.findByRole("option", { name: ARJUN.full_name }));
    await user.click(within(dialog).getByRole("button", { name: "Create enquiry" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({ owner_user_id: ARJUN.user_id });
  });

  it("ac2_create_sends_owner: Unassigned sends null, and leaving the default omits the field (the API assigns the creating person)", async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(enquiriesMock, "create");
    const first = renderWithProviders(<NewEnquiryDialog open onClose={() => {}} />);
    let dialog = await fillAndSubmit(user);
    await user.click(within(dialog).getByRole("combobox", { name: "Owner" }));
    await user.click(await screen.findByRole("option", { name: "Unassigned" }));
    await user.click(within(dialog).getByRole("button", { name: "Create enquiry" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toHaveProperty("owner_user_id", null);
    first.unmount();

    renderWithProviders(<NewEnquiryDialog open onClose={() => {}} />);
    dialog = await fillAndSubmit(user);
    await user.click(within(dialog).getByRole("button", { name: "Create enquiry" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[1][0]).not.toHaveProperty("owner_user_id");
    // The record the API (mock) made is mine.
    const made = await create.mock.results[1].value;
    expect(made.owner_user_id).toBe(ME);
  });
});

describe("ENQ-03 owner on the record", () => {
  const ownerBox = () => screen.findByRole("combobox", { name: "Owner" });

  it("ac3_change_owner_if_match", async () => {
    const user = userEvent.setup();
    const update = vi.spyOn(enquiriesMock, "update");
    renderWithProviders(<EnquiryScreen id={LOST} />);
    const box = await ownerBox();
    expect(box).toHaveTextContent("Unassigned");

    await user.click(box);
    await user.click(await screen.findByRole("option", { name: SOFIA.full_name }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    // Only the owner, with the version the record was read at (If-Match).
    expect(update.mock.calls[0]).toEqual([LOST, { owner_user_id: SOFIA.user_id }, 3]);
    expect(await screen.findByText(`Owner changed to ${SOFIA.full_name}`)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Owner" })).toHaveTextContent(SOFIA.full_name));
    // The header shows the new owner too (the enquiry is lost: still editable).
    expect(screen.getAllByText(SOFIA.full_name).length).toBeGreaterThan(1);

    // Clearing sends null.
    await user.click(screen.getByRole("combobox", { name: "Owner" }));
    await user.click(await screen.findByRole("option", { name: "Unassigned" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1]).toEqual([LOST, { owner_user_id: null }, 4]);
    expect(await screen.findByText(/Owner removed/)).toBeTruthy();
  });

  it("ac3_read_only_without_trade_write", async () => {
    setCurrentDemo("demo_viewer");
    resetSalesMock();
    const view = renderWithProviders(<EnquiryScreen id={NEW} />);
    await waitFor(() => expect(screen.getAllByText("Asha Mehta").length).toBeGreaterThan(0));
    expect(screen.queryByRole("combobox", { name: "Owner" })).toBeNull();
    view.unmount();

    // Archived: read-only for everyone.
    setCurrentDemo("demo_owner");
    resetSalesMock();
    const d = salesDb();
    d.requirements.archive(NEW);
    renderWithProviders(<EnquiryScreen id={NEW} />);
    await waitFor(() => expect(screen.getAllByText("Asha Mehta").length).toBeGreaterThan(0));
    expect(screen.queryByRole("combobox", { name: "Owner" })).toBeNull();
  });

  it("ac4_owner_errors_inline", async () => {
    const user = userEvent.setup();
    const update = vi.spyOn(enquiriesMock, "update");
    renderWithProviders(<EnquiryScreen id={NEW} />);
    const box = await ownerBox();
    await waitFor(() => expect(box).toHaveTextContent("Asha Mehta"));

    // 422 owner_not_member: inline, previous owner kept, no toast.
    update.mockRejectedValueOnce(mockError(422, "The owner must be an active member of this workspace.", { code: "owner_not_member", field: "owner_user_id" }, "Unprocessable"));
    await user.click(box);
    await user.click(await screen.findByRole("option", { name: ARJUN.full_name }));
    expect(await screen.findByText("That person isn't an active member of this workspace.")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Owner" })).toHaveTextContent("Asha Mehta");
    expect(screen.queryByText(/Owner changed/)).toBeNull();

    // 412: "changed by someone else — reload".
    update.mockRejectedValueOnce(mockError(412, "Someone changed this record after you loaded it.", { current_version: 9 }, "The record changed since you loaded it"));
    await user.click(screen.getByRole("combobox", { name: "Owner" }));
    await user.click(await screen.findByRole("option", { name: ARJUN.full_name }));
    expect(await screen.findByText(/changed by someone else/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
    expect(screen.queryByText(/Owner changed/)).toBeNull();

    // Anything else: the error text, still no "saved" toast.
    update.mockRejectedValueOnce(mockError(500, "Something broke.", undefined, "Server error"));
    await user.click(screen.getByRole("combobox", { name: "Owner" }));
    await user.click(await screen.findByRole("option", { name: ARJUN.full_name }));
    await waitFor(() => expect(screen.queryByText(/changed by someone else/)).toBeNull());
    expect(await screen.findByText(/went wrong|Something broke|try again/i)).toBeTruthy();
    expect(screen.queryByText(/Owner changed/)).toBeNull();
  });
});

describe("states", () => {
  it("ac5_states_and_phone", async () => {
    // Loading: no empty message while the list is on its way, then the rows.
    const view = renderWithProviders(<EnquiriesScreen />);
    expect(screen.queryByText("No enquiries assigned to you")).toBeNull();
    expect(screen.queryByText("Every buyer requirement lands here, read by AI or typed in.")).toBeNull();
    expect(await screen.findAllByText("Asha Mehta")).not.toHaveLength(0);
    view.unmount();

    // Empty for "My enquiries": its own message and a Show all action.
    for (const r of salesDb().requirements.list({ includeArchived: true })) if (r.owner_user_id === ME) salesDb().requirements.update(r.id, { owner_user_id: null, owner_name: null });
    window.history.replaceState(null, "", "/sales/enquiries?qf=mine");
    search = "qf=mine";
    const empty = renderWithProviders(<EnquiriesScreen />);
    expect(await screen.findByText("No enquiries assigned to you")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(window.location.search).not.toContain("qf=mine");
    empty.unmount();

    // Error (retry).
    window.history.replaceState(null, "", "/sales/enquiries");
    search = "";
    vi.spyOn(enquiriesMock, "list").mockRejectedValue(mockError(500, "Boom", undefined, "Server error"));
    const failed = renderWithProviders(<EnquiriesScreen />);
    expect(await screen.findByRole("alert", undefined, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Try again|Retry/ })).toBeTruthy();
    failed.unmount();

    // No access (403).
    vi.spyOn(enquiriesMock, "list").mockRejectedValue(mockError(403, "No", undefined, "Forbidden"));
    renderWithProviders(<EnquiriesScreen />);
    expect(await screen.findByRole("alert", undefined, { timeout: 8000 })).toBeTruthy();
  });

  it("ac5_states_and_phone: the owner picker is a 44 px touch target on phones", async () => {
    renderWithProviders(<EnquiryScreen id={NEW} />);
    const box = await screen.findByRole("combobox", { name: "Owner" });
    // The select box carries `touch:h-11` (44 px on coarse pointers / phones) like every field.
    expect(box.className).toContain("touch:h-11");
    expect(box.closest("[data-testid='enquiry-owner']")).toBeTruthy();
  });
});
