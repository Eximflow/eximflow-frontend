/**
 * Grandfathered duplicate mock operations (#359, option A). Each entry: the operations, the source files that all
 * define them, and why. Generated once from the scan in `mock-registry.test.ts`; the list may only shrink. Removing
 * the duplicates is tracked in Eximflow/eximflow-frontend#383.
 */
export interface KnownDuplicate {
  ops: string[];
  files: string[];
  reason: string;
}

export const KNOWN_DUPLICATES: KnownDuplicate[] = [
  {
    ops: ["confirm_document_field", "correct_document_field", "diff_document_versions", "finalize_document", "get_document_fields", "list_document_versions", "preview_document", "revise_document"],
    files: ["components/patterns/documents/data.ts", "lib/api/documents/mock/register.ts"],
    reason: "patterns demo data mirrors the documents mock",
  },
  {
    ops: ["get_approval_limits"],
    files: ["lib/api/approval-limits/mock.ts", "lib/api/approvals/mock/register.ts"],
    reason: "limits screen mock and approvals mock both serve it",
  },
  {
    ops: ["undo"],
    files: ["lib/api/approvals/mock/register.ts", "lib/api/messages/index.ts", "lib/api/shipping-instructions/mock.ts"],
    reason: "approvals, shipping instructions and messages each undo their own actions; messages registers first-wins",
  },
  {
    ops: ["audit_log"],
    files: ["lib/api/audit/index.ts", "lib/api/workspace-audit/mock.ts"],
    reason: "workspace audit screen and the generic audit module both serve the log",
  },
  {
    ops: ["list_bank_accounts"],
    files: ["lib/api/bank-accounts/mock.ts", "lib/api/sales-orders/hooks.ts"],
    reason: "sales orders keep a local bank account list for demo mode",
  },
  {
    ops: ["list_members"],
    files: ["lib/api/comments/index.ts", "lib/api/members/mock.ts"],
    reason: "comments mention picker needs members; first wins",
  },
  {
    ops: ["get_country_pack", "list_country_packs", "set_workspace_country_packs"],
    files: ["lib/api/country-packs/mock.ts", "lib/api/me/mock.ts"],
    reason: "country packs are also served by the me mock",
  },
  {
    ops: ["confirm_import", "confirm_mapping", "get_import", "get_import_template", "list_import_rows", "update_import_row", "upload"],
    files: ["lib/api/data-imports/mock.ts", "lib/api/imports/index.ts"],
    reason: "two import wizards share the import operations",
  },
  {
    ops: ["generate_document"],
    files: ["lib/api/documents/mock/register.ts", "lib/api/purchasing/index.ts", "lib/api/shipping-instructions/mock.ts"],
    reason: "documents, purchasing and shipping instructions share document generation",
  },
  {
    ops: ["refresh_shipment_requirements", "shipment_requirements", "unwaive_shipment_requirement", "waive_shipment_requirement"],
    files: ["lib/api/documents/mock/register.ts", "lib/api/shipments/mock/register.ts"],
    reason: "documents mock defers to shipments when it registered first (SHARED set)",
  },
  {
    ops: ["get_brand", "put_letterhead", "put_logo"],
    files: ["lib/api/documents/mock/register.ts", "lib/api/workspace/mock.ts"],
    reason: "documents mock defers to the workspace mock when it registered first (SHARED set)",
  },
  {
    ops: ["list_interactions", "log_interaction"],
    files: ["lib/api/enquiries/mock.ts", "lib/api/messages/index.ts"],
    reason: "messages module mirrors the enquiries interaction log; first wins",
  },
  {
    ops: ["choose_option", "get_exception", "list_exceptions", "plan_exception"],
    files: ["lib/api/exception-planner/mock.ts", "lib/api/shipments/mock/register.ts"],
    reason: "exception planner mock is mirrored in the shipments mock; first wins",
  },
  {
    ops: ["list_registration_types"],
    files: ["lib/api/me/mock.ts", "lib/api/registrations/mock.ts"],
    reason: "me mock mirrors registration types",
  },
  {
    ops: ["confirm_memory", "reject_memory"],
    files: ["lib/api/memory/mock/register.ts", "lib/api/parties/mock/register.ts"],
    reason: "party memory and the memory inbox share the operation",
  },
  {
    ops: ["list_communication_log"],
    files: ["lib/api/messages/index.ts", "lib/api/parties/mock/register.ts"],
    reason: "messages module and party mock both serve the communication log; first wins",
  },
  {
    ops: ["send_message"],
    files: ["lib/api/messages/index.ts", "lib/api/purchasing/index.ts", "lib/api/sales-orders/hooks.ts"],
    reason: "messages, purchasing and sales orders each send a message; first wins",
  },
  {
    ops: ["add_checklist_item", "archive_task", "create_task", "list_tasks", "restore_task", "update_checklist_item", "update_task"],
    files: ["lib/api/operations/index.ts", "lib/api/tasks/index.ts"],
    reason: "operations module mirrors the tasks module; first wins",
  },
  {
    ops: ["lookup_price"],
    files: ["lib/api/price-lists/index.ts", "lib/api/quotations/mock.ts"],
    reason: "quotations need price lookup in demo mode",
  },
];
