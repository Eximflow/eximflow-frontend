import { MutationCache, QueryCache, QueryClient, type Query } from "@tanstack/react-query";
import { ApiError, isRetryable } from "./errors";

/** The 403 codes a held workspace answers (backend #714); other `workspace_*` codes mean something else. */
export const WORKSPACE_HOLD_CODES: ReadonlySet<string> = new Set(["workspace_pending_approval", "workspace_suspended", "workspace_declined"]);

/** True for the 403 a held workspace answers. */
export function isWorkspaceHoldError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && WORKSPACE_HOLD_CODES.has(err.code ?? "");
}

/**
 * The app's QueryClient defaults (one per browser tab, made in app/providers.tsx).
 * - Lists stay fresh for 15 s; live updates (SSE) invalidate sooner, so focus refetch is off.
 * - Only transient failures retry (network, 5xx, 429), twice, with backoff; a 4xx is an answer, not a blip.
 * - Mutations never retry on their own: creates carry an Idempotency-Key so the person can retry safely.
 */
export function makeQueryClient(): QueryClient {
  // --- #268 workspace on hold: any call answering 403 with a hold code refetches /me (and the hold's copy), so the
  // shell's ST-04 screen replaces the page at once. /me and /workspace/access themselves never trigger it (no loop).
  const onHold = (err: unknown, query?: Query<unknown, unknown, unknown, readonly unknown[]>) => {
    if (!isWorkspaceHoldError(err)) return;
    const [domain, id] = query?.queryKey ?? [];
    if ((domain === "me" && id === "me") || (domain === "workspace" && id === "get_workspace_access")) return;
    // Already showing the hold: the shell's other reads (nav counts…) 403 too; don't refetch /me for each.
    const me = client.getQueryData<{ workspace_hold?: string | null }>(["me", "me"]);
    if (me?.workspace_hold) return;
    // cancelRefetch false: a /me read already in flight answers for this one too.
    void client.invalidateQueries({ queryKey: ["me", "me"] }, { cancelRefetch: false });
    void client.invalidateQueries({ queryKey: ["workspace", "get_workspace_access"] }, { cancelRefetch: false });
  };
  // --- end #268
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (err, query) => onHold(err, query) }),
    mutationCache: new MutationCache({ onError: (err) => onHold(err) }),
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: (count, err) => (err instanceof ApiError ? isRetryable(err) && count < 2 : count < 1),
        retryDelay: (attempt) => Math.min(800 * 2 ** attempt, 8_000),
      },
      mutations: { retry: false },
    },
  });
  return client;
}
