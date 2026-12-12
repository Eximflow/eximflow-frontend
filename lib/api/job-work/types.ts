/** Job work (JW-01 list, JW-02 record): contract types over the generated schema. */
import type { QueryOf, Schema } from "@/lib/api/core/typed";

export type JobWorkOrder = Schema<"JobWorkOrderRead">;
export type JobWorkPage = Schema<"Page_JobWorkOrderRead_">;
export type JobWorkStatus = Schema<"JobWorkStatus">;
export type JobWorkIssue = Schema<"JobWorkIssueRead">;
export type JobWorkReceipt = Schema<"JobWorkReceiptRead">;
export type JobWorkReceiptLine = Schema<"JobWorkReceiptLineRead">;
export type JobWorkConsumption = Schema<"JobWorkConsumptionRead">;
export type JobWorkBalance = Schema<"JobWorkBalance">;
export type JobWorkMaterialBalance = Schema<"JobWorkMaterialBalance">;
export type JobWorkBill = Schema<"JobWorkBillRead">;
export type JobWorkLineKind = Schema<"JobWorkLineKind">;
export type JobWorkGoodsClass = Schema<"JobWorkGoodsClass">;
export type JobWorkChargeBasis = Schema<"JobWorkChargeBasis">;
export type JobWorkBalanceResult = Schema<"JobWorkBalanceResult">;
export type JobWorkCreate = Schema<"JobWorkOrderCreate">;
export type JobWorkUpdate = Schema<"JobWorkOrderUpdate">;
export type JobWorkIssueCreate = Schema<"JobWorkIssueCreate">;
export type JobWorkReceiptCreate = Schema<"JobWorkReceiptCreate">;
export type JobWorkReceiptLineIn = Schema<"JobWorkReceiptLineIn">;
export type JobWorkConsumptionIn = Schema<"JobWorkConsumptionIn">;
export type JobWorkTransitionTarget = Schema<"JobWorkTransition">["to"];

export type JobWorkQuery = QueryOf<"/job-work-orders">;

export interface WriteOptions {
  idempotencyKey?: string;
}
