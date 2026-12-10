/**
 * Export-control decisions on sales orders, mock side (BE #116). MOCK: the demo workspace has no per-order
 * classification, so a line counts as controlled by its description: "encryption" or "5A002" is a listed item
 * (US EAR 5A002), "catch-all" is a product not on the list, "unclassified" has no classification yet. Any other
 * order shows nothing, so existing demo flows keep confirming.
 */
import { defineMockOp, mockError, mockResponse } from "@/lib/api/core";
import { versionOf } from "@/lib/api/core/etag";
import { directoryCountry } from "@/lib/api/sales/directory";
import { salesDb } from "@/lib/api/sales/mock/db";
import type { ExportControlDecision, ExportControlLine, OrderExportControl } from "./decisions";
import { CATCH_ALL_QUESTIONS, anyCatchAllYes, licenceVerdict } from "./decisions";
import { mockLicenceById } from "./mock";

type SoLine = { id: string; line_no: number; product_id: string; description: string };
type MockSo = { id: string; customer_id: string; lines: SoLine[] };

const decisions = new Map<string, ExportControlDecision>();
let seq = 0;
const REGIME = "ear";
const keyOf = (lineId: string, regime: string) => `${lineId}:${regime}`;

export function resetDecisionsMock(): void {
  decisions.clear();
  seq = 0;
}

function kindOf(description: string): { code: string | null; listed: boolean; classified: boolean } | null {
  if (/encrypt|5A002/i.test(description)) return { code: "5A002", listed: true, classified: true };
  if (/catch-all/i.test(description)) return { code: null, listed: false, classified: true };
  if (/unclassified/i.test(description)) return { code: null, listed: false, classified: false };
  return null;
}

function statusOf(line: SoLine, country: string | null): ExportControlLine | null {
  const kind = kindOf(line.description);
  if (!kind) return null;
  const decision = decisions.get(keyOf(line.id, REGIME)) ?? null;
  let status: ExportControlLine["status"];
  if (!kind.classified) status = "needs_classification";
  else if (!decision) status = "needs_decision";
  else if (!kind.listed) {
    const yes = Object.values(decision.catch_all ?? {}).some(Boolean);
    status = yes && !decision.overridden_at ? "catch_all_flagged" : "ok";
  } else if (!decision.licence_required) status = "ok";
  else {
    const l = mockLicenceById(decision.licence_id);
    status = l && licenceVerdict(l, { regime: REGIME, country, code: kind.code, productId: line.product_id }).ok ? "ok" : "licence_insufficient";
  }
  return { line_id: line.id, line_no: line.line_no, product_id: line.product_id, regime: REGIME, code: kind.code, not_listed: !kind.listed, status, decision };
}

function orderOf(id: string): MockSo {
  const so = salesDb().salesOrders.get(id) as unknown as MockSo | undefined;
  if (!so) throw mockError(404, "Sales order was not found", undefined, "Not found");
  return so;
}

export function mockOrderExportControl(id: string): OrderExportControl {
  const so = orderOf(id);
  const country = directoryCountry(so.customer_id);
  const lines = so.lines.map((l) => statusOf(l, country)).filter((l): l is ExportControlLine => l !== null);
  return { sales_order_id: id, destination_country: country, end_user_id: null, regimes: lines.length ? [REGIME] : [], lines, ok: lines.every((l) => l.status === "ok") };
}

/** What the real confirm answers with 409 `export_control_unresolved`; throws nothing when the order is clear. */
export function mockEnsureOrderClear(id: string): void {
  const problems = mockOrderExportControl(id)
    .lines.filter((l) => l.status !== "ok")
    .map((l) => ({ line_id: l.line_id, line_no: l.line_no, product_id: l.product_id, regime: l.regime, status: l.status }));
  if (problems.length) throw mockError(409, "Some lines still need an export-control decision.", { code: "export_control_unresolved", problems }, "Export control unresolved");
}

let registered = false;

export function registerDecisionMocks(): void {
  if (registered) return;
  registered = true;
  defineMockOp("get_sales_order_export_control", ({ path }) => mockResponse(mockOrderExportControl(path!.order_id)));
  defineMockOp("put_sales_order_line_export_control", ({ path, body, ifMatch }) => {
    const b = body!;
    const so = orderOf(path!.order_id);
    const line = so.lines.find((l) => l.id === path!.line_id);
    const row = line ? statusOf(line, directoryCountry(so.customer_id)) : null;
    if (!line || !row) throw mockError(404, "Line was not found", undefined, "Not found");
    const key = keyOf(line.id, path!.regime);
    const prev = decisions.get(key);
    if (prev && ifMatch != null) {
      const v = typeof ifMatch === "number" ? ifMatch : versionOf(ifMatch);
      if (v !== prev.version) throw mockError(412, "Someone changed this after you loaded it. Reload and try again.", { current_version: prev.version }, "The record changed since you loaded it");
    }
    if (row.status === "needs_classification") throw mockError(409, "Classify the product first.", { code: "product_not_classified" }, "Conflict");
    if (!row.not_listed) {
      if (b.licence_required && !b.licence_id) throw mockError(422, "Pick the licence that covers it.", { code: "export_control_licence_missing" }, "Validation failed");
      if (!b.licence_required && !b.reason?.trim()) throw mockError(422, "Say why no licence is needed.", { code: "export_control_reason_required" }, "Validation failed");
    } else {
      if (!b.catch_all || !CATCH_ALL_QUESTIONS.every((k) => typeof b.catch_all![k] === "boolean")) throw mockError(422, "Answer the three questions.", { code: "export_control_catch_all_required" }, "Validation failed");
      // Like the backend: an override only on a line a "yes" already flagged, and with a reason.
      if (b.override && row.status !== "catch_all_flagged") throw mockError(422, "Nothing to override.", { code: "export_control_override_unneeded" }, "Validation failed");
      if (anyCatchAllYes(b.catch_all) && b.override && !b.reason?.trim()) throw mockError(422, "Give the reason.", { code: "export_control_reason_required" }, "Validation failed");
    }
    const now = new Date().toISOString();
    const next: ExportControlDecision = {
      id: prev?.id ?? `xcd_${String(++seq).padStart(4, "0")}`,
      sales_order_id: so.id,
      sales_order_line_id: line.id,
      product_id: line.product_id,
      regime: path!.regime,
      code: row.code,
      licence_required: b.licence_required,
      licence_id: b.licence_required ? (b.licence_id ?? null) : null,
      reason: b.reason ?? null,
      catch_all: b.catch_all ? { ...b.catch_all } : null,
      decided_at: now,
      decided_by: "usr_demo_amara",
      overridden_at: b.override ? now : null,
      overridden_by: b.override ? "usr_demo_amara" : null,
      version: (prev?.version ?? 0) + 1,
    };
    decisions.set(key, next);
    return mockResponse(next);
  });
}
