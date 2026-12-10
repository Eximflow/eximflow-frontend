import { defineMockOp } from "@/lib/api/core/ops";
import { entitiesTable } from "@/lib/api/entities/mock";
import { act, audit, checkIfMatch, invalidField, mockTable, notFound, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { schemeFixtures } from "./fixtures";
import type { EInvoiceScope } from "./logic";

type Row = EInvoiceScope & { entity_id: string };

export const eInvoiceTable = mockTable<Row>(() => Object.entries(schemeFixtures()).flatMap(([entity_id, list]) => list.map((s) => ({ ...s, entity_id }))), "E-invoicing scheme", (r) => `${r.entity_id}:${r.scheme_code}`);

const read = (row: Row): EInvoiceScope => {
  const { entity_id, ...scope } = row;
  void entity_id;
  return scope;
};

export function registerEInvoicingMockOps(): void {
  defineMockOp("list_entity_e_invoicing", async ({ path }) => {
    requirePermission("tenant:read");
    entitiesTable.find(path!.entity_id);
    return respond({ items: eInvoiceTable.all().filter((r) => r.entity_id === path!.entity_id).map(read) });
  });
  defineMockOp("put_entity_e_invoicing", ({ path, body, ifMatch }) =>
    act(() => {
      requirePermission("settings:manage");
      const { entity_id, scheme_code } = path!;
      entitiesTable.find(entity_id);
      const row = eInvoiceTable.maybe(`${entity_id}:${scheme_code}`);
      if (!row) throw notFound("E-invoicing scheme");
      if (row.version !== null) checkIfMatch(row.version, ifMatch);
      if (typeof body?.in_scope !== "boolean") throw invalidField("in_scope", "Say whether this entity is in scope.");
      const next: Row = { ...row, in_scope: body.in_scope, since: body.in_scope ? (body.since ?? null) : null, basis: body.basis?.trim() || null, version: (row.version ?? 0) + 1 };
      eInvoiceTable.put(next);
      audit({ subject_type: "entity", subject_id: entity_id, action: "update", summary: `E-invoicing ${scheme_code}: ${next.in_scope ? "in scope" : "not in scope"}` });
      return read(next);
    }),
  );
}

registerEInvoicingMockOps();
