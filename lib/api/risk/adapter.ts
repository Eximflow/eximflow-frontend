/**
 * The adapter the hooks call: http or mock, chosen per call from `getApiMode()` (tests and the dev catalogue switch
 * with `setApiMode`). Importing it registers the live-update rules.
 */
import { getApiMode } from "@/lib/api/core/config";
import type { RiskApi } from "./api";
import { httpRiskApi } from "./http";
import { registerRiskStream } from "./keys";
import { mockRiskApi, registerScreeningMockOps } from "./mock/adapter";

registerRiskStream();
registerScreeningMockOps();

type AnyMethod = (...args: unknown[]) => unknown;

/** Every method delegates to the adapter for the mode at call time. */
export const riskApi = Object.fromEntries(
  Object.keys(mockRiskApi).map((name) => [name, (...args: unknown[]) => ((getApiMode() === "http" ? httpRiskApi : mockRiskApi)[name as keyof RiskApi] as AnyMethod)(...args)]),
) as unknown as RiskApi;
