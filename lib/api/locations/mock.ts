import { defineMockOp } from "@/lib/api/core/ops";
import { act, audit, checkIfMatch, checkIncludeArchived, hasDependents, invalidField, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { entitiesTable } from "@/lib/api/entities/mock";
import { ENTITY_IN } from "@/lib/api/entities/fixtures";
import type { Dependent } from "@/lib/api/core/errors";
import { LOCATION_REGISTRATIONS, LOCATION_USAGE, locationFixtures } from "./fixtures";
import { validateLocationForm, type Location, type LocationDetail } from "./logic";

export const locationsTable = mockTable(locationFixtures, "Location");

const KIND_LABEL: Record<string, string> = { head_office: "Head office", branch: "Branch", plant: "Plant", warehouse: "Warehouse", other: "Other" };

function check(v: Partial<Location>) {
  const e = validateLocationForm({ ...v, phone: v.phone ?? undefined, email: v.email ?? undefined });
  const [f] = Object.keys(e);
  if (f) throw invalidField(f, e[f]);
}

function detail(l: Location): LocationDetail {
  return { ...l, registrations: LOCATION_REGISTRATIONS[l.id] ?? [] };
}

function liveEntity(id: string) {
  const e = entitiesTable.maybe(id);
  if (!e || e.archived_at) throw invalidField("entity_id", "Choose an entity that exists and isn't removed.");
}

/** PATCH semantics: an absent field is untouched; null clears only the optional ones. */
const NULLABLE = ["line2", "region", "postal_code", "email", "phone", "notes"];

export function registerLocationMockOps(): void {
  defineMockOp("list_locations", async ({ query }) => {
    requirePermission("tenant:read");
    checkIncludeArchived(query?.include_archived);
    const needle = query?.q?.trim().toLowerCase();
    const rows = locationsTable
      .all()
      .filter((l) => query?.include_archived || !l.archived_at)
      .filter((l) => !query?.entity_id || l.entity_id === query.entity_id)
      .filter((l) => !query?.kind || l.kind === query.kind)
      .filter((l) => !query?.country || l.country === query.country.toUpperCase())
      .filter((l) => !needle || [l.name, l.code, l.city].some((s) => s.toLowerCase().includes(needle)))
      .sort((a, b) => Number(!!a.archived_at) - Number(!!b.archived_at) || Number(b.kind === "head_office") - Number(a.kind === "head_office") || a.name.localeCompare(b.name));
    return respond(pageOf(rows, query?.cursor, query?.limit));
  });
  defineMockOp("get_location", async ({ path }) => {
    requirePermission("tenant:read");
    return respond(detail(locationsTable.find(path!.location_id)));
  });
  defineMockOp("create_location", ({ body }) =>
    act(() => {
      requirePermission("settings:manage");
      const { entity_id: wanted, ...rest } = body!;
      const input = { ...rest, country: body!.country.toUpperCase(), code: body!.code.trim(), name: body!.name.trim() };
      check({ ...input, timezone: input.timezone ?? undefined });
      const entity_id = wanted ?? entitiesTable.all().find((e) => e.is_default)?.id ?? ENTITY_IN;
      liveEntity(entity_id);
      const now = nowIso();
      const row: Location = {
        line2: null, region: null, postal_code: null, email: null, phone: null, notes: null, ...input, line1: input.line1,
        timezone: input.timezone ?? entitiesTable.find(entity_id).timezone, entity_id,
        kind_label: KIND_LABEL[input.kind] ?? "", id: mockUuid(), archived_at: null, created_at: now, updated_at: now, version: 1,
      };
      locationsTable.insert(row);
      audit({ subject_type: "location", subject_id: row.id, action: "create", summary: `Added ${row.name}` });
      return detail(row);
    }),
  );
  defineMockOp("update_location", ({ path, body, ifMatch }) =>
    act(() => {
      requirePermission("settings:manage");
      const l = locationsTable.find(path!.location_id);
      checkIfMatch(l.version, ifMatch);
      if (l.archived_at) throw problem(409, "This site is archived. Restore it first.", { code: "subject_archived" });
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(body ?? {})) if (v !== undefined && (v !== null || NULLABLE.includes(k))) patch[k] = v;
      if (body && "timezone" in body && !String(body.timezone ?? "").trim()) throw invalidField("timezone", "Choose a time zone.");
      const next = { ...l, ...patch } as Location;
      if (typeof patch.country === "string") next.country = patch.country.toUpperCase();
      if (patch.kind) next.kind_label = KIND_LABEL[next.kind] ?? "";
      check(next);
      const saved = { ...next, version: l.version + 1, updated_at: nowIso() };
      locationsTable.put(saved);
      audit({ subject_type: "location", subject_id: l.id, action: "update", summary: `Updated ${saved.name}` });
      return detail(saved);
    }),
  );
  defineMockOp("delete_location", ({ path, ifMatch }) =>
    act(() => {
      requirePermission("settings:manage");
      const l = locationsTable.find(path!.location_id);
      checkIfMatch(l.version, ifMatch);
      if (l.archived_at) throw problem(409, "This site is archived. Restore it first.", { code: "subject_archived" });
      // The backend's ensure_no_dependents: open shipments and live registrations that point at the site.
      const dependents: Dependent[] = [];
      const shipments = LOCATION_USAGE[l.id] ?? [];
      if (shipments.length) dependents.push({ subject_type: "shipment", label: "Open shipments", count: shipments.length, refs: shipments });
      const regs = (LOCATION_REGISTRATIONS[l.id] ?? []).filter((r) => !r.archived_at);
      if (regs.length) dependents.push({ subject_type: "registration", label: "Registrations", count: regs.length, refs: regs.map((r) => r.number) });
      if (dependents.length) throw hasDependents(`${l.name} is still used by other records. Move or finish that work first.`, dependents);
      locationsTable.put({ ...l, archived_at: nowIso(), version: l.version + 1 });
      audit({ subject_type: "location", subject_id: l.id, action: "delete", summary: `Archived ${l.name}` });
      return undefined;
    }),
  );
}

registerLocationMockOps();
