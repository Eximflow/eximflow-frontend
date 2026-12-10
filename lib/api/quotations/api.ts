/**
 * Quotations (QUO-01…QUO-09): list and board, the editor with versions, the cost sheet, margin
 * approval, buyer responses, sending (through an approval: the person's send is the approval) and
 * converting to a sales order.
 */
import type { OpInit, OpResult } from "@/lib/api/core/ops";
import type {
  AcceptResult,
  BoardQuery,
  CostingRequest,
  CostingResult,
  CostSheet,
  CostSheetPut,
  MarginApprovalRequest,
  PageQuery,
  PriceLookup,
  Quotation,
  QuotationAccept,
  QuotationBoard,
  QuotationCreate,
  QuotationPage,
  QuotationQuery,
  QuotationReject,
  QuotationResponse,
  QuotationResponseCreate,
  QuotationReviseRequest,
  QuotationTransition,
  QuotationUpdate,
  QuotationVersions,
} from "@/lib/api/sales/types";

export type QuotationListQuery = PageQuery<QuotationQuery>;
export type QuotationBoardQuery = BoardQuery<QuotationQuery>;
export type PriceLookupQuery = NonNullable<OpInit<"lookup_price">["query"]>;
export type OutboundMessage = OpResult<"send_message">;
export type MessageChannel = "email" | "whatsapp";
export type IncentiveRatesPreview = OpResult<"list_quotation_incentive_rates">;
export type IncentiveLineRate = IncentiveRatesPreview["rates"][number];

export interface WriteOptions {
  idempotencyKey?: string;
  /** Quotation send: the queued message was called back after the quotation refused to be sent (the key's stored result is now stale). */
  onMessageCalledBack?: () => void;
}

/** What QUO-01 "Send" sends: the buyer contacts, channel, wording and the quotation PDF. */
export interface SendMessageInput {
  channel: MessageChannel;
  contact_ids: string[];
  subject?: string | null;
  body?: string | null;
  /** Usually the quotation's generated document (`quotation.document.document_id`). */
  document_ids?: string[];
  template_id?: string | null;
  /** Schedule instead of sending now (the outbox holds it; Undo until then). */
  send_at?: string | null;
  /** The person confirmed a first contact with this recipient. */
  confirm_first_contact?: boolean;
}

export interface SendResult {
  quotation: Quotation;
  /** The outbound message (scheduled with an undo window), null when only marked as sent. */
  message: OutboundMessage | null;
}

export interface QuotationsApi {
  list(query: QuotationListQuery): Promise<QuotationPage>;
  board(query: QuotationBoardQuery): Promise<QuotationBoard>;
  get(id: string): Promise<Quotation>;
  create(body: QuotationCreate, opts?: WriteOptions): Promise<Quotation>;
  update(id: string, body: QuotationUpdate, version: number): Promise<Quotation>;
  archive(id: string, version: number): Promise<void>;
  restore(id: string): Promise<Quotation>;
  /** `to: sent` (send) or `to: expired`; rejected/accepted/superseded go through their own actions. */
  transition(id: string, body: QuotationTransition, version?: number): Promise<Quotation>;
  /**
   * QUO-02 "Approve & send": queue the message to the buyer, then mark sent (the server checks pricing, validity,
   * named place and the margin floor). A refused message (409 `first_contact_unconfirmed` until
   * `confirm_first_contact`) or a refused transition leaves the quotation as it was. Nothing leaves without this person's send.
   */
  send(id: string, version: number, message: SendMessageInput | null, opts?: WriteOptions): Promise<SendResult>;
  reject(id: string, body: QuotationReject, version?: number): Promise<Quotation>;
  /** QUO-05: a new draft revision; the old one becomes read-only (superseded). */
  revise(id: string, body: QuotationReviseRequest | null, version?: number, opts?: WriteOptions): Promise<Quotation>;
  /** QUO-09 convert to sales order (accept). */
  accept(id: string, body: QuotationAccept | null, version?: number, opts?: WriteOptions): Promise<AcceptResult>;
  versions(id: string): Promise<QuotationVersions>;
  /** QUO-07 request, approve or reject a margin below the floor. */
  decideMargin(id: string, body: MarginApprovalRequest, version?: number): Promise<Quotation>;
  /** QUO-08 the buyer's answer per line. */
  recordResponse(id: string, body: QuotationResponseCreate, opts?: WriteOptions): Promise<QuotationResponse>;
  /** QUO-03 cost sheet (prefilled before the first save: `exists: false`, version 0). */
  costSheet(id: string): Promise<CostSheet>;
  /** Save the sheet (If-Match = the sheet's version), optionally applying its prices to a draft. */
  saveCostSheet(id: string, body: CostSheetPut, sheetVersion: number): Promise<CostSheet>;
  /** QUO-03 pack rates per line (ADR 0138): what each incentive programme would give today, nothing is confirmed or stored. */
  incentiveRates(id: string): Promise<IncentiveRatesPreview>;
  /** Stateless Incoterm ladder and reverse calculation (nothing stored). */
  calculate(body: CostingRequest): Promise<CostingResult>;
  /** Price to pre-fill a quotation line from the price lists. */
  lookupPrice(query: PriceLookupQuery): Promise<PriceLookup>;
}
