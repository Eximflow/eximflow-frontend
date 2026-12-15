import "@/components/ui/__tests__/helpers";
import { CutoffsDialog } from "../cutoffs-dialog";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { setApiMode } from "@/lib/api/core/config";
import { makeTranslator } from "@/lib/i18n";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { shipmentContext } from "@/lib/api/shipment-ops/context";
import { containersRead, opsOf, resetShipmentOps } from "@/lib/api/shipment-ops/state";
import { Providers } from "@/components/ui/__tests__/helpers";
import { shippingInstructionsApi } from "@/lib/api/shipping-instructions";
import { useCutoffs } from "../use-cutoffs";
import { BookingTab } from "../booking-tab";
import { ContainerDrawer } from "../container-drawer";
import { cutoffLabel, isShipmentClosed, qty, trimZeros } from "../shared";

const t = makeTranslator("shipment-ops");

beforeEach(() => {
  resetShipmentOps();
  setApiMode("mock");
});
afterEach(() => setApiMode(null));

describe("shared helpers", () => {
  it("trims the API's 4 places without touching integers", () => {
    expect(trimZeros("15600.0000")).toBe("15600");
    expect(trimZeros("10.5000")).toBe("10.5");
    expect(trimZeros("2230")).toBe("2230");
    expect(trimZeros(null)).toBe("");
  });

  it("prints quantities with trade units", () => {
    expect(qty({ value: "15600.0000", unit: "KGM" }).replace(/[^0-9a-z.]/gi, "")).toBe("15600kg");
    expect(qty({ value: "17.6000", unit: "MTQ" })).toMatch(/17\.6/);
  });

  it("names air cut-offs for cargo acceptance", () => {
    expect(cutoffLabel(t, "cy", true)).toBe("Cargo acceptance");
    expect(cutoffLabel(t, "cy", false)).toBe("CY cut-off");
  });
});

describe("closed shipments", () => {
  it("treats closed and cancelled shipments as read-only", () => {
    expect(isShipmentClosed({ status: "closed" })).toBe(true);
    expect(isShipmentClosed({ status: "cancelled" })).toBe(true);
    expect(isShipmentClosed({ status: "open" })).toBe(false);
    expect(isShipmentClosed({ status: "on_hold" })).toBe(false);
    expect(isShipmentClosed({})).toBe(false);
  });

  it("EXP-0377 (closed) shows the notice and no write actions", async () => {
    const facts = { ...shipmentContext(SHIPMENT_IDS.s0379) };
    render(
      <Providers>
        <BookingTab facts={facts} />
      </Providers>,
    );
    expect(await screen.findByText("This shipment is closed")).toBeTruthy();
    expect(await screen.findByText("ONE Harmony · 0218E")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit cut-offs" })).toBeNull();
    expect(screen.queryByRole("button", { name: "More booking actions" })).toBeNull();
  });
});

describe("SHP-03d Booking tab", () => {
  it("shows the current booking and its cut-offs in the port's time", async () => {
    const facts = { ...shipmentContext(SHIPMENT_IDS.s0418) };
    render(
      <Providers>
        <BookingTab facts={facts} />
      </Providers>,
    );
    expect(await screen.findByText("Northern Star · 0471W")).toBeTruthy();
    const cutoffs = await screen.findByTestId("cutoffs");
    for (const k of ["si", "vgm", "cy", "doc"]) expect(within(cutoffs).getByTestId(`cutoff-${k}`)).toBeTruthy();
    expect(within(cutoffs).getAllByText(/IST/).length).toBeGreaterThan(0);
  });

  it("offers to record a booking when there is none", async () => {
    const facts = { ...shipmentContext(SHIPMENT_IDS.s0433) };
    render(
      <Providers>
        <BookingTab facts={facts} />
      </Providers>,
    );
    expect(await screen.findByText(t("booking.emptyTitle"))).toBeTruthy();
  });
});

describe("SHP-09 Container", () => {
  it.each(["add", "save"] as const)("persists an uncommitted final seal once on %s", async (action) => {
    const facts = shipmentContext(SHIPMENT_IDS.s0418);
    const others = containersRead(opsOf(facts.id));
    const container = action === "save" ? others[0] : null;
    const previous = [...(container?.seal_numbers ?? [])];
    const close = vi.fn();
    render(<Providers><ContainerDrawer facts={facts} container={container} others={others} onClose={close} /></Providers>);
    const input = await screen.findByRole("textbox", { name: /Seal numbers/ });
    fireEvent.change(input, { target: { value: "QA-FIRST," } });
    fireEvent.change(input, { target: { value: " QA-SEAL-04 " } });
    fireEvent.click(screen.getByRole("button", { name: t(`containerForm.${action}`) }));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    const saved = containersRead(opsOf(facts.id)).find((row) => row.seal_numbers.includes("QA-FIRST"));
    expect(saved?.seal_numbers).toEqual([...previous, "QA-FIRST", "QA-SEAL-04"]);
  });

  it("validates a duplicate pending seal before saving", async () => {
    const facts = shipmentContext(SHIPMENT_IDS.s0418);
    const close = vi.fn();
    render(<Providers><ContainerDrawer facts={facts} container={null} others={[]} onClose={close} /></Providers>);
    const input = await screen.findByRole("textbox", { name: /Seal numbers/ });
    fireEvent.change(input, { target: { value: "QA-FIRST," } });
    fireEvent.change(input, { target: { value: " qa-first " } });
    fireEvent.click(screen.getByRole("button", { name: t("containerForm.add") }));
    expect(await screen.findByText(t("containerForm.seal.seal_duplicate"))).toBeTruthy();
    expect(close).not.toHaveBeenCalled();
  });

  it("checks the ISO 6346 digit live and offers the fix", async () => {
    const facts = { ...shipmentContext(SHIPMENT_IDS.s0418) };
    const others = containersRead(opsOf(facts.id));
    render(
      <Providers>
        <ContainerDrawer facts={facts} container={null} others={others} onClose={() => {}} />
      </Providers>,
    );
    const input = await screen.findByLabelText(/Container number/);
    fireEvent.change(input, { target: { value: "csqu 305438 4" } });
    await waitFor(() => expect(screen.getByText(t("container.number.check_digit", { expected: 3, actual: "4" }))).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Use CSQU 305438 3/ }));
    expect((input as HTMLInputElement).value).toBe("CSQU 305438 3");
  });

  it("refuses a number already on the shipment", async () => {
    const facts = { ...shipmentContext(SHIPMENT_IDS.s0418) };
    const others = containersRead(opsOf(facts.id));
    render(
      <Providers>
        <ContainerDrawer facts={facts} container={null} others={others} onClose={() => {}} />
      </Providers>,
    );
    const input = await screen.findByLabelText(/Container number/);
    fireEvent.change(input, { target: { value: others[0].container_number! } });
    await waitFor(() => expect(screen.getByText(t("container.number.container_exists"))).toBeTruthy());
  });
});

it("waits for goods before loading shipping instructions for booking cut-offs", async () => {
  const read = vi.spyOn(shippingInstructionsApi, "get");
  try {
    const facts = shipmentContext(SHIPMENT_IDS.s0418);
    const { rerender } = renderHook((loaded: boolean) => useCutoffs(loaded ? facts : { ...facts, lines: [] }), {
      wrapper: Providers,
      initialProps: false,
    });
    expect(read).not.toHaveBeenCalled();
    rerender(true);
    await waitFor(() => expect(read).toHaveBeenCalledWith(facts.id, expect.anything()));
  } finally {
    read.mockRestore();
  }
});

it("saves SI and VGM together against successive shipment revisions", async () => {
  const facts = { ...shipmentContext(SHIPMENT_IDS.s0418) };
  const close = vi.fn();
  const booking = structuredClone(opsOf(facts.id).bookings[0]);
  render(<Providers><CutoffsDialog facts={facts} booking={booking} dgOn={false} onClose={close} /></Providers>);
  for (const kind of ["si", "vgm"]) {
    const row = await screen.findByTestId("cutoff-edit-" + kind);
    fireEvent.click(within(row).getByRole("button", { name: /^Clear ·/ }));
  }
  fireEvent.click(screen.getByRole("button", { name: "Save 2 changes" }));
  await waitFor(() => expect(opsOf(facts.id).bookings[0]).toMatchObject({ si_cutoff: null, vgm_cutoff: null }));
  expect(close).toHaveBeenCalledOnce();
});
