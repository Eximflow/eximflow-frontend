/**
 * AI feature gates (`GET /ai/features`) as a deep module, so other domains can import `useAiFeature` without the
 * `@/lib/api/me` barrel (import-boundary guard). The barrel re-exports everything here.
 */
import { useOp } from "@/lib/api/core/hooks";
import type { Schema } from "@/lib/api/core/typed";

type AiFeatureKey = Schema<"AIFeature">;
type AiFeature = Schema<"AIFeatureRead">;

const FIVE_MIN = 5 * 60_000;

/** Every AI feature and the workspace-wide switch. */
export function useAiFeatures() {
  return useOp("list_ai_features", undefined, { staleTime: FIVE_MIN });
}

export interface AiGate {
  /** The feature runs now (workspace AI on and this feature on). False while loading. */
  enabled: boolean;
  loading: boolean;
  /** Why it is off, in the backend's words ("AI is off for this workspace"). */
  reason: string | null;
  /** The manual way to do the same job, shown where the AI surface would be. */
  manual: string | null;
  feature: AiFeature | null;
}

/** Gate for one AI surface: `const ai = useAiFeature("document_check"); if (!ai.enabled) show the manual path`. */
export function useAiFeature(key: AiFeatureKey): AiGate {
  const q = useAiFeatures();
  const feature = q.data?.features.find((f) => f.key === key) ?? null;
  return {
    enabled: !!feature?.enabled,
    loading: q.isPending,
    reason: feature && !feature.enabled ? feature.reason_label : q.data && !q.data.enabled ? q.data.reason_label : null,
    manual: feature?.manual ?? null,
    feature,
  };
}
