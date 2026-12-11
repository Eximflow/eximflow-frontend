/** #353 Countdown: band tones, next-action keys, the mock rows against the generated types, and the http calls. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { dayKey } from "@/lib/dates";
import { addDays, daysBetween } from "@/lib/api/payments/dates";
import { proceedsApi } from "@/lib/api/proceeds";
import type { ExportProceedsDetail, ExportProceedsPage, ExportProceedsRow } from "@/lib/api/proceeds";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import { proceedsMock } from "@/lib/api/proceeds/mock";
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
  it("serves the contract's shapes, in days-left order, with 4-decimal money, relative to the workspace day", () => {
    const page: ExportProceedsPage = listExportProceeds();
    const today = dayKey(Date.now());
    expect(page.as_of).toBe(today);
    expect(page.tracked).toBe(true);
    // The IN pack has no confirmed threshold: no caution band, a null unverified rule.
    expect([...new Set(page.items.map((r) => r.band))].sort()).toEqual(["due_soon", "no_due_date", "ok", "overdue"]);
    expect(page.caution_rule).toMatchObject({ after_days_overdue: null, verified: false });
    const days = page.items.map((r) => r.days_left);
    expect(days).toEqual([...days].sort((a, b) => (a ?? Infinity) - (b ?? Infinity)));
    for (const r of page.items) {
      const row: ExportProceedsRow = r;
      expect(row.steps[0].step).toBe("shipping_bill");
      if (row.due_date) expect(row.days_left).toBe(daysBetween(today, row.due_date));
      else expect(row.days_left).toBeNull();
      for (const a of row.amounts) for (const v of [a.invoiced, a.received, a.outstanding, a.awaiting_proof]) expect(v).toMatch(/^\d+\.\d{4}$/);
    }
    // Bands with no bills are left out of the totals, as the backend does.
    expect(page.totals.map((t) => t.band).sort()).toEqual(["due_soon", "no_due_date", "ok", "overdue"]);
    expect(page.totals.every((t) => t.count > 0)).toBe(true);
    expect(page.items.some((r) => r.amounts.length === 0)).toBe(true);
    expect(page.items.some((r) => r.amounts.length === 2)).toBe(true);
    expect(page.items.some((r) => r.open_requests.length > 0)).toBe(true);
    expect(page.items.map((r) => r.customer_id)).toContain(PARTY_IDS["rhein-chemie"]);
  });

  it("filters by band (repeatable); totals stay per band", () => {
    const page = listExportProceeds({ band: ["overdue", "due_soon"] });
    expect(page.items.every((r) => r.band === "overdue" || r.band === "due_soon")).toBe(true);
    expect(page.totals.find((t) => t.band === "ok")!.count).toBeGreaterThan(0);
    expect(listExportProceeds({ customer_id: PARTY_IDS["al-noor"] }).items.length).toBeGreaterThan(0);
  });

  it("drafts follow the backend: invoice-only write-offs, an extension at the due date + 90 days, live kinds skipped", () => {
    const page = listExportProceeds();
    const today = dayKey(Date.now());
    const plain = page.items.find((r) => r.shipping_bill_number === "4410275")!;
    const wo = plain.request_drafts.find((d) => d.kind === "write_off")!;
    expect(wo.body.realisation_ids).toEqual([]);
    expect(wo.body.invoice_ids).toHaveLength(1);
    expect(wo.body.amount).toBe("18355.0000");
    const ext = plain.request_drafts.find((d) => d.kind === "extension")!;
    expect(ext.body.realisation_ids).toEqual([]); // nothing received yet: no records
    expect(ext.body.requested_date).toBe(addDays(plain.due_date!, 90));
    expect(daysBetween(today, ext.body.requested_date!)).toBe(plain.days_left! + 90);
    // A live extension: no extension draft is sent, the write-off still is.
    const live = page.items.find((r) => r.shipping_bill_number === "4410390")!;
    expect(live.open_requests.some((q) => q.kind === "extension")).toBe(true);
    expect(live.request_drafts.map((d) => d.kind)).toEqual(["write_off"]);
    // Due soon also drafts; one draft per kind per currency.
    const two = page.items.find((r) => r.shipping_bill_number === "4410560")!;
    expect(two.band).toBe("due_soon");
    expect(two.request_drafts.filter((d) => d.kind === "write_off").map((d) => d.currency).sort()).toEqual(["EUR", "USD"]);
    // Nothing overdue or near: no drafts.
    expect(page.items.find((r) => r.band === "ok")!.request_drafts).toEqual([]);
  });

  it("an invoice-only draft creates a request, and the row then shows it as live", async () => {
    const row = listExportProceeds().items.find((r) => r.shipping_bill_number === "4410275")!;
    const wo = row.request_drafts.find((d) => d.kind === "write_off")!;
    const made = await proceedsMock.createRequest(wo.body as never);
    expect(made.kind).toBe("write_off");
    const after = listExportProceeds().items.find((r) => r.shipping_bill_number === "4410275")!;
    expect(after.open_requests.map((q) => q.id)).toContain(made.id);
    expect(after.request_drafts.some((d) => d.kind === "write_off")).toBe(false);
    expect(after.request_drafts.some((d) => d.kind === "extension")).toBe(true);
    // The extension draft (nothing received, no records) is accepted too.
    const ext = after.request_drafts.find((d) => d.kind === "extension")!;
    const extMade = await proceedsMock.createRequest(ext.body as never);
    expect(extMade.kind).toBe("extension");
  });

  it("detail adds the records and answers 404 for an unknown bill", () => {
    const row = listExportProceeds().items.find((r) => r.shipping_bill_number === "4410981")!;
    const d: ExportProceedsDetail = getExportProceeds(row.declaration_id);
    expect(d.declaration_id).toBe(row.declaration_id);
    expect(d.invoices).toHaveLength(1);
    expect(d.realisations).toHaveLength(1);
    expect(d.remittance_allocations).toHaveLength(1);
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
