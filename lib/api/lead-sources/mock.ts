/**
 * Mock adapter for lead sources (LEAD-01, backend #316): synthetic sources for Meridian (a website form, IndiaMART,
 * an Alibaba one that is switched off, an archived one) and the backend's rules (`settings:manage` for everything,
 * If-Match on edits, unique names, marketplace only on the marketplace kind, a default owner who is a member, no
 * edits or rotation once archived). Secrets are made fresh on create and rotate, returned once and never kept.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { DAY, HOUR } from "@/lib/api/core/mock";
import { membersTable } from "@/lib/api/members/mock";
import { act, audit, checkIfMatch, checkIncludeArchived, fixtureId, invalidField, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission } from "@/lib/api/setup/mock-kit";
import type { LeadSourcesApi } from "./api";
import { LEAD_FIELDS, MARKETPLACE_RE, MAX_MARKETPLACE_LENGTH, MAX_NAME_LENGTH, presetFieldMap, apiMap, type LeadSecret, type LeadSource, type LeadSourceSecret } from "./logic";

const SRC = 61;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function random(n: number): string {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}
const newSecret = () => `lss_${random(40)}`;
const newToken = () => `lsk_${random(32)}`;

function row(n: number, name: string, kind: LeadSource["kind"], extra: Partial<LeadSource> = {}): LeadSource {
  return {
    id: fixtureId(SRC, n),
    name,
    kind,
    marketplace: null,
    auth_mode: "hmac",
    field_map: apiMap(presetFieldMap("generic")),
    default_owner_id: null,
    enabled: true,
    intake_path: `/lead-intake/lsk_synthetic${String(n).padStart(2, "0")}${"x".repeat(20)}`,
    has_secret: true,
    last_lead_at: null,
    archived_at: null,
    version: 1,
    created_at: at(-60 * DAY),
    updated_at: at(-60 * DAY),
    ...extra,
  };
}

function fixtures(): LeadSource[] {
  return [
    row(1, "Website form", "website", { last_lead_at: at(-3 * HOUR), version: 2, created_at: at(-90 * DAY) }),
    row(2, "IndiaMART", "marketplace", { marketplace: "indiamart", auth_mode: "token", field_map: apiMap(presetFieldMap("indiamart")), last_lead_at: at(-26 * HOUR), created_at: at(-40 * DAY) }),
    row(3, "Alibaba inquiries", "marketplace", { marketplace: "alibaba", enabled: false, created_at: at(-20 * DAY) }),
    row(4, "Old landing page", "website", { archived_at: at(-30 * DAY), version: 3, last_lead_at: at(-80 * DAY), created_at: at(-200 * DAY) }),
  ];
}

export const leadSourcesTable = mockTable(fixtures, "Lead source");

const manage = () => requirePermission("settings:manage");

function ensureLive(r: LeadSource): void {
  if (r.archived_at) throw problem(409, "This record is archived.", { code: "subject_archived" });
}
function checkName(name: string, except?: string): string {
  const v = name.trim();
  if (!v || v.length > MAX_NAME_LENGTH) throw invalidField("name", `Use 1 to ${MAX_NAME_LENGTH} characters.`);
  if (leadSourcesTable.all().some((r) => r.id !== except && r.name.toLowerCase() === v.toLowerCase())) throw problem(409, `A lead source called ${v} already exists.`, { code: "lead_source_name_taken" });
  return v;
}
/** Like the backend: lowercased and trimmed (1 to 32 of a-z 0-9 _ -), and only on the marketplace kind. */
function checkMarketplace(kind: string, marketplace: string | null | undefined): string | null {
  if (marketplace == null) return null;
  if (kind !== "marketplace") throw invalidField("marketplace", "Only a marketplace source has a marketplace name.", "lead_marketplace_kind");
  const v = marketplace.trim().toLowerCase();
  if (!v || v.length > MAX_MARKETPLACE_LENGTH || !MARKETPLACE_RE.test(v)) throw invalidField("marketplace", "Use lowercase letters, numbers, dashes and underscores.");
  return v;
}
/** The default owner must be an active member (backend `lead_owner_not_member`, 422). */
function checkOwner(userId: string | null | undefined): void {
  if (!userId) return;
  if (!membersTable.all().some((m) => m.user_id === userId && m.status === "active")) throw invalidField("default_owner_id", "That person isn't a member of this workspace.", "lead_owner_not_member");
}
function checkMap(map: Readonly<Record<string, string>> | null | undefined): Record<string, string> {
  const entries = Object.entries(map ?? {});
  if (!entries.length) throw invalidField("field_map", "Map at least one field.");
  const bad = entries.find(([k]) => !(LEAD_FIELDS as readonly string[]).includes(k));
  if (bad) throw invalidField("field_map", `${bad[0].slice(0, 40)} isn't a lead field.`);
  return Object.fromEntries(entries.map(([k, v]) => [k, v.trim()]));
}

function bump(r: LeadSource, patch: Partial<LeadSource>): LeadSource {
  const next: LeadSource = { ...r, ...patch, version: r.version + 1, updated_at: nowIso() };
  leadSourcesTable.put(next);
  return next;
}

export const leadSourcesMock: LeadSourcesApi = {
  list: (query = {}) =>
    act(() => {
      manage();
      checkIncludeArchived(query.include_archived);
      const rows = leadSourcesTable
        .all()
        .filter((r) => query.include_archived || !r.archived_at)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return pageOf(rows, query.cursor, query.limit);
    }),
  get: (id) =>
    act(() => {
      manage();
      return leadSourcesTable.find(id);
    }),
  create: async (body): Promise<LeadSourceSecret> => {
    const secret = newSecret();
    const source = await act(() => {
      manage();
      const marketplace = checkMarketplace(body.kind, body.marketplace);
      const name = checkName(body.name);
      checkOwner(body.default_owner_id);
      const map = body.field_map ? checkMap(body.field_map) : apiMap(presetFieldMap(body.preset ?? "generic"));
      const r: LeadSource = {
        ...row(0, name, body.kind),
        id: mockUuid(),
        marketplace,
        auth_mode: body.auth_mode ?? "hmac",
        field_map: map,
        default_owner_id: body.default_owner_id ?? null,
        enabled: body.enabled ?? true,
        intake_path: `/lead-intake/${newToken()}`,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      leadSourcesTable.insert(r);
      audit({ subject_type: "lead_source", subject_id: r.id, action: "create", summary: `Added lead source ${name}` });
      return r;
    });
    // The secret is added outside the table and the audit trail: it exists only in this answer.
    return { ...source, secret };
  },
  update: (id, body, ifMatch) =>
    act(() => {
      manage();
      const r = leadSourcesTable.find(id);
      ensureLive(r);
      checkIfMatch(r.version, ifMatch);
      const next: LeadSource = { ...r };
      if (body.name != null) next.name = checkName(body.name, id);
      if (body.kind != null) next.kind = body.kind;
      if (body.auth_mode != null) next.auth_mode = body.auth_mode;
      if (body.enabled != null) next.enabled = body.enabled;
      if (body.field_map != null) next.field_map = checkMap(body.field_map);
      if (body.default_owner_id !== undefined) {
        checkOwner(body.default_owner_id);
        next.default_owner_id = body.default_owner_id;
      }
      if (body.marketplace !== undefined) next.marketplace = checkMarketplace(next.kind, body.marketplace);
      if (next.kind !== "marketplace") next.marketplace = null;
      const saved = bump(r, next);
      audit({ subject_type: "lead_source", subject_id: id, action: "update", summary: `Updated lead source ${saved.name}` });
      return saved;
    }),
  archive: (id) =>
    act(() => {
      manage();
      const r = leadSourcesTable.find(id);
      if (r.archived_at) return r;
      const saved = bump(r, { archived_at: nowIso() });
      audit({ subject_type: "lead_source", subject_id: id, action: "archive", summary: `Archived lead source ${r.name}` });
      return saved;
    }),
  rotateSecret: async (id): Promise<LeadSecret> => {
    const secret = newSecret();
    await act(() => {
      manage();
      const r = leadSourcesTable.find(id);
      ensureLive(r);
      bump(r, { has_secret: true });
      audit({ subject_type: "lead_source", subject_id: id, action: "update", summary: `Rotated the signing secret of lead source ${r.name}` });
    });
    return { secret };
  },
};

export function registerLeadSourceMockOps(): void {
  defineMockOp("list_lead_sources", ({ query }) => leadSourcesMock.list(query ?? {}));
  defineMockOp("get_lead_source", ({ path }) => leadSourcesMock.get(path!.source_id));
  defineMockOp("create_lead_source", ({ body }) => leadSourcesMock.create(body!));
  defineMockOp("update_lead_source", ({ path, body, ifMatch }) => leadSourcesMock.update(path!.source_id, body!, ifMatch ?? ""));
  defineMockOp("archive_lead_source", ({ path }) => leadSourcesMock.archive(path!.source_id));
  defineMockOp("rotate_lead_source_secret", ({ path }) => leadSourcesMock.rotateSecret(path!.source_id));
}
registerLeadSourceMockOps();
