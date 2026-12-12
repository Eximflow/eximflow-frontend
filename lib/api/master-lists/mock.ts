import { act, audit, checkIfMatch, checkIncludeArchived, diffOf, hasDependents, invalidField, mockTable, mockUuid, notFound, nowIso, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { EntryKind, MasterEntry, MasterEntryInput, MasterEntryPatch, MasterListKind, MasterListsApi, UnitKind } from "./api";
import { GUARDED_FIELDS, MASTER_IN_USE, MASTER_USAGE, masterListFixtures } from "./fixtures";
import { PROBLEM_COPY, masterEntryProblems, normaliseCode, type MasterDraft } from "./logic";

export const masterListsTable = mockTable(masterListFixtures, "List entry");

/** The server stores the singular kind; the URL uses the plural one. */
const ENTRY_KIND: Record<MasterListKind, EntryKind> = { units: "unit", package_types: "package_type", ports: "place" };
const SUBJECT: Record<MasterListKind, string> = { units: "unit", package_types: "package_type", ports: "port" };
const NOUN: Record<MasterListKind, string> = { units: "unit", package_types: "package type", ports: "place" };

/** The standard list's codes for a kind (the reference datasets the `/reference/*` mocks serve). */
async function standardFor(kind: MasterListKind): Promise<{ codes: Set<string>; unitKinds?: Map<string, UnitKind> }> {
  if (kind === "units") {
    const { UNITS } = await import("@/lib/api/reference/data/units");
    return { codes: new Set(UNITS.map((u) => u.code)), unitKinds: new Map(UNITS.map((u) => [u.code, u.kind])) };
  }
  if (kind === "package_types") {
    const { PACKAGE_TYPES } = await import("@/lib/api/reference/data/package-types");
    return { codes: new Set(PACKAGE_TYPES.map((p) => p.code)) };
  }
  const { PORTS } = await import("@/lib/api/reference/data/ports");
  return { codes: new Set(PORTS.map((p) => p.unlocode)) };
}

const DECIMALS = ["factor_to_base", "length_cm", "width_cm", "height_cm", "tare_kg"] as const;

/** The server answers decimals as strings, whatever the body carried. */
function asRow(body: MasterEntryPatch): Partial<MasterEntry> {
  const { code, name, ...rest } = body;
  const out: Record<string, unknown> = { ...rest };
  if (code != null) out.code = code;
  if (name != null) out.name = name;
  for (const f of DECIMALS) if (body[f] != null) out[f] = String(body[f]);
  return out as Partial<MasterEntry>;
}

function normalise(kind: MasterListKind, body: MasterEntryPatch): MasterEntryPatch {
  const out: MasterEntryPatch = { ...body };
  if (body.code != null) out.code = normaliseCode(body.code);
  if (body.name != null) out.name = body.name.trim();
  if (kind === "ports") {
    if (body.country_code) out.country_code = body.country_code.toUpperCase();
    if (body.nearest_port) out.nearest_port = body.nearest_port.toUpperCase();
  }
  return out;
}

function check(kind: MasterListKind, v: MasterDraft, standard: Awaited<ReturnType<typeof standardFor>>, selfId?: string, codeUnchanged = false) {
  const e = masterEntryProblems(kind, v, standard);
  // Like the server, the code rules look at a code that is sent: an entry kept as it is can still change its name or size.
  if (codeUnchanged) delete e.code;
  const [f] = Object.keys(e) as (keyof MasterEntryInput)[];
  // The server names the too-long package code by its own type.
  if (f) throw invalidField(f, PROBLEM_COPY[e[f]!], e[f] === "package_code_too_long" ? "package_type_code_too_long" : e[f]);
  const clash = masterListsTable.all().find((r) => r.kind === ENTRY_KIND[kind] && r.code === v.code && r.id !== selfId);
  if (clash) throw problem(409, `${clash.code} is taken by “${clash.name}”${clash.archived_at ? " (archived — restore it instead)" : ""}.`, { code: "code_taken", details: { field: "code" } });
}

function entryOf(kind: MasterListKind, id: string): MasterEntry {
  const row = masterListsTable.find(id);
  if (row.kind !== ENTRY_KIND[kind]) throw notFound("List entry");
  return row;
}

export const masterListsMock: MasterListsApi = {
  async list(kind, query = {}) {
    checkIncludeArchived(query.include_archived);
    const rows = masterListsTable
      .all()
      .filter((r) => r.kind === ENTRY_KIND[kind] && (query.include_archived || !r.archived_at))
      .sort((a, b) => Number(!!a.archived_at) - Number(!!b.archived_at) || a.code.localeCompare(b.code));
    return respond(pageOf(rows));
  },
  async create(kind, body) {
    const standard = await standardFor(kind);
    return act(() => {
      requirePermission("settings:manage");
      const input = normalise(kind, body) as MasterEntryInput;
      check(kind, input, standard);
      const now = nowIso();
      const row: MasterEntry = {
        id: mockUuid(),
        kind: ENTRY_KIND[kind],
        notes: null,
        unit_kind: null,
        symbol: null,
        base_code: null,
        factor_to_base: null,
        length_cm: null,
        width_cm: null,
        height_cm: null,
        tare_kg: null,
        country_code: null,
        subdivision: null,
        place_kind: null,
        nearest_port: null,
        ...asRow(input),
        code: input.code,
        name: input.name,
        archived_at: null,
        created_at: now,
        updated_at: now,
        version: 1,
      };
      masterListsTable.insert(row);
      audit({ subject_type: SUBJECT[kind], subject_id: row.id, action: "create", summary: `Added ${NOUN[kind]} ${row.code} · ${row.name}` });
      return row;
    });
  },
  async update(kind, id, body, ifMatch) {
    const standard = await standardFor(kind);
    return act(() => {
      requirePermission("settings:manage");
      const row = entryOf(kind, id);
      checkIfMatch(row.version, ifMatch);
      if (row.archived_at) throw problem(409, "This entry is archived. Restore it first.", { code: "subject_archived" });
      const patch = normalise(kind, body);
      if (patch.code && patch.code !== row.code && MASTER_USAGE[id]) throw invalidField("code", "Records use this code. Add a new entry instead of renaming it.", "code_in_use");
      const next: MasterEntry = { ...row, ...asRow(patch), version: row.version + 1, updated_at: nowIso() };
      check(kind, next, standard, id, patch.code == null);
      // custom package types and places: the guarded fields of an entry that records use (BE #896).
      const inUse = MASTER_IN_USE[id];
      if (inUse) {
        const changed = GUARDED_FIELDS[kind].filter((f) => {
          const next = (patch as Record<string, unknown>)[f];
          return next !== undefined && String(next ?? "") !== String((row as Record<string, unknown>)[f] ?? "") && !(f === "factor_to_base" && Number(next) === Number(row.factor_to_base));
        });
        if (changed.length) throw problem(409, `${inUse} records use ${row.code}, so its code and conversion can't change. Add a new entry instead.`, { code: "in_use", details: { count: inUse, fields: changed } });
      }
      masterListsTable.put(next);
      const diffs = diffOf(row as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, { code: "Code", name: "Name", factor_to_base: "Factor", base_code: "Converts to", nearest_port: "Nearest port", notes: "Notes" });
      audit({ subject_type: SUBJECT[kind], subject_id: id, action: "update", summary: `Updated ${NOUN[kind]} ${next.code}`, diffs });
      return next;
    });
  },
  archive: (kind, id, ifMatch) =>
    act(() => {
      requirePermission("settings:manage");
      const row = entryOf(kind, id);
      checkIfMatch(row.version, ifMatch);
      const inUse = MASTER_IN_USE[id];
      if (inUse) throw problem(409, `${inUse} open records use ${row.code}. Finish or change them first, then archive it.`, { code: "in_use", details: { count: inUse } });
      const use = MASTER_USAGE[id];
      if (use) throw hasDependents(`${use.refs.length} records use ${row.code}.`, [{ subject_type: use.subject_type, label: use.label, count: use.refs.length, refs: use.refs }]);
      masterListsTable.put({ ...row, archived_at: nowIso(), version: row.version + 1 });
      audit({ subject_type: SUBJECT[kind], subject_id: id, action: "delete", summary: `Archived ${NOUN[kind]} ${row.code}` });
    }),
  restore: (kind, id) =>
    act(() => {
      requirePermission("settings:manage");
      const row = entryOf(kind, id);
      if (!row.archived_at) return row;
      const next = { ...row, archived_at: null, version: row.version + 1, updated_at: nowIso() };
      masterListsTable.put(next);
      audit({ subject_type: SUBJECT[kind], subject_id: id, action: "restore", summary: `Restored ${NOUN[kind]} ${row.code}` });
      return next;
    }),
};
