import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useOp } from "@/lib/api/core/hooks";
import "@/lib/api/operations";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ActivityScreen } from "@/components/operations/activity-screen";
import { ApiError, callOp, etagFor, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { messagesApi, messagesMock, resetMessagesMock } from "@/lib/api/messages";
import { PARTY } from "@/lib/api/messages/seed";
import { LogInteractionDialog } from "../log-interaction-dialog";
import { canArchiveInteraction, canEditInteraction } from "../interaction-access";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/activity",
  useSearchParams: () => nav.params,
}));

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetMessagesMock();
  nav.push.mockClear();
  nav.replace.mockClear();
  nav.params = new URLSearchParams();
});
afterEach(() => {
  cleanup();
  resetMockGates();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

let client: QueryClient | null = null;
function Probe() {
  const qc = useQueryClient();
  useEffect(() => {
    client = qc;
  }, [qc]);
  const me = useOp("me", undefined, { staleTime: 60_000 });
  return <span data-testid="who">{me.data?.user_id ?? ""}</span>;
}
const openLog = () => render(
    <>
      <Probe />
      <LogInteractionDialog subject={{ type: "party", id: PARTY.nairobi }} onClose={() => {}} />
    </>,
    { wrapper: Providers },
  );

describe("interactions", () => {
  it("ac1_follow_up_task: ticking the box with a next-step date sends create_task and the toast links to the task", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(messagesMock, "logInteraction");
    openLog();
    const invalidate = vi.spyOn(client!, "invalidateQueries");
    const box = await screen.findByRole("checkbox", { name: /Create a follow-up task/ });
    expect(box).toBeDisabled();
    await user.type(screen.getByLabelText(/What was discussed/), "Agreed revised price");
    await user.type(screen.getByLabelText(/^Next step(?! on)/), "Send revised quote");
    await user.type(screen.getByLabelText("Next step on"), "tomorrow{Enter}");
    await waitFor(() => expect(box).toBeEnabled());
    await user.click(box);
    await user.click(screen.getByRole("button", { name: "Log call" }));
    await waitFor(() => expect(log).toHaveBeenCalled());
    expect(log.mock.calls[0][0]).toMatchObject({ create_task: true, next_step: "Send revised quote", kind: "call" });
    expect(await screen.findByText(/^Call logged\. Task added: Send revised quote \(.+\)$/)).toBeInTheDocument();
    const saved = await log.mock.results[0].value;
    expect(saved.task_id).toBeTruthy();
    const keys = invalidate.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown[] }).queryKey));
    for (const k of ["tasks", "operations", "calendar"]) expect(keys).toContain(JSON.stringify([k]));
    const task = await callOp("get_task", { path: { task_id: saved.task_id } });
    expect(task).toMatchObject({ title: "Send revised quote", due_at: saved.next_step_at });
    await user.click(screen.getByRole("button", { name: "View task" }));
    expect(nav.push).toHaveBeenCalledWith(`/tasks?task=${encodeURIComponent(saved.task_id)}`);
  });

  it("ac2_author_edit_if_match: the author edits within 7 days and the save sends If-Match; others get no Edit", async () => {
    const user = userEvent.setup();
    const upd = vi.spyOn(messagesMock, "updateInteraction");
    openLog();
    await user.click(await screen.findByRole("button", { name: /^Edit Call/ }));
    const dlg = await screen.findByRole("dialog", { name: /Edit Call/ });
    const summary = within(dlg).getByLabelText(/What was discussed/);
    await user.clear(summary);
    await user.type(summary, "Specs agreed on the call");
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(upd).toHaveBeenCalled());
    expect(upd.mock.calls[0][2]).toBe(etagFor(1));
    expect(upd.mock.calls[0][1]).toMatchObject({ summary: "Specs agreed on the call" });
    expect(await screen.findByText("Specs agreed on the call")).toBeInTheDocument();

    const day = 86_400_000;
    const mine = { created_by: "me-1", archived_at: null };
    expect(canEditInteraction({ ...mine, created_at: new Date(Date.now() - 2 * day).toISOString() }, "me-1")).toBe(true);
    expect(canEditInteraction({ ...mine, created_at: new Date(Date.now() - 8 * day).toISOString() }, "me-1")).toBe(false);
    expect(canEditInteraction({ ...mine, created_at: new Date().toISOString() }, "someone-else")).toBe(false);
  });

  it("ac2: a person who did not log it sees no Edit and no Archive", async () => {
    setCurrentDemo("demo_ops");
    openLog();
    await screen.findByText(/Discussed sesame seed specs/);
    await waitFor(() => expect(screen.getByTestId("who").textContent).not.toBe(""));
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull();
  });

  it("ac3_archive: the row leaves the list (back with Show archived) and the linked task is untouched", async () => {
    const user = userEvent.setup();
    const created = await messagesApi.logInteraction({ subject_type: "party", subject_id: PARTY.nairobi, kind: "meeting", direction: "outbound", occurred_at: new Date().toISOString(), summary: "Plant visit planned", next_step: "Book flights", next_step_at: new Date(Date.now() + 86_400_000).toISOString(), create_task: true });
    expect(created.task_id).toBeTruthy();
    openLog();
    await screen.findByText("Plant visit planned");
    const row = screen.getByText("Plant visit planned").closest("li") as HTMLElement;
    await user.click(await within(row).findByRole("button", { name: /^Archive Meeting from/ }));
    const confirm = await screen.findByRole("dialog", { name: "Archive this meeting?" });
    await user.click(within(confirm).getByRole("button", { name: "Archive meeting" }));
    await waitFor(() => expect(screen.queryByText("Plant visit planned")).toBeNull());
    expect(await screen.findByText(/Discussed sesame seed specs/)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Show archived" }));
    expect(await screen.findByText("Plant visit planned")).toBeInTheDocument();
    const after = await messagesApi.getInteraction(created.id);
    expect(after.archived_at).toBeTruthy();
    expect(after.task_id).toBe(created.task_id);
    expect(canArchiveInteraction({ created_by: "a", archived_at: null }, "b", true)).toBe(true);
    expect(canArchiveInteraction({ created_by: "a", archived_at: null }, "b", false)).toBe(false);
  });

  it("ac4_my_calls_tab: lists my calls across records with kind and date filters and links to each record", async () => {
    const user = userEvent.setup();
    nav.params = new URLSearchParams("tab=calls");
    render(<ActivityScreen />, { wrapper: Providers });
    expect(await screen.findByText(/Discussed sesame seed specs/)).toBeInTheDocument();
    expect(screen.getByText(/Quarterly review with Rhein Chemie/)).toBeInTheDocument();
    expect(screen.getByText(/Omar confirmed balance payment/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^Open the .+ for the .+ from/ }).length).toBeGreaterThanOrEqual(3);
    expect(screen.getByRole("tab", { name: "My calls and meetings" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("combobox", { name: "Kind" }));
    await user.click(await screen.findByRole("option", { name: "Meeting" }));
    await waitFor(() => expect(screen.queryByText(/Discussed sesame seed specs/)).toBeNull());
    expect(screen.getByText(/Quarterly review with Rhein Chemie/)).toBeInTheDocument();
    const list = vi.spyOn(messagesMock, "listInteractions");
    await user.type(screen.getByLabelText("From"), "tomorrow{Enter}");
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(list.mock.calls.at(-1)![0]).toMatchObject({ created_by: "me", kind: ["meeting"] });
    expect(list.mock.calls.at(-1)![0].from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await screen.findByText("No calls or meetings logged")).toBeInTheDocument();
  });

  it("ac4: the tab switch on /activity", async () => {
    const user = userEvent.setup();
    render(<ActivityScreen />, { wrapper: Providers });
    await user.click(await screen.findByRole("tab", { name: "My calls and meetings" }));
    expect(nav.replace).toHaveBeenCalledWith("/activity?tab=calls", { scroll: false });
  });

  it("ac5_error_mapping: not author, closed window and stale version map to their messages", async () => {
    const old = (await messagesApi.listInteractions({ subject_type: "party", subject_id: PARTY.osaka })).items[0];
    const fail = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as ApiError;
    const closed = await fail(messagesApi.updateInteraction(old.id, { summary: "late edit" }, '"1"'));
    expect(closed).toMatchObject({ status: 409, code: "interaction_edit_window_closed" });
    setCurrentDemo("demo_ops");
    const notAuthor = await fail(messagesApi.updateInteraction(old.id, { summary: "x" }, '"1"'));
    expect(notAuthor).toMatchObject({ status: 403, code: "interaction_not_author" });
    setCurrentDemo("demo_owner");
    const fresh = (await messagesApi.listInteractions({ subject_type: "party", subject_id: PARTY.nairobi })).items[0];
    const stale = await fail(messagesApi.updateInteraction(fresh.id, { summary: "x" }, '"7"'));
    expect(stale.status).toBe(412);

    // In the screen the stale write shows the "changed" sentence.
    const user = userEvent.setup();
    vi.spyOn(messagesMock, "updateInteraction").mockRejectedValueOnce(stale);
    openLog();
    await user.click(await screen.findByRole("button", { name: /^Edit Call/ }));
    const dlg = await screen.findByRole("dialog", { name: /Edit Call/ });
    await user.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Someone changed this after you opened it. Close it and try again.")).toBeInTheDocument();
  });

  it("mock rules: next_step_at_required, archived-only-with-permission, interaction_archived, task follows the next step", async () => {
    const base = { subject_type: "party", subject_id: PARTY.nairobi, kind: "call", direction: "outbound", occurred_at: new Date().toISOString(), summary: "Rules check" } as const;
    const fail = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as ApiError;
    expect(await fail(messagesApi.logInteraction({ ...base, create_task: true }))).toMatchObject({ status: 422, code: "next_step_at_required" });

    const due = new Date(Date.now() + 86_400_000).toISOString();
    const blank = await messagesApi.logInteraction({ ...base, create_task: true, next_step_at: due });
    expect((await callOp("get_task", { path: { task_id: blank.task_id! } })).title).toBe("Follow up: Call");
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString();
    await messagesApi.updateInteraction(blank.id, { next_step_at: later }, etagFor(blank.version));
    expect((await callOp("get_task", { path: { task_id: blank.task_id! } })).due_at).toBe(later);

    await messagesApi.archiveInteraction(blank.id, etagFor(blank.version + 1));
    expect(await fail(messagesApi.updateInteraction(blank.id, { summary: "x" }, etagFor(blank.version + 2)))).toMatchObject({ status: 409, code: "interaction_archived" });
    expect(await fail(messagesApi.archiveInteraction(blank.id, etagFor(blank.version + 2)))).toMatchObject({ status: 409, code: "interaction_archived" });

    setCurrentDemo("demo_viewer");
    expect(await fail(messagesApi.listInteractions({ include_archived: true }))).toMatchObject({ status: 403 });
  });
});
