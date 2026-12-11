/**
 * Mock adapter for the checklist check (#228): the three operations over module-level state, so decisions stick
 * and the summary counts move. The seeded checklists have synthetic findings: EXP-0412 v1 (a blocking FOB value, a
 * value to check, an AD code the reading missed) and, for EXP-0418, any later version carries the three round
 * statuses (one fixed, one still open, one changed without being asked). Any other checklist gets a clean comparison.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { fromNow, MIN } from "@/lib/api/core/mock";
import { shipmentFacts } from "./directory";
import { onCustomsReset, customsMock } from "./mock";
import { actorId, conflict, ensureVersion, notFound, nowIso, requireIfMatch, requirePermission, run } from "./mock-support";
import type { ChecklistComparison, ChecklistFinding, FindingDecisionIn } from "./checklist-check";

interface Stored {
  compared_at: string | null;
  findings: ChecklistFinding[];
}

const store = new Map<string, Stored>();
const keyOf = (shipmentId: string, versionNo: number) => `${shipmentId}:${versionNo}`;

/** Forget what was compared and decided in this session (tests). */
export function resetChecklistChecks(): void {
  store.clear();
}
onCustomsReset(resetChecklistChecks);

const finding = (id: string, o: Partial<ChecklistFinding> & Pick<ChecklistFinding, "field_key" | "label" | "result" | "rule">): ChecklistFinding => ({
  id,
  row_ref: null,
  checklist_value: null,
  our_value: null,
  our_source: null,
  document_field_id: null,
  checklist_confirmed: true,
  round_status: null,
  decision: null,
  decision_note: null,
  decided_by: null,
  decided_at: null,
  version: 1,
  ...o,
});

function seedFindings(shipmentId: string, versionNo: number): ChecklistFinding[] {
  const s = shipmentFacts(shipmentId);
  if (!s) return [];
  const id = (n: number) => `0193a000-0000-7000-8000-${String(versionNo * 100 + n).padStart(6, "0")}${shipmentId.slice(-6)}`;
  const base: ChecklistFinding[] = [
    finding(id(1), { field_key: "invoice.currency", label: "Invoice currency", result: "match", rule: "equal", checklist_value: s.currency, our_value: s.currency, our_source: "CI" }),
    finding(id(2), { field_key: "port_of_loading", label: "Port of loading", result: "match", rule: "port_code", checklist_value: s.port_of_loading, our_value: s.port_of_loading, our_source: "Shipment" }),
    finding(id(3), { field_key: "consignee.name", label: "Consignee", result: "match", rule: "name_close", checklist_value: s.counterparty, our_value: s.counterparty, our_source: "CI" }),
  ];
  if (s.ref === "EXP-0412") {
    return [
      finding(id(4), { field_key: "invoice.value", label: "Invoice value", result: "blocking", rule: "amount_exact", checklist_value: "45200.00", our_value: s.value, our_source: "CI", checklist_confirmed: false }),
      finding(id(5), { field_key: "line.description", label: "Item 1: Description", result: "check", rule: "text_close", row_ref: "line:1", checklist_value: "Basmati rice 1121", our_value: s.cargo, our_source: "PL" }),
      finding(id(6), { field_key: "shipper.bank_code", label: "AD code", result: "not_read", rule: "one_of_digits", our_value: "05100051234560", our_source: "registration:AD_CODE" }),
      finding(id(7), { field_key: "item.rodtep_rate", label: "Item 1: RoDTEP rate", result: "no_reference", rule: "none", row_ref: "line:1", checklist_value: "0.5%" }),
      ...base,
    ];
  }
  if (s.ref === "EXP-0418" && versionNo >= 2) {
    return [
      finding(id(4), { field_key: "line.quantity", label: "Item 1: Quantity", result: "blocking", rule: "line_quantity", row_ref: "line:1", checklist_value: "950 KGS", our_value: "1000 KGS", our_source: "MASTER", round_status: "still_open", decision: null }),
      finding(id(5), { field_key: "invoice.value", label: "Invoice value", result: "match", rule: "amount_exact", checklist_value: s.value, our_value: s.value, our_source: "CI", round_status: "fixed" }),
      finding(id(6), { field_key: "port_of_loading", label: "Port of loading", result: "blocking", rule: "port_code", checklist_value: "INMAA1", our_value: s.port_of_loading, our_source: "Shipment", round_status: "changed_unasked" }),
      ...base.filter((f) => f.field_key !== "port_of_loading"),
    ];
  }
  return base;
}

function entry(shipmentId: string, versionNo: number): Stored {
  const k = keyOf(shipmentId, versionNo);
  let e = store.get(k);
  if (!e) {
    e = { compared_at: null, findings: [] };
    store.set(k, e);
  }
  return e;
}

async function checklistOf(shipmentId: string, versionNo: number) {
  if (!shipmentFacts(shipmentId)) notFound("Shipment not found.");
  const job = await customsMock.job(shipmentId);
  const checklist = job.checklists.find((c) => c.version_no === versionNo);
  if (!job.id || !checklist) notFound("Checklist version not found.");
  return { checklist, latest: Math.max(...job.checklists.map((c) => c.version_no)) };
}

const ORDER = ["blocking", "check", "not_read", "no_reference", "match"] as const;

function read(shipmentId: string, versionNo: number, checklist: { id: string; document_id: string; status: ChecklistComparison["status"] }): ChecklistComparison {
  const e = entry(shipmentId, versionNo);
  const findings = [...e.findings].sort((a, b) => ORDER.indexOf(a.result) - ORDER.indexOf(b.result));
  const count = (f: (x: ChecklistFinding) => boolean) => findings.filter(f).length;
  return {
    checklist_id: checklist.id,
    version_no: versionNo,
    document_id: checklist.document_id,
    status: checklist.status,
    compared_at: e.compared_at,
    previous_version_no: versionNo > 1 ? versionNo - 1 : null,
    summary: {
      match: count((f) => f.result === "match"),
      blocking: count((f) => f.result === "blocking"),
      check: count((f) => f.result === "check"),
      not_read: count((f) => f.result === "not_read"),
      no_reference: count((f) => f.result === "no_reference"),
      open_blocking: count((f) => f.result === "blocking" && (f.decision === null || f.decision === "ask_broker")),
      fixed: count((f) => f.round_status === "fixed"),
      still_open: count((f) => f.round_status === "still_open"),
      changed_unasked: count((f) => f.round_status === "changed_unasked"),
    },
    findings,
    suggested_corrections: findings.filter((f) => f.decision === "ask_broker").map((f) => ({ field: f.label, found: f.checklist_value, expected: f.our_value, note: f.decision_note })),
  };
}

async function mockGet(shipmentId: string, versionNo: number): Promise<ChecklistComparison> {
  const { checklist } = await checklistOf(shipmentId, versionNo);
  return run(() => read(shipmentId, versionNo, checklist));
}

async function mockCompare(shipmentId: string, versionNo: number): Promise<ChecklistComparison> {
  requirePermission("trade:write");
  const { checklist, latest } = await checklistOf(shipmentId, versionNo);
  return run(() => {
    if (checklist.status === "approved" || checklist.status === "returned") conflict("This checklist version has already been decided.", "checklist_decided", { status: checklist.status });
    if (latest !== versionNo) conflict("A newer checklist version exists; review that one.", "checklist_not_latest", { latest_version_no: latest });
    const e = entry(shipmentId, versionNo);
    // Compared again: the fresh findings, keeping what the person already decided.
    const decided = new Map(e.findings.map((f) => [f.field_key + "|" + (f.row_ref ?? ""), f]));
    e.findings = seedFindings(shipmentId, versionNo).map((f) => decided.get(f.field_key + "|" + (f.row_ref ?? "")) ?? f);
    e.compared_at = fromNow(-MIN / 6);
    return read(shipmentId, versionNo, checklist);
  });
}

async function mockDecide(shipmentId: string, versionNo: number, findingId: string, body: FindingDecisionIn, ifMatch: string | null | undefined): Promise<ChecklistFinding> {
  requirePermission("trade:write");
  const expected = requireIfMatch(ifMatch);
  const { checklist } = await checklistOf(shipmentId, versionNo);
  return run(() => {
    if (checklist.status === "approved" || checklist.status === "returned") conflict("This checklist version has already been decided.", "checklist_decided", { status: checklist.status });
    const f = entry(shipmentId, versionNo).findings.find((x) => x.id === findingId);
    if (!f) notFound("Finding not found.");
    ensureVersion(expected, f.version);
    if (f.result !== "blocking" && f.result !== "check") conflict("Only a blocking difference or a value worth a check can be decided.", "finding_not_decidable", { result: f.result });
    Object.assign(f, { decision: body.decision, decision_note: body.note?.trim() || null, decided_by: actorId(), decided_at: nowIso(), version: f.version + 1 });
    return f;
  });
}

let registered = false;

/** Answer the three checklist-check operations in mock mode. Idempotent. */
export function registerChecklistCheckMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("get_customs_checklist_comparison", ({ path }) => mockGet(path!.shipment_id, path!.version_no));
  defineMockOp("compare_customs_checklist", ({ path }) => mockCompare(path!.shipment_id, path!.version_no));
  defineMockOp("decide_customs_checklist_finding", ({ path, body, ifMatch }) => mockDecide(path!.shipment_id, path!.version_no, path!.finding_id, body!, ifMatch));
}
