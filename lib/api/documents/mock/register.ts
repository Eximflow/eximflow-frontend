/**
 * Registers the documents mock behind the generic typed operations (`callOp`, `useOp`, `useInfiniteOp`), so code
 * outside this module — sales' quotation and PI previews, purchasing's PO, shipments' documents tab, the Files
 * panel's upload — gets the same demo data in mock mode.
 *
 * The HTML operations (`preview_document`, `preview_template`, `generated_document_html`) answer a string; their
 * generated result type is `undefined` (text/html isn't JSON), hence the casts.
 */
import { registerDraftFixture } from "@/lib/api/ai-drafts";
import { defineMockOp, hasMockOp, type MockOpHandler, type OperationId } from "@/lib/api/core/ops";
import type { ComposeDocType, DocumentSource, SubjectType, UploadDocumentInput } from "../types";
import { mockDocumentsApi as m } from "./adapter";

let registered = false;

const ok = <T>(p: Promise<T>) => p as never;
const done = async (p: Promise<unknown>) => {
  await p;
  return undefined as never;
};

function str(form: FormData | undefined, key: string): string | null {
  const v = form?.get(key);
  return typeof v === "string" && v !== "" ? v : null;
}

/**
 * Operations another module may also serve (shipment requirements and check runs sit under /shipments; brand images
 * under /workspace): if that module registered first, its handler stays (one source of truth per operation).
 */
const SHARED = new Set<OperationId>(["shipment_requirements", "add_shipment_requirement", "update_shipment_requirement", "waive_shipment_requirement", "unwaive_shipment_requirement", "refresh_shipment_requirements", "create_shipment_check_run", "ai_check_shipment", "get_brand", "put_logo", "put_letterhead"]);

function def<K extends OperationId>(id: K, handler: MockOpHandler<K>): void {
  if (SHARED.has(id) && hasMockOp(id)) return;
  defineMockOp(id, handler);
}

export function registerDocumentsMockOps(): void {
  if (registered) return;
  registered = true;
  def("list_document_types", () => ok(m.documentTypes()));
  def("list_canonical_fields", () => ok(m.canonicalFields()));

  def("list_documents", ({ query = {} }) => {
    const { cursor, limit, ...filters } = query as NonNullable<typeof query>;
    return ok(m.list(filters, { cursor, limit: limit ?? undefined }));
  });
  def("get_document", ({ path }) => ok(m.get(path!.document_id)));
  def("upload_document", ({ form, idempotencyKey }) => {
    const file = form?.get("file");
    const blob = file instanceof Blob ? file : new Blob([], { type: "application/octet-stream" });
    const input: UploadDocumentInput = {
      file: blob,
      filename: file instanceof File ? file.name : undefined,
      document_type_code: str(form, "document_type_code"),
      doc_number: str(form, "doc_number"),
      issued_on: str(form, "issued_on"),
      shipment_id: str(form, "shipment_id"),
      sales_order_id: str(form, "sales_order_id"),
      purchase_order_id: str(form, "purchase_order_id"),
      replaces_document_id: str(form, "replaces_document_id"),
      received_via_message_id: str(form, "received_via_message_id"),
      subject_type: str(form, "subject_type") as SubjectType | null,
      subject_id: str(form, "subject_id"),
    };
    const source = str(form, "source");
    if (source) input.source = source as DocumentSource;
    return ok(m.upload(input, { idempotencyKey: idempotencyKey || undefined }));
  });
  def("update_document", ({ path, body, ifMatch }) => ok(m.update(path!.document_id, body!, { ifMatch })));
  def("archive_document", ({ path }) => done(m.archive(path!.document_id)));
  def("review_document", ({ path, body }) => ok(m.review(path!.document_id, body!)));
  def("download_document", ({ path }) => ok(m.download(path!.document_id)));
  def("render_document", ({ path }) => ok(m.render(path!.document_id)));

  def("get_document_fields", ({ path }) => ok(m.fields(path!.document_id)));
  def("correct_document_field", ({ path, query, body, ifMatch }) => ok(m.correctField(path!.document_id, path!.field_key, query?.row_index ?? null, body!, { ifMatch })));
  def("confirm_document_field", ({ path, query, ifMatch }) => ok(m.confirmField(path!.document_id, path!.field_key, query?.row_index ?? null, { ifMatch })));
  def("get_extraction", ({ path }) => ok(m.extraction(path!.document_id)));
  def("extract_document", ({ path }) => ok(m.extract(path!.document_id)));
  def("list_thresholds", () => ok(m.thresholds()));
  def("set_threshold", ({ path, body, ifMatch }) => ok(m.setThreshold(path!.field_key, body!, { ifMatch })));
  def("delete_threshold", ({ path }) => done(m.deleteThreshold(path!.field_key)));
  def("calibrate_thresholds", ({ body }) => ok(m.calibrateThresholds(body!)));

  def("generate_document", ({ body, idempotencyKey }) => ok(m.generate(body!, { idempotencyKey: idempotencyKey || undefined })));
  def("preview_document", ({ body }) => ok(m.preview(body!)));
  def("list_generated_documents", ({ query = {} }) => {
    const { cursor, limit, ...filters } = query as NonNullable<typeof query>;
    return ok(m.generatedList(filters, { cursor, limit: limit ?? undefined }));
  });
  def("get_generated_document", ({ path }) => ok(m.generated(path!.generated_document_id)));
  def("generated_document_html", ({ path }) => ok(m.generatedHtml(path!.generated_document_id)));
  def("export_generated_document", ({ path, query }) => ok(m.exportGenerated(path!.generated_document_id, query!.format)));
  // #229 out-of-date start
  def("reissue_generated_document", ({ path, body, ifMatch, idempotencyKey }) => ok(m.reissue(path!.generated_document_id, body ?? {}, { ifMatch, idempotencyKey: idempotencyKey || undefined })));
  // #229 out-of-date end
  def("get_document_data", ({ path }) => ok(m.data(path!.document_id)));
  def("update_document_data", ({ path, body, ifMatch }) => ok(m.updateData(path!.document_id, body!, { ifMatch })));
  def("finalize_document", ({ path }) => ok(m.finalize(path!.document_id)));
  def("revise_document", ({ path, body, idempotencyKey }) => ok(m.revise(path!.document_id, body!.reason, { idempotencyKey: idempotencyKey || undefined })));
  def("list_document_versions", ({ path }) => ok(m.versions(path!.document_id)));
  def("diff_document_versions", ({ path, query }) => ok(m.diff(path!.document_id, query?.against ?? null)));

  def("create_shipment_check_run", ({ path }) => ok(m.runShipmentCheck(path!.shipment_id)));
  def("create_check_run", ({ body }) => ok(m.createCheckRun(body!)));
  def("get_check_run", ({ path }) => ok(m.checkRun(path!.check_run_id)));
  def("list_discrepancies", ({ query = {} }) => {
    const q = query as NonNullable<typeof query>;
    return ok(m.discrepancies({ shipment_id: q.shipment_id, status: q.status, severity: q.severity }, { cursor: q.cursor, limit: q.limit ?? undefined }));
  });
  def("get_discrepancy", ({ path }) => ok(m.discrepancy(path!.discrepancy_id)));
  def("accept_discrepancy", ({ path, body }) => ok(m.acceptDiscrepancy(path!.discrepancy_id, body?.note ?? null)));
  def("dismiss_discrepancy", ({ path, body }) => ok(m.dismissDiscrepancy(path!.discrepancy_id, body?.note ?? null)));
  def("request_correction", ({ path, body, idempotencyKey }) => ok(m.requestCorrection(path!.discrepancy_id, body!, { idempotencyKey: idempotencyKey || undefined })));
  def("ai_check_shipment", ({ path }) => ok(m.aiCheckShipment(path!.shipment_id)));

  def("shipment_requirements", ({ path }) => ok(m.requirements(path!.shipment_id)));
  def("add_shipment_requirement", ({ path, body, idempotencyKey }) => ok(m.addRequirement(path!.shipment_id, body!, { idempotencyKey: idempotencyKey || undefined })));
  def("update_shipment_requirement", ({ path, body }) => ok(m.updateRequirement(path!.shipment_id, path!.document_type_code, body!)));
  def("waive_shipment_requirement", ({ path, body }) => ok(m.waiveRequirement(path!.shipment_id, path!.document_type_code, body!.reason)));
  def("unwaive_shipment_requirement", ({ path }) => ok(m.unwaiveRequirement(path!.shipment_id, path!.document_type_code)));
  def("refresh_shipment_requirements", ({ path }) => ok(m.refreshRequirements(path!.shipment_id)));

  def("list_templates", ({ query = {} }) => {
    const q = query as NonNullable<typeof query>;
    return ok(m.templates((q.type ?? null) as ComposeDocType | null, { cursor: q.cursor, limit: q.limit ?? undefined }));
  });
  def("get_template", ({ path }) => ok(m.template(path!.document_template_id)));
  def("list_builtin_templates", () => ok(m.builtinTemplates()));
  def("get_template_layout_schema", () => ok(m.templateLayoutSchema()));
  def("create_template", ({ body, idempotencyKey }) => ok(m.createTemplate(body!, { idempotencyKey: idempotencyKey || undefined })));
  def("update_template", ({ path, body, ifMatch }) => ok(m.updateTemplate(path!.document_template_id, body!, { ifMatch })));
  def("delete_template", ({ path, ifMatch }) => done(m.archiveTemplate(path!.document_template_id, { ifMatch })));
  def("restore_template", ({ path }) => ok(m.restoreTemplate(path!.document_template_id)));
  def("preview_template", ({ body }) => ok(m.previewTemplate(body!)));
  def("get_brand", () => ok(m.brand()));
  def("put_logo", ({ form }) => {
    const f = form?.get("file");
    return ok(m.uploadLogo(f instanceof Blob ? f : new Blob(), f instanceof File ? f.name : undefined));
  });
  def("put_letterhead", ({ form }) => {
    const f = form?.get("file");
    return ok(m.uploadLetterhead(f instanceof Blob ? f : new Blob(), f instanceof File ? f.name : undefined));
  });

  // DOC-04 "Draft with AI": the goods description in the letter of credit's own words (45A), quoted from the LC.
  registerDraftFixture("document_data", (req) => {
    const cur = (req.current ?? {}) as { goods_description?: string; lc_goods_description?: string };
    const lc = cur.lc_goods_description?.trim();
    if (!lc || lc === cur.goods_description?.trim()) return { fields: [], missing: [{ path: "goods_description", label: "Goods description" }] };
    return {
      fields: [
        {
          path: "goods_description",
          label: "Goods description (as printed)",
          value: lc,
          confidence: 0.97,
          evidence: [{ quote: lc, source_label: "Letter of credit, field 45A" }],
          reasoning: "Banks compare the invoice's goods description with field 45A word for word; this is the LC's wording.",
        },
      ],
      missing: [],
    };
  });
}
