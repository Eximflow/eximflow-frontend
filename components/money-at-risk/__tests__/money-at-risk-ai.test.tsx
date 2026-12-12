import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import type { MoneyAtRisk, MoneyAtRiskDraftBody, MoneyAtRiskOrder } from "@/lib/api/money-at-risk";
import { moneyAtRiskFixture } from "@/lib/api/money-at-risk/fixtures";
import { moneyAtRiskMock, registerMoneyAtRiskMockOps, resetMoneyAtRiskMock } from "@/lib/api/money-at-risk/mock";
import { problem } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { MoneyAtRiskScreen } from "../money-at-risk-screen";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ replace: nav.replace, push: nav.push }),
  usePathname: () => "/money-at-risk",
}));

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

const listed: MoneyAtRiskOrder[] = [];
const drafted: { key: string; body: MoneyAtRiskDraftBody }[] = [];
let listAnswer: (order: MoneyAtRiskOrder) => MoneyAtRisk = (o) => moneyAtRiskFixture([], undefined, o);

function install() {
  defineMockOp("money_at_risk", ({ query }) => {
    listed.push(query?.order ?? "default");
    return listAnswer(query?.order ?? "default");
  });
  defineMockOp("draft_money_at_risk", ({ path, body }) => {
    drafted.push({ key: path!.item_key, body: body! });
    return moneyAtRiskMock.draft(path!.item_key, body!);
  });
}

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  nav.params = new URLSearchParams();
  nav.replace.mockReset();
  nav.push.mockReset();
  listed.length = 0;
  drafted.length = 0;
  listAnswer = (o) => moneyAtRiskFixture([], undefined, o);
  install();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  resetMockGates();
  resetMoneyAtRiskMock();
  registerMoneyAtRiskMockOps();
});

const rows = () => [...document.querySelectorAll("[data-risk-row]")] as HTMLElement[];
const row = (kind: string) => document.querySelector(`[data-risk-row][data-kind="${kind}"]`) as HTMLElement;
const open = async (kind: string) => {
  await screen.findByRole("heading", { name: "Rates used" });
  fireEvent.click(within(row(kind)).getByRole("button", { name: "Draft next step" }));
  return screen.findByRole("dialog");
};
const submit = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Draft for approval" }));

describe("Money at risk: AI order and drafting", () => {
  it("ac1_ai_order_and_sentences", async () => {
    const view = renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    // The default order first; the control and the AI sentences are there because the server ranked and the feature is on.
    expect(listed[0]).toBe("default");
    const toggle = await screen.findByRole("tablist", { name: "Order" });
    expect(within(toggle).getByRole("tab", { name: "Largest amount first" })).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector("[data-ranked-by]")).toBeNull();
    // The deterministic sentence stays; the AI sentence sits under it, marked as the AI's.
    const claimed = row("incentive_not_credited");
    const line = moneyAtRiskFixture().items.find((i) => i.kind === "incentive_not_credited")!;
    expect(within(claimed).getByText(line.explanation)).toBeInTheDocument();
    const sentence = claimed.querySelector("[data-ai-sentence]") as HTMLElement;
    expect(sentence.textContent).toBe(line.ai_explanation);
    expect(sentence.querySelector("[data-ai-mark]")).not.toBeNull();
    expect(sentence.previousElementSibling?.textContent).toBe(line.explanation);
    // An item the AI did not rank has no AI sentence.
    expect(row("bank_overcharge").querySelector("[data-ai-sentence]")).toBeNull();

    // Picking the AI's order puts it in the URL; with the URL set the list op is called with order=ai.
    fireEvent.click(within(toggle).getByRole("tab", { name: "Most important first" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?order=ai", { scroll: false });
    nav.params = new URLSearchParams("order=ai");
    view.rerender(<MoneyAtRiskScreen />);
    await waitFor(() => expect(listed).toContain("ai"));
    await waitFor(() => expect(rows()[0].getAttribute("data-risk-row")).toBe(moneyAtRiskFixture([], undefined, "ai").items[0].key));
    expect(rows().map((r) => r.getAttribute("data-risk-row"))).toEqual(moneyAtRiskFixture([], undefined, "ai").items.map((i) => i.key));
    const ranked = document.querySelector("[data-ranked-by]") as HTMLElement;
    expect(ranked.textContent).toMatch(/^Ranked by AI /);
    expect(ranked.querySelector("[data-ai-mark]")).not.toBeNull();
    expect(screen.getByRole("tab", { name: "Most important first" })).toHaveAttribute("aria-selected", "true");
    // Back to the default order drops the parameter and keeps the kind filter.
    nav.params = new URLSearchParams("order=ai&kind=scrip_expiring");
    view.rerender(<MoneyAtRiskScreen />);
    fireEvent.click(await screen.findByRole("tab", { name: "Largest amount first" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/money-at-risk?kind=scrip_expiring", { scroll: false });
    expect(document.body.textContent).not.toMatch(/agent/i);
  });

  it("ac2_draft_goes_to_approvals", async () => {
    renderWithProviders(<MoneyAtRiskScreen />);
    const dialog = await open("incentive_unclaimed");
    const line = moneyAtRiskFixture().items.find((i) => i.kind === "incentive_unclaimed")!;
    // Nothing is sent; the dialog says so, and the primary button is the approval one.
    expect(within(dialog).getByText(/nothing is sent until someone approves it/i)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Note for the message/ }), { target: { value: "Please confirm by Friday" } });
    expect(within(dialog).getByText("24 of 500 characters")).toBeInTheDocument();
    submit(dialog);
    await waitFor(() => expect(drafted).toHaveLength(1));
    // The party is prefilled from suggested_party_id; the contact is left to the server; the channel is the chosen one.
    expect(drafted[0]).toEqual({ key: line.key, body: { party_id: line.suggested_party_id, contact_id: null, channel: "email", note: "Please confirm by Friday" } });
    // The toast offers Approvals with the new approval's id and says it is waiting, never "sent".
    const toast = await screen.findByText("Draft waiting in Approvals", { selector: "div.font-medium" });
    expect(toast.parentElement!.textContent).toContain("Suggested by AI");
    fireEvent.click(within(toast.closest("[role=status]") as HTMLElement).getByRole("button", { name: "Open" }));
    const approvalId = nav.push.mock.calls[0][0] as string;
    expect(approvalId).toMatch(/^\/approvals\?id=[0-9a-f-]{36}$/);
    // The row keeps a link to it, with the AI mark because the AI wrote it.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const made = row("incentive_unclaimed").querySelector("[data-draft-made]") as HTMLElement;
    expect(within(made).getByRole("link", { name: "Draft waiting in Approvals" })).toHaveAttribute("href", approvalId);
    expect(made.querySelector("[data-ai-mark]")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/\bsent to\b|agent/i);
  });

  it("ac3_draft_errors_and_permission", async () => {
    renderWithProviders(<MoneyAtRiskScreen />);
    // 422 no_contact: inline on the contact, the dialog stays open.
    let dialog = await open("incentive_unclaimed");
    fireEvent.click(within(dialog).getByRole("tab", { name: "WhatsApp" }));
    submit(dialog);
    expect(await within(dialog).findByText("This party has no WhatsApp contact")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // 422 party: inline on the recipient.
    defineMockOp("draft_money_at_risk", () => {
      throw problem(422, "Archived", { code: "party_unavailable" });
    });
    fireEvent.click(within(dialog).getByRole("tab", { name: "Email" }));
    submit(dialog);
    expect(await within(dialog).findByText("This party can't be used for a draft. Choose another one.")).toBeInTheDocument();
    // 403: the permission text.
    defineMockOp("draft_money_at_risk", () => {
      throw problem(403, "Forbidden", { code: "permission_denied" });
    });
    submit(dialog);
    expect(await within(dialog).findByText(/You need permission to edit finance records/)).toBeInTheDocument();
    // 404 item_not_found: the dialog closes, a toast says so, and the list is fetched again.
    defineMockOp("draft_money_at_risk", () => {
      throw problem(404, "Gone", { code: "item_not_found" });
    });
    const before = listed.length;
    submit(dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("This item is no longer at risk")).toBeInTheDocument();
    await waitFor(() => expect(listed.length).toBeGreaterThan(before));
    // No recipient suggested: the picker is empty and the button waits for a party.
    dialog = await open("scrip_expiring");
    expect(within(dialog).getByRole("button", { name: "Draft for approval" })).toBeDisabled();
  });

  it("ac2_contact_and_channel: only contacts with an address on the channel are offered; the party's preferred channel is the start", async () => {
    renderWithProviders(<MoneyAtRiskScreen />);
    // Rheinfeld has two contacts, both with email and none with WhatsApp.
    let dialog = await open("lc_presentation_closing");
    const contact = await within(dialog).findByRole("combobox", { name: /Contact/ });
    await waitFor(() => expect(within(dialog).getByRole("tab", { name: "Email" })).toHaveAttribute("aria-selected", "true"));
    fireEvent.click(contact);
    expect(await screen.findByRole("option", { name: /Katrin Vogel/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /Jonas Brandt/ }));
    submit(dialog);
    await waitFor(() => expect(drafted).toHaveLength(1));
    expect(drafted[0].body).toMatchObject({ party_id: "pty_rheinfeld", contact_id: "con_2", channel: "email" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Switching to WhatsApp clears the chosen contact and offers nobody (no contact has WhatsApp).
    dialog = await open("lc_presentation_closing");
    fireEvent.click(await within(dialog).findByRole("combobox", { name: /Contact/ }));
    fireEvent.click(await screen.findByRole("option", { name: /Jonas Brandt/ }));
    expect(within(dialog).getByRole("combobox", { name: /Contact/ })).toHaveTextContent("Jonas Brandt");
    fireEvent.click(within(dialog).getByRole("tab", { name: "WhatsApp" }));
    expect(within(dialog).getByRole("combobox", { name: /Contact/ })).toHaveTextContent("First contact with this channel");
    fireEvent.click(within(dialog).getByRole("combobox", { name: /Contact/ }));
    expect(screen.queryByRole("option", { name: /Katrin Vogel/ })).toBeNull();
  });

  it("ac2_preferred_channel: a party that prefers WhatsApp starts on WhatsApp, and a chosen contact without the address gets the contact wording", async () => {
    renderWithProviders(<MoneyAtRiskScreen />);
    const dialog = await open("forward_cover_unused"); // Demo Noor Al Khaleej, prefers WhatsApp
    await waitFor(() => expect(within(dialog).getByRole("tab", { name: "WhatsApp" })).toHaveAttribute("aria-selected", "true"));
    submit(dialog);
    await waitFor(() => expect(drafted).toHaveLength(1));
    expect(drafted[0].body.channel).toBe("whatsapp");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // The server says no_contact for an explicit contact: the error names the contact, not the party.
    const again = await open("lc_presentation_closing");
    fireEvent.click(await within(again).findByRole("combobox", { name: /Contact/ }));
    fireEvent.click(await screen.findByRole("option", { name: /Jonas Brandt/ }));
    defineMockOp("draft_money_at_risk", () => {
      throw problem(422, "No contact", { code: "no_contact" });
    });
    submit(again);
    expect(await within(again).findByText("This contact has no Email address")).toBeInTheDocument();
  });

  it("ac3_draft_button_is_absent_without_finance_write", async () => {
    setCurrentDemo("demo_admin"); // finance:read only
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    expect(rows()).toHaveLength(11);
    expect(screen.queryByRole("button", { name: "Draft next step" })).toBeNull();
  });

  it("ac4_ai_off_manual_twin: feature off, no order control and no AI sentences; drafting still works from a template", async () => {
    setMockWorkspaceAi(false);
    renderWithProviders(<MoneyAtRiskScreen />);
    const dialog = await open("incentive_unclaimed");
    expect(screen.queryByRole("tablist", { name: "Order" })).toBeNull();
    expect(document.querySelector("[data-ai-sentence]")).toBeNull();
    expect(document.querySelector("[data-order-toggle]")).toBeNull();
    submit(dialog);
    await waitFor(() => expect(drafted).toHaveLength(1));
    const toast = await screen.findByText("Draft waiting in Approvals", { selector: "div.font-medium" });
    expect(toast.parentElement!.textContent).toContain("Drafted from a template");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(row("incentive_unclaimed").querySelector("[data-draft-made] [data-ai-mark]")).toBeNull();
    // A stale ?order=ai with the feature off falls back to the default order.
    cleanup();
    nav.params = new URLSearchParams("order=ai");
    listed.length = 0;
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    await waitFor(() => expect(listed.at(-1)).toBe("default"));
  });

  it("ac4_ai_off_manual_twin: the server sends ai null (never ranked) with the feature on: no control, no sentences", async () => {
    listAnswer = (o) => ({ ...moneyAtRiskFixture([], undefined, o), ai: null });
    renderWithProviders(<MoneyAtRiskScreen />);
    await screen.findByRole("heading", { name: "Rates used" });
    expect(screen.queryByRole("tablist", { name: "Order" })).toBeNull();
    expect(document.querySelector("[data-ai-sentence]")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Draft next step" })).toHaveLength(11);
  });
});
