/**
 * Incentives (INC-01…03), licences (LIC-01…03) and the compliance calendar (CMP-01). Claims and scrips are in openapi.json;
 * licences and the calendar are P1 (`// MOCK:` in http.ts) and typed here in the backend's style.
 * Programmes, licence schemes and calendar kinds come from the country pack.
 */
import type { QueryOf, Schema } from "@/lib/api/core/typed";

export type Incentive = Schema<"IncentiveRead">;
export type IncentivePage = Schema<"Page_IncentiveRead_">;
export type IncentiveStatus = Schema<"IncentiveStatus">;
export type IncentiveCreate = Schema<"IncentiveCreate">;
export type IncentiveUpdate = Schema<"IncentiveUpdate">;
export type Blocker = Schema<"BlockerRead">;
export type BlockerAction = Schema<"BlockerAction">;
export type IncentiveQuery = QueryOf<"/incentives">;

// ---------------------------------------------------------------- INC-03 scrips

export type ScripStatus = Schema<"ScripStatus">;
export type ScripMovement = Schema<"ScripMovementRead">;
type ScripRecord = Schema<"ScripRead">;
/** The generated read model; the fields added with the real API stay optional so older fixtures still type. */
export type Scrip = Omit<ScripRecord, "credited_total" | "transfer_discount" | "notes"> & Partial<Pick<ScripRecord, "credited_total" | "transfer_discount" | "notes">>;
export type ScripPage = { items: Scrip[]; next_cursor?: string | null };
export type ScripCreate = Schema<"ScripCreate">;
export type ScripUpdate = Schema<"ScripUpdate">;
export type ScripUtilise = Schema<"ScripUtilise">;
export type ScripTransfer = Schema<"ScripTransfer">;
export type ScripQuery = QueryOf<"/scrips">;

// ---------------------------------------------------------------- LIC-01…03 licences (P1) `// MOCK: /licences`

export type LicenceScheme = "advance_authorisation" | "epcg" | "other";
export type LicenceStatus = "active" | "eo_fulfilled" | "eodc_applied" | "closed" | "expired";

export interface LicenceItem {
  id: string;
  description: string;
  hs_code: string | null;
  unit: string;
  /** Import entitlement (AA: inputs; EPCG: capital goods). */
  allowed_quantity: string | null;
  allowed_value: string;
  used_quantity: string;
  used_value: string;
}

export interface LicenceLink {
  id: string;
  kind: "import" | "export";
  /** Bill of entry (import) or export declaration (export). */
  document_ref: string;
  document_date: string;
  line_no: number;
  item_id: string | null;
  quantity: string | null;
  value: string;
  created_at: string;
}

export interface Licence {
  id: string;
  number: string;
  pack_code: string;
  scheme: LicenceScheme;
  scheme_label: string;
  issued_on: string;
  import_valid_until: string;
  /** Export obligation period end. */
  eo_due_on: string;
  currency: string;
  /** Duty saved (EPCG: EO is a multiple of it). */
  duty_saved: string;
  eo_required_value: string;
  eo_fulfilled_value: string;
  items: LicenceItem[];
  links: LicenceLink[];
  status: LicenceStatus;
  status_label: string;
  eodc_ref: string | null;
  amounts_visible: boolean;
  version: number;
  created_at: string;
}

export interface LicenceCreate {
  number: string;
  scheme: LicenceScheme;
  issued_on: string;
  import_valid_until: string;
  eo_due_on: string;
  currency: string;
  duty_saved: string;
  eo_required_value: string;
  items: Omit<LicenceItem, "id" | "used_quantity" | "used_value">[];
}

export interface LicenceLinkCreate {
  kind: "import" | "export";
  document_ref: string;
  document_date: string;
  line_no: number;
  item_id?: string | null;
  quantity?: string | null;
  value: string;
}

// ---------------------------------------------------------------- CMP-01 compliance calendar (P1) `// MOCK: GET /compliance/calendar`

export type ComplianceKind = "registration_renewal" | "licence_expiry" | "eo_due" | "realisation_deadline" | "scrip_expiry" | "claim_deadline" | "certificate_expiry";

export interface ComplianceItem {
  id: string;
  kind: ComplianceKind;
  kind_label: string;
  title: string;
  due_on: string;
  subject_type: string;
  subject_id: string;
  href: string;
  pack_code: string;
  done: boolean;
}

export interface ComplianceQuery {
  from?: string | null;
  to?: string | null;
  kind?: ComplianceKind[] | null;
}

export interface WriteOptions {
  idempotencyKey?: string;
}

export interface IncentivesApi {
  list(query?: IncentiveQuery): Promise<IncentivePage>;
  get(id: string): Promise<Incentive>;
  create(body: IncentiveCreate, opts?: WriteOptions): Promise<Incentive>;
  /** INC-02 (If-Match: the claim's version). */
  update(id: string, body: IncentiveUpdate, version: number): Promise<Incentive>;
  scrips(query?: ScripQuery): Promise<ScripPage>;
  createScrip(body: ScripCreate, opts?: WriteOptions): Promise<Scrip>;
  updateScrip(id: string, body: ScripUpdate, version: number): Promise<Scrip>;
  /** Undo a use or transfer (If-Match: the scrip's version); the reason is kept in the scrip's history. */
  reverseScripMovement(id: string, movementId: string, reason: string, version: number): Promise<Scrip>;
  utiliseScrip(id: string, body: ScripUtilise, version: number): Promise<Scrip>;
  transferScrip(id: string, body: ScripTransfer, version: number): Promise<Scrip>;
  licences(): Promise<{ items: Licence[]; next_cursor: string | null }>;
  licence(id: string): Promise<Licence>;
  createLicence(body: LicenceCreate, opts?: WriteOptions): Promise<Licence>;
  linkLicence(id: string, body: LicenceLinkCreate, version: number): Promise<Licence>;
  calendar(query?: ComplianceQuery): Promise<{ items: ComplianceItem[] }>;
}
