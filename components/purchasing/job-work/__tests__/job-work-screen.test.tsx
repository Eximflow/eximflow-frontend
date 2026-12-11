import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core";
import { defineMockOp } from "@/lib/api/core/ops";
import { setMockPermissions } from "@/lib/api/products/mock-kit";
import { jobWorkApi } from "@/lib/api/job-work/api";
import { registerJobWorkMockOps, resetJobWorkMock } from "@/lib/api/job-work/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { JobWorkScreen } from "../job-work-screen";

const push = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing/job-work", useSearchParams: () => search }));

let perms = ["trade:read", "trade:write"];
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(perms), ready: true }) }));

beforeEach(() => {
  setCurrentDemo("demo_owner");
  setApiMode("mock");
  perms = ["trade:read", "trade:write"];
  push.mockClear();
  search = new URLSearchParams();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  resetJobWorkMock();
  registerJobWorkMockOps();
  setMockPermissions(null);
});

describe("ac5_list_states", () => {
  it("lists the orders with status and a warn tone on a balance over the allowed loss", async () => {
    renderWithProviders(<JobWorkScreen />);
    expect((await screen.findAllByText("JW-26-0002")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("JW-26-0001").length).toBeGreaterThan(0);
    expect(screen.getAllByText("JW-26-0003").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Partly received").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Loss 3\.8%/).length).toBeGreaterThan(0);
  });

  it("shows the no-access state without trade:read", async () => {
    perms = [];
    renderWithProviders(<JobWorkScreen />);
    expect(await screen.findByText(/Your role can.t open job work/)).toBeTruthy();
    expect(screen.queryByText("JW-26-0002")).toBeNull();
    expect(screen.queryByRole("button", { name: /New job work order/ })).toBeNull();
  });

  it("hides New job work order without trade:write", async () => {
    perms = ["trade:read"];
    renderWithProviders(<JobWorkScreen />);
    await screen.findAllByText("JW-26-0002");
    expect(screen.queryByRole("button", { name: /New job work order/ })).toBeNull();
  });

  it("opens the create dialog for a writer", async () => {
    renderWithProviders(<JobWorkScreen />);
    await screen.findAllByText("JW-26-0002");
    fireEvent.click(screen.getByRole("button", { name: /New job work order/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Create order")).toBeTruthy();
  });

  it("ac1_create: creates an order from the dialog and opens its record", async () => {
    renderWithProviders(<JobWorkScreen />);
    await screen.findAllByText("JW-26-0002");
    fireEvent.click(screen.getByRole("button", { name: /New job work order/ }));
    const dialog = await screen.findByRole("dialog");
    const type = async (name: RegExp, query: string, option: RegExp) => {
      const input = within(dialog).getByRole("combobox", { name });
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: query } });
      fireEvent.click(await waitFor(() => {
        const o = screen.queryAllByRole("option").find((x) => option.test(x.textContent ?? ""));
        if (!o) throw new Error("no option");
        return o;
      }));
    };
    await type(/Job worker/, "Mekong", /Mekong Textile/);
    fireEvent.change(within(dialog).getByLabelText(/^Process/), { target: { value: "Calendering" } });
    await type(/Expected product/, "Poplin", /oplin/);
    fireEvent.change(within(dialog).getByLabelText(/Expected quantity/), { target: { value: "500" } });
    // The product proposes its own unit once it has loaded.
    await waitFor(() => expect((within(dialog).getByRole("combobox", { name: /^Unit/ }) as HTMLInputElement).value).toBe("Metre"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Create order" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(push.mock.calls[0][0]).toMatch(/^\/purchasing\/job-work\/[0-9a-f-]{36}$/);
    const made = await jobWorkApi.page({});
    expect(made.items.some((o) => o.process === "Calendering" && o.status === "draft")).toBe(true);
  });

  it("ac5_filters: the status and job worker filters are sent to the server and narrow the list", async () => {
    search = new URLSearchParams([["f", "status:in:issued"]]);
    const spy = vi.spyOn(jobWorkApi, "page");
    renderWithProviders(<JobWorkScreen />);
    expect((await screen.findAllByText("JW-26-0003")).length).toBeGreaterThan(0);
    expect(screen.queryByText("JW-26-0002")).toBeNull();
    expect(spy.mock.calls.some(([q]) => q?.status === "issued")).toBe(true);
    cleanup();
    const worker = (await jobWorkApi.get("0000007a-0000-7000-8000-000000000002")).job_worker_id;
    search = new URLSearchParams([["f", `worker:in:${worker}`]]);
    renderWithProviders(<JobWorkScreen />);
    expect((await screen.findAllByText("JW-26-0002")).length).toBeGreaterThan(0);
    expect(screen.queryByText("JW-26-0003")).toBeNull();
    expect(spy.mock.calls.some(([q]) => q?.job_worker_id === worker)).toBe(true);
    spy.mockRestore();
  });

  it("shows the empty state when there are no orders", async () => {
    defineMockOp("list_job_work_orders", async () => ({ items: [], next_cursor: null, has_more: false }) as never);
    renderWithProviders(<JobWorkScreen />);
    expect(await screen.findByText("No job work yet")).toBeTruthy();
  });

  it("shows an error state with a retry when the list fails", async () => {
    defineMockOp("list_job_work_orders", async () => {
      throw new Error("boom");
    });
    renderWithProviders(<JobWorkScreen />);
    expect(await screen.findByRole("button", { name: /Try again|Retry/ })).toBeTruthy();
  });
});
