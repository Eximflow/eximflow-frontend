/**
 * The platform console's API (`/ops/v1`, EximFlow staff only). Same backend as `/api/v1`, its own prefix:
 * `NEXT_PUBLIC_OPS_API_URL` when set, else the customer API's base with `/api/v1` swapped for `/ops/v1`.
 * Routing `/ops/v1` to the backend in a deployment is a deploy task (like the `/api/v1` proxy).
 */
import { apiBaseUrl } from "@/lib/api/core/config";

export const opsBaseUrl = (process.env.NEXT_PUBLIC_OPS_API_URL || apiBaseUrl.replace(/\/api\/v1$/, "/ops/v1")).replace(/\/$/, "");

/** The Clerk organisation of EximFlow staff: the ops API accepts only a token whose active organisation is this one. */
export const STAFF_ORG_ID = process.env.NEXT_PUBLIC_STAFF_ORG_ID ?? "";

/** Path prefix of every ops operation in the contract (`/ops/v1/me`); requests send the rest (`/me`). */
export const OPS_PREFIX = "/ops/v1";
