import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RecordRail } from "../record/record-page";

vi.mock("@/lib/dates", async (load) => ({ ...(await load<typeof import("@/lib/dates")>()), dayKey: () => "2026-12-14" }));

it("counts quotation validity, LC shipment and expiry by workspace calendar days", () => {
  render(<RecordRail rail={{ deadlines: [
    { id: "validity", label: "Valid until", at: "2026-12-28" },
    { id: "shipment", label: "Ship by", at: "2027-01-18" },
    { id: "expiry", label: "Expiry", at: "2027-02-15" },
  ] }} />);
  for (const days of [14, 35, 63]) expect(screen.getByText("in " + days + " days")).toBeInTheDocument();
});
