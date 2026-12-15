"use client";

/**
 * Shipping-instructions hooks (SHP-13): the draft, saving corrections (the SI's own ETag), drafting the SI
 * document (optionally with AI), and sending it to the forwarder (the person's send is the approval).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { callOp } from "@/lib/api/core/ops";
import { SHIPMENTS_DOMAIN } from "@/lib/api/shipment-ops/hooks";
import { shippingInstructionsApi } from "./adapter";
import { applySiWrite } from "./logic";
import type { ShippingInstructions, ShippingInstructionsSendInput as ShippingInstructionsSend, ShippingInstructionsWrite } from "./types";

export const shippingInstructionsKey = (shipmentId: string) => ["shipments", "shipping-instructions", { path: { shipment_id: shipmentId } }] as const;

export function useShippingInstructions(shipmentId: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: shippingInstructionsKey(shipmentId),
    queryFn: ({ signal }) => shippingInstructionsApi.get(shipmentId, signal),
    enabled: options.enabled ?? !!shipmentId,
  });
}

/** Save corrections. Sends the SI's version as If-Match unless `ifMatch` is given; optimistic. */
export function useSaveShippingInstructions(shipmentId: string) {
  const qc = useQueryClient();
  const key = shippingInstructionsKey(shipmentId);
  return useMutation<ShippingInstructions, Error, { body: ShippingInstructionsWrite; ifMatch?: string }, ShippingInstructions | undefined>({
    mutationFn: async ({ body, ifMatch }) => {
      const current = qc.getQueryData<ShippingInstructions>(key);
      return (await shippingInstructionsApi.save(shipmentId, body, { ifMatch: ifMatch ?? (current ? etagFor(current.version) : undefined) })).data;
    },
    onMutate: async ({ body }) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ShippingInstructions>(key);
      if (prev) qc.setQueryData(key, { ...applySiWrite(prev, body), status: "draft" });
      return prev;
    },
    onError: (_e, _v, prev) => {
      if (prev) qc.setQueryData(key, prev);
    },
    onSuccess: (data) => {
      qc.setQueryData(key, data);
    },
  });
}

export function useDraftShippingInstructions(shipmentId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (vars: { aiAssist?: boolean } = {}) => shippingInstructionsApi.draft(shipmentId, { aiAssist: vars.aiAssist, idempotencyKey: idem.key() }),
    onSuccess: async () => {
      idem.reset();
      await Promise.all([SHIPMENTS_DOMAIN, ["documents"], ["generated-documents"], ["approvals"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
    },
  });
}

/** Send to the forwarder. A 409 `first_contact_unconfirmed` lists the new contacts: confirm, then send again. */
export function useSendShippingInstructions(shipmentId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: ShippingInstructionsSend) => shippingInstructionsApi.send(shipmentId, body, { idempotencyKey: idem.key() }),
    onSuccess: async () => {
      idem.reset();
      await Promise.all([SHIPMENTS_DOMAIN, ["messages"], ["outbox"], ["approvals"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
    },
  });
}

/** Undo a queued send inside the outbox's undo window (`undo` POST /outbox/{outbox_item_id}/undo, messages domain). */
export function useUndoShippingInstructionsSend(shipmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (outboxItemId: string) => callOp("undo", { path: { outbox_item_id: outboxItemId } }),
    onSettled: async () => {
      await Promise.all([SHIPMENTS_DOMAIN, ["messages"], ["outbox"], ["approvals"], shippingInstructionsKey(shipmentId)].map((queryKey) => qc.invalidateQueries({ queryKey })));
    },
  });
}

/** Approval sets SI status to sent before dispatch. Only the outbound log confirms delivery status. */
export function useSiDelivery(shipmentId: string, messageId: string | null) {
  return useQuery({
    queryKey: ["messages", "si-delivery", shipmentId, messageId],
    enabled: !!messageId,
    queryFn: async ({ signal }) => {
      const { messagesApi } = await import("@/lib/api/messages");
      const seen = new Set<string>();
      let cursor: string | undefined;
      while (!signal.aborted) {
        const log = await messagesApi.communicationLog({ subject_type: "shipment", subject_id: shipmentId, limit: 50, cursor }, signal);
        const sent = log.items.find((item) => item.id === messageId && item.direction === "outbound");
        if (sent) return sent;
        if (!log.next_cursor || seen.has(log.next_cursor)) break;
        cursor = log.next_cursor;
        seen.add(cursor);
      }
      return null;
    },
    refetchInterval: ({ state }) => {
      const status = state.data?.status;
      if (state.error) return false;
      if (status === "scheduled") return 30_000;
      if (status === "queued" || status === "sending") return 5_000;
      return false;
    },
  });
}
