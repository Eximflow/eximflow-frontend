import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { apiErrorFrom, etagFor } from "@/lib/api/core";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { operationsMock, resetOperationsMock } from "@/lib/api/operations";
import { uid } from "@/lib/api/operations/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { PlaybooksScreen } from "../playbooks-screen";

const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/settings/playbooks",
  useSearchParams: () => new URLSearchParams(nav.query),
}));

const FCL = uid("pbk", 1);
let client: QueryClient;

function renderScreen(query: string) {
  nav.query = query;
  client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<PlaybooksScreen />, { wrapper: Wrapper });
}

const problem = (status: number, details?: Record<string, unknown>, title = "Problem") => apiErrorFrom({ title, status, detail: title, details: details ?? null });
const drawer = () => screen.findByRole("dialog", { name: "FCL export, sea" });
const saveButton = (d: HTMLElement) => within(d).findByRole("button", { name: "Save playbook" });

beforeEach(() => {
  resetOperationsMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setCurrentDemo(null);
});

describe("playbook editor errors (AC3)", () => {
  it("ac3_server_409_playbook_name_taken_shows_on_the_name_field", async () => {
    // The name is not in the list, so the client-side check can't catch it: only the server's 409 can.
    vi.spyOn(operationsMock, "createPlaybook").mockRejectedValueOnce(problem(409, { code: "playbook_name_taken" }, "Conflict"));
    renderScreen("playbook=new");
    const d = await screen.findByRole("dialog", { name: "New playbook" });
    fireEvent.change(within(d).getByRole("textbox", { name: "Name" }), { target: { value: "Brand new playbook" } });
    fireEvent.change(within(d).getByRole("textbox", { name: "Task" }), { target: { value: "Do the thing" } });
    expect(within(d).queryByText("Another playbook already has this name")).toBeNull();
    fireEvent.click(await within(d).findByRole("button", { name: "Create playbook" }));
    expect(await within(d).findByText("Another playbook already has this name")).toBeInTheDocument();
  });

  it("ac3_412_shows_the_stale_message_blocks_save_and_reload_remounts_with_server_data", async () => {
    renderScreen(`playbook=${FCL}`);
    let d = await drawer();
    const update = vi.spyOn(operationsMock, "updatePlaybook");
    update.mockRejectedValueOnce(problem(412, { current_version: 3 }, "Precondition failed"));
    fireEvent.click(await saveButton(d));
    expect(await within(d).findByText("Someone changed this playbook. Reload to see their changes.")).toBeInTheDocument();
    expect(await saveButton(d)).toBeDisabled();
    // The other person's save lands; Reload shows it.
    await operationsMock.updatePlaybook(FCL, { description: "Changed by someone else" }, etagFor(2));
    fireEvent.click(within(d).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByText("Someone changed this playbook. Reload to see their changes.")).toBeNull());
    d = await drawer();
    expect(within(d).getByRole("textbox", { name: /^Description/ })).toHaveValue("Changed by someone else");
    fireEvent.click(await saveButton(d));
    await waitFor(() => expect(update.mock.calls.at(-1)?.[2]).toBe(etagFor(3)));
  });

  it("ac3_save_sends_the_version_the_editor_opened_with_even_after_the_list_refetches", async () => {
    renderScreen(`playbook=${FCL}`);
    const d = await drawer();
    const update = vi.spyOn(operationsMock, "updatePlaybook");
    // Someone else saves (v3) and the list refetches (window focus, or a settled mutation) while this editor is open.
    await operationsMock.updatePlaybook(FCL, { description: "Changed by someone else" }, etagFor(2));
    await client.invalidateQueries({ queryKey: ["playbooks"] });
    fireEvent.click(await saveButton(d));
    await waitFor(() => expect(update).toHaveBeenCalled());
    // Still the version this person started from, so the server answers 412 instead of taking a silent overwrite.
    expect(update.mock.calls.at(-1)?.[2]).toBe(etagFor(2));
    expect(await within(d).findByText("Someone changed this playbook. Reload to see their changes.")).toBeInTheDocument();
  });

  it("ac3_422_assignee_not_member_marks_only_the_step_with_a_departed_member", async () => {
    const real = operationsMock.listPlaybooks;
    vi.spyOn(operationsMock, "listPlaybooks").mockImplementation(async (q, signal) => {
      const r = await real(q, signal);
      return {
        items: r.items.map((p) => (p.id === FCL ? { ...p, steps: p.steps.map((st, i) => ({ ...st, assignee: i === 2 ? uid("usr", 999) : st.assignee })) } : p)),
      };
    });
    vi.spyOn(operationsMock, "updatePlaybook").mockRejectedValueOnce(problem(422, { code: "assignee_not_member" }, "Unprocessable"));
    renderScreen(`playbook=${FCL}`);
    const d = await drawer();
    fireEvent.click(await saveButton(d));
    const messages = await within(d).findAllByText("This person isn't a member of this workspace");
    expect(messages).toHaveLength(1);
    expect(within(messages[0]!.closest("li") as HTMLElement).getByDisplayValue("Check BL draft against invoice")).toBeInTheDocument();
  });

  it("when the other person archived the playbook, Reload says so and closes the editor", async () => {
    renderScreen(`playbook=${FCL}`);
    const d = await drawer();
    vi.spyOn(operationsMock, "updatePlaybook").mockRejectedValueOnce(problem(412, undefined, "Precondition failed"));
    fireEvent.click(await saveButton(d));
    await within(d).findByText("Someone changed this playbook. Reload to see their changes.");
    await operationsMock.archivePlaybook(FCL, etagFor(2));
    fireEvent.click(within(d).getByRole("button", { name: "Reload" }));
    expect(await screen.findByText("This playbook was archived or removed by someone else.")).toBeInTheDocument();
  });
});
