import "@/components/ui/__tests__/helpers";
import "@/lib/api/members/mock";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb } from "@/lib/api/sales/mock/db";
import { enquiriesMock } from "@/lib/api/enquiries";
import { EnquiriesScreen } from "../enquiries/enquiries-screen";
import { EnquiryScreen } from "../enquiries/enquiry-screen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/sales/enquiries",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("not found");
  },
}));
// The test checks what the drawer is opened with; "Finish" stands in for a created party (onCreated).
const drawer = vi.fn();
vi.mock("@/components/parties/new-party-drawer", () => ({
  NewPartyDrawer: (props: { open: boolean; initialName?: string; defaultRole?: string; onClose: () => void; onCreated?: (p: unknown) => void }) => {
    drawer(props);
    return (
      <div role="dialog" aria-label="New party drawer">
        {props.initialName}
        <button type="button" onClick={() => { props.onCreated?.({ id: sid("c", 1), legal_name: "Rheinland GmbH", display_name: null }); props.onClose(); }}>
          Finish
        </button>
      </div>
    );
  },
}));

const ID = sid("r", 4);
const LEAD = { contact_name: "Omar Synthetic", company: "Synthetic Foods LLC", country: "AE", message: "Need 2 FCL cumin seeds monthly <b onclick=\"x()\">now</b> https://evil.example/x", email: "omar@synthetic.example", verified: false as const, via: "intake" as const, source_name: "Website form" };

function makeLead(extra: Record<string, unknown> = {}) {
  salesDb().requirements.update(ID, { customer_id: null, customer_name: null, source_channel: "website", lead: LEAD, lead_duplicates: 2, lead_source_name: "Website form", ...extra } as never);
}

beforeEach(() => {
  drawer.mockClear();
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

describe("ENQ-01 lead source and duplicates (#150)", () => {
  it("ac3_list_shows_source_label_and_duplicates_pill", async () => {
    // The seed has a website lead (2 repeat deliveries) and a marketplace lead (IndiaMART, none).
    renderWithProviders(<EnquiriesScreen />);
    expect(await screen.findByText("Duplicates: 2")).toBeTruthy();
    expect(screen.getAllByText("Website").length).toBeGreaterThan(0);
    expect(screen.getByText("Marketplace · IndiaMART")).toBeTruthy();
    expect(screen.getAllByText(/^Duplicates:/)).toHaveLength(1);
  });
});

describe("ENQ-03 lead panel (#150)", () => {
  it("ac4_unlinked_lead_shows_not_verified_panel_as_plain_text", async () => {
    makeLead();
    const { container } = renderWithProviders(<EnquiryScreen id={ID} />);
    const panel = (await screen.findByRole("heading", { name: "From the lead (not verified)" })).closest("section")!;
    expect(within(panel).getByText("Omar Synthetic")).toBeTruthy();
    expect(within(panel).getByText("Synthetic Foods LLC")).toBeTruthy();
    expect(within(panel).getByText("AE")).toBeTruthy();
    // Markup in the message is text, not elements; nothing in the panel is a link.
    const message = within(panel).getByText(/Need 2 FCL cumin seeds monthly/);
    expect(message.textContent).toContain('<b onclick="x()">now</b>');
    expect(message.querySelector("b")).toBeNull();
    expect(panel.querySelector("a, img, script, [onclick]")).toBeNull();
    expect(within(panel).getByText("omar@synthetic.example")).toBeTruthy();
    expect(within(panel).getByText("Received through Website form")).toBeTruthy();
    expect(within(panel).getByText(/2 repeat deliveries/)).toBeTruthy();
    expect(container.querySelector("b[onclick]")).toBeNull();
    // Nothing is sent to the lead: no outbound message operation is offered here.
    expect(within(panel).queryByRole("button", { name: /reply|send|email/i })).toBeNull();
  });

  it("no_panel_once_a_buyer_is_set_or_when_there_is_no_lead", async () => {
    makeLead({ customer_id: sid("c", 1), customer_name: "Rheinland" });
    const linked = renderWithProviders(<EnquiryScreen id={ID} />);
    await screen.findAllByText(/ENQ|RFQ|^Overview$/);
    await waitFor(() => expect(screen.queryByText("Overview")).not.toBeNull());
    expect(screen.queryByText("From the lead (not verified)")).toBeNull();
    linked.unmount();
    makeLead({ lead: null });
    renderWithProviders(<EnquiryScreen id={ID} />);
    await screen.findAllByText("Overview");
    expect(screen.queryByText("From the lead (not verified)")).toBeNull();
  });

  it("ac4_set_buyer_links_a_party_through_the_normal_update_with_if_match", async () => {
    const user = userEvent.setup();
    makeLead();
    const before = salesDb().requirements.get(ID)!;
    const update = vi.spyOn(enquiriesMock, "update");
    renderWithProviders(<EnquiryScreen id={ID} />);
    await user.click(await screen.findByRole("button", { name: "Set buyer" }));
    const dialog = await screen.findByRole("dialog", { name: "Set the buyer" });
    expect(within(dialog).getByRole("button", { name: "Set buyer" }).hasAttribute("disabled")).toBe(true);
    await user.click(within(dialog).getByRole("combobox", { name: /Buyer/ }));
    await user.click(await screen.findByRole("option", { name: /Rheinland/ }));
    await user.click(within(dialog).getByRole("button", { name: "Set buyer" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(ID, { customer_id: expect.any(String) }, before.version));
    await waitFor(() => expect(screen.queryByText("From the lead (not verified)")).toBeNull());
    expect(salesDb().requirements.get(ID)!.customer_id).toBeTruthy();
  });

  it("ac4_creating_a_party_from_the_lead_needs_the_member_to_confirm_first", async () => {
    const user = userEvent.setup();
    makeLead();
    renderWithProviders(<EnquiryScreen id={ID} />);
    await user.click(await screen.findByRole("button", { name: "Create party from this lead" }));
    const confirm = await screen.findByRole("dialog", { name: "Check the lead's details" });
    expect(within(confirm).getByText("Synthetic Foods LLC")).toBeTruthy();
    const open = within(confirm).getByRole("button", { name: "Open the new party form" });
    expect(open.hasAttribute("disabled")).toBe(true);
    fireEvent.click(open);
    expect(drawer).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("checkbox", { name: "I have checked these details myself" }));
    await user.click(open);
    expect(await screen.findByRole("dialog", { name: "New party drawer" })).toBeTruthy();
    // The company name, email, phone and country start the form; contact_name becomes the first contact's name.
    expect(drawer).toHaveBeenLastCalledWith(
      expect.objectContaining({ open: true, initialName: "Synthetic Foods LLC", defaultRole: "customer", initial: { email: "omar@synthetic.example", phone: undefined, country: "AE", contactName: "Omar Synthetic" } }),
    );
    expect(Object.keys(drawer.mock.calls.at(-1)![0]).sort()).toEqual(["defaultRole", "initial", "initialName", "onClose", "onCreated", "open"]);
  });

  it("ac3_a_party_created_from_the_lead_is_linked_as_buyer_with_if_match_and_the_member_stays", async () => {
    const user = userEvent.setup();
    makeLead();
    const before = salesDb().requirements.get(ID)!;
    const update = vi.spyOn(enquiriesMock, "update");
    renderWithProviders(<EnquiryScreen id={ID} />);
    await user.click(await screen.findByRole("button", { name: "Create party from this lead" }));
    const confirm = await screen.findByRole("dialog", { name: "Check the lead's details" });
    await user.click(within(confirm).getByRole("checkbox", { name: "I have checked these details myself" }));
    await user.click(within(confirm).getByRole("button", { name: "Open the new party form" }));
    await user.click(await screen.findByRole("button", { name: "Finish" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(ID, { customer_id: sid("c", 1) }, before.version));
    await waitFor(() => expect(salesDb().requirements.get(ID)!.customer_id).toBe(sid("c", 1)));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New party drawer" })).toBeNull());
    // Still on the enquiry, now with the buyer set (the lead panel is gone).
    await waitFor(() => expect(screen.queryByText("From the lead (not verified)")).toBeNull());
    expect(await screen.findByText(/^Buyer set to Rheinland GmbH/)).toBeTruthy();
  });

  it("ac3_a_stale_enquiry_says_the_party_was_added_and_points_at_set_buyer", async () => {
    const user = userEvent.setup();
    makeLead();
    renderWithProviders(<EnquiryScreen id={ID} />);
    await user.click(await screen.findByRole("button", { name: "Create party from this lead" }));
    const confirm = await screen.findByRole("dialog", { name: "Check the lead's details" });
    await user.click(within(confirm).getByRole("checkbox", { name: "I have checked these details myself" }));
    await user.click(within(confirm).getByRole("button", { name: "Open the new party form" }));
    const current = salesDb().requirements.get(ID)!;
    salesDb().requirements.update(ID, { version: current.version + 3 } as never);
    await user.click(await screen.findByRole("button", { name: "Finish" }));
    // The party exists but is not linked: the message points at "Set buyer", not at creating it again.
    const note = await screen.findByText(/^Rheinland GmbH was added but not set as the buyer/);
    expect(note.textContent).toContain("Use Set buyer to pick it.");
    expect(salesDb().requirements.get(ID)!.customer_id).toBeNull();
    expect(note.textContent).not.toMatch(/try again|create/i);
  });

  it("a stale save shows the callout, Reload refetches and clears it, and the dialog stays up while saving", async () => {
    const user = userEvent.setup();
    makeLead();
    renderWithProviders(<EnquiryScreen id={ID} />);
    await user.click(await screen.findByRole("button", { name: "Set buyer" }));
    const dialog = await screen.findByRole("dialog", { name: "Set the buyer" });
    await user.click(within(dialog).getByRole("combobox", { name: /Buyer/ }));
    await user.click(await screen.findByRole("option", { name: /Rheinland/ }));
    // Someone else saves first: our version is now behind.
    const current = salesDb().requirements.get(ID)!;
    salesDb().requirements.update(ID, { version: current.version + 3 } as never);
    await user.click(within(dialog).getByRole("button", { name: "Set buyer" }));
    expect(await within(dialog).findByText("Someone changed this enquiry. Reload it and try again.")).toBeTruthy();
    // Still mounted after the failed (optimistic, rolled back) save.
    expect(screen.getByRole("dialog", { name: "Set the buyer" })).toBe(dialog);
    await user.click(within(dialog).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Set the buyer" })).toBeNull());
    // Reopen: the old error is gone.
    await user.click(await screen.findByRole("button", { name: "Set buyer" }));
    const again = await screen.findByRole("dialog", { name: "Set the buyer" });
    expect(within(again).queryByText(/Someone changed this enquiry/)).toBeNull();
  });

  it("names the buyer in the toast", async () => {
    const user = userEvent.setup();
    makeLead();
    renderWithProviders(<EnquiryScreen id={ID} />);
    await user.click(await screen.findByRole("button", { name: "Set buyer" }));
    const dialog = await screen.findByRole("dialog", { name: "Set the buyer" });
    await user.click(within(dialog).getByRole("combobox", { name: /Buyer/ }));
    await user.click(await screen.findByRole("option", { name: /Rheinland/ }));
    await user.click(within(dialog).getByRole("button", { name: "Set buyer" }));
    expect(await screen.findByText(/^Buyer set to .+/)).toBeTruthy();
  });

  it("starts the new party from the contact name when the lead has no company", async () => {
    const user = userEvent.setup();
    makeLead({ lead: { ...LEAD, company: null } });
    renderWithProviders(<EnquiryScreen id={ID} />);
    await user.click(await screen.findByRole("button", { name: "Create party from this lead" }));
    const confirm = await screen.findByRole("dialog", { name: "Check the lead's details" });
    await user.click(within(confirm).getByRole("checkbox", { name: "I have checked these details myself" }));
    await user.click(within(confirm).getByRole("button", { name: "Open the new party form" }));
    await waitFor(() => expect(drawer).toHaveBeenLastCalledWith(expect.objectContaining({ initialName: "Omar Synthetic" })));
  });

  it("a role that cannot write sees the lead but no buttons", async () => {
    setCurrentDemo("demo_viewer");
    makeLead();
    renderWithProviders(<EnquiryScreen id={ID} />);
    expect(await screen.findByRole("heading", { name: "From the lead (not verified)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Set buyer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Create party from this lead" })).toBeNull();
  });
});
