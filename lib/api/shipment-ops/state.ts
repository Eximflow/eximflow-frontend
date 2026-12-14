/**
 * In-memory state behind every shipment-ops mock adapter (bookings, containers + contents + VGM, packing list,
 * transport documents, SI draft, DG declaration, drafted documents, sent messages), per shipment, seeded lazily
 * from ./seed. One module so cross-domain rules hold (archiving a container looks at packing rows and VGM;
 * the SI pre-fill reads the booking and containers). Reads return deep copies.
 */
import type { StaleSource } from "@/lib/api/documents/mock-out-of-date";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import type { Booking, CutoffRead } from "@/lib/api/bookings/types";
import { cutoffsOf, currentBooking } from "@/lib/api/bookings/logic";
import type { Container, ContainerContent } from "@/lib/api/containers/types";
import type { VgmDeclaration } from "@/lib/api/vgm/types";
import type { PackageRowWrite } from "@/lib/api/packing-lists/types";
import type { TransportDocument } from "@/lib/api/transport-documents/types";
import type { OutboundMessage, ShippingInstructions } from "@/lib/api/shipping-instructions/types";
import type { DgDeclaration } from "@/lib/api/dg/types";
import { bumpShipmentVersion, checkShipmentVersion, resetShipmentContext, shipmentContext, type OpsShipment } from "./context";
import { newId } from "./ids";
import { seedFor } from "./seed";

export type ContainerRow = Omit<Container, "contents" | "vgm_declaration"> & { archived_at: string | null };

export interface PackingRecord {
  id: string;
  status: "draft" | "final";
  revision: number;
  revision_reason: string | null;
  shipping_marks: string | null;
  notes: string | null;
  total_net_weight_kg: string | null;
  total_gross_weight_kg: string | null;
  total_volume_m3: string | null;
  override_reason: string | null;
  finalized_at: string | null;
  finalized_by: string | null;
  document_id: string | null;
  generated_document_id: string | null;
  updated_at: string;
  rows: (PackageRowWrite & { id: string })[];
}

export type DocType = "SI" | "PL" | "VGM" | "DGD";

export interface DocRecord {
  type: DocType;
  document_id: string;
  generated_document_id: string;
  doc_number: string;
  version: number;
  container_id: string | null;
  approval_id: string | null;
  created_at: string;
  /** Mock only: set when finalised (default "proposed", a draft). */
  status?: "proposed" | "issued";
  /** Mock only: the source data changed after issue (default false). */
  out_of_date?: boolean;
}

/** This shipment's drafted documents for the send-time out-of-date rule (#551): the latest record of a document_id; always current in this mock. */
export function staleSourceOf(d: OpsData): StaleSource {
  const rows = (id: string) => d.documents.filter((x) => x.document_id === id);
  return {
    fact: (id) => {
      const r = rows(id).at(-1);
      return r ? { status: r.status ?? "proposed", out_of_date: !!r.out_of_date, is_current: true } : undefined;
    },
    setItems: () => [],
  };
}

export interface OpsData {
  bookings: Booking[];
  containers: ContainerRow[];
  contents: ContainerContent[];
  vgm: VgmDeclaration[];
  packing: PackingRecord | null;
  transport: TransportDocument[];
  si: ShippingInstructions | null;
  dg: DgDeclaration | null;
  documents: DocRecord[];
  messages: OutboundMessage[];
}

export function emptyOps(): OpsData {
  return { bookings: [], containers: [], contents: [], vgm: [], packing: null, transport: [], si: null, dg: null, documents: [], messages: [] };
}

const store = new Map<string, OpsData>();

/** Include SI sends in the mock communication log without seeding unknown shipments. */
export function shipmentMessages(shipmentId: string): readonly OutboundMessage[] {
  return store.get(shipmentId)?.messages ?? [];
}

/** The shipment's ops data (404 when the shipment doesn't exist). Mutate it, then call `applied()`. */
export function opsOf(shipmentId: string): OpsData {
  const s = shipmentContext(shipmentId);
  let data = store.get(s.id);
  if (!data) {
    data = seedFor(s) ?? emptyOps();
    store.set(s.id, data);
  }
  return data;
}

/** A read-only deep copy. */
export function snapshotOps(shipmentId: string): OpsData {
  return structuredClone(opsOf(shipmentId));
}

/** Tests: drop every change and re-seed lazily. */
export function resetShipmentOps(): void {
  store.clear();
  resetShipmentContext();
}

/** Check If-Match against the shipment's version before a write. */
export function precondition(shipmentId: string, ifMatch?: string | number | null): OpsShipment {
  const s = shipmentContext(shipmentId);
  checkShipmentVersion(s.id, ifMatch);
  return s;
}

/** A write was applied: bump the shipment's version and tell other screens (the backend's domain event). */
export function applied(shipmentId: string, event: string, payload: Record<string, unknown> = {}, subjectId?: string): number {
  const s = shipmentContext(shipmentId);
  const version = bumpShipmentVersion(s.id);
  emitMockStreamEvent({ type: event, subject_type: "shipment", subject_id: s.id, payload: { ...payload, ...(subjectId ? { subject_id: subjectId } : {}), version } });
  return version;
}

/* ------------------------------------------------------------------ reads shared by the domains */

export function liveContainers(d: OpsData): ContainerRow[] {
  return d.containers.filter((c) => !c.archived_at);
}

export function currentVgm(d: OpsData, containerId: string): VgmDeclaration | null {
  return d.vgm.find((v) => v.container_id === containerId && v.is_current) ?? null;
}

/** A container as the API returns it: its contents and current VGM declaration attached. */
export function containerRead(d: OpsData, row: ContainerRow): Container {
  const { archived_at: _archived, ...rest } = row;
  void _archived;
  return structuredClone({ ...rest, contents: d.contents.filter((c) => c.container_id === row.id), vgm_declaration: currentVgm(d, row.id) });
}

export function containersRead(d: OpsData): Container[] {
  return liveContainers(d).map((c) => containerRead(d, c));
}

export function containerNumbers(d: OpsData): Record<string, string | null> {
  return Object.fromEntries(d.containers.map((c) => [c.id, c.container_number]));
}

/** Every live container's VGM declared and sent to the carrier (backend `_vgm_submitted`). */
export function vgmSubmitted(d: OpsData): boolean {
  const live = liveContainers(d);
  return live.length > 0 && live.every((c) => !!currentVgm(d, c.id)?.submitted_at);
}

const OPS_ORDER = ["planning", "booked", "cargo_ready", "gated_in", "sailed", "arrived", "delivered"];

const CUTOFF_LABELS: Record<string, string> = {
  si: "SI cut-off",
  vgm: "VGM cut-off",
  dg: "DG cut-off",
  cy: "CY cut-off",
  doc: "Documents cut-off",
};

/** The shipment's cut-offs as `ShipmentDetail.cutoffs` lists them (current booking, set ones only). */
export function cutoffsRead(shipmentId: string): CutoffRead[] {
  const d = opsOf(shipmentId);
  const s = shipmentContext(shipmentId);
  const b = currentBooking(d.bookings);
  if (!b) return [];
  const views = cutoffsOf(b, {
    siSent: d.si?.status === "sent",
    vgmSubmitted: vgmSubmitted(d),
    dgFinal: d.dg?.status === "final",
    gatedIn: !!s.gated_in_at || OPS_ORDER.indexOf(s.ops_state) >= OPS_ORDER.indexOf("gated_in"),
    docsDone: d.packing?.status === "final" && d.transport.some((t) => t.status !== "draft"),
  });
  return views.filter((v) => v.at).map((v) => ({ kind: v.kind, at: v.at!, done: v.done, label: CUTOFF_LABELS[v.kind] }));
}

/**
 * ship-core: what `GET /shipments/{id}` carries from these domains (bookings, current booking, containers,
 * cut-offs), so its mock of the shipment record shows the same data as the tabs.
 */
export function shipmentOpsSnapshot(shipmentId: string): { bookings: Booking[]; current_booking: Booking | null; containers: Container[]; cutoffs: CutoffRead[] } {
  const d = opsOf(shipmentId);
  const bookings = structuredClone(d.bookings);
  return { bookings, current_booking: currentBooking(bookings), containers: containersRead(d), cutoffs: cutoffsRead(shipmentId) };
}

/* ------------------------------------------------------------------ drafted documents (compose) */

const DOC_PREFIX: Record<DocType, string> = { SI: "SI", PL: "PL", VGM: "VGM", DGD: "DGD" };

/**
 * Draft a document through "compose": a new version in the same lineage (per container for VGM), with the
 * approval that finalizing/sending it needs.
 */
export function draftDocument(shipmentId: string, type: DocType, containerId: string | null = null): DocRecord {
  const d = opsOf(shipmentId);
  const s = shipmentContext(shipmentId);
  const prev = [...d.documents].reverse().find((x) => x.type === type && x.container_id === containerId);
  const n = d.documents.filter((x) => x.type === type).length + 1;
  const rec: DocRecord = {
    type,
    document_id: prev?.document_id ?? newId("document"),
    generated_document_id: newId("generated"),
    doc_number: prev?.doc_number ?? `${DOC_PREFIX[type]}/${s.ref}/${String(n).padStart(2, "0")}`,
    version: (prev?.version ?? 0) + 1,
    container_id: containerId,
    approval_id: newId("approval"),
    created_at: new Date().toISOString(),
  };
  d.documents.push(rec);
  return rec;
}

export function currentDocument(d: OpsData, type: DocType, containerId: string | null = null): DocRecord | null {
  return [...d.documents].reverse().find((x) => x.type === type && x.container_id === containerId) ?? null;
}

const DOC_NAMES: Record<DocType, string> = { SI: "Shipping instructions", PL: "Packing list", VGM: "VGM declaration", DGD: "Dangerous goods declaration" };

/** The `GeneratedDocumentRead` compose answers for a drafted document (status proposed, its approval pending). */
export function generatedDocumentRead(shipmentId: string, rec: DocRecord): import("@/lib/api/core/typed").Schema<"GeneratedDocumentRead"> {
  return {
    id: rec.generated_document_id,
    document_id: rec.document_id,
    lineage_id: rec.document_id,
    document_type_code: rec.type,
    document_type_name: DOC_NAMES[rec.type],
    document_version: rec.version,
    doc_number: rec.doc_number,
    doc_date: rec.created_at.slice(0, 10),
    filename: `${rec.doc_number.replace(/\//g, "-")}.pdf`,
    mime_type: "application/pdf",
    locale: "en",
    status: rec.status ?? "proposed",
    approval_id: rec.approval_id,
    approval_status: rec.approval_id ? "pending" : null,
    blocking_count: 0,
    findings: [],
    check_run_id: null,
    ai_explanation: null,
    ai_run_id: null,
    context_sha256: rec.generated_document_id.replace(/-/g, "").padEnd(64, "0").slice(0, 64),
    template_id: null,
    template_ref: `builtin:${rec.type.toLowerCase()}`,
    variant: "default",
    shipment_id: shipmentId,
    sales_order_id: null,
    purchase_order_id: null,
    quotation_id: null,
    issued_at: rec.status === "issued" ? rec.created_at : null,
    changed_fields: [],
    out_of_date: !!rec.out_of_date,
    version: 1,
    created_at: rec.created_at,
  };
}
