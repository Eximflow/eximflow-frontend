import { fromNow, DAY } from "@/lib/api/core/mock";
import { fixtureId, memberMembershipId, memberUserId } from "@/lib/api/setup/mock-kit";
import type { DataRequest, Tenant } from "./logic";

export const WORKSPACE_ID = fixtureId(3, 1);

/** Meridian Exports: an Indian specialty-chemicals exporter (synthetic). */
export function tenantFixture(): Tenant {
  return {
    id: WORKSPACE_ID,
    slug: "meridian-exports",
    name: "Meridian Exports",
    legal_name: "Meridian Exports Private Limited",
    trade_name: "Meridian",
    country: "IN",
    base_currency: "INR",
    fiscal_year_start_month: 4,
    timezone: "Asia/Kolkata",
    locale: "en-IN",
    home_cell: "in-west-1",
    trade_roles: ["exporter", "importer"],
    registered_address: { line1: "Unit 402, Trade Centre", line2: "Bandra Kurla Complex", city: "Mumbai", region: "Maharashtra", postal_code: "400051", country: "IN" },
    signatories: [
      { id: fixtureId(3, 11), name: "Asha Mehta", designation: "Director", is_default: true, has_signature: true, membership_id: memberMembershipId(1) },
      { id: fixtureId(3, 12), name: "Priya Nair", designation: "Export Manager", is_default: false, has_signature: false, membership_id: memberMembershipId(3) },
    ],
    has_logo: true,
    has_letterhead: false,
    require_two_factor: false,
    created_at: fromNow(-420 * DAY),
  };
}

export function dataRequestFixtures(): DataRequest[] {
  return [
    {
      id: fixtureId(3, 21),
      kind: "export",
      status: "expired",
      requested_by: memberUserId(1),
      created_at: fromNow(-40 * DAY),
      started_at: fromNow(-40 * DAY + 60_000),
      finished_at: fromNow(-40 * DAY + 600_000),
      expires_at: fromNow(-33 * DAY),
      scheduled_for: null,
      download_url: null,
      error: null,
      sha256: "9f2c0d6b4e1a7c3d5b8e0f2a4c6e8a0b1d3f5a7c9e1b3d5f7a9c1e3b5d7f9a1c",
      size_bytes: 48_213_771,
      summary: { records: 18_420, files: 1_204 },
      retention_basis: null,
    },
  ];
}
