import type { Grouped, Money, Quantity, Tone } from "@/lib/api/core/types";

/** Backend state machine (brief §4): planning → booking → docs → customs → at_sea → arrived → payment → closed. */
export type ShipmentStage = "planning" | "booking" | "docs" | "customs" | "at_sea" | "arrived" | "payment";

/** Computed by the backend from discrepancies, cut-off proximity, overdue payments and tracking delays. */
export type ShipmentRisk = "blocking" | "watch" | "on_track";

export type ShipmentLayout = "list" | "board" | "timeline" | "calendar" | "map";
export type ShipmentGroupBy = "stage" | "risk" | "customer";
/** Built-in saved views; custom ones are `custom:<id>`. */
export type BuiltInView = "all" | "attention" | "dg" | "at_sea" | "mine";

export interface Person {
  /** User id when known (mock people and the demo session); initials alone can collide. */
  id?: string;
  initials: string;
  name: string;
}

export interface ShipmentSummary {
  id: string;
  ref: string;
  customer: string;
  cargo: string;
  /** Industry / cargo class used by the cargo filter, e.g. "Chemicals". */
  cargo_class: string;
  dg: boolean;
  pol: string;
  pod: string;
  stage: ShipmentStage;
  /** Human status, e.g. "Booked", "Mismatch", "Arriving". */
  stage_label: string;
  risk: ShipmentRisk;
  risk_reason: string;
  next_deadline: { label: string; at: string; tone: Tone };
  docs: { done: number; total: number };
  waiting_on: string;
  owner: Person;
  /** "Hapag-Lloyd · Northern Star 0471W", or null before booking. */
  carrier: string | null;
  vessel: string | null;
  /** 0..1 voyage progress. */
  progress: number;
  etd: string;
  eta: string;
  value: Money;
  incoterm: string;
  payment_terms: string;
  /** What the stage guards look at, so the board can say why a move won't go through before asking. */
  gates: ShipmentGates;
}

// TODO(verify): `gates` is not in backend brief §5. The server re-checks every transition either way.
export interface ShipmentGates {
  /** Open blocking findings from document review (e.g. a BL draft that disagrees with the invoice). */
  blocking_findings: number;
  /** The document to open to resolve the first blocking finding. */
  finding_document_id: string | null;
  /** Let export order granted by customs. */
  leo: boolean;
  /** A "sailed" tracking event from the carrier. */
  sailed: boolean;
}

/** Body of `POST /shipments/{id}/transitions` (backend brief §5). */
export interface TransitionInput {
  to: ShipmentStage;
  reason: string;
}

export interface ShipmentFilters {
  view?: string;
  stage?: ShipmentStage | "";
  risk?: ShipmentRisk | "";
  customer?: string;
  cargo?: string;
  port?: string;
  q?: string;
}

export interface SavedView {
  key: string;
  label: string;
  count: number;
  custom?: boolean;
}

export interface ShipmentList extends Grouped<ShipmentSummary> {
  /** Saved views with counts over all active shipments. */
  views: SavedView[];
  facets: { cargo: string[]; ports: string[]; customers: string[] };
  /** Counts over all active shipments (header line). */
  totals: { active: number; attention: number; at_sea: number };
}

export interface ViewPreference {
  layout: ShipmentLayout;
  group_by: ShipmentGroupBy;
  show_empty: boolean;
  /** Custom saved views (filters stored as query params). */
  saved_views: { id: string; label: string; filters: ShipmentFilters }[];
}

// ---------- Timeline (Gantt) ----------

export interface TimelineMark {
  at: string;
  label: string;
  tone: Tone;
}

export interface TimelineRow {
  id: string;
  ref: string;
  customer: string;
  prep_start: string;
  etd: string;
  eta: string;
  payment_end: string;
  marks: TimelineMark[];
}

export interface ShipmentTimeline {
  from: string;
  to: string;
  rows: TimelineRow[];
}

// ---------- Calendar ----------

export type CalendarEventKind = "cutoff" | "sailing" | "arrival" | "payment" | "task";

export interface CalendarEvent {
  id: string;
  at: string;
  /** "16:00" or "ETD" / "ETA". */
  time_label: string;
  label: string;
  shipment_id: string;
  ref: string;
  kind: CalendarEventKind;
  tone: Tone;
}

export interface CalendarDay {
  /** YYYY-MM-DD in the tenant time zone. */
  date: string;
  events: CalendarEvent[];
}

export interface ShipmentCalendar {
  /** Monday, YYYY-MM-DD. */
  week: string;
  days: CalendarDay[];
}

/** Every cut-off, sailing, arrival and payment date between two instants (Calendar view). */
export interface ShipmentEvents {
  from: string;
  to: string;
  events: CalendarEvent[];
}

// ---------- Map ----------

export interface Port {
  code: string;
  name: string;
  lat: number;
  lon: number;
}

export interface MapVessel {
  id: string;
  ref: string;
  customer: string;
  cargo: string;
  stage_label: string;
  risk: ShipmentRisk;
  pol: string;
  pod: string;
  vessel: string;
  progress: number;
  next_deadline: { label: string; at: string; tone: Tone };
}

export interface ShipmentMap {
  ports: Port[];
  lanes: { pol: string; pod: string }[];
  vessels: MapVessel[];
}

// ---------- Shipment file ----------

export type StepState = "done" | "now" | "risk" | "next";

export interface TimelineStep {
  key: string;
  title: string;
  note: string;
  who: string;
  at: string;
  state: StepState;
  cutoff: boolean;
}

export type DocStatus = "verified" | "awaited" | "mismatch" | "todo";

export interface RequiredDocument {
  key: string;
  name: string;
  owner: string;
  status: DocStatus;
  /** Set when a document exists (links to Document review). */
  document_id: string | null;
  note?: string;
}

export interface ShipmentRequirements {
  rule_pack: string;
  verified: number;
  total: number;
  groups: { name: string; docs: RequiredDocument[] }[];
}

export interface ShipmentMessage {
  id: string;
  thread_id: string;
  channel: "email" | "whatsapp";
  from: string;
  subject: string;
  snippet: string;
  at: string;
  unread: boolean;
}

export interface ShipmentTask {
  id: string;
  title: string;
  assignee: Person;
  due_at: string;
  done: boolean;
  suggested_by_ai: boolean;
}

export interface Party {
  role: string;
  name: string;
  contact: string;
  id: string;
}

export interface Container {
  number: string;
  type: string;
  seal: string | null;
  vgm: Quantity | null;
  status: string;
}

export interface Cutoff {
  key: string;
  what: string;
  at: string;
  done: boolean;
}

export interface ShipmentApproval {
  id: string;
  title: string;
  summary: string;
  created_at: string;
}

export interface Phase {
  name: string;
  status: string;
  /** 0..1 */
  pct: number;
  tone: "action" | "warn" | "ok" | "idle";
}

export interface CheckResult {
  at: string;
  documents: number;
  mismatches: number;
  summary: string;
  document_id: string | null;
}

export interface ShipmentDetail extends ShipmentSummary {
  pol_name: string;
  pod_name: string;
  dg_info: { un: string; class: string; packing_group: string } | null;
  pills: { label: string; tone: Tone }[];
  /** Customer · cargo · incoterm place · terms */
  headline: string;
  people: (Person & { role: string })[];
  people_note: string;
  ai_summary: { headline: string; text: string; action: { label: string; href: string } | null };
  voyage: { carrier: string; vessel: string; transit_days: number } | null;
  phases: Phase[];
  parties: Party[];
  cargo_details: {
    description: string;
    hs_code: string;
    packages: string;
    net_weight: Quantity;
    gross_weight: Quantity;
  };
  booking: { number: string; carrier: string; vessel: string; confirmed_at: string } | null;
  containers: Container[];
  cutoffs: Cutoff[];
  approvals: ShipmentApproval[];
  counts: { messages: number; tasks_open: number };
  last_check: CheckResult | null;
}

export interface NewShipmentInput {
  customer: string;
  cargo: string;
  cargo_class: string;
  pol: string;
  pod: string;
  incoterm: string;
  payment_terms: string;
  value?: Money;
  /** Dangerous goods: UN number (4 digits) and IMDG class, e.g. { un: "1173", class: "3" }. */
  dg?: { un: string; class: string } | null;
}

export interface ActionResult {
  message: string;
  approval_id: string | null;
}
