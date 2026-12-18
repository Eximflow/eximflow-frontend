import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push, refresh: vi.fn() }),
  usePathname: () => "/parties",
}));
import { Providers } from "@/components/ui/__tests__/helpers";
import { callOp, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me";
import { useQueryClient } from "@tanstack/react-query";
import { partiesApi, partiesKeys, resetPartiesMock } from "@/lib/api/parties";
import { setCurrentDemo } from "@/lib/auth/demo";
import { NewPartyDrawer } from "../new-party-drawer";

beforeEach(() => {
  push.mockClear();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetPartiesMock();
});
afterEach(() => {
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
});

const list = async () => ((await callOp("list_parties", { query: { limit: 200, include_inactive: true } })) as { items: { id: string; legal_name: string }[] }).items;
// The drawer's own submit button (the dialog title also reads "Add party", so scope to the form footer by role + exact name).
const submit = async () => {
  const button = within(screen.getByRole("dialog")).getByRole("button", { name: /^Add party$/ });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
const waitForForm = () => screen.findByLabelText(/Legal name/);

describe("NewPartyDrawer onCreated and initial values (#434)", () => {
  it("ac1_without_a_callback_it_opens_the_new_party", async () => {
    const onClose = vi.fn();
    render(<NewPartyDrawer open onClose={onClose} initialName="Plain Traders Ltd" initial={{ country: "AE" }} />, { wrapper: Providers });
    await screen.findByLabelText(/Legal name/);
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await list()).find((p) => p.legal_name === "Plain Traders Ltd")!;
    expect(push).toHaveBeenCalledWith(`/parties/${made.id}`);
  });

  it("ac1_with_a_callback_it_does_not_navigate_and_hands_over_the_party", async () => {
    const onClose = vi.fn();
    const onCreated = vi.fn();
    render(<NewPartyDrawer open onClose={onClose} initialName="Callback Traders Ltd" initial={{ country: "AE" }} onCreated={onCreated} />, { wrapper: Providers });
    await screen.findByLabelText(/Legal name/);
    await submit();
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    const made = (await list()).find((p) => p.legal_name === "Callback Traders Ltd")!;
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: made.id, legal_name: "Callback Traders Ltd", country: "AE" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(push).not.toHaveBeenCalled();
  });

  it("ac2_initial_country_and_email_prefill_the_form", async () => {
    render(<NewPartyDrawer open onClose={vi.fn()} initialName="Omar Foods" initial={{ email: "omar@synthetic.example", phone: "+971501234567", country: "ae" }} />, { wrapper: Providers });
    expect(await screen.findByLabelText(/Email domains/)).toHaveValue("synthetic.example");
    expect(screen.getByLabelText(/Legal name/)).toHaveValue("Omar Foods");
    await waitFor(() => expect(screen.getByLabelText(/Country/)).toHaveValue("United Arab Emirates"));
  });

  it("ac2_the_leads_email_and_phone_become_the_first_contact", async () => {
    const onCreated = vi.fn();
    render(<NewPartyDrawer open onClose={vi.fn()} initialName="Omar Foods" initial={{ email: "omar@synthetic.example", phone: "+971 50 123 4567", country: "AE", contactName: "Omar Synthetic" }} onCreated={onCreated} />, { wrapper: Providers });
    await screen.findByLabelText(/Legal name/);
    await submit();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const contacts = await partiesApi.listContacts(onCreated.mock.calls[0][0].id);
    expect(contacts).toEqual([expect.objectContaining({ name: "Omar Synthetic", email: "omar@synthetic.example", phone: "+971501234567", is_primary: true })]);
  });

  it("ac2_without_initial_the_form_starts_as_before", async () => {
    render(<NewPartyDrawer open onClose={vi.fn()} />, { wrapper: Providers });
    expect(await screen.findByLabelText(/Email domains/)).toHaveValue("");
    expect(screen.getByLabelText(/Country/)).toHaveValue("");
  });

  it("b1_a_free_mail_address_is_not_prefilled_as_a_domain_but_the_contact_keeps_it", async () => {
    const onCreated = vi.fn();
    render(<NewPartyDrawer open onClose={vi.fn()} initialName="Gmail Buyer" initial={{ email: "Omar@Gmail.com", country: "AE", contactName: "Omar" }} onCreated={onCreated} />, { wrapper: Providers });
    expect(await screen.findByLabelText(/Email domains/)).toHaveValue("");
    await submit();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const party = onCreated.mock.calls[0][0];
    expect(party.email_domains).toEqual([]);
    expect(await partiesApi.listContacts(party.id)).toEqual([expect.objectContaining({ email: "omar@gmail.com" })]);
  });

  it("s1_a_failed_contact_save_still_hands_over_the_party_and_warns", async () => {
    const onCreated = vi.fn();
    vi.spyOn(partiesApi, "addContact").mockRejectedValueOnce(new Error("boom"));
    render(<NewPartyDrawer open onClose={vi.fn()} initialName="Warn Traders" initial={{ email: "a@warn.example", country: "AE" }} onCreated={onCreated} />, { wrapper: Providers });
    await waitForForm();
    await submit();
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/weren't saved as a contact/)).toBeTruthy();
    vi.restoreAllMocks();
  });

  it("s1_a_bad_email_with_a_good_phone_still_saves_the_phone_and_says_so", async () => {
    const onCreated = vi.fn();
    render(<NewPartyDrawer open onClose={vi.fn()} initialName="Phone Only" initial={{ email: "omar@host", phone: "+971501234567", country: "AE", contactName: "Omar" }} onCreated={onCreated} />, { wrapper: Providers });
    await waitForForm();
    await submit();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const contacts = await partiesApi.listContacts(onCreated.mock.calls[0][0].id);
    expect(contacts).toEqual([expect.objectContaining({ email: null, phone: "+971501234567" })]);
    expect(await screen.findByText(/isn't in a valid format/)).toBeTruthy();
  });

  it("s2_common_phone_formats_are_tidied_and_an_unusable_one_is_reported", async () => {
    for (const [raw, want] of [["00971 50 123 4567", "+971501234567"], ["+971.50.123.4567", "+971501234567"]] as const) {
      const onCreated = vi.fn();
      const view = render(<NewPartyDrawer open onClose={vi.fn()} initialName={`Fmt ${raw}`} initial={{ phone: raw, country: "AE" }} onCreated={onCreated} />, { wrapper: Providers });
      await waitForForm();
      await submit();
      await waitFor(() => expect(onCreated).toHaveBeenCalled());
      expect(await partiesApi.listContacts(onCreated.mock.calls[0][0].id)).toEqual([expect.objectContaining({ phone: want })]);
      view.unmount();
    }
    render(<NewPartyDrawer open onClose={vi.fn()} initialName="National Only" initial={{ phone: "050 123 4567", country: "AE" }} onCreated={vi.fn()} />, { wrapper: Providers });
    await waitForForm();
    await submit();
    expect(await screen.findByText(/isn't in a valid format/)).toBeTruthy();
  });

  it("s3_the_cached_party_detail_lists_the_new_contact", async () => {
    const onCreated = vi.fn();
    const qcRef: { current: import("@tanstack/react-query").QueryClient | null } = { current: null };
    function Probe() {
      qcRef.current = useQueryClient();
      return null;
    }
    render(
      <>
        <Probe />
        <NewPartyDrawer open onClose={vi.fn()} initialName="Cache Traders" initial={{ email: "x@cache.example", country: "AE", contactName: "Xavier" }} onCreated={onCreated} />
      </>,
      { wrapper: Providers },
    );
    await waitForForm();
    await submit();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const id = onCreated.mock.calls[0][0].id as string;
    await waitFor(() => expect((qcRef.current!.getQueryData(partiesKeys.detail(id)) as { contacts: { name: string }[] }).contacts.map((c) => c.name)).toEqual(["Xavier"]));
  });

  it("s5_callback_mode_offers_no_add_another", async () => {
    const { unmount } = render(<NewPartyDrawer open onClose={vi.fn()} onCreated={vi.fn()} />, { wrapper: Providers });
    await waitForForm();
    expect(screen.queryByRole("button", { name: /another/i })).toBeNull();
    unmount();
    render(<NewPartyDrawer open onClose={vi.fn()} />, { wrapper: Providers });
    await waitForForm();
    expect(screen.getByRole("button", { name: /another/i })).toBeTruthy();
  });
});
