/**
 * Mock adapter for purchasing settings: one record per workspace with synthetic defaults, the backend's rules
 * (`trade:read` to read, `settings:manage` to write, If-Match enforced, 422 per field).
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { act, audit, checkIfMatch, diffOf, invalidField, mockTable, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { PurchasingSettingsApi } from "./api";
import { PCT_FIELDS, type PurchasingSettings } from "./logic";

const KEY = "purchasing-settings";
const MAX_EXPIRY_DAYS = 3650;

export const purchasingSettingsTable = mockTable<PurchasingSettings>(
  () => [{ price_tolerance_pct: "2.5000", quantity_tolerance_pct: "0.0000", amount_tolerance_pct: "1.0000", over_receipt_pct: "5.0000", default_match_type: "three_way", expiry_alert_days: 30, version: 3 }],
  "Purchasing settings",
  () => KEY,
);

function pctOk(v: number | string): boolean {
  const s = String(v).trim();
  return /^\d{1,3}(\.\d{1,4})?$/.test(s) && Number(s) <= 100;
}

export const purchasingSettingsMock: PurchasingSettingsApi = {
  async get() {
    requirePermission("trade:read");
    return respond(purchasingSettingsTable.find(KEY));
  },
  set: (body, ifMatch) =>
    act(() => {
      requirePermission("settings:manage");
      for (const f of PCT_FIELDS) if (!pctOk(body[f])) throw invalidField(f, "Enter a percentage from 0 to 100 with up to 4 decimals.");
      if (!Number.isInteger(body.expiry_alert_days) || body.expiry_alert_days < 0 || body.expiry_alert_days > MAX_EXPIRY_DAYS) throw invalidField("expiry_alert_days", `Enter a whole number of days from 0 to ${MAX_EXPIRY_DAYS}.`);
      const before = purchasingSettingsTable.find(KEY);
      checkIfMatch(before.version, ifMatch);
      const next: PurchasingSettings = {
        price_tolerance_pct: String(body.price_tolerance_pct),
        quantity_tolerance_pct: String(body.quantity_tolerance_pct),
        amount_tolerance_pct: String(body.amount_tolerance_pct),
        over_receipt_pct: String(body.over_receipt_pct),
        default_match_type: body.default_match_type,
        expiry_alert_days: body.expiry_alert_days,
        version: before.version + 1,
      };
      purchasingSettingsTable.put(next);
      const { version, ...was } = before;
      const { version: nextVersion, ...now } = next;
      audit({ subject_type: "purchasing_settings", subject_id: null, action: "update", summary: `Purchasing settings changed (v${version} to v${nextVersion})`, diffs: diffOf(was, now) });
      return next;
    }),
};

export function registerPurchasingSettingsMockOps(): void {
  defineMockOp("get_purchasing_settings", () => purchasingSettingsMock.get());
  defineMockOp("set_purchasing_settings", ({ body, ifMatch }) => purchasingSettingsMock.set(body!, ifMatch!));
}
registerPurchasingSettingsMockOps();
