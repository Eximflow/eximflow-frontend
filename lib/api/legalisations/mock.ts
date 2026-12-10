/**
 * Legalisation jobs in mock mode, with the backend's rules (backend #325): documents must belong to the shipment
 * (`legalisation_document_foreign`); the server pre-fills the steps for the destination when none are sent; steps
 * go in order, only the first not-done one can move (`step_transition_invalid`), rejecting needs a reason
 * (`reason_required`), the list can change only while every step is pending (`steps_locked`); the job status and
 * fee total follow the steps; every write is checked against the job's version (If-Match).
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { DAY, fromNow } from "@/lib/api/core/mock";
import { money, toPlain, dec } from "@/lib/api/lc/decimal";
import { currencyMinorUnits } from "@/lib/format";
import { shipmentsApi } from "@/lib/api/shipments";
import { act, checkIfMatch, invalidField, mockUuid, notFound, onMockReset, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { LegalisationsApi } from "./api";
import { STEP_TRANSITIONS, canEditSteps, defaultStepKinds, feesTotalOf, jobStatusOf, todayIso } from "./logic";
import type { LegalisationDocument, LegalisationJob, LegalisationStepIn, LegalisationStepRow, LegalisationStepUpdate } from "./types";

/** More decimals than the currency allows (backend `fits_minor_unit`). */
const fitsMinor = (amount: string, currency: string) => (toPlain(dec(amount)).split(".")[1]?.length ?? 0) <= currencyMinorUnits(currency);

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

export const legalisationsMock: LegalisationsApi = {
  async list(shipmentId) {
    requirePermission("trade:read");
    return respond(jobs.filter((j) => j.shipment_id === shipmentId && !j.archived_at).sort((a, b) => b.created_at.localeCompare(a.created_at)));
  },
  async create(shipmentId, body, opts = {}) {
    requirePermission("documents:write");
    const key = opts.idempotencyKey;
    if (key && created.has(key)) return respond(created.get(key)!);
    await respond(undefined);
    if (!body.document_ids?.length) throw invalidField("document_ids", "Choose at least one document.");
    const documents = await documentsOf(shipmentId, body.document_ids);
    const shipment = await shipmentsApi.get(shipmentId);
    const country = body.destination_country ?? shipment.destination_country ?? "";
    const chain = body.steps ?? defaultStepKinds(country);
    if (chain.length === 0) throw problem(422, "None of these documents has a legalisation rule on the buyer, so add the steps yourself.", { code: "legalisation_steps_required" });
    const now = new Date().toISOString();
    const job: LegalisationJob = {
      id: nextId(),
      shipment_id: shipmentId,
      destination_country: country,
      documents,
      needed_by: body.needed_by ?? null,
      note: body.note ?? null,
      steps: chain.map((s, i) => stepRow(i + 1, s)),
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
      requirePermission("documents:write");
      const job = find(shipmentId, jobId);
      checkIfMatch(job.version, ifMatch);
      if (body.steps && !canEditSteps(job)) throw problem(422, "The steps can't be replaced once one of them has moved. Edit the step instead.", { code: "steps_locked" });
      if (body.steps) job.steps = body.steps.map((s, i) => stepRow(i + 1, s));
      if (body.needed_by !== undefined) job.needed_by = body.needed_by;
      if (body.note !== undefined) job.note = body.note;
      return settle(job);
    }),
  updateStep: (shipmentId, jobId, stepId, body: LegalisationStepUpdate, ifMatch) =>
    act(() => {
      requirePermission("documents:write");
      const job = find(shipmentId, jobId);
      checkIfMatch(job.version, ifMatch);
      const step = job.steps.find((s) => s.id === stepId);
      if (!step) throw notFound("Step");
      const idx = job.steps.findIndex((s) => s.id === step.id);
      const to = body.status ?? step.status;
      if (to !== step.status && !STEP_TRANSITIONS[step.status].includes(to)) throw problem(422, `That step can't move to ${to} while it is ${step.status}.`, { code: "step_transition_invalid" });
      if (to === "submitted" && job.steps.slice(0, idx).some((s) => s.status !== "done")) throw problem(422, "Finish the previous step before submitting this one.", { code: "step_out_of_order" });
      if (step.status === "done" && to !== "done" && job.steps.slice(idx + 1).some((s) => s.status !== "pending")) throw problem(422, "Reopen the later steps first: one of them has already started.", { code: "step_reopen_blocked" });
      if (to === "rejected" && !body.reason?.trim()) throw problem(422, "Say why the authority rejected this step.", { code: "reason_required" });
      const fromStatus = step.status;
      const submittedOn = to === "pending" ? null : (body.submitted_on ?? (to === "submitted" && fromStatus !== "submitted" ? todayIso() : step.submitted_on));
      const doneOn = to === "done" ? (body.done_on ?? step.done_on) : null;
      if ((to === "done" && (!submittedOn || !doneOn)) || (submittedOn && doneOn && doneOn < submittedOn)) throw problem(422, "The dates don't fit the step's status, or it finished before it was submitted.", { code: "step_dates_invalid" });
      if (body.fee && !/^\d+(\.\d+)?$/.test(String(body.fee.amount))) throw problem(422, "That fee has more decimals than the currency allows.", { code: "legalisation_fee" });
      if (body.fee && !fitsMinor(String(body.fee.amount), body.fee.currency)) throw problem(422, "That fee has more decimals than the currency allows.", { code: "legalisation_fee" });
      step.status = to;
      step.submitted_on = submittedOn;
      step.done_on = doneOn;
      if (body.authority_name !== undefined) step.authority_name = body.authority_name;
      if (to === "done") {
        step.reference = body.reference ?? step.reference;
        if (body.fee !== undefined) step.fee = body.fee ? { amount: money(body.fee.amount, body.fee.currency), currency: body.fee.currency } : null;
        step.reason = null;
      }
      if (to === "rejected") step.reason = body.reason!.trim();
      if (to === "pending" || to === "submitted") {
        step.reason = to === "submitted" ? null : step.reason;
        if (to === "pending") step.reason = null;
        step.reference = null;
        step.fee = null;
      }
      return settle(job);
    }),
  archive: (shipmentId, jobId, ifMatch) =>
    act(() => {
      requirePermission("documents:write");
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
