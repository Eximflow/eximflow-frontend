import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { decideSignupBehindBack, signupsMock, resetOpsMock, resetSignupsMock, setOpsMock, setSignupsMock, signupsMockCalls } from "@/lib/api/ops/mock";
import { signupFixtures } from "@/lib/api/ops/signups-fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { OpsConsole } from "../../console-shell";
import { SignupsScreen } from "../signups-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/ops/signups",
}));

const [QUICK, HARBOUR, MERIDIAN, SPAM] = signupFixtures();

const inConsole = () =>
  render(
    <Providers>
      <OpsConsole>
        <SignupsScreen />
      </OpsConsole>
    </Providers>,
  );
const table = () => screen.getByRole("table", { name: "Sign-ups" });
const rowIds = () => within(table()).getAllByRole("row").slice(1).map((r) => r.getAttribute("data-signup"));
const row = (id: string) => table().querySelector(`tr[data-signup="${id}"]`) as HTMLTableRowElement;
const tab = (name: string) => screen.getByRole("tab", { name: new RegExp(`^${name}`) });

beforeEach(() => {
  resetOpsMock();
  resetSignupsMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  resetOpsMock();
  resetSignupsMock();
});

describe("platform console sign-ups (#266)", () => {
  it("toggle confirms before saving", async () => {
    const user = userEvent.setup();
    inConsole();
    const sw = await screen.findByRole("switch", { name: /Require approval for new sign-ups/ });
    expect(sw).not.toBeChecked();

    // cancelling sends nothing
    await user.click(sw);
    let dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("New sign-ups will wait for your approval before they can use EximFlow. Workspaces that already exist are not affected.");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(signupsMockCalls).toEqual([]);
    expect(sw).not.toBeChecked();

    // confirming sends { required: true } and shows who changed it
    await user.click(sw);
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Require approval" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: /Require approval for new sign-ups/ })).toBeChecked());
    expect(signupsMockCalls).toEqual([{ op: "put_approval", body: { required: true } }]);
    expect(screen.getByTestId("ops-signup-setting")).toHaveTextContent(/Changed by ops@example\.test at /);

    // turning it off explains what happens to the ones waiting
    await user.click(screen.getByRole("switch", { name: /Require approval for new sign-ups/ }));
    dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Sign-ups already waiting stay pending until you approve or decline them.");
    await user.click(within(dialog).getByRole("button", { name: "Stop requiring approval" }));
    await waitFor(() => expect(signupsMockCalls.at(-1)).toEqual({ op: "put_approval", body: { required: false } }));
  });

  it("lists sign-ups by status", async () => {
    const user = userEvent.setup();
    inConsole();
    await screen.findByRole("table", { name: "Sign-ups" });
    // newest first; name, country, trade roles, creator email, created time
    expect(rowIds()).toEqual([QUICK.tenant_id, HARBOUR.tenant_id]);
    const quick = row(QUICK.tenant_id);
    expect(quick).toHaveTextContent("Quick Trade Synthetic");
    expect(quick).toHaveTextContent("AE");
    expect(quick).toHaveTextContent("Exporter");
    expect(quick).toHaveTextContent("founder@quicktrade.example");
    expect(row(HARBOUR.tenant_id)).toHaveTextContent("Importer, Merchant trader");
    expect(within(quick).getByRole("button", { name: "Approve Quick Trade Synthetic" })).toBeVisible();
    // the nav badge counts the pending ones
    await waitFor(() => expect(screen.getByTestId("ops-signups-badge")).toHaveTextContent("2"));
    expect(tab("Pending")).toHaveTextContent("2");

    await user.click(tab("Active"));
    await waitFor(() => expect(rowIds()).toEqual([MERIDIAN.tenant_id]));
    expect(within(row(MERIDIAN.tenant_id)).queryByRole("button", { name: /^Approve/ })).toBeNull();

    // Declined shows the deletion date
    await user.click(tab("Declined"));
    await waitFor(() => expect(rowIds()).toEqual([SPAM.tenant_id]));
    expect(within(table()).getByRole("columnheader", { name: "Deletion date" })).toBeVisible();
    expect(row(SPAM.tenant_id)).toHaveTextContent("Reason: Looks like a bulk sign-up.");
    expect(row(SPAM.tenant_id).cells).toHaveLength(6);
    expect(row(SPAM.tenant_id).cells[5].textContent).toMatch(/\d/);
  });

  it("approve and decline", async () => {
    const user = userEvent.setup();
    inConsole();
    await screen.findByRole("table", { name: "Sign-ups" });

    await user.click(within(row(QUICK.tenant_id)).getByRole("button", { name: "Approve Quick Trade Synthetic" }));
    let dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Approve Quick Trade Synthetic?");
    expect(dialog).toHaveTextContent("They get 1,500 AI credits and a welcome email.");
    await user.type(within(dialog).getByRole("textbox", { name: /Note/ }), "Known buyer");
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(rowIds()).toEqual([HARBOUR.tenant_id]));
    expect(signupsMockCalls).toEqual([{ op: "approve", tenantId: QUICK.tenant_id, body: { note: "Known buyer" } }]);
    expect(await screen.findByText("Quick Trade Synthetic approved.")).toBeVisible();
    await waitFor(() => expect(screen.getByTestId("ops-signups-badge")).toHaveTextContent("1"));

    // decline needs a reason
    await user.click(within(row(HARBOUR.tenant_id)).getByRole("button", { name: "Decline Harbour Lane Imports Synthetic" }));
    dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("They get an email with this reason, and the workspace is closed after the grace period.");
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    expect(await within(dialog).findByText("Enter a reason.")).toBeVisible();
    expect(signupsMockCalls).toHaveLength(1);
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Not a trading business");
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    expect(await screen.findByText("Harbour Lane Imports Synthetic declined.")).toBeVisible();
    expect(signupsMockCalls.at(-1)).toEqual({ op: "decline", tenantId: HARBOUR.tenant_id, body: { reason: "Not a trading business" } });
    await waitFor(() => expect(screen.getByText("No sign-ups waiting.")).toBeVisible());

    // the rows moved tabs
    await user.click(tab("Declined"));
    await waitFor(() => expect(rowIds()).toContain(HARBOUR.tenant_id));
    await user.click(tab("Active"));
    await waitFor(() => expect(rowIds()).toContain(QUICK.tenant_id));
  });

  it("already decided conflict", async () => {
    const user = userEvent.setup();
    inConsole();
    await screen.findByRole("table", { name: "Sign-ups" });
    decideSignupBehindBack(QUICK.tenant_id); // someone else got there first
    await user.click(within(row(QUICK.tenant_id)).getByRole("button", { name: "Approve Quick Trade Synthetic" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("This sign-up was already decided.")).toBeVisible();
    // refetched: the row is gone from Pending
    await waitFor(() => expect(rowIds()).toEqual([HARBOUR.tenant_id]));
  });

  it("a failed decline keeps the dialog and the reason", async () => {
    const user = userEvent.setup();
    inConsole();
    await screen.findByRole("table", { name: "Sign-ups" });
    const spy = vi.spyOn(signupsMock, "decline").mockRejectedValueOnce(new ApiError({ title: "Service unavailable", status: 500, detail: "Try again in a minute." }));
    await user.click(within(row(HARBOUR.tenant_id)).getByRole("button", { name: "Decline Harbour Lane Imports Synthetic" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Not a trading business");
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Something went wrong on our side. Try again.");
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(within(dialog).getByRole("textbox", { name: /Reason/ })).toHaveValue("Not a trading business");
    // retrying works
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    expect(await screen.findByText("Harbour Lane Imports Synthetic declined.")).toBeVisible();
    spy.mockRestore();
  });

  it("reviewer read only", async () => {
    setOpsMock({ me: "reviewer" });
    inConsole();
    await screen.findByRole("table", { name: "Sign-ups" });
    expect(rowIds()).toEqual([QUICK.tenant_id, HARBOUR.tenant_id]);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByTestId("ops-signup-setting")).toHaveTextContent("Off");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Decline/ })).toBeNull();
    expect(within(table()).queryByRole("columnheader", { name: "Actions" })).toBeNull();
  });

  it("non-operators never reach the page", async () => {
    setCurrentDemo("demo_viewer");
    inConsole();
    expect(await screen.findByTestId("ops-not-found")).toBeTruthy();
    expect(screen.queryByTestId("ops-signup-setting")).toBeNull();
    expect(screen.queryByRole("table", { name: "Sign-ups" })).toBeNull();
  });

  it("loading empty error", async () => {
    const user = userEvent.setup();
    inConsole();
    expect(await screen.findByTestId("ops-signups-loading")).toBeVisible();
    await screen.findByRole("table", { name: "Sign-ups" });

    // empty
    setSignupsMock({ list: "empty" });
    await user.click(tab("Active"));
    expect(await screen.findByText("No active sign-ups.")).toBeVisible();
    await user.click(tab("Pending"));
    expect(await screen.findByText("No sign-ups waiting.")).toBeVisible();
  });

  it("shows the error state with a retry", async () => {
    setSignupsMock({ list: "error" });
    const user = userEvent.setup();
    inConsole();
    expect(await screen.findByText("Couldn't load the sign-ups.")).toBeVisible();
    setSignupsMock({ list: "data" });
    const alert = screen.getByText("Couldn't load the sign-ups.").closest("[role=alert]") as HTMLElement;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await screen.findByRole("table", { name: "Sign-ups" });
  });
});
