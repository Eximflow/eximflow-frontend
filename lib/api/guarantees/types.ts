/** Bank guarantees and standby LCs (GTE-01, GTE-02): contract types from openapi.json. */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

export type BankGuarantee = Schema<"BankGuaranteeRead">;
export type BankGuaranteeCreate = Schema<"BankGuaranteeCreate">;
export type BankGuaranteeUpdate = Schema<"BankGuaranteeUpdate">;
export type GuaranteeEvent = Schema<"GuaranteeEventRead">;
export type GuaranteeEventCreate = Schema<"GuaranteeEventCreate">;
export type GuaranteeTransitionBody = Schema<"GuaranteeTransitionBody">;
export type GuaranteeStatus = Schema<"GuaranteeStatus">;
export type GuaranteeDirection = Schema<"GuaranteeDirection">;
export type GuaranteeInstrument = Schema<"GuaranteeInstrument">;
export type GuaranteePurpose = Schema<"GuaranteePurpose">;
export type GuaranteeRules = Schema<"GuaranteeRules">;
export type GuaranteeEventKind = Schema<"GuaranteeEventKind">;
export type GuaranteeTransition = Schema<"GuaranteeTransition">;
export type ClaimResult = Schema<"ClaimResult">;
export type LinkedRecord = Schema<"LinkedRecord">;
export type BankGuaranteePage = Schema<"Page_BankGuaranteeRead_">;

export type BankGuaranteeQuery = NonNullable<OpInit<"list_bank_guarantees">["query"]>;

/** The four kinds of record a guarantee can secure (at most one), as the create body names them. */
export type LinkKind = "sales_order_id" | "purchase_order_id" | "lc_id" | "customs_declaration_id";

export interface LinkOption {
  id: string;
  ref: string;
  hint: string | null;
}

export interface PartyOption {
  id: string;
  name: string;
  country: string | null;
}
