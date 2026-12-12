/**
 * The documents mock adapter: the in-memory state (state.ts) behind the same interface as http, with latency and
 * deep copies (`mockResponse`) so the UI sees what it would see from the API.
 */
import { mockResponse } from "@/lib/api/core/mock";
import type { DocumentsApi } from "../api";
import * as s from "./state";

/** Run a state call after the simulated latency; errors surface the same way (rejected promise). */
async function run<T>(fn: () => T): Promise<T> {
  await mockResponse(null);
  const out = fn();
  return out instanceof Blob ? out : structuredClone(out);
}

export const mockDocumentsApi: DocumentsApi = {
  documentTypes: () => run(s.documentTypes),
  canonicalFields: () => run(s.canonicalFields),

  list: (filters, opts = {}) => run(() => s.listDocuments(filters, opts.cursor, opts.limit)),
  get: (id) => run(() => s.getDocument(id)),
  upload: (input, opts = {}) => run(() => s.uploadDocument({ ...input, file: { size: input.file.size, type: input.file.type, name: input.filename ?? (input.file as File).name } }, opts.idempotencyKey)),
  update: (id, body, opts) => run(() => s.updateDocument(id, body, opts.ifMatch)),
  archive: (id) => run(() => s.archiveDocument(id)),
  review: (id, body) => run(() => s.reviewDocument(id, body)),
  download: (id) => run(() => s.downloadDocument(id)),
  render: (id) => run(() => s.renderDocument(id)),
  pageImageUrl: (id, page) => s.getDocument(id).pages.find((p) => p.page_number === page)?.image_url ?? "",

  fields: (id) => run(() => s.getFields(id)),
  correctField: (id, key, rowIndex, body, opts = {}) => run(() => s.correctField(id, key, rowIndex, body, opts.ifMatch)),
  confirmField: (id, key, rowIndex, opts) => run(() => s.confirmField(id, key, rowIndex, opts.ifMatch)),
  extraction: (id) => run(() => s.getExtraction(id)),
  extract: (id) => run(() => s.extractDocument(id)),
  thresholds: () => run(s.listThresholds),
  setThreshold: (key, body, opts = {}) => run(() => s.setThreshold(key, body, opts.ifMatch)),
  deleteThreshold: (key) => run(() => s.deleteThreshold(key)),
  calibrateThresholds: (body) => run(() => s.calibrateThresholds(body)),

  generate: (body, opts = {}) => run(() => s.generate(body, opts.idempotencyKey)),
  preview: (body) => run(() => s.preview(body)),
  generatedList: (filters, opts = {}) => run(() => s.listGenerated(filters, opts.cursor, opts.limit)),
  generated: (id) => run(() => s.getGenerated(id)),
  generatedHtml: (id) => run(() => s.generatedHtml(id)),
  // #229 out-of-date start
  reissue: (id, body, opts) => run(() => s.reissueGenerated(id, body, opts.ifMatch, opts.idempotencyKey)),
  // #229 out-of-date end
  exportGenerated: (id, format) => run(() => s.exportGenerated(id, format)),
  data: (id) => run(() => s.getData(id)),
  updateData: (id, body, opts) => run(() => s.updateData(id, body, opts.ifMatch)),
  finalize: (id) => run(() => s.finalize(id)),
  revise: (id, reason, opts = {}) => run(() => s.revise(id, reason, opts.idempotencyKey)),
  versions: (id) => run(() => s.versions(id)),
  diff: (id, against) => run(() => s.diffVersions(id, against)),

  runShipmentCheck: (shipmentId) => run(() => s.runShipmentCheck(shipmentId)),
  createCheckRun: (body) => run(() => s.createCheckRun(body)),
  checkRun: (id) => run(() => s.getCheckRun(id)),
  discrepancies: (filters, opts = {}) => run(() => s.listDiscrepancies(filters, opts.cursor, opts.limit)),
  discrepancy: (id) => run(() => s.getDiscrepancy(id)),
  acceptDiscrepancy: (id, note) => run(() => s.decideDiscrepancy(id, "accepted", note)),
  dismissDiscrepancy: (id, note) => run(() => s.decideDiscrepancy(id, "dismissed", note)),
  requestCorrection: (id, body, opts = {}) => run(() => s.requestCorrection(id, body, opts.idempotencyKey)),
  aiCheckShipment: (shipmentId) => run(() => s.aiCheckShipment(shipmentId)),
  consistency: (shipmentId) => run(() => s.consistency(shipmentId)),

  requirements: (shipmentId) => run(() => s.requirements(shipmentId)),
  addRequirement: (shipmentId, body, opts = {}) => run(() => s.addRequirement(shipmentId, body, opts.idempotencyKey)),
  updateRequirement: (shipmentId, code, body) => run(() => s.updateRequirement(shipmentId, code, body)),
  waiveRequirement: (shipmentId, code, reason) => run(() => s.waiveRequirement(shipmentId, code, reason)),
  unwaiveRequirement: (shipmentId, code) => run(() => s.unwaiveRequirement(shipmentId, code)),
  refreshRequirements: (shipmentId) => run(() => s.refreshRequirements(shipmentId)),

  templates: (type, opts = {}) => run(() => s.listTemplates(type, opts.cursor, opts.limit)),
  template: (id) => run(() => s.getTemplate(id)),
  builtinTemplates: () => run(s.builtinTemplates),
  templateLayoutSchema: () => run(s.templateLayoutSchema),
  createTemplate: (body, opts = {}) => run(() => s.createTemplate(body, opts.idempotencyKey)),
  updateTemplate: (id, body, opts) => run(() => s.updateTemplate(id, body, opts.ifMatch)),
  archiveTemplate: (id, opts) => run(() => s.archiveTemplate(id, opts.ifMatch)),
  restoreTemplate: (id) => run(() => s.restoreTemplate(id)),
  previewTemplate: (body) => run(() => s.previewTemplate(body)),
  brand: () => run(s.getBrand),
  uploadLogo: (file, filename) => run(() => s.uploadBrandImage("logo", { size: file.size, type: file.type, name: filename ?? (file as File).name })),
  uploadLetterhead: (file, filename) => run(() => s.uploadBrandImage("letterhead", { size: file.size, type: file.type, name: filename ?? (file as File).name })),

  variants: (type) => run(() => s.listVariants(type)),
  createVariant: (type, body, opts = {}) => run(() => s.createVariant(type, body, opts.idempotencyKey)),
  updateVariant: (type, id, body, opts) => run(() => s.updateVariant(type, id, body, opts.ifMatch)),
  archiveVariant: (type, id, opts) => run(() => s.archiveVariant(type, id, opts.ifMatch)),

  documentSets: (shipmentId, opts = {}) => run(() => s.listSets(shipmentId, opts.cursor, opts.limit)),
  documentSet: (id) => run(() => s.getSet(id)),
  createDocumentSet: (body, opts = {}) => run(() => s.createSet(body, opts.idempotencyKey)),
  updateDocumentSet: (id, body, opts) => run(() => s.updateSet(id, body, opts.ifMatch)),
  mergeDocumentSet: (id, opts = {}) => run(() => s.mergeSet(id, opts.ifMatch)),
  sendDocumentSet: (id, body, opts = {}) => run(() => s.sendSet(id, body, opts.idempotencyKey)),
  // set reissue start
  reissueDocumentSet: (id, opts) => run(() => s.reissueSet(id, opts.ifMatch, opts.idempotencyKey)),
  // set reissue end
  archiveDocumentSet: (id, opts) => run(() => s.archiveSet(id, opts.ifMatch)),

  dispatches: (shipmentId, opts = {}) => run(() => s.listDispatches(shipmentId, opts.cursor, opts.limit)),
  dispatch: (id) => run(() => s.getDispatch(id)),
  createDispatch: (body, opts = {}) => run(() => s.createDispatch(body, opts.idempotencyKey)),
  updateDispatch: (id, body, opts) => run(() => s.updateDispatch(id, body, opts.ifMatch)),
  archiveDispatch: (id, opts) => run(() => s.archiveDispatch(id, opts.ifMatch)),
};
