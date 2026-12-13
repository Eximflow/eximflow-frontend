import { describe, expect, it } from "vitest";
import { importRowAction, isImportKind } from "@/lib/api/data-imports";

const summary = { valid: 0, invalid: 0, duplicate: 0, created: 0, pending: 0, skipped: 0 };

describe("imports of a kind these screens don't offer yet", () => {
  it("knows the four kinds the wizard offers", () => {
    expect(["parties", "products", "contacts", "open_shipments"].every((k) => isImportKind(k as "parties"))).toBe(true);
    expect(isImportKind("price_lists")).toBe(false);
    expect(isImportKind("open_realisations")).toBe(false);
  });
  it("never offers Continue on an unfinished import of an unsupported kind", () => {
    expect(importRowAction({ kind: "price_lists", status: "mapping_proposed", summary })).toBe("unavailable");
    expect(importRowAction({ kind: "open_orders", status: "validated", summary: { ...summary, invalid: 2 } })).toBe("unavailable");
    expect(importRowAction({ kind: "price_lists", status: "completed", summary: { ...summary, invalid: 3 } })).toBeNull();
  });
  it("keeps Continue and Import again for the kinds it offers", () => {
    expect(importRowAction({ kind: "parties", status: "mapping_proposed", summary })).toBe("continue");
    expect(importRowAction({ kind: "products", status: "validated", summary })).toBe("continue");
    expect(importRowAction({ kind: "contacts", status: "completed", summary: { ...summary, invalid: 1 } })).toBe("import_again");
    expect(importRowAction({ kind: "contacts", status: "completed", summary })).toBeNull();
  });
});
