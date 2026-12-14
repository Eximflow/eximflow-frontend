import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SHIPMENT_BY_REF } from "@/lib/api/customs/directory";
import * as lookup from "@/lib/api/customs/lookup";
import { resetCustomsDb } from "@/lib/api/customs/mock";
import "@/lib/api/customs/adapter";
import { DeclarationEditor } from "@/components/customs/declaration-editor";
import { NewBillDialog } from "@/components/bank/new-bill-dialog";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/customs" }));

beforeEach(() => {
  resetCustomsDb();
  setApiMode("mock");
  setCurrentDemo("demo_ops");
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

it("lets the declaration save handler navigate without firing the cancel redirect", async () => {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const shipment = await lookup.getShipment(SHIPMENT_BY_REF["EXP-0431"]);
  render(<Providers><DeclarationEditor open shipment={shipment} prefill={{ customs_office: "INNSA1", value: "63225.00", exchange_rate: "84.10", data: { sb_type: "free", igst_status: "bond" } }} onSaved={onSaved} onClose={onClose} /></Providers>);
  fireEvent.click(await screen.findByRole("button", { name: "Save as draft" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(onClose).not.toHaveBeenCalled();
});

it("prefills an export absent from search results and respects manual removal", async () => {
  vi.spyOn(lookup, "useShipmentSearch").mockReturnValue({ data: [], isFetching: false } as unknown as ReturnType<typeof lookup.useShipmentSearch>);
  render(<Providers><NewBillDialog open shipmentId={SHIPMENT_BY_REF["EXP-0431"]} onCreated={vi.fn()} onClose={vi.fn()} /></Providers>);
  const chip = { name: "Remove EXP-0431" };
  fireEvent.click(await screen.findByRole("button", chip));
  await waitFor(() => expect(screen.queryByRole("button", chip)).toBeNull());
});
