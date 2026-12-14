import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import type { AlertItem, AlertPage } from "@/lib/api/alerts";
import { alertFixtures } from "@/lib/api/alerts/fixtures";
import { registerAlertsMockOps, resetAlertsMock } from "@/lib/api/alerts/mock";
import { addDays, dayKey } from "@/lib/dates";
import { problem } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AlertsScreen } from "../alerts-screen";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/alerts",
}));
const gate = vi.hoisted(() => ({ deny: false }));
vi.mock("@/lib/permissions", async (orig) => {
  const m = await orig<typeof import("@/lib/permissions")>();
  return {
    ...m,
    usePermission: (p: Parameters<typeof m.usePermission>[0]) => (gate.deny ? false : m.usePermission(p)),
    usePermissions: () => {
      const r = m.usePermissions();
      return gate.deny ? { ...r, permissions: [] } : r;
    },
  };
});

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

type ListQuery = Record<string, unknown> | undefined;
const listed: ListQuery[] = [];
const snoozed: { key: string; body: unknown }[] = [];
const unsnoozed: string[] = [];
const assigned: { key: string; body: unknown }[] = [];
let listAnswer: ((query: ListQuery) => AlertPage | Promise<AlertPage>) | null = null;
let snoozeFail: Error | null = null;
let assignFail: Error | null = null;
const MEMBERS = [
  { membership_id: "m1", user_id: "11111111-1111-4111-8111-111111111111", email: "arjun@meridian.example", full_name: "Arjun Mehta", role: "sales", status: "active", approval_limit_amount: null, approval_limit_currency: null },
  { membership_id: "m2", user_id: "22222222-2222-4222-8222-222222222222", email: "sofia@meridian.example", full_name: "Sofia Romero", role: "operations", status: "active", approval_limit_amount: null, approval_limit_currency: null },
  { membership_id: "m3", user_id: "33333333-3333-4333-8333-333333333333", email: "tom@meridian.example", full_name: "Tom Becker", role: "viewer", status: "disabled", approval_limit_amount: null, approval_limit_currency: null },
] as never;

/** The default answers (the mock adapter's), with every call recorded. */
async function registerOps() {
  registerAlertsMockOps();
  const { alertsMock } = await import("@/lib/api/alerts/mock");
  defineMockOp("list_alerts", async ({ query }) => {
    listed.push(query);
    if (listAnswer) return listAnswer(query);
    return alertsMock.list(
      { kinds: query?.kind ?? [], severities: query?.severity ?? [], assignee: query?.assignee ?? null, dueBefore: query?.due_before ?? null, includeSnoozed: query?.include_snoozed ?? false },
      { cursor: query?.cursor, limit: query?.limit ?? undefined },
    );
  });
  defineMockOp("snooze_alert", async ({ path, body }) => {
    snoozed.push({ key: path!.alert_key, body });
    if (snoozeFail) throw snoozeFail;
    return alertsMock.snooze(path!.alert_key, body as never);
  });
  defineMockOp("unsnooze_alert", async ({ path }) => {
    unsnoozed.push(path!.alert_key);
    return alertsMock.unsnooze(path!.alert_key);
  });
  defineMockOp("assign_alert", async ({ path, body }) => {
    assigned.push({ key: path!.alert_key, body });
    if (assignFail) throw assignFail;
    return alertsMock.assign(path!.alert_key, (body as { assignee_user_id: string | null }).assignee_user_id);
  });
  defineMockOp("list_members", () => MEMBERS);
}

beforeEach(async () => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  gate.deny = false;
  nav.params = new URLSearchParams();
  nav.replace.mockReset();
  listed.length = 0;
  snoozed.length = 0;
  unsnoozed.length = 0;
  assigned.length = 0;
  listAnswer = null;
  snoozeFail = null;
  assignFail = null;
  await registerOps();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  resetAlertsMock();
  registerAlertsMockOps();
});

const rows = () => [...document.querySelectorAll("[data-alert-row]")] as HTMLElement[];
const rowOf = (kind: string) => document.querySelector(`[data-alert-row][data-kind="${kind}"]`) as HTMLElement;
const counts = { total: 4, critical: 1, warning: 2, info: 1, assigned_to_me: 2, snoozed: 3 };
const page = (items: AlertItem[], next: string | null = null, c = counts): AlertPage => ({ items, next_cursor: next, counts: c });

describe("AlertsScreen", () => {
  it("ac1_rows_counts_and_more", async () => {
    const all = alertFixtures();
    const first = { ...all[0], assignee_user_id: "u1", assignee_name: "Priya Nair" };
    const noDue = all.find((a) => a.due_on === null)!;
    const hidden = { ...all.find((a) => a.amount && a.key !== first.key)!, amount: { currency: "USD", amount: null } };
    const noAmount = all.find((a) => a.amount === null && a.due_on !== null)!;
    listAnswer = (q) => (q?.cursor ? page([hidden, noDue, first], null) : page([first, noAmount, hidden], "c1"));
    renderWithProviders(<AlertsScreen />);
    await screen.findByRole("heading", { name: "Alerts" });
    await waitFor(() => expect(rows()).toHaveLength(3));
    // The list op was called with limit=50 and nothing else.
    expect(listed[0]).toEqual({ limit: 50 });
    // Rows in the server's order.
    expect(rows().map((r) => r.dataset.alertRow)).toEqual([first.key, noAmount.key, hidden.key]);

    const r1 = rows()[0];
    expect(within(r1).getByText("Critical")).toBeInTheDocument();
    expect(within(r1).getByText(first.kind_label)).toBeInTheDocument();
    expect(within(r1).getByText(first.title)).toBeInTheDocument();
    expect(within(r1).getByText(first.message!)).toBeInTheDocument();
    expect(within(r1).getByText("40 days overdue")).toBeInTheDocument();
    expect(within(r1).getByText("USD 52,400.00")).toBeInTheDocument();
    expect(within(r1).getByRole("link", { name: first.subject.ref! })).toHaveAttribute("href", first.subject.href);
    expect(within(r1).getByRole("link", { name: "Open" })).toHaveAttribute("href", first.subject.href);
    expect(within(r1).getByText("Assigned to Priya Nair")).toBeInTheDocument();
    // No amount: nothing; no due date: no days text; withheld amount: "Hidden for your role".
    expect(rows()[1].querySelector("[data-amount]")).toBeNull();
    expect(within(rows()[1]).queryByText("Hidden for your role")).toBeNull();
    expect(within(rows()[2]).getByText("Hidden for your role")).toBeInTheDocument();
    expect(within(rows()[2]).getByText("Unassigned")).toBeInTheDocument();

    // The header chips carry the list's own counts.
    const chips = document.querySelector("[data-counts]") as HTMLElement;
    expect([...chips.querySelectorAll("li")].map((l) => l.textContent)).toEqual(["1 critical", "2 warning", "1 info", "2 assigned to you", "3 snoozed"]);

    // "Show more" follows next_cursor and never repeats a row the second page sends again.
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(listed[1]).toEqual({ limit: 50, cursor: "c1" });
    expect(new Set(rows().map((r) => r.dataset.alertRow)).size).toBe(4);
    expect(rows().map((r) => r.dataset.alertRow)).toEqual([first.key, noAmount.key, hidden.key, noDue.key]);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    expect(within(rows()[3]).queryByText(/overdue|Due today|In \d/)).toBeNull();
  });

  it("ac2_filters_in_url_and_query", async () => {
    // The URL carries the filters; the query repeats kind and severity.
    nav.params = new URLSearchParams("kind=ebrc_missing&kind=scrip_expiring&severity=critical&severity=warning&assignee=me&due_before=2026-12-31&include_snoozed=true");
    renderWithProviders(<AlertsScreen />);
    await waitFor(() => expect(listed.length).toBeGreaterThan(0));
    expect(listed[0]).toEqual({ kind: ["ebrc_missing", "scrip_expiring"], severity: ["critical", "warning"], assignee: "me", due_before: "2026-12-31", include_snoozed: true, limit: 50 });
    cleanup();

    // Each control writes the URL (other parameters stay).
    nav.params = new URLSearchParams("x=1");
    renderWithProviders(<AlertsScreen />);
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    const bar = document.querySelector("[data-filter-bar]") as HTMLElement;

    await userEvent.click(within(bar).getByRole("switch", { name: "Show snoozed" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/alerts?x=1&include_snoozed=true", { scroll: false });

    await userEvent.click(within(bar).getByRole("combobox", { name: "Kind" }));
    await userEvent.click(screen.getByRole("option", { name: "Scrip expiring" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/alerts?x=1&kind=scrip_expiring", { scroll: false });

    await userEvent.click(within(bar).getByRole("combobox", { name: "Severity" }));
    await userEvent.click(screen.getByRole("option", { name: "Critical" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/alerts?x=1&severity=critical", { scroll: false });

    await userEvent.click(within(bar).getByRole("combobox", { name: "Assigned to" }));
    await userEvent.click(screen.getByRole("option", { name: "Nobody" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/alerts?x=1&assignee=none", { scroll: false });
    await userEvent.click(within(bar).getByRole("combobox", { name: "Assigned to" }));
    await userEvent.click(screen.getByRole("option", { name: "Sofia Romero" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/alerts?x=1&assignee=22222222-2222-4222-8222-222222222222", { scroll: false });
    // Disabled members are not offered.
    await userEvent.click(within(bar).getByRole("combobox", { name: "Assigned to" }));
    expect(screen.queryByRole("option", { name: "Tom Becker" })).toBeNull();
    await userEvent.keyboard("{Escape}");

    await userEvent.type(within(bar).getByLabelText("Due on or before"), "2026-12-31{Enter}");
    expect(nav.replace).toHaveBeenLastCalledWith("/alerts?x=1&due_before=2026-12-31", { scroll: false });
  });

  it("ac3_snooze_and_undo", async () => {
    renderWithProviders(<AlertsScreen />);
    await waitFor(() => expect(rows()).toHaveLength(15));
    const target = rows()[3];
    const key = target.dataset.alertRow!;
    await userEvent.click(within(target).getByRole("button", { name: "Snooze" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "3 days" }));
    // POST … /snooze {"days": 3}; the row leaves; the toast offers Undo.
    await waitFor(() => expect(snoozed).toEqual([{ key, body: { days: 3 } }]));
    await waitFor(() => expect(rows()).toHaveLength(14));
    expect(document.querySelector(`[data-alert-row="${key}"]`)).toBeNull();
    expect(await screen.findByText(/^Snoozed until \d{1,2} \w{3} \d{4}$/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(unsnoozed).toEqual([key]));
    await waitFor(() => expect(rows()).toHaveLength(15));
    expect(document.querySelector(`[data-alert-row="${key}"]`)).not.toBeNull();
    expect(await screen.findByText("Snooze undone")).toBeInTheDocument();
  });

  it("ac3_snooze_until_is_checked_before_sending, and the server's snooze_range shows inline", async () => {
    renderWithProviders(<AlertsScreen />);
    await waitFor(() => expect(rows()).toHaveLength(15));
    const target = rows()[0];
    const open = async () => {
      await userEvent.click(within(target).getByRole("button", { name: "Snooze" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Until…" }));
      return await screen.findByRole("dialog", { name: "Snooze until" });
    };
    const dialog = await open();
    const today = dayKey(Date.now());
    const field = () => within(dialog).getByLabelText("Day");
    // Under an hour away (a day in the past) and over 90 days: refused, nothing sent.
    await userEvent.type(field(), `${addDays(today, -1)}{Enter}`);
    await userEvent.click(within(dialog).getByRole("button", { name: "Snooze" }));
    expect(await within(dialog).findByText("Pick a day that is at least an hour away.")).toBeInTheDocument();
    await userEvent.clear(field());
    await userEvent.type(field(), `${addDays(today, 120)}{Enter}`);
    await userEvent.click(within(dialog).getByRole("button", { name: "Snooze" }));
    expect(await within(dialog).findByText("Pick a day within 90 days.")).toBeInTheDocument();
    expect(snoozed).toEqual([]);
    // A valid day goes out as 09:00 that day in the workspace's time zone.
    await userEvent.clear(field());
    await userEvent.type(field(), `${addDays(today, 5)}{Enter}`);
    snoozeFail = problem(422, "Snooze until a date less than 90 days away.", { code: "snooze_range" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Snooze" }));
    await waitFor(() => expect(snoozed).toHaveLength(1));
    expect(snoozed[0].body).toEqual({ until: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:30:00\.000Z$/) });
    expect(await within(dialog).findByText("Snooze until a date less than 90 days away.")).toBeInTheDocument();
    expect(rows()).toHaveLength(15);
    snoozeFail = null;
    await userEvent.click(within(dialog).getByRole("button", { name: "Snooze" }));
    await waitFor(() => expect(rows()).toHaveLength(14));
    expect(screen.queryByRole("dialog", { name: "Snooze until" })).toBeNull();
  });

  it("ac4_assign_and_unassign", async () => {
    renderWithProviders(<AlertsScreen />);
    await waitFor(() => expect(rows()).toHaveLength(15));
    const target = rows()[1];
    const key = target.dataset.alertRow!;
    await userEvent.click(within(target).getByRole("button", { name: "Assign" }));
    let dialog = await screen.findByRole("dialog", { name: "Assign alert" });
    // Only active members are offered, and Unassign is absent while nobody holds it.
    expect(within(dialog).queryByRole("button", { name: "Unassign" })).toBeNull();
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Member" }));
    expect(screen.queryByRole("option", { name: /Tom Becker/ })).toBeNull();
    await userEvent.click(screen.getByRole("option", { name: /Sofia Romero/ }));
    // A refusal shows inline, in the dialog; nothing is announced.
    assignFail = problem(422, "That person is not a member of this workspace.", { code: "assignee_not_member" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Assign" }));
    expect(await within(dialog).findByText("That person is not a member of this workspace.")).toBeInTheDocument();
    expect(screen.queryByText(/^Assigned to Sofia/)).toBeNull();
    assignFail = null;
    await userEvent.click(within(dialog).getByRole("button", { name: "Assign" }));
    await waitFor(() => expect(assigned.at(-1)).toEqual({ key, body: { assignee_user_id: "22222222-2222-4222-8222-222222222222" } }));
    // The row shows the name the server returned; the toast comes after the 200.
    await waitFor(() => expect(within(rowOf(target.dataset.kind!)).getByText("Assigned to Sofia Romero")).toBeInTheDocument());
    expect(screen.getAllByText("Assigned to Sofia Romero").length).toBeGreaterThanOrEqual(2); // the row and the toast

    // Unassign sends null.
    await userEvent.click(within(rowOf(target.dataset.kind!)).getByRole("button", { name: "Assign" }));
    dialog = await screen.findByRole("dialog", { name: "Assign alert" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Unassign" }));
    await waitFor(() => expect(assigned.at(-1)).toEqual({ key, body: { assignee_user_id: null } }));
    await waitFor(() => expect(within(rowOf(target.dataset.kind!)).getByText("Unassigned")).toBeInTheDocument());
    expect(await screen.findByText("Alert unassigned")).toBeInTheDocument();
  });

  it("ac5_actions_by_permission_and_gone_alerts", async () => {
    // A viewer: the server lists only `open`, so the row has no Snooze or Assign.
    setCurrentDemo("demo_viewer");
    renderWithProviders(<AlertsScreen />);
    await waitFor(() => expect(rows()).toHaveLength(7));
    for (const r of rows()) {
      if (within(r).queryByText(/record doesn't exist or was removed/)) {
        expect(within(r).queryByRole("link", { name: "Open" })).toBeNull();
      } else expect(within(r).getByRole("link", { name: "Open" })).toBeInTheDocument();
      expect(within(r).queryByRole("button", { name: "Snooze" })).toBeNull();
      expect(within(r).queryByRole("button", { name: "Assign" })).toBeNull();
    }
    cleanup();

    // The owner sees them; a write that answers 403 explains the missing permission.
    setCurrentDemo("demo_owner");
    renderWithProviders(<AlertsScreen />);
    await waitFor(() => expect(rows()).toHaveLength(15));
    snoozeFail = problem(403, "You don't have permission to change this alert.", { code: "permission_denied" });
    await userEvent.click(within(rows()[0]).getByRole("button", { name: "Snooze" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "1 day" }));
    expect(await screen.findByText("Your role can't change this alert.")).toBeInTheDocument();
    expect(rows()).toHaveLength(15);

    // 404 alert_not_found: "This alert no longer applies", and the list refetches.
    const before = listed.length;
    snoozeFail = problem(404, "Alert not found.", { code: "alert_not_found" });
    await userEvent.click(within(rows()[1]).getByRole("button", { name: "Snooze" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "1 day" }));
    expect(await screen.findByText("This alert no longer applies")).toBeInTheDocument();
    await waitFor(() => expect(listed.length).toBeGreaterThan(before));
  });

  it("ac6_states", async () => {
    // Loading: a skeleton.
    let release: (p: AlertPage) => void = () => {};
    listAnswer = () => new Promise<AlertPage>((res) => (release = res));
    renderWithProviders(<AlertsScreen />);
    expect(await screen.findByRole("status", { name: "Loading alerts" })).toHaveAttribute("aria-busy", "true");
    await waitFor(() => expect(listed.length).toBeGreaterThan(0));
    expect(screen.getByRole("status", { name: "Loading alerts" })).toBeInTheDocument();
    // Empty, no filters.
    release(page([], null, { total: 0, critical: 0, warning: 0, info: 0, assigned_to_me: 0, snoozed: 0 }));
    expect(await screen.findByText("Nothing needs attention right now")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    cleanup();

    // Empty with filters: says so and offers to clear them.
    nav.params = new URLSearchParams("severity=info");
    listAnswer = () => page([], null, { total: 0, critical: 0, warning: 0, info: 0, assigned_to_me: 0, snoozed: 0 });
    renderWithProviders(<AlertsScreen />);
    expect(await screen.findByText("No alerts match these filters")).toBeInTheDocument();
    const empty = document.querySelector('[data-empty="filtered"]') as HTMLElement;
    await userEvent.click(within(empty).getByRole("button", { name: "Clear filters" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/alerts", { scroll: false });
    cleanup();

    // Error: the panel and Retry (which asks again).
    nav.params = new URLSearchParams();
    let fail = true;
    listAnswer = () => {
      if (fail) throw problem(500, "Boom", { code: "server_error" });
      return page(alertFixtures().slice(0, 2));
    };
    renderWithProviders(<AlertsScreen />);
    const retry = await screen.findByRole("button", { name: /Try again|Retry/ });
    fail = false;
    await userEvent.click(retry);
    await waitFor(() => expect(rows()).toHaveLength(2));
    cleanup();

    // No trade:read: NoAccess, and nothing is asked.
    gate.deny = true;
    listed.length = 0;
    renderWithProviders(<AlertsScreen />);
    expect(await screen.findByText("You don't have access to this")).toBeInTheDocument();
    expect(screen.getByText("Your role can't see trade.")).toBeInTheDocument();
    expect(listed).toEqual([]);
    fireEvent.keyDown(document, { key: "Escape" });
  });
});

it("does not offer orphaned synthetic claim, scrip, forward or registration links", () => {
  const missing = alertFixtures().filter((row) => !row.subject.href);
  expect(missing.map((row) => row.subject.ref).sort()).toEqual(["FWD-0031", "IEC-0388", "RDT-0019", "SCR-0008"]);
});
