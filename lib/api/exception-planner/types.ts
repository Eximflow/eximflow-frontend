/** Exception planner (recovery options with cost and delay, ADR 0057). Contract types plus view models. */
import type { Schema } from "@/lib/api/core/typed";

export type ShipmentException = Schema<"ShipmentExceptionRead">;
export type ExceptionKind = Schema<"ExceptionKind">;
export type ExceptionStatus = Schema<"ExceptionStatus">;
export type RecoveryOption = Schema<"RecoveryOptionRead">;
export type RecoveryOptionKey = Schema<"RecoveryOptionKey">;
export type RecoveryMessage = Schema<"RecoveryMessageRead">;
export type RecoveryTask = Schema<"RecoveryTaskRead">;
export type BuyerImpact = Schema<"BuyerImpact">;
export type ExceptionPlanRequest = Schema<"ExceptionPlanRequest">;
export type MoneyOut = Schema<"MoneyOut">;

/** `ShipmentExceptionRead.facts` (a free object in the contract; backend `_facts_json`). */
export interface ExceptionFacts {
  kind?: ExceptionKind;
  ref?: string;
  etd?: string | null;
  eta?: string | null;
  planned_etd?: string | null;
  planned_eta?: string | null;
  next_sailing_etd?: string | null;
  booking_number?: string | null;
  current_transit_days?: number | null;
  alternative_quote_id?: string | null;
  alert?: Record<string, string | number | boolean>;
}

/** `ShipmentExceptionRead.outcome` once an option was chosen. */
export interface ExceptionOutcome {
  approval_ids: string[];
  task_ids: string[];
  timer_ids: string[];
  skipped_messages: { topic?: string; reason?: string }[];
}

/** Open exceptions across shipments (the planner page): the per-shipment item plus its `shipment_ref`. */
export type ExceptionListItem = Schema<"ShipmentExceptionListRead">;
export type ExceptionPage = Schema<"ShipmentExceptionPage">;

/** One recovery option as the comparison renders it. */
export interface OptionView {
  key: RecoveryOptionKey;
  title: string;
  detail: string;
  /** null = unknown; 0 = no delay. */
  delayDays: number | null;
  /** "none" | "known" | "unknown" — known carries `cost`. */
  costKind: "none" | "known" | "unknown";
  cost: MoneyOut | null;
  buyerImpact: BuyerImpact;
  buyerImpactLabel: string;
  newEta: string | null;
  /** Days the new ETA moves against the planned ETA (positive = later). */
  etaShiftDays: number | null;
  messages: RecoveryMessage[];
  tasks: RecoveryTask[];
  followUpHours: number[];
  /** Messages that leave the company: each becomes an approval, never an automatic send. */
  approvalsNeeded: number;
  recommended: boolean;
}
