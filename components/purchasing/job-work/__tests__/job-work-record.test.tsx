import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core";
import { defineMockOp } from "@/lib/api/core/ops";
import { jobWorkApi } from "@/lib/api/job-work/api";
import { registerJobWorkMockOps, resetJobWorkMock } from "@/lib/api/job-work/mock";
import { preconditionFailed, setMockPermissions } from "@/lib/api/products/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { JobWorkRecord } from "../job-work-record";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing/job-work/x", useSearchParams: () => new URLSearchParams() }));

let perms = ["trade:read", "trade:write", "costs:read"];
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(perms), ready: true }) }));

const draft = "0000007a-0000-7000-8000-000000000001";
const partly = "0000007a-0000-7000-8000-000000000002";
const issued = "0000007a-0000-7000-8000-000000000003";

beforeEach(() => {
  setCurrentDemo("demo_owner");
  setApiMode("mock");
  perms = ["trade:read", "trade:write", "costs:read"];
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  resetJobWorkMock();
  registerJobWorkMockOps();
  setMockPermissions(null);
});

/** A record action: a header button, or an item of the More actions menu when it doesn't fit. */
async function act(name: string) {
  await screen.findByTestId("jw-balance");
  const direct = screen.queryAllByRole("button", { name });
  if (direct.length) return fireEvent.click(direct[0]);
  const more = screen.getByRole("button", { name: "More actions" });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
  fireEvent.keyDown(more, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

describe("ac2_balance_and_receipts", () => {
  it("shows the balance with a warn tone and the loss percentage when loss is above the allowed", async () => {
    renderWithProviders(<JobWorkRecord id={partly} />);
    const balance = await screen.findByTestId("jw-balance");
    expect(balance.getAttribute("data-result")).toBe("warn");
    expect(balance.textContent).toMatch(/3\.8/);
    expect(balance.textContent).toMatch(/above the 3% allowed/);
    expect((await screen.findAllByTestId("jw-receipt")).length).toBe(1);
  });

  it("shows an ok balance for an order with nothing lost beyond the allowance", async () => {
    renderWithProviders(<JobWorkRecord id={issued} />);
    const balance = await screen.findByTestId("jw-balance");
    expect(balance.getAttribute("data-result")).not.toBe("warn");
  });
});

describe("ac2_receive_drawer", () => {
  it("opens the receipt form for an order with material at the job worker and rejects an empty receipt", async () => {
    renderWithProviders(<JobWorkRecord id={issued} />);
    await act("Receive");
    const drawer = await screen.findByRole("dialog");
    expect(within(drawer).getByTestId("receipt-line-1")).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: "Record receipt" }));
    expect((await jobWorkApi.get(issued)).receipts.length).toBe(0);
  });
});

describe("ac1_issue_material", () => {
  it("lists the material issued with its lot and challan", async () => {
    renderWithProviders(<JobWorkRecord id={issued} />);
    const rows = await screen.findAllByTestId("jw-issue-row");
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toMatch(/CH-2612\/007/);
  });

  it("opens the issue drawer on a draft order and rejects a quantity above the lot's free stock with the free quantity named", async () => {
    renderWithProviders(<JobWorkRecord id={draft} />);
    await act("Issue material");
    const drawer = await screen.findByRole("dialog");
    fireEvent.click(within(drawer).getByRole("combobox", { name: /From lot/ }));
    const lotOption = await waitFor(() => {
      const o = screen.getAllByRole("option").find((x) => /free/.test(x.textContent ?? ""));
      if (!o) throw new Error("lots not loaded");
      return o;
    });
    fireEvent.click(lotOption);
    const qty = within(drawer).getByLabelText(/Quantity/);
    fireEvent.change(qty, { target: { value: "99999999" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Issue material" }));
    expect(await within(drawer).findByText(/has only .* free/)).toBeTruthy();
  });
});

describe("ac3_vendor_bills", () => {
  it("lists linked bills with a link that opens the bill record", async () => {
    renderWithProviders(<JobWorkRecord id={partly} />);
    const bills = await screen.findAllByTestId("jw-bill");
    expect(bills.length).toBe(1);
    expect(bills[0].textContent).toMatch(/KS-0457/);
    const link = within(bills[0]).getAllByRole("link")[0];
    expect(link.getAttribute("href")).toMatch(/^\/payments\/costs\?segment=supplier&id=/);
  });

  it("unlinks a bill", async () => {
    renderWithProviders(<JobWorkRecord id={partly} />);
    await screen.findAllByTestId("jw-bill");
    fireEvent.click(screen.getByRole("button", { name: /^Unlink / }));
    await waitFor(() => expect(screen.queryAllByTestId("jw-bill").length).toBe(0));
  });

  it("hides the bills for a role without costs", async () => {
    perms = ["trade:read"];
    setMockPermissions(["trade:read"]);
    renderWithProviders(<JobWorkRecord id={partly} />);
    await screen.findByTestId("jw-balance");
    expect(screen.queryAllByTestId("jw-bill").length).toBe(0);
    expect(screen.getByText("Bills are hidden for your role.")).toBeTruthy();
  });
});

describe("ac4_transitions_and_edit", () => {
  it("offers Edit only on a draft order", async () => {
    const { unmount } = renderWithProviders(<JobWorkRecord id={draft} />);
    expect(await screen.findByRole("button", { name: "Edit" })).toBeTruthy();
    unmount();
    renderWithProviders(<JobWorkRecord id={issued} />);
    await screen.findByTestId("jw-balance");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("asks for a reason before cancelling and then moves the order", async () => {
    renderWithProviders(<JobWorkRecord id={draft} />);
    await act("Cancel order");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel order" }));
    expect(await within(dialog).findByText("Give a reason")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Job worker closed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel order" }));
    await waitFor(async () => expect((await jobWorkApi.get(draft)).status).toBe("cancelled"));
  });

  it("shows the conflict banner when the server answers 412", async () => {
    defineMockOp("transition_job_work_order", async () => {
      throw preconditionFailed("stale", "The order changed.");
    });
    renderWithProviders(<JobWorkRecord id={issued} />);
    await act("Start processing");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Start processing" }));
    expect(await screen.findByText(/Someone changed this order/)).toBeTruthy();
  });
});
