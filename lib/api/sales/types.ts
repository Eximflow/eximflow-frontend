/**
 * The sales contract, from the generated schema (lib/api/schema.d.ts). Never hand-write these.
 * Short aliases so the domain modules read well.
 */
import type { Schema } from "@/lib/api/core/typed";
import type { OpInit, OpResult } from "@/lib/api/core/ops";

// Enquiries (requirements)
export type Requirement = Schema<"RequirementDetail">;
export type RequirementRow = Schema<"RequirementRead">;
export type RequirementLine = Schema<"RequirementLineRead">;
export type RequirementCreate = Schema<"app__schemas__orders__RequirementCreate">;
export type RequirementUpdate = Schema<"app__schemas__orders__RequirementUpdate">;
export type RequirementLineIn = Schema<"RequirementLineIn">;
export type RequirementTransition = Schema<"RequirementTransition">;
export type RequirementAnalysis = Schema<"RequirementAnalysisRead">;
export type RequirementField = Schema<"RequirementField">;
export type RequirementSource = Schema<"RequirementSource">;
export type FieldAnalysisRead = Schema<"FieldAnalysisRead">;
export type FieldResult = Schema<"FieldResult">;
export type RequirementBoard = Schema<"Board_RequirementRead_">;
export type RequirementPage = Schema<"Page_RequirementRead_">;

// Quotations
export type Quotation = Schema<"QuotationDetail">;
export type QuotationRow = Schema<"QuotationRead">;
export type QuotationLine = Schema<"QuotationLineRead">;
export type QuotationCreate = Schema<"QuotationCreate">;
export type QuotationUpdate = Schema<"QuotationUpdate">;
export type QuotationLineIn = Schema<"QuotationLineIn">;
export type QuotationTransition = Schema<"QuotationTransition">;
export type QuotationReject = Schema<"QuotationReject">;
export type QuotationAccept = Schema<"QuotationAccept">;
export type QuotationReviseRequest = Schema<"QuotationReviseRequest">;
export type QuotationDraftRequest = Schema<"QuotationDraftRequest">;
export type AcceptResult = Schema<"AcceptResult">;
export type QuotationVersions = Schema<"QuotationVersions">;
export type QuotationVersion = Schema<"QuotationVersionRead">;
export type QuotationRevision = Schema<"QuotationRevision">;
export type QuotationResponse = Schema<"QuotationResponseRead">;
export type QuotationResponseCreate = Schema<"QuotationResponseCreate">;
export type ResponseDecision = Schema<"ResponseDecision">;
export type ResponseOutcome = Schema<"ResponseOutcome">;
export type MarginApproval = Schema<"MarginApprovalRead">;
export type MarginApprovalRequest = Schema<"MarginApprovalRequest">;
export type CostSheet = Schema<"CostSheetRead">;
export type CostSheetPut = Schema<"CostSheetPut">;
export type CostingRequest = Schema<"CostingRequest">;
export type CostingResult = Schema<"CostingResultRead">;
export type QuotationBoard = Schema<"Board_QuotationRead_">;
export type QuotationPage = Schema<"Page_QuotationRead_">;
export type PriceLookup = Schema<"PriceLookupRead">;

// Sales orders and proforma invoices
export type SalesOrder = Schema<"SalesOrderDetail">;
export type SalesOrderRow = Schema<"SalesOrderRead">;
export type SalesOrderLine = Schema<"SalesOrderLineRead">;
export type SalesOrderCreate = Schema<"SalesOrderCreate">;
export type SalesOrderUpdate = Schema<"SalesOrderUpdate">;
export type SalesOrderLineIn = Schema<"SalesOrderLineIn">;
export type SalesOrderTransition = Schema<"SalesOrderTransition">;
export type SalesOrderAmend = Schema<"SalesOrderAmend">;
export type SalesOrderAmendChanges = Schema<"SalesOrderAmendChanges">;
export type SalesOrderAmendLine = Schema<"SalesOrderAmendLine">;
export type SalesOrderVersions = Schema<"SalesOrderVersions">;
export type SalesOrderVersion = Schema<"SalesOrderVersionRead">;
export type LineCancelRequest = Schema<"LineCancelRequest">;
export type LineCancellation = Schema<"LineCancellationRead">;
export type Fulfilment = Schema<"Fulfilment">;
export type FulfilmentLine = Schema<"FulfilmentLine">;
export type OrderRequirements = Schema<"OrderRequirements">;
export type ProformaIssue = Schema<"ProformaIssue">;
export type PurchaseOrderSplitRequest = Schema<"PurchaseOrderSplitRequest">;
export type PurchaseOrderSplit = Schema<"PurchaseOrderSplit">;
export type PurchaseOrderDetail = Schema<"PurchaseOrderDetail">;
export type ShipmentFromOrder = Schema<"ShipmentFromOrder">;
export type ShipmentRead = Schema<"ShipmentRead">;
export type SalesOrderBoard = Schema<"Board_SalesOrderRead_">;
export type SalesOrderPage = Schema<"Page_SalesOrderRead_">;
export type PaymentMethod = Schema<"app__core__order_constants__PaymentMethod">;
export type TransportMode = Schema<"app__core__shipment_constants__TransportMode">;

// Pipeline, follow-ups, documents
export type Pipeline = Schema<"Pipeline">;
export type PipelineGroup = Schema<"PipelineGroup">;
export type PipelineStage = Schema<"SalesPipelineStage">;
export type Interaction = Schema<"InteractionRead">;
export type InteractionCreate = Schema<"InteractionCreate">;
export type InteractionKind = Schema<"InteractionKind">;
export type GeneratedDocumentRef = Schema<"GeneratedDocumentRef">;
export type PaymentTermSnapshot = Schema<"PaymentTermSnapshot">;
export type OrderGroupBy = Schema<"OrderGroupBy">;
export type CurrencyTotal = Schema<"CurrencyTotal">;

// List queries, straight from the operations.
export type RequirementQuery = NonNullable<OpInit<"list_requirements">["query"]>;
export type QuotationQuery = NonNullable<OpInit<"list_quotations">["query"]>;
export type SalesOrderQuery = NonNullable<OpInit<"list_sales_orders">["query"]>;
export type PipelineQuery = NonNullable<OpInit<"get_sales_pipeline">["query"]>;

/** Either a page or a board, as the list endpoints answer. */
export type RequirementList = OpResult<"list_requirements">;
export type QuotationList = OpResult<"list_quotations">;
export type SalesOrderList = OpResult<"list_sales_orders">;

/** A list query without `group_by` (a page) — the board variant is separate. */
export type PageQuery<Q> = Omit<Q, "group_by" | "show_empty">;
/** A board query: `group_by` is required. */
export type BoardQuery<Q> = Omit<Q, "group_by" | "cursor"> & { group_by: OrderGroupBy };
