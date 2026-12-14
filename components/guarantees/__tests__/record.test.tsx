import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { callOp } from "@/lib/api/core/ops";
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
  it("keeps guarantee expiry and claim deadlines as calendar dates", async () => {
    await open("BG-PRF-0003");
    await screen.findAllByText("BG-PRF-0003");
    const deadlines = screen.getByText("Next deadlines").closest("section")!;
    const dates = Array.from(deadlines.querySelectorAll("time"), (node) => node.dateTime);
    expect(dates.length).toBeGreaterThan(0);
    for (const date of dates) expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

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
    const user = userEvent.setup();
    const id = await open("BG-ADV-0007");
    await screen.findAllByText("BG-ADV-0007");
    expect(await screen.findByText(/Drop files here or choose files/)).toBeTruthy();
    const box = await screen.findByPlaceholderText(/Add a note/);
    await user.type(box, "Bank asked for the signed draft");
    await user.click(screen.getByRole("button", { name: "Post" }));
    const forSubject = async (subject_id: string) => ((await callOp("list_comments", { query: { subject_type: "bank_guarantee", subject_id } })) as { items: { body: string; subject_type: string; subject_id: string }[] }).items;
    await waitFor(async () => expect(await forSubject(id)).toContainEqual(expect.objectContaining({ body: "Bank asked for the signed draft", subject_type: "bank_guarantee", subject_id: id })));
    expect((await forSubject(id)).every((c) => c.subject_type === "bank_guarantee" && c.subject_id === id)).toBe(true);
    const files = (await callOp("list_files", { query: { subject_type: "bank_guarantee", subject_id: id } })) as { items: unknown[] };
    expect(files.items.every((f) => (f as { subject_type: string; subject_id: string }).subject_type === "bank_guarantee" && (f as { subject_id: string }).subject_id === id)).toBe(true);
  });

  it("ac5_shows_loading_then_the_record", async () => {
    let release: () => void = () => {};
    const real = guaranteesMock.get;
    vi.spyOn(guaranteesMock, "get").mockImplementation((gid) => new Promise((resolve) => (release = () => resolve(real(gid)))));
    const id = await idOf("BG-ADV-0007");
    render(<Providers><GuaranteeRecord id={id} /></Providers>);
    expect(await screen.findByRole("status", { name: /loading/i })).toBeTruthy();
    expect(screen.queryByText("Terms")).toBeNull();
    release();
    expect(await screen.findByText("Terms")).toBeTruthy();
  });

  it("ac5_unknown_id_shows_the_not_found_message", async () => {
    render(<Providers><GuaranteeRecord id="00000000-0000-4000-8000-000000000000" /></Providers>);
    expect(await screen.findByText(/We couldn't find that bank guarantee/)).toBeTruthy();
  });

  it("ac5_no_access_without_finance_read", async () => {
    vi.spyOn(guaranteesMock, "get").mockRejectedValueOnce(new ApiError({ title: "Forbidden", status: 403, detail: "raw server detail that must not show" }));
    render(<Providers><GuaranteeRecord id="g" /></Providers>);
    expect(await screen.findByText(/You don't have access to this/i)).toBeTruthy();
    expect(screen.queryByText(/raw server detail/)).toBeNull();
  });
});

describe("GTE-01 create drawer maps server errors to fields (#146)", () => {
  async function fillDrawer(dates: { issue: string; expiry: string; claimEnd?: string }, withLink = true) {
    search = "new=1";
    const user = userEvent.setup();
    render(<Providers><GuaranteeRegister /></Providers>);
    const dlg = await screen.findByRole("dialog");
    await user.type(within(dlg).getByRole("textbox", { name: /Amount/ }), "5000");
    const pick = async (label: RegExp, option: string) => {
      await user.click(within(dlg).getByRole("combobox", { name: label }));
      await user.click(await screen.findByRole("option", { name: new RegExp(option) }));
    };
    await pick(/Applicant \(us\)/, "Synthetic Exports");
    await pick(/^Beneficiary/, "Savannah");
    await pick(/Issuing bank/, "Harbour");
    if (withLink) {
      await pick(/Secures/, "Letter of credit");
      await pick(/Linked record/, "GPB");
    }
    const date = (label: RegExp, v: string) => user.type(within(dlg).getByLabelText(label), v);
    await date(/Issue date/, dates.issue);
    await date(/^Expiry date/, dates.expiry);
    if (dates.claimEnd) await date(/Claim period ends/, dates.claimEnd);
    return { user, dlg };
  }

  it("ac2_linked_record_invalid_lands_on_the_link_field", async () => {
    vi.spyOn(guaranteesMock, "create").mockRejectedValueOnce(problem(422, "linked_record_invalid", "Link the guarantee to at most one order, letter of credit or customs record, and pick one that exists."));
    const { user, dlg } = await fillDrawer({ issue: "2026-12-01", expiry: "2027-03-31" });
    await user.click(within(dlg).getByRole("button", { name: "Save as draft" }));
    expect(await within(dlg).findByText(/at most one order, letter of credit or customs record/)).toBeTruthy();
  });

  it("ac2_claim_period_before_issue_lands_on_the_claim_period_field", async () => {
    vi.spyOn(guaranteesMock, "create").mockRejectedValueOnce(problem(422, "claim_period_before_issue", "The claim period can't end before the issue date."));
    const { user, dlg } = await fillDrawer({ issue: "2026-12-01", expiry: "2027-03-31", claimEnd: "2027-04-30" }, false);
    await user.click(within(dlg).getByRole("button", { name: "Save as draft" }));
    const msg = await within(dlg).findByText("The claim period can't end before the issue date.");
    const field = within(dlg).getByLabelText(/Claim period ends/).closest("[data-field], div")!.parentElement as HTMLElement;
    expect(field.contains(msg) || within(dlg).getByLabelText(/Claim period ends/).getAttribute("aria-describedby")?.includes(msg.id)).toBe(true);
  });

  it("ac2_an_expiry_before_the_issue_date_is_caught_in_the_form_before_any_request", async () => {
    const create = vi.spyOn(guaranteesMock, "create");
    const { user, dlg } = await fillDrawer({ issue: "2026-12-01", expiry: "2026-11-01" }, false);
    await user.click(within(dlg).getByRole("button", { name: "Save as draft" }));
    expect(await within(dlg).findByText("The expiry date can't be before the issue date.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("ac2_a_guarantee_saved_without_a_reference_says_so_in_the_toast", async () => {
    const { user, dlg } = await fillDrawer({ issue: "2026-12-01", expiry: "2027-03-31" }, false);
    await user.click(within(dlg).getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("Guarantee recorded")).toBeTruthy();
    expect(screen.queryByText(/Guarantee BG-/)).toBeNull();
  });
});

describe("GTE-02 edit a guarantee's terms (#429)", () => {
  async function openEdit(ref: string) {
    const user = userEvent.setup();
    const id = await open(ref);
    await screen.findAllByText(ref);
    await user.click(screen.getAllByRole("button", { name: "Edit terms" })[0]!);
    const dlg = await screen.findByRole("dialog", { name: "Edit terms" });
    return { user, dlg, id };
  }

  it("ac1_a_draft_edits_amount_and_dates_and_sends_only_what_changed_with_if_match", async () => {
    const update = vi.spyOn(guaranteesMock, "update");
    const { user, dlg, id } = await openEdit("BG-CUS-0001");
    const amount = within(dlg).getByRole("textbox", { name: /Amount/ });
    expect((amount as HTMLInputElement).disabled).toBe(false);
    expect((within(dlg).getByLabelText(/Issue date/) as HTMLInputElement).disabled).toBe(false);
    await user.clear(amount);
    await user.type(amount, "300000");
    const expiry = within(dlg).getByLabelText(/^Expiry date/);
    await user.clear(expiry);
    await user.type(expiry, "2030-01-31");
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]![0]).toBe(id);
    expect(update.mock.calls[0]![1]).toEqual({ amount: "300000", expiry_date: "2030-01-31" });
    expect(update.mock.calls[0]![2]).toBe(1);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit terms" })).toBeNull());
    expect((await screen.findAllByText(/3,00,000/)).length).toBeGreaterThan(0);
    expect(await screen.findByText("Guarantee updated")).toBeTruthy();
  });

  it("ac1_a_draft_can_change_its_linked_record", async () => {
    const update = vi.spyOn(guaranteesMock, "update");
    const { user, dlg } = await openEdit("BG-CUS-0001");
    await user.click(within(dlg).getByRole("combobox", { name: /Secures/ }));
    await user.click(await screen.findByRole("option", { name: "Letter of credit" }));
    await user.click(within(dlg).getByRole("combobox", { name: /Linked record/ }));
    await user.click(await screen.findByRole("option", { name: /GPB/ }));
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    const body = update.mock.calls[0]![1] as Record<string, unknown>;
    expect(body.customs_declaration_id).toBeNull();
    expect(body.lc_id).toBeTruthy();
    expect(Object.keys(body).sort()).toEqual(["customs_declaration_id", "lc_id"]);
  });

  it("ac2_an_active_guarantee_keeps_amount_currency_and_issue_date_read_only", async () => {
    const update = vi.spyOn(guaranteesMock, "update");
    const { user, dlg } = await openEdit("BG-ADV-0007");
    expect((within(dlg).getByRole("textbox", { name: /Amount/ }) as HTMLInputElement).disabled).toBe(true);
    expect((within(dlg).getByLabelText(/Issue date/) as HTMLInputElement).disabled).toBe(true);
    expect(within(dlg).getByText(/fixed once a guarantee is active/)).toBeTruthy();
    const expiry = within(dlg).getByLabelText(/^Expiry date/);
    await user.clear(expiry);
    await user.type(expiry, "2031-06-30");
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]![1]).toEqual({ expiry_date: "2031-06-30" });
  });

  it("ac1_a_server_field_error_lands_on_its_field_and_the_drawer_stays_open", async () => {
    vi.spyOn(guaranteesMock, "update").mockRejectedValueOnce(problem(422, "expiry_before_issue", "The expiry date can't be before the issue date."));
    const { user, dlg } = await openEdit("BG-CUS-0001");
    const expiry = within(dlg).getByLabelText(/^Expiry date/);
    await user.clear(expiry);
    await user.type(expiry, "2030-02-01");
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await within(dlg).findByText("The expiry date can't be before the issue date.")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Edit terms" })).toBeTruthy();
  });

  it("ac1_a_form_error_is_caught_before_any_request", async () => {
    const update = vi.spyOn(guaranteesMock, "update");
    const { user, dlg } = await openEdit("BG-CUS-0001");
    const expiry = within(dlg).getByLabelText(/^Expiry date/);
    await user.clear(expiry);
    await user.type(expiry, "2020-01-01");
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await within(dlg).findByText("The expiry date can't be before the issue date.")).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  it("ac3_a_412_conflict_refreshes_the_record_closes_the_drawer_and_says_so", async () => {
    vi.spyOn(guaranteesMock, "update").mockRejectedValueOnce(new ApiError({ title: "Precondition failed", status: 412, detail: "Someone changed this record after you loaded it." }));
    const get = vi.spyOn(guaranteesMock, "get");
    const { user, dlg } = await openEdit("BG-CUS-0001");
    const expiry = within(dlg).getByLabelText(/^Expiry date/);
    await user.clear(expiry);
    await user.type(expiry, "2030-01-31");
    const before = get.mock.calls.length;
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/This guarantee changed/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit terms" })).toBeNull());
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(before));
  });

  it("ac3_a_guarantee_that_is_no_longer_editable_is_a_conflict_notice_too", async () => {
    vi.spyOn(guaranteesMock, "update").mockRejectedValueOnce(problem(409, "not_editable"));
    const { user, dlg } = await openEdit("BG-CUS-0001");
    const expiry = within(dlg).getByLabelText(/^Expiry date/);
    await user.clear(expiry);
    await user.type(expiry, "2030-01-31");
    const get = vi.spyOn(guaranteesMock, "get");
    const before = get.mock.calls.length;
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/This guarantee changed/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit terms" })).toBeNull());
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(before));
  });

  it("ac1_other_statuses_cannot_be_edited_and_say_why", async () => {
    await open("BG-PAY-0009");
    await screen.findAllByText("BG-PAY-0009");
    const btn = screen.getAllByRole("button", { name: "Edit terms" })[0]!;
    expect((btn as HTMLButtonElement).disabled || btn.getAttribute("aria-disabled") === "true").toBe(true);
    expect(btn.getAttribute("aria-describedby")).toBe("guarantee-edit-blocked");
    expect(document.getElementById("guarantee-edit-blocked")?.textContent).toBe("Only draft and active guarantees can be edited.");
    expect(screen.getByText("Only draft and active guarantees can be edited.")).toBeTruthy();
  });

  it("b1_a_change_made_while_the_drawer_is_open_is_a_412_not_a_silent_overwrite", async () => {
    const update = vi.spyOn(guaranteesMock, "update");
    const { user, dlg, id } = await openEdit("BG-CUS-0001");
    // Someone else moves the expiry and the record refetches under the open drawer.
    await guaranteesMock.update(id, { expiry_date: "2032-05-05" }, 1);
    const get = vi.spyOn(guaranteesMock, "get");
    window.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(get).toHaveBeenCalled());
    const claim = within(dlg).getByLabelText(/Claim period ends/);
    await user.type(claim, "2033-01-31");
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/This guarantee changed/)).toBeTruthy();
    // It sent the version the drawer opened on and only what the person changed (the other expiry is not written back).
    const call = update.mock.calls.at(-1)!;
    expect(call[2]).toBe(1);
    expect(call[1]).toEqual({ claim_period_end: "2033-01-31" });
    expect(screen.queryByText("Guarantee updated")).toBeNull();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit terms" })).toBeNull());
  });

  it.each([
    ["linked_record_invalid", /Linked record/, "Pick a real record to link."],
    ["bank_not_found", /Issuing bank/, "We couldn't find that bank."],
    ["amount_precision", /Amount/, "USD amounts can't have that many decimal places."],
  ])("ac1_server_code_%s_lands_on_its_field", async (code, label, text) => {
    vi.spyOn(guaranteesMock, "update").mockRejectedValueOnce(problem(422, code, text));
    const { user, dlg } = await openEdit("BG-CUS-0001");
    const expiry = within(dlg).getByLabelText(/^Expiry date/);
    await user.clear(expiry);
    await user.type(expiry, "2030-01-31");
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    const msg = await within(dlg).findByText(text);
    expect(screen.getByRole("dialog", { name: "Edit terms" })).toBeTruthy();
    const field = within(dlg).getAllByLabelText(label)[0]!;
    expect(field.getAttribute("aria-describedby") ?? "").toContain(msg.id);
  });

  it("ac1_an_unmapped_server_code_shows_as_a_message_on_the_form", async () => {
    vi.spyOn(guaranteesMock, "update").mockRejectedValueOnce(problem(422, "something_new", "The bank refused that change."));
    const { user, dlg } = await openEdit("BG-CUS-0001");
    const expiry = within(dlg).getByLabelText(/^Expiry date/);
    await user.clear(expiry);
    await user.type(expiry, "2030-01-31");
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await within(dlg).findByText("The bank refused that change.")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Edit terms" })).toBeTruthy();
  });

  it("s3_a_party_error_lands_on_the_beneficiary_when_that_is_what_changed", async () => {
    vi.spyOn(guaranteesMock, "update").mockRejectedValueOnce(problem(422, "party_not_found", "We couldn't find that party in this workspace."));
    const { user, dlg } = await openEdit("BG-CUS-0001");
    await user.click(within(dlg).getByRole("combobox", { name: /^Beneficiary/ }));
    await user.click(await screen.findByRole("option", { name: /Savannah/ }));
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    const msg = await within(dlg).findByText("We couldn't find that party in this workspace.");
    expect(within(dlg).getByRole("combobox", { name: /^Beneficiary/ }).getAttribute("aria-describedby") ?? "").toContain(msg.id);
    expect(within(dlg).getByRole("combobox", { name: /^Applicant/ }).getAttribute("aria-describedby") ?? "").not.toContain(msg.id);
  });

  it("n2_switching_the_link_type_away_and_back_restores_the_original_link", async () => {
    const update = vi.spyOn(guaranteesMock, "update");
    const { user, dlg } = await openEdit("BG-CUS-0001");
    const linked = () => (within(dlg).getByRole("combobox", { name: /Linked record/ }) as HTMLInputElement).value;
    const original = linked();
    expect(original).toBeTruthy();
    await user.click(within(dlg).getByRole("combobox", { name: /Secures/ }));
    await user.click(await screen.findByRole("option", { name: "Letter of credit" }));
    expect(linked()).toBe("");
    await user.click(within(dlg).getByRole("combobox", { name: /Secures/ }));
    await user.click(await screen.findByRole("option", { name: "Customs declaration" }));
    expect(linked()).toBe(original);
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit terms" })).toBeNull());
    expect(update).not.toHaveBeenCalled();
  });

  it("s5_a_role_without_finance_write_sees_no_edit_terms", async () => {
    const id = await idOf("BG-CUS-0001");
    vi.spyOn(guaranteesMock, "get").mockResolvedValueOnce(await guaranteesMock.get(id));
    setCurrentDemo("demo_sales");
    render(<Providers><GuaranteeRecord id={id} /></Providers>);
    await screen.findAllByText("BG-CUS-0001");
    expect(screen.queryByRole("button", { name: "Edit terms" })).toBeNull();
  });

});
