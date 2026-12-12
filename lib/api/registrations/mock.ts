import { defineMockOp } from "@/lib/api/core/ops";
import { act, audit, checkIfMatch, checkIncludeArchived, diffOf, invalidField, mockHome, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission, respond, todayIso } from "@/lib/api/setup/mock-kit";
import { ENTITY_IN } from "@/lib/api/entities/fixtures";
import { entitiesTable } from "@/lib/api/entities/mock";
import { mockRegistrationTypes } from "@/lib/api/me/packs-fixtures";
import type { RegistrationsApi } from "./api";
import { REGISTRATION_TYPES, registrationFixtures } from "./fixtures";
import { checkRegistrationNumber, packFor, registrationStatus, type Registration, type RegistrationType } from "./logic";

type Row = Omit<Registration, "status" | "days_to_expiry">;
export const registrationsTable = mockTable<Row>(() => registrationFixtures().map((r) => ({ ...r, entity_id: r.entity_id ?? ENTITY_IN })), "Registration");
const SUBJECT = "company_registration";

// BEGIN #227 REX (synthetic type: the backend's pack lists it for India once its registration-type change merges)
const REX_TYPE: RegistrationType = { code: "REX", name: "Registered Exporter (REX) number", hint: "IN followed by letters and digits, as issued by the Export Inspection Council", expires: false, multiple: false, on_trade_documents: true };
/** The backend validates a REX number itself (IN prefix); the mock answers like it so the number field shows the 422. */
const REX_PATTERN = /^IN[0-9A-Z]{8,30}$/;
// END #227 REX

/** Our detailed pack types; for packs we don't detail, F0 core's pack fixtures (same as the shell shows). */
function typesOf(country: string): RegistrationType[] {
  const pack = packFor(country);
  const list = pack !== "_global" ? REGISTRATION_TYPES[pack] : mockRegistrationTypes(country.toUpperCase());
  return pack === "IN" && !list.some((x) => x.code === REX_TYPE.code) ? [...list, REX_TYPE] : list;
}

function typeOf(country: string, code: string): RegistrationType {
  const t = typesOf(country).find((x) => x.code === code.toUpperCase());
  if (!t) {
    throw problem(422, `${code.toUpperCase()} is not a registration used in ${country}.`, { code: "registration_type_unknown", details: { allowed: typesOf(country).map((x) => x.code) } });
  }
  return t;
}

function read(row: Row, warning: string | null = null): Registration {
  const { status, days } = registrationStatus(row.valid_from, row.valid_to, todayIso());
  return { ...row, status, days_to_expiry: days, warning };
}

function validated(country: string, type: RegistrationType, raw: string): { value: string; warning: string | null } {
  if (type.code === REX_TYPE.code) {
    const value = raw.trim().replace(/\s+/g, "").toUpperCase();
    if (!REX_PATTERN.test(value)) throw invalidField("number", "A REX number starts with IN, then letters and digits.", "registration_invalid");
    return { value, warning: null };
  }
  const r = checkRegistrationNumber(country, type.code, raw);
  if (!r.ok) throw invalidField("number", r.message, "registration_invalid");
  return { value: r.value, warning: r.warning ?? null };
}

function checkUnique(country: string, type: RegistrationType, number: string, exclude: string | null, entityId: string | null = null) {
  const live = registrationsTable.all().filter((r) => !r.archived_at && r.country === country && r.type_code === type.code && r.id !== exclude && (r.entity_id ?? null) === entityId);
  if (live.some((r) => r.number === number)) throw problem(409, `This ${type.name} is already recorded.`, { code: "registration_duplicate" });
  if (live.length && !type.multiple && exclude === null) {
    throw problem(409, `Only one live ${type.name} can be recorded. Archive the old one first.`, { code: "registration_single", details: { existing_id: live[0].id } });
  }
}

export const registrationsMock: RegistrationsApi = {
  async types(country) {
    const c = (country ?? mockHome().country).toUpperCase();
    return respond({ country: c, pack: packFor(c), types: typesOf(c) });
  },
  async list(query = {}) {
    checkIncludeArchived(query.include_archived);
    const rows = registrationsTable
      .all()
      .filter((r) => query.include_archived || !r.archived_at)
      .filter((r) => !query.type_code || r.type_code === query.type_code.toUpperCase())
      .filter((r) => !query.country || r.country === query.country.toUpperCase())
      .filter((r) => !query.entity_id || r.entity_id === query.entity_id)
      .map((r) => read(r))
      .filter((r) => query.expiring_within_days == null || (r.days_to_expiry !== null && r.days_to_expiry !== undefined && r.days_to_expiry <= query.expiring_within_days))
      .sort((a, b) => a.country.localeCompare(b.country) || a.type_code.localeCompare(b.type_code) || a.number.localeCompare(b.number));
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  async get(id) {
    return respond(read(registrationsTable.find(id)));
  },
  create: (body) =>
    act(() => {
      requirePermission("settings:manage");
      const country = (body.country ?? mockHome().country).toUpperCase();
      const type = typeOf(country, body.type_code);
      const { value, warning } = validated(country, type, body.number);
      if (type.expires && !body.valid_to) throw invalidField("valid_to", `${type.name} expires: add its expiry date.`, "registration_expiry_required");
      if (body.valid_from && body.valid_to && body.valid_to < body.valid_from) throw invalidField("valid_to", "The expiry date can't be before the start date.", "registration_dates");
      // an omitted entity means the default legal entity, as on the backend
      const entityId = body.entity_id ?? entitiesTable.all().find((e) => e.is_default && !e.archived_at)?.id ?? null;
      checkUnique(country, type, value, null, entityId);
      const now = nowIso();
      const row: Row = {
        id: mockUuid(),
        entity_id: entityId,
        country,
        type_code: type.code,
        type_name: type.name,
        number: value,
        issuer: body.issuer ?? null,
        scope: body.scope ?? null,
        valid_from: body.valid_from ?? null,
        valid_to: body.valid_to ?? null,
        document_id: body.document_id ?? null,
        notes: body.notes ?? null,
        print_on_documents: body.print_on_documents ?? type.on_trade_documents,
        is_primary: body.is_primary ?? false,
        archived_at: null,
        warning: null,
        created_at: now,
        updated_at: now,
        version: 1,
      };
      registrationsTable.insert(row);
      audit({ subject_type: SUBJECT, subject_id: row.id, action: "create", summary: `Added ${type.name} ${value}` });
      return read(row, warning);
    }),
  update: (id, body, ifMatch) =>
    act(() => {
      requirePermission("settings:manage");
      const row = registrationsTable.find(id);
      checkIfMatch(row.version, ifMatch);
      if (row.archived_at) throw problem(409, "This registration is archived. Restore it to change it.", { code: "subject_archived" });
      const type = typeOf(row.country, row.type_code);
      const changes = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as typeof body;
      let warning: string | null = null;
      if (changes.number) {
        const v = validated(row.country, type, changes.number);
        changes.number = v.value;
        warning = v.warning;
        if (v.value !== row.number) checkUnique(row.country, type, v.value, row.id, row.entity_id ?? null);
      }
      const validFrom = "valid_from" in changes ? changes.valid_from : row.valid_from;
      const validTo = "valid_to" in changes ? changes.valid_to : row.valid_to;
      if (validFrom && validTo && validTo < validFrom) throw invalidField("valid_to", "The expiry date can't be before the start date.", "registration_dates");
      if (type.expires && !validTo) throw invalidField("valid_to", `${type.name} expires: add its expiry date.`, "registration_expiry_required");
      const next: Row = { ...row, ...(changes as Partial<Row>), version: row.version + 1, updated_at: nowIso() };
      registrationsTable.put(next);
      const fields = Object.keys(changes);
      const pick = (r: Row) => Object.fromEntries(fields.map((f) => [f, r[f as keyof Row]]));
      const diffs = diffOf(pick(row), pick(next));
      if (diffs.length) audit({ subject_type: SUBJECT, subject_id: id, action: "update", summary: `Updated ${type.name} ${next.number}`, diffs });
      return read(next, warning);
    }),
  archive: (id, ifMatch) =>
    act(() => {
      requirePermission("settings:manage");
      const row = registrationsTable.find(id);
      checkIfMatch(row.version, ifMatch);
      registrationsTable.put({ ...row, archived_at: nowIso(), version: row.version + 1, updated_at: nowIso() });
      audit({ subject_type: SUBJECT, subject_id: id, action: "delete", summary: `Archived ${row.type_name} ${row.number}` });
    }),
};

export function registerRegistrationsMockOps(): void {
  defineMockOp("list_registration_types", ({ query }) => registrationsMock.types(query?.country));
  defineMockOp("list_registrations", ({ query }) => registrationsMock.list(query));
  defineMockOp("get_registration", ({ path }) => registrationsMock.get(path!.registration_id));
  defineMockOp("create_registration", ({ body }) => registrationsMock.create(body!));
  defineMockOp("update_registration", ({ path, body, ifMatch }) => registrationsMock.update(path!.registration_id, body!, ifMatch ?? ""));
  defineMockOp("archive_registration", async ({ path, ifMatch }) => {
    await registrationsMock.archive(path!.registration_id, ifMatch ?? "");
    return undefined as never;
  });
}
registerRegistrationsMockOps();
