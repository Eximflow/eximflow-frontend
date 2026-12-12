import { ENTITY_HK, ENTITY_IN } from "@/lib/api/entities/fixtures";
import type { EInvoiceScope } from "./logic";

/** Synthetic scheme facts for the mock: an Indian entity has the IRN scheme (unanswered), a Hong Kong one has none. */
export function schemeFixtures(): Record<string, EInvoiceScope[]> {
  return {
    [ENTITY_IN]: [
      {
        scheme_code: "IN-IRN",
        scheme_name: "India GST e-invoice (IRN)",
        issued_through: "Invoice Registration Portal (IRP)",
        phases: [
          { starts: "2020-10-01", scope: "Businesses with annual turnover above 500 crore", threshold: "5000000000", currency: "INR" },
          { starts: "2022-10-01", scope: "Businesses with annual turnover above 20 crore", threshold: "200000000", currency: "INR" },
          { starts: "2023-08-01", scope: "Businesses with annual turnover above 5 crore", threshold: "50000000", currency: "INR" },
        ],
        status: "current",
        in_scope: null,
        since: null,
        basis: null,
        version: null,
      },
      {
        scheme_code: "IN-EWB",
        scheme_name: "India e-way bill",
        issued_through: "E-way bill portal",
        phases: [{ starts: "2018-04-01", scope: "Movement of goods worth more than 50,000 rupees", threshold: "50000", currency: "INR" }],
        status: "current",
        in_scope: true,
        since: "2018-04-01",
        basis: "Moves goods between states.",
        version: 2,
      },
    ],
    [ENTITY_HK]: [],
  };
}
