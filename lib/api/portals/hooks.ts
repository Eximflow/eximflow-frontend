"use client";

/**
 * Hooks for portals: the workspace's outside-accounts screen and upload review, and the outside person's portal
 * (POR-02…06). Milestones, PO answers and reviews apply optimistically and roll back on error.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { DEFAULT_PAGE_SIZE, useCursorList } from "@/lib/api/core/pagination";
import { defined, invalidate, patchLists, rollback, snapshot } from "@/lib/api/risk/cache";
import { portalsApi } from "./adapter";
import { portalsKeys } from "./keys";
import type {
  AcknowledgeInput,
  CargoReadyInput,
  ExternalUser,
  ExternalUserCreate,
  ExternalUserFilters,
  ExternalUserUpdate,
  MilestoneInput,
  Page,
  PortalInvoice,
  PortalOrder,
  PortalPurchaseOrder,
  PortalShipment,
  PortalShipmentDetail,
  PortalShipmentFilters,
  PortalUpload,
  PortalUploadInput,
  UploadReviewFilters,
  UploadReviewInput,
} from "./types";

/* ---------------- workspace: outside accounts ---------------- */

export function useExternalUsers(filters: ExternalUserFilters = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<ExternalUser, Page<ExternalUser>>({
    queryKey: portalsKeys.externalUserList(filters),
    fetchPage: (cursor, signal) => portalsApi.listExternalUsers(filters, { cursor, limit: DEFAULT_PAGE_SIZE, signal }),
    enabled: options.enabled,
  });
}

export function useExternalUser(id: string | null | undefined) {
  return useQuery({ queryKey: portalsKeys.externalUser(id ?? ""), queryFn: ({ signal }) => portalsApi.getExternalUser(id as string, { signal }), enabled: !!id });
}

export function useInviteExternalUser() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: ExternalUserCreate) => portalsApi.createExternalUser(body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return invalidate(qc, portalsKeys.externalUsers);
    },
  });
}

export function useUpdateExternalUser(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ patch, version }: { patch: ExternalUserUpdate; version: number }) => portalsApi.updateExternalUser(id, patch, { ifMatch: etagFor(version) }),
    onMutate: async ({ patch }) => {
      const snap = await snapshot(qc, portalsKeys.externalUsers);
      const d = defined(patch) as Partial<ExternalUser>;
      qc.setQueryData<ExternalUser>(portalsKeys.externalUser(id), (u) => (u ? { ...u, ...d } : u));
      patchLists<ExternalUser>(qc, ["external-users", "list"], (u) => (u.id === id ? { ...u, ...d } : u));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => invalidate(qc, portalsKeys.externalUsers),
  });
}

/** Pause or restore any account from a list row (optimistic; the row's version goes as If-Match). */
export function useSetExternalUserStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, version }: { id: string; status: "active" | "suspended"; version: number }) => portalsApi.updateExternalUser(id, { status }, { ifMatch: etagFor(version) }),
    onMutate: async ({ id, status }) => {
      const snap = await snapshot(qc, portalsKeys.externalUsers);
      patchLists<ExternalUser>(qc, ["external-users", "list"], (u) => (u.id === id ? { ...u, status } : u));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => invalidate(qc, portalsKeys.externalUsers),
  });
}

export function useArchiveExternalUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => portalsApi.archiveExternalUser(id, { ifMatch: etagFor(version) }),
    onSuccess: () => invalidate(qc, portalsKeys.externalUsers),
  });
}

export function useResendInvite() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => portalsApi.resendInvite(id), onSuccess: () => invalidate(qc, portalsKeys.externalUsers) });
}

/* ---------------- workspace: review uploads ---------------- */

export function usePortalUploads(filters: UploadReviewFilters = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<PortalUpload, Page<PortalUpload>>({
    queryKey: portalsKeys.uploadList(filters),
    fetchPage: (cursor, signal) => portalsApi.listUploads(filters, { cursor, limit: DEFAULT_PAGE_SIZE, signal }),
    enabled: options.enabled,
  });
}

/** Accept or reject an upload; it leaves the "pending review" list at once. */
export function useReviewUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UploadReviewInput }) => portalsApi.reviewUpload(id, body),
    onMutate: async ({ id, body }) => {
      const snap = await snapshot(qc, portalsKeys.uploads);
      const status = body.decision === "accept" ? "accepted" : "rejected";
      patchLists<PortalUpload>(qc, ["portal-uploads", "list"], (u) => (u.id === id ? { ...u, status } : u));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: (u) => invalidate(qc, portalsKeys.uploads, portalsKeys.externalUsers, ...(u?.shipment_id ? [["shipments", "detail", u.shipment_id] as const] : [])),
  });
}

/* ---------------- the outside person ---------------- */

/**
 * The outside person's session (`get_portal_me`). `enabled: false` while the sign-in provider is still loading.
 * The query yields once before calling: the auth provider registers its token source in an effect that runs after
 * its children's, so a call started in the same commit would go without the bearer token and read as signed out.
 */
export function usePortalSession(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: portalsKeys.me(),
    queryFn: async ({ signal }) => {
      await Promise.resolve();
      return portalsApi.me({ signal });
    },
    retry: false,
    staleTime: 5 * 60_000,
    enabled: options.enabled,
  });
}

export function usePortalShipments(filters: PortalShipmentFilters = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<PortalShipment, Page<PortalShipment>>({
    queryKey: portalsKeys.shipmentList(filters),
    fetchPage: (cursor, signal) => portalsApi.listShipments(filters, { cursor, limit: DEFAULT_PAGE_SIZE, signal }),
    enabled: options.enabled,
  });
}

export function usePortalShipment(id: string | null | undefined) {
  return useQuery({ queryKey: portalsKeys.shipment(id ?? ""), queryFn: ({ signal }) => portalsApi.getShipment(id as string, { signal }), enabled: !!id });
}

/** POR-03: the upload appears at once as "received, pending review". */
export function useUploadShipmentDocument(shipmentId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PortalUploadInput) => portalsApi.uploadShipmentDocument(shipmentId, body, { idempotencyKey: idem.key() }),
    onSuccess: (up) => {
      idem.reset();
      qc.setQueryData<PortalShipmentDetail>(portalsKeys.shipment(shipmentId), (s) => (s ? { ...s, uploads: [up, ...s.uploads], pending_uploads: s.pending_uploads + 1 } : s));
      return invalidate(qc, portalsKeys.shipment(shipmentId), portalsKeys.shipments());
    },
  });
}

/** POR-04: the milestone shows as recorded at once; rolls back if the server refuses it. */
export function useRecordMilestone(shipmentId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: MilestoneInput) => portalsApi.recordMilestone(shipmentId, body, { idempotencyKey: idem.key() }),
    onMutate: async (body) => {
      const snap = await snapshot(qc, portalsKeys.shipment(shipmentId));
      qc.setQueryData<PortalShipmentDetail>(portalsKeys.shipment(shipmentId), (s) => {
        if (!s) return s;
        const has = s.milestones.some((m) => m.code === body.code);
        const entry = { code: body.code, actual_at: body.actual_at, location: body.location ?? null, recorded_by: null, note: body.note ?? null, planned_at: null };
        return { ...s, milestones: has ? s.milestones.map((m) => (m.code === body.code ? { ...m, actual_at: body.actual_at, note: body.note ?? m.note } : m)) : [...s.milestones, entry] };
      });
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (milestones) => {
      idem.reset();
      qc.setQueryData<PortalShipmentDetail>(portalsKeys.shipment(shipmentId), (s) => (s ? { ...s, milestones } : s));
    },
    onSettled: () => invalidate(qc, portalsKeys.shipments()),
  });
}

/** POR-05 (buyer). */
export function usePortalOrders(options: { enabled?: boolean } = {}) {
  return useCursorList<PortalOrder, Page<PortalOrder>>({ queryKey: portalsKeys.orders(), fetchPage: (cursor, signal) => portalsApi.listOrders({ cursor, signal }), enabled: options.enabled });
}

export function usePortalInvoices(options: { enabled?: boolean } = {}) {
  return useCursorList<PortalInvoice, Page<PortalInvoice>>({ queryKey: portalsKeys.invoices(), fetchPage: (cursor, signal) => portalsApi.listInvoices({ cursor, signal }), enabled: options.enabled });
}

/** POR-06 (supplier). */
export function usePortalPurchaseOrders(options: { enabled?: boolean } = {}) {
  return useCursorList<PortalPurchaseOrder, Page<PortalPurchaseOrder>>({ queryKey: portalsKeys.purchaseOrders(), fetchPage: (cursor, signal) => portalsApi.listPurchaseOrders({ cursor, signal }), enabled: options.enabled });
}

export function usePortalPurchaseOrder(id: string | null | undefined) {
  return useQuery({ queryKey: portalsKeys.purchaseOrder(id ?? ""), queryFn: ({ signal }) => portalsApi.getPurchaseOrder(id as string, { signal }), enabled: !!id });
}

function optimisticPo(qc: ReturnType<typeof useQueryClient>, id: string, patch: Partial<PortalPurchaseOrder>) {
  qc.setQueryData<PortalPurchaseOrder>(portalsKeys.purchaseOrder(id), (p) => (p ? { ...p, ...patch } : p));
  patchLists<PortalPurchaseOrder>(qc, portalsKeys.purchaseOrders(), (p) => (p.id === id ? { ...p, ...patch } : p));
}

export function useAcknowledgePurchaseOrder(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ body, version }: { body: AcknowledgeInput; version: number }) => portalsApi.acknowledgePurchaseOrder(id, body, { ifMatch: etagFor(version), idempotencyKey: idem.key() }),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, portalsKeys.purchaseOrders());
      optimisticPo(qc, id, body.decision === "accept" ? { status: "acknowledged", promised_date: body.promised_date } : { status: "declined", decline_reason: body.reason });
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (p) => {
      idem.reset();
      qc.setQueryData(portalsKeys.purchaseOrder(id), p);
    },
    onSettled: () => invalidate(qc, portalsKeys.purchaseOrders()),
  });
}

export function useReportCargoReady(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ body, version }: { body: CargoReadyInput; version: number }) => portalsApi.reportCargoReady(id, body, { ifMatch: etagFor(version), idempotencyKey: idem.key() }),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, portalsKeys.purchaseOrders());
      optimisticPo(qc, id, { status: "cargo_ready", cargo_ready_on: body.ready_on });
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (p) => {
      idem.reset();
      qc.setQueryData(portalsKeys.purchaseOrder(id), p);
    },
    onSettled: () => invalidate(qc, portalsKeys.purchaseOrders()),
  });
}

export function useUploadPurchaseOrderDocument(id: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PortalUploadInput) => portalsApi.uploadPurchaseOrderDocument(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return invalidate(qc, portalsKeys.purchaseOrders());
    },
  });
}
