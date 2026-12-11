import { MutationCache, QueryCache, QueryClient, type Query } from "@tanstack/react-query";
import { ApiError, isRetryable, problemCode } from "./errors";
import { opKey } from "./ops";

/** The 403 codes a held workspace answers (backend #714); other `workspace_*` codes mean something else. */
export const WORKSPACE_HOLD_CODES: ReadonlySet<string> = new Set(["workspace_pending_approval", "workspace_suspended", "workspace_declined"]);

/** True for the 403 a held workspace answers. */
export function isWorkspaceHoldError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && WORKSPACE_HOLD_CODES.has(err.code ?? "");
}

// --- #264 AI paused: an AI call answering 409 `ai_feature_disabled` with a credits pause reason refetches the credit status
// at once, so the shell's "AI is paused" banner appears without a reload.
const AI_PAUSE_REASONS: ReadonlySet<string> = new Set(["credits_exhausted", "credits_cap_reached", "allowance_exhausted"]);

/** True for the 409 an AI call answers while credits pause AI (backend #709: `details.code` `ai_feature_disabled` + `details.reason`). */
export function isAiPausedError(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 409 || problemCode(err.problem) !== "ai_feature_disabled") return false;
  const reason = err.problem.details?.reason;
  return typeof reason === "string" && AI_PAUSE_REASONS.has(reason);
}
// --- end #264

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
  // --- #264
  const onAnyError = (err: unknown, query?: Query<unknown, unknown, unknown, readonly unknown[]>) => {
    onHold(err, query);
    if (isAiPausedError(err)) void client.invalidateQueries({ queryKey: opKey("get_credit_status") });
  };
  // --- end #264
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: onAnyError }),
    mutationCache: new MutationCache({ onError: (err) => onAnyError(err) }),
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
