"use client";

/**
 * Export-control decisions on a sales order (BE #116, ticket FE #40): per line × regime status, the decision
 * form and the order-confirm 409. Typed operations; the mock lives in `decisions-mock.ts`.
 */
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, problemCode } from "@/lib/api/core/errors";
import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import { opKey } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { etagOf } from "@/lib/api/core/etag";
import type { ExportLicence } from "./logic";

export type OrderExportControl = Schema<"ExportControlStatusRead">;
export type ExportControlLine = Schema<"ExportControlLineStatus">;
export type ExportControlDecision = Schema<"ExportControlDecisionRead">;
export type ExportControlDecisionBody = Schema<"ExportControlDecisionPut">;
export type CatchAllAnswers = Schema<"CatchAllAnswers">;

/** The statuses a row can be in on an order (`needs_order_line` exists for shipments only, never on an order). */
export const ORDER_STATUSES = ["ok", "needs_classification", "needs_decision", "licence_insufficient", "catch_all_flagged"] as const;
export type OrderControlStatus = (typeof ORDER_STATUSES)[number];
export const isOrderStatus = (s: string): s is OrderControlStatus => (ORDER_STATUSES as readonly string[]).includes(s);

export const CATCH_ALL_QUESTIONS = ["military_end_use", "wmd_concern", "sanctioned_end_user"] as const;
export type CatchAllKey = (typeof CATCH_ALL_QUESTIONS)[number];

// ---------- the order-confirm 409 ----------

/** One unresolved line in the confirm 409. Not in the OpenAPI; mirrors backend LineResult.problem. */
export interface UnresolvedProblem {
  line_id: string;
  line_no: number;
  product_id: string | null;
  regime: string;
  /** Any of `OrderControlStatus` except `ok`; kept a string so a status we do not know yet still shows. */
  status: string;
}

export const EXPORT_CONTROL_UNRESOLVED = "export_control_unresolved";

/**
 * The lines the server listed when confirming was refused for export control, or null when `err` is any other
 * error. Parsed defensively: entries that are not objects with a line id are dropped.
 */
export function unresolvedProblems(err: unknown): UnresolvedProblem[] | null {
  if (!(err instanceof ApiError) || err.status !== 409 || problemCode(err.problem) !== EXPORT_CONTROL_UNRESOLVED) return null;
  const raw = err.problem.details?.problems;
  const list = Array.isArray(raw) ? raw : [];
  const out: UnresolvedProblem[] = [];
  for (const p of list) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    if (typeof o.line_id !== "string") continue;
    out.push({
      line_id: o.line_id,
      line_no: typeof o.line_no === "number" ? o.line_no : 0,
      product_id: typeof o.product_id === "string" ? o.product_id : null,
      regime: typeof o.regime === "string" ? o.regime : "",
      status: typeof o.status === "string" ? o.status : "",
    });
  }
  return out;
}

export const problemKey = (p: Pick<UnresolvedProblem, "line_id" | "regime">) => `${p.line_id}:${p.regime}`;

// ---------- rules ----------

/** The panel shows when any row is not ok, or a decision is on file (it can be changed). */
export function panelVisible(s: OrderExportControl | undefined): boolean {
  return !!s && s.lines.some((l) => l.status !== "ok" || !!l.decision);
}

export const anyCatchAllYes = (a: Partial<Record<CatchAllKey, boolean>>) => CATCH_ALL_QUESTIONS.some((k) => a[k] === true);

export type LicenceVerdict = { ok: true } | { ok: false; why: "not_valid" | "expired" | "exhausted" | "country" | "regime" };

/** Whether a licence can be picked for a line: right regime, valid today, covers the buyer's country, has balance. */
export function licenceVerdict(l: ExportLicence, regime: string, country: string | null | undefined): LicenceVerdict {
  if (l.regime !== regime) return { ok: false, why: "regime" };
  if (l.status === "expired") return { ok: false, why: "expired" };
  if (l.status === "not_yet_valid") return { ok: false, why: "not_valid" };
  if (l.status === "exhausted") return { ok: false, why: "exhausted" };
  // A licence that names no countries is not limited by country.
  if (country && l.countries.length > 0 && !l.countries.includes(country.toUpperCase())) return { ok: false, why: "country" };
  return { ok: true };
}

/** The balance a licence still has, for a picker line: value first, then quantity. */
export function balanceOf(l: Pick<ExportLicence, "value_balance" | "quantity_balance" | "currency" | "quantity_unit">): { amount: string; unit: string } | null {
  if (l.value_balance != null) return { amount: l.value_balance, unit: l.currency ?? "" };
  if (l.quantity_balance != null) return { amount: l.quantity_balance, unit: l.quantity_unit ?? "" };
  return null;
}

// ---------- hooks ----------

const orderPath = (orderId: string) => ({ path: { order_id: orderId } });
export const orderExportControlKey = (orderId: string) => opKey("get_sales_order_export_control", orderPath(orderId));

export function useOrderExportControl(orderId: string | null | undefined, enabled = true) {
  return useOp("get_sales_order_export_control", orderPath(orderId ?? ""), { enabled: enabled && !!orderId });
}

export function useDecideOrderLine(orderId: string) {
  const qc = useQueryClient();
  const mutation = useOpMutation("put_sales_order_line_export_control", { invalidate: [orderExportControlKey(orderId)] });
  return {
    ...mutation,
    decide: (line: Pick<ExportControlLine, "line_id" | "regime" | "decision">, body: ExportControlDecisionBody) =>
      mutation.mutateAsync({
        path: { order_id: orderId, line_id: line.line_id, regime: line.regime },
        body,
        // Replacing a decision needs If-Match; the first one does not.
        ifMatch: line.decision ? etagOf(line.decision) : undefined,
      }),
    refresh: () => qc.invalidateQueries({ queryKey: orderExportControlKey(orderId) }),
  };
}
