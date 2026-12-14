import { expect, it } from "vitest";
import { marginOf, RateBook } from "../engine";
import { buildDataset } from "../fixtures";

it("distinguishes an unavailable variance from known unchanged costs", () => {
  const shipment = buildDataset().shipments[0];
  const flat = { ...shipment, purchase_factor: "1", freight_actual_usd: shipment.freight_costed_usd };
  const rates = new RateBook("INR", "2026-12-14", "reference");
  expect(marginOf({ ...flat, currency: "XXX" }, rates, "INR")).toMatchObject({ variance: null, driver: null });
  expect(marginOf({ ...flat, currency: "INR" }, rates, "INR").driver).toBe("none");
});
