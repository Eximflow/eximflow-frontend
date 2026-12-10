/** Invoices, credit/debit notes and reminders (INV-01…03, REM-01): interface, adapters, hooks and rules. */
import { registerMoneyStream } from "@/lib/api/payments/stream";
import { registerInvoiceMockOps } from "./mock";

registerInvoiceMockOps();
registerMoneyStream();

export type * from "./api";
export { invoicesApi, invoicesMock, registerInvoiceMockOps } from "./mock";
export { invoicesHttp } from "./http";
export * from "./hooks";
export * from "./logic";
export * from "./tax";
