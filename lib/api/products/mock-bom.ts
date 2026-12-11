/**
 * Mock adapter for the bill of materials (backend #644): every save replaces the whole list as revision n+1,
 * If-Match is the active revision (412 stale, 428 missing once a BOM is active), and the 422 rules name the
 * line they are about (self component, loop, duplicate, unknown/archived component, units that don't convert).
 */
import { mockResponse } from "@/lib/api/core/mock";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { bomFixtures, BOM_MAX_LINES, BOM_QUANTITY_PLACES, BOM_SCRAP_PLACES } from "./bom";
import { cmp, isDecimal, placesOf, quantize, toFixed, tryDec } from "./decimal";
import { checkVersion, conflict, fieldError, newId, notFound, nowIso, preconditionFailed, requirePermission, unprocessable } from "./mock-kit";
import { mockProduct } from "./mock";
import { UNITS } from "./reference";
import type { ProductsApi } from "./api";
import type { Bom, BomLineRead, BomWrite } from "./types";

let revisions: Bom[] = bomFixtures();

export function resetBomMock(): void {
  revisions = bomFixtures();
}

const KIND_OF = new Map(UNITS.map((u) => [u.code, u.kind]));

function notFoundBom(): never {
  throw apiErrorFrom({ title: "Not found", status: 404, detail: "This product has no bill of materials.", details: { code: "bom_not_found" } });
}

const of = (productId: string) => revisions.filter((b) => b.product_id === productId);
const activeOf = (productId: string) => of(productId).find((b) => b.status === "active");

function requireProduct(productId: string) {
  const p = mockProduct(productId);
  if (!p) throw notFound("Product");
  return p;
}

function requireWritableProduct(productId: string) {
  requirePermission("master:write");
  const p = requireProduct(productId);
  if (p.archived_at) throw conflict("product_archived", "This product is archived. Restore it to change its bill of materials.");
  return p;
}

/** SKUs from `from` down to `target` through the active bills of materials, or null when `target` isn't below it. */
function pathTo(from: string, target: string, seen = new Set<string>()): string[] | null {
  if (from === target) return [mockProduct(from)?.sku ?? from];
  if (seen.has(from)) return null;
  seen.add(from);
  for (const l of activeOf(from)?.lines ?? []) {
    const rest = pathTo(l.component_product_id, target, seen);
    if (rest) return [mockProduct(from)?.sku ?? from, ...rest];
  }
  return null;
}

/** The backend's order: shape of each line, then duplicates, itself, unknown, archived, units (line by line), and loops last. */
function toLines(productId: string, body: BomWrite): BomLineRead[] {
  if (!body.lines.length || body.lines.length > BOM_MAX_LINES) throw fieldError("lines", "bom_lines_count", "bom_lines_count");
  const seen = new Set<string>();
  const lines = body.lines.map((l, i) => {
    const lineNo = i + 1;
    const q = tryDec(String(l.quantity));
    const s = tryDec(String(l.scrap_pct ?? "0"));
    if (!q || !isDecimal(String(l.quantity)) || cmp(q, 0) <= 0 || placesOf(q) > BOM_QUANTITY_PLACES) throw fieldError(["lines", i, "quantity"], "bom_quantity_invalid", "bom_quantity_invalid");
    if (!s || cmp(s, 0) < 0 || cmp(s, 100) >= 0 || placesOf(s) > BOM_SCRAP_PLACES) throw fieldError(["lines", i, "scrap_pct"], "bom_scrap_invalid", "bom_scrap_invalid");
    if (seen.has(l.component_product_id)) throw unprocessable("bom_duplicate_component", "This component is listed twice.", { line_no: lineNo });
    seen.add(l.component_product_id);
    if (l.component_product_id === productId) throw unprocessable("bom_self_component", "A product can't be a component of itself.", { line_no: lineNo });
    const c = mockProduct(l.component_product_id);
    if (!c) throw unprocessable("bom_component_not_found", "This component doesn't exist.", { line_no: lineNo });
    if (c.archived_at) throw unprocessable("bom_component_archived", "This component is archived.", { line_no: lineNo });
    const kind = KIND_OF.get(l.unit);
    if (!kind || kind !== KIND_OF.get(c.unit)) throw unprocessable("bom_unit_incompatible", "This unit doesn't convert to the component's unit.", { line_no: lineNo, unit: l.unit, component_unit: c.unit });
    return {
      id: newId(0x18),
      line_no: lineNo,
      component_product_id: c.id,
      component_sku: c.sku,
      component_name: c.name,
      component_unit: c.unit,
      component_archived: false,
      quantity: toFixed(quantize(q, 6), 6),
      unit: l.unit,
      scrap_pct: toFixed(quantize(s, 2), 2),
      note: l.note?.trim() || null,
    };
  });
  lines.forEach((l, i) => {
    const loop = pathTo(l.component_product_id, productId);
    if (loop) throw unprocessable("bom_cycle", "This would make a loop.", { line_no: i + 1, path: loop });
  });
  return lines;
}

/** Refresh the component facts (name, archived) of a stored revision the way the API reads them. */
function fresh(b: Bom): Bom {
  return {
    ...b,
    lines: b.lines.map((l) => {
      const c = mockProduct(l.component_product_id);
      return c ? { ...l, component_sku: c.sku, component_name: c.name, component_unit: c.unit, component_archived: !!c.archived_at } : l;
    }),
  };
}

export const mockBomApi: Pick<ProductsApi, "bom" | "saveBom" | "retireBom" | "bomRevisions"> = {
  async bom(productId) {
    requirePermission("master:read");
    requireProduct(productId);
    const a = activeOf(productId);
    return mockResponse(a ? fresh(a) : null);
  },

  async saveBom(productId, body, revision) {
    requireWritableProduct(productId);
    const active = activeOf(productId);
    if (active) checkVersion(active.revision, revision);
    else if (revision !== null) throw preconditionFailed("bom_not_found", "There is no active bill of materials to replace. Reload and try again.");
    const lines = toLines(productId, body);
    const next: Bom = {
      id: newId(0x17),
      product_id: productId,
      revision: Math.max(0, ...of(productId).map((b) => b.revision)) + 1,
      status: "active",
      note: body.note?.trim() || null,
      created_at: nowIso(),
      created_by: null,
      ended_at: null,
      lines,
    };
    revisions = [...revisions.map((b) => (b === active ? { ...b, status: "superseded" as const, ended_at: nowIso() } : b)), next];
    return mockResponse(next);
  },

  async retireBom(productId, revision) {
    requireWritableProduct(productId);
    const active = activeOf(productId);
    if (!active) notFoundBom();
    checkVersion(active.revision, revision);
    revisions = revisions.map((b) => (b === active ? { ...b, status: "retired" as const, ended_at: nowIso() } : b));
    await mockResponse(null);
  },

  async bomRevisions(productId) {
    requirePermission("master:read");
    requireProduct(productId);
    return mockResponse({ items: of(productId).map(fresh).sort((a, b) => b.revision - a.revision) });
  },
};

export { notFoundBom };
