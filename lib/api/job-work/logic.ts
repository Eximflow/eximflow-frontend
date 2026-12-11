/**
 * Job work rules (backend `job_work_service.py`, `order_constants.py`): the status machine, the material
 * balance with the loss against the allowed loss, and the checks the forms run before the server does. Exact
 * decimals only (never floats). The mock adapter uses the same functions, so mock and API agree.
 */
import { add, cmp, div, mul, quantize, sub, sum, toFixed, toPlain, tryDec } from "@/lib/api/products/decimal";
import type { Tone } from "@/lib/api/core/types";
import type { JobWorkBalance, JobWorkIssue, JobWorkLineKind, JobWorkMaterialBalance, JobWorkStatus } from "./types";

export const JOB_WORK_STATUSES: readonly JobWorkStatus[] = ["draft", "issued", "in_process", "partly_received", "completed", "cancelled"];
export const JOB_WORK_LINE_KINDS: readonly JobWorkLineKind[] = ["output", "scrap", "returned_material"];

export const JOB_WORK_TONE: Record<JobWorkStatus, Tone> = { draft: "neutral", issued: "info", in_process: "info", partly_received: "warn", completed: "ok", cancelled: "neutral" };

/** `JOB_WORK_TRANSITIONS`: where an order may be moved by hand. Receipts move it to partly received and completed. */
export const JOB_WORK_TRANSITIONS: Readonly<Record<JobWorkStatus, readonly JobWorkStatus[]>> = {
  draft: ["issued", "cancelled"],
  issued: ["in_process", "cancelled"],
  in_process: ["cancelled"],
  partly_received: ["completed"],
  completed: [],
  cancelled: [],
};

/** Statuses that take more material / take receipts. */
export const JOB_WORK_ISSUABLE: readonly JobWorkStatus[] = ["draft", "issued", "in_process", "partly_received"];
export const JOB_WORK_RECEIVABLE: readonly JobWorkStatus[] = ["issued", "in_process", "partly_received"];

/** Only a draft order's header can be edited. */
export const canEditJobWork = (status: JobWorkStatus): boolean => status === "draft";
export const canIssueMaterial = (status: JobWorkStatus): boolean => JOB_WORK_ISSUABLE.includes(status);
export const canReceive = (status: JobWorkStatus): boolean => JOB_WORK_RECEIVABLE.includes(status);

/* ----------------------------------------------------------------------------------- balance */

export interface IssueFact {
  id: string;
  product_id: string;
  unit: string;
  quantity: string;
}

/** What a receipt line settled of one issue, in the issue's unit. */
export interface Settlement {
  issue_id: string;
  kind: JobWorkLineKind;
  quantity: string;
  loss: string;
}

export interface IssueTotals {
  consumed: string;
  scrap: string;
  returned: string;
  loss: string;
  settled: string;
}

export function issueTotals(settlements: readonly Settlement[]): Map<string, IssueTotals> {
  const out = new Map<string, { consumed: string; scrap: string; returned: string; loss: string }>();
  for (const s of settlements) {
    const t = out.get(s.issue_id) ?? { consumed: "0", scrap: "0", returned: "0", loss: "0" };
    if (s.kind === "output") t.consumed = toPlain(add(t.consumed, s.quantity));
    else if (s.kind === "scrap") t.scrap = toPlain(add(t.scrap, s.quantity));
    else t.returned = toPlain(add(t.returned, s.quantity));
    t.loss = toPlain(add(t.loss, s.loss));
    out.set(s.issue_id, t);
  }
  return new Map([...out].map(([id, t]) => [id, { ...t, settled: toPlain(sum([t.consumed, t.scrap, t.returned, t.loss])) }]));
}

/** Loss as a percentage of what was sent, four places (the API's precision). */
export function lossPct(loss: string, sent: string): string {
  if (cmp(sent, 0) <= 0) return "0.0000";
  return toFixed(quantize(div(mul(loss, 100), sent, 12), 4), 4);
}

/** "3.8" for 3.8000, "3.33" for 3.3333: two places at most, no trailing zeros. */
export function pctText(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "0";
  return toPlain(quantize(value, 2));
}

/** The material balance per material (a product counted in one unit), as the API computes it. */
export function balanceOf(
  issues: readonly IssueFact[],
  settlements: readonly Settlement[],
  opts: { allowedLossPct: string; receivedOutput: string; expectedOutput: string; outputUnit: string; names?: ReadonlyMap<string, string> },
): JobWorkBalance {
  const totals = issueTotals(settlements);
  const groups = new Map<string, IssueFact[]>();
  for (const i of issues) {
    const key = `${i.product_id}|${i.unit}`;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  const materials: JobWorkMaterialBalance[] = [...groups.values()].map((group) => {
    const sent = toPlain(sum(group.map((i) => i.quantity)));
    const t = { consumed: "0", scrap: "0", returned: "0", loss: "0", settled: "0" };
    for (const i of group) {
      const it = totals.get(i.id);
      if (!it) continue;
      t.consumed = toPlain(add(t.consumed, it.consumed));
      t.scrap = toPlain(add(t.scrap, it.scrap));
      t.returned = toPlain(add(t.returned, it.returned));
      t.loss = toPlain(add(t.loss, it.loss));
      t.settled = toPlain(add(t.settled, it.settled));
    }
    const pct = lossPct(t.loss, sent);
    const first = group[0]!;
    return {
      product_id: first.product_id,
      product_name: opts.names?.get(first.product_id) ?? null,
      unit: first.unit,
      sent,
      consumed: t.consumed,
      scrap: t.scrap,
      returned: t.returned,
      loss: t.loss,
      open: toPlain(sub(sent, t.settled)),
      loss_pct: pct,
      result: cmp(pct, opts.allowedLossPct) > 0 ? "warn" : "ok",
    };
  });
  const units = new Set(materials.map((m) => m.unit));
  const one = units.size === 1;
  const total = (pick: (m: JobWorkMaterialBalance) => string): string | null => (one ? toPlain(sum(materials.map(pick))) : null);
  const sentAll = total((m) => m.sent);
  const lossAll = total((m) => m.loss);
  const pctAll = sentAll !== null && lossAll !== null ? lossPct(lossAll, sentAll) : null;
  const warned = materials.some((m) => m.result === "warn");
  return {
    allowed_loss_pct: opts.allowedLossPct,
    expected_output: opts.expectedOutput,
    received_output: opts.receivedOutput,
    output_unit: opts.outputUnit,
    materials,
    unit: one ? [...units][0]! : null,
    sent: sentAll,
    consumed: total((m) => m.consumed),
    scrap: total((m) => m.scrap),
    returned: total((m) => m.returned),
    loss: lossAll,
    open: total((m) => m.open),
    loss_pct: pctAll,
    result: warned ? "warn" : "ok",
    message: null,
  };
}

/** Where receipts leave an order (`after_receipt`). */
export function statusAfterReceipt(status: JobWorkStatus, received: string, expected: string, materialOpen: boolean): JobWorkStatus {
  if (cmp(received, expected) >= 0 && !materialOpen) return "completed";
  if (cmp(received, 0) > 0) return "partly_received";
  return status;
}

/** The overall figures a balance card shows: the totals when every material shares one unit, else the worst material. */
export function headlineBalance(b: JobWorkBalance): { sent: string | null; unit: string | null; loss: string | null; lossPct: string | null; warn: boolean } {
  const warn = b.result === "warn";
  if (b.unit) return { sent: b.sent ?? null, unit: b.unit, loss: b.loss ?? null, lossPct: b.loss_pct ?? null, warn };
  return { sent: null, unit: null, loss: null, lossPct: null, warn };
}

/* ------------------------------------------------------------------------------------ checks */

export interface Problem {
  code: string;
  field?: string;
  params?: Record<string, string>;
}

const nonNegative = (v: string | null | undefined): boolean => {
  const d = tryDec(v ?? "");
  return !!d && cmp(d, 0) >= 0;
};
const positive = (v: string | null | undefined): boolean => {
  const d = tryDec(v ?? "");
  return !!d && cmp(d, 0) > 0;
};

export const isPositiveQty = positive;

/** What the create / edit form checks before it sends. */
export function checkOrderForm(f: { job_worker_id: string; process: string; output_product_id: string; output_quantity: string; output_unit: string; allowed_loss_pct: string; charge_amount: string; charge_basis: string; currency: string }): Problem[] {
  const out: Problem[] = [];
  if (!f.job_worker_id) out.push({ code: "job_worker_required", field: "job_worker_id" });
  if (!f.process.trim()) out.push({ code: "process_required", field: "process" });
  if (!f.output_product_id) out.push({ code: "output_product_required", field: "output_product_id" });
  if (!positive(f.output_quantity)) out.push({ code: "quantity_positive", field: "output_quantity" });
  if (!f.output_unit) out.push({ code: "unit_required", field: "output_unit" });
  if (f.allowed_loss_pct !== "") {
    const d = tryDec(f.allowed_loss_pct);
    if (!d || cmp(d, 0) < 0 || cmp(d, 100) > 0) out.push({ code: "loss_pct_range", field: "allowed_loss_pct" });
  }
  const hasAmount = f.charge_amount !== "";
  if (hasAmount !== !!f.charge_basis || (hasAmount && !f.currency)) out.push({ code: "charge_incomplete", field: "charge_amount" });
  else if (hasAmount && !nonNegative(f.charge_amount)) out.push({ code: "charge_negative", field: "charge_amount" });
  return out;
}

/** The issue drawer: a positive quantity, a date that isn't in the future, and (for a lot) no more than the lot has free. */
export function checkIssueForm(f: { product_id: string; quantity: string; unit: string; issued_on: string }, today: string, lot?: { ref: string; available: string; unit: string } | null): Problem[] {
  const out: Problem[] = [];
  if (!f.product_id) out.push({ code: "product_required", field: "product_id" });
  if (!positive(f.quantity)) out.push({ code: "quantity_positive", field: "quantity" });
  if (!f.unit) out.push({ code: "unit_required", field: "unit" });
  if (!f.issued_on) out.push({ code: "date_required", field: "issued_on" });
  else if (f.issued_on > today) out.push({ code: "future_date", field: "issued_on" });
  if (lot && f.unit === lot.unit && positive(f.quantity) && cmp(f.quantity, lot.available) > 0) {
    out.push({ code: "lot_insufficient", field: "quantity", params: { lot: lot.ref, available: lot.available, unit: lot.unit } });
  }
  return out;
}

export interface ReceiptLineDraft {
  kind: JobWorkLineKind;
  product_id: string;
  quantity: string;
  unit: string;
  issue_id: string;
  used: string;
  loss: string;
}

/**
 * The receive drawer: each line needs a product and quantity, and settles an issue; what all lines settle of one
 * issue (used + lost) can't exceed what is still open on it. Returned material settles exactly its quantity.
 */
export function checkReceiptLines(lines: readonly ReceiptLineDraft[], issues: readonly JobWorkIssue[], receivedOn: string, today: string, where: { location: string } | null = null): Problem[] {
  const out: Problem[] = [];
  if (where && !where.location && receiptNeedsLocation(lines, issues)) out.push({ code: "location_required", field: "location_id" });
  if (!receivedOn) out.push({ code: "date_required", field: "received_on" });
  else if (receivedOn > today) out.push({ code: "future_date", field: "received_on" });
  if (!lines.length) out.push({ code: "lines_required", field: "lines" });
  const left = new Map(issues.map((i) => [i.id, i.open_quantity]));
  lines.forEach((l, n) => {
    const at = (k: string) => `lines.${n}.${k}`;
    if (!l.product_id) out.push({ code: "product_required", field: at("product_id") });
    if (!positive(l.quantity)) out.push({ code: "quantity_positive", field: at("quantity") });
    if (!l.unit) out.push({ code: "unit_required", field: at("unit") });
    if (!l.issue_id) {
      out.push({ code: "issue_required", field: at("issue_id") });
      return;
    }
    const issue = issues.find((i) => i.id === l.issue_id);
    if (!issue) return;
    // The API takes the material used as a positive quantity (loss may be zero), so blank or zero is refused here.
    const used = l.kind === "returned_material" ? l.quantity : l.used;
    const loss = l.loss === "" ? "0" : l.loss;
    if (!positive(used)) {
      out.push({ code: "quantity_positive", field: at("used") });
      return;
    }
    if (!tryDec(loss) || cmp(loss, 0) < 0) {
      out.push({ code: "quantity_positive", field: at("loss") });
      return;
    }
    if (l.kind === "returned_material" && cmp(used, l.quantity) !== 0) out.push({ code: "returned_quantity_mismatch", field: at("used"), params: { quantity: l.quantity, unit: l.unit } });
    const asked = add(used, loss);
    const open = left.get(issue.id) ?? "0";
    if (cmp(asked, open) > 0) out.push({ code: "issue_balance_exceeded", field: at("used"), params: { open, asked: toPlain(asked), unit: issue.unit } });
    else left.set(issue.id, toPlain(sub(open, asked)));
  });
  return out;
}

/**
 * Whether a receipt needs a location: it makes a lot (output always; returned material and scrap are taken as
 * stocked) and no material it settles left from a lot, whose warehouse the API would otherwise use.
 */
export function receiptNeedsLocation(lines: readonly ReceiptLineDraft[], issues: readonly JobWorkIssue[]): boolean {
  const settled = lines.map((l) => issues.find((i) => i.id === l.issue_id)).filter((i): i is JobWorkIssue => !!i);
  if (settled.some((i) => !!i.lot_id)) return false;
  return lines.some((l) => l.kind === "output");
}

/** Loss text for a balance card: "Loss 190 KGM · 3.8% (allowed 3%)". Numbers only; the screen adds the words. */
export function lossFigures(m: Pick<JobWorkMaterialBalance, "loss" | "loss_pct">, allowed: string): { loss: string; pct: string; allowed: string } {
  return { loss: m.loss, pct: pctText(m.loss_pct), allowed: pctText(allowed) };
}
