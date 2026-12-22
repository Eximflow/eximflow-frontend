/** Frozen warm-water shrimp lines of the Indian schedule (ITC-HS 0306.17), for the mock adapters only. */
import type { Schema } from "@/lib/api/core/typed";

const EDITION = "DGFT Appendix 4R w.e.f. 2024-10-10";

const line = (code: string, description: string): Schema<"TariffLineRead"> => ({
  country: "IN",
  code,
  formatted: `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6)}`,
  schedule: "ITC-HS",
  hs6: code.slice(0, 6),
  description,
  unit: "KGM",
  edition: EDITION,
});

export const SHRIMP_TARIFF = [
  line("03061711", "Scampi, frozen, accelerated freeze-dried"),
  line("03061719", "Scampi, frozen, other than freeze-dried"),
  line("03061720", "Shrimps, vannamei, frozen"),
  line("03061730", "Shrimps, Indian white, frozen"),
  line("03061740", "Shrimps, black tiger, frozen"),
  line("03061750", "Shrimps, flower, frozen"),
  line("03061790", "Shrimps and prawns, warm-water, frozen, other"),
];

export const SHRIMP_LINES: Schema<"DatedTariffLineRead">[] = SHRIMP_TARIFF.map((l) => ({ ...l, valid_from: "2024-10-10", valid_to: null }));
