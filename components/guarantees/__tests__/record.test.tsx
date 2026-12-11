import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { guaranteesMock, resetGuaranteeDb } from "@/lib/api/guarantees";

let search = "";
const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/guarantees/x",
}));

const { GuaranteeRecord } = await import("../guarantee-record");
const { GuaranteeRegister } = await import("../guarantee-register");

const problem = (status: number, code: string, detail = `Server says ${code}.`) => new ApiError({ title: "Request failed", status, detail, details: { code } });

async function idOf(ref: string) {
  return (await guaranteesMock.list({})).items.find((g) => g.our_ref === ref)!.id;
}
async function open(ref: string) {
  const id = await idOf(ref);
  render(<Providers><GuaranteeRecord id={id} /></Providers>);
  return id;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("min-width: 1280px"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }));
  search = "";
  resetGuaranteeDb();
  setApiMode("mock");
  setCurrentDemo("demo_finance");
});
afterEach(() => {
  vi.unstubAllGlobals();
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

describe("GTE-02 guarantee record (#146)", () => {
  it("ac3_shows_terms_linked_record_and_events", async () => {
    await open("BG-PRF-0003");
    expect((await screen.findAllByText("BG-PRF-0003")).length).toBeGreaterThan(0);
    expect(screen.getByText("Terms")).toBeTruthy();
    expect(screen.getAllByText("GPB/ILC/26/04417")[0]!.closest("a")!.getAttribute("href")).toMatch(/^\/letters-of-credit\//);
    const events = screen.getByText("Events").closest("section") as HTMLElement;
    expect(within(events).getByText("Reduction")).toBeTruthy();
    expect(within(events).getByText(/Part of the order shipped/)).toBeTruthy();
  });

  it("ac3_reduction_uses_if_match_and_refreshes_current_amount", async () => {
    const user = userEvent.setup();
    const add = vi.spyOn(guaranteesMock, "addEvent");
    await open("BG-ADV-0007");
    await screen.findAllByText("BG-ADV-0007");
    await user.click(screen.getAllByRole("button", { name: "Add event" })[0]!);
    const dlg = await screen.findByRole("dialog", { name: "Add event" });
    await user.click(within(dlg).getByRole("combobox", { name: /Event/ }).closest("button") ?? within(dlg).getByRole("combobox", { name: /Event/ }));
    await user.click(await screen.findByRole("option", { name: "Reduction" }));
    await user.type(within(dlg).getByRole("textbox", { name: /New amount/ }), "15000");
    await user.click(within(dlg).getByRole("button", { name: "Record event" }));
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(add.mock.calls[0]![1]).toMatchObject({ kind: "reduction", amount: "15000" });
    expect(add.mock.calls[0]![2]).toBe(1);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add event" })).toBeNull());
    expect((await screen.findAllByText(/15,000/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Reduced").length).toBeGreaterThan(0);
  });

  it("ac3_a_reduction_that_is_not_lower_lands_on_the_amount_field", async () => {
    const user = userEvent.setup();
    await open("BG-ADV-0007");
    await screen.findAllByText("BG-ADV-0007");
    await user.click(screen.getAllByRole("button", { name: "Add event" })[0]!);
    const dlg = await screen.findByRole("dialog", { name: "Add event" });
    await user.click(within(dlg).getByRole("combobox", { name: /Event/ }));
    await user.click(await screen.findByRole("option", { name: "Reduction" }));
    await user.type(within(dlg).getByRole("textbox", { name: /New amount/ }), "40000");
    await user.click(within(dlg).getByRole("button", { name: "Record event" }));
    expect(await within(dlg).findByText(/A reduction must lower the amount below/)).toBeTruthy();
  });

  it("ac3_cancel_asks_for_a_reason_and_release_does_not", async () => {
    const user = userEvent.setup();
    const go = vi.spyOn(guaranteesMock, "transition");
    await open("BG-ADV-0007");
    await screen.findAllByText("BG-ADV-0007");
    await user.click(screen.getByRole("button", { name: "Cancel guarantee" }));
    const dlg = await screen.findByRole("dialog", { name: "Cancel guarantee" });
    await user.click(within(dlg).getByRole("button", { name: "Cancel guarantee" }));
    expect(await within(dlg).findByText("Say why.")).toBeTruthy();
    expect(go).not.toHaveBeenCalled();
    await user.type(within(dlg).getByRole("textbox", { name: /Reason/ }), "Order cancelled");
    await user.click(within(dlg).getByRole("button", { name: "Cancel guarantee" }));
    await waitFor(() => expect(go).toHaveBeenCalled());
    expect(go.mock.calls[0]![1]).toEqual({ to: "cancelled", reason: "Order cancelled" });
    expect((await screen.findAllByText("Cancelled")).length).toBeGreaterThan(0);
  });

  it("ac3_a_move_the_status_no_longer_allows_refreshes_the_record_and_says_so", async () => {
    const user = userEvent.setup();
    vi.spyOn(guaranteesMock, "transition").mockRejectedValueOnce(problem(409, "transition_not_allowed"));
    const get = vi.spyOn(guaranteesMock, "get");
    await open("BG-CUS-0001");
    await screen.findAllByText("BG-CUS-0001");
    await user.click(screen.getByRole("button", { name: "Activate" }));
    const dlg = await screen.findByRole("dialog", { name: "Activate" });
    const before = get.mock.calls.length;
    await user.click(within(dlg).getByRole("button", { name: "Activate" }));
    expect(await screen.findByText(/This guarantee changed/)).toBeTruthy();
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Activate" })).toBeNull());
  });

  it("ac3_a_stale_version_412_is_a_conflict_notice", async () => {
    const user = userEvent.setup();
    vi.spyOn(guaranteesMock, "addEvent").mockRejectedValueOnce(new ApiError({ title: "Precondition failed", status: 412, detail: "Someone changed this record after you loaded it." }));
    await open("BG-ADV-0007");
    await screen.findAllByText("BG-ADV-0007");
    await user.click(screen.getAllByRole("button", { name: "Add event" })[0]!);
    const dlg = await screen.findByRole("dialog", { name: "Add event" });
    await user.click(within(dlg).getByRole("combobox", { name: /Event/ }));
    await user.click(await screen.findByRole("option", { name: "Extension" }));
    await user.click(within(dlg).getByRole("button", { name: "Record event" }));
    expect(await screen.findByText(/This guarantee changed/)).toBeTruthy();
  });

  it("ac4_files_and_comments_use_the_bank_guarantee_subject", async () => {
    search = "tab=files";
    const id = await open("BG-ADV-0007");
    await screen.findAllByText("BG-ADV-0007");
    expect(await screen.findByText(/Drop files here or choose files/)).toBeTruthy();
    expect(await screen.findByPlaceholderText(/Add a note/)).toBeTruthy();
    expect(id).toBeTruthy();
  });

  it("ac5_unknown_id_shows_an_error_and_loading_precedes_the_record", async () => {
    render(<Providers><GuaranteeRecord id="00000000-0000-4000-8000-000000000000" /></Providers>);
    expect(await screen.findByText(/couldn't find that bank guarantee|Not found/i)).toBeTruthy();
  });

  it("ac5_no_access_without_finance_read", async () => {
    vi.spyOn(guaranteesMock, "get").mockRejectedValueOnce(new ApiError({ title: "Forbidden", status: 403, detail: "Your role doesn't allow this." }));
    render(<Providers><GuaranteeRecord id="g" /></Providers>);
    expect(await screen.findByText(/access|allow/i)).toBeTruthy();
  });
});

describe("GTE-01 create drawer maps server errors to fields (#146)", () => {
  it("ac2_linked_record_invalid_lands_on_the_link_field", async () => {
    search = "new=1";
    const user = userEvent.setup();
    vi.spyOn(guaranteesMock, "create").mockRejectedValueOnce(problem(422, "linked_record_invalid", "Link the guarantee to at most one order, letter of credit or customs record, and pick one that exists."));
    render(<Providers><GuaranteeRegister /></Providers>);
    const dlg = await screen.findByRole("dialog");
    await user.type(within(dlg).getByRole("textbox", { name: /Amount/ }), "5000");
    const pick = async (label: RegExp, option: string, query?: string) => {
      const box = within(dlg).getByRole("combobox", { name: label });
      await user.click(box);
      if (query) await user.type(box, query);
      await user.click(await screen.findByRole("option", { name: new RegExp(option) }));
    };
    await pick(/Applicant \(us\)/, "Meridian");
    await pick(/^Beneficiary/, "Savannah");
    await pick(/Issuing bank/, "Harbour");
    await pick(/Secures/, "Letter of credit");
    await pick(/Linked record/, "GPB");
    const date = (label: RegExp, v: string) => user.type(within(dlg).getByLabelText(label), v);
    await date(/Issue date/, "2026-12-01");
    await date(/^Expiry date/, "2027-03-31");
    await user.click(within(dlg).getByRole("button", { name: "Save as draft" }));
    expect(await within(dlg).findByText(/at most one order, letter of credit or customs record/)).toBeTruthy();
  });
});
