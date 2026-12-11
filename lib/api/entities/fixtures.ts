import { DAY, fromNow } from "@/lib/api/core/mock";
import { fixtureId, memberMembershipId } from "@/lib/api/setup/mock-kit";
import type { NumberingSeries } from "@/lib/api/numbering";
import type { Entity, EntityDetail, GroupSummary, IntercompanyLink } from "./logic";

const at = fromNow(-120 * DAY);
export const ENTITY_IN = fixtureId(61, 1);
export const ENTITY_HK = fixtureId(61, 2);
export const ENTITY_OLD = fixtureId(61, 3);

/** A synthetic group: an Indian exporter and its Hong Kong trading arm (plus one archived shell). */
export function entityFixtures(): Entity[] {
  const base = { trade_name: null, fiscal_year_start_month: 4, timezone: "Asia/Kolkata", party_id: null, registered_address: null, notes: null, archived_at: null, created_at: at, updated_at: at, version: 1 };
  return [
    { ...base, id: ENTITY_IN, code: "SYN-IN", legal_name: "Synthetic Exports Pvt Ltd", trade_name: "Synthetic Exports", country: "IN", pack: "IN", base_currency: "INR", is_default: true, registered_address: { line1: "Unit 402, Trade Centre", city: "Mumbai", region: "Maharashtra", postal_code: "400051", country: "IN" } },
    { ...base, id: ENTITY_HK, code: "SYN-HK", legal_name: "Synthetic Trading (HK) Ltd", country: "HK", pack: "HK", base_currency: "HKD", fiscal_year_start_month: 1, timezone: "Asia/Hong_Kong", is_default: false },
    { ...base, id: ENTITY_OLD, code: "SYN-OLD", legal_name: "Synthetic Legacy Ltd", country: "AE", pack: "AE", base_currency: "AED", timezone: "Asia/Dubai", is_default: false, archived_at: fromNow(-30 * DAY), version: 2 },
  ];
}

type Registration = NonNullable<EntityDetail["registrations"]>[number];
const reg = (n: number, entity_id: string, type_code: string, type_name: string, number: string, country: string): Registration => ({
  id: fixtureId(62, n), entity_id, type_code, type_name, number, country, issuer: null, notes: null, scope: null, document_id: null, print_on_documents: true, is_primary: false, status: "active", valid_from: null, valid_to: null, archived_at: null, created_at: at, updated_at: at, version: 1,
});

export const REGISTRATIONS: Record<string, Registration[]> = {
  [ENTITY_IN]: [reg(1, ENTITY_IN, "IEC", "Importer-Exporter Code", "0512345678", "IN"), reg(2, ENTITY_IN, "GSTIN", "GSTIN", "27AAACS1234C1Z5", "IN")],
  [ENTITY_HK]: [reg(3, ENTITY_HK, "BRN", "Business registration number", "12345678-000", "HK")],
  [ENTITY_OLD]: [],
};
export const COUNTS: Record<string, { bank_account_count: number; location_count: number }> = {
  [ENTITY_IN]: { bank_account_count: 2, location_count: 3 },
  [ENTITY_HK]: { bank_account_count: 1, location_count: 1 },
  [ENTITY_OLD]: { bank_account_count: 0, location_count: 0 },
};

/** Entities with records: deleting them is refused (409). */
export const ENTITY_USAGE: Record<string, string> = {
  [ENTITY_IN]: "3 open sales orders",
  [ENTITY_HK]: "2 open sales orders and 1 purchase order",
};

export type EntitySeries = NumberingSeries & { entity_id: string };
export function seriesFixtures(): EntitySeries[] {
  const s = (entity_id: string, key: string, template: string, next_value: number, reset: NumberingSeries["reset"] = "fiscal_year"): EntitySeries => ({ entity_id, key, template, reset, next_value, period_label: reset === "never" ? null : "2026-27", version: 1 });
  return [
    s(ENTITY_IN, "invoice", "SYN/{fy}/{seq:4}", 212),
    s(ENTITY_IN, "sales_order", "SO-{fy}-{seq:4}", 96),
    s(ENTITY_HK, "invoice", "HK-{yyyy}-{seq:4}", 41, "calendar_year"),
    s(ENTITY_HK, "sales_order", "HKSO-{yyyy}-{seq:3}", 17, "calendar_year"),
  ];
}

export function groupFixture(): GroupSummary {
  return {
    as_of: fromNow(0),
    base_currency: "INR",
    consolidated: [
      { measure: "open_sales_orders", amount: "5210000.00" },
      { measure: "open_purchase_orders", amount: "2870000.00", unconverted: [] },
      { measure: "receivables", amount: "1930000.00" },
    ],
    entities: [
      {
        entity_id: ENTITY_IN,
        code: "SYN-IN",
        base_currency: "INR",
        open_sales_orders: [{ currency: "INR", external: "1240000.00", intercompany: "300000.00" }],
        open_purchase_orders: [{ currency: "INR", external: "820000.00", intercompany: "0.00" }],
        receivables: [{ currency: "INR", external: "610000.00", intercompany: "0.00" }],
      },
      {
        entity_id: ENTITY_HK,
        code: "SYN-HK",
        base_currency: "HKD",
        open_sales_orders: [{ currency: "HKD", external: "380000.00", intercompany: "0.00" }],
        open_purchase_orders: [{ currency: "HKD", external: "90000.00", intercompany: "310000.00" }],
        receivables: [{ currency: "HKD", external: "150000.00", intercompany: "0.00" }],
      },
    ],
  };
}

export function linkFixtures(): IntercompanyLink[] {
  const l = (n: number, seller: [string, string], buyer: [string, string], so: string, po: string, total: string | null, days: number): IntercompanyLink => ({
    id: fixtureId(63, n), seller_entity_id: seller[0], seller_entity_code: seller[1], buyer_entity_id: buyer[0], buyer_entity_code: buyer[1],
    sales_order_id: fixtureId(64, n), sales_order_ref: so, purchase_order_id: fixtureId(65, n), purchase_order_ref: po, currency: "USD", total_amount: total, created_by: null, created_at: fromNow(-days * DAY),
  });
  const IN: [string, string] = [ENTITY_IN, "SYN-IN"];
  const HK: [string, string] = [ENTITY_HK, "SYN-HK"];
  return [l(1, IN, HK, "SO-2026-0112", "PO-2026-0207", "38400.00", 3), l(2, IN, HK, "SO-2026-0098", "PO-2026-0188", "12750.50", 14), l(3, HK, IN, "SO-2026-0061", "PO-2026-0130", null, 40)];
}

/** Kiran (Sales) works in the Hong Kong entity only; everyone else in all of them. */
export function scopeFixtures(): { member_id: string; entity_ids: string[] }[] {
  return [{ member_id: memberMembershipId(5), entity_ids: [ENTITY_HK] }];
}
