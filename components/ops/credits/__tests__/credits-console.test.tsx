import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { creditRequestFixtures } from "@/lib/api/ops/credits-fixtures";
import { OPS_WORKSPACES } from "@/lib/api/ops/fixtures";
import { bumpCreditRequestVersion, creditsMockCalls, resetCreditsMock, resetOpsMock, resolveCreditRequestBehindBack, setCreditsMock, setOpsMock } from "@/lib/api/ops/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { OpsConsole } from "../../console-shell";
import { RatesScreen } from "../rates-screen";
import { RequestsScreen } from "../requests-screen";
import { WorkspaceCreditsScreen } from "../workspace-credits-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/ops/credits",
}));

const [MERIDIAN_REQ, NORDHAFEN_REQ, GRANTED_REQ] = creditRequestFixtures();
const [MERIDIAN, NORDHAFEN, GULF] = OPS_WORKSPACES.map((w) => w.workspace_id);

const inConsole = (screenEl: React.ReactNode) =>
  render(
    <Providers>
      <OpsConsole>{screenEl}</OpsConsole>
    </Providers>,
  );
const table = () => screen.getByRole("table", { name: "Credit requests" });
const rowIds = () => within(table()).getAllByRole("row").slice(1).map((r) => r.getAttribute("data-request"));
const tab = (name: string) => screen.getByRole("tab", { name: new RegExp(`^${name}`) });

beforeEach(() => {
  resetOpsMock();
  resetCreditsMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  resetOpsMock();
  resetCreditsMock();
});

describe("platform console credits (#265)", () => {
  it("queue lists open requests", async () => {
    const user = userEvent.setup();
    inConsole(<RequestsScreen />);
    await screen.findByRole("table", { name: "Credit requests" });
    // oldest first, across two workspaces
    expect(rowIds()).toEqual([NORDHAFEN_REQ!.id, MERIDIAN_REQ!.id]);
    const first = table().querySelector(`tr[data-request="${NORDHAFEN_REQ!.id}"]`) as HTMLElement;
    expect(first).toHaveTextContent("CR-0193D4B7");
    expect(first).toHaveTextContent("Nordhafen Handel Synthetic");
    expect(first).toHaveTextContent("Month-end close needs the document reader");
    expect(first).toHaveTextContent("3.5 then / 3.5 now");
    expect(first).toHaveTextContent("finance@nordhafen.example");
    const second = table().querySelector(`tr[data-request="${MERIDIAN_REQ!.id}"]`) as HTMLElement;
    expect(second).toHaveTextContent("0 then / 0 now");
    expect(within(second).getByRole("link", { name: "Meridian Exports Synthetic" })).toHaveAttribute("href", `/ops/workspaces/${MERIDIAN}/credits`);
    expect(tab("Open")).toHaveTextContent("2");

    // the tabs switch status
    await user.click(tab("Granted"));
    await waitFor(() => expect(rowIds()).toEqual([GRANTED_REQ!.id]));
    expect(table()).toHaveTextContent("Granted 1,000");
    expect(table()).toHaveTextContent("Note: Welcome aboard.");
    expect(within(table()).queryByRole("button", { name: /Grant credits/ })).toBeNull();
    await user.click(tab("Declined"));
    await waitFor(() => expect(table()).toHaveTextContent("Please use the monthly credits first."));
  });

  it("grant sends if-match and updates", async () => {
    const user = userEvent.setup();
    inConsole(<RequestsScreen />);
    await screen.findByRole("table", { name: "Credit requests" });
    await user.click(within(table()).getByRole("button", { name: "Grant credits to Meridian Exports Synthetic" }));
    const dialog = await screen.findByRole("dialog");
    // the default is 1,500
    expect(within(dialog).getByRole("textbox", { name: /Amount/ })).toHaveValue("1500");

    // above the cap or too many decimals is refused before anything is sent
    const amount = within(dialog).getByRole("textbox", { name: /Amount/ });
    await user.clear(amount);
    await user.type(amount, "100001");
    await user.click(within(dialog).getByRole("button", { name: "Grant" }));
    expect(await within(dialog).findByText(/Enter an amount above 0, up to .*4 decimal places/)).toBeVisible();
    await user.clear(amount);
    await user.type(amount, "1500.12345");
    await user.click(within(dialog).getByRole("button", { name: "Grant" }));
    expect(creditsMockCalls).toEqual([]);

    await user.clear(amount);
    await user.type(amount, "1500");
    await user.type(within(dialog).getByRole("textbox", { name: /Note/ }), "Welcome");
    await user.click(within(dialog).getByRole("button", { name: "Grant" }));

    expect(await screen.findByText("1,500 credits added to Meridian Exports Synthetic.")).toBeVisible();
    expect(creditsMockCalls).toEqual([{ op: "grant", tenantId: MERIDIAN, requestId: MERIDIAN_REQ!.id, ifMatch: '"1"', body: { amount: "1500", note: "Welcome" } }]);
    // the row left the Open tab and is on Granted
    await waitFor(() => expect(rowIds()).toEqual([NORDHAFEN_REQ!.id]));
    await user.click(tab("Granted"));
    await waitFor(() => expect(rowIds()).toContain(MERIDIAN_REQ!.id));
    expect(table().querySelector(`tr[data-request="${MERIDIAN_REQ!.id}"]`)).toHaveTextContent("Granted 1,500");
  });

  it("decline requires note", async () => {
    const user = userEvent.setup();
    inConsole(<RequestsScreen />);
    await screen.findByRole("table", { name: "Credit requests" });
    await user.click(within(table()).getByRole("button", { name: "Decline the request from Nordhafen Handel Synthetic" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    expect(await within(dialog).findByText("Enter a note.")).toBeVisible();
    expect(creditsMockCalls).toEqual([]);

    await user.type(within(dialog).getByRole("textbox", { name: /Note/ }), "Use the monthly credits first");
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    expect(await screen.findByText("Request CR-0193D4B7 from Nordhafen Handel Synthetic declined.")).toBeVisible();
    expect(creditsMockCalls).toEqual([{ op: "decline", tenantId: NORDHAFEN, requestId: NORDHAFEN_REQ!.id, ifMatch: '"1"', body: { note: "Use the monthly credits first" } }]);
    await waitFor(() => expect(rowIds()).toEqual([MERIDIAN_REQ!.id]));
  });

  it("closed and stale conflicts", async () => {
    const user = userEvent.setup();
    inConsole(<RequestsScreen />);
    await screen.findByRole("table", { name: "Credit requests" });

    // someone else resolved Nordhafen first: 409 credit_request_closed, message, and the row is gone after the refetch
    resolveCreditRequestBehindBack(NORDHAFEN_REQ!.id);
    await user.click(within(table()).getByRole("button", { name: "Grant credits to Nordhafen Handel Synthetic" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Grant" }));
    expect(await screen.findByText("Someone already resolved this request.")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(rowIds()).toEqual([MERIDIAN_REQ!.id]));

    // the request changed under us: 412, message, and the retry carries the fresh version
    bumpCreditRequestVersion(MERIDIAN_REQ!.id);
    await user.click(within(table()).getByRole("button", { name: "Decline the request from Meridian Exports Synthetic" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: /Note/ }), "No");
    await user.click(within(dialog).getByRole("button", { name: "Decline" }));
    expect(await screen.findByText("This request changed. Reload and try again.")).toBeVisible();
    expect(creditsMockCalls.at(-1)).toMatchObject({ op: "decline", ifMatch: '"1"' });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(await within(table()).findByRole("button", { name: "Decline the request from Meridian Exports Synthetic" }));
    await user.type(within(await screen.findByRole("dialog")).getByRole("textbox", { name: /Note/ }), "No");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Decline" }));
    await waitFor(() => expect(creditsMockCalls.at(-1)).toMatchObject({ op: "decline", ifMatch: '"2"' }));
    await waitFor(() => expect(screen.getByText("No requests waiting.")).toBeVisible());
  });

  it("add and deduct credits", async () => {
    const user = userEvent.setup();
    inConsole(<WorkspaceCreditsScreen workspaceId={GULF!} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Gulf Line Trading Synthetic" })).toBeVisible();
    expect(screen.getByTestId("ops-credits-balance")).toHaveTextContent("480");
    expect(screen.getByTestId("ops-credits-summary")).toHaveTextContent("Credits available");
    expect(screen.getByTestId("ops-credits-summary")).toHaveTextContent("1,500 / 1,020");
    expect(screen.getByRole("table", { name: "Credit ledger" })).toHaveTextContent("Monthly grant");

    // deduct 200: an adjustment of -200 with an idempotency key
    await user.click(screen.getByRole("button", { name: "Deduct credits" }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Deduct credits" }));
    expect(await within(dialog).findByText("Enter a reason.")).toBeVisible();
    expect(creditsMockCalls).toEqual([]);
    await user.type(within(dialog).getByRole("textbox", { name: /Amount/ }), "200");
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Duplicate top-up");
    await user.click(within(dialog).getByRole("button", { name: "Deduct credits" }));
    expect(await screen.findByText("200 credits deducted from Gulf Line Trading Synthetic.")).toBeVisible();
    expect(creditsMockCalls).toHaveLength(1);
    expect(creditsMockCalls[0]).toMatchObject({ op: "change", tenantId: GULF, body: { kind: "adjustment", amount: "-200", reason: "Duplicate top-up" } });
    expect(creditsMockCalls[0]!.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(screen.getByTestId("ops-credits-balance")).toHaveTextContent("280"));
    expect(screen.getByRole("table", { name: "Credit ledger" })).toHaveTextContent("Duplicate top-up");

    // more than the balance: 409 credits_would_go_negative, inline, dialog stays
    await user.click(screen.getByRole("button", { name: "Deduct credits" }));
    dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: /Amount/ }), "281");
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Too much");
    await user.click(within(dialog).getByRole("button", { name: "Deduct credits" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("That would take the balance below 0.");
    expect(screen.getByTestId("ops-credits-balance")).toHaveTextContent("280");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    // add: a top-up of +1,000.5
    await user.click(screen.getByRole("button", { name: "Add credits" }));
    dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: /Amount/ }), "1000.5");
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Goodwill");
    await user.click(within(dialog).getByRole("button", { name: "Add credits" }));
    expect(await screen.findByText("1,000.5 credits added to Gulf Line Trading Synthetic.")).toBeVisible();
    expect(creditsMockCalls.at(-1)).toMatchObject({ op: "change", body: { kind: "top_up", amount: "1000.5", reason: "Goodwill" } });
    await waitFor(() => expect(screen.getByTestId("ops-credits-balance")).toHaveTextContent("1,280.5"));
  });

  it("rates read only", async () => {
    inConsole(<RatesScreen />);
    const rates = await screen.findByRole("table", { name: "Credit rates" });
    const rows = within(rates).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(9);
    expect(rows[0]).toHaveTextContent("Document pages read");
    expect(rows[0]).toHaveTextContent("1");
    expect(rows[1]).toHaveTextContent("Messages sorted");
    expect(rows[1]).toHaveTextContent("0.1");
    expect(rates).toHaveTextContent("Credits per unit");
    expect(rates).toHaveTextContent("In effect since");
    expect(rates).toHaveTextContent("1 Nov");
    // nothing to edit
    expect(screen.queryByRole("button", { name: /Add|Edit|Save|Change/ })).toBeNull();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  });

  it("reviewer read only", async () => {
    setOpsMock({ me: "reviewer" });
    const { unmount } = inConsole(<RequestsScreen />);
    await screen.findByRole("table", { name: "Credit requests" });
    expect(rowIds()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /Grant|Decline/ })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Actions" })).toBeNull();
    unmount();

    inConsole(<WorkspaceCreditsScreen workspaceId={NORDHAFEN!} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Nordhafen Handel Synthetic" })).toBeVisible();
    expect(screen.getByTestId("ops-credits-balance")).toHaveTextContent("3.5");
    expect(screen.queryByRole("button", { name: /Add credits|Deduct credits/ })).toBeNull();
  });

  it("loading empty error", async () => {
    const user = userEvent.setup();
    setCreditsMock({ list: "empty" });
    const first = inConsole(<RequestsScreen />);
    expect(await screen.findByTestId("ops-credits-loading")).toBeVisible();
    expect(await screen.findByText("No requests waiting.")).toBeVisible();
    await user.click(tab("Granted"));
    expect(await screen.findByText("No granted requests.")).toBeVisible();
    first.unmount();

    setCreditsMock({ list: "error" });
    inConsole(<RequestsScreen />);
    expect(await screen.findByText("Couldn't load the credit requests.")).toBeVisible();
    setCreditsMock({ list: "data" });
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("table", { name: "Credit requests" });
  });

  it("workspace credits not found and failing", async () => {
    inConsole(<WorkspaceCreditsScreen workspaceId="not-a-uuid" />);
    expect(await screen.findByText("This workspace doesn't exist or was removed.")).toBeVisible();
  });
});
