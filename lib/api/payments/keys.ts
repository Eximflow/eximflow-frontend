/** Query key prefixes of the money domains and what each kind of change makes stale (no React here). */
import type { QueryKey } from "@tanstack/react-query";

/** First segments of every money query key (opKey uses the path's first segment). */
export const MONEY_DOMAINS = {
  invoices: ["invoices"],
  reminders: ["reminders"],
  payments: ["payments"],
  realisations: ["realisations"],
  irms: ["irms"],
  ebrcs: ["ebrcs"],
  incentives: ["incentives"],
  fxRates: ["fx-rates"],
  /** P1 resources not in openapi.json (keys under the "money" prefix). */
  p1: ["money"],
} as const satisfies Record<string, QueryKey>;

/** What a change to one kind of money record makes stale. */
export const AFFECTS: Readonly<Record<string, readonly QueryKey[]>> = {
  invoice: [MONEY_DOMAINS.invoices, MONEY_DOMAINS.payments, MONEY_DOMAINS.reminders, MONEY_DOMAINS.realisations, MONEY_DOMAINS.incentives],
  invoice_note: [MONEY_DOMAINS.invoices, MONEY_DOMAINS.payments, MONEY_DOMAINS.reminders],
  reminder: [MONEY_DOMAINS.reminders, MONEY_DOMAINS.invoices, MONEY_DOMAINS.payments, ["approvals"], ["me", "nav-counts"]],
  payment: [MONEY_DOMAINS.payments, MONEY_DOMAINS.invoices, MONEY_DOMAINS.reminders, MONEY_DOMAINS.realisations, MONEY_DOMAINS.irms],
  realisation: [MONEY_DOMAINS.realisations, MONEY_DOMAINS.payments, MONEY_DOMAINS.ebrcs],
  remittance: [MONEY_DOMAINS.irms, MONEY_DOMAINS.realisations, MONEY_DOMAINS.invoices],
  certificate: [MONEY_DOMAINS.ebrcs, MONEY_DOMAINS.realisations, MONEY_DOMAINS.payments],
  incentive: [MONEY_DOMAINS.incentives, MONEY_DOMAINS.payments, ["approvals"]],
  settings: [MONEY_DOMAINS.payments, MONEY_DOMAINS.reminders],
  p1: [MONEY_DOMAINS.p1, MONEY_DOMAINS.realisations, MONEY_DOMAINS.incentives],
  /** RLS-05 requests (the list under "money"); a decision also changes the records (`realisation`). */
  realisation_request: [["money", "realisation-requests"]],
};

