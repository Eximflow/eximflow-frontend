/**
 * Incentives (INC-01…03), licences (LIC-01…03) and the compliance calendar (CMP-01). Claims are in openapi.json;
 * scrips and licences are P1 (`// MOCK:` in http.ts) and typed here in the backend's style.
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

// ---------------------------------------------------------------- INC-03 scrips (P1) `// MOCK: /scrips`

export type ScripStatus = "active" | "partly_used" | "used" | "transferred" | "expired";

export interface ScripMovement {
  id: string;
  kind: "utilise" | "transfer";
  amount: string;
  on: string;
  /** Utilise: the bill of entry; transfer: the buyer of the scrip. */
  reference: string | null;
  counterparty: string | null;
  /** Transfer: price received, in the scrip's currency. */
  price: string | null;
}

export interface Scrip {
  id: string;
  number: string;
  pack_code: string;
  programme_code: string;
  programme_name: string;
  currency: string;
  face_value: string;
  issued_on: string;
  expires_on: string;
  utilised_amount: string;
  transferred_amount: string;
  balance_amount: string;
  status: ScripStatus;
  status_label: string;
  incentive_ids: string[];
  movements: ScripMovement[];
  amounts_visible: boolean;
  version: number;
  created_at: string;
}

export interface ScripCreate {
  number: string;
  programme_code: string;
  currency: string;
  face_value: string;
  issued_on: string;
  expires_on: string;
  incentive_ids?: string[];
}

export interface ScripUtilise {
  amount: string;
  reference: string;
  on?: string | null;
}

export interface ScripTransfer {
  amount: string;
  counterparty: string;
  price: string;
  on?: string | null;
}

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

// ---------------------------------------------------------------- CMP-01 compliance calendar (`list_compliance_calendar`)

export type ComplianceItem = Schema<"ComplianceItem">;
export type ComplianceKind = Schema<"ComplianceKind">;
export type ComplianceQuery = QueryOf<"/compliance/calendar">;

export interface WriteOptions {
  idempotencyKey?: string;
}

export interface IncentivesApi {
  list(query?: IncentiveQuery): Promise<IncentivePage>;
  get(id: string): Promise<Incentive>;
  create(body: IncentiveCreate, opts?: WriteOptions): Promise<Incentive>;
  /** INC-02 (If-Match: the claim's version). */
  update(id: string, body: IncentiveUpdate, version: number): Promise<Incentive>;
  scrips(): Promise<{ items: Scrip[]; next_cursor: string | null }>;
  createScrip(body: ScripCreate, opts?: WriteOptions): Promise<Scrip>;
  utiliseScrip(id: string, body: ScripUtilise, version: number): Promise<Scrip>;
  transferScrip(id: string, body: ScripTransfer, version: number): Promise<Scrip>;
  licences(): Promise<{ items: Licence[]; next_cursor: string | null }>;
  licence(id: string): Promise<Licence>;
  createLicence(body: LicenceCreate, opts?: WriteOptions): Promise<Licence>;
  linkLicence(id: string, body: LicenceLinkCreate, version: number): Promise<Licence>;
  calendar(query?: ComplianceQuery): Promise<Schema<"ComplianceCalendar">>;
}
