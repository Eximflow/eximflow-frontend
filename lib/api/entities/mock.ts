import { defineMockOp } from "@/lib/api/core/ops";
import { emitMockStreamEvent } from "@/lib/api/stream";
import { packCodeFor } from "@/lib/packs";
import { DEFAULT_SERIES, templateError } from "@/lib/api/numbering/logic";
import { membersTable } from "@/lib/api/members/mock";
import { act, audit, checkIfMatch, checkIncludeArchived, invalidField, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { COUNTS, ENTITY_USAGE, REGISTRATIONS, entityFixtures, groupFixture, linkFixtures, scopeFixtures, seriesFixtures, type EntitySeries } from "./fixtures";
import { validateEntityForm, type Entity, type EntityDetail } from "./logic";

export const entitiesTable = mockTable(entityFixtures, "Entity");
export const entitySeriesTable = mockTable(seriesFixtures, "Numbering series", (s) => `${s.entity_id}:${s.key}`);
export const memberScopeTable = mockTable(scopeFixtures, "Member", (r) => r.member_id);

const FIELD_FOR: Record<string, string> = { code: "Enter a short code for this entity.", codeFormat: "Use letters, numbers, dots, dashes or underscores (up to 20).", legalName: "Enter the legal name.", country: "Choose a country.", currency: "Choose the base currency.", month: "Choose the month the financial year starts.", timezone: "Choose a time zone." };

function check(v: Partial<Entity>) {
  const e = validateEntityForm({ ...v, fiscal_year_start_month: String(v.fiscal_year_start_month ?? "") });
  const [field] = Object.keys(e);
  if (field) throw invalidField(field, FIELD_FOR[e[field]] ?? "Check this field.");
}

function uniqueCode(code: string, except?: string) {
  if (entitiesTable.all().some((x) => x.id !== except && x.code.toLowerCase() === code.toLowerCase())) throw invalidField("code", `The code ${code} is already used by another entity.`, "duplicate_code");
}

function detail(e: Entity): EntityDetail {
  const { bank_account_count, location_count } = COUNTS[e.id] ?? { bank_account_count: 0, location_count: 0 };
  return { ...e, registrations: REGISTRATIONS[e.id] ?? [], bank_account_count, location_count };
}

function readSeries({ key, template, reset, next_value, period_label, version }: EntitySeries) {
  return { key, template, reset, next_value, period_label, version };
}

function liveEntity(id: string): Entity {
  const e = entitiesTable.find(id);
  if (e.archived_at) throw problem(409, "This entity is archived. Restore it first.", { code: "subject_archived" });
  return e;
}

export function registerEntityMockOps(): void {
  defineMockOp("list_entities", async ({ query }) => {
    requirePermission("tenant:read");
    checkIncludeArchived(query?.include_archived);
    const rows = entitiesTable
      .all()
      .filter((e) => query?.include_archived || !e.archived_at)
      .sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.code.localeCompare(b.code));
    return respond(pageOf(rows, query?.cursor, query?.limit));
  });
  defineMockOp("get_entity", async ({ path }) => {
    requirePermission("tenant:read");
    return respond(detail(entitiesTable.find(path!.entity_id)));
  });
  defineMockOp("create_entity", ({ body }) =>
    act(() => {
      requirePermission("settings:manage");
      const input = { ...body!, code: body!.code.trim(), country: body!.country.toUpperCase(), base_currency: body!.base_currency.toUpperCase() };
      check(input as Partial<Entity>);
      uniqueCode(input.code);
      const now = nowIso();
      const row: Entity = {
        trade_name: null, party_id: null, registered_address: null, notes: null, ...input,
        id: mockUuid(), pack: packCodeFor(input.country), is_default: false, archived_at: null, created_at: now, updated_at: now, version: 1,
      };
      entitiesTable.append(row);
      audit({ subject_type: "entity", subject_id: row.id, action: "create", summary: `Added ${row.code}` });
      emitMockStreamEvent({ type: "entity.created", subject_type: "entity", subject_id: row.id });
      return detail(row);
    }),
  );
  defineMockOp("update_entity", ({ path, body, ifMatch }) =>
    act(() => {
      requirePermission("settings:manage");
      const e = entitiesTable.find(path!.entity_id);
      checkIfMatch(e.version, ifMatch);
      if (e.archived_at) throw problem(409, "This entity is archived. Restore it first.", { code: "subject_archived" });
      // PATCH semantics: an absent field is untouched; null clears only the optional ones.
      const NULLABLE = ["trade_name", "notes", "party_id", "registered_address"];
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(body ?? {})) if (v !== undefined && (v !== null || NULLABLE.includes(k))) patch[k] = v;
      const fields = { ...patch } as Partial<Entity>;
      delete fields.is_default;
      const next: Entity = { ...e, ...fields };
      if (fields.country) next.country = fields.country.toUpperCase();
      if (fields.base_currency) next.base_currency = fields.base_currency.toUpperCase();
      if (fields.country) next.pack = packCodeFor(next.country);
      check(next);
      if (fields.code) uniqueCode(fields.code, e.id);
      if (e.is_default && body?.is_default === false) throw invalidField("is_default", "Choose another default entity first.", "default_required");
      if (body?.is_default) entitiesTable.update((x) => x.id !== e.id && x.is_default, (x) => ({ ...x, is_default: false, version: x.version + 1 }));
      const saved = { ...next, is_default: body?.is_default ?? e.is_default, version: e.version + 1, updated_at: nowIso() };
      entitiesTable.put(saved);
      audit({ subject_type: "entity", subject_id: e.id, action: "update", summary: `Updated ${saved.code}` });
      emitMockStreamEvent({ type: "entity.updated", subject_type: "entity", subject_id: e.id });
      return detail(saved);
    }),
  );
  defineMockOp("delete_entity", ({ path }) =>
    act(() => {
      requirePermission("settings:manage");
      const e = liveEntity(path!.entity_id);
      if (e.is_default) throw problem(409, "The default entity can't be removed. Make another entity the default first.", { code: "entity_is_default" });
      const used = ENTITY_USAGE[e.id];
      if (used) throw problem(409, `This entity has records (${used}) and can't be removed. Move or finish that work first.`, { code: "entity_in_use" });
      entitiesTable.put({ ...e, archived_at: nowIso(), version: e.version + 1 });
      audit({ subject_type: "entity", subject_id: e.id, action: "delete", summary: `Removed ${e.code}` });
      emitMockStreamEvent({ type: "entity.archived", subject_type: "entity", subject_id: e.id });
      return undefined;
    }),
  );
  defineMockOp("get_group_summary", async () => {
    requirePermission("finance:read");
    return respond(groupFixture());
  });
  defineMockOp("list_intercompany_links", async ({ query }) => {
    requirePermission("trade:read");
    const id = query?.entity_id;
    const rows = linkFixtures()
      .filter((l) => !id || l.seller_entity_id === id || l.buyer_entity_id === id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return respond(pageOf(rows, query?.cursor, query?.limit));
  });
  defineMockOp("list_entity_numbering_series", async ({ path }) => {
    requirePermission("tenant:read");
    entitiesTable.find(path!.entity_id);
    return respond(entitySeriesTable.all().filter((s) => s.entity_id === path!.entity_id).map(readSeries));
  });
  defineMockOp("put_entity_numbering_series", ({ path, body, ifMatch }) =>
    act(() => {
      requirePermission("settings:manage");
      const { entity_id, key } = path!;
      liveEntity(entity_id);
      const problemText = templateError(body!.template);
      if (problemText) throw invalidField("template", problemText, "template_invalid");
      if (body!.next_value != null && body!.next_value < 1) throw invalidField("next_value", "The next number must be 1 or more.");
      if (!(key in DEFAULT_SERIES)) throw problem(404, `Numbering series ${key} not found.`);
      const existing = entitySeriesTable.maybe(`${entity_id}:${key}`);
      if (existing) checkIfMatch(existing.version, ifMatch);
      const reset = body!.reset ?? existing?.reset ?? "never";
      const next: EntitySeries = { entity_id, key, template: body!.template, reset, next_value: body!.next_value ?? existing?.next_value ?? 1, period_label: existing && existing.reset === reset ? existing.period_label : null, version: (existing?.version ?? 0) + 1 };
      if (existing) entitySeriesTable.put(next);
      else entitySeriesTable.append(next);
      audit({ subject_type: "numbering_series", subject_id: entity_id, action: "update", summary: `Numbering for ${key}: ${next.template}` });
      return readSeries(next);
    }),
  );
  defineMockOp("get_member_entities", async ({ path }) => {
    requirePermission("tenant:read");
    const id = path!.member_id;
    const member = membersTable.find(id);
    const ids = member.role === "owner" ? [] : (memberScopeTable.maybe(id)?.entity_ids ?? []);
    return respond({ member_id: id, entity_ids: ids, home_entity_id: ids[0] ?? null, restricted: ids.length > 0 });
  });
  defineMockOp("put_member_entities", ({ path, body }) =>
    act(() => {
      requirePermission("members:manage");
      const id = path!.member_id;
      const member = membersTable.find(id);
      const ids = [...new Set(body?.entity_ids ?? [])];
      if (member.role === "owner" && ids.length) throw problem(409, "Owners work in every entity, so they can't be limited.", { code: "owner_not_restricted" });
      for (const eid of ids) if (!entitiesTable.maybe(eid) || entitiesTable.find(eid).archived_at) throw invalidField("entity_ids", "Choose entities that exist and aren't removed.");
      if (memberScopeTable.maybe(id)) memberScopeTable.put({ member_id: id, entity_ids: ids });
      else memberScopeTable.append({ member_id: id, entity_ids: ids });
      audit({ subject_type: "membership", subject_id: id, action: "update", summary: `Entities for ${member.full_name}: ${ids.length ? ids.length : "all"}` });
      emitMockStreamEvent({ type: "membership.updated", subject_type: "membership", subject_id: id });
      return { member_id: id, entity_ids: ids, home_entity_id: ids[0] ?? null, restricted: ids.length > 0 };
    }),
  );
}

registerEntityMockOps();
