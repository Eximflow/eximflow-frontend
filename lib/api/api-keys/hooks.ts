"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { etagOf } from "@/lib/api/core/etag";
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { apiKeysApi } from "./index";
import { apiKeyKeys } from "./keys";
import { splitSecret, type ApiKey, type ApiKeyCreate, type ApiKeySecret, type ApiKeyUpdate, type IssuedSecret } from "./logic";

/** The key list (cursor pages); revoked keys only when asked. */
export function useApiKeys(includeRevoked: boolean) {
  return useInfiniteOp("list_api_keys", { query: { include_revoked: includeRevoked || undefined } });
}

/** The fixed scope catalogue with the server's labels. */
export function useApiScopes() {
  return useOp("list_api_scopes", undefined, { staleTime: Infinity });
}

/** One key's request log, newest first (cursor pages). */
export function useApiKeyRequests(id: string | null) {
  return useInfiniteOp("list_api_key_requests", { path: { api_key_id: id ?? "" } }, { enabled: !!id });
}

/** Edit name, scopes, allow-list or rate limit; sends `If-Match` with the key's version (412 when it moved on). */
export function useUpdateApiKey() {
  const m = useOpMutation("update_api_key");
  return { ...m, save: (key: ApiKey, body: ApiKeyUpdate) => m.mutateAsync({ path: { api_key_id: key.id }, body, ifMatch: etagOf(key) }) };
}

/** Revoke at once (final; no If-Match on the backend). */
export function useRevokeApiKey() {
  const m = useOpMutation("revoke_api_key");
  return { ...m, revoke: (key: ApiKey) => m.mutateAsync({ path: { api_key_id: key.id } }) };
}

/**
 * A write whose answer carries the secret. The token goes to `onSecret` (the screen's local state, cleared when
 * its dialog closes) and never into TanStack Query: the mutation's result is the key *without* the token, and
 * the mutation is dropped from the cache as soon as nothing observes it (`gcTime: 0`). Nothing is logged.
 */
function useSecretMutation<V>(run: (vars: V, idempotencyKey: string) => Promise<ApiKeySecret>, onSecret: (issued: IssuedSecret) => void) {
  const client = useQueryClient();
  const idem = useIdempotencyKey();
  const handler = useRef(onSecret);
  useEffect(() => {
    handler.current = onSecret;
  }, [onSecret]);
  return useMutation<ApiKey, Error, V>({
    mutationFn: async (vars) => {
      const issued = splitSecret(await run(vars, idem.key()));
      handler.current(issued);
      return issued.key;
    },
    gcTime: 0,
    onSuccess: async () => {
      idem.reset();
      await client.invalidateQueries({ queryKey: apiKeyKeys.all });
    },
  });
}

/** Create a key; the token is handed to `onSecret` once. */
export function useCreateApiKey(onSecret: (issued: IssuedSecret) => void) {
  return useSecretMutation((body: ApiKeyCreate, key) => apiKeysApi.create(body, key), onSecret);
}

/** Rotate a key (the old one keeps working for `overlapHours`); the new token is handed to `onSecret` once. */
export function useRotateApiKey(onSecret: (issued: IssuedSecret) => void) {
  return useSecretMutation(({ key, overlapHours }: { key: ApiKey; overlapHours: number }, idem) => apiKeysApi.rotate(key.id, overlapHours, idem), onSecret);
}
