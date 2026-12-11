import "@/components/ui/__tests__/helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { defineMockOp } from "@/lib/api/core/ops";
import { documentsApi } from "@/lib/api/documents";
import { loadPlanFixture } from "@/lib/api/load-plan";
import { packingListsApi, toWrite, useFinalizePackingList, useSavePackingList } from "@/lib/api/packing-lists";
import { containersApi, useAddContent, useContainers } from "@/lib/api/containers";
import { shipmentContext } from "@/lib/api/shipment-ops/context";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ToastProvider } from "@/components/ui";
import { LoadPlanPanel } from "../load-plan-panel";
import { ContainersTab } from "../containers-tab";

const push = vi.fn();
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }) }));

const S = SHIPMENT_IDS.s0418;
const plain = (v: string | null) => (v ?? "").replace(/[\u00a0\u202f]/g, " ");
const fixture = (id: string) => loadPlanFixture(id);
const restoreMock = () => defineMockOp("get_load_plan", ({ path }) => fixture(path!.shipment_id));

function problem(status: number, code: string) {
  return new ApiError({ status, code, title: code, detail: "server text", type: "about:blank" } as never);
}

function show() {
  return render(
    <Providers>
      <LoadPlanPanel shipmentId={S} />
    </Providers>,
  );
}

beforeEach(() => {
  resetShipmentOps();
  setApiMode("mock");
  setCurrentDemo("demo_ops");
  push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreMock();
  setCurrentDemo(null);
  setApiMode(null);
});

describe("load plan panel", () => {
  it("ac2_warnings_and_tones", async () => {
    show();
    const cards = await screen.findAllByTestId("load-plan-container");
    expect(cards).toHaveLength(2);
    const first = cards[0];
    expect(within(first).getByText("SYNU 123456 7", { exact: false })).toBeTruthy();
    expect(within(first).getByText("22G1")).toBeTruthy();
    expect(within(first).getByText("20 packages")).toBeTruthy();
    const near = within(first).getByText("Above 95 % of payload").closest("li")!;
    expect(near.getAttribute("data-tone")).toBe("warn");
    const mixed = within(first).getByText(/Different dangerous-goods classes in one container/).closest("li")!;
    expect(mixed.getAttribute("data-tone")).toBe("warn");
    expect(within(first).getByText("Typical capacity for this container type - check with the carrier")).toBeTruthy();
    // Unassigned packages: a shipment-level warning with the count.
    const panel = screen.getByTestId("load-plan-panel");
    expect(within(panel).getByText("6 packages not in a container").closest("li")!.getAttribute("data-tone")).toBe("warn");
    expect(within(cards[1]).queryByRole("list", { name: "Warnings" })).toBeNull();
  });

  it("ac2_warnings_and_tones: over is blocking, missing dimensions warns", async () => {
    defineMockOp("get_load_plan", ({ path }) => {
      const p = fixture(path!.shipment_id);
      p.containers[1].warnings = ["over_payload", "over_volume", "missing_dimensions"];
      return p;
    });
    show();
    const cards = await screen.findAllByTestId("load-plan-container");
    const tone = (text: string) => within(cards[1]).getByText(text).closest("li")!.getAttribute("data-tone");
    expect(tone("Over the payload")).toBe("block");
    expect(tone("More than fits by volume")).toBe("block");
    expect(tone("Some packages have no dimensions")).toBe("warn");
  });

  it("ac3_print_clp", async () => {
    const generate = vi.spyOn(documentsApi, "generate").mockResolvedValue({ document_id: "d0c00000-0000-4000-a000-000000000001", doc_number: "CLP/2026/0001" } as never);
    show();
    await screen.findAllByTestId("load-plan-container");
    const button = (await screen.findByRole("button", { name: "Print load plan" })) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(generate).toHaveBeenCalled());
    expect(generate.mock.calls[0][0]).toMatchObject({ type: "CLP", shipment_id: S });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/documents/d0c00000-0000-4000-a000-000000000001/edit"));
  });

  it("ac3_print_clp: disabled with the hint when there is no packing list", async () => {
    const generate = vi.spyOn(documentsApi, "generate");
    defineMockOp("get_load_plan", ({ path }) => ({ ...fixture(path!.shipment_id), packing_list_id: null }));
    show();
    // while the plan loads: disabled without the hint
    expect(screen.queryByText("Save a packing list first")).toBeNull();
    const loadingButton = screen.queryByRole("button", { name: "Print load plan" }) as HTMLButtonElement | null;
    if (loadingButton) expect(loadingButton.disabled).toBe(true);
    await screen.findByText("Save a packing list first");
    const button = screen.getByRole("button", { name: "Print load plan" }) as HTMLButtonElement;
    expect(screen.getByText("Save a packing list first")).toBeTruthy();
    expect(button.getAttribute("aria-describedby")).toBe(screen.getByText("Save a packing list first").id);
    fireEvent.click(button);
    expect(generate).not.toHaveBeenCalled();
  });

  it("ac3_print_clp: a 409 no_packing_list from the server shows the same hint", async () => {
    vi.spyOn(documentsApi, "generate").mockRejectedValue(problem(409, "no_packing_list"));
    show();
    const button = (await screen.findByRole("button", { name: "Print load plan" })) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText("The load plan couldn't be drafted.")).toBeTruthy();
    expect(screen.getAllByText("Save a packing list first").length).toBeGreaterThan(0);
    expect(push).not.toHaveBeenCalled();
  });

  describe("ac4_refetch_on_change", () => {
    async function refetches(run: (helpers: { client: QueryClient; wrapper: (p: { children: ReactNode }) => ReactNode }) => Promise<void>) {
      let calls = 0;
      defineMockOp("get_load_plan", ({ path }) => {
        calls += 1;
        return fixture(path!.shipment_id);
      });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
          <ToastProvider>{children}</ToastProvider>
        </QueryClientProvider>
      );
      render(<LoadPlanPanel shipmentId={S} />, { wrapper });
      await screen.findAllByTestId("load-plan-container");
      expect(calls).toBe(1);
      await run({ client, wrapper });
      await waitFor(() => expect(calls).toBeGreaterThan(1));
    }

    it("finalising the packing list", async () => {
      await refetches(async ({ wrapper }) => {
        const { result } = renderHook(() => useFinalizePackingList(S), { wrapper });
        act(() => result.current.mutate({}));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
      });
    });

    it("saving the packing list", async () => {
      await refetches(async ({ wrapper }) => {
        const { result } = renderHook(() => useSavePackingList(S), { wrapper });
        const current = await packingListsApi.get(S);
        act(() => result.current.mutate({ body: toWrite(current) }));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
      });
    });

    it("adding container content", async () => {
      await refetches(async ({ wrapper }) => {
        const { result } = renderHook(() => ({ list: useContainers(S), add: useAddContent(S) }), { wrapper });
        await waitFor(() => expect(result.current.list.data?.length).toBeGreaterThan(0));
        const line = shipmentContext(S).lines[0];
        // The seeded line is fully allocated: free one package row first (setup, not under test).
        const first = result.current.list.data![0];
        await containersApi.removeContent(S, first.id, first.contents![0].id);
        act(() => result.current.add.mutate({ containerId: first.id, body: { shipment_line_id: line.id, packages_count: 1 } }));
        await waitFor(() => expect(result.current.add.isSuccess).toBe(true));
      });
    });
  });

  it("ac5_states_and_a11y", async () => {
    show();
    // loading
    expect(screen.getByRole("status", { name: "Loading the load plan" })).toBeTruthy();
    const cards = await screen.findAllByTestId("load-plan-container");
    // bars carry their text for screen readers
    const meters = within(cards[0]).getAllByRole("meter");
    expect(meters).toHaveLength(2);
    expect(meters[0].getAttribute("aria-label")).toBe("Payload");
    expect(plain(meters[0].getAttribute("aria-valuetext"))).toMatch(/27,000 kg of 28,200 kg \(95\.7 %\)/);
    expect(meters[0].getAttribute("aria-valuenow")).toBe("96");
    expect(plain(meters[1].getAttribute("aria-valuetext"))).toMatch(/24 CBM of 33\.1 CBM \(72\.5 %\)/);
    // the lines inside
    expect(within(cards[0]).getByText("Industrial adhesive, 200 L drums", { exact: false })).toBeTruthy();
  });

  it("ac5_states_and_a11y: unknown capacity has no bar", async () => {
    defineMockOp("get_load_plan", ({ path }) => {
      const p = fixture(path!.shipment_id);
      Object.assign(p.containers[1], { volume_cbm: null });
      return p;
    });
    show();
    const cards = await screen.findAllByTestId("load-plan-container");
    expect(within(cards[1]).queryAllByRole("meter")).toHaveLength(0);
    expect(within(cards[1]).getAllByText("Capacity unknown")).toHaveLength(2);
    expect(within(cards[1]).getByText("Volume unknown")).toBeTruthy();
    expect(within(cards[1]).queryByText(/0 CBM/)).toBeNull();
    expect(within(cards[1]).queryByText(/Typical capacity/)).toBeNull();
  });

  it("ac5_states_and_a11y: empty, error and no access", async () => {
    defineMockOp("get_load_plan", ({ path }) => ({ ...fixture(path!.shipment_id), containers: [], unassigned_packages: 0, warnings: [] }));
    const empty = show();
    expect(await screen.findByText("Nothing to plan yet")).toBeTruthy();
    empty.unmount();

    defineMockOp("get_load_plan", () => {
      throw problem(500, "server_error");
    });
    const failed = show();
    expect(await screen.findByText("The load plan didn't load.")).toBeTruthy();
    defineMockOp("get_load_plan", ({ path }) => fixture(path!.shipment_id));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findAllByTestId("load-plan-container")).length).toBe(2);
    failed.unmount();

    defineMockOp("get_load_plan", () => {
      throw problem(403, "forbidden");
    });
    show();
    expect(await screen.findByText("You don't have access to the load plan.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("load plan in the containers tab", () => {
  const facts = (over: Record<string, unknown>) => ({ ...shipmentContext(SHIPMENT_IDS.s0418), ...over }) as never;
  const mount = (over: Record<string, unknown>) =>
    render(
      <Providers>
        <ContainersTab facts={facts(over)} />
      </Providers>,
    );

  it("shows for sea FCL", async () => {
    mount({ mode: "sea", is_fcl: true });
    expect(await screen.findByTestId("load-plan-panel")).toBeTruthy();
  });

  it("stays hidden for LCL and for air", async () => {
    const lcl = mount({ mode: "sea", is_fcl: false });
    await screen.findByTestId("packing-card");
    expect(screen.queryByTestId("load-plan-panel")).toBeNull();
    lcl.unmount();
    mount({ mode: "air", is_fcl: false });
    await screen.findByTestId("packing-card");
    expect(screen.queryByTestId("load-plan-panel")).toBeNull();
  });
});
