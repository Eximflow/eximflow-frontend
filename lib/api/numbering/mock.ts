import { defineMockOp } from "@/lib/api/core/ops";
import { act, audit, checkIfMatch, diffOf, invalidField, mockHome, mockTable, notFound, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { NumberingApi } from "./api";
import { DEFAULT_SERIES, periodLabel, previewNext, templateError, type NumberingSeries } from "./logic";

/** Demo's series mid-year: some customised, counters well along. */
function fixtures(): NumberingSeries[] {
  const today = new Date();
  const fy = periodLabel("fiscal_year", today, 4);
  const cy = periodLabel("calendar_year", today, 4);
  const custom: Record<string, Partial<NumberingSeries>> = {
    shipment: { next_value: 419 },
    import_shipment: { next_value: 37 },
    quotation: { template: "QT-{yy}-{seq:3}", next_value: 115, period_label: cy },
    proforma: { template: "MX/PI/{fy}/{seq:3}", next_value: 89, period_label: fy },
    invoice: { template: "MX/{fy}/{seq:4}", next_value: 212, period_label: fy },
    sales_order: { next_value: 96, period_label: fy },
    packing_list: { next_value: 201, period_label: fy },
  };
  return Object.entries(DEFAULT_SERIES)
    .map(([key, d]) => ({ key, template: d.template, reset: d.reset, next_value: 1, period_label: null, version: 1, ...custom[key] }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export const numberingTable = mockTable(fixtures, "Numbering series", (r) => r.key);

export const numberingMock: NumberingApi = {
  list: () => respond(numberingTable.all()),
  put: (key, body, ifMatch) =>
    act(() => {
      requirePermission("settings:manage");
      const err = templateError(body.template);
      if (err) throw invalidField("template", err, "template_invalid");
      if (body.next_value != null && body.next_value < 1) throw invalidField("next_value", "The next number must be 1 or more.");
      const existing = numberingTable.maybe(key);
      if (!existing && !(key in DEFAULT_SERIES)) throw notFound(`Numbering series ${key}`);
      if (existing && ifMatch) checkIfMatch(existing.version, ifMatch);
      const reset = body.reset ?? "never";
      const before = existing ?? { key, template: "", reset, next_value: 1, period_label: null, version: 0 };
      const next: NumberingSeries = {
        ...before,
        template: body.template,
        reset,
        period_label: before.reset !== reset ? null : before.period_label,
        next_value: body.next_value ?? before.next_value,
        version: before.version + 1,
      };
      if (existing) numberingTable.put(next);
      else numberingTable.append(next);
      audit({ subject_type: "numbering_series", subject_id: null, action: "update", summary: `Numbering for ${key}: ${body.template}`, diffs: diffOf({ template: before.template, reset: before.reset, next_value: before.next_value }, { template: next.template, reset: next.reset, next_value: next.next_value }) });
      return next;
    }),
  async preview(key) {
    const s = numberingTable.maybe(key);
    const d = DEFAULT_SERIES[key];
    if (!s && !d) throw notFound(`Numbering series ${key}`);
    const series = s ?? { template: d.template, reset: d.reset, next_value: 1, period_label: null };
    return respond({ key, next_number: previewNext(series, new Date(), mockHome().fiscal_year_start_month) });
  },
};

export function registerNumberingMockOps(): void {
  defineMockOp("list_numbering_series", () => numberingMock.list());
  defineMockOp("put_numbering_series", ({ path, body, ifMatch }) => numberingMock.put(path!.key, body!, ifMatch));
  defineMockOp("preview_number", ({ path }) => numberingMock.preview(path!.key));
}
registerNumberingMockOps();
