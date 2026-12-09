/** The adapter the hooks call: http or mock per call (`getApiMode()`). Importing it registers the typed-op mocks. */
import { getApiMode } from "@/lib/api/core/config";
import type { SigningApi } from "./api";
import { httpSigningApi } from "./http";
import { mockSigningApi, registerSigningMocks } from "./mock";

registerSigningMocks();

type AnyMethod = (...args: unknown[]) => unknown;

export const signingApi = Object.fromEntries(
  Object.keys(mockSigningApi).map((name) => [name, (...args: unknown[]) => ((getApiMode() === "http" ? httpSigningApi : mockSigningApi)[name as keyof SigningApi] as AnyMethod)(...args)]),
) as unknown as SigningApi;
