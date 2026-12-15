"use client";

/**
 * Board drops for enquiries, quotations and sales orders (SAL-01, ENQ-01, QUO-01, SO-01). Only moves the
 * status table allows; moves that need a reason ask for it (ENQ-04 lost, cancel, reject); moves that are
 * really a flow open that flow (draft → sent opens the send dialog, draft → PI issued opens the proforma).
 * A refused drop shakes back with the server's sentence; backing out of a dialog puts the card back quietly.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useErrorText } from "@/lib/i18n/errors";
import { useToast } from "@/components/ui";
import { REQUIREMENT_TRANSITIONS, QUOTATION_TRANSITIONS, SALES_ORDER_TRANSITIONS, SALES_ROUTES, canTransition, type PipelineKind } from "@/lib/api/sales";
import { useTransitionEnquiry } from "@/lib/api/enquiries";
import { useExpireQuotation, useRejectQuotation } from "@/lib/api/quotations";
import { creditHeld, useTransitionSalesOrder } from "@/lib/api/sales-orders";
import { CancelledError, useReasonPrompt } from "./reason-dialog";
import { useSalesAccess, useSalesT, useSalesTx } from "./shared";

export interface MovableRecord {
  kind: PipelineKind;
  id: string;
  ref: string;
  version: number;
}

export function lostReasons(tx: (k: string) => string): string[] {
  return ["price", "leadTime", "competitor", "spec", "terms", "cancelled"].map((k) => tx(`lostReasons.${k}`));
}

export function rejectReasons(tx: (k: string) => string): string[] {
  return ["price", "leadTime", "competitor", "spec", "terms"].map((k) => tx(`lostReasons.${k}`));
}

/** `from` / `to` are status keys, optionally prefixed with the kind ("quotation:sent"). */
export function useStageMoves() {
  const t = useSalesT();
  const tx = useSalesTx();
  const toast = useToast();
  const errorText = useErrorText();
  const router = useRouter();
  const access = useSalesAccess();
  const reason = useReasonPrompt();
  const [nonce, setNonce] = useState(0);
  const enquiryMove = useTransitionEnquiry();
  const expire = useExpireQuotation();
  const reject = useRejectQuotation();
  const orderMove = useTransitionSalesOrder();

  const split = (key: string, kind?: PipelineKind): [string, string] => (key.includes(":") ? (key.split(":") as [string, string]) : [kind ?? "", key]);

  const check = (r: MovableRecord, from: string, to: string): string | null => {
    const [fk, fs] = split(from, r.kind);
    const [tk, ts] = split(to, r.kind);
    if (fk !== tk) return t("pipeline.otherKind");
    if (!access.canWrite) return t("common.readOnlyRole");
    const table = fk === "requirement" ? REQUIREMENT_TRANSITIONS : fk === "quotation" ? QUOTATION_TRANSITIONS : SALES_ORDER_TRANSITIONS;
    if (!canTransition(table as Record<string, readonly string[]>, fs, ts)) return t("pipeline.illegalMove", { kind: tx(`kindOne.${fk}`), from: tx(`status.${fs}`), to: tx(`status.${ts}`) });
    if (fk === "quotation" && ts === "accepted") return t("pipeline.useConvert");
    if (fk === "quotation" && ts === "superseded") return t("pipeline.useRevise");
    if (fk === "sales_order" && (ts === "partially_shipped" || ts === "shipped")) return t("pipeline.shipmentsMove");
    if (fk === "requirement" && ts === "won") return t("pipeline.wonByConvert");
    return null;
  };

  const onMove = async (r: MovableRecord, _from: string, to: string) => {
    const [, ts] = split(to, r.kind);
    try {
      if (r.kind === "requirement") {
        let why: string | undefined;
        if (ts === "lost") why = await reason.ask({ title: t("lost.title", { ref: r.ref }), description: t("lost.description"), reasons: lostReasons(tx), confirmLabel: t("actions.markLost"), tone: "danger" });
        if (ts === "cancelled") why = await reason.ask({ title: t("cancelEnquiry.title", { ref: r.ref }), confirmLabel: t("actions.cancelEnquiry"), tone: "danger" });
        await enquiryMove.mutateAsync({ id: r.id, body: { to: ts as never, reason: why ?? null }, version: r.version });
      } else if (r.kind === "quotation") {
        if (ts === "sent") {
          setNonce((n) => n + 1);
          router.push(`${SALES_ROUTES.quotation(r.id)}?send=1`);
          return;
        }
        if (ts === "expired") await expire.mutateAsync({ id: r.id, version: r.version });
        if (ts === "rejected") {
          const why = await reason.ask({ title: t("reject.title", { ref: r.ref }), reasons: rejectReasons(tx), confirmLabel: t("actions.reject"), tone: "danger" });
          await reject.mutateAsync({ id: r.id, body: { reason: why }, version: r.version });
        }
      } else {
        if (ts === "pi_issued") {
          setNonce((n) => n + 1);
          router.push(SALES_ROUTES.proforma(r.id));
          return;
        }
        let why: string | undefined;
        if (ts === "cancelled") why = await reason.ask({ title: t("cancelOrder.title", { ref: r.ref }), confirmLabel: t("actions.cancelOrder"), tone: "danger" });
        const result = await orderMove.mutateAsync({ id: r.id, body: { to: ts as never, reason: why ?? null }, version: r.version });
        if (ts === "confirmed" && creditHeld(result)) {
          setNonce((n) => n + 1);
          toast(result.credit_hold?.reason === "fx_rate_missing" ? t("credit.heldFx") : t("credit.heldTitle"), { tone: "block" });
          return;
        }
      }
      toast(t("pipeline.moved", { ref: r.ref, status: tx(`status.${ts}`) }), { tone: "ok" });
    } catch (err) {
      if (err instanceof CancelledError) {
        setNonce((n) => n + 1);
        return;
      }
      // The board puts the card back and says why.
      throw new Error(errorText(err));
    }
  };

  return { check, onMove, dialog: reason.dialog, nonce, canMove: access.canWrite };
}
