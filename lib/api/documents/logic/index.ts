/**
 * Pure business logic for Group I (documents and templates). No React, no I/O: screens, hooks and the mock
 * adapter share these so the demo enforces exactly what the API enforces.
 */
export * from "./guards";
export * from "./overrides";
export * from "./status";
// new document types
export * from "./offered";
export * from "./fields";
export * from "./templates";
export * from "./layout";
export { readLayout, type LayoutRead } from "./layout-source";
export * from "./consistency";
export * from "./sets";
export * from "./courier";
export * from "./requirements";
export * from "./upload";
// #229 out-of-date
export * from "./staleness";
export * as decimal from "./decimal";
