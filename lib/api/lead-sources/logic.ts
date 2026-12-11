/**
 * Lead sources (LEAD-01, backend #316): types from the contract and the small rules the screen and the mock share.
 * The signing secret exists only in `LeadSourceSecret` (create) and `LeadSecret` (rotate); `splitSecret` separates
 * it from the source so nothing but the one-time dialog ever holds it.
 */
import { apiUrl } from "@/lib/api/core/config";
import type { Schema } from "@/lib/api/core/typed";

export type LeadSource = Schema<"LeadSourceRead">;
export type LeadSourceSecret = Schema<"LeadSourceSecret">;
export type LeadSourceCreate = Schema<"LeadSourceCreate">;
export type LeadSourceUpdate = Schema<"LeadSourceUpdate">;
export type LeadSecret = Schema<"LeadSecret">;
export type LeadSourceKind = Schema<"LeadSourceKind">;
export type LeadAuthMode = Schema<"LeadAuthMode">;
export type LeadField = Schema<"LeadField">;
export type LeadFieldMapPreset = Schema<"LeadFieldMapPreset">;
export type LeadBlock = Schema<"LeadBlock">;

export const SOURCE_KINDS: readonly LeadSourceKind[] = ["website", "marketplace", "other"];
export const AUTH_MODES: readonly LeadAuthMode[] = ["hmac", "token"];
export const PRESETS: readonly LeadFieldMapPreset[] = ["generic", "indiamart"];
/** Our fields a source maps (backend `LeadField`), in the order the editor lists them. */
export const LEAD_FIELDS: readonly LeadField[] = ["contact_name", "company", "email", "phone", "country", "message", "product", "quantity", "source_ref"];

/** Backend limits (schemas/lead_source.py). */
export const MAX_NAME_LENGTH = 120;
export const MAX_KEY_LENGTH = 120;
export const MAX_MARKETPLACE_LENGTH = 32;
/** A marketplace code as an example in the form (a product name, not translated text). */
export const MARKETPLACE_EXAMPLE = "indiamart";
export const MARKETPLACE_RE = /^[a-z0-9_-]+$/;

/** The presets the backend ships (services/lead_intake_service.py): our field -> the sender's key. */
const PRESET_MAPS: Record<LeadFieldMapPreset, Partial<Record<LeadField, string>>> = {
  generic: { contact_name: "name", company: "company", email: "email", phone: "phone", country: "country", message: "message", product: "product", quantity: "quantity", source_ref: "id" },
  indiamart: {
    contact_name: "RESPONSE.SENDER_NAME",
    company: "RESPONSE.SENDER_COMPANY",
    email: "RESPONSE.SENDER_EMAIL",
    phone: "RESPONSE.SENDER_MOBILE",
    country: "RESPONSE.SENDER_COUNTRY_ISO",
    message: "RESPONSE.QUERY_MESSAGE",
    product: "RESPONSE.QUERY_PRODUCT_NAME",
    source_ref: "RESPONSE.UNIQUE_QUERY_ID",
  },
};

/** A copy of a preset's map, as the editor's `field -> key` strings (unmapped fields are empty). */
export function presetFieldMap(preset: LeadFieldMapPreset): Record<LeadField, string> {
  return Object.fromEntries(LEAD_FIELDS.map((f) => [f, PRESET_MAPS[preset][f] ?? ""])) as Record<LeadField, string>;
}

/** The editor's map from a stored `field_map` (unknown keys are dropped). */
export function editorMap(fieldMap: Readonly<Record<string, string>>): Record<LeadField, string> {
  return Object.fromEntries(LEAD_FIELDS.map((f) => [f, fieldMap[f] ?? ""])) as Record<LeadField, string>;
}

/** The API map from the editor's: mapped fields only, keys trimmed. */
export function apiMap(editor: Readonly<Record<LeadField, string>>): Record<string, string> {
  return Object.fromEntries(LEAD_FIELDS.flatMap((f) => (editor[f].trim() ? [[f, editor[f].trim()]] : [])));
}

/** The address the website form or marketplace posts to: the API host plus the source's `intake_path`. */
export function intakeUrl(source: Pick<LeadSource, "intake_path">): string {
  return apiUrl(source.intake_path);
}

export interface IssuedSecret {
  source: LeadSource;
  secret: string;
}

/** Split create's answer: the source (safe to cache and show) and the secret (shown once, never stored). */
export function splitSecret(answer: LeadSourceSecret): IssuedSecret {
  const { secret, ...source } = answer;
  return { source, secret };
}

export interface SourceForm {
  name: string;
  kind: LeadSourceKind;
  marketplace: string;
  auth_mode: LeadAuthMode;
  map: Record<LeadField, string>;
  default_owner_id: string | null;
  enabled: boolean;
}

export function emptyForm(): SourceForm {
  return { name: "", kind: "website", marketplace: "", auth_mode: "hmac", map: presetFieldMap("generic"), default_owner_id: null, enabled: true };
}

export function formOf(s: LeadSource): SourceForm {
  return { name: s.name, kind: s.kind, marketplace: s.marketplace ?? "", auth_mode: s.auth_mode, map: editorMap(s.field_map), default_owner_id: s.default_owner_id, enabled: s.enabled };
}

export type FormIssue = "name_required" | "name_long" | "marketplace_format" | "map_empty" | "key_long";

/** Field -> problem, checked as the server will (name, marketplace code, at least one mapped field). */
export function validateForm(f: SourceForm): Partial<Record<"name" | "marketplace" | "map", FormIssue>> {
  const out: Partial<Record<"name" | "marketplace" | "map", FormIssue>> = {};
  const name = f.name.trim();
  if (!name) out.name = "name_required";
  else if (name.length > MAX_NAME_LENGTH) out.name = "name_long";
  const mp = f.marketplace.trim();
  if (f.kind === "marketplace" && mp && (!MARKETPLACE_RE.test(mp.toLowerCase()) || mp.length > MAX_MARKETPLACE_LENGTH)) out.marketplace = "marketplace_format";
  const keys = LEAD_FIELDS.map((k) => f.map[k].trim()).filter(Boolean);
  if (!keys.length) out.map = "map_empty";
  else if (keys.some((k) => k.length > MAX_KEY_LENGTH)) out.map = "key_long";
  return out;
}

/** The create body. The marketplace name only goes with the marketplace kind (the server refuses it otherwise). */
export function createBodyOf(f: SourceForm): LeadSourceCreate {
  const body: LeadSourceCreate = { name: f.name.trim(), kind: f.kind, auth_mode: f.auth_mode, field_map: apiMap(f.map), enabled: f.enabled };
  if (f.kind === "marketplace" && f.marketplace.trim()) body.marketplace = f.marketplace.trim().toLowerCase();
  if (f.default_owner_id) body.default_owner_id = f.default_owner_id;
  return body;
}

/** Only what changed (PATCH). Null when nothing did. */
export function updateOf(s: LeadSource, f: SourceForm): LeadSourceUpdate | null {
  const patch: LeadSourceUpdate = {};
  if (f.name.trim() !== s.name) patch.name = f.name.trim();
  if (f.kind !== s.kind) patch.kind = f.kind;
  const mp = f.kind === "marketplace" ? f.marketplace.trim().toLowerCase() || null : null;
  if (mp !== s.marketplace) patch.marketplace = mp;
  if (f.auth_mode !== s.auth_mode) patch.auth_mode = f.auth_mode;
  if (JSON.stringify(apiMap(f.map)) !== JSON.stringify(apiMap(editorMap(s.field_map)))) patch.field_map = apiMap(f.map);
  if (f.default_owner_id !== s.default_owner_id) patch.default_owner_id = f.default_owner_id;
  if (f.enabled !== s.enabled) patch.enabled = f.enabled;
  return Object.keys(patch).length ? patch : null;
}

export function isLive(s: Pick<LeadSource, "archived_at">): boolean {
  return !s.archived_at;
}

/** The label the status column shows. */
export type SourceState = "active" | "disabled" | "archived";
export function stateOf(s: Pick<LeadSource, "enabled" | "archived_at">): SourceState {
  return s.archived_at ? "archived" : s.enabled ? "active" : "disabled";
}

/** The lead fields in display order, with their values (only those present, as plain strings). */
export function leadEntries(lead: LeadBlock): { field: LeadField; value: string }[] {
  return LEAD_FIELDS.flatMap((field) => {
    const v = lead[field];
    return typeof v === "string" && v.trim() ? [{ field, value: v }] : [];
  });
}
