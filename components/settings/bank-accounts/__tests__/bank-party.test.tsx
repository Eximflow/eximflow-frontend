import "@/components/ui/__tests__/helpers";
import { render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { bankAccountsMock } from "@/lib/api/bank-accounts";
import { partiesApi, resetPartiesMock } from "@/lib/api/parties";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";

// #367 SET-04: the bank (for chasing payment advice) on a company account.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/settings/bank-accounts" }));

const { BankAccountsScreen } = await import("../bank-accounts-screen");
const { useBankFields } = await import("../fields");

const LABEL = "Bank (for chasing payment advice)";

function renderScreen() {
  return render(
    <Providers>
      <BankAccountsScreen />
    </Providers>,
  );
}

beforeEach(() => {
  resetSetupMocks();
  resetPartiesMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

async function openEdit(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(await screen.findByRole("button", { name: `Actions for ${label}` }));
  await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
  return await screen.findByRole("dialog");
}

async function seedBank(name = "Harbour Trade Bank", roles: ("bank" | "customer")[] = ["bank"]) {
  return partiesApi.create({ legal_name: name, country: "SG", roles });
}

describe("bank link on SET-04 (#367)", () => {
  it("ac1_edit_sends_the_chosen_bank_and_create_sends_it_too", async () => {
    const bank = await seedBank();
    const user = userEvent.setup();
    const update = vi.spyOn(bankAccountsMock, "update");
    renderScreen();
    const dialog = await openEdit(user, "HDFC EEFC (USD)");
    await user.click(within(dialog).getByRole("combobox", { name: new RegExp(LABEL.replace(/[()]/g, "\\$&")) }));
    await user.click(await screen.findByRole("option", { name: /Harbour Trade Bank/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1]).toMatchObject({ bank_party_id: bank.id });
    // Nothing else changed: the patch carries only the link.
    expect(update.mock.calls[0][1]).not.toHaveProperty("label");
    expect(update.mock.calls[0][1]).not.toHaveProperty("bank_name");
    // The card names the linked bank.
    expect(await screen.findByText("Harbour Trade Bank")).toBeTruthy();
  });

  async function fillNewAccount(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("button", { name: "Add bank account" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Account name/), "Standard Chartered (KES)");
    await user.type(within(dialog).getByRole("textbox", { name: /^Bank\s*\*?$/ }), "Standard Chartered Kenya");
    await user.type(within(dialog).getByLabelText(/^Account holder/), "Meridian Exports Ltd");
    await user.type(within(dialog).getByLabelText(/^Account number/), "0102030045670");
    return dialog;
  }

  it("s3_create_sends_bank_party_id_when_chosen_and_omits_the_key_when_not", async () => {
    const bank = await seedBank();
    const user = userEvent.setup();
    const create = vi.spyOn(bankAccountsMock, "create");
    renderScreen();
    // Not chosen: the key is absent.
    let dialog = await fillNewAccount(user);
    await user.click(within(dialog).getByRole("button", { name: "Add account" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).not.toHaveProperty("bank_party_id");
    // Chosen: the id is sent.
    dialog = await fillNewAccount(user);
    await user.click(within(dialog).getByRole("combobox", { name: new RegExp(LABEL.replace(/[()]/g, "\\$&")) }));
    await user.click(await screen.findByRole("option", { name: /Harbour Trade Bank/ }));
    await user.click(within(dialog).getByRole("button", { name: "Add account" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[1][0]).toMatchObject({ bank_party_id: bank.id });
  });

  it("s3_a_422_on_create_shows_on_the_field", async () => {
    const user = userEvent.setup();
    const customer = await seedBank("Buyer Importers GmbH", ["customer"]);
    vi.spyOn(bankAccountsMock, "create").mockRejectedValueOnce(await rejection("bank_party_role", customer.id));
    renderScreen();
    const dialog = await fillNewAccount(user);
    await user.click(within(dialog).getByRole("button", { name: "Add account" }));
    expect(await within(dialog).findByText("Choose a party with the Bank role.")).toBeTruthy();
  });

  it("s6_onboarding_has_no_bank_picker_and_settings_has", () => {
    const names = (opts?: { bankParty?: boolean }) => renderHook(() => useBankFields(opts), { wrapper: Providers }).result.current.map((f) => f.name);
    expect(names()).toContain("bank_party_id");
    expect(names({ bankParty: false })).not.toContain("bank_party_id");
    expect(names({ bankParty: false })).toContain("is_default");
  });

  it("ac1_an_unchanged_link_is_not_sent_and_clearing_sends_null", async () => {
    const bank = await seedBank();
    const [first] = (await bankAccountsMock.list()).items;
    await bankAccountsMock.update(first.id, { bank_party_id: bank.id }, `W/"${first.version}"`);
    const user = userEvent.setup();
    const update = vi.spyOn(bankAccountsMock, "update");
    renderScreen();
    const dialog = await openEdit(user, first.label);
    await user.clear(within(dialog).getByLabelText(/^Account name/));
    await user.type(within(dialog).getByLabelText(/^Account name/), "Renamed account");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1]).toEqual({ label: "Renamed account" });
    // Now clear the link.
    const dialog2 = await openEdit(user, "Renamed account");
    await within(dialog2).findByRole("combobox", { name: new RegExp(LABEL.replace(/[()]/g, "\\$&")) });
    await user.click(within(dialog2).getAllByRole("button", { name: "Clear" }).at(-1)!); // the bank is the last picker of the form
    await user.click(within(dialog2).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1][1]).toEqual({ bank_party_id: null });
  });

  it("ac2_only_bank_parties_are_offered_and_an_inline_party_gets_the_bank_role", async () => {
    await seedBank();
    await seedBank("Buyer Importers GmbH", ["customer"]);
    const user = userEvent.setup();
    renderScreen();
    const dialog = await openEdit(user, "HDFC EEFC (USD)");
    await user.click(within(dialog).getByRole("combobox", { name: new RegExp(LABEL.replace(/[()]/g, "\\$&")) }));
    expect(await screen.findByRole("option", { name: /Harbour Trade Bank/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Buyer Importers/ })).toBeNull();
    await user.keyboard("Lakeside Co-operative Bank");
    await user.click(await screen.findByRole("option", { name: /Lakeside Co-operative Bank/ }));
    const create = await screen.findByRole("dialog", { name: "New party" });
    // The role is fixed to Bank: no role choice is shown.
    expect(within(create).queryByText("Role")).toBeNull();
    await user.click(within(create).getByRole("combobox", { name: /Country/ }));
    await user.click(await screen.findByRole("option", { name: /Singapore/ }));
    await user.click(within(create).getByRole("button", { name: /Lakeside Co-operative Bank/ }));
    await waitFor(async () => expect((await partiesApi.list({ q: "Lakeside" })).items).toHaveLength(1));
    expect((await partiesApi.list({ q: "Lakeside" })).items[0].roles).toEqual(["bank"]);
  });

  it("ac3_both_422s_show_on_the_field", async () => {
    const customer = await seedBank("Buyer Importers GmbH", ["customer"]);
    const user = userEvent.setup();
    renderScreen();
    const dialog = await openEdit(user, "HDFC EEFC (USD)");
    // The picker offers banks only, so make the server say what a stale or hand-made request would get.
    for (const code of ["bank_party_role", "bank_party_not_found"]) {
      vi.spyOn(bankAccountsMock, "update").mockRejectedValueOnce(Object.assign(await rejection(code, customer.id), {}));
      await user.click(within(dialog).getByLabelText(/^Account name/));
      await user.type(within(dialog).getByLabelText(/^Account name/), "x");
      await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
      expect(await within(dialog).findByText("Choose a party with the Bank role.")).toBeTruthy();
    }
  });

  it("ac4_the_card_shows_the_bank_name_and_a_reader_cannot_edit", async () => {
    const bank = await seedBank("Harbour Trade Bank");
    const [first] = (await bankAccountsMock.list()).items;
    await bankAccountsMock.update(first.id, { bank_party_id: bank.id }, `W/"${first.version}"`);
    setCurrentDemo("demo_viewer");
    renderScreen();
    expect(await screen.findByText("Harbour Trade Bank")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add bank account" })).toBeNull();
  });
});

/** The ApiError a stale link would get from the backend (422 + details.code). */
async function rejection(code: string, id: string) {
  const { apiErrorFrom } = await import("@/lib/api/core/errors");
  return apiErrorFrom({ title: "Unprocessable", status: 422, detail: code, details: { code, field: "bank_party_id", id }, errors: null });
}
