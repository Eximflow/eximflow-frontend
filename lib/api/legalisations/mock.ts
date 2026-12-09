/**
 * Legalisation jobs in mock mode, with the backend's rules (backend #325): documents must belong to the shipment
 * (`legalisation_document_foreign`); the server pre-fills the steps for the destination when none are sent; steps
 * go in order, only the first not-done one can move (`step_transition_invalid`), rejecting needs a reason
 * (`reason_required`), the list can change only while every step is pending (`steps_locked`); the job status and
 * fee total follow the steps; every write is checked against the job's version (If-Match).
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { DAY, fromNow } from "@/lib/api/core/mock";
import { shipmentsApi } from "@/lib/api/shipments";
import { act, checkIfMatch, invalidField, mockUuid, notFound, onMockReset, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { LegalisationsApi } from "./api";
import { actionableStepId, canEditSteps, defaultStepKinds, feesTotalOf, jobStatusOf, todayIso } from "./logic";
import type { LegalisationDocument, LegalisationJob, LegalisationStepIn, LegalisationStepRow, LegalisationStepUpdate, StepStatus } from "./types";

let jobs: LegalisationJob[] = [];
let seq = 0;
const created = new Map<string, LegalisationJob>();

export function resetLegalisationsMock(): void {
  jobs = [];
  seq = 0;
  created.clear();
}
onMockReset(resetLegalisationsMock);

const nextId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

function stepRow(position: number, step: LegalisationStepIn): LegalisationStepRow {
  return { id: mockUuid(), position, kind: step.kind, authority_name: step.authority_name ?? null, status: "pending", submitted_on: null, done_on: null, reference: null, reason: null, fee: null };
}

function settle(job: LegalisationJob): LegalisationJob {
  job.steps.forEach((s, i) => (s.position = i + 1));
  job.status = jobStatusOf(job.steps);
  job.fees_total = feesTotalOf(job.steps);
  job.updated_at = new Date().toISOString();
  job.version += 1;
  return job;
}

function find(shipmentId: string, jobId: string): LegalisationJob {
  const job = jobs.find((j) => j.id === jobId && j.shipment_id === shipmentId && !j.archived_at);
  if (!job) throw notFound("Legalisation job");
  return job;
}

async function documentsOf(shipmentId: string, ids: readonly string[]): Promise<LegalisationDocument[]> {
  const own = (await shipmentsApi.documents(shipmentId)).items;
  return ids.map((id) => {
    const d = own.find((x) => x.id === id);
    if (!d) throw problem(422, "One of these documents isn't on this shipment.", { code: "legalisation_document_foreign" });
    return { document_id: d.id, document_type_code: d.document_type_code, doc_number: d.doc_number };
  });
}

const ALLOWED: Record<StepStatus, StepStatus[]> = { pending: ["submitted", "done", "rejected"], submitted: ["done", "rejected"], rejected: ["submitted", "done"], done: [] };

export const legalisationsMock: LegalisationsApi = {
  async list(shipmentId) {
    requirePermission("trade:read");
    return respond(jobs.filter((j) => j.shipment_id === shipmentId && !j.archived_at).sort((a, b) => b.created_at.localeCompare(a.created_at)));
  },
  async create(shipmentId, body, opts = {}) {
    requirePermission("trade:write");
    const key = opts.idempotencyKey;
    if (key && created.has(key)) return respond(created.get(key)!);
    await respond(undefined);
    if (!body.document_ids?.length) throw invalidField("document_ids", "Choose at least one document.");
    const documents = await documentsOf(shipmentId, body.document_ids);
    const shipment = await shipmentsApi.get(shipmentId);
    const country = body.destination_country ?? shipment.destination_country ?? "";
    const now = new Date().toISOString();
    const job: LegalisationJob = {
      id: nextId(),
      shipment_id: shipmentId,
      destination_country: country,
      documents,
      needed_by: body.needed_by ?? null,
      note: body.note ?? null,
      steps: (body.steps?.length ? body.steps : defaultStepKinds(country)).map((s, i) => stepRow(i + 1, s)),
      status: "pending",
      fees_total: null,
      archived_at: null,
      created_at: now,
      updated_at: now,
      version: 1,
    };
    jobs.push(job);
    if (key) created.set(key, job);
    return structuredClone(job);
  },
  update: (shipmentId, jobId, body, ifMatch) =>
    act(() => {
      requirePermission("trade:write");
      const job = find(shipmentId, jobId);
      checkIfMatch(job.version, ifMatch);
      if (body.steps && !canEditSteps(job)) throw problem(409, "Steps can't change once one has started.", { code: "steps_locked" });
      if (body.steps) job.steps = body.steps.map((s, i) => stepRow(i + 1, s));
      if (body.needed_by !== undefined) job.needed_by = body.needed_by;
      if (body.note !== undefined) job.note = body.note;
      return settle(job);
    }),
  updateStep: (shipmentId, jobId, stepId, body: LegalisationStepUpdate, ifMatch) =>
    act(() => {
      requirePermission("trade:write");
      const job = find(shipmentId, jobId);
      checkIfMatch(job.version, ifMatch);
      const step = job.steps.find((s) => s.id === stepId);
      if (!step) throw notFound("Step");
      if (actionableStepId(job) !== step.id) throw problem(409, "Steps go in order: finish the one before first.", { code: "step_transition_invalid" });
      const to = body.status ?? step.status;
      if (!ALLOWED[step.status].includes(to)) throw problem(409, "That step can't move that way.", { code: "step_transition_invalid" });
      if (to === "rejected" && !body.reason?.trim()) throw problem(422, "Say why it was rejected.", { code: "reason_required" });
      if (to === "done" && !body.done_on) throw invalidField("done_on", "Enter the date it was done.");
      step.status = to;
      if (body.authority_name !== undefined) step.authority_name = body.authority_name;
      if (to === "submitted") step.submitted_on = body.submitted_on ?? todayIso();
      if (to === "done") {
        step.done_on = body.done_on ?? todayIso();
        step.submitted_on ??= body.submitted_on ?? step.done_on;
        step.reference = body.reference ?? null;
        step.fee = body.fee ? { amount: Number(body.fee.amount).toFixed(2), currency: body.fee.currency } : null;
        step.reason = null;
      }
      if (to === "rejected") step.reason = body.reason!.trim();
      return settle(job);
    }),
  archive: (shipmentId, jobId, ifMatch) =>
    act(() => {
      requirePermission("trade:write");
      const job = find(shipmentId, jobId);
      checkIfMatch(job.version, ifMatch);
      job.archived_at = new Date().toISOString();
    }),
};

/** A job already under way, for screenshots and the demo: used by `seedLegalisationDemo`. */
export function seedLegalisationDemo(shipmentId: string, documents: LegalisationDocument[]): LegalisationJob {
  const now = new Date().toISOString();
  const steps = [stepRow(1, { kind: "chamber_of_commerce" }), stepRow(2, { kind: "ministry_of_foreign_affairs" }), stepRow(3, { kind: "embassy" })];
  steps[0] = { ...steps[0], status: "done", submitted_on: fromNow(-6 * DAY).slice(0, 10), done_on: fromNow(-5 * DAY).slice(0, 10), reference: "COC-7781", fee: { amount: "1500.00", currency: "INR" } };
  steps[1] = { ...steps[1], status: "submitted", submitted_on: fromNow(-4 * DAY).slice(0, 10) };
  const job: LegalisationJob = { id: nextId(), shipment_id: shipmentId, destination_country: "AE", documents, needed_by: fromNow(3 * DAY).slice(0, 10), note: null, steps, status: "in_progress", fees_total: null, archived_at: null, created_at: now, updated_at: now, version: 3 };
  job.fees_total = feesTotalOf(job.steps);
  jobs.push(job);
  return structuredClone(job);
}

export function registerLegalisationMockOps(): void {
  const S = (p: { shipment_id: string }) => p.shipment_id;
  defineMockOp("list_legalisations", ({ path }) => legalisationsMock.list(S(path!)));
  defineMockOp("create_legalisation", ({ path, body, idempotencyKey }) => legalisationsMock.create(S(path!), body!, { idempotencyKey: idempotencyKey || undefined }));
  defineMockOp("update_legalisation", ({ path, body, ifMatch }) => legalisationsMock.update(S(path!), path!.job_id, body!, ifMatch ?? ""));
  defineMockOp("update_legalisation_step", ({ path, body, ifMatch }) => legalisationsMock.updateStep(S(path!), path!.job_id, path!.step_id, body!, ifMatch ?? ""));
  defineMockOp("archive_legalisation", async ({ path, ifMatch }) => {
    await legalisationsMock.archive(S(path!), path!.job_id, ifMatch ?? "");
    return undefined as never;
  });
}
registerLegalisationMockOps();
