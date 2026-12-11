import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core";
import { defineMockOp } from "@/lib/api/core/ops";
import { setMockPermissions } from "@/lib/api/products/mock-kit";
import { registerJobWorkMockOps, resetJobWorkMock } from "@/lib/api/job-work/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { JobWorkScreen } from "../job-work-screen";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/purchasing/job-work", useSearchParams: () => new URLSearchParams() }));

let perms = ["trade:read", "trade:write"];
vi.mock("@/components/products/shared", async (orig) => ({ ...(await orig<typeof import("@/components/products/shared")>()), usePermSet: () => ({ perms: new Set(perms), ready: true }) }));

beforeEach(() => {
  setCurrentDemo("demo_owner");
  setApiMode("mock");
  perms = ["trade:read", "trade:write"];
  push.mockClear();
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
    await waitFor(() => expect(screen.queryByText("JW-26-0002")).toBeNull());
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
