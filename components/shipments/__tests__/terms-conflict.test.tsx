import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { mockShipmentsApi, resetShipmentsMock, type ShipmentDetail } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { TermsDialog } from "../dialogs/terms-dialog";
import type { ShipmentRecordCtx } from "../record/context";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/shipments/EXP-0418", useSearchParams: () => new URLSearchParams() }));

let detail: ShipmentDetail;
beforeAll(async () => {
  detail = await mockShipmentsApi.get(shipmentId(1));
});
afterEach(() => resetShipmentsMock());

const ctxOf = (d: ShipmentDetail): ShipmentRecordCtx => ({ routeKey: d.ref, id: d.id, detail: d, summary: undefined, canWrite: true, canFinance: true, readOnly: false, railVisible: false, href: (tab) => `/shipments/${d.ref}/${tab}`, open: vi.fn() });

describe("TermsDialog 412 (#337)", () => {
  it("goes non-modal while the conflict dialog is open, so the dialog can be clicked", async () => {
    render(
      <Providers>
        <TermsDialog ctx={ctxOf(detail)} open onClose={vi.fn()} />
      </Providers>,
    );
    const notes = await screen.findByLabelText("Notes");
    await mockShipmentsApi.update(detail.id, { notes: "Alpha" }, { ifMatch: `W/"${detail.version}"` }); // someone saved first
    fireEvent.change(notes, { target: { value: "Bravo" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const save = await screen.findByRole("button", { name: "Save with my choices" }, { timeout: 3000 });
    expect(document.body.style.pointerEvents).not.toBe("none");
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save with my choices" })).toBeNull());
    expect((await mockShipmentsApi.get(detail.id)).notes).toBe("Bravo");
  });
});
