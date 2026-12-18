"use client";

/**
 * Hooks for share links: the SHP-21 dialog (list, create, revoke) and the public POR-01 page (view, download).
 * Revoke is optimistic (the row turns "revoked" at once and rolls back on error).
 */
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/core/errors";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { DEFAULT_PAGE_SIZE, useCursorList } from "@/lib/api/core/pagination";
import { invalidate, patchLists, rollback, snapshot } from "@/lib/api/risk/cache";
import { shareLinksApi } from "./adapter";
import { shareLinksKeys } from "./keys";
import type { Page, ShareLink, ShareLinkCreate, ShareLinkFilters } from "./types";

/** SHP-21: the shipment's links, newest first. */
export function useShareLinks(filters: ShareLinkFilters, options: { enabled?: boolean } = {}) {
  return useCursorList<ShareLink, Page<ShareLink>>({
    queryKey: shareLinksKeys.list(filters),
    fetchPage: (cursor, signal) => shareLinksApi.list(filters, { cursor, limit: DEFAULT_PAGE_SIZE, signal }),
    enabled: options.enabled,
  });
}

/** Create a link; the result carries the token and URL (shown once, with "Copy link"). */
export function useCreateShareLink() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: ShareLinkCreate) => shareLinksApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return invalidate(qc, shareLinksKeys.all);
    },
  });
}

export function useRevokeShareLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => shareLinksApi.revoke(id),
    onMutate: async (id) => {
      const snap = await snapshot(qc, shareLinksKeys.all);
      patchLists<ShareLink>(qc, shareLinksKeys.all, (l) => (l.id === id ? { ...l, status: "revoked", revoked_at: new Date().toISOString() } : l));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => invalidate(qc, shareLinksKeys.all),
  });
}

/**
 * POR-01: the public page. Never retries a 404/410 (the page shows "expired" / "turned off" / "not found");
 * `gone` says which.
 */
export function usePublicShare(token: string | null | undefined) {
  const q = useQuery({
    queryKey: shareLinksKeys.publicView(token ?? ""),
    queryFn: ({ signal }) => shareLinksApi.publicView(token as string, { signal }),
    enabled: !!token,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: "always",
  });
  const expiresAt = q.data?.link.expires_at;
  const refresh = q.refetch;
  useEffect(() => {
    if (!expiresAt || !token) return;
    const deadline = Date.parse(expiresAt);
    if (!Number.isFinite(deadline)) return;
    // Long-lived links can exceed the browser's maximum timer delay.
    let timer: number;
    const schedule = () => {
      const remaining = deadline - Date.now() + 250;
      if (remaining <= 0) {
        void refresh();
        return;
      }
      timer = window.setTimeout(schedule, Math.min(remaining, 2_000_000_000));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [expiresAt, token, refresh]);
  const err = q.error;
  const gone = isApiError(err) ? (err.code === "share_expired" ? "expired" : err.code === "share_revoked" ? "revoked" : err.kind === "not_found" ? "not_found" : null) : null;
  return { ...q, gone } as typeof q & { gone: "expired" | "revoked" | "not_found" | null };
}

/** Ask for a short-lived download URL, then open it. */
export function usePublicDownload(token: string) {
  return useMutation({ mutationFn: (documentId: string) => shareLinksApi.publicDownload(token, documentId) });
}
