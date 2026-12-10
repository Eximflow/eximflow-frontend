import type { CallOpts, PageOpts } from "@/lib/api/autonomy/shared";
import type { ActivityPage, AiRunDetail, AiRunPage, RunFilters } from "./types";

/** AI activity and runs (plan §6.6). `list_ai_runs`, `get_ai_run`, `list_ai_activity` (see types.ts). */
export interface AiRunsApi {
  list(filters?: RunFilters, opts?: PageOpts): Promise<AiRunPage>;
  get(id: string, opts?: CallOpts): Promise<AiRunDetail>;
  activity(subjectType: string, subjectId: string, opts?: PageOpts): Promise<ActivityPage>;
}
