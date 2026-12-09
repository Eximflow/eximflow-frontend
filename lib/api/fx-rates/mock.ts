import { defineMockOp } from "@/lib/api/core/ops";
import { cmp, isDecimal } from "@/lib/api/setup/decimal";
import { act, audit, checkIfMatch, checkIncludeArchived, invalidField, mockTable, mockUuid, nowIso, onMockReset, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { FxRatesApi } from "./api";
import { fxRateFixtures, USED_RATES } from "./fixtures";
import { normaliseRate, type FxRate } from "./logic";

export const fxRatesTable = mockTable(fxRateFixtures, "Exchange rate");
let used: Record<string, string[]> = { ...USED_RATES };
onMockReset(() => {
  used = { ...USED_RATES };
});

/** Test/demo hook: mark a rate as used by payment matches. */
export function markRateUsed(id: string, refs: string[]): void {
  used = { ...used, [id]: refs };
}

function ensureUnused(r: FxRate) {
  const refs = used[r.id];
  if (refs?.length) throw problem(409, `This rate was used to match payments (${refs.join(", ")}). Undo those matches before changing it.`, { code: "fx_rate_in_use", details: { refs } });
}

function checkRate(rate: string | number, base: string, quote: string): string {
  if (!isDecimal(rate) || cmp(rate, 0) <= 0) throw invalidField("rate", `The ${base}/${quote} rate must be more than zero.`, "fx_rate_not_positive");
  return normaliseRate(rate);
}

export const fxRatesMock: FxRatesApi = {
  async list(query = {}) {
    checkIncludeArchived(query.include_archived);
    const rows = fxRatesTable
      .all()
      .filter((r) => query.include_archived || !r.archived_at)
      .filter((r) => !query.base || r.base === query.base.toUpperCase())
      .filter((r) => !query.quote || r.quote === query.quote.toUpperCase())
      .sort((a, b) => b.rate_date.localeCompare(a.rate_date) || `${a.base}${a.quote}`.localeCompare(`${b.base}${b.quote}`));
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  record: (body) =>
    act(() => {
      requirePermission("finance:write");
      const base = body.base.toUpperCase();
      const quote = body.quote.toUpperCase();
      if (base === quote) throw invalidField("quote", "Choose two different currencies.", "fx_same_currency");
      const rate = checkRate(body.rate, base, quote);
      const source = body.source ?? "manual";
      const existing = fxRatesTable.all().find((r) => !r.archived_at && r.base === base && r.quote === quote && r.rate_date === body.rate_date && r.source === source);
      if (existing) {
        if (existing.rate === rate) return existing;
        ensureUnused(existing);
        const next = { ...existing, rate, version: (existing.version ?? 1) + 1 };
        fxRatesTable.put(next);
        audit({ subject_type: "fx_rate", subject_id: next.id, action: "update", summary: `Corrected ${base}/${quote} on ${body.rate_date}`, diffs: [{ field: "rate", label: "Rate", masked: false, old: existing.rate, new: rate }] });
        return next;
      }
      const row: FxRate = { id: mockUuid(), base, quote, rate, rate_date: body.rate_date, source, created_at: nowIso(), archived_at: null, version: 1 };
      fxRatesTable.insert(row);
      audit({ subject_type: "fx_rate", subject_id: row.id, action: "create", summary: `Recorded ${base}/${quote} ${rate} for ${body.rate_date}` });
      return row;
    }),
  update: (id, body, ifMatch) =>
    act(() => {
      requirePermission("finance:write");
      const r = fxRatesTable.find(id);
      checkIfMatch(r.version ?? 1, ifMatch);
      if (r.archived_at) throw problem(409, "This exchange rate is archived.", { code: "fx_rate_archived" });
      ensureUnused(r);
      const next: FxRate = {
        ...r,
        rate: body.rate != null ? checkRate(body.rate, r.base, r.quote) : r.rate,
        rate_date: body.rate_date ?? r.rate_date,
        source: body.source ?? r.source,
      };
      if (next.rate === r.rate && next.rate_date === r.rate_date && next.source === r.source) return r;
      const clash = fxRatesTable.all().find((x) => x.id !== id && !x.archived_at && x.base === r.base && x.quote === r.quote && x.rate_date === next.rate_date && x.source === next.source);
      if (clash) throw problem(409, "A rate for this pair, day and source is already recorded.", { code: "fx_rate_taken" });
      next.version = (r.version ?? 1) + 1;
      fxRatesTable.put(next);
      audit({ subject_type: "fx_rate", subject_id: id, action: "update", summary: `Corrected ${r.base}/${r.quote}`, diffs: [{ field: "rate", label: "Rate", masked: false, old: r.rate, new: next.rate }] });
      return next;
    }),
  archive: (id, ifMatch) =>
    act(() => {
      requirePermission("finance:write");
      const r = fxRatesTable.find(id);
      checkIfMatch(r.version ?? 1, ifMatch);
      ensureUnused(r);
      const next = { ...r, archived_at: nowIso(), version: (r.version ?? 1) + 1 };
      fxRatesTable.put(next);
      audit({ subject_type: "fx_rate", subject_id: id, action: "delete", summary: `Archived ${r.base}/${r.quote} for ${r.rate_date}` });
      return next;
    }),
};

export function registerFxRatesMockOps(): void {
  defineMockOp("list_fx_rates", ({ query }) => fxRatesMock.list(query));
  defineMockOp("record_fx_rate", ({ body }) => fxRatesMock.record(body!));
  defineMockOp("update_fx_rate", ({ path, body, ifMatch }) => fxRatesMock.update(path!.fx_rate_id, body!, ifMatch ?? ""));
  defineMockOp("archive_fx_rate", ({ path, ifMatch }) => fxRatesMock.archive(path!.fx_rate_id, ifMatch ?? ""));
}
registerFxRatesMockOps();

// --- #169 realised fx
import { registerRealisedFxMockOps } from "./realised";
registerRealisedFxMockOps();
// --- end #169
