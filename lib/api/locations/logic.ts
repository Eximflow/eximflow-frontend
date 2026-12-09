/** Branches and locations (SET-05): types from the contract, kinds, and the checks the form runs first. */
import type { Schema } from "@/lib/api/core/typed";
import { tSetup } from "@/lib/api/setup/copy";

export type Location = Schema<"LocationRead">;
export type LocationDetail = Schema<"LocationDetail">;
export type LocationCreate = Schema<"LocationCreate">;
export type LocationUpdate = Schema<"LocationUpdate">;
export type LocationKind = Schema<"LocationKind">;
export type LocationRegistration = NonNullable<LocationDetail["registrations"]>[number];

/** The site kinds the backend knows, in display order. */
export const LOCATION_KINDS: readonly LocationKind[] = ["head_office", "branch", "plant", "warehouse", "other"];

export type LocationFormValues = { name: string; code: string; kind: string; line1: string; city: string; country: string };

/** Client-side checks that mirror the backend, keyed by field name (messages are already translated). */
export function validateLocationForm(v: Partial<LocationFormValues>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.name?.trim()) e.name = tSetup("logic.locations.name");
  if (!v.code?.trim()) e.code = tSetup("logic.locations.code");
  if (!v.kind || !LOCATION_KINDS.includes(v.kind as LocationKind)) e.kind = tSetup("logic.locations.kind");
  if (!v.line1?.trim()) e.line1 = tSetup("logic.common.street");
  if (!v.city?.trim()) e.city = tSetup("logic.common.city");
  if (!/^[A-Za-z]{2}$/.test(v.country?.trim() ?? "")) e.country = tSetup("logic.common.country");
  return e;
}

/** One line for a site's address: street, city, region and postal code. */
export function locationAddress(l: Pick<Location, "line1" | "line2" | "city" | "region" | "postal_code">): string {
  return [l.line1, l.line2, l.city, [l.region, l.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}
