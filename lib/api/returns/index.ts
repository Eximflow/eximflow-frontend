/**
 * Returns of rejected goods (RET-01 list, RET-02 record) and the re-import shipment (ADR 0413). Importing this module
 * registers the mock operations (mock mode).
 *
 *   import { useReturns, useReturn, useAgreeReturn, nextMoves, allowances } from "@/lib/api/returns";
 */
import { registerReturnMocks } from "./mock";

registerReturnMocks();

export * from "./types";
export * from "./logic";
export * from "./hooks";
export { resetReturnsMock } from "./mock";
