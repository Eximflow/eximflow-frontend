/**
 * Shipments (Group H) types. Everything the backend publishes comes from the generated contract
 * (`lib/api/schema.d.ts`); only the P1 endpoints that aren't in openapi.json yet (split, merge, duplicate, inland
 * trips, share links) have hand-written shapes, each marked `MOCK:` with the endpoint it stands for.
 */
import type { OpInit, OpResult } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

/* ---------------- shipment record ---------------- */

export type Shipment = Schema<"ShipmentRead">;
export type ShipmentDetail = Schema<"ShipmentDetail">;
export type ShipmentCreate = Schema<"ShipmentCreate">;
export type ShipmentUpdate = Schema<"ShipmentUpdate">;
export type ShipmentFromOrder = Schema<"ShipmentFromOrder">;
export type ShipmentRow = Schema<"ShipmentRow">;
export type ShipmentList = Schema<"ShipmentList">;
export type ShipmentGroup = Schema<"ShipmentGroup">;
export type ShipmentGroupBy = Schema<"ShipmentGroupBy">;
export type ShipmentSummary = Schema<"ShipmentSummary">;
export type ShipmentListQuery = NonNullable<OpInit<"list_shipments">["query"]>;

export type ShipmentPhase = Schema<"ShipmentPhase">;
export type ShipmentStage = Schema<"ShipmentStage">;
export type ShipmentStatus = Schema<"ShipmentStatus">;
export type TradeDirection = Schema<"TradeDirection">;
export type TransportMode = Schema<"app__core__shipment_constants__TransportMode">;
export type Incoterm = Schema<"app__core__shipment_constants__IncotermCode">;
export type PaymentMethod = Schema<"app__core__shipment_constants__PaymentMethod">;
export type PackingMaterial = Schema<"app__core__shipment_constants__PackingMaterial">;
export type FreightTerms = Schema<"FreightTerms">;
export type InsuranceResponsibility = Schema<"InsuranceResponsibility">;
export type RiskLevel = Schema<"RiskLevel">;
export type RiskReason = Schema<"RiskReasonRead">;
export type MoneyAmount = Schema<"MoneyAmount">;
export type MoneyTotal = Schema<"app__schemas__shipment__MoneyTotal">;
export type DeadlineRead = Schema<"app__schemas__shipment_execution__DeadlineRead">;
export type DeadlineKind = Schema<"DeadlineKind">;
export type ProductCategory = Schema<"ProductCategory">;

/* ---------------- status tracks (ADR 0071) ---------------- */

export type Track = Schema<"Track">;
/** The four parallel tracks (not `shipment`, the record's own status). */
export type ParallelTrack = Exclude<Track, "shipment">;
export type ShipmentTracks = Schema<"ShipmentTracks">;
export type OpsState = Schema<"OpsState">;
export type DocumentsState = Schema<"DocumentsState">;
export type MoneyState = Schema<"MoneyState">;
export type RegulatoryState = Schema<"RegulatoryState">;
export type TransitionRequest = Schema<"TransitionRequest">;
export type TransitionOption = Schema<"TransitionOptionRead">;
export type TrackChange = Schema<"TrackChangeRead">;
export type TrackChangePage = Schema<"TrackChangePage">;
export type TrackChangeSource = Schema<"TrackChangeSource">;
export type ActorType = Schema<"ActorType">;

/* ---------------- views ---------------- */

export type ShipmentGantt = Schema<"ShipmentGantt">;
export type GanttBar = Schema<"GanttBar">;
export type ShipmentCalendar = Schema<"ShipmentCalendar">;
export type CalendarDay = Schema<"CalendarDay">;
export type CalendarItem = Schema<"CalendarItem">;
export type ShipmentMap = Schema<"ShipmentMap">;
export type MapLane = Schema<"MapLane">;
export type MapPort = Schema<"MapPort">;
export type MapShipment = Schema<"MapShipment">;
export type ShipmentTimeline = Schema<"ShipmentTimeline">;
export type TimelineItem = Schema<"TimelineItem">;
export type ViewPreference = Schema<"ViewPreferenceRead">;
export type ViewPreferenceWrite = Schema<"ViewPreferenceWrite">;

/* ---------------- parts of the record ---------------- */

export type Booking = Schema<"BookingRead">;
export type Container = Schema<"ContainerRead">;
export type Cutoff = Schema<"CutoffRead">;
export type CutoffKind = Schema<"CutoffKind">;

export type ShipmentLine = Schema<"ShipmentLineRead">;
export type ShipmentLineCreate = Schema<"ShipmentLineCreate">;
export type ShipmentLineUpdate = Schema<"ShipmentLineUpdate">;

export type Milestone = Schema<"MilestoneRead">;
export type MilestoneCode = Schema<"MilestoneCode">;
export type MilestoneSource = Schema<"MilestoneSource">;
export type MilestoneRecord = Schema<"MilestoneRecord">;
export type MilestoneUpdate = Schema<"MilestoneUpdate">;
export type MilestoneRevision = Schema<"MilestoneRevisionRead">;

export type ShipmentTracking = Schema<"ShipmentTracking">;
export type TrackingEvent = Schema<"TrackingEventRead">;
export type TrackingSubscription = Schema<"TrackingSubscriptionRead">;
export type TrackingSubscribe = Schema<"TrackingSubscribe">;
export type VesselPosition = Schema<"VesselPositionRead">;
export type FreeTime = Schema<"FreeTimeRead">;

export type ShipmentException = Schema<"ShipmentExceptionRead">;
export type ExceptionKind = Schema<"ExceptionKind">;
export type RecoveryOption = Schema<"RecoveryOptionRead">;
export type RecoveryOptionKey = Schema<"RecoveryOptionKey">;
export type BuyerImpact = Schema<"BuyerImpact">;

export type ShipmentRequirements = Schema<"ShipmentRequirements">;
export type RequiredDocument = Schema<"app__schemas__shipment_requirement__RequiredDocumentRead">;
export type RequiredDocStatus = Schema<"RequiredDocStatus">;
export type RequirementStage = Schema<"RequirementStage">;
export type DocumentProvider = Schema<"Provider">;

/** Generic tasks (`/tasks?subject_type=shipment&subject_id=`, ADR 0081). */
export type Task = Schema<"app__schemas__records__TaskRead">;
export type TaskPage = Schema<"Page_TaskRead_">;
export type TaskCreate = Schema<"TaskCreate">;
export type TaskUpdate = Schema<"TaskUpdate">;
export type TaskStatus = Schema<"TaskStatus">;
export type TaskPriority = Schema<"TaskPriority">;
export type ChecklistItem = Schema<"app__schemas__records__ChecklistItemRead">;

export type CommunicationLog = Schema<"CommunicationLog">;
export type CommunicationEntry = Schema<"CommunicationEntry">;

/* ---------------- freight quotes (SHP-19) ---------------- */

export type FreightQuote = Schema<"FreightQuoteRead">;
export type FreightQuotePage = Schema<"FreightQuotePage">;
export type FreightQuoteCreate = Schema<"FreightQuoteCreate">;
export type FreightQuoteStatus = Schema<"FreightQuoteStatus">;
export type FreightCharge = Schema<"FreightChargeIn">;
export type FreightLine = Schema<"FreightLineRead">;
export type FreightQuoteRequest = Schema<"FreightQuoteRequest">;
export type FreightRequestResult = Schema<"FreightRequestResult">;
export type FreightCompareRequest = Schema<"FreightCompareRequest">;
export type FreightComparison = Schema<"FreightComparison">;
export type ComparedQuote = Schema<"ComparedQuote">;
export type QuoteSelectionResult = Schema<"QuoteSelectionResult">;
export type BookingRequestResult = Schema<"BookingRequestResult">;
export type ChargeCode = Schema<"ChargeCode">;
export type ChargeSide = Schema<"ChargeSide">;
export type ChargeBasis = Schema<"ChargeBasis">;
export type MoneyOut = Schema<"MoneyOut">;
export type ApprovalRoute = Schema<"ApprovalRoute">;

/* ---------------- related reads (other modules own these records) ---------------- */

export type CustomsDeclaration = Schema<"DeclarationRead">;
export type CustomsJob = Schema<"CustomsJobRead">;
export type Invoice = Schema<"InvoiceRead">;
export type Realisation = Schema<"RealisationRead">;
export type Incentive = Schema<"IncentiveRead">;
export type ShipmentDocument = Schema<"DocumentRead">;
export type CheckRun = Schema<"CheckRunRead">;

/* ---------------- P1 endpoints not in openapi.json (MOCK) ---------------- */

/** Body of POST /shipments/{id}/split: the lines (or part quantities, decimal strings) that move to a new shipment. */
export type ShipmentSplitRequest = Omit<Schema<"ShipmentSplitRequest">, "lines"> & {
  lines: (Omit<Schema<"ShipmentSplitLine">, "quantity"> & { quantity: string })[];
};
export type ShipmentSplitResult = Schema<"ShipmentSplitResult">;
/** Body of POST /shipments/merge: `from` shipments are folded into `into` (at `into_version`) and cancelled. */
export type ShipmentMergeRequest = Omit<Schema<"ShipmentMergeRequest">, "into_version"> & {
  /** The target's version the person last saw; the server answers 412 when it moved. The dialog always sends it. */
  into_version?: number;
};
export type ShipmentMergeResult = Schema<"ShipmentMergeResult">;
/** Body of POST /shipments/{id}/duplicate (SHP-22). */
export type ShipmentDuplicateRequest = Partial<Schema<"ShipmentDuplicateRequest">>;
/** `{shipment, skipped}`: the archived parties and products that were left out of the copy. */
export type ShipmentDuplicateResult = Schema<"ShipmentDuplicateResult">;
export type SkippedReference = Schema<"SkippedReference">;

export type InlandTripStatus = Schema<"TripStatus">;
export type InlandTripLeg = Schema<"TripLeg">;
/** One inland trip. The vehicle document fields follow the country pack (LR / CMR, e-way bill). */
export type InlandTrip = Schema<"InlandTripRead">;
/** A trip is always created `planned`; later statuses come from the update. */
export type InlandTripCreate = Schema<"InlandTripCreate">;
export type InlandTripUpdate = Schema<"InlandTripUpdate">;

export type ShareScope = "shipment" | "document_set";

/** MOCK: POST /share-links body (SHP-21). Read-only; the person decides who gets the link. */
export interface ShareLinkCreate {
  subject_type: "shipment";
  subject_id: string;
  scope: ShareScope;
  /** Document ids when `scope` is `document_set`. */
  document_ids?: string[];
  /** What the viewer sees: tracks and milestones always; amounts only when allowed. */
  show_amounts?: boolean;
  expires_at: string;
  label?: string | null;
}

export interface ShareLink {
  id: string;
  subject_type: "shipment";
  subject_id: string;
  scope: ShareScope;
  document_ids: string[];
  show_amounts: boolean;
  url: string;
  token_hint: string;
  label: string | null;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  created_by: string | null;
  view_count: number;
}

/** SHP-03i: `GET /shipments/{id}/costs`, the generated shapes. */
export type ShipmentCostItemRead = Schema<"ShipmentCostItemRead">;
export type ShipmentCostsRead = Schema<"ShipmentCostsRead">;
export type ShipmentCostTotals = Schema<"ShipmentCostTotals">;

/** The categories the backend sends today; the older cost-sheet names stay valid for the mock's and the margin's inputs. */
export type CostCategory = ShipmentCostItemRead["category"] | "origin_charges" | "destination_charges" | "inland_transport";

/**
 * What the shipment cost, costed (from the cost sheet) and actual (from bills). The backend's item, with the three
 * fields the mock and older callers may leave out (`category_label`, `vendor_bill_id`) optional.
 */
export type ShipmentCost = Omit<ShipmentCostItemRead, "category" | "category_label" | "vendor_bill_id"> & {
  category: CostCategory;
  category_label?: string;
  vendor_bill_id?: string | null;
};

/** Amounts only with `finance:read`; `visible: false` hides them. `totals` and `unconverted` come with the real API. */
export type ShipmentCosts = Omit<ShipmentCostsRead, "items" | "totals" | "unconverted"> & {
  items: ShipmentCost[];
  totals?: ShipmentCostTotals;
  /** True when some amounts have no exchange rate and aren't in the totals. */
  unconverted?: boolean;
};

/* ---------------- request inputs ---------------- */

/**
 * The generated request types list fields the API defaults (`mode = sea`, `source = manual`…) as required. Screens
 * send these inputs instead; the http adapter fills the API's defaults so the wire body is the same.
 */
export type WithDefaults<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

export type ShipmentCreateInput = WithDefaults<ShipmentCreate, "mode" | "is_fcl" | "trade_direction">;
export type MilestoneRecordInput = WithDefaults<MilestoneRecord, "source">;
export type MilestoneUpdateInput = WithDefaults<MilestoneUpdate, "source">;
export type TaskCreateInput = WithDefaults<Omit<TaskCreate, "subject_type" | "subject_id">, "priority" | "checklist">;
export type FreightChargeInput = WithDefaults<FreightCharge, "basis">;
export type FreightQuoteInput = Omit<WithDefaults<FreightQuoteCreate, "container_count">, "charges"> & { charges: FreightChargeInput[] };
export type FreightQuoteRequestInput = WithDefaults<FreightQuoteRequest, "container_count">;
export type ViewPreferenceInput = Partial<ViewPreferenceWrite>;

/* ---------------- operation results (for callers that want the exact op type) ---------------- */

export type ListShipmentsResult = OpResult<"list_shipments">;
