/** #353 Countdown: band tones, next-action keys, the mock rows against the generated types, and the http calls. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { dayKey } from "@/lib/dates";
import { addDays, daysBetween } from "@/lib/api/payments/dates";
import { proceedsApi } from "@/lib/api/proceeds";
import type { ExportProceedsDetail, ExportProceedsPage, ExportProceedsRow, ProceedsBand } from "@/lib/api/proceeds";
import { PROCEEDS_BANDS, bandKey, bandTone, dueBasisKey, hasLiveRequest, nextActionKey, stepTone } from "@/lib/api/proceeds/logic";
import { getExportProceeds, listExportProceeds } from "@/lib/api/proceeds/mock";

beforeEach(() => {
  setApiMode("mock");
  resetAllMoneyMocks();
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("band tone and next-action keys", () => {
  it("maps every band to a tone: ok and no due date neutral, due soon warning, overdue and caution danger", () => {
    expect(bandTone("ok")).toBe("neutral");
    expect(bandTone("no_due_date")).toBe("neutral");
    expect(bandTone("due_soon")).toBe("warn");
    expect(bandTone("overdue")).toBe("block");
    expect(bandTone("caution")).toBe("block");
    expect(PROCEEDS_BANDS).toHaveLength(5);
    expect(bandKey("caution")).toBe("band.caution");
  });

  it("maps every next action to a message key, and none to nothing", () => {
    expect(nextActionKey("add_invoice")).toBe("next.add_invoice");
    expect(nextActionKey("collect_payment")).toBe("next.collect_payment");
    expect(nextActionKey("get_bank_advice")).toBe("next.get_bank_advice");
    expect(nextActionKey("complete_stage")).toBe("next.complete_stage");
    expect(nextActionKey("request_extension")).toBe("next.request_extension");
    expect(nextActionKey("none")).toBeNull();
    expect(dueBasisKey("extension")).toBe("basis.extension");
    expect(stepTone("missing")).toBe("block");
    expect(hasLiveRequest({ open_requests: [{ kind: "extension" }] }, "extension")).toBe(true);
    expect(hasLiveRequest({ open_requests: [] }, "extension")).toBe(false);
  });
});

describe("mock rows satisfy the generated types", () => {
  it("serves the contract's shapes, in days-left order, with every band, relative to the workspace day", () => {
    const page: ExportProceedsPage = listExportProceeds();
    const today = dayKey(Date.now());
    expect(page.as_of).toBe(today);
    expect(page.tracked).toBe(true);
    const bands = new Set<ProceedsBand>(page.items.map((r) => r.band));
    expect([...bands].sort()).toEqual([...PROCEEDS_BANDS].sort());
    const days = page.items.map((r) => r.days_left);
    const sorted = [...days].sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
    expect(days).toEqual(sorted);
    for (const r of page.items) {
      const row: ExportProceedsRow = r;
      expect(typeof row.declaration_id).toBe("string");
      expect(Array.isArray(row.steps)).toBe(true);
      expect(Array.isArray(row.request_drafts)).toBe(true);
      if (row.due_date) expect(row.days_left).toBe(daysBetween(today, row.due_date));
      else expect(row.days_left).toBeNull();
    }
    expect(page.totals.map((t) => t.band).sort()).toEqual([...PROCEEDS_BANDS].sort());
    expect(page.items.some((r) => r.amounts.length === 0)).toBe(true);
    expect(page.items.some((r) => r.amounts.length === 2)).toBe(true);
    expect(page.items.some((r) => r.open_requests.length > 0)).toBe(true);
    expect(Object.keys(page.step_labels)).toContain("payment_received");
  });

  it("filters by band (repeatable) and totals stay per band", () => {
    const page = listExportProceeds({ band: ["overdue", "caution"] });
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((r) => r.band === "overdue" || r.band === "caution")).toBe(true);
    expect(page.totals.find((t) => t.band === "ok")!.count).toBeGreaterThan(0);
  });

  it("drafts are ready to create: an overdue row carries an extension past its deadline and a write-off within what is open", () => {
    const row = listExportProceeds().items.find((r) => r.band === "overdue" && r.request_drafts.length)!;
    const ext = row.request_drafts.find((d) => d.kind === "extension")!;
    expect(ext.body.requested_date! > addDays(dayKey(Date.now()), -1)).toBe(true);
    expect(row.request_drafts.find((d) => d.kind === "write_off")!.body.amount).toBeTruthy();
  });

  it("detail adds the records and answers 404 for an unknown bill", () => {
    const row = listExportProceeds().items[1];
    const d: ExportProceedsDetail = getExportProceeds(row.declaration_id);
    expect(d.declaration_id).toBe(row.declaration_id);
    expect(Array.isArray(d.invoices) && Array.isArray(d.realisations) && Array.isArray(d.remittance_allocations) && Array.isArray(d.requests)).toBe(true);
    expect(() => getExportProceeds("nope")).toThrow();
  });
});

describe("http adapter", () => {
  it("calls the generated operations with a repeatable band", async () => {
    setApiMode("http");
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | Request) => {
        urls.push(typeof input === "string" ? input : input.url);
        return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    await proceedsApi.exportProceeds({ band: ["overdue", "caution"], customer_id: "c1", bank_code: "6390005000009" });
    await proceedsApi.exportProceedsDetail("d1");
    expect(urls[0]).toMatch(/\/export-proceeds\?/);
    const q = new URL(urls[0], "http://x").searchParams;
    expect(q.getAll("band")).toEqual(["overdue", "caution"]);
    expect(q.get("customer_id")).toBe("c1");
    expect(q.get("bank_code")).toBe("6390005000009");
    expect(urls[1]).toMatch(/\/export-proceeds\/d1$/);
  });
});
