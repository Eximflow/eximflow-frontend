"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import { isConflictError } from "@/lib/api/core/errors";
import "./mock";

export function useEntityEInvoicing(entity_id: string | null | undefined) {
  return useOp("list_entity_e_invoicing", { path: { entity_id: entity_id ?? "" } }, { enabled: !!entity_id });
}

/** After a 412 the cached scheme is stale: refetch so a retry sends the current ETag. */
export function usePutEntityEInvoicing() {
  const client = useQueryClient();
  return useOpMutation("put_entity_e_invoicing", {
    onError: (err) => {
      if (isConflictError(err)) void client.invalidateQueries({ queryKey: ["entities"] });
    },
  });
}
