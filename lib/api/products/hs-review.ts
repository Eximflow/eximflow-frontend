/**
 * HS code suggestions and decisions for a product (PRD-03b): ask for up to three tariff lines or one question,
 * then approve, correct or reject. The server decides whether a code may be saved; the saved code changes only
 * through a decision. All three calls answer 404 while the feature is off for the deployment.
 */
import { getApiMode } from "@/lib/api/core/config";
import { isApiError } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { opKey } from "@/lib/api/core/ops";
import { api, type Schema } from "@/lib/api/core/typed";
import { mockHsReviewApi } from "./hs-review-mock";
import { normalizeHs } from "./logic";

export type HsOverview = Schema<"HsClassificationOverview">;
export type HsRun = Schema<"HsRunRead">;
export type HsRunCreate = Schema<"HsRunCreate">;
export type HsFact = Schema<"HsFactRead">;
export type HsOption = Schema<"HsOptionRead">;
export type HsAnswer = Schema<"HsAnswer">;
export type HsDecision = Schema<"HsDecisionRead">;
export type HsDecisionCreate = Schema<"HsDecisionCreate">;
export type HsDecisionResult = Schema<"HsDecisionResult">;

export interface HsReviewApi {
  /** The saved code, the latest suggestion and every decision, or null when the feature is off (404). */
  overview(productId: string, country: string, signal?: AbortSignal): Promise<HsOverview | null>;
  /** Ask for options; answering a question asks again with every answer so far. */
  run(productId: string, body: HsRunCreate): Promise<HsRun>;
  /** `version` is the saved classification's (sent as If-Match), null when nothing is saved for the country. */
  decide(productId: string, body: HsDecisionCreate, version: number | null): Promise<HsDecisionResult>;
}

export const httpHsReviewApi: HsReviewApi = {
  overview: async (product_id, country, signal) => {
    try {
      return await api.get("/products/{product_id}/hs-classification", { path: { product_id }, query: { country }, signal });
    } catch (err) {
      if (isApiError(err, "not_found")) return null;
      throw err;
    }
  },
  run: (product_id, body) => api.post("/products/{product_id}/hs-classification/runs", { path: { product_id }, body }),
  decide: (product_id, body, version) =>
    api.post("/products/{product_id}/hs-classification/decisions", { path: { product_id }, body, ifMatch: version === null ? undefined : etagFor(version) }),
};

export function hsReviewApi(): HsReviewApi {
  return getApiMode() === "http" ? httpHsReviewApi : mockHsReviewApi;
}

export const hsReviewKey = (productId: string, country: string) => opKey("get_hs_classification", { path: { product_id: productId }, query: { country } });

/** The latest suggestion while it still waits for a decision; null once somebody decided. */
export function openRun(overview: HsOverview): HsRun | null {
  const run = overview.latest_run;
  if (!run) return null;
  const decided = overview.decisions.some((d) => d.run_id === run.id || Date.parse(d.decided_at) > Date.parse(run.created_at));
  return decided ? null : run;
}

/** Every answer the run was given ("I don't know" is null), plus `next` when a question is answered now. */
export function answersOf(run: HsRun | null, next?: HsAnswer): HsAnswer[] {
  const given = (run?.facts ?? []).filter((f) => f.source === "answer" && f.fact !== next?.fact).map((f) => ({ fact: f.fact, value: f.value }));
  return next ? [...given, next] : given;
}

/** India exports are declared on 8 digits; a shorter code can be searched but not approved. */
export function isFullIndianCode(code: string): boolean {
  return /^\d{8}$/.test(normalizeHs(code));
}
