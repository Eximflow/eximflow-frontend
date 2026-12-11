"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { isApiError } from "@/lib/api/core/errors";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { drivesApi } from "./adapter";
import { driveKeys } from "./keys";
import type { DriveConnectionUpdate, DriveImport, DriveProvider, DrivesRead, ShipmentDriveSync, ShipmentDriveSyncs } from "./types";

/** Polls every 5 s while a connection is pending (the person may finish in another tab). */
export function useDrives(opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: driveKeys.list(),
    queryFn: () => drivesApi().list(),
    enabled: opts.enabled !== false,
    refetchInterval: (q) => ((q.state.data as DrivesRead | undefined)?.providers.some((p) => p.connection?.status === "pending") ? 5000 : false),
  });
}

/** Start connecting; the screen opens `redirect_url` in a new tab. */
export function useConnectDrive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (provider: DriveProvider) => drivesApi().connect(provider),
    onSettled: () => qc.invalidateQueries({ queryKey: driveKeys.all }),
  });
}

export function useSetDriveRoot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ connection, folder }: { connection: { id: string; version: number }; folder: DriveConnectionUpdate }) => drivesApi().setRoot(connection.id, folder, etagFor(connection.version)),
    onSettled: () => qc.invalidateQueries({ queryKey: driveKeys.all }),
  });
}

export function useDisconnectDrive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (connectionId: string) => drivesApi().disconnect(connectionId),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: driveKeys.all });
      await qc.invalidateQueries({ queryKey: ["shipments"] });
    },
  });
}

/** One folder, page by page (files can run to several pages). */
export function useBrowseDrive(connectionId: string | null, folderId: string | null) {
  return useInfiniteQuery({
    queryKey: [...driveKeys.browse(connectionId ?? "", folderId), "pages"],
    queryFn: ({ pageParam, signal }) => drivesApi().browse(connectionId!, { folderId, pageToken: pageParam, signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_page_token,
    enabled: !!connectionId,
  });
}

export function useShipmentDriveSync(shipmentId: string, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: driveKeys.sync(shipmentId),
    queryFn: ({ signal }) => drivesApi().getSync(shipmentId, { signal }),
    enabled: !!shipmentId && opts.enabled !== false,
    // While a first save waits for approval, look again now and then (the approval happens on another page).
    refetchInterval: (q) => (q.state.data?.syncs.some((s) => s.pending_approval_ids.length > 0) ? 15000 : false),
  });
}

export function useStartShipmentDriveSync(shipmentId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: { connection_id: string; keep_in_sync: boolean }) => drivesApi().startSync(shipmentId, body, { idempotencyKey: idem.key() }),
    // A new key after any answer, success or not: the next call may carry another body.
    onSettled: () => {
      idem.reset();
      return qc.invalidateQueries({ queryKey: driveKeys.sync(shipmentId) });
    },
  });
}

/** The keep-in-sync switch: changes only that flag (If-Match = the sync's version) and writes the answer into the cached list. */
export function useUpdateShipmentDriveSync(shipmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sync, keep_in_sync }: { sync: Pick<ShipmentDriveSync, "id" | "version">; keep_in_sync: boolean }) => drivesApi().updateSync(shipmentId, sync.id, { keep_in_sync }, etagFor(sync.version)),
    onSuccess: (updated) => {
      qc.setQueryData<ShipmentDriveSyncs>(driveKeys.sync(shipmentId), (old) => (old ? { syncs: old.syncs.map((s) => (s.id === updated.id ? updated : s)) } : old));
    },
    // A 409 not_connected means this tab's drive list is stale too: look at it again, so "Save to drive" is not offered on a gone drive.
    onError: (e) => {
      if (isApiError(e) && e.code === "not_connected") void qc.invalidateQueries({ queryKey: driveKeys.all });
    },
    // The PATCH is idempotent, so there is no Idempotency-Key; after any answer look at the server's list again.
    onSettled: () => qc.invalidateQueries({ queryKey: driveKeys.sync(shipmentId) }),
  });
}

export function useImportFromDrive() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: DriveImport) => drivesApi().importFile(body, { idempotencyKey: idem.key() }),
    onError: () => idem.reset(),
    onSuccess: () => {
      idem.reset();
      void qc.invalidateQueries({ queryKey: ["documents"] });
      void qc.invalidateQueries({ queryKey: ["shipments"] });
    },
  });
}
