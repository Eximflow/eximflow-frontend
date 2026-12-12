/**
 * The shipments data interface (Group H). One method per backend operation (operationId in the comment); the
 * `http` adapter calls the backend through the typed client, the `mock` adapter serves the in-memory demo with
 * the same rules (track guards, line checks, versions, approvals).
 *
 * Writes to versioned records take `ifMatch` (`etagOf(shipment)`): a stale one is a 412 ConflictError. Creates
 * take an `idempotencyKey` so a retry after a network error creates the record once. Everything that would send,
 * book or pay returns an approval id: nothing leaves without a person approving it (CLAUDE.md rule 4).
 */
import type {
  BookingRequestResult,
  CheckRun,
  CommunicationLog,
  CustomsDeclaration,
  CustomsJob,
  ExceptionKind,
  FreightCompareRequest,
  FreightComparison,
  FreightQuote,
  FreightQuoteInput,
  FreightQuotePage,
  FreightQuoteRequestInput,
  FreightRequestResult,
  Incentive,
  InlandTrip,
  InlandTripCreate,
  InlandTripUpdate,
  Invoice,
  Milestone,
  MilestoneRecordInput,
  MilestoneUpdateInput,
  QuoteSelectionResult,
  Realisation,
  RecoveryOptionKey,
  ShareLink,
  ShareLinkCreate,
  Shipment,
  ShipmentCalendar,
  ShipmentCosts,
  ShipmentCreateInput,
  ShipmentDetail,
  ShipmentDocument,
  ShipmentDuplicateRequest,
  ShipmentDuplicateResult,
  ShipmentException,
  ShipmentFromOrder,
  ShipmentGantt,
  ShipmentLine,
  ShipmentLineCreate,
  ShipmentLineUpdate,
  ShipmentList,
  ShipmentListQuery,
  ShipmentMap,
  ShipmentMergeRequest,
  ShipmentMergeResult,
  ShipmentRequirements,
  ShipmentSplitRequest,
  ShipmentSplitResult,
  ShipmentSummary,
  ShipmentTimeline,
  ShipmentTracking,
  ShipmentUpdate,
  Task,
  TaskCreateInput,
  TaskPage,
  TaskUpdate,
  Track,
  TrackChangePage,
  TrackingSubscribe,
  TrackingSubscription,
  TransitionRequest,
  ViewPreference,
  ViewPreferenceInput,
} from "./types";

export interface WriteOpts {
  ifMatch?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface ReadOpts {
  signal?: AbortSignal;
}

export interface PageOpts extends ReadOpts {
  cursor?: string | null;
  limit?: number;
}

/** A page of records another module owns, read for one shipment. */
export interface RelatedPage<T> {
  items: T[];
  next_cursor?: string | null;
}

export interface ShipmentsApi {
  /* ---- shipments (SHP-01, SHP-02, SHP-03) ---- */
  /** list_shipments: GET /shipments (filters per track, `group_by` per track/risk/customer, cursor pages). */
  list(query: ShipmentListQuery, opts?: PageOpts): Promise<ShipmentList>;
  /** get_shipment: GET /shipments/{shipment_id} (with lines, bookings, containers, milestones, transitions). */
  get(id: string, opts?: ReadOpts): Promise<ShipmentDetail>;
  /** lookup_record: GET /lookup?ref= → the shipment's id for a reference ("EXP-0418"), or null when none matches. */
  resolveRef(ref: string, opts?: ReadOpts): Promise<string | null>;
  /** shipment_summary: GET /shipments/{shipment_id}/summary (header and plan tab; money only with finance:read). */
  summary(id: string, opts?: ReadOpts): Promise<ShipmentSummary>;
  /** create_shipment: POST /shipments (blank, export or import). */
  create(body: ShipmentCreateInput, opts?: WriteOpts): Promise<Shipment>;
  /** create_shipment_from_order: POST /orders/sales-orders/{sales_order_id}/shipments (SHP-02 default path). */
  createFromOrder(salesOrderId: string, body: ShipmentFromOrder, opts?: WriteOpts): Promise<Shipment>;
  /** update_shipment: PATCH /shipments/{shipment_id} (parties and terms, SHP-04; route and dates). */
  update(id: string, body: ShipmentUpdate, opts: WriteOpts): Promise<Shipment>;
  /** transition_shipment: POST /shipments/{shipment_id}/transitions (SHP-16; 409 lists what's missing). */
  transition(id: string, body: TransitionRequest, opts: WriteOpts): Promise<Shipment>;
  /** list_track_changes: GET /shipments/{shipment_id}/track-changes (SHP-03m). */
  trackChanges(id: string, query?: { track?: Track[] }, opts?: PageOpts): Promise<TrackChangePage>;
  /** shipment_timeline: GET /shipments/{shipment_id}/timeline (activity, milestones and track changes). */
  timeline(id: string, opts?: ReadOpts): Promise<ShipmentTimeline>;

  /* ---- list views (SHP-01) ---- */
  /** shipments_gantt: GET /shipments/timeline?from=&to= (at most 180 days). */
  gantt(from: string, to: string, opts?: ReadOpts): Promise<ShipmentGantt>;
  /** shipments_calendar: GET /shipments/calendar?week=YYYY-Www. */
  calendar(week?: string | null, opts?: ReadOpts): Promise<ShipmentCalendar>;
  /** shipments_map: GET /shipments/map. */
  map(opts?: ReadOpts): Promise<ShipmentMap>;
  /** get_view_preference: GET /me/view-preferences/shipments. */
  viewPreference(opts?: ReadOpts): Promise<ViewPreference>;
  /** put_view_preference: PUT /me/view-preferences/shipments. */
  saveViewPreference(body: ViewPreferenceInput): Promise<ViewPreference>;
  /** reset_view_preference: DELETE /me/view-preferences/shipments. */
  resetViewPreference(): Promise<void>;

  /* ---- cargo lines (SHP-03c, SHP-05) ---- */
  listLines(id: string, opts?: ReadOpts): Promise<ShipmentLine[]>;
  getLine(id: string, lineId: string, opts?: ReadOpts): Promise<ShipmentLine>;
  /** add_line: POST /shipments/{id}/lines (If-Match: the shipment's version). */
  addLine(id: string, body: ShipmentLineCreate, opts: WriteOpts): Promise<ShipmentLine>;
  updateLine(id: string, lineId: string, body: ShipmentLineUpdate, opts: WriteOpts): Promise<ShipmentLine>;
  /** remove_line: 409 while the line is packed in a container. */
  removeLine(id: string, lineId: string, opts: WriteOpts): Promise<void>;

  /* ---- milestones and tracking (SHP-03h, SHP-15) ---- */
  listMilestones(id: string, opts?: ReadOpts): Promise<Milestone[]>;
  /** record_milestone: POST /shipments/{id}/milestones (recording again keeps the earlier times as revisions). */
  recordMilestone(id: string, body: MilestoneRecordInput, opts: WriteOpts): Promise<Milestone>;
  updateMilestone(id: string, milestoneId: string, body: MilestoneUpdateInput, opts: WriteOpts): Promise<Milestone>;
  removeMilestone(id: string, milestoneId: string, opts: WriteOpts): Promise<void>;
  /** get_tracking: GET /shipments/{id}/tracking (events, positions, free time, ETA vs baseline). */
  tracking(id: string, opts?: ReadOpts): Promise<ShipmentTracking>;
  listSubscriptions(id: string, opts?: ReadOpts): Promise<TrackingSubscription[]>;
  subscribe(id: string, body: TrackingSubscribe, opts?: WriteOpts): Promise<TrackingSubscription>;
  unsubscribe(id: string, subscriptionId: string): Promise<TrackingSubscription>;

  /* ---- exceptions: the recovery planner (SHP-03h, plan §6.10) ---- */
  listExceptions(id: string, opts?: ReadOpts): Promise<ShipmentException[]>;
  getException(id: string, exceptionId: string, opts?: ReadOpts): Promise<ShipmentException>;
  /** plan_exception: POST /shipments/{id}/exceptions/plan (AI prepares recovery options with cost and delay). */
  planException(id: string, body: { kind: ExceptionKind; note?: string | null }, opts?: WriteOpts): Promise<ShipmentException>;
  /** choose_option: the option's messages go to Approvals; its tasks are created. */
  chooseOption(id: string, exceptionId: string, option: RecoveryOptionKey, opts: WriteOpts): Promise<ShipmentException>;

  /* ---- required documents (SHP-03f) ---- */
  requirements(id: string, opts?: ReadOpts): Promise<ShipmentRequirements>;
  refreshRequirements(id: string, opts: WriteOpts): Promise<ShipmentRequirements>;
  /** create_shipment_check_run: POST /shipments/{shipment_id}/check-runs (DOC-09 cross-check of the shipment's documents). */
  runCheck(id: string, opts?: WriteOpts): Promise<CheckRun>;
  waiveRequirement(id: string, code: string, reason: string, opts: WriteOpts): Promise<ShipmentRequirements>;
  unwaiveRequirement(id: string, code: string, opts: WriteOpts): Promise<ShipmentRequirements>;

  /* ---- tasks (SHP-03k; the generic /tasks, ADR 0081) ---- */
  /** list_tasks: GET /tasks?subject_type=shipment&subject_id= */
  listTasks(id: string, query?: { open?: boolean; include_archived?: boolean }, opts?: PageOpts): Promise<TaskPage>;
  /** create_task: POST /tasks (subject is the shipment). */
  createTask(id: string, body: TaskCreateInput, opts?: WriteOpts): Promise<Task>;
  /** update_task: PATCH /tasks/{task_id} (If-Match: the task's version). */
  updateTask(taskId: string, body: TaskUpdate, opts: WriteOpts): Promise<Task>;

  /* ---- messages (SHP-03l) ---- */
  /** list_communication_log: GET /messages?subject_type=shipment&subject_id= */
  messages(id: string, opts?: PageOpts): Promise<CommunicationLog>;

  /* ---- freight quotes (SHP-19) ---- */
  listQuotes(id: string, query?: { status?: FreightQuote["status"] }, opts?: PageOpts): Promise<FreightQuotePage>;
  getQuote(quoteId: string, opts?: ReadOpts): Promise<FreightQuote>;
  /** create_quote: enter a forwarder's quote by hand (the AI's manual twin). */
  createQuote(body: FreightQuoteInput, opts?: WriteOpts): Promise<FreightQuote>;
  replaceQuote(quoteId: string, body: FreightQuoteInput, opts: WriteOpts): Promise<FreightQuote>;
  /** confirm_quote: a person checked an AI-read quote (clears needs_review). */
  confirmQuote(quoteId: string, opts: WriteOpts): Promise<FreightQuote>;
  /** select_quote: the decision waits in Approvals with its landed cost. */
  selectQuote(quoteId: string, opts: WriteOpts): Promise<QuoteSelectionResult>;
  /** request_booking: drafts the booking request to the forwarder; waits in Approvals. */
  requestBooking(quoteId: string, opts: WriteOpts): Promise<BookingRequestResult>;
  /** request_quotes: drafts an RFQ per forwarder (each one waits in Approvals before it's sent). */
  requestQuotes(body: FreightQuoteRequestInput, opts?: WriteOpts): Promise<FreightRequestResult>;
  compareQuotes(body: FreightCompareRequest): Promise<FreightComparison>;
  /** parse_reply: AI reads the forwarder's reply into the quote (needs_review until confirmed). */
  parseReply(quoteId: string, messageId: string): Promise<FreightQuote>;

  /* ---- split, merge, duplicate, trips (SHP-17, 18, 22); share links below are not in openapi.json yet (MOCK) ---- */
  /** split_shipment: POST /shipments/{id}/split (SHP-17); If-Match + Idempotency-Key. */
  split(id: string, body: ShipmentSplitRequest, opts: WriteOpts): Promise<ShipmentSplitResult>;
  /** merge_shipments: POST /shipments/merge (SHP-17); `into_version` is the target's version you last saw. */
  merge(body: ShipmentMergeRequest, opts?: WriteOpts): Promise<ShipmentMergeResult>;
  /** duplicate_shipment: POST /shipments/{id}/duplicate (SHP-22); answers the new shipment and what was skipped. */
  duplicate(id: string, body: ShipmentDuplicateRequest, opts?: WriteOpts): Promise<ShipmentDuplicateResult>;
  /** GET /shipments/{id}/trips (SHP-18). */
  listTrips(id: string, opts?: ReadOpts): Promise<InlandTrip[]>;
  /** POST /shipments/{id}/trips. */
  createTrip(id: string, body: InlandTripCreate, opts?: WriteOpts): Promise<InlandTrip>;
  /** PATCH /shipments/{id}/trips/{trip_id}. */
  updateTrip(id: string, tripId: string, body: InlandTripUpdate, opts: WriteOpts): Promise<InlandTrip>;
  /** MOCK: GET /share-links?subject_type=shipment&subject_id= (SHP-21). */
  listShareLinks(id: string, opts?: ReadOpts): Promise<ShareLink[]>;
  /** MOCK: POST /share-links (read-only link with an expiry). */
  createShareLink(body: ShareLinkCreate, opts?: WriteOpts): Promise<ShareLink>;
  /** MOCK: DELETE /share-links/{id}. */
  revokeShareLink(linkId: string): Promise<void>;
  /** get_shipment_costs (SHP-03i: costed vs actual). */
  costs(id: string, opts?: ReadOpts): Promise<ShipmentCosts>;

  /* ---- related reads: records other modules own, filtered by shipment ---- */
  /** list_customs_declarations?shipment_id= (SHP-03g). */
  customsDeclarations(id: string, opts?: ReadOpts): Promise<RelatedPage<CustomsDeclaration>>;
  /** get_customs_job (SHP-03g: broker, checklist versions, declarations). */
  customsJob(id: string, opts?: ReadOpts): Promise<CustomsJob>;
  /** list_invoices?shipment_id= (SHP-03i). */
  invoices(id: string, opts?: ReadOpts): Promise<RelatedPage<Invoice>>;
  /** list_realisations?shipment_id= (SHP-03j). */
  realisations(id: string, opts?: ReadOpts): Promise<RelatedPage<Realisation>>;
  /** list_incentives?shipment_id= (SHP-03j). */
  incentives(id: string, opts?: ReadOpts): Promise<RelatedPage<Incentive>>;
  /** list_documents?shipment_id= (SHP-03f: generated and received). */
  documents(id: string, opts?: ReadOpts): Promise<RelatedPage<ShipmentDocument>>;
}
