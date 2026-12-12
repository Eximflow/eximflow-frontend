import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { holdWorkspaceBehindBack, resetOpsMock, resetWorkspacesMock, setOpsMock, setWorkspacesMock, workspacesMockCalls } from "@/lib/api/ops/mock";
import { WS_HARBOUR, WS_MERIDIAN, WS_NORDHAFEN, WS_QUICK } from "@/lib/api/ops/workspaces-fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { OpsConsole } from "../../console-shell";
import { WorkspaceDetailScreen } from "../workspace-detail-screen";
import { WorkspacesScreen } from "../workspaces-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/ops/workspaces",
}));

const list = () =>
  render(
    <Providers>
      <OpsConsole>
        <WorkspacesScreen />
      </OpsConsole>
    </Providers>,
  );
const detail = (id: string) =>
  render(
    <Providers>
      <OpsConsole>
        <WorkspaceDetailScreen workspaceId={id} />
      </OpsConsole>
    </Providers>,
  );
const rowIds = () => within(screen.getByRole("list", { name: "Workspaces" })).getAllByRole("listitem").map((r) => r.getAttribute("data-workspace"));
const tab = (name: string) => screen.getByRole("tab", { name });
const limitRow = (key: string) => screen.getByTestId("ops-limits").querySelector(`li[data-limit="${key}"]`) as HTMLElement;

beforeEach(() => {
  resetOpsMock();
  resetWorkspacesMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  resetOpsMock();
  resetWorkspacesMock();
});

describe("platform console workspaces (#267)", () => {
  it("list search and hold filter", async () => {
    const user = userEvent.setup();
    list();
    await screen.findByRole("list", { name: "Workspaces" });
    // newest first; every hold included
    expect(rowIds()).toEqual([WS_HARBOUR, WS_QUICK, WS_NORDHAFEN, WS_MERIDIAN]);
    const quick = screen.getByRole("link", { name: "Open Quick Trade Synthetic" });
    expect(quick).toHaveAttribute("href", `/ops/workspaces/${WS_QUICK}`);
    const quickRow = quick.closest("li") as HTMLElement;
    expect(quickRow).toHaveTextContent("AE");
    expect(quickRow).toHaveTextContent("Early access");
    expect(quickRow).toHaveTextContent("Paused by EximFlow");
    expect(quickRow).toHaveTextContent("1,500 credits");
    expect(screen.getByRole("link", { name: "Open Meridian Exports Synthetic" }).closest("li")).toHaveTextContent("Running low");

    // search by name (server side, after a pause in typing)
    await user.type(screen.getByRole("searchbox", { name: "Search by name" }), "nord");
    await waitFor(() => expect(rowIds()).toEqual([WS_NORDHAFEN]));

    // hold filter
    await user.clear(screen.getByRole("searchbox", { name: "Search by name" }));
    await waitFor(() => expect(rowIds()).toHaveLength(4));
    await user.click(tab("Paused"));
    await waitFor(() => expect(rowIds()).toEqual([WS_QUICK]));
    await user.click(tab("Waiting for approval"));
    await waitFor(() => expect(rowIds()).toEqual([WS_HARBOUR]));
    await user.click(tab("Active"));
    await waitFor(() => expect(rowIds()).toEqual([WS_NORDHAFEN, WS_MERIDIAN]));
    await user.click(tab("Declined"));
    expect(await screen.findByText("No workspaces match.")).toBeVisible();
  });

  it("detail sections", async () => {
    detail(WS_MERIDIAN);
    expect(await screen.findByRole("heading", { level: 1, name: "Meridian Exports Synthetic" })).toBeVisible();
    expect(screen.getByTestId("ops-workspace-summary")).toHaveTextContent("Growth");
    expect(screen.getByTestId("ops-workspace-summary")).toHaveTextContent("Active");
    expect(screen.getByTestId("ops-workspace-status")).toHaveTextContent("India");

    // members: name, email, role, last active
    const members = within(screen.getByRole("list", { name: "Members of this workspace" })).getAllByRole("listitem");
    expect(members).toHaveLength(3);
    expect(members[0]).toHaveTextContent("Anita Rao");
    expect(members[0]).toHaveTextContent("anita@meridian.example");
    expect(members[0]).toHaveTextContent("Owner");
    expect(members[1]).toHaveTextContent("Operations");

    // credits summary and the link to #265's page
    const credits = screen.getByTestId("ops-workspace-credits");
    expect(credits).toHaveTextContent("212.5 credits");
    expect(credits).toHaveTextContent("Running low");
    expect(credits).toHaveTextContent("1,287.5");
    expect(credits).toHaveTextContent("CRQ-0007");
    expect(within(credits).getByRole("link", { name: "Manage credits" })).toHaveAttribute("href", `/ops/workspaces/${WS_MERIDIAN}/credits`);

    // usage and internal cost
    const usage = screen.getByTestId("ops-workspace-usage");
    expect(usage).toHaveTextContent("Document pages read");
    expect(usage).toHaveTextContent("Questions to Purser");
    expect(screen.getByTestId("ops-workspace-cost")).toHaveTextContent("$14.21");
  });

  it("detail of a held workspace shows the hold and the internal reason", async () => {
    detail(WS_QUICK);
    expect(await screen.findByRole("heading", { level: 1, name: "Quick Trade Synthetic" })).toBeVisible();
    expect(screen.getByTestId("ops-workspace-summary")).toHaveTextContent(/Paused by EximFlow\s*Paused by EximFlow since /);
    expect(screen.getByText("Reason (internal): Bulk sign-ups from a disposable domain")).toBeVisible();
    expect(screen.getByTestId("ops-workspace-usage")).toHaveTextContent("No AI usage this month.");
    expect(screen.getByRole("link", { name: "All workspaces" })).toHaveAttribute("href", "/ops/workspaces");
  });

  it("suspend and resume", async () => {
    const user = userEvent.setup();
    detail(WS_MERIDIAN);
    await screen.findByRole("heading", { level: 1, name: "Meridian Exports Synthetic" });
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Suspend" }));
    let dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Suspend Meridian Exports Synthetic?");
    expect(dialog).toHaveTextContent("Its people can sign in but can't use EximFlow until you resume it. Their data is kept.");
    // the reason is required
    await user.click(within(dialog).getByRole("button", { name: "Suspend" }));
    expect(await within(dialog).findByText("Enter a reason.")).toBeVisible();
    expect(workspacesMockCalls).toEqual([]);
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "  Chargeback dispute  ");
    await user.click(within(dialog).getByRole("button", { name: "Suspend" }));
    expect(await screen.findByText("Meridian Exports Synthetic suspended.")).toBeVisible();
    expect(workspacesMockCalls).toEqual([{ op: "suspend", tenantId: WS_MERIDIAN, body: { reason: "Chargeback dispute" } }]);
    // the hold badge, since-date and the reason show; Suspend became Resume
    await waitFor(() => expect(screen.getByTestId("ops-workspace-summary")).toHaveTextContent("Paused by EximFlow since"));
    expect(screen.getByText("Reason (internal): Chargeback dispute")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Suspend" })).toBeNull();

    // resume with a note
    await user.click(screen.getByRole("button", { name: "Resume" }));
    dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Resume Meridian Exports Synthetic?");
    await user.type(within(dialog).getByRole("textbox", { name: /Note/ }), "Dispute settled");
    await user.click(within(dialog).getByRole("button", { name: "Resume" }));
    expect(await screen.findByText("Meridian Exports Synthetic resumed.")).toBeVisible();
    expect(workspacesMockCalls.at(-1)).toEqual({ op: "resume", tenantId: WS_MERIDIAN, body: { note: "Dispute settled" } });
    await waitFor(() => expect(screen.queryByText(/^Reason \(internal\): /)).toBeNull());
    expect(screen.getByRole("button", { name: "Suspend" })).toBeVisible();
  });

  it("status conflict", async () => {
    const user = userEvent.setup();
    detail(WS_MERIDIAN);
    await screen.findByRole("heading", { level: 1, name: "Meridian Exports Synthetic" });
    holdWorkspaceBehindBack(WS_MERIDIAN, "suspended"); // someone else suspended it first
    await user.click(screen.getByRole("button", { name: "Suspend" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Duplicate account");
    await user.click(within(dialog).getByRole("button", { name: "Suspend" }));
    expect(await screen.findByText("This workspace's status changed. Reload.")).toBeVisible();
    // refetched: it is held now, so Resume shows
    expect(await screen.findByRole("button", { name: "Resume" })).toBeVisible();

    // and the other way round: resumed behind the back
    holdWorkspaceBehindBack(WS_MERIDIAN, null);
    await user.click(screen.getByRole("button", { name: "Resume" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(screen.getAllByText("This workspace's status changed. Reload.").length).toBeGreaterThan(0));
    expect(await screen.findByRole("button", { name: "Suspend" })).toBeVisible();
  });

  it("only suspended workspaces can resume, only unheld ones suspend", async () => {
    detail(WS_HARBOUR);
    await screen.findByRole("heading", { level: 1, name: "Harbour Lane Imports Synthetic" });
    expect(screen.getByTestId("ops-workspace-summary")).toHaveTextContent("Waiting for approval since");
    expect(screen.queryByRole("button", { name: "Suspend" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
  });

  it("ai override modes", async () => {
    const user = userEvent.setup();
    detail(WS_MERIDIAN);
    await screen.findByRole("heading", { level: 1, name: "Meridian Exports Synthetic" });
    const card = screen.getByTestId("ops-ai-override");
    const modes = within(card).getByRole("tablist", { name: "AI override mode" });
    expect(within(modes).getByRole("tab", { name: "No override", selected: true })).toBeVisible();

    // a reason is needed for every mode but "No override"
    await user.click(within(modes).getByRole("tab", { name: "All AI off" }));
    await user.click(within(card).getByRole("button", { name: "Save override" }));
    expect(await within(card).findByText("Enter a reason.")).toBeVisible();
    expect(workspacesMockCalls).toEqual([]);

    // chosen features: at least one, then the feature keys go out in the catalogue's order
    await user.click(within(modes).getByRole("tab", { name: "Chosen features off" }));
    await user.type(within(card).getByRole("textbox", { name: /Reason/ }), "Cost spike");
    await user.click(within(card).getByRole("button", { name: "Save override" }));
    expect(await within(card).findByText("Choose at least one feature.")).toBeVisible();
    expect(workspacesMockCalls).toEqual([]);
    await user.click(within(card).getByRole("checkbox", { name: "Voice notes" }));
    await user.click(within(card).getByRole("checkbox", { name: "Document reading" }));
    await user.click(within(card).getByRole("button", { name: "Save override" }));
    expect(await screen.findByText("AI override saved.")).toBeVisible();
    expect(workspacesMockCalls).toEqual([{ op: "ai_override", tenantId: WS_MERIDIAN, body: { mode: "features_off", features: ["document_reading", "voice_notes"], reason: "Cost spike" } }]);
    expect(within(card).getByText(/Set by ops@example\.test at /)).toBeVisible();

    // all off: changing the mode clears the reason, so it is typed again
    await user.click(within(modes).getByRole("tab", { name: "All AI off" }));
    expect(within(card).getByRole("textbox", { name: /Reason/ })).toHaveValue("");
    await user.type(within(card).getByRole("textbox", { name: /Reason/ }), "Cost spike");
    await user.click(within(card).getByRole("button", { name: "Save override" }));
    await waitFor(() => expect(workspacesMockCalls.at(-1)).toEqual({ op: "ai_override", tenantId: WS_MERIDIAN, body: { mode: "all_off", features: [], reason: "Cost spike" } }));

    // no override clears it and needs no reason
    await user.click(within(modes).getByRole("tab", { name: "No override" }));
    expect(within(card).queryByRole("textbox")).toBeNull();
    await user.click(within(card).getByRole("button", { name: "Save override" }));
    await waitFor(() => expect(workspacesMockCalls.at(-1)).toEqual({ op: "ai_override", tenantId: WS_MERIDIAN, body: { mode: "none" } }));
    expect(await screen.findByText("AI override removed.")).toBeVisible();
  });

  it("an existing override shows on open", async () => {
    detail(WS_NORDHAFEN);
    await screen.findByRole("heading", { level: 1, name: "Nordhafen Handel Synthetic" });
    const card = screen.getByTestId("ops-ai-override");
    expect(within(card).getByRole("tab", { name: "Chosen features off", selected: true })).toBeVisible();
    expect(within(card).getByRole("checkbox", { name: "Voice notes" })).toBeChecked();
    expect(within(card).getByRole("checkbox", { name: "Translation" })).toBeChecked();
    expect(within(card).getByRole("checkbox", { name: "Purser" })).not.toBeChecked();
    expect(within(card).getByRole("textbox", { name: /Reason/ })).toHaveValue("Testing a fix for voice notes");
  });

  it("limits save and clear", async () => {
    const user = userEvent.setup();
    detail(WS_MERIDIAN);
    await screen.findByRole("heading", { level: 1, name: "Meridian Exports Synthetic" });
    await waitFor(() => expect(screen.getByTestId("ops-limits").querySelectorAll("li[data-limit]")).toHaveLength(10));
    const questions = within(limitRow("assistant_questions")).getByRole("textbox", { name: "Limit for Questions to Purser" });
    const voice = within(limitRow("voice_minutes")).getByRole("textbox", { name: "Limit for Voice minutes" });
    expect(questions).toHaveValue("");
    expect(limitRow("assistant_questions")).toHaveTextContent("Platform default");
    expect(limitRow("voice_minutes")).toHaveTextContent("12.5");

    // nothing changed: nothing is sent
    await user.click(screen.getByRole("button", { name: "Save limits" }));
    expect(await screen.findByText("Nothing to save: no limit changed.")).toBeVisible();

    // 10.05 minutes: voice minutes count in tenths
    await user.type(voice, "10.05");
    await user.type(questions, "300");
    await user.type(screen.getByRole("textbox", { name: /^Reason/ }), "Early access trial");
    await user.click(screen.getByRole("button", { name: "Save limits" }));
    expect(await screen.findByText("Fix the limits marked in red first.")).toBeVisible();
    expect(workspacesMockCalls).toEqual([]);

    await user.clear(voice);
    await user.type(voice, "60");
    await user.click(within(limitRow("assistant_questions")).getByRole("checkbox", { name: "Pause when reached" }));
    await user.click(screen.getByRole("button", { name: "Save limits" }));
    expect(await screen.findByText("Limits saved.")).toBeVisible();
    expect(workspacesMockCalls).toEqual([
      {
        op: "limits",
        tenantId: WS_MERIDIAN,
        body: {
          limits: [
            { key: "assistant_questions", limit: "300", mode: "pause", inherit: false },
            { key: "voice_minutes", limit: "60", mode: "alert_only", inherit: false },
          ],
          reason: "Early access trial",
        },
      },
    ]);
    // saved: the rows say they are set for this workspace, the form is clean
    await waitFor(() => expect(limitRow("assistant_questions")).toHaveTextContent("Set for this workspace"));
    expect(screen.getByRole("textbox", { name: /^Reason/ })).toHaveValue("");

    // clearing a field sends a null limit
    await user.clear(within(limitRow("voice_minutes")).getByRole("textbox", { name: "Limit for Voice minutes" }));
    await user.type(screen.getByRole("textbox", { name: /^Reason/ }), "Trial over");
    await user.click(screen.getByRole("button", { name: "Save limits" }));
    await waitFor(() => expect(workspacesMockCalls).toHaveLength(2));
    expect(workspacesMockCalls[1]!.body).toEqual({ limits: [{ key: "voice_minutes", limit: null, mode: "alert_only", inherit: false }], reason: "Trial over" });

    // back to the platform default
    await user.click(within(limitRow("assistant_questions")).getByRole("button", { name: "Use the default for Questions to Purser" }));
    expect(limitRow("assistant_questions")).toHaveTextContent("Will use the default");
    await user.click(screen.getByRole("button", { name: "Save limits" }));
    expect(await screen.findByText("Enter a reason.")).toBeVisible();
    await user.type(screen.getByRole("textbox", { name: /^Reason/ }), "Back to default");
    await user.click(screen.getByRole("button", { name: "Save limits" }));
    await waitFor(() => expect(workspacesMockCalls).toHaveLength(3));
    expect(workspacesMockCalls[2]!.body).toEqual({ limits: [{ key: "assistant_questions", limit: null, mode: "alert_only", inherit: true }], reason: "Back to default" });
  });

  it("reviewer read only", async () => {
    setOpsMock({ me: "reviewer" });
    detail(WS_NORDHAFEN);
    await screen.findByRole("heading", { level: 1, name: "Nordhafen Handel Synthetic" });
    await waitFor(() => expect(screen.getByTestId("ops-limits").querySelectorAll("li[data-limit]")).toHaveLength(10));
    // sees everything, changes nothing
    expect(screen.getByTestId("ops-ai-override-readonly")).toHaveTextContent("Chosen features off");
    expect(screen.getByTestId("ops-ai-override-readonly")).toHaveTextContent("Voice notes, Translation");
    expect(screen.getByTestId("ops-ai-override-readonly")).toHaveTextContent("Testing a fix for voice notes");
    expect(screen.queryByRole("button", { name: "Suspend" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save override" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save limits" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByTestId("ops-workspace-members")).toHaveTextContent("jonas@nordhafen.example");
  });

  it("non-operators never reach the page", async () => {
    setCurrentDemo("demo_viewer");
    list();
    expect(await screen.findByTestId("ops-not-found")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Workspaces" })).toBeNull();
  });

  it("loading empty error", async () => {
    const user = userEvent.setup();
    const first = list();
    expect(await screen.findByTestId("ops-workspaces-loading")).toBeVisible();
    await screen.findByRole("list", { name: "Workspaces" });
    first.unmount();

    // empty
    setWorkspacesMock({ list: "empty" });
    const second = list();
    expect(await screen.findByText("No workspaces yet.")).toBeVisible();
    second.unmount();

    // error, then a retry
    setWorkspacesMock({ list: "error" });
    list();
    expect(await screen.findByText("Couldn't load the workspaces.")).toBeVisible();
    setWorkspacesMock({ list: "data" });
    const alert = screen.getByText("Couldn't load the workspaces.").closest("[role=alert]") as HTMLElement;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await screen.findByRole("list", { name: "Workspaces" });
  });

  it("detail loading, not found and error", async () => {
    const first = detail(WS_QUICK);
    expect(await screen.findByTestId("ops-workspace-detail-loading")).toBeVisible();
    await screen.findByRole("heading", { level: 1, name: "Quick Trade Synthetic" });
    first.unmount();

    // an id that isn't a UUID never reaches the API
    const second = detail("not-a-uuid");
    expect(await screen.findByText("This workspace doesn't exist or was removed.")).toBeVisible();
    second.unmount();

    // an unknown workspace: 404
    const third = detail("0190f0d4-7c1a-7000-c000-000000000999");
    expect(await screen.findByText("This workspace doesn't exist or was removed.")).toBeVisible();
    third.unmount();

    setWorkspacesMock({ list: "error" });
    detail(WS_QUICK);
    expect(await screen.findByText("Couldn't load this workspace.")).toBeVisible();
  });
});
