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
import { partiesApi, resetPartiesMock } from "@/lib/api/parties";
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
const submit = () => fireEvent.click(screen.getAllByRole("button", { name: "Add party" }).at(-1)!);

describe("NewPartyDrawer onCreated and initial values (#434)", () => {
  it("ac1_without_a_callback_it_opens_the_new_party", async () => {
    const onClose = vi.fn();
    render(<NewPartyDrawer open onClose={onClose} initialName="Plain Traders Ltd" initial={{ country: "AE" }} />, { wrapper: Providers });
    await screen.findByLabelText(/Legal name/);
    submit();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await list()).find((p) => p.legal_name === "Plain Traders Ltd")!;
    expect(push).toHaveBeenCalledWith(`/parties/${made.id}`);
  });

  it("ac1_with_a_callback_it_does_not_navigate_and_hands_over_the_party", async () => {
    const onClose = vi.fn();
    const onCreated = vi.fn();
    render(<NewPartyDrawer open onClose={onClose} initialName="Callback Traders Ltd" initial={{ country: "AE" }} onCreated={onCreated} />, { wrapper: Providers });
    await screen.findByLabelText(/Legal name/);
    submit();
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
    // A chosen country shows the picker's Clear button; the creation test above proves the value (AE) is submitted.
    expect(within(screen.getByLabelText(/Country/).parentElement!).getByRole("button", { name: "Clear" })).toBeTruthy();
  });

  it("ac2_the_leads_email_and_phone_become_the_first_contact", async () => {
    const onCreated = vi.fn();
    render(<NewPartyDrawer open onClose={vi.fn()} initialName="Omar Foods" initial={{ email: "omar@synthetic.example", phone: "+971 50 123 4567", country: "AE", contactName: "Omar Synthetic" }} onCreated={onCreated} />, { wrapper: Providers });
    await screen.findByLabelText(/Legal name/);
    submit();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const contacts = await partiesApi.listContacts(onCreated.mock.calls[0][0].id);
    expect(contacts).toEqual([expect.objectContaining({ name: "Omar Synthetic", email: "omar@synthetic.example", phone: "+971501234567", is_primary: true })]);
  });

  it("ac2_without_initial_the_form_starts_as_before", async () => {
    render(<NewPartyDrawer open onClose={vi.fn()} />, { wrapper: Providers });
    expect(await screen.findByLabelText(/Email domains/)).toHaveValue("");
    expect(within(screen.getByLabelText(/Country/).parentElement!).queryByRole("button", { name: "Clear" })).toBeNull();
  });
});
