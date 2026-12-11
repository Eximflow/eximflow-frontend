"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { etagOf } from "@/lib/api/core/etag";
import { useInfiniteOp, useOpMutation } from "@/lib/api/core/hooks";
import { leadSourcesApi } from "./index";
import { leadSourceKeys } from "./keys";
import { splitSecret, type IssuedSecret, type LeadSource, type LeadSourceCreate, type LeadSourceUpdate } from "./logic";

const INVALIDATE = [leadSourceKeys.all];

/** The source list (cursor pages); archived ones only when asked. Needs `settings:manage`. */
export function useLeadSources(includeArchived: boolean, enabled = true) {
  return useInfiniteOp("list_lead_sources", { query: { include_archived: includeArchived || undefined } }, { enabled });
}

/** Edit (also enable/disable); sends `If-Match` with the source's version (412 when it moved on). */
export function useUpdateLeadSource() {
  const m = useOpMutation("update_lead_source", { invalidate: INVALIDATE });
  return { ...m, save: (s: LeadSource, body: LeadSourceUpdate) => m.mutateAsync({ path: { source_id: s.id }, body, ifMatch: etagOf(s) }) };
}

export function useArchiveLeadSource() {
  const m = useOpMutation("archive_lead_source", { invalidate: INVALIDATE });
  return { ...m, archive: (s: LeadSource) => m.mutateAsync({ path: { source_id: s.id } }) };
}

/**
 * A write whose answer carries the signing secret. The secret goes to `onSecret` (the screen's local state, cleared
 * when its dialog closes) and never into TanStack Query: the mutation's result is the source *without* the secret,
 * and the mutation is dropped from the cache as soon as nothing observes it (`gcTime: 0`). Nothing is logged.
 */
function useSecretMutation<V>(run: (vars: V) => Promise<IssuedSecret>, onSecret: (issued: IssuedSecret) => void) {
  const client = useQueryClient();
  const handler = useRef(onSecret);
  useEffect(() => {
    handler.current = onSecret;
  }, [onSecret]);
  return useMutation<LeadSource, Error, V>({
    mutationFn: async (vars) => {
      const issued = await run(vars);
      handler.current(issued);
      return issued.source;
    },
    gcTime: 0,
    onSuccess: async () => {
      await Promise.all(INVALIDATE.map((queryKey) => client.invalidateQueries({ queryKey })));
    },
  });
}

/** Create a source; the secret is handed to `onSecret` once. */
export function useCreateLeadSource(onSecret: (issued: IssuedSecret) => void) {
  return useSecretMutation(async (body: LeadSourceCreate) => splitSecret(await leadSourcesApi.create(body)), onSecret);
}

/** Rotate the signing secret (the old one stops working at once); the new secret is handed to `onSecret` once. */
export function useRotateLeadSecret(onSecret: (issued: IssuedSecret) => void) {
  return useSecretMutation(async (source: LeadSource) => ({ source, secret: (await leadSourcesApi.rotateSecret(source.id)).secret }), onSecret);
}
