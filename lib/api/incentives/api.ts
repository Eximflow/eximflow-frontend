/**
 * Incentives (INC-01…03), duty-relief licences (LIC-01…03) and the compliance calendar (CMP-01), all typed from openapi.json.
 * Programmes (claims, scrips, relief schemes) and calendar kinds come from the country pack.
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
export type Scrip = Schema<"ScripRead">;
export type ScripPage = Schema<"Page_ScripRead_">;
export type ScripCreate = Schema<"ScripCreate">;
export type ScripUpdate = Schema<"ScripUpdate">;
export type ScripUtilise = Schema<"ScripUtilise">;
export type ScripTransfer = Schema<"ScripTransfer">;
export type ScripQuery = QueryOf<"/scrips">;

// ---------------------------------------------------------------- LIC-01…03 duty-relief licences

export type Licence = Schema<"LicenceRead">;
export type LicencePage = Schema<"Page_LicenceRead_">;
/** A relief programme's own words (pack data): the authorisation, what debits, what discharges and the closing. */
export type ReliefTerms = Schema<"ReliefInfo">;
export type LicenceStatus = Schema<"ReliefStatus">;
export type LicenceItem = Schema<"LicenceItemRead">;
export type LicenceItemIn = Schema<"LicenceItemIn">;
export type LicenceLink = Schema<"LicenceLinkRead">;
export type LicenceLinkPage = Schema<"Page_LicenceLinkRead_">;
export type LicenceCreate = Schema<"LicenceCreate">;
export type LicenceUpdate = Schema<"LicenceUpdate">;
export type LicenceLinkCreate = Schema<"LicenceLinkCreate">;
export type LicenceDeclarationLink = Schema<"LicenceDeclarationLink">;
export type LicenceTransition = Schema<"LicenceTransition">;
export type LicenceQuery = QueryOf<"/licences">;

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
  scrips(query?: ScripQuery): Promise<ScripPage>;
  createScrip(body: ScripCreate, opts?: WriteOptions): Promise<Scrip>;
  updateScrip(id: string, body: ScripUpdate, version: number): Promise<Scrip>;
  /** Undo a use or transfer (If-Match: the scrip's version); the reason is kept in the scrip's history. */
  reverseScripMovement(id: string, movementId: string, reason: string, version: number): Promise<Scrip>;
  utiliseScrip(id: string, body: ScripUtilise, version: number): Promise<Scrip>;
  transferScrip(id: string, body: ScripTransfer, version: number): Promise<Scrip>;
  licences(query?: LicenceQuery): Promise<LicencePage>;
  licence(id: string): Promise<Licence>;
  createLicence(body: LicenceCreate, opts?: WriteOptions): Promise<Licence>;
  updateLicence(id: string, body: LicenceUpdate, version: number): Promise<Licence>;
  archiveLicence(id: string, version: number): Promise<void>;
  licenceLinks(id: string, query?: { cursor?: string | null; limit?: number | null }): Promise<LicenceLinkPage>;
  /** A manual link: an import line names the item it uses, an export line discharges the obligation (If-Match: the licence's version). */
  linkLicence(id: string, body: LicenceLinkCreate, version: number): Promise<Licence>;
  /** Link lines of a filed customs declaration; each becomes a `declaration` link with the line's own value. */
  linkLicenceDeclaration(id: string, body: LicenceDeclarationLink, version: number): Promise<Licence>;
  /** Remove a manual or declaration link; a link that follows a claim is refused (409 `link_from_claim`). */
  deleteLicenceLink(id: string, linkId: string, version: number): Promise<Licence>;
  /** Record the closing application, then the closing itself. */
  transitionLicence(id: string, body: LicenceTransition, version: number): Promise<Licence>;
  calendar(query?: ComplianceQuery): Promise<Schema<"ComplianceCalendar">>;
}
